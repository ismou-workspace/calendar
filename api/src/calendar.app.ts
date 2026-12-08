import { createPlatform, type PlatformConfig } from '@ismou-workspace/app-server';
import { CALENDAR_TYPE_ID, EVENT_TYPE_ID } from '@ismou-workspace/calendar-contracts';
import { createApiApp, type Logger } from '@ismou-workspace/server-kit';
import { appFaviconSvg } from '@ismou-workspace/ui/brand';
import type { CalendarConfig } from './calendar.config';
import { calendarManifest } from './calendar.manifest';
import type { CalendarDatabase } from './database/calendar-database';
import { createCalendarProvider } from './modules/calendars/calendar.providers';
import { createCalendarRepository } from './modules/calendars/calendar.repository';
import { createCalendarService } from './modules/calendars/calendar.service';
import { createCalendarEventProvider } from './modules/events/calendar-event.providers';
import { createCalendarEventRepository } from './modules/events/calendar-event.repository';
import { createCalendarEventService } from './modules/events/calendar-event.service';

export interface CalendarAppOptions {
  database: CalendarDatabase;
  config: CalendarConfig;
  /** Logs every request and platform failures. Without one (tests), nothing is logged. */
  logger?: Logger;
  /** Outbound HTTP to the core (tests). Defaults to the global `fetch`. */
  fetch?: typeof globalThis.fetch;
}

/** What `@ismou-workspace/app-server` needs to know about the calendar app. */
export function calendarPlatformConfig(
  config: CalendarConfig,
  fetch?: typeof globalThis.fetch,
): PlatformConfig {
  return {
    appUrl: config.publicUrl,
    coreUrl: config.coreUrl,
    coreInternalUrl: config.coreInternalUrl,
    manifest: calendarManifest,
    icon: appFaviconSvg('calendar'),
    fetch,
  };
}

/**
 * Composition root of the calendar API. It serves its calendars and events as a provider only:
 * its web client reaches them, like every other provider's, through the core.
 */
export function createCalendarApp({ database, config, logger, fetch }: CalendarAppOptions) {
  // The platform takes the providers, while the calendars take the platform's changes: the
  // providers reach the services once requests come in.
  const platform = createPlatform({
    database,
    config: calendarPlatformConfig(config, fetch),
    logger,
    onAccountDeleted: (accountId) => calendarService.deleteAllOf(accountId),
    providers: {
      [CALENDAR_TYPE_ID]: createCalendarProvider({
        appUrl: config.publicUrl,
        calendarService: () => calendarService,
      }),
      [EVENT_TYPE_ID]: createCalendarEventProvider({
        appUrl: config.publicUrl,
        calendarEventService: () => calendarEventService,
      }),
    },
  });
  const calendarService = createCalendarService({
    calendars: createCalendarRepository(database),
    changes: platform.changes,
  });
  const calendarEventService = createCalendarEventService({
    events: createCalendarEventRepository(database),
    calendars: calendarService,
  });

  return createApiApp({
    publicUrl: config.publicUrl,
    routes: [platform.routes],
    webClient: config.webRoot
      ? { root: config.webRoot, serverPrefixes: ['/api/', '/.well-known/'] }
      : undefined,
    logger,
  });
}
