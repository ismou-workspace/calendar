import type {
  CalendarPreferences,
  CalendarReference,
} from '@ismou-workspace/calendar-contracts/api';
import { asc, eq } from 'drizzle-orm';
import type { CalendarDatabase } from '../../database/calendar-database';
import { hiddenCalendars, preferences } from './preferences.entity';

/** What the preferences' row holds: all of them but the hidden calendars. */
export type StoredPreferences = Omit<CalendarPreferences, 'hidden'> & {
  deviceTimeZone: string | null;
  language: 'en' | 'fr';
};

export function createPreferencesRepository(database: CalendarDatabase) {
  return {
    find(accountId: string): StoredPreferences | undefined {
      const row = database
        .select()
        .from(preferences)
        .where(eq(preferences.accountId, accountId))
        .get();
      if (!row) return undefined;
      const { accountId: _accountId, ...stored } = row;
      return stored;
    },

    save(accountId: string, values: StoredPreferences): void {
      database
        .insert(preferences)
        .values({ accountId, ...values })
        .onConflictDoUpdate({ target: preferences.accountId, set: values })
        .run();
    },

    hiddenOf(accountId: string): CalendarReference[] {
      return database
        .select()
        .from(hiddenCalendars)
        .where(eq(hiddenCalendars.accountId, accountId))
        .orderBy(asc(hiddenCalendars.calendarId))
        .all()
        .map(({ type, providerId, ownerId, calendarId }) => ({
          type,
          providerId,
          ownerId,
          id: calendarId,
        }));
    },

    replaceHidden(accountId: string, hidden: readonly CalendarReference[]): void {
      database.transaction((transaction) => {
        transaction.delete(hiddenCalendars).where(eq(hiddenCalendars.accountId, accountId)).run();
        for (const { type, providerId, ownerId, id } of hidden) {
          transaction
            .insert(hiddenCalendars)
            .values({ accountId, type, providerId, ownerId, calendarId: id })
            .onConflictDoNothing()
            .run();
        }
      });
    },

    deleteForAccount(accountId: string): void {
      database.delete(preferences).where(eq(preferences.accountId, accountId)).run();
      database.delete(hiddenCalendars).where(eq(hiddenCalendars.accountId, accountId)).run();
    },
  };
}

export type PreferencesRepository = ReturnType<typeof createPreferencesRepository>;
