import {
  CalendarEventInputSchema,
  eventInputOf,
  isOccurrenceStart,
  type Reply,
} from '@ismou-workspace/calendar-contracts';
import { HTTPException } from 'hono/http-exception';
import type { CalendarEventRepository, StoredEvent } from '../events/calendar-event.repository';
import { occurrenceStartOf } from './invitation-state';
import type { NotifyService } from './notify.service';

export interface AnswerServiceOptions {
  events: CalendarEventRepository;
  notify: Pick<NotifyService, 'reply'>;
  /** Tells the pages of an event and its calendar's busy times. */
  changed: (event: StoredEvent, change: 'created' | 'updated' | 'deleted') => void;
}

/** The person's answer to an invitation: kept, and queued for the organizer. */
export function createAnswerService({ events, notify, changed }: AnswerServiceOptions) {
  /** One occurrence of a received series as an event of its own, made when it isn't one. */
  function occurrenceOf(series: StoredEvent, start: string): StoredEvent {
    const existing = events
      .listDetached(series.id)
      .find((row) => !row.deletedAt && occurrenceStartOf(row) === start);
    if (existing) return existing;
    const { event } = series;
    const at = new Date(start);
    if (!event.recurrence || !isOccurrenceStart(event, at)) {
      throw new HTTPException(400, { message: 'This occurrence does not exist.' });
    }
    const duration = Date.parse(event.end) - Date.parse(event.start);
    const fields = CalendarEventInputSchema.parse({
      ...eventInputOf(event),
      start,
      end: new Date(at.getTime() + duration).toISOString(),
      recurrence: null,
    });
    const made = events.detach(series, { id: series.id, start: at }, fields, {
      guests: series.sync.guests,
      sequence: series.sync.sequence,
      stamp: series.sync.stamp,
    });
    changed(made, 'created');
    return made;
  }

  function keep(row: StoredEvent, answer: Reply): void {
    events.patch(row.id, {
      answer,
      guests: row.sync.guests.map((guest) =>
        guest.address === row.sync.invitedAddress ? { ...guest, answer } : guest,
      ),
    });
    changed(row, 'updated');
  }

  return {
    respond(stored: StoredEvent, answer: Reply, occurrence?: string): StoredEvent {
      if (!stored.event.organizer || !stored.sync.invitedAddress) {
        throw new HTTPException(409, { message: 'There is no invitation to answer.' });
      }
      if (stored.sync.cancelled) {
        throw new HTTPException(409, { message: 'This event was cancelled.' });
      }
      const row = occurrence ? occurrenceOf(stored, occurrence) : stored;
      // The whole series: its changed occurrences too.
      const rows = [row, ...events.listDetached(row.id).filter(({ deletedAt }) => !deletedAt)];
      for (const each of rows) keep(each, answer);
      const answered = events.findOwned(row.ownerId, row.id) as StoredEvent;
      notify.reply(answered, answer);
      return answered;
    },
  };
}

export type AnswerService = ReturnType<typeof createAnswerService>;
