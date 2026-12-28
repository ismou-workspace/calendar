import { PlatformProvider, relayed } from '@ismou-workspace/app-react';
import {
  availabilityType,
  CALENDAR_TYPE_ID,
  type Calendar,
  type CalendarEvent,
  CalendarEventSchema,
  CalendarSchema,
  calendarType,
  EVENT_TYPE_ID,
  eventType,
} from '@ismou-workspace/calendar-contracts';
import {
  CALENDAR_API_PATHS,
  type CalendarPreferences,
} from '@ismou-workspace/calendar-contracts/api';
import { CONTACT_TYPE_ID, contactType } from '@ismou-workspace/contacts-contracts';
import {
  APP_PROTOCOL_PATHS,
  type AppSessionState,
  CORE_API_PATHS,
  DEFAULT_PREFERENCES,
  type DelegablePermission,
  type Entity,
  fillPath,
  type ProviderSummary,
} from '@ismou-workspace/contracts';
import { createQueryClient } from '@ismou-workspace/web-kit';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { appRoutes } from '../../src/app.router';

export const ME = '1f0c6a52-8a39-4c43-9d55-0f6c1b0e2a11';
export const CAMILLE = '5b9e1f37-2c4d-4e6f-8a1b-3c5d7e9f0a2b';

const accounts = [
  { id: ME, email: 'ada@example.com', name: 'Ada', avatar: seed() },
  { id: CAMILLE, email: 'camille@example.com', name: 'Camille', avatar: seed() },
];

function seed() {
  return { kind: 'generated' as const, seed: crypto.randomUUID() };
}

export const ALL_PERMISSIONS: DelegablePermission[] = [
  'account:read',
  'directory:read',
  `${CALENDAR_TYPE_ID}:read`,
  `${CALENDAR_TYPE_ID}:write`,
  `${CALENDAR_TYPE_ID}:share`,
  `${EVENT_TYPE_ID}:read`,
  `${EVENT_TYPE_ID}:write`,
  `${EVENT_TYPE_ID}:share`,
  'calendar.availability:read',
  'calendar.availability:share',
  `${CONTACT_TYPE_ID}:read`,
];

const EVENT_OPERATIONS = [
  'list',
  'read',
  'create',
  'update',
  'delete',
  'delete-occurrence',
  'update-occurrence',
  'restore-occurrence',
  'remind',
  'trash',
  'restore',
  'notify',
  'respond',
];
const CALENDAR_OPERATIONS = [
  'list',
  'read',
  'create',
  'update',
  'delete',
  'personalize',
  'trash',
  'restore',
  'import',
  'undo-import',
  'busy-times',
];

export function provider(id: string, name: string, overrides: Partial<ProviderSummary> = {}) {
  return {
    id,
    name,
    url: `http://${id}.test/`,
    iconUrl: `http://${id}.test/icon.svg`,
    operations: [...new Set([...EVENT_OPERATIONS, ...CALENDAR_OPERATIONS])],
    available: true,
    consented: true,
    external: id !== 'calendar',
    active: true,
    writable: true,
    ...overrides,
  } satisfies ProviderSummary;
}

interface Envelope {
  providerId?: string;
  ownerId?: string;
  id?: string;
  permissions?: string[];
  via?: { type: string; id: string } | null;
  parent?: { type: string; id: string } | null;
  url?: string | null;
}

function envelope(type: string, given: Envelope) {
  return {
    type,
    providerId: given.providerId ?? 'calendar',
    ownerId: given.ownerId ?? ME,
    id: given.id ?? crypto.randomUUID(),
    parent: given.parent ?? null,
    url: given.url ?? null,
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    place: null,
    access: {
      permissions: given.permissions ?? ['read', 'write', 'share'],
      via: given.via ?? null,
    },
  };
}

export function calendar(data: Partial<Calendar> = {}, given: Envelope = {}): Entity<Calendar> {
  return {
    ...envelope(CALENDAR_TYPE_ID, given),
    data: CalendarSchema.parse({ name: 'Family', color: 'coral', invites: 'ask', ...data }),
  };
}

/** A local time `days` from today, as an ISO instant. */
export function at(days: number, hour = 10, minute = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

export function event(
  data: Partial<CalendarEvent> = {},
  given: Envelope & { in?: Entity<Calendar> } = {},
): Entity<CalendarEvent> {
  const parent = given.in;
  return {
    ...envelope(EVENT_TYPE_ID, {
      providerId: parent?.providerId,
      ownerId: parent?.ownerId,
      ...(parent && { parent: { type: CALENDAR_TYPE_ID, id: parent.id } }),
      ...given,
    }),
    data: CalendarEventSchema.parse({
      title: 'Dentist',
      description: null,
      location: null,
      allDay: false,
      start: at(0, 10),
      end: at(0, 11),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      recurrence: null,
      exceptions: [],
      createdBy: { accountId: ME, appId: 'calendar' },
      ...data,
    }),
  };
}

export interface SentRequest {
  method: string;
  path: string;
  search: URLSearchParams;
  body: unknown;
}

export interface CalendarAppOptions {
  calendars?: Entity<Calendar>[];
  events?: Entity<CalendarEvent>[];
  availabilities?: Entity<unknown>[];
  contacts?: Entity<unknown>[];
  busy?: { start: string; end: string; allDay: boolean }[];
  providers?: ProviderSummary[];
  preferences?: Partial<CalendarPreferences>;
  permissions?: DelegablePermission[];
  path?: string;
  /** Answers first: a failure, something slow. */
  intercept?: (request: SentRequest) => Response | undefined;
}

const session = (permissions: DelegablePermission[]): AppSessionState => ({
  status: 'authenticated',
  appId: 'calendar',
  account: accounts[0] as (typeof accounts)[number],
  permissions,
  preferences: DEFAULT_PREFERENCES,
  administrator: false,
  coreUrl: 'http://core.test/',
});

const json = (value: unknown, status = 200) => Response.json(value, { status });
const noContent = () => new Response(null, { status: 204 });
const notFound = () => json({ error: { message: 'Not found.' } }, 404);

/**
 * The web client over a small in-memory platform: the core's entity API through the relay and the
 * calendar's preferences. Writes change it, so refetches see them; every request is recorded.
 */
export function renderCalendarApp({
  calendars = [calendar()],
  events = [],
  availabilities = [],
  contacts = [],
  busy = [],
  providers = [provider('calendar', 'Calendar')],
  preferences,
  permissions = ALL_PERMISSIONS,
  path = '/week',
  intercept,
}: CalendarAppOptions = {}) {
  const state = {
    calendars: [...calendars],
    events: [...events],
    trashed: [] as Entity<unknown>[],
    preferences: {
      weekStart: 'monday',
      eventLength: 60,
      birthdays: true,
      birthdaysColor: 'butter',
      reminder: '1-hour',
      timeZone: null,
      hidden: [],
      ...preferences,
    } as CalendarPreferences,
  };
  const sent: SentRequest[] = [];
  const types = [calendarType, eventType, availabilityType, contactType];

  const listOf = (type: string): Entity<unknown>[] =>
    type === CALENDAR_TYPE_ID
      ? state.calendars
      : type === EVENT_TYPE_ID
        ? state.events
        : type === CONTACT_TYPE_ID
          ? contacts
          : availabilities;

  const result = (entity: Entity<unknown>) => ({
    provider: providers.find((one) => one.id === entity.providerId),
    entity,
  });

  function onEntity(request: SentRequest, type: string, segments: string[]) {
    const { method, body, search } = request;
    const [providerId = '', ownerId, id, kind, operation] = segments;
    const list = listOf(type);
    if (segments.length === 1 && method === 'POST') {
      const parent = search.get('parent')?.split('/')[1];
      const given = {
        providerId,
        ...(parent && { parent: { type: CALENDAR_TYPE_ID, id: parent } }),
      };
      const created =
        type === CALENDAR_TYPE_ID
          ? calendar(body as Partial<Calendar>, given)
          : event(body as Partial<CalendarEvent>, given);
      list.push(created);
      return json(result(created), 201);
    }
    const found = [...list, ...state.trashed].find(
      (one) => one.ownerId === ownerId && one.id === id,
    );
    if (!found) return notFound();
    const at = list.indexOf(found);
    if (kind === 'operations') {
      if (operation === 'trash') state.trashed.push(...list.splice(at, 1));
      if (operation === 'restore') {
        list.push(...state.trashed.splice(state.trashed.indexOf(found), 1));
      }
      if (operation === 'busy-times') return json({ busy });
      if (operation === 'personalize') {
        found.data = { ...(found.data as object), color: (body as { color: string }).color };
      }
      if (operation === 'update-occurrence') {
        const { start, event: input } = body as { start: string; event: Partial<CalendarEvent> };
        const series = found as Entity<CalendarEvent>;
        series.data = { ...series.data, exceptions: [...series.data.exceptions, start] };
        const detached = event(
          { ...input, series: { id: series.id, start } },
          { providerId, parent: series.parent },
        );
        list.push(detached);
        return json(result(detached));
      }
      if (operation === 'respond') {
        const answered = found as Entity<CalendarEvent>;
        answered.data = {
          ...answered.data,
          answer: (body as { answer: CalendarEvent['answer'] }).answer,
        };
        return json(result(answered));
      }
      if (operation === 'notify') return json({ state: 'queued' });
      if (operation === 'export') {
        return new Response('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', {
          headers: { 'content-type': 'text/calendar; charset=utf-8' },
        });
      }
      return noContent();
    }
    if (method === 'PATCH') {
      const parent = search.get('parent');
      list[at] = {
        ...found,
        ...(parent && { parent: { type: CALENDAR_TYPE_ID, id: parent } }),
        data: { ...(found.data as object), ...(body as object) },
      };
      return json(result(list[at] as Entity<unknown>));
    }
    if (method === 'DELETE') {
      list.splice(at, 1);
      return noContent();
    }
    return json(result(found));
  }

  function answer(request: SentRequest): Response {
    const early = intercept?.(request);
    if (early) return early;
    const { method, path: asked, body } = request;
    if (asked === APP_PROTOCOL_PATHS.session) return json(session(permissions));
    if (asked === relayed(CORE_API_PATHS.launcher)) {
      return json({
        entries: [],
        bar: { url: 'http://core.test/bar' },
        administers: false,
        opens: ['mailto'],
      });
    }
    if (asked === '/api/core/changes') {
      return new Response(new ReadableStream(), {
        headers: { 'content-type': 'text/event-stream' },
      });
    }
    if (asked === relayed(CORE_API_PATHS.usageSummary)) {
      return json({ usedBytes: 0, totalBytes: null });
    }
    if (asked.startsWith('/api/core/directory')) return json({ accounts });
    if (asked === relayed(CORE_API_PATHS.entityTypes)) return json({ types });
    if (asked.endsWith('/given-shares')) return json({ shares: [] });
    if (asked.endsWith('/handlers')) return json({ handlers: [] });
    if (asked === CALENDAR_API_PATHS.preferences) {
      if (method === 'PATCH') {
        const {
          deviceTimeZone: _zone,
          language: _language,
          ...change
        } = body as object & {
          deviceTimeZone?: string;
          language?: string;
        };
        state.preferences = { ...state.preferences, ...change };
      }
      return json(state.preferences);
    }
    const prefix = '/api/core/entities/';
    if (asked.startsWith(prefix)) {
      const [type = '', ...segments] = asked
        .slice(prefix.length)
        .split('/')
        .map(decodeURIComponent);
      if (segments.length === 0) return json({ providers, entities: listOf(type) });
      return onEntity(request, type, segments);
    }
    throw new Error(`Unexpected request: ${method} ${asked}`);
  }

  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      const body =
        init?.body instanceof FormData
          ? init.body
          : typeof init?.body === 'string'
            ? (JSON.parse(init.body) as unknown)
            : undefined;
      const request = {
        method: init?.method ?? 'GET',
        path: url.pathname,
        search: url.searchParams,
        body,
      };
      sent.push(request);
      return answer(request);
    }),
  );

  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <PlatformProvider>
        <RouterProvider router={router} />
      </PlatformProvider>
    </QueryClientProvider>,
  );

  const requests = (method: string, part = '') =>
    sent.filter((one) => one.method === method && one.path.includes(part));

  return { router, state, requests };
}

export const eventsPath = fillPath(CORE_API_PATHS.entities, { type: EVENT_TYPE_ID });
