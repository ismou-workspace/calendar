import type { CoreNotificationsClient } from '@ismou-workspace/app-server';
import {
  EVENT_TYPE_ID,
  expandOccurrences,
  type Reminder,
  reminderTime,
} from '@ismou-workspace/calendar-contracts';
import type { Logger } from '@ismou-workspace/server-kit';
import { dayIn, eventPath } from '../events/calendar-event.envelope';
import type { CalendarEventRepository, StoredEvent } from '../events/calendar-event.repository';
import type { PreferencesService } from '../preferences/preferences.service';
import type { ReminderRepository, SentReminder } from './reminder.repository';
import { reminderMessages } from './reminder.text';

const RUN_INTERVAL_MS = 30_000;
/** What fell due while the app was stopped is still sent, up to this long ago. */
const CAUGHT_UP_MS = 60 * 60 * 1000;
/** No reminder comes earlier than this before its event. */
const AHEAD_MS = 48 * 60 * 60 * 1000;

export interface ReminderJobOptions {
  /** The calendar app's manifest id. */
  appId: string;
  events: Pick<CalendarEventRepository, 'listAllInRange'>;
  reminders: ReminderRepository;
  preferences: Pick<PreferencesService, 'stored'>;
  /** Reached once requests come in: the platform makes it. */
  notifications: Pick<CoreNotificationsClient, 'send'>;
}

/**
 * Has the core remind whoever should be of what happens soon: an owner as their settings or
 * their choice for the event say, anyone else only when they asked. Each occurrence once.
 */
export function createReminderJob({
  appId,
  events,
  reminders,
  preferences,
  notifications,
}: ReminderJobOptions) {
  /** Where the next run's window starts. */
  let since: Date | undefined;
  let running = false;
  /** Reminders the core couldn't take: tried again until their occurrence starts. */
  const retries = new Map<string, Date>();

  function recipientsOf(stored: StoredEvent, chosen: ReadonlyMap<string, Reminder> | undefined) {
    const owner = chosen?.get(stored.ownerId) ?? preferences.stored(stored.ownerId).reminder;
    return new Map(chosen).set(stored.ownerId, owner);
  }

  async function send(
    stored: StoredEvent,
    start: Date,
    sent: SentReminder,
    timeZone: string,
    now: Date,
  ): Promise<void> {
    const { id, ownerId, event } = stored;
    const { accountId } = sent;
    const key = `${id}/${accountId}/${start.getTime()}`;
    retries.delete(key);
    if (!reminders.markSent(sent)) return;
    const day = dayIn(start, event.timeZone);
    const outcome = await notifications.send({
      accountId,
      level: 'important',
      messages: reminderMessages(event, start, timeZone, now),
      path: `${eventPath(appId, ownerId, id, day)}&start=${encodeURIComponent(start.toISOString())}`,
      tag: `event:${id}:${start.toISOString()}`,
      // The core checks that someone else can still read it.
      ...(accountId !== ownerId && {
        entity: { type: EVENT_TYPE_ID, providerId: appId, ownerId, id },
      }),
    });
    if (outcome === 'failed') {
      reminders.unmarkSent(sent);
      retries.set(key, start);
    } else if (outcome === 'gone' && accountId !== ownerId) {
      reminders.set(id, accountId, null);
    }
  }

  async function remind(from: Date, now: Date): Promise<void> {
    const range = { from, to: new Date(now.getTime() + AHEAD_MS) };
    const chosen = new Map<string, Map<string, Reminder>>();
    for (const { eventId, accountId, reminder } of reminders.listAll()) {
      const of = chosen.get(eventId) ?? new Map<string, Reminder>();
      chosen.set(eventId, of.set(accountId, reminder));
    }
    for (const stored of events.listAllInRange(range)) {
      if (stored.event.answer === 'declined') continue;
      const occurrences = expandOccurrences(stored.event, range);
      for (const [accountId, reminder] of recipientsOf(stored, chosen.get(stored.id))) {
        const own = preferences.stored(accountId);
        const timeZone = own.timeZone ?? own.deviceTimeZone ?? stored.event.timeZone;
        for (const { start } of occurrences) {
          const at = reminderTime({ start, allDay: stored.event.allDay }, reminder, timeZone);
          if (!at) continue;
          const retried = retries.has(`${stored.id}/${accountId}/${start.getTime()}`);
          if (!retried && (at <= from || at > now)) continue;
          const sent = { eventId: stored.id, accountId, occurrenceStart: start };
          await send(stored, start, sent, timeZone, now);
        }
      }
    }
  }

  return {
    /** One run at a time: what falls due meanwhile is the next one's. */
    async run(now = new Date()): Promise<void> {
      if (running) return;
      running = true;
      try {
        for (const [key, start] of retries) {
          if (start <= now) retries.delete(key);
        }
        await remind(since ?? new Date(now.getTime() - CAUGHT_UP_MS), now);
        since = now;
      } finally {
        running = false;
      }
    },
  };
}

/** Runs now, then every half minute, without keeping the process alive for it. */
export function startReminding(run: () => Promise<void>, logger?: Logger): void {
  const tick = () => void run().catch((error) => logger?.error({ err: error }, 'Reminders failed'));
  tick();
  setInterval(tick, RUN_INTERVAL_MS).unref();
}
