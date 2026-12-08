import type { CoreChangesClient } from '@ismou-workspace/app-server';
import { type CalendarFields, EVENT_TYPE_ID } from '@ismou-workspace/calendar-contracts';
import { HTTPException } from 'hono/http-exception';
import type { CalendarRepository, StoredCalendar } from './calendar.repository';

export interface CalendarServiceOptions {
  calendars: CalendarRepository;
  /**
   * Reports what changes beyond the calendar the core wrote (live updates, fire and forget): the
   * events a deleted calendar took with it.
   */
  changes: Pick<CoreChangesClient, 'entity'>;
}

/**
 * An owner's calendars. Who else reaches them is the core's business (its shares): a calendar
 * of another owner is indistinguishable from none.
 */
export function createCalendarService({ calendars, changes }: CalendarServiceOptions) {
  function getCalendar(ownerId: string, calendarId: string): StoredCalendar {
    const calendar = calendars.findOwned(ownerId, calendarId);
    if (!calendar) throw new HTTPException(404, { message: 'Calendar not found.' });
    return calendar;
  }

  return {
    getCalendar,

    list(ownerId: string): StoredCalendar[] {
      return calendars.listOwned(ownerId);
    },

    create(ownerId: string, fields: CalendarFields): StoredCalendar {
      return calendars.create(ownerId, fields);
    },

    update(ownerId: string, calendarId: string, fields: CalendarFields): StoredCalendar {
      getCalendar(ownerId, calendarId);
      calendars.update(calendarId, fields);
      return getCalendar(ownerId, calendarId);
    },

    /** Its events go with it (the core drops the shares). */
    delete(ownerId: string, calendarId: string): void {
      getCalendar(ownerId, calendarId);
      calendars.delete(calendarId);
      // The core reports the calendar; its events, all at once, went with it.
      void changes.entity({
        type: EVENT_TYPE_ID,
        ownerId,
        id: null,
        change: 'deleted',
        parentId: calendarId,
      });
    },

    /** The account is gone: its calendars go, with their events. */
    deleteAllOf(ownerId: string): void {
      calendars.deleteOwnedBy(ownerId);
    },
  };
}

export type CalendarService = ReturnType<typeof createCalendarService>;
