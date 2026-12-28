import { type IcsEvent, icsFileName, icsOf } from '@ismou-workspace/calendar-contracts/ics';
import type { ExportFile } from '@ismou-workspace/server-kit';
import type { StoredCalendar } from '../calendars/calendar.repository';
import type { CalendarService } from '../calendars/calendar.service';
import type { StoredEvent } from '../events/calendar-event.repository';
import type { CalendarEventService } from '../events/calendar-event.service';
import type { AccountDirectory } from '../invitations/account';
import { icsEventOf } from '../invitations/plan';

export type CalendarIcsOf = (accountId: string, calendar: StoredCalendar) => CalendarIcs;

export interface CalendarIcsOptions {
  events: Pick<CalendarEventService, 'inCalendar'>;
  account: Pick<AccountDirectory, 'nameOf'>;
}

/** A calendar as its `.ics` bytes, and the last time anything in it changed. */
export interface CalendarIcs {
  content: Uint8Array;
  modifiedAt: Date;
}

/**
 * One calendar as an `.ics` file: all its events, series whole, as the file holds them: their real
 * `UID`, who organizes them, what each guest answered.
 */
export function createCalendarIcs({ events, account }: CalendarIcsOptions) {
  function itemOf(stored: StoredEvent): IcsEvent {
    const item = icsEventOf(stored);
    const { organizerAddress } = stored.sync;
    if (stored.event.organizer || !organizerAddress || stored.event.guests.length === 0) {
      return item;
    }
    const organizer = { name: account.nameOf(stored.ownerId), address: organizerAddress };
    return { ...item, event: { ...item.event, organizer } };
  }

  return function icsOfCalendar(accountId: string, calendar: StoredCalendar): CalendarIcs {
    const stored = events.inCalendar(accountId, calendar.id);
    const content = new TextEncoder().encode(icsOf(calendar, stored.map(itemOf)));
    const modifiedAt = new Date(
      Math.max(...[calendar, ...stored].map(({ updatedAt }) => updatedAt.getTime())),
    );
    return { content, modifiedAt };
  };
}

export interface CalendarExportOptions extends CalendarIcsOptions {
  calendars: Pick<CalendarService, 'list'>;
}

/**
 * An account's calendars as `.ics` files, one each, written one at a time: its own only, those
 * of other providers and those shared with it staying with whoever keeps them.
 */
export function createCalendarExport({ calendars, ...options }: CalendarExportOptions) {
  const icsOfCalendar = createCalendarIcs(options);

  return async function* files(accountId: string): AsyncGenerator<ExportFile> {
    const taken = new Set<string>();
    for (const calendar of calendars.list(accountId)) {
      let path = icsFileName(calendar.name);
      for (let copy = 2; taken.has(path.toLowerCase()); copy++) {
        path = icsFileName(`${calendar.name} (${copy})`);
      }
      taken.add(path.toLowerCase());

      const { content, modifiedAt } = icsOfCalendar(accountId, calendar);
      yield { path, modifiedAt, size: content.length, content };
    }
  };
}
