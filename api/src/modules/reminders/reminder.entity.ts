import type { Reminder } from '@ismou-workspace/calendar-contracts';
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { calendarEvents } from '../events/calendar-event.entity';

/** The reminder a reader chose for one event; no row: the owner's preference, or none. */
export const eventReminders = sqliteTable(
  'event_reminders',
  {
    eventId: text()
      .notNull()
      .references(() => calendarEvents.id, { onDelete: 'cascade' }),
    accountId: text().notNull(),
    reminder: text().$type<Reminder>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.accountId] })],
);

/** The reminders already sent, so that each goes once. */
export const sentReminders = sqliteTable(
  'sent_reminders',
  {
    eventId: text().notNull(),
    accountId: text().notNull(),
    occurrenceStart: integer({ mode: 'timestamp_ms' }).notNull(),
    sentAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.accountId, table.occurrenceStart] })],
);
