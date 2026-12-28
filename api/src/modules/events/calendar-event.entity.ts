import { randomUUID } from 'node:crypto';
import type { Answer, CalendarEvent, Recurrence } from '@ismou-workspace/calendar-contracts';
import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/** A guest as kept: what was written of them. */
export interface StoredGuest {
  name: string | null;
  address: string | null;
  /** What they replied; absent: they weren't asked. */
  answer?: Answer | null;
  /** `DTSTAMP` of the last reply applied: an older one says nothing. */
  answeredStamp?: number;
}

/** What the guests were last told of an event of one's own. */
export interface Told {
  sequence: number;
  timing: string;
  details: string;
  recipients: string[];
  /** Starts of the occurrences cancelled. */
  removed: string[];
  /** Occurrences sent changed, as `<start>|<hash>`. */
  moved: string[];
  /** When it was queued: an older send never overrides a newer one. */
  at: number;
}

/**
 * Events (`calendar.event`), each in one calendar of its owner. A repeating event is one row:
 * its occurrences are its rule's, minus `exceptions`.
 */
export const calendarEvents = sqliteTable(
  'calendar_events',
  {
    id: text()
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    /** Account id of the owner: its calendar's. */
    ownerId: text().notNull(),
    /** Its calendar (`calendars.id`); deleting the calendar deletes its events first. */
    calendarId: text().notNull(),
    title: text().notNull(),
    description: text(),
    location: text(),
    allDay: integer({ mode: 'boolean' }).notNull(),
    /** The first occurrence's start and (exclusive) end. */
    startsAt: integer({ mode: 'timestamp_ms' }).notNull(),
    endsAt: integer({ mode: 'timestamp_ms' }).notNull(),
    /**
     * The last moment any occurrence ends (`null`: never, an endless series): lets a range
     * query skip the series that are over without expanding them.
     */
    lastEndsAt: integer({ mode: 'timestamp_ms' }),
    timeZone: text().notNull(),
    recurrence: text({ mode: 'json' }).$type<Recurrence>(),
    /** Starts (ISO instants) of the occurrences removed from the series. */
    exceptions: text({ mode: 'json' }).$type<string[]>().notNull(),
    guests: text({ mode: 'json' }).$type<StoredGuest[]>().notNull().default(sql`'[]'`),
    /** Set on an occurrence changed alone: its series, and the start it replaces there. */
    seriesId: text(),
    seriesStart: integer({ mode: 'timestamp_ms' }),
    /** Its iCalendar `UID`: `<id>@ismou` when made here, an occurrence's its series'. */
    uid: text().notNull(),
    /** A received occurrence kept without its series: the start it replaces. */
    recurrenceId: integer({ mode: 'timestamp_ms' }),
    sequence: integer().notNull().default(0),
    /** Who invited the owner; `null`: the event is theirs. */
    organizer: text({ mode: 'json' }).$type<CalendarEvent['organizer']>(),
    /** The address the invitation came from: the only one that changes it. */
    organizerSender: text(),
    /** An event of one's own: the address its guests are written from. */
    organizerAddress: text(),
    /** A received event: the address of the owner that was invited. */
    invitedAddress: text(),
    /** The owner's answer to an invitation. */
    answer: text().$type<Answer>(),
    /** `DTSTAMP` last applied. */
    stamp: integer(),
    told: text({ mode: 'json' }).$type<Told>(),
    /** Trashed because its organizer cancelled it: a later invitation brings it back. */
    cancelled: integer({ mode: 'boolean' }).notNull().default(false),
    importBatch: text(),
    /** In the trash since then: hidden until restored, deleted a day later. */
    deletedAt: integer({ mode: 'timestamp_ms' }),
    /** The account and the app that created it. */
    createdByAccountId: text().notNull(),
    createdByAppId: text().notNull(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('calendar_events_owner_index').on(table.ownerId),
    index('calendar_events_calendar_index').on(table.calendarId),
    index('calendar_events_range_index').on(table.startsAt, table.lastEndsAt),
    index('calendar_events_series_index').on(table.seriesId, table.seriesStart),
    index('calendar_events_import_index').on(table.importBatch),
    uniqueIndex('calendar_events_uid_index')
      .on(
        table.ownerId,
        table.uid,
        // `null`s are distinct to SQLite. Written without commas: drizzle-kit splits on them.
        sql`case when ${table.seriesStart} is null then -1 else ${table.seriesStart} end`,
        sql`case when ${table.recurrenceId} is null then -1 else ${table.recurrenceId} end`,
      )
      .where(sql`${table.deletedAt} is null`),
  ],
);
