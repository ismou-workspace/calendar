import { TZDate } from '@date-fns/tz';
import type { TypeProvider } from '@ismou-workspace/app-server';
import {
  CALENDAR_TYPE_ID,
  CalendarEventInputSchema,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
  EventListParamsSchema,
  EventSearchParamsSchema,
  MAX_EVENT_RANGE_DAYS,
  OccurrenceDeletionSchema,
} from '@ismou-workspace/calendar-contracts';
import type { ProviderEntity } from '@ismou-workspace/contracts';
import { HTTPException } from 'hono/http-exception';
import { parseInput, sharedCalendarOf } from '../calendars/calendar.providers';
import type { EventScope, StoredEvent } from './calendar-event.repository';
import type { CalendarEventService } from './calendar-event.service';

/** The web client's query parameter of the day it shows (`CALENDAR_WEB_PARAMS.date`). */
const DATE_PARAM = 'date';
const DAY_MS = 86_400_000;

export interface CalendarEventProviderOptions {
  /** The calendar app's public origin: its web client shows an event on its day. */
  appUrl: string;
  /** Reached once requests come in: the calendars' service takes the platform's changes. */
  calendarEventService: () => CalendarEventService;
}

/**
 * `calendar.event`, as the core reaches it: the owner's events, in its calendars. A list takes
 * a range (`EventListParams`) or a search at any date (`EventSearchParams`), and returns series
 * whole.
 */
export function createCalendarEventProvider({
  appUrl,
  calendarEventService: service,
}: CalendarEventProviderOptions): TypeProvider {
  const toEntity = ({
    id,
    calendarId,
    event,
    createdAt,
    updatedAt,
  }: StoredEvent): ProviderEntity => {
    // Its first day, in its own zone: where the calendar opens to show it.
    const day = new TZDate(event.start, event.timeZone).toISOString().slice(0, 10);
    const url = new URL(`${appUrl}/?${new URLSearchParams({ [DATE_PARAM]: day })}`);
    return {
      id,
      parentId: calendarId,
      url: url.href,
      createdAt: createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
      data: event,
    };
  };

  return {
    list: async (call, params) => {
      const { ownerId, within } = call;
      let scope: EventScope = {};
      if (within) {
        scope =
          within.type === EVENT_TYPE_ID
            ? { eventId: within.id }
            : { calendarId: sharedCalendarOf(call) };
        // A share of something else than a calendar or an event reaches no event.
        if (scope.eventId === undefined && scope.calendarId === undefined) return [];
      }
      if (params.search !== undefined) {
        const parsed = EventSearchParamsSchema.safeParse(params);
        if (!parsed.success) {
          throw new HTTPException(400, {
            message: 'Expected words to search, 100 characters at most.',
          });
        }
        return service().search(ownerId, parsed.data.search, scope).map(toEntity);
      }
      const parsed = EventListParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new HTTPException(400, {
          message: 'Expected a range (`from` and `to`) or a search.',
        });
      }
      const range = { from: new Date(parsed.data.from), to: new Date(parsed.data.to) };
      if (range.to.getTime() - range.from.getTime() > MAX_EVENT_RANGE_DAYS * DAY_MS) {
        throw new HTTPException(400, {
          message: `A range spans ${MAX_EVENT_RANGE_DAYS} days at most.`,
        });
      }
      return service().list(ownerId, range, scope).map(toEntity);
    },
    read: async ({ ownerId }, eventId) => toEntity(service().getEvent(ownerId, eventId)),
    /** Its calendar, from its own row: the calendar has no parent. */
    ancestors: async ({ ownerId }, eventId) => [
      { type: CALENDAR_TYPE_ID, id: service().getEvent(ownerId, eventId).calendarId },
    ],
    create: async ({ ownerId, actorId, appId }, calendarId, input) => {
      if (calendarId === null)
        throw new HTTPException(400, { message: 'An event is created in a calendar.' });
      const fields = await parseInput(CalendarEventInputSchema, input);
      return toEntity(service().create(ownerId, calendarId, fields, { accountId: actorId, appId }));
    },
    update: async ({ ownerId }, eventId, { parentId, input }) => {
      const fields = input ? await parseInput(CalendarEventInputSchema, input) : undefined;
      return toEntity(service().update(ownerId, eventId, { calendarId: parentId, fields }));
    },
    delete: async ({ ownerId }, eventId) => service().delete(ownerId, eventId),
    operations: {
      /** POST `OccurrenceDeletion` → 204. */
      [EVENT_OPERATIONS.deleteOccurrence]: async ({ ownerId }, eventId, request) => {
        if (request.method !== 'POST') {
          throw new HTTPException(405, { message: 'Remove an occurrence with POST.' });
        }
        const body: unknown = await request.json().catch(() => undefined);
        const parsed = OccurrenceDeletionSchema.safeParse(body);
        if (!parsed.success) {
          throw new HTTPException(400, { message: 'Expected the start of an occurrence.' });
        }
        service().deleteOccurrence(ownerId, eventId, new Date(parsed.data.start));
        return new Response(null, { status: 204 });
      },
    },
    contains: async ({ ownerId }, ancestor, eventId) =>
      ancestor.type === CALENDAR_TYPE_ID && service().isIn(ownerId, eventId, ancestor.id),
  };
}
