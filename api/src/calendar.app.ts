import { createPlatform, type PlatformConfig } from '@ismou-workspace/app-server';
import {
  AVAILABILITY_TYPE_ID,
  CALENDAR_INVITATION_TYPE_ID,
  CALENDAR_TYPE_ID,
  EVENT_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import { createApiApp, type Logger } from '@ismou-workspace/server-kit';
import { appIconSvg } from '@ismou-workspace/ui/brand';
import type { CalendarConfig } from './calendar.config';
import { calendarManifest } from './calendar.manifest';
import type { CalendarDatabase } from './database/calendar-database';
import { createAvailabilityProvider } from './modules/availability/availability.providers';
import { createCalendarProvider } from './modules/calendars/calendar.providers';
import { createCalendarRepository } from './modules/calendars/calendar.repository';
import { createCalendarService } from './modules/calendars/calendar.service';
import { createEventEnvelope } from './modules/events/calendar-event.envelope';
import { createCalendarEventProvider } from './modules/events/calendar-event.providers';
import {
  createCalendarEventRepository,
  type StoredEvent,
} from './modules/events/calendar-event.repository';
import { createCalendarEventService } from './modules/events/calendar-event.service';
import { createCalendarExport, createCalendarIcs } from './modules/export/calendar-export';
import { createAccountDirectory } from './modules/invitations/account';
import { createAnswerService } from './modules/invitations/answers';
import { createInvitationHandlers } from './modules/invitations/handlers';
import { createImportService } from './modules/invitations/import';
import { createInvitationProvider } from './modules/invitations/invitation.providers';
import { createNotifyService } from './modules/invitations/notify.service';
import { createOutboxJob, startOutbox } from './modules/invitations/outbox.job';
import { createOutboxRepository } from './modules/invitations/outbox.repository';
import { createReceivingService } from './modules/invitations/receiving.service';
import { createPreferencesRepository } from './modules/preferences/preferences.repository';
import { createPreferencesRoutes } from './modules/preferences/preferences.routes';
import { createPreferencesService } from './modules/preferences/preferences.service';
import { createPurge, startPurging } from './modules/purge/purge';
import { createTrash } from './modules/purge/trash';
import { createReminderJob, startReminding } from './modules/reminders/reminder.job';
import { createReminderRepository } from './modules/reminders/reminder.repository';
import { createCalendarSettings } from './modules/settings/calendar.settings';

export interface CalendarAppOptions {
  database: CalendarDatabase;
  config: CalendarConfig;
  /** Logs every request and platform failures. Without one (tests), nothing is logged. */
  logger?: Logger;
  /** Outbound HTTP to the core (tests). Defaults to the global `fetch`. */
  fetch?: typeof globalThis.fetch;
  /**
   * Purges, reminds and sends what waits, from the start on. Without (tests), call `purge`,
   * `remind` and `send`.
   */
  runBackgroundJobs?: boolean;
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
    icon: appIconSvg('calendar'),
    fetch,
  };
}

/**
 * Composition root of the calendar API. It serves its calendars and events as a provider only:
 * its web client reaches them, like every other provider's, through the core.
 */
export function createCalendarApp({
  database,
  config,
  logger,
  fetch,
  runBackgroundJobs = false,
}: CalendarAppOptions) {
  const calendarRepository = createCalendarRepository(database);
  const reminders = createReminderRepository(database);
  const events = createCalendarEventRepository(database);
  const outbox = createOutboxRepository(database);
  const account = createAccountDirectory(database, events);
  const preferenceOf = { stored: (accountId: string) => preferencesService.stored(accountId) };
  const notify = createNotifyService({
    events,
    outbox,
    account,
    preferences: preferenceOf,
    // At once, not at the job's next round.
    onQueued: () => {
      if (runBackgroundJobs) queueMicrotask(() => void outboxJob.run());
    },
  });
  const eventEnvelope = createEventEnvelope({
    appId: calendarManifest.id,
    appUrl: config.publicUrl,
    colorsFor: (ownerId, readerId) => calendarService.colorsFor(ownerId, readerId),
    remindersOf: reminders.of,
    defaultReminderOf: (accountId) => preferenceOf.stored(accountId).reminder,
    untold: notify.untold,
  });
  const invitations = createInvitationProvider({ outbox, events, account });

  // The platform takes the providers, while the services take the platform's changes: the
  // providers reach them once requests come in.
  const platform = createPlatform({
    database,
    config: calendarPlatformConfig(config, fetch),
    logger,
    settings: {
      // Read when a request comes in: the services don't exist yet.
      account: createCalendarSettings({
        get preferences() {
          return preferencesService;
        },
        get calendars() {
          return calendarService;
        },
      }),
    },
    accountData: {
      usage: async (accountId) => usageOf(accountId),
      export: (accountId) => exportFiles(accountId),
      emptyTrash: async (accountId) => emptyTrash(accountId),
    },
    onAccountDeleted: (accountId) => {
      calendarService.deleteAllOf(accountId);
      preferencesService.deleteForAccount(accountId);
      outbox.deleteOwnedBy(accountId);
      reminders.deleteForAccount(accountId);
    },
    providers: {
      [CALENDAR_TYPE_ID]: createCalendarProvider({
        appUrl: config.publicUrl,
        calendarService: () => calendarService,
        colorsOf: calendarRepository.colorsOf,
        imports: () => importService,
        calendarIcs: () => calendarIcs,
      }),
      [CALENDAR_INVITATION_TYPE_ID]: invitations,
      [AVAILABILITY_TYPE_ID]: createAvailabilityProvider({
        appUrl: config.publicUrl,
        colorsOf: calendarRepository.colorsOf,
        calendarService: () => calendarService,
        calendarEventService: () => calendarEventService,
      }),
      [EVENT_TYPE_ID]: createCalendarEventProvider({
        calendarEventService: () => calendarEventService,
        envelope: eventEnvelope,
        defaultCalendarOf: (ownerId) =>
          calendarService
            .list(ownerId)
            .toSorted((left, right) => left.createdAt.getTime() - right.createdAt.getTime())[0]?.id,
        remind: reminders.set,
        changed: (ownerId, eventId) =>
          void platform.changes.entity({
            type: EVENT_TYPE_ID,
            ownerId,
            id: eventId,
            change: 'updated',
          }),
        notify: () => notify,
        answers: () => answers,
      }),
    },
    handlers: createInvitationHandlers({
      withToken: (token, path) => platform.core.withToken(token, path),
      preferences: preferenceOf,
      receiving: () => receiving,
    }),
  });
  const calendarService = createCalendarService({
    calendars: calendarRepository,
    changes: platform.changes,
  });
  const calendarEventService = createCalendarEventService({
    events,
    calendars: calendarService,
    changes: platform.changes,
    wasTold: notify.wasTold,
  });
  const preferencesService = createPreferencesService({
    preferences: createPreferencesRepository(database),
    changes: platform.changes,
  });

  /** An event changed by what no call of the core names, and its calendar's busy times. */
  function eventChanged(event: StoredEvent, change: 'created' | 'updated' | 'deleted'): void {
    const { id, ownerId, calendarId } = event;
    void platform.changes.entity({
      type: EVENT_TYPE_ID,
      ownerId,
      id,
      change,
      parentId: change === 'deleted' ? calendarId : undefined,
    });
    busyChanged(ownerId, calendarId);
  }
  const busyChanged = (ownerId: string, calendarId: string) =>
    void platform.changes.entity({
      type: AVAILABILITY_TYPE_ID,
      ownerId,
      id: calendarId,
      change: 'updated',
      parentId: null,
    });

  const answers = createAnswerService({ events, notify, changed: eventChanged });
  const importService = createImportService({
    database,
    events,
    calendars: calendarService,
    preferences: preferenceOf,
    account,
    changed: (ownerId, calendarId, change) => {
      void platform.changes.entity({
        type: EVENT_TYPE_ID,
        ownerId,
        id: null,
        change,
        parentId: calendarId,
      });
      busyChanged(ownerId, calendarId);
    },
  });
  const receiving = createReceivingService({
    appId: calendarManifest.id,
    appUrl: config.publicUrl,
    events,
    calendars: calendarService,
    preferences: preferenceOf,
    answers,
    notifications: platform.notifications,
    changed: eventChanged,
    publish: importService.add,
  });
  const outboxJob = createOutboxJob({
    appId: calendarManifest.id,
    outbox,
    events,
    core: { asApp: (path, init) => platform.core.asApp(path, init) },
    notifications: platform.notifications,
    changed: (ownerId, eventId) => {
      const stored = events.findOwned(ownerId, eventId);
      if (stored) eventChanged(stored, 'updated');
    },
    logger,
  });

  const calendarIcs = createCalendarIcs({ events: calendarEventService, account });
  const exportFiles = createCalendarExport({
    calendars: calendarService,
    events: calendarEventService,
    account,
  });
  const { usageOf, emptyTrash } = createTrash({
    calendars: calendarService,
    events: calendarEventService,
  });
  const purge = createPurge({
    calendars: calendarService,
    events: calendarEventService,
    reminders,
    outbox,
  });
  const reminderJob = createReminderJob({
    appId: calendarManifest.id,
    events,
    reminders,
    preferences: preferencesService,
    notifications: platform.notifications,
  });
  if (runBackgroundJobs) {
    startPurging(purge, logger);
    startReminding(reminderJob.run, logger);
    startOutbox(outboxJob.run, logger);
  }

  const app = createApiApp({
    publicUrl: config.publicUrl,
    routes: [
      platform.routes,
      createPreferencesRoutes({
        preferencesService,
        requirePermissions: platform.requirePermissions,
      }),
    ],
    webClient: config.webRoot
      ? { root: config.webRoot, serverPrefixes: ['/api/', '/.well-known/'] }
      : undefined,
    logger,
  });
  return Object.assign(app, { purge, remind: reminderJob.run, send: outboxJob.run });
}
