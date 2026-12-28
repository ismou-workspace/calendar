import type { CoreChangesClient } from '@ismou-workspace/app-server';
import {
  CALENDAR_TOPICS,
  type CalendarPreferences,
  type CalendarReference,
} from '@ismou-workspace/calendar-contracts/api';
import type { PreferencesRepository, StoredPreferences } from './preferences.repository';

const DEFAULTS: StoredPreferences = {
  weekStart: 'monday',
  eventLength: 60,
  birthdays: true,
  birthdaysColor: 'butter',
  reminder: '1-hour',
  timeZone: null,
  deviceTimeZone: null,
  language: 'en',
};

/** What can change: any field, and the hidden calendars. */
export type PreferencesChange = Partial<StoredPreferences & { hidden: CalendarReference[] }>;

export interface PreferencesServiceOptions {
  preferences: PreferencesRepository;
  /** Tells the account's pages its preferences changed (fire and forget). */
  changes: Pick<CoreChangesClient, 'topic'>;
}

/** How each account uses its calendar: the only writer of it. */
export function createPreferencesService({ preferences, changes }: PreferencesServiceOptions) {
  const stored = (accountId: string): StoredPreferences => preferences.find(accountId) ?? DEFAULTS;

  function get(accountId: string): CalendarPreferences {
    const { deviceTimeZone: _zone, language: _language, ...shown } = stored(accountId);
    return { ...shown, hidden: preferences.hiddenOf(accountId) };
  }

  return {
    get,
    /** With what only the server uses: the device's zone and the page's language. */
    stored,

    set(accountId: string, { hidden, ...fields }: PreferencesChange): void {
      const before = stored(accountId);
      const after = { ...before, ...fields };
      if (JSON.stringify(before) !== JSON.stringify(after)) preferences.save(accountId, after);
      if (hidden) preferences.replaceHidden(accountId, hidden);
      // What the page says of its device changes nothing anyone shows.
      const { deviceTimeZone: _zone, language: _language, ...shown } = fields;
      if (hidden || Object.keys(shown).length > 0) {
        void changes.topic(accountId, CALENDAR_TOPICS.preferences);
      }
    },

    deleteForAccount: (accountId: string) => preferences.deleteForAccount(accountId),
  };
}

export type PreferencesService = ReturnType<typeof createPreferencesService>;
