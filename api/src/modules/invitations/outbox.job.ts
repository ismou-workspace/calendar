import type { CoreNotificationsClient } from '@ismou-workspace/app-server';
import {
  CALENDAR_INVITATION_ACTIONS,
  CALENDAR_INVITATION_TYPE_ID,
  SendOutcomeSchema,
} from '@ismou-workspace/calendar-contracts';
import { CORE_API_PATHS, fillPath } from '@ismou-workspace/contracts';
import type { Logger } from '@ismou-workspace/server-kit';
import { dayIn, eventPath } from '../events/calendar-event.envelope';
import type { CalendarEventRepository } from '../events/calendar-event.repository';
import { noticeOf } from './notices';
import type { OutboxRepository, OutboxRow } from './outbox.repository';

const RUN_INTERVAL_MS = 30_000;
const MINUTE_MS = 60_000;
/** Minutes before each new try; hourly after the last. */
const RETRIES_MIN = [1, 5, 30];
const GIVE_UP_MS = 2 * 24 * 60 * MINUTE_MS;

const FAILED = {
  en: (title: string) => `The invitations for “${title}” weren’t sent`,
  fr: (title: string) => `Les invitations pour « ${title} » ne sont pas parties`,
};

export interface OutboxJobOptions {
  /** The calendar app's manifest id. */
  appId: string;
  outbox: OutboxRepository;
  events: Pick<CalendarEventRepository, 'findOwned' | 'patch'>;
  /** The core, called as the app itself. */
  core: { asApp: (path: string, init: RequestInit) => Promise<Response> };
  notifications: Pick<CoreNotificationsClient, 'send'>;
  /** Tells the pages an event's guests now know of it. */
  changed: (ownerId: string, eventId: string) => void;
  logger?: Logger;
}

/**
 * Has whoever sends mail send what waits (the `send` action of each `calendar.invitation`), and
 * keeps what the guests then know. A failure tells the owner, and leaves the event untold.
 */
export function createOutboxJob({
  appId,
  outbox,
  events,
  core,
  notifications,
  changed,
  logger,
}: OutboxJobOptions) {
  let running: Promise<void> | undefined;
  let again = false;

  /** `true`: sent; `false`: it never will; `undefined`: worth another try. */
  async function ask(row: OutboxRow): Promise<boolean | undefined> {
    const path = fillPath(CORE_API_PATHS.entityAction, {
      type: CALENDAR_INVITATION_TYPE_ID,
      providerId: appId,
      ownerId: row.ownerId,
      entityId: row.id,
      action: CALENDAR_INVITATION_ACTIONS.send,
    });
    try {
      const response = await core.asApp(`${path}?kind=${row.method.toLowerCase()}`, {
        method: 'POST',
      });
      if (response.status === 404 || response.status === 409) return false;
      if (!response.ok) return undefined;
      return SendOutcomeSchema.parse(await response.json()).state === 'sent';
    } catch (error) {
      logger?.warn({ err: error }, 'An invitation could not be sent yet');
      return undefined;
    }
  }

  /** The whole batch left: its guests now know. */
  function told(row: OutboxRow): void {
    if (!row.told || outbox.ofBatch(row.batch).some(({ state }) => state !== 'sent')) return;
    const stored = events.findOwned(row.ownerId, row.eventId);
    if (!stored || (stored.sync.told && stored.sync.told.at > row.told.at)) return;
    const reached = new Set(row.told.recipients);
    events.patch(stored.id, {
      told: row.told,
      guests: stored.sync.guests.map((guest) =>
        guest.address && reached.has(guest.address) && !guest.answer
          ? { ...guest, answer: 'needs-action' }
          : guest,
      ),
    });
    changed(row.ownerId, row.eventId);
  }

  async function fail(row: OutboxRow): Promise<void> {
    // Said once, whatever the messages of the batch.
    const first = !outbox.ofBatch(row.batch).some(({ state }) => state === 'failed');
    outbox.update(row.id, { state: 'failed' });
    changed(row.ownerId, row.eventId);
    const [item] = row.snapshot.events;
    if (!first || !item) return;
    const title = item.event.title.slice(0, 60);
    const day = dayIn(item.event.start, item.event.timeZone);
    await notifications.send({
      accountId: row.ownerId,
      level: 'important',
      messages: noticeOf((language) => FAILED[language](title)),
      path: eventPath(appId, row.ownerId, row.eventId, day),
      tag: `invitations:${row.batch}`,
    });
  }

  async function sendDue(now: Date): Promise<void> {
    for (const row of outbox.due(now)) {
      const sent = await ask(row);
      const attempts = row.attempts + 1;
      if (sent) {
        outbox.update(row.id, { state: 'sent', attempts });
        told(row);
      } else if (sent === false || now.getTime() - row.createdAt.getTime() >= GIVE_UP_MS) {
        await fail(row);
      } else {
        const wait = (RETRIES_MIN[attempts - 1] ?? 60) * MINUTE_MS;
        outbox.update(row.id, { attempts, nextAt: new Date(now.getTime() + wait) });
      }
    }
  }

  /** One run at a time: what is queued meanwhile goes in the next, right after. */
  function run(now = new Date()): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await sendDue(now);
      } while (again);
    })().finally(() => {
      running = undefined;
    });
    return running;
  }

  return { run };
}

/** Runs now, then every half minute, without keeping the process alive for it. */
export function startOutbox(run: () => Promise<void>, logger?: Logger): void {
  const tick = () => void run().catch((error) => logger?.error({ err: error }, 'Outbox failed'));
  tick();
  setInterval(tick, RUN_INTERVAL_MS).unref();
}
