import {
  type CalendarColor,
  eventSearchRank,
  nearestOccurrence,
  searchKey,
  searchWords,
} from '@ismou-workspace/calendar-contracts';
import { capitalize } from '@ismou-workspace/translations';
import { addDays, type Locale as DateLocale, format, isSameDay, isSameYear } from 'date-fns';
import {
  type CalendarEntity,
  type EventEntity,
  type EventOccurrence,
  eventOccurrence,
} from '../events/occurrences';

/** An event found: one per series, by the occurrence it is found by. */
export interface EventResult {
  occurrence: EventOccurrence;
  /** Its occurrence has not ended yet (under way, or to come). */
  upcoming: boolean;
  /** `0`: its title matches; `1`: its location or notes do. */
  rank: 0 | 1;
}

/**
 * The events matching `search` (every event without one), each by its occurrence under way or
 * next at `now`, or its last once every one has ended.
 */
export function eventResults(
  events: readonly EventEntity[],
  search: string,
  now: Date,
  colorOf: (calendarKey: string | undefined) => CalendarColor,
): EventResult[] {
  return events.flatMap((event) => {
    const rank = search ? eventSearchRank(event.data, search) : 0;
    const nearest = rank === undefined ? undefined : nearestOccurrence(event.data, now);
    if (rank === undefined || !nearest) return [];
    return [
      { occurrence: eventOccurrence(event, nearest, colorOf), upcoming: nearest.upcoming, rank },
    ];
  });
}

const startOf = (result: EventResult) => Date.parse(result.occurrence.start);

/**
 * The results to come, soonest first, and those past, latest first; by their title's match
 * first when `byRank` (the palette), by date alone otherwise (the agenda).
 */
export function splitResults(
  results: readonly EventResult[],
  { byRank }: { byRank: boolean },
): { upcoming: EventResult[]; past: EventResult[] } {
  const rankOf = (result: EventResult) => (byRank ? result.rank : 0);
  return {
    upcoming: results
      .filter((result) => result.upcoming)
      .sort((left, right) => rankOf(left) - rankOf(right) || startOf(left) - startOf(right)),
    past: results
      .filter((result) => !result.upcoming)
      .sort((left, right) => rankOf(left) - rankOf(right) || startOf(right) - startOf(left)),
  };
}

/** The calendars whose name holds every word of `search`, by name. */
export function calendarResults(
  calendars: readonly CalendarEntity[],
  search: string,
): CalendarEntity[] {
  const words = searchWords(search);
  if (words.length === 0) return [];
  return calendars
    .filter((calendar) => {
      const name = searchKey(calendar.data.name);
      return words.every((word) => name.includes(word));
    })
    .sort((left, right) => left.data.name.localeCompare(right.data.name));
}

/**
 * When an occurrence happens, in `locale`: "Tue 9 Jun, 9:00 AM – 10:00 AM", "Sat 13 Jun" for
 * a whole day, "Mon 3 Aug – Fri 7 Aug" for whole days; the year when it is not `now`'s.
 */
export function whenLabel(
  occurrence: Pick<EventOccurrence, 'start' | 'end' | 'allDay'>,
  locale: DateLocale,
  now: Date,
): string {
  const start = new Date(occurrence.start);
  const end = new Date(occurrence.end);
  const day = (date: Date) =>
    capitalize(
      format(date, isSameYear(date, now) ? 'EEE d MMM' : 'EEE d MMM yyyy', { locale }),
      locale.code ?? 'en',
    );
  const time = (date: Date) => format(date, 'p', { locale });
  if (occurrence.allDay) {
    // `end` is exclusive: the last day is the one before.
    const last = addDays(end, -1);
    return isSameDay(start, last) ? day(start) : `${day(start)} – ${day(last)}`;
  }
  return isSameDay(start, end)
    ? `${day(start)}, ${time(start)} – ${time(end)}`
    : `${day(start)}, ${time(start)} – ${day(end)}, ${time(end)}`;
}
