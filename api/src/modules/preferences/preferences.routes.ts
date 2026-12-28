import type { RequirePermissions } from '@ismou-workspace/app-server';
import { CALENDAR_TYPE_ID } from '@ismou-workspace/calendar-contracts';
import {
  CALENDAR_API_PATHS,
  type CalendarPreferences,
  CalendarPreferencesInputSchema,
} from '@ismou-workspace/calendar-contracts/api';
import { typePermission } from '@ismou-workspace/contracts';
import { validate } from '@ismou-workspace/server-kit';
import { Hono } from 'hono';
import type { PreferencesService } from './preferences.service';

export interface PreferencesRoutesOptions {
  preferencesService: PreferencesService;
  requirePermissions: RequirePermissions;
}

/** The session's account's preferences. */
export function createPreferencesRoutes({
  preferencesService,
  requirePermissions,
}: PreferencesRoutesOptions) {
  const readCalendars = requirePermissions(typePermission(CALENDAR_TYPE_ID, 'read'));

  return new Hono()
    .get(CALENDAR_API_PATHS.preferences, readCalendars, (context) => {
      const preferences = preferencesService.get(context.get('current').account.id);
      return context.json(preferences satisfies CalendarPreferences);
    })
    .patch(
      CALENDAR_API_PATHS.preferences,
      readCalendars,
      validate('json', CalendarPreferencesInputSchema),
      (context) => {
        const accountId = context.get('current').account.id;
        preferencesService.set(accountId, context.req.valid('json'));
        return context.json(preferencesService.get(accountId) satisfies CalendarPreferences);
      },
    );
}
