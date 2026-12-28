import { capitalize } from '@ismou-workspace/translations';
import { addDays, isSameDay } from 'date-fns';
import { dayTitle } from '../views/calendar-range';

/** A wall-clock span as words read it. */
export interface Span {
  start: Date;
  /** Exclusive: an all-day event ends at the midnight after its last day. */
  end: Date;
  allDay: boolean;
}

export const clock = (date: Date, locale: string) =>
  new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    date,
  );

/** The last day a span covers. */
export const lastDay = ({ start, end, allDay }: Span) =>
  allDay
    ? addDays(end, -1)
    : end.getHours() + end.getMinutes() === 0
      ? addDays(end, -1)
      : end > start
        ? end
        : start;

export const isLong = (span: Span) => !isSameDay(span.start, lastDay(span));

export interface WhenWords {
  allDay: string;
  until: (day: string) => string;
  timedUntil: (from: string, day: string, to: string) => string;
  to: (day: string) => string;
}

/** The line of a list: "9:00–10:00", "All day", "Until Sunday 30 August". */
export function lineOfTime(span: Span, locale: string, words: WhenWords): string {
  if (isLong(span)) {
    const day = dayTitle(lastDay(span), locale);
    return span.allDay
      ? words.until(day)
      : words.timedUntil(clock(span.start, locale), day, clock(span.end, locale));
  }
  return span.allDay ? words.allDay : `${clock(span.start, locale)}–${clock(span.end, locale)}`;
}

/** The fact "When": the day, then the times or the last day. */
export function sentenceOfTime(span: Span, locale: string, words: WhenWords): string {
  const day = dayTitle(span.start, locale);
  const lower = (text: string) => capitalize(text, locale);
  if (isLong(span)) {
    const last = dayTitle(lastDay(span), locale);
    return span.allDay
      ? `${lower(day)} ${words.to(last)}`
      : `${lower(day)}, ${clock(span.start, locale)} ${words.to(`${last}, ${clock(span.end, locale)}`)}`;
  }
  return span.allDay
    ? `${lower(day)}, ${words.allDay.toLowerCase()}`
    : `${lower(day)}, ${clock(span.start, locale)}–${clock(span.end, locale)}`;
}

/** The line under a phrase the bar read: "Thursday 27 Aug, 16:00". */
export function lineOfQuick(start: Date, allDay: boolean, locale: string): string {
  const day = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).format(start);
  const words = capitalize(day.replace(',', ''), locale);
  return allDay ? words : `${words}, ${clock(start, locale)}`;
}
