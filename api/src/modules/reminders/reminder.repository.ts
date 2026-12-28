import type { Reminder } from '@ismou-workspace/calendar-contracts';
import { and, eq, lt } from 'drizzle-orm';
import type { CalendarDatabase } from '../../database/calendar-database';
import { eventReminders, sentReminders } from './reminder.entity';

/** One reminder sent: of an occurrence, to an account. */
export interface SentReminder {
  eventId: string;
  accountId: string;
  occurrenceStart: Date;
}

export function createReminderRepository(database: CalendarDatabase) {
  const row = (eventId: string, accountId: string) =>
    and(eq(eventReminders.eventId, eventId), eq(eventReminders.accountId, accountId));

  const sent = ({ eventId, accountId, occurrenceStart }: SentReminder) =>
    and(
      eq(sentReminders.eventId, eventId),
      eq(sentReminders.accountId, accountId),
      eq(sentReminders.occurrenceStart, occurrenceStart),
    );

  return {
    /** What `accountId` chose, by event. */
    of(accountId: string): Map<string, Reminder> {
      const rows = database
        .select()
        .from(eventReminders)
        .where(eq(eventReminders.accountId, accountId))
        .all();
      return new Map(rows.map(({ eventId, reminder }) => [eventId, reminder]));
    },

    /** Every choice made for one event. */
    listAll(): { eventId: string; accountId: string; reminder: Reminder }[] {
      return database.select().from(eventReminders).all();
    },

    /** The reader's own reminder; `null` follows their settings. */
    set(eventId: string, accountId: string, reminder: Reminder | null): void {
      if (reminder === null) {
        database.delete(eventReminders).where(row(eventId, accountId)).run();
        return;
      }
      database
        .insert(eventReminders)
        .values({ eventId, accountId, reminder })
        .onConflictDoUpdate({
          target: [eventReminders.eventId, eventReminders.accountId],
          set: { reminder },
        })
        .run();
    },

    /** Whether it wasn't sent yet: it is now. */
    markSent(reminder: SentReminder): boolean {
      return (
        database
          .insert(sentReminders)
          .values({ ...reminder, sentAt: new Date() })
          .onConflictDoNothing()
          .run().changes > 0
      );
    },

    unmarkSent(reminder: SentReminder): void {
      database.delete(sentReminders).where(sent(reminder)).run();
    },

    purgeSent(before: Date): void {
      database.delete(sentReminders).where(lt(sentReminders.sentAt, before)).run();
    },

    deleteForAccount(accountId: string): void {
      database.delete(eventReminders).where(eq(eventReminders.accountId, accountId)).run();
      database.delete(sentReminders).where(eq(sentReminders.accountId, accountId)).run();
    },
  };
}

export type ReminderRepository = ReturnType<typeof createReminderRepository>;
