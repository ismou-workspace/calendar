import {
  type BusyTimes,
  expandOccurrences,
  type InstantRange,
  MAX_BUSY_TIMES,
} from '@ismou-workspace/calendar-contracts';
import type { StoredEvent } from '../events/calendar-event.repository';

/**
 * When the events take place in the range: occurrences merged where they overlap or touch, and
 * nothing that says what they are, or how many.
 */
export function busyTimes(events: readonly StoredEvent[], range: InstantRange): BusyTimes {
  const occurrences = events
    // Declined, it takes no one's time.
    .filter(({ event }) => event.answer !== 'declined')
    .flatMap(({ event }) =>
      expandOccurrences(event, range).map(({ start, end }) => ({
        start: start.getTime(),
        end: end.getTime(),
        allDay: event.allDay,
      })),
    )
    .sort((left, right) => left.start - right.start);

  const merged: typeof occurrences = [];
  for (const next of occurrences) {
    const last = merged.at(-1);
    if (!last || next.start > last.end) {
      merged.push(next);
      continue;
    }
    last.end = Math.max(last.end, next.end);
    last.allDay &&= next.allDay;
  }

  return {
    busy: merged.slice(0, MAX_BUSY_TIMES).map(({ start, end, allDay }) => ({
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
      allDay,
    })),
  };
}
