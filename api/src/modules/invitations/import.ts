import { randomUUID } from 'node:crypto';
import {
  type ImportResult,
  MAX_ICS_IMPORT_BYTES,
  MAX_ICS_IMPORT_EVENTS,
} from '@ismou-workspace/calendar-contracts';
import { type ReadIcsEvent, readIcs } from '@ismou-workspace/calendar-contracts/ics';
import { HTTPException } from 'hono/http-exception';
import type { CalendarDatabase } from '../../database/calendar-database';
import type { CalendarService } from '../calendars/calendar.service';
import type { CalendarEventRepository, StoredEvent } from '../events/calendar-event.repository';
import type { PreferencesService } from '../preferences/preferences.service';
import type { AccountDirectory } from './account';
import { occurrenceStartOf } from './invitation-state';
import { planFor } from './plan';
import { fieldsOf, overridesOf } from './received';

/* `.ics` files a person brings in: never sends, never tells a guest. */

const UNTITLED = { en: 'Untitled event', fr: 'Événement sans titre' };
/** Changed occurrences kept of one series. */
const MAX_OVERRIDES = 500;

export interface ImportServiceOptions {
  database: CalendarDatabase;
  events: CalendarEventRepository;
  calendars: Pick<CalendarService, 'getCalendar'>;
  preferences: Pick<PreferencesService, 'stored'>;
  account: AccountDirectory;
  /** Tells the pages a calendar's events changed, all at once. */
  changed: (ownerId: string, calendarId: string, change: 'created' | 'deleted') => void;
}

export function createImportService({
  database,
  events,
  calendars,
  preferences,
  account,
  changed,
}: ImportServiceOptions) {
  const newer = (event: ReadIcsEvent, row: StoredEvent) =>
    event.sequence > row.sync.sequence ||
    (event.stamp !== null && Date.parse(event.stamp) > (row.sync.stamp ?? 0));

  /** The events of one `UID` into a calendar. */
  function importOne(
    ownerId: string,
    calendarId: string,
    group: ReadIcsEvent[],
    batch: string,
  ): 'added' | 'updated' | 'skipped' {
    const primary = group.find(({ recurrenceId }) => !recurrenceId) ?? group[0];
    if (!primary || primary.cancelled || primary.event.start === null) return 'skipped';
    const settings = preferences.stored(ownerId);
    const untitled = UNTITLED[settings.language];
    const fields = fieldsOf(primary, untitled);
    if (!fields) return 'skipped';

    const rows = events.listByUid(ownerId, primary.uid);
    const live = rows.filter(({ deletedAt }) => !deletedAt);
    const existing = live.find((row) => (occurrenceStartOf(row) ?? null) === primary.recurrenceId);
    if (live.some((row) => row.calendarId !== calendarId)) return 'skipped';
    if (live.length > 0 && !existing) return 'skipped';
    if (existing && !newer(primary, existing)) return 'skipped';
    // What was thrown away makes room for the file's.
    const thrown = rows.filter(({ deletedAt }) => deletedAt).map(({ id }) => id);
    if (thrown.length > 0) events.delete(thrown);

    const own = account.addressesOf(ownerId);
    const { organizer } = primary;
    const foreign = !!organizer && !own.has(organizer.address);
    const invited = primary.event.guests.find(({ address }) => address && own.has(address));
    const overrides = overridesOf(primary, group)
      .filter(({ cancelled }) => !cancelled)
      .slice(0, MAX_OVERRIDES);
    const removed = group.flatMap((event) =>
      event !== primary && event.recurrenceId ? [event.recurrenceId] : [],
    );
    const syncOf = (event: ReadIcsEvent) => ({
      uid: primary.uid,
      sequence: event.sequence,
      stamp: event.stamp === null ? null : Date.parse(event.stamp),
      organizer: foreign ? { name: organizer.name, address: organizer.address } : null,
      organizerAddress: organizer && !foreign ? organizer.address : null,
      invitedAddress: foreign ? (invited?.address ?? null) : null,
      answer: foreign ? (invited?.answer ?? null) : null,
      guests: event.event.guests,
    });
    const creator = { accountId: ownerId, appId: 'calendar' };
    const recurrence = {
      ...syncOf(primary),
      recurrenceId: primary.recurrenceId ? new Date(primary.recurrenceId) : null,
      exceptions: [...new Set([...primary.event.exceptions, ...removed])],
    };

    let master: StoredEvent;
    if (existing) {
      events.delete(events.listDetached(existing.id).map(({ id }) => id));
      events.update(existing.id, { calendarId, fields, sync: recurrence });
      master = events.findOwned(ownerId, existing.id) as StoredEvent;
    } else {
      master = events.create(ownerId, calendarId, fields, creator, {
        ...recurrence,
        importBatch: batch,
      });
    }
    for (const override of overrides) {
      const changedFields = fieldsOf(override, untitled);
      if (!changedFields) continue;
      events.create(
        ownerId,
        calendarId,
        { ...changedFields, recurrence: null },
        creator,
        { ...syncOf(override), importBatch: existing ? null : batch },
        { id: master.id, start: new Date(override.recurrenceId as string) },
      );
    }
    // Its guests are taken to know of it: the person's next change is what they haven't heard.
    if (!foreign) {
      const detached = events.listDetached(master.id);
      events.patch(master.id, { told: planFor(master, detached, null, own, new Date()).told });
    }
    return existing ? 'updated' : 'added';
  }

  function add(ownerId: string, calendarId: string, read: ReadIcsEvent[]): ImportResult {
    const batch = randomUUID();
    const groups = Map.groupBy(read, ({ uid }) => uid);
    const result = { batch, added: 0, updated: 0, skipped: 0, simplified: 0 };
    database.transaction(() => {
      for (const group of groups.values()) {
        const outcome = importOne(ownerId, calendarId, group, batch);
        result[outcome] += 1;
        if (outcome !== 'skipped' && group.some(({ simplified }) => simplified)) {
          result.simplified += 1;
        }
      }
    });
    if (result.added + result.updated > 0) changed(ownerId, calendarId, 'created');
    return result;
  }

  return {
    add,

    async file(ownerId: string, calendarId: string, file: File): Promise<ImportResult> {
      calendars.getCalendar(ownerId, calendarId);
      const tooLarge = () =>
        new HTTPException(413, { message: 'This file is too large (5 MB at most).' });
      if (file.size > MAX_ICS_IMPORT_BYTES) throw tooLarge();
      const settings = preferences.stored(ownerId);
      const read = readIcs(await file.text(), {
        timeZone: settings.timeZone ?? settings.deviceTimeZone ?? 'UTC',
        as: 'import',
      });
      if (!read.readable) {
        throw new HTTPException(400, { message: 'This file isn’t a calendar.' });
      }
      if (read.events.length > MAX_ICS_IMPORT_EVENTS) throw tooLarge();
      const result = add(ownerId, calendarId, read.events);
      return { ...result, skipped: result.skipped + read.skipped };
    },

    /** Trashes what an import added; what it replaced stays replaced. */
    undo(ownerId: string, calendarId: string, batch: string): void {
      calendars.getCalendar(ownerId, calendarId);
      const added = events.listByImport(ownerId, calendarId, batch);
      if (added.length === 0) return;
      events.setDeletedAt(
        added.map(({ id }) => id),
        new Date(),
      );
      changed(ownerId, calendarId, 'deleted');
    },
  };
}

export type ImportService = ReturnType<typeof createImportService>;
