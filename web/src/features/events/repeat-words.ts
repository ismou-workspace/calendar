import type { Recurrence } from '@ismou-workspace/calendar-contracts';
import type { CalendarMessages } from '../../translations/en';

/** "Every week", "Every 2 weeks, until 3 November 2026", "Every day, 10 times". */
export function describeRepeat(
  recurrence: Recurrence,
  locale: string,
  t: CalendarMessages,
): string {
  const { frequency, interval, end } = recurrence;
  const base =
    interval > 1
      ? t.repeats.every(interval, t.form.units[frequency])
      : t.form.frequencies[frequency];
  if (end.kind === 'until') {
    const date = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(`${end.date}T00:00:00`));
    return `${base}, ${t.repeats.until(date)}`;
  }
  return end.kind === 'count' ? `${base}, ${t.repeats.times(end.count)}` : base;
}
