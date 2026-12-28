import type { ProviderCall, TypeProvider } from '@ismou-workspace/app-server';
import {
  CALENDAR_TYPE_ID,
  CalendarEventInputSchema,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
  EventListParamsSchema,
  EventNotificationSchema,
  EventReminderSchema,
  EventResponseSchema,
  EventSearchParamsSchema,
  EventWithParamsSchema,
  MAX_EVENT_RANGE_DAYS,
  MAX_EVENT_SEARCH_RESULTS,
  OccurrenceReferenceSchema,
  OccurrenceUpdateSchema,
} from '@ismou-workspace/calendar-contracts';
import type { ProviderEntity } from '@ismou-workspace/contracts';
import { HTTPException } from 'hono/http-exception';
import {
  done,
  operationBody,
  parseInput,
  requireMethod,
  sharedCalendarOf,
} from '../calendars/calendar.providers';
import type { AnswerService } from '../invitations/answers';
import type { NotifyService } from '../invitations/notify.service';
import type { EventEnvelope } from './calendar-event.envelope';
import type { EventScope } from './calendar-event.repository';
import type { CalendarEventService } from './calendar-event.service';
import { createCalendarEventTools } from './calendar-event.tools';

const DAY_MS = 86_400_000;

export interface CalendarEventProviderOptions {
  /** Reached once requests come in: the calendars' service takes the platform's changes. */
  calendarEventService: () => CalendarEventService;
  envelope: EventEnvelope;
  /** Keeps the reader's own reminder; `null` follows their settings. */
  remind: (eventId: string, accountId: string, reminder: EventReminder) => void;
  /** What the platform doesn't report itself: a change needing `read`, a second event. */
  changed: (ownerId: string, eventId: string) => void;
  /** Where an event goes when no calendar is named. */
  defaultCalendarOf: (ownerId: string) => string | undefined;
  notify: () => Pick<NotifyService, 'notify'>;
  answers: () => Pick<AnswerService, 'respond'>;
}

// Mail leaves from the owner's mailbox only.
function requireOwner({ ownerId, actorId }: ProviderCall): void {
  if (actorId !== ownerId) {
    throw new HTTPException(403, { message: 'Only the event’s owner sends about it.' });
  }
}

type EventReminder = ReturnType<typeof EventReminderSchema.parse>['reminder'];

/**
 * `calendar.event`, as the core reaches it: the owner's events, in its calendars. A list takes
 * a range, words or people, and returns series whole.
 */
export function createCalendarEventProvider({
  calendarEventService: service,
  envelope,
  remind,
  changed,
  defaultCalendarOf,
  notify,
  answers,
}: CalendarEventProviderOptions): TypeProvider {
  /** The events a call reaches; `null`: it goes through a share that holds none. */
  function scopeOf(call: ProviderCall): EventScope | null {
    const { within } = call;
    if (!within) return {};
    if (within.type === EVENT_TYPE_ID) return { eventId: within.id };
    const calendarId = sharedCalendarOf(call);
    return calendarId === undefined ? null : { calendarId };
  }

  function refuseParams(): never {
    throw new HTTPException(400, {
      message: 'Expected a range (`from` and `to`), words to search or `with` addresses.',
    });
  }

  function list(call: ProviderCall, params: Record<string, string>): ProviderEntity[] {
    const { ownerId, actorId } = call;
    const scope = scopeOf(call);
    if (!scope) return [];
    const asked = ['search', 'with', 'from'].filter((name) => params[name] !== undefined);
    if (asked.length !== 1) refuseParams();
    const answer = (events: ReturnType<CalendarEventService['list']>, limit?: number) =>
      envelope.many(
        ownerId,
        actorId,
        events.slice(0, limit ?? MAX_EVENT_SEARCH_RESULTS),
        undefined,
        call.appId,
      );

    if (params.search !== undefined) {
      const parsed = EventSearchParamsSchema.safeParse(params);
      if (!parsed.success) refuseParams();
      return answer(service().search(ownerId, parsed.data.search, scope), parsed.data.limit);
    }
    if (params.with !== undefined) {
      const parsed = EventWithParamsSchema.safeParse(params);
      if (!parsed.success) refuseParams();
      return answer(service().withGuests(ownerId, parsed.data.with, scope), parsed.data.limit);
    }
    const parsed = EventListParamsSchema.safeParse(params);
    if (!parsed.success) refuseParams();
    const range = { from: new Date(parsed.data.from), to: new Date(parsed.data.to) };
    if (range.to.getTime() - range.from.getTime() > MAX_EVENT_RANGE_DAYS * DAY_MS) {
      throw new HTTPException(400, {
        message: `A range spans ${MAX_EVENT_RANGE_DAYS} days at most.`,
      });
    }
    const events = service()
      .list(ownerId, range, scope)
      .slice(0, parsed.data.limit ?? MAX_EVENT_SEARCH_RESULTS);
    return envelope.many(ownerId, actorId, events, range, call.appId);
  }

  return {
    list: async (call, params) => list(call, params),
    read: async ({ ownerId, actorId, appId }, eventId) =>
      envelope.one(actorId, service().getEvent(ownerId, eventId), appId),

    /** From its own row, trashed or not: who shares what it lies in hears of its changes. */
    ancestors: async ({ ownerId }, eventId) => {
      const stored = service().find(ownerId, eventId);
      if (!stored) throw new HTTPException(404, { message: 'Event not found.' });
      const { series } = stored.event;
      return [
        ...(series ? [{ type: EVENT_TYPE_ID, id: series.id }] : []),
        { type: CALENDAR_TYPE_ID, id: stored.calendarId },
      ];
    },
    contains: async ({ ownerId }, ancestor, eventId) => {
      if (ancestor.type === CALENDAR_TYPE_ID) {
        return service().isIn(ownerId, eventId, { calendarId: ancestor.id });
      }
      return (
        ancestor.type === EVENT_TYPE_ID &&
        service().isIn(ownerId, eventId, { seriesId: ancestor.id })
      );
    },

    create: async ({ ownerId, actorId, appId }, calendarId, input) => {
      if (calendarId === null)
        throw new HTTPException(400, { message: 'An event is created in a calendar.' });
      const fields = await parseInput(CalendarEventInputSchema, input);
      const creator = { accountId: actorId, appId };
      return envelope.one(actorId, service().create(ownerId, calendarId, fields, creator));
    },
    update: async ({ ownerId, actorId }, eventId, { parentId, input }) => {
      const fields = input ? await parseInput(CalendarEventInputSchema, input) : undefined;
      const change = { calendarId: parentId, fields };
      return envelope.one(actorId, service().update(ownerId, eventId, change));
    },
    delete: async ({ ownerId }, eventId) => service().delete(ownerId, eventId),

    tools: createCalendarEventTools({
      service,
      envelope,
      defaultCalendarOf,
      changed,
      notify,
      answers,
      requireOwner,
    }),

    operations: {
      [EVENT_OPERATIONS.deleteOccurrence]: async ({ ownerId }, eventId, request) => {
        const { start } = await operationBody(OccurrenceReferenceSchema, request);
        service().deleteOccurrence(ownerId, eventId, new Date(start));
        return done();
      },
      [EVENT_OPERATIONS.updateOccurrence]: async ({ ownerId, actorId }, eventId, request) => {
        const { start, event } = await operationBody(OccurrenceUpdateSchema, request);
        const made = service().updateOccurrence(ownerId, eventId, new Date(start), event);
        return Response.json(envelope.one(actorId, made));
      },
      [EVENT_OPERATIONS.restoreOccurrence]: async ({ ownerId }, eventId, request) => {
        const { start } = await operationBody(OccurrenceReferenceSchema, request);
        service().restoreOccurrence(ownerId, eventId, new Date(start));
        return done();
      },
      [EVENT_OPERATIONS.remind]: async ({ ownerId, actorId }, eventId, request) => {
        const { reminder } = await operationBody(EventReminderSchema, request);
        service().getEvent(ownerId, eventId);
        remind(eventId, actorId, reminder);
        changed(ownerId, eventId);
        return done();
      },
      [EVENT_OPERATIONS.trash]: async ({ ownerId }, eventId, request) => {
        requireMethod(request, 'POST');
        service().trash(ownerId, eventId);
        return done();
      },
      [EVENT_OPERATIONS.restore]: async ({ ownerId }, eventId, request) => {
        requireMethod(request, 'POST');
        service().restore(ownerId, eventId);
        return done();
      },
      /** The series whole: only what its guests haven't heard is sent. */
      [EVENT_OPERATIONS.notify]: async (call, eventId, request) => {
        await operationBody(EventNotificationSchema, request);
        requireOwner(call);
        return Response.json(notify().notify(call.ownerId, eventId));
      },
      [EVENT_OPERATIONS.respond]: async (call, eventId, request) => {
        const { answer, occurrence } = await operationBody(EventResponseSchema, request);
        requireOwner(call);
        const stored = service().getEvent(call.ownerId, eventId);
        const answered = answers().respond(stored, answer, occurrence);
        return Response.json(envelope.one(call.actorId, answered));
      },
    },
  };
}
