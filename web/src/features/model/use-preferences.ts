import {
  CALENDAR_TOPICS,
  type CalendarPreferences,
  type CalendarPreferencesInput,
} from '@ismou-workspace/calendar-contracts/api';
import { useLocale } from '@ismou-workspace/translations/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { fetchPreferences, patchPreferences } from '../../api/preferences.api';
import { DEVICE_TIME_ZONE } from '../time/zone';

const KEY = [CALENDAR_TOPICS.preferences];

export const DEFAULT_CALENDAR_PREFERENCES: CalendarPreferences = {
  weekStart: 'monday',
  eventLength: 60,
  birthdays: true,
  birthdaysColor: 'butter',
  reminder: '1-hour',
  timeZone: null,
  hidden: [],
};

/** The account's preferences; the defaults while they load or can't be read. */
export function usePreferences() {
  const query = useQuery({ queryKey: KEY, queryFn: ({ signal }) => fetchPreferences(signal) });
  const preferences = query.data ?? DEFAULT_CALENDAR_PREFERENCES;
  return {
    preferences,
    /** Where dates are computed. */
    zone: preferences.timeZone ?? DEVICE_TIME_ZONE,
    isPending: query.isPending,
  };
}

/** Changes preferences, shown at once; the answer, or the old ones, follows. */
export function useSavePreferences() {
  const queryClient = useQueryClient();
  return useCallback(
    async (change: CalendarPreferencesInput) => {
      // Cancelling a first load would leave it never loaded.
      if (queryClient.getQueryData(KEY)) await queryClient.cancelQueries({ queryKey: KEY });
      const before = queryClient.getQueryData<CalendarPreferences>(KEY);
      const { deviceTimeZone: _zone, language: _language, ...shown } = change;
      queryClient.setQueryData<CalendarPreferences>(
        KEY,
        (current) => current && { ...current, ...shown },
      );
      try {
        queryClient.setQueryData(KEY, await patchPreferences(change));
      } catch (error) {
        queryClient.setQueryData(KEY, before);
        void queryClient.invalidateQueries({ queryKey: KEY });
        throw error;
      }
    },
    [queryClient],
  );
}

/** Tells the server what the page sees: reminders are computed and written with it. */
export function useReportDevice(): void {
  const language = useLocale();
  useEffect(() => {
    void patchPreferences({ deviceTimeZone: DEVICE_TIME_ZONE, language }).catch(() => {});
  }, [language]);
}
