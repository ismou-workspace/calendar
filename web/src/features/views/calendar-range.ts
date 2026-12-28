import type { WeekStart } from '@ismou-workspace/calendar-contracts/api';
import { capitalize } from '@ismou-workspace/translations';
import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';

export interface DateRange {
  /** Inclusive, wall-clock. */
  from: Date;
  /** Exclusive. */
  to: Date;
}

export const DAY_COUNTS = [1, 5, 7] as const;
export type DayCount = (typeof DAY_COUNTS)[number];

export const WEEK_STARTS_ON = { monday: 1, sunday: 0, saturday: 6 } as const;

export function daysOf({ from, to }: DateRange): Date[] {
  return Array.from({ length: differenceInCalendarDays(to, from) }, (_, index) =>
    addDays(from, index),
  );
}

export const weekOf = (date: Date, weekStart: WeekStart): DateRange => {
  const from = startOfWeek(date, { weekStartsOn: WEEK_STARTS_ON[weekStart] });
  return { from, to: addDays(from, 7) };
};

/** The days the Week page shows: the week, its Monday to Friday, or the day alone. */
export function weekDays(date: Date, count: DayCount, weekStart: WeekStart): Date[] {
  if (count === 1) return [startOfDay(date)];
  const week = daysOf(weekOf(date, weekStart));
  return count === 7 ? week : week.filter((day) => day.getDay() >= 1 && day.getDay() <= 5);
}

/** Whole weeks covering the month. */
export function monthRange(date: Date, weekStart: WeekStart): DateRange {
  const weekStartsOn = WEEK_STARTS_ON[weekStart];
  const from = startOfWeek(startOfMonth(date), { weekStartsOn });
  const to = addDays(startOfDay(endOfWeek(endOfMonth(date), { weekStartsOn })), 1);
  return { from, to };
}

/** One step back (`-1`) or on (`1`). */
export function stepDate(view: 'day' | 'week' | 'month', date: Date, direction: -1 | 1): Date {
  if (view === 'month') return addMonths(date, direction);
  return addDays(date, view === 'week' ? direction * 7 : direction);
}

/** The longest range one list asks. */
const CHUNK_DAYS = 90;

/** A long range cut into what one list takes. */
export function chunksOf({ from, to }: DateRange): DateRange[] {
  const chunks: DateRange[] = [];
  for (let start = from; start < to; start = addDays(start, CHUNK_DAYS)) {
    const end = addDays(start, CHUNK_DAYS);
    chunks.push({ from: start, to: end < to ? end : to });
  }
  return chunks;
}

const format = (locale: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, options);

/** "Monday 24 August", with the year when it isn't this one. */
export function dayTitle(day: Date, locale: string, today = new Date()): string {
  return capitalize(
    format(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      ...(day.getFullYear() !== today.getFullYear() && { year: 'numeric' }),
    }).format(day),
    locale,
  );
}

/** "24–30 August", "31 August – 6 September": the dates on screen. */
export function periodTitle(days: readonly Date[], locale: string, today = new Date()): string {
  const [first] = days;
  const last = days.at(-1);
  if (!first || !last) return '';
  if (days.length === 1) return dayTitle(first, locale, today);
  const year = last.getFullYear() !== today.getFullYear() ? ` ${last.getFullYear()}` : '';
  const month = format(locale, { month: 'long' });
  const range =
    first.getMonth() === last.getMonth()
      ? `${first.getDate()}–${last.getDate()} ${month.format(last)}`
      : `${first.getDate()} ${month.format(first)} – ${last.getDate()} ${month.format(last)}`;
  return `${range}${year}`;
}

/** "August 2026". */
export function monthTitle(date: Date, locale: string): string {
  return capitalize(format(locale, { month: 'long', year: 'numeric' }).format(date), locale);
}
