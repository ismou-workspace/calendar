import { TZDate } from '@date-fns/tz';
import * as rruleExports from 'rrule';
import type { CalendarEvent } from './event.type.ts';
import type { Recurrence, Weekday } from './recurrence.ts';

/*
 * A repeating event is one entity with its rule: lists return series whole, and whoever shows
 * them (a client, a provider checking an occurrence) expands them here.
 */

/*
 * rrule gives bundlers ES modules but Node its UMD build, whose exports Node only sees on the
 * default export. `Reflect.get` keeps bundlers from resolving `default` statically.
 */
const rrule: typeof rruleExports =
  'RRule' in rruleExports && rruleExports.RRule
    ? rruleExports
    : (Reflect.get(rruleExports, 'default') as typeof rruleExports);
const { RRule, RRuleSet } = rrule;

const DAY_MS = 86_400_000;

const FREQUENCIES = {
  daily: RRule.DAILY,
  weekly: RRule.WEEKLY,
  monthly: RRule.MONTHLY,
  yearly: RRule.YEARLY,
} as const;

const RRULE_WEEKDAYS: Record<Weekday, rruleExports.Weekday> = {
  MO: RRule.MO,
  TU: RRule.TU,
  WE: RRule.WE,
  TH: RRule.TH,
  FR: RRule.FR,
  SA: RRule.SA,
  SU: RRule.SU,
};

/** When an event happens: what its occurrences are computed from. */
export interface EventTiming
  extends Pick<CalendarEvent, 'start' | 'end' | 'allDay' | 'timeZone' | 'recurrence'> {
  /** Starts of the occurrences removed from the series; none by default. */
  exceptions?: readonly string[];
}

/** One occurrence, as real instants (`end` exclusive). */
export interface OccurrenceTime {
  start: Date;
  end: Date;
}

/** A range of instants: `from` inclusive, `to` exclusive. */
export interface InstantRange {
  from: Date;
  to: Date;
}

/*
 * rrule computes in UTC. A series is meant in wall-clock time of its time zone (9:00 stays 9:00
 * across daylight saving), so it runs on "floating" dates: the wall-clock time written as if it
 * were UTC, converted back to real instants in the event's zone afterwards.
 */

function toFloating(instant: Date, timeZone: string): Date {
  const zoned = new TZDate(instant.getTime(), timeZone);
  return new Date(
    Date.UTC(
      zoned.getFullYear(),
      zoned.getMonth(),
      zoned.getDate(),
      zoned.getHours(),
      zoned.getMinutes(),
      zoned.getSeconds(),
    ),
  );
}

function fromFloating(floating: Date, timeZone: string): Date {
  return new Date(
    new TZDate(
      floating.getUTCFullYear(),
      floating.getUTCMonth(),
      floating.getUTCDate(),
      floating.getUTCHours(),
      floating.getUTCMinutes(),
      floating.getUTCSeconds(),
      timeZone,
    ).getTime(),
  );
}

/**
 * The series' floating starts. The event's own start is always its first occurrence, counted in
 * its `count`, as Google and RFC 5545 readers take a rule: a weekly series started on a Monday
 * and repeating on Tuesdays still happens that Monday. rrule alone would skip it.
 */
function seriesOf(timing: EventTiming, recurrence: Recurrence) {
  const { end, nth } = recurrence;
  const dtstart = toFloating(new Date(timing.start), timing.timeZone);
  const options = {
    freq: FREQUENCIES[recurrence.frequency],
    interval: recurrence.interval,
    byweekday: nth
      ? [RRULE_WEEKDAYS[nth.day].nth(nth.week)]
      : recurrence.frequency === 'weekly' && recurrence.weekdays.length > 0
        ? recurrence.weekdays.map((day) => RRULE_WEEKDAYS[day])
        : null,
    dtstart,
    until: end.kind === 'until' ? new Date(`${end.date}T23:59:59.000Z`) : null,
  };
  const count = end.kind === 'count' ? end.count : null;
  const startsOnRule = new RRule(options).after(dtstart, true)?.getTime() === dtstart.getTime();
  if (startsOnRule) return new RRule({ ...options, count });
  const series = new RRuleSet();
  series.rdate(dtstart);
  // The event itself is one of `count`: the rule adds the others, if any.
  if (count !== 1) series.rrule(new RRule({ ...options, count: count && count - 1 }));
  return series;
}

/** The occurrence starting at `floatingStart`, as real instants. */
function occurrenceAt(timing: EventTiming, floatingStart: Date): OccurrenceTime {
  const first = { start: new Date(timing.start), end: new Date(timing.end) };
  const start = fromFloating(floatingStart, timing.timeZone);
  if (!timing.allDay) {
    return {
      start,
      end: new Date(start.getTime() + first.end.getTime() - first.start.getTime()),
    };
  }
  // Whole days of the zone: as many days as the first occurrence, whatever the offsets.
  const days = Math.round(
    (toFloating(first.end, timing.timeZone).getTime() -
      toFloating(first.start, timing.timeZone).getTime()) /
      DAY_MS,
  );
  return {
    start,
    end: fromFloating(new Date(floatingStart.getTime() + days * DAY_MS), timing.timeZone),
  };
}

/**
 * The occurrences of an event overlapping `[from, to)`, in order, without the removed ones. A
 * single event is its own occurrence.
 */
export function expandOccurrences(
  timing: EventTiming,
  { from, to }: InstantRange,
): OccurrenceTime[] {
  const overlaps = ({ start, end }: OccurrenceTime) => start < to && end > from;
  const { recurrence } = timing;
  if (!recurrence) {
    const single = { start: new Date(timing.start), end: new Date(timing.end) };
    return overlaps(single) ? [single] : [];
  }
  const duration = Date.parse(timing.end) - Date.parse(timing.start);
  // Occurrences starting before `from` may still overlap it; a day of margin covers the offsets.
  const floatingFrom = new Date(toFloating(from, timing.timeZone).getTime() - duration - DAY_MS);
  const floatingTo = new Date(toFloating(to, timing.timeZone).getTime() + DAY_MS);
  const removed = new Set((timing.exceptions ?? []).map((start) => Date.parse(start)));
  return seriesOf(timing, recurrence)
    .between(floatingFrom, floatingTo, true)
    .map((floatingStart) => occurrenceAt(timing, floatingStart))
    .filter((occurrence) => overlaps(occurrence) && !removed.has(occurrence.start.getTime()));
}

/** When the last occurrence ends; `null` for a series without end. */
export function lastEndOf(timing: EventTiming): Date | null {
  const { recurrence } = timing;
  if (!recurrence) return new Date(timing.end);
  if (recurrence.end.kind === 'never') return null;
  const last = seriesOf(timing, recurrence).all().at(-1);
  return last ? occurrenceAt(timing, last).end : new Date(timing.end);
}

/** The occurrence a series is found by: the one under way or next, else its last. */
export interface NearestOccurrence extends OccurrenceTime {
  /** It has not ended at the moment asked: under way, or to come. */
  upcoming: boolean;
}

/** How many occurrences `nearestOccurrence` skips at most (removed, or ended). */
const NEAREST_STEPS = 1000;

/**
 * The occurrence an event is found by at `at`: the first not yet ended (under way or next), or,
 * once every one has ended, the last. `undefined` when every occurrence was removed.
 */
export function nearestOccurrence(timing: EventTiming, at: Date): NearestOccurrence | undefined {
  const { recurrence } = timing;
  if (!recurrence) {
    const single = { start: new Date(timing.start), end: new Date(timing.end) };
    return { ...single, upcoming: single.end > at };
  }
  const series = seriesOf(timing, recurrence);
  const removed = new Set((timing.exceptions ?? []).map((start) => Date.parse(start)));
  const duration = Date.parse(timing.end) - Date.parse(timing.start);
  // From the occurrences that may still be under way at `at`; a day of margin covers offsets.
  let cursor: Date | null = new Date(toFloating(at, timing.timeZone).getTime() - duration - DAY_MS);
  let inclusive = true;
  for (let step = 0; step < NEAREST_STEPS && cursor; step++) {
    const next: Date | null = series.after(cursor, inclusive);
    if (!next) break;
    const occurrence = occurrenceAt(timing, next);
    if (occurrence.end > at && !removed.has(occurrence.start.getTime())) {
      return { ...occurrence, upcoming: true };
    }
    cursor = next;
    inclusive = false;
  }
  // Every occurrence has ended: the last one not removed.
  cursor = new Date(toFloating(at, timing.timeZone).getTime() + DAY_MS);
  inclusive = true;
  for (let step = 0; step < NEAREST_STEPS && cursor; step++) {
    const previous: Date | null = series.before(cursor, inclusive);
    if (!previous) return undefined;
    const occurrence = occurrenceAt(timing, previous);
    if (occurrence.end <= at && !removed.has(occurrence.start.getTime())) {
      return { ...occurrence, upcoming: false };
    }
    cursor = previous;
    inclusive = false;
  }
  return undefined;
}

/** Whether `start` is the start of one of the series' occurrences (not removed). */
export function isOccurrenceStart(timing: EventTiming, start: Date): boolean {
  return expandOccurrences(timing, { from: start, to: new Date(start.getTime() + 1) }).some(
    (occurrence) => occurrence.start.getTime() === start.getTime(),
  );
}
