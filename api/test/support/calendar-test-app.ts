import { randomUUID } from 'node:crypto';
import {
  createTestAppSession,
  createTestCore,
  type ProviderTokenOptions,
} from '@ismou-workspace/app-server/testing';
import {
  CALENDAR_TYPE_ID,
  type CalendarEvent,
  type CalendarEventInput,
  type CalendarInput,
  EVENT_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import {
  APP_PROTOCOL_PATHS,
  type DelegablePermission,
  ENTITY_PARAMS,
  fillPath,
  type ProviderEntity,
  type ProviderEntityList,
} from '@ismou-workspace/contracts';
import { expect } from 'vitest';
import { calendarPlatformConfig, createCalendarApp } from '../../src/calendar.app';
import { loadCalendarConfig } from '../../src/calendar.config';
import { createCalendarTestDatabase } from './calendar-test-database';

export const PUBLIC_URL = 'http://localhost:4300';
const CORE_URL = 'http://localhost:4000';

export const ADA = '0a7d3c52-6f1e-4b8a-9c2d-1e4f5a6b7c8d';
export const GRACE = '5b9e1f37-2c4d-4e6f-8a1b-3c5d7e9f0a2b';

/** A meeting at 9:00 in Paris on 2026-06-17. */
export const MEETING: CalendarEventInput = {
  title: 'Planning',
  start: '2026-06-17T07:00:00.000Z',
  end: '2026-06-17T08:00:00.000Z',
  timeZone: 'Europe/Paris',
};

/** June 2026, as a month view asks it. */
export const JUNE = { from: '2026-06-01T00:00:00.000Z', to: '2026-07-01T00:00:00.000Z' };

/** Who the core calls for: the owner, maybe someone else acting, maybe within a share. */
export type Caller = Omit<ProviderTokenOptions, 'permission'>;

interface Request {
  method?: string;
  query?: Record<string, string>;
  body?: unknown;
}

/** A calendar API, called as the core calls a provider. */
export function createCalendarTest({
  routes,
}: {
  routes?: Parameters<typeof createTestCore>[0]['routes'];
} = {}) {
  const database = createCalendarTestDatabase();
  const config = loadCalendarConfig({ PUBLIC_URL, CORE_URL, WEB_ROOT: 'missing-web-build' });
  const core = createTestCore({ coreUrl: CORE_URL, appId: 'calendar', routes });
  const app = createCalendarApp({ database, config, fetch: core.fetch });

  /** Calls the provider of `type` with a token holding `permission` of that type. */
  async function call(
    caller: Caller,
    type: string,
    permission: string,
    path: { entityId?: string; operation?: string },
    { method = 'GET', query, body }: Request = {},
  ): Promise<Response> {
    const base = path.operation
      ? fillPath(APP_PROTOCOL_PATHS.providedOperation, {
          type,
          entityId: path.entityId ?? '',
          operation: path.operation,
        })
      : path.entityId
        ? fillPath(APP_PROTOCOL_PATHS.providedEntity, { type, entityId: path.entityId })
        : fillPath(APP_PROTOCOL_PATHS.providedEntities, { type });
    const search = query ? `?${new URLSearchParams(query)}` : '';
    const token = await core.providerToken({
      ...caller,
      permission: `${type}:${permission}` as ProviderTokenOptions['permission'],
    });
    return app.request(`${base}${search}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function json<T>(response: Response | Promise<Response>, status = 200): Promise<T> {
    const settled = await response;
    expect(settled.status).toBe(status);
    return (await settled.json()) as T;
  }

  /** Signs an account in; returns the headers a same-origin browser request carries. */
  function signIn(
    accountId: string,
    permissions: DelegablePermission[] = [`${CALENDAR_TYPE_ID}:read`, `${CALENDAR_TYPE_ID}:write`],
  ) {
    const cookie = createTestAppSession({
      database,
      config: calendarPlatformConfig(config),
      account: {
        id: accountId,
        email: `${accountId}@example.com`,
        name: accountId,
        avatar: { kind: 'generated', seed: randomUUID() },
      },
      permissions,
    });
    return { cookie, origin: PUBLIC_URL };
  }

  /** A request of the web client, with a session's headers. */
  function send(headers: Record<string, string>, method: string, path: string, body?: unknown) {
    return app.request(path, {
      method,
      headers: body === undefined ? headers : { ...headers, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  /** A provider operation on one entity: the call's answer. */
  const operate = (
    caller: Caller,
    type: string,
    permission: string,
    entityId: string,
    operation: string,
    body?: unknown,
  ) => call(caller, type, permission, { entityId, operation }, { method: 'POST', body });

  return {
    app,
    core,
    database,
    signIn,
    send,
    operate,
    call,
    json,
    calendars: async (caller: Caller) =>
      (await json<ProviderEntityList>(call(caller, CALENDAR_TYPE_ID, 'read', {}))).entities,
    createCalendar: (caller: Caller, input: CalendarInput) =>
      json<ProviderEntity>(
        call(caller, CALENDAR_TYPE_ID, 'write', {}, { method: 'POST', body: input }),
        201,
      ),
    events: async (caller: Caller, range: Record<string, string> = JUNE) =>
      (await json<ProviderEntityList>(call(caller, EVENT_TYPE_ID, 'read', {}, { query: range })))
        .entities,
    createEvent: (caller: Caller, calendarId: string, input: CalendarEventInput = MEETING) =>
      json<ProviderEntity>(
        call(
          caller,
          EVENT_TYPE_ID,
          'write',
          {},
          { method: 'POST', query: { [ENTITY_PARAMS.parent]: calendarId }, body: input },
        ),
        201,
      ),
  };
}

export type CalendarTest = ReturnType<typeof createCalendarTest>;

export const ada: Caller = { ownerId: ADA };
export const grace: Caller = { ownerId: GRACE };
/** Grace, acting on Ada's calendar `calendarId` shared with her. */
export const graceWithin = (calendarId: string): Caller => ({
  ownerId: ADA,
  actorId: GRACE,
  appId: 'calendar',
  within: { type: CALENDAR_TYPE_ID, id: calendarId },
});

export const titles = (entities: ProviderEntity[]) =>
  entities.map((entity) => (entity.data as CalendarEvent).title);
