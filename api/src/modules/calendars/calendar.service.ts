import type { CoreChangesClient } from '@ismou-workspace/app-server';
import {
  AVAILABILITY_TYPE_ID,
  CALENDAR_TYPE_ID,
  type CalendarColor,
  type CalendarFields,
  EVENT_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import type { ReportedEntityChange } from '@ismou-workspace/contracts';
import { HTTPException } from 'hono/http-exception';
import type { CalendarRepository, StoredCalendar } from './calendar.repository';

export interface CalendarServiceOptions {
  calendars: CalendarRepository;
  /** What changes beside what the core wrote, for live updates (fire and forget). */
  changes: Pick<CoreChangesClient, 'entity'>;
}

// Never a 404 for a trashed calendar: the core would drop its shares.
const deleted = () => new HTTPException(409, { message: 'This calendar was deleted.' });

/**
 * An owner's calendars. Who else reaches them is the core's business (its shares): a calendar
 * of another owner is indistinguishable from none.
 */
export function createCalendarService({ calendars, changes }: CalendarServiceOptions) {
  function getCalendar(ownerId: string, calendarId: string): StoredCalendar {
    const calendar = calendars.findOwned(ownerId, calendarId);
    if (!calendar) throw new HTTPException(404, { message: 'Calendar not found.' });
    if (calendar.deletedAt) throw deleted();
    return calendar;
  }

  /** The events of a calendar, all at once: they changed with it. */
  function reportEvents(ownerId: string, calendarId: string, change: ReportedEntityChange) {
    void changes.entity({
      type: EVENT_TYPE_ID,
      ownerId,
      id: null,
      change,
      parentId: calendarId,
    });
  }

  /** The busy times are a second type over the same calendar. */
  function reportAvailability(ownerId: string, calendarId: string, change: ReportedEntityChange) {
    void changes.entity({
      type: AVAILABILITY_TYPE_ID,
      ownerId,
      id: calendarId,
      change,
      parentId: null,
    });
  }

  function reportCalendar(ownerId: string, calendarId: string, change: ReportedEntityChange) {
    void changes.entity({
      type: CALENDAR_TYPE_ID,
      ownerId,
      id: calendarId,
      change,
      parentId: null,
    });
  }

  /** The reader's own colour: the calendar, its events and its busy times look different. */
  function personalize(
    ownerId: string,
    calendarId: string,
    readerId: string,
    color: CalendarColor | null,
  ): void {
    getCalendar(ownerId, calendarId);
    calendars.setColor(calendarId, readerId, color);
    // The platform reports nothing for what only needs `read`.
    reportCalendar(ownerId, calendarId, 'updated');
    reportEvents(ownerId, calendarId, 'updated');
    reportAvailability(ownerId, calendarId, 'updated');
  }

  return {
    getCalendar,
    personalize,

    list(ownerId: string): StoredCalendar[] {
      return calendars.listOwned(ownerId);
    },

    /** Each of the owner's calendars in the colour `readerId` sees it in. */
    colorsFor(ownerId: string, readerId: string): Map<string, CalendarColor> {
      const own = calendars.colorsOf(readerId);
      return new Map(
        calendars.listOwned(ownerId).map(({ id, color }) => [id, own.get(id) ?? color]),
      );
    },

    create(ownerId: string, fields: CalendarFields): StoredCalendar {
      return calendars.create(ownerId, fields);
    },

    /** A colour set by anyone but the owner is their own: the others' stays. */
    update(
      ownerId: string,
      calendarId: string,
      readerId: string,
      { name, color }: CalendarFields,
    ): StoredCalendar {
      getCalendar(ownerId, calendarId);
      if (readerId === ownerId) {
        calendars.update(calendarId, { name, color });
        calendars.setColor(calendarId, ownerId, null);
        reportEvents(ownerId, calendarId, 'updated');
      } else {
        calendars.update(calendarId, { name });
        personalize(ownerId, calendarId, readerId, color);
      }
      reportAvailability(ownerId, calendarId, 'updated');
      return getCalendar(ownerId, calendarId);
    },

    /** Out of sight with its events, until restored: the shares stay. */
    trash(ownerId: string, calendarId: string): void {
      getCalendar(ownerId, calendarId);
      calendars.setDeletedAt(calendarId, new Date());
      reportEvents(ownerId, calendarId, 'deleted');
      reportAvailability(ownerId, calendarId, 'updated');
    },

    restore(ownerId: string, calendarId: string): void {
      const calendar = calendars.findOwned(ownerId, calendarId);
      if (!calendar) throw new HTTPException(404, { message: 'Calendar not found.' });
      if (!calendar.deletedAt) return;
      calendars.setDeletedAt(calendarId, null);
      reportEvents(ownerId, calendarId, 'created');
      reportAvailability(ownerId, calendarId, 'updated');
    },

    /** For good, its events with it (the core drops the shares). */
    delete(ownerId: string, calendarId: string): void {
      if (!calendars.findOwned(ownerId, calendarId)) {
        throw new HTTPException(404, { message: 'Calendar not found.' });
      }
      calendars.delete(calendarId);
      // The core reports the calendar; what went with it, the app does.
      reportEvents(ownerId, calendarId, 'deleted');
      reportAvailability(ownerId, calendarId, 'deleted');
    },

    /** Deletes for good the calendars trashed before `before`, and tells the pages. */
    purgeTrashed(before: Date, ownerId?: string): number {
      const purged = calendars.deleteTrashed(before, ownerId);
      for (const calendar of purged) {
        reportCalendar(calendar.ownerId, calendar.id, 'deleted');
        reportEvents(calendar.ownerId, calendar.id, 'deleted');
        reportAvailability(calendar.ownerId, calendar.id, 'deleted');
      }
      return purged.length;
    },

    sizes: (ownerId: string) => calendars.sizesByOwner(ownerId),

    /** The account is gone: its calendars go, with their events. */
    deleteAllOf(ownerId: string): void {
      calendars.deleteOwnedBy(ownerId);
    },
  };
}

export type CalendarService = ReturnType<typeof createCalendarService>;
