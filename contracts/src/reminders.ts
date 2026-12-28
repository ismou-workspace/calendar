import { TZDate } from '@date-fns/tz';
import type { Reminder } from './event.type.ts';

/* When a reminder fires. */

const MINUTE_MS = 60_000;
const BEFORE_MS: Partial<Record<Reminder, number>> = {
  '10-minutes': 10 * MINUTE_MS,
  '1-hour': 60 * MINUTE_MS,
};
const EVENING_HOUR = 18;

/**
 * The instant to remind of an occurrence, `null` for none. An all-day one is reminded the
 * evening before, whatever the reminder. "The day before" is counted in `timeZone`, the person's.
 */
export function reminderTime(
  occurrence: { start: Date; allDay: boolean },
  reminder: Reminder,
  timeZone: string,
): Date | null {
  if (reminder === 'none') return null;
  const before = BEFORE_MS[reminder];
  if (before !== undefined && !occurrence.allDay) {
    return new Date(occurrence.start.getTime() - before);
  }
  // A whole day starts at a midnight of the event's zone, hours away from the person's: its
  // noon falls on the right date in either.
  const noon = occurrence.allDay ? 12 * 60 * MINUTE_MS : 0;
  const day = new TZDate(occurrence.start.getTime() + noon, timeZone);
  const evening = new TZDate(
    day.getFullYear(),
    day.getMonth(),
    day.getDate() - 1,
    EVENING_HOUR,
    0,
    timeZone,
  );
  return new Date(evening.getTime());
}
