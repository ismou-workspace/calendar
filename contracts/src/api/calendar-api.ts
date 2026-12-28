import type { LiveTopic } from '@ismou-workspace/contracts';

/*
 * The calendar app's own API, for its web client. Calendars and events, of every provider, go
 * through the core (`@ismou-workspace/calendar-contracts`).
 */

export const CALENDAR_API_PATHS = {
  /** GET → `CalendarPreferences`; PATCH `CalendarPreferencesInput` → `CalendarPreferences`. */
  preferences: '/api/preferences',
} as const;

export const CALENDAR_TOPICS = {
  preferences: 'preferences',
} as const satisfies Record<string, LiveTopic>;
