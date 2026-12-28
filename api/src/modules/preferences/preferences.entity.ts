import type { CalendarColor, Reminder } from '@ismou-workspace/calendar-contracts';
import type {
  CalendarReference,
  EventLength,
  WeekStart,
} from '@ismou-workspace/calendar-contracts/api';
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** How each account uses its calendar; no row: the defaults. */
export const preferences = sqliteTable('preferences', {
  accountId: text().primaryKey(),
  weekStart: text().$type<WeekStart>().notNull().default('monday'),
  eventLength: integer().$type<EventLength>().notNull().default(60),
  birthdays: integer({ mode: 'boolean' }).notNull().default(true),
  birthdaysColor: text().$type<CalendarColor>().notNull().default('butter'),
  reminder: text().$type<Reminder>().notNull().default('1-hour'),
  /** `null`: the device's. */
  timeZone: text(),
  /** The last ones a page reported: what is written without one uses them. */
  deviceTimeZone: text(),
  language: text().$type<'en' | 'fr'>().notNull().default('en'),
});

/** The calendars, of any provider and owner, each account keeps out of sight. */
export const hiddenCalendars = sqliteTable(
  'hidden_calendars',
  {
    accountId: text().notNull(),
    type: text().$type<CalendarReference['type']>().notNull(),
    providerId: text().notNull(),
    ownerId: text().notNull(),
    calendarId: text().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.accountId, table.type, table.providerId, table.ownerId, table.calendarId],
    }),
  ],
);
