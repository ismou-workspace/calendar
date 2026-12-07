import {
  type CalendarEventFields,
  eventSearchRank,
  type InstantRange,
  isOccurrenceStart,
  MAX_EVENT_SEARCH_RESULTS,
} from '@ismou-workspace/calendar-contracts';
import { HTTPException } from 'hono/http-exception';
import type { CalendarService } from '../calendars/calendar.service';
import type {
  CalendarEventRepository,
  EventCreator,
  EventScope,
  StoredEvent,
} from './calendar-event.repository';

export interface CalendarEventServiceOptions {
  events: CalendarEventRepository;
  /** An event lives in a calendar of its owner. */
  calendars: Pick<CalendarService, 'getCalendar'>;
}

/** What an update changes: the calendar it moves to, its fields, or both. */
export interface EventChange {
  calendarId: string | undefined;
  fields: CalendarEventFields | undefined;
}

/** An owner's events, in its calendars. An event of another owner is indistinguishable from none. */
export function createCalendarEventService({ events, calendars }: CalendarEventServiceOptions) {
  function getEvent(ownerId: string, eventId: string): StoredEvent {
    const event = events.findOwned(ownerId, eventId);
    if (!event) throw new HTTPException(404, { message: 'Event not found.' });
    return event;
  }

  return {
    getEvent,

    /** The events (series whole) overlapping the range, in `scope`. */
    list(ownerId: string, range: InstantRange, scope?: EventScope): StoredEvent[] {
      return events.listInRange(ownerId, range, scope);
    },

    /**
     * The events (series whole) in `scope` at any date whose title, location or notes hold every
     * word of `search`: those matching by their title first, then by start.
     */
    search(ownerId: string, search: string, scope?: EventScope): StoredEvent[] {
      return (
        events
          .listAll(ownerId, scope)
          .flatMap((stored) => {
            const rank = eventSearchRank(stored.event, search);
            return rank === undefined ? [] : [{ stored, rank }];
          })
          // A stable sort: the same rank keeps the order by start.
          .sort((left, right) => left.rank - right.rank)
          .slice(0, MAX_EVENT_SEARCH_RESULTS)
          .map(({ stored }) => stored)
      );
    },

    /** Whether the owner's event lies in its calendar `calendarId`. */
    isIn(ownerId: string, eventId: string, calendarId: string): boolean {
      return events.findOwned(ownerId, eventId)?.calendarId === calendarId;
    },

    create(
      ownerId: string,
      calendarId: string,
      fields: CalendarEventFields,
      creator: EventCreator,
    ): StoredEvent {
      calendars.getCalendar(ownerId, calendarId);
      return events.create(ownerId, calendarId, fields, creator);
    },

    /** Replaces the whole series, and moves it to another calendar of the owner. */
    update(ownerId: string, eventId: string, { calendarId, fields }: EventChange): StoredEvent {
      const event = getEvent(ownerId, eventId);
      if (calendarId !== undefined) calendars.getCalendar(ownerId, calendarId);
      events.update(event, { calendarId: calendarId ?? event.calendarId, fields });
      return getEvent(ownerId, eventId);
    },

    /** The whole series. */
    delete(ownerId: string, eventId: string): void {
      getEvent(ownerId, eventId);
      events.delete(eventId);
    },

    /** Removes the occurrence of a series starting at `start`; the others stay. */
    deleteOccurrence(ownerId: string, eventId: string, start: Date): void {
      const { event } = getEvent(ownerId, eventId);
      // Not a 404: that would tell the core the event itself is gone.
      if (!event.recurrence || !isOccurrenceStart(event, start)) {
        throw new HTTPException(400, { message: 'This occurrence does not exist.' });
      }
      events.setExceptions(eventId, [...event.exceptions, start.toISOString()]);
    },
  };
}

export type CalendarEventService = ReturnType<typeof createCalendarEventService>;
