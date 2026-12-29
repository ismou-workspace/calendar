import { nearestOccurrence } from '@ismou-workspace/calendar-contracts';
import { addDays, startOfDay } from 'date-fns';
import type { CalendarEntity, EventEntity } from '../model/entities';
import { calendarKeyOf, eventOccurrence, type Occurrence } from '../model/occurrences';
import { dayKey } from '../time/zone';

export interface DayGroup {
  day: Date;
  occurrences: Occurrence[];
}

/** By day, each occurrence once: one under way shows today. */
export function byDay(occurrences: readonly Occurrence[], today: Date): DayGroup[] {
  const first = startOfDay(today);
  const groups = new Map<string, DayGroup>();
  for (const one of occurrences) {
    if (one.end <= first) continue;
    const day = one.start < first ? first : startOfDay(one.start);
    const key = dayKey(day);
    const group = groups.get(key) ?? { day, occurrences: [] };
    group.occurrences.push(one);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.day.getTime() - b.day.getTime());
}

/**
 * The occurrences under their day, in the order they come: each day once, where its first
 * occurrence is. Given sorted, the days come out in that order too.
 */
export function groupByDay(occurrences: readonly Occurrence[]): DayGroup[] {
  const groups = new Map<string, DayGroup>();
  for (const one of occurrences) {
    const day = startOfDay(one.start);
    const key = dayKey(day);
    const group = groups.get(key) ?? { day, occurrences: [] };
    group.occurrences.push(one);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export const isToday = (day: Date, today: Date) => dayKey(day) === dayKey(today);
export const isTomorrow = (day: Date, today: Date) => dayKey(day) === dayKey(addDays(today, 1));

/**
 * What a search found, one line per series at its nearest occurrence: to come soonest first,
 * then past latest first.
 */
export function found(
  events: readonly EventEntity[],
  calendarOf: (key: string | undefined) => CalendarEntity | undefined,
  zone: string,
  now: Date,
  others: readonly Occurrence[] = [],
): { upcoming: Occurrence[]; past: Occurrence[] } {
  const all: Occurrence[] = [
    ...events.flatMap((event) => {
      const time = nearestOccurrence(event.data, new Date());
      return time ? [eventOccurrence(event, time, calendarOf(calendarKeyOf(event)), zone)] : [];
    }),
    ...others,
  ];
  const upcoming = all
    .filter((one) => one.end > now)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const past = all
    .filter((one) => one.end <= now)
    .sort((a, b) => b.start.getTime() - a.start.getTime());
  return { upcoming, past };
}
