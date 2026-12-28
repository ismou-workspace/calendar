import { createHash } from 'node:crypto';
import type {
  CalendarEvent,
  CalendarInvitationMethod,
  EventGuest,
} from '@ismou-workspace/calendar-contracts';
import type { IcsEvent } from '@ismou-workspace/calendar-contracts/ics';
import type { Told } from '../events/calendar-event.entity';
import type { StoredEvent } from '../events/calendar-event.repository';

/*
 * What the guests of an event of one's own have yet to be told: pure, from the event, its
 * changed occurrences and what they were last told (RFC 5546's messages).
 */

export interface PlannedMessage {
  method: Exclude<CalendarInvitationMethod, 'REPLY'>;
  recipients: string[];
  events: IcsEvent[];
  attendees?: EventGuest[];
  update: boolean;
}

export interface Plan {
  messages: PlannedMessage[];
  /** What they will know once every message left. */
  told: Told;
}

const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0, 22);

const timingOf = (event: CalendarEvent) =>
  hash([event.start, event.end, event.allDay, event.timeZone, event.recurrence]);
const detailsOf = (event: CalendarEvent) => hash([event.title, event.location, event.description]);

export function addressesOfGuests(
  guests: CalendarEvent['guests'],
  own: ReadonlySet<string>,
): string[] {
  return guests.flatMap(({ address }) => (address && !own.has(address) ? [address] : []));
}

const without = (left: readonly string[], right: readonly string[]) =>
  left.filter((entry) => !right.includes(entry));

export const icsEventOf = (stored: StoredEvent): IcsEvent => ({
  id: stored.id,
  event: stored.event,
  updatedAt: stored.updatedAt.toISOString(),
  uid: stored.sync.uid,
  sequence: stored.sync.sequence,
  ...(stored.sync.recurrenceId && { recurrenceId: stored.sync.recurrenceId.toISOString() }),
});

/** One occurrence of a series as the series has it. */
export function occurrenceEventOf(series: StoredEvent, start: string): IcsEvent {
  const { event } = series;
  const duration = Date.parse(event.end) - Date.parse(event.start);
  return {
    ...icsEventOf(series),
    event: {
      ...event,
      start,
      end: new Date(Date.parse(start) + duration).toISOString(),
      recurrence: null,
      exceptions: [],
      series: { id: series.id, start },
    },
  };
}

const movedKey = ({ event }: StoredEvent) =>
  `${event.series?.start}|${hash([timingOf(event), detailsOf(event), event.guests.map(({ address }) => address)])}`;
const startOfKey = (key: string) => key.slice(0, key.indexOf('|'));

/**
 * `series`: the event itself (a single one, or a series), trashed or not; `detached`: its
 * occurrences changed alone and still there; `own`: the person's addresses, never told.
 */
export function planFor(
  series: StoredEvent,
  detached: readonly StoredEvent[],
  baseline: Told | null,
  own: ReadonlySet<string>,
  now: Date,
): Plan {
  const { event } = series;
  const recipients = addressesOfGuests(event.guests, own);
  const changedStarts = detached.map(({ event }) => event.series?.start ?? '');
  const told: Told = {
    sequence: series.sync.sequence,
    timing: timingOf(event),
    details: detailsOf(event),
    recipients,
    removed: event.recurrence ? without(event.exceptions, changedStarts) : [],
    moved: detached.map(movedKey),
    at: now.getTime(),
  };
  const all = [icsEventOf(series), ...detached.map(icsEventOf)];
  const messages: PlannedMessage[] = [];
  const request = (to: string[], events: IcsEvent[], update: boolean) => {
    if (to.length > 0) messages.push({ method: 'REQUEST', recipients: to, events, update });
  };
  const cancel = (to: string[], events: IcsEvent[]) => {
    if (to.length === 0) return;
    const attendees = to.map((address) => ({ name: null, address, answer: null }));
    messages.push({ method: 'CANCEL', recipients: to, events, attendees, update: true });
  };

  if (series.deletedAt) {
    cancel(baseline?.recipients ?? [], [icsEventOf(series)]);
    return { messages, told: { ...told, recipients: [], removed: [], moved: [] } };
  }
  if (!baseline) {
    request(recipients, all, false);
    return { messages, told };
  }

  cancel(without(baseline.recipients, recipients), [icsEventOf(series)]);
  const restored =
    without(baseline.removed, event.exceptions).length > 0 ||
    baseline.moved.some((key) => {
      const start = startOfKey(key);
      return !changedStarts.includes(start) && !event.exceptions.includes(start);
    });
  const whole =
    baseline.timing !== told.timing ||
    baseline.details !== told.details ||
    without(recipients, baseline.recipients).length > 0 ||
    restored;
  if (whole) request(recipients, all, true);
  for (const start of without(told.removed, baseline.removed)) {
    cancel(recipients, [occurrenceEventOf(series, start)]);
  }
  if (!whole) {
    for (const [index, occurrence] of detached.entries()) {
      if (baseline.moved.includes(told.moved[index] as string)) continue;
      const guests = addressesOfGuests(occurrence.event.guests, own);
      request(guests, [icsEventOf(occurrence)], true);
      cancel(without(recipients, guests), [
        occurrenceEventOf(series, occurrence.event.series?.start as string),
      ]);
    }
  }
  return { messages, told };
}
