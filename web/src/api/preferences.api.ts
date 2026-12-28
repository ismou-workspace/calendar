import {
  CALENDAR_API_PATHS,
  type CalendarPreferencesInput,
  CalendarPreferencesSchema,
} from '@ismou-workspace/calendar-contracts/api';
import { fetchJson } from '@ismou-workspace/web-kit';

export const fetchPreferences = (signal?: AbortSignal) =>
  fetchJson(CALENDAR_API_PATHS.preferences, CalendarPreferencesSchema, { signal });

export const patchPreferences = (body: CalendarPreferencesInput) =>
  fetchJson(CALENDAR_API_PATHS.preferences, CalendarPreferencesSchema, { method: 'PATCH', body });
