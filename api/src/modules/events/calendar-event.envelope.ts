import { TZDate } from '@date-fns/tz';
import {
  type CalendarColor,
  expandOccurrences,
  type InstantRange,
  MAX_LISTED_OCCURRENCES,
  type Reminder,
} from '@ismou-workspace/calendar-contracts';
import { ARTEMIS_APP_ID, type ProviderEntity } from '@ismou-workspace/contracts';
import type { StoredEvent } from './calendar-event.repository';

export interface EventEnvelopeOptions {
  /** The calendar app's manifest id: its events' provider. */
  appId: string;
  /** The calendar app's public origin: its Week page shows an event on its day. */
  appUrl: string;
  /** Each of the owner's calendars in the reader's colour. */
  colorsFor: (ownerId: string, readerId: string) => ReadonlyMap<string, CalendarColor>;
  /** What the reader chose for each event. */
  remindersOf: (accountId: string) => ReadonlyMap<string, Reminder>;
  /** Whether the guests of an event haven't heard of its last change. */
  untold: (event: StoredEvent) => boolean;
  /** What an owner who chose nothing for an event is reminded with. */
  defaultReminderOf: (accountId: string) => Reminder;
}

/** The day an instant falls on in a zone, `YYYY-MM-DD`. */
export const dayIn = (instant: string | Date, timeZone: string) =>
  new TZDate(new Date(instant).getTime(), timeZone).toISOString().slice(0, 10);

/** Where the Week page shows an event of this app. */
export function eventPath(appId: string, ownerId: string, eventId: string, day: string): string {
  return `/week?date=${day}&event=${[appId, ownerId, eventId].map(encodeURIComponent).join('/')}`;
}

/**
 * Events as the provider answers them to one reader: the colour they see, what will remind
 * them, and, within a range, when a series happens in it.
 */
export function createEventEnvelope({
  appId,
  appUrl,
  colorsFor,
  remindersOf,
  defaultReminderOf,
  untold,
}: EventEnvelopeOptions) {
  function many(
    ownerId: string,
    readerId: string,
    events: readonly StoredEvent[],
    range?: InstantRange,
    consumerId?: string,
  ): ProviderEntity[] {
    const colors = colorsFor(ownerId, readerId);
    const chosen = remindersOf(readerId);
    // A reader is reminded of what is shared with them only when they ask.
    const otherwise = readerId === ownerId ? defaultReminderOf(ownerId) : 'none';
    return events.map((stored) => {
      const { id, calendarId, event, createdAt, updatedAt } = stored;
      return {
        id,
        parentId: calendarId,
        url: `${appUrl}${eventPath(appId, ownerId, id, dayIn(event.start, event.timeZone))}`,
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
        data: {
          ...event,
          // A stranger's words aren't given to the assistant before the person has answered.
          ...(consumerId === ARTEMIS_APP_ID &&
            event.answer === 'needs-action' && { description: null }),
          untold: untold(stored),
          color: colors.get(calendarId) ?? event.color,
          reminder: chosen.get(id) ?? otherwise,
          ...(range &&
            event.recurrence && {
              occurrences: expandOccurrences(event, range)
                .slice(0, MAX_LISTED_OCCURRENCES)
                .map(({ start }) => start.toISOString()),
            }),
        },
      };
    });
  }

  return {
    many,
    one: (readerId: string, event: StoredEvent, consumerId?: string) =>
      many(event.ownerId, readerId, [event], undefined, consumerId)[0] as ProviderEntity,
  };
}

export type EventEnvelope = ReturnType<typeof createEventEnvelope>;
