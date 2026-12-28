import { desc, eq } from 'drizzle-orm';
import type { CalendarDatabase } from '../../database/calendar-database';
import { appSessions } from '../../database/schema';
import type { CalendarEventRepository } from '../events/calendar-event.repository';

/**
 * What the app knows of who an account is: the name and email it signed in with, and the
 * addresses it was invited at or wrote to guests from.
 */
export function createAccountDirectory(
  database: CalendarDatabase,
  events: Pick<CalendarEventRepository, 'addressesOf'>,
) {
  const sessionsOf = (accountId: string) =>
    database
      .select({ email: appSessions.accountEmail, name: appSessions.accountName })
      .from(appSessions)
      .where(eq(appSessions.accountId, accountId))
      .orderBy(desc(appSessions.createdAt))
      .all();

  return {
    addressesOf(accountId: string): Set<string> {
      const emails = sessionsOf(accountId).map(({ email }) => email.toLowerCase());
      return new Set([...emails, ...events.addressesOf(accountId)]);
    },
    nameOf: (accountId: string): string | null => sessionsOf(accountId)[0]?.name ?? null,
  };
}

export type AccountDirectory = ReturnType<typeof createAccountDirectory>;
