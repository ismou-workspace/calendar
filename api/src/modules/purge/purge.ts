import type { Logger } from '@ismou-workspace/server-kit';
import type { CalendarService } from '../calendars/calendar.service';
import type { CalendarEventService } from '../events/calendar-event.service';
import type { OutboxRepository } from '../invitations/outbox.repository';
import type { ReminderRepository } from '../reminders/reminder.repository';

/** How long what is trashed can be restored. */
export const TRASH_KEPT_MS = 24 * 60 * 60 * 1000;
/** How long a sent reminder, or invitation, is remembered. */
const SENT_KEPT_MS = 7 * 24 * 60 * 60 * 1000;
const PURGE_INTERVAL_MS = 60 * 60 * 1000;

export interface PurgeOptions {
  calendars: Pick<CalendarService, 'purgeTrashed'>;
  events: Pick<CalendarEventService, 'purgeTrashed'>;
  reminders: Pick<ReminderRepository, 'purgeSent'>;
  outbox: Pick<OutboxRepository, 'purge'>;
}

/** Deletes what is kept no longer: what was trashed over a day ago, old sent reminders and invitations. */
export function createPurge({ calendars, events, reminders, outbox }: PurgeOptions) {
  return (now = new Date()): void => {
    const trashedBefore = new Date(now.getTime() - TRASH_KEPT_MS);
    calendars.purgeTrashed(trashedBefore);
    events.purgeTrashed(trashedBefore);
    const sentBefore = new Date(now.getTime() - SENT_KEPT_MS);
    reminders.purgeSent(sentBefore);
    outbox.purge(sentBefore);
  };
}

/** Purges now, then every hour, without keeping the process alive for it. */
export function startPurging(purge: () => void, logger?: Logger): void {
  const run = () => {
    try {
      purge();
    } catch (error) {
      logger?.error({ err: error }, 'The purge failed');
    }
  };
  run();
  setInterval(run, PURGE_INTERVAL_MS).unref();
}
