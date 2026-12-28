import { randomUUID } from 'node:crypto';
import type { CalendarColor } from '@ismou-workspace/calendar-contracts';
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** A named, coloured set of events of one owner (`calendar.calendar`). */
export const calendars = sqliteTable(
  'calendars',
  {
    id: text()
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    /** Account id (OIDC `sub`) of the owner. */
    ownerId: text().notNull(),
    name: text().notNull(),
    color: text().$type<CalendarColor>().notNull(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
    /** In the trash since then: hidden with its events until restored, deleted a day later. */
    deletedAt: integer({ mode: 'timestamp_ms' }),
  },
  (table) => [index('calendars_owner_id_index').on(table.ownerId)],
);

/** The colour a reader chose for a calendar, their own or one shared with them. */
export const calendarColors = sqliteTable(
  'calendar_colors',
  {
    calendarId: text()
      .notNull()
      .references(() => calendars.id, { onDelete: 'cascade' }),
    accountId: text().notNull(),
    color: text().$type<CalendarColor>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.calendarId, table.accountId] }),
    index('calendar_colors_account_id_index').on(table.accountId),
  ],
);
