import { randomUUID } from 'node:crypto';
import type { NotificationOutcome, Reply } from '@ismou-workspace/calendar-contracts';
import { HTTPException } from 'hono/http-exception';
import type { Told } from '../events/calendar-event.entity';
import type { CalendarEventRepository, StoredEvent } from '../events/calendar-event.repository';
import type { PreferencesService } from '../preferences/preferences.service';
import type { AccountDirectory } from './account';
import type { Snapshot } from './outbox.entity';
import type { OutboxRepository, OutboxRow } from './outbox.repository';
import { icsEventOf, type Plan, planFor } from './plan';

export interface NotifyServiceOptions {
  events: Pick<CalendarEventRepository, 'findOwned' | 'listDetached'>;
  outbox: OutboxRepository;
  account: AccountDirectory;
  preferences: Pick<PreferencesService, 'stored'>;
  /** Messages now wait to leave. */
  onQueued?: () => void;
}

/** What guests are told of events, and what organizers are answered: queued, never sent here. */
export function createNotifyService({
  events,
  outbox,
  account,
  preferences,
  onQueued,
}: NotifyServiceOptions) {
  const baselineOf = (stored: StoredEvent): Told | null =>
    outbox.onItsWay(stored.id)?.told ?? stored.sync.told;

  const seriesOf = (stored: StoredEvent): StoredEvent => {
    const seriesId = stored.event.series?.id;
    return (seriesId && events.findOwned(stored.ownerId, seriesId)) || stored;
  };

  function planOf(series: StoredEvent, now = new Date()): Plan {
    const detached = events.listDetached(series.id).filter(({ deletedAt }) => !deletedAt);
    return planFor(series, detached, baselineOf(series), account.addressesOf(series.ownerId), now);
  }

  const row = (
    stored: StoredEvent,
    values: Pick<OutboxRow, 'batch' | 'method' | 'recipients' | 'from' | 'told'>,
    snapshot: Snapshot,
    now: Date,
  ): OutboxRow => ({
    ...values,
    id: randomUUID(),
    ownerId: stored.ownerId,
    eventId: stored.id,
    snapshot,
    language: preferences.stored(stored.ownerId).language,
    state: 'pending',
    attempts: 0,
    nextAt: now,
    createdAt: now,
  });

  return {
    /** Whether the guests haven't been told of its last change. */
    untold(stored: StoredEvent): boolean {
      if (stored.event.organizer || stored.deletedAt) return false;
      const series = seriesOf(stored);
      // Asked of every event listed: most have nobody to tell, nor ever had.
      const guests = [...series.event.guests, ...stored.event.guests];
      if (!guests.some(({ address }) => address) && !baselineOf(series)) return false;
      const { messages } = planOf(series);
      const start = stored.event.series?.start;
      return start === undefined
        ? messages.length > 0
        : messages.some(({ events }) => events.some(({ event }) => event.series?.start === start));
    },

    /** Whether guests know of it, or are about to: a change then needs a later `SEQUENCE`. */
    wasTold: (stored: StoredEvent) => baselineOf(seriesOf(stored)) !== null,

    /** Queues what the guests have yet to hear, of the whole series. */
    notify(ownerId: string, eventId: string): NotificationOutcome {
      const stored = events.findOwned(ownerId, eventId);
      if (!stored) throw new HTTPException(404, { message: 'Event not found.' });
      if (stored.event.organizer) return { state: 'nothing' };
      const series = seriesOf(stored);
      const now = new Date();
      const { messages, told } = planOf(series, now);
      if (messages.length === 0) return { state: 'nothing' };
      const batch = randomUUID();
      outbox.add(
        messages.map(({ method, recipients, events, attendees, update }) => {
          const asked = events.map((item) => ({
            ...item,
            event: {
              ...item.event,
              guests: item.event.guests.map((guest) => ({
                ...guest,
                answer: guest.answer ?? ('needs-action' as const),
              })),
            },
          }));
          return row(
            series,
            { batch, method, recipients, from: series.sync.organizerAddress, told },
            { events: asked, attendees, update, stamp: now.toISOString() },
            now,
          );
        }),
      );
      onQueued?.();
      return { state: 'queued' };
    },

    /** Queues the owner's answer to the organizer, from the address invited. */
    reply(stored: StoredEvent, answer: Reply): void {
      const { organizer } = stored.event;
      const from = stored.sync.invitedAddress;
      if (!organizer || !from) return;
      const now = new Date();
      const attendee = { name: account.nameOf(stored.ownerId), address: from, answer };
      outbox.add([
        row(
          stored,
          {
            batch: randomUUID(),
            method: 'REPLY',
            recipients: [organizer.address],
            from,
            told: null,
          },
          {
            events: [icsEventOf(stored)],
            attendees: [attendee],
            organizer,
            update: false,
            stamp: now.toISOString(),
          },
          now,
        ),
      ]);
      onQueued?.();
    },
  };
}

export type NotifyService = ReturnType<typeof createNotifyService>;
