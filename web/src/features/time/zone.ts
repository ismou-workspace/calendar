import { TZDate } from '@date-fns/tz';
import { format, isValid, parseISO, startOfDay } from 'date-fns';

/*
 * Pages compute in wall-clock time: a `Date` whose local parts are what the display zone's clock
 * reads. Instants (ISO) are converted at the edges.
 */

export const DEVICE_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The wall clock of `zone` at an instant. */
export function toWall(instant: string | Date, zone: string): Date {
  const zoned = new TZDate(new Date(instant).getTime(), zone);
  return new Date(
    zoned.getFullYear(),
    zoned.getMonth(),
    zoned.getDate(),
    zoned.getHours(),
    zoned.getMinutes(),
    zoned.getSeconds(),
  );
}

/** The instant at which the wall clock of `zone` reads `wall`. */
export function fromWall(wall: Date, zone: string): Date {
  return new Date(
    new TZDate(
      wall.getFullYear(),
      wall.getMonth(),
      wall.getDate(),
      wall.getHours(),
      wall.getMinutes(),
      wall.getSeconds(),
      zone,
    ).getTime(),
  );
}

/** `YYYY-MM-DD` of a wall-clock date. */
export const dayKey = (day: Date) => format(day, 'yyyy-MM-dd');

/** The day of `YYYY-MM-DD`; `undefined` when it isn't one. */
export function parseDay(value: string | null): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const parsed = parseISO(value);
  return isValid(parsed) ? startOfDay(parsed) : undefined;
}
