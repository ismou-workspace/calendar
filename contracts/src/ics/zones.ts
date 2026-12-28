import { TZDate } from '@date-fns/tz';

/* Wall-clock times and instants, and the `VTIMEZONE` of a zone. */

const MINUTE_MS = 60_000;

/** A wall-clock time, its fields written as if they were UTC. */
export type Wall = number;

export const wallOf = (
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
) => Date.UTC(year, month - 1, day, hour, minute, second);

/** `2026-08-27T16:00:00`, or `2026-08-27`. */
export const wallText = (wall: Wall, dateOnly = false) =>
  new Date(wall).toISOString().slice(0, dateOnly ? 10 : 19);

export function instantIn(wall: Wall, timeZone: string): number {
  const at = new Date(wall);
  return new TZDate(
    at.getUTCFullYear(),
    at.getUTCMonth(),
    at.getUTCDate(),
    at.getUTCHours(),
    at.getUTCMinutes(),
    at.getUTCSeconds(),
    timeZone,
  ).getTime();
}

/** Minutes the zone is ahead of UTC at an instant. */
const offsetAt = (instant: number, timeZone: string) =>
  -new TZDate(instant, timeZone).getTimezoneOffset();

export const wallIn = (instant: number, timeZone: string): Wall =>
  instant + offsetAt(instant, timeZone) * MINUTE_MS;

function offsetText(minutes: number): string {
  const size = Math.abs(minutes);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${minutes < 0 ? '-' : '+'}${two(Math.floor(size / 60))}:${two(size % 60)}`;
}

/** A jCal component: its name, its properties, its components. */
export type Component = [string, unknown[][], Component[]];

function observance(wall: Wall, from: number, to: number): Component {
  return [
    to < from || to === from ? 'standard' : 'daylight',
    [
      ['dtstart', {}, 'date-time', wallText(wall)],
      ['tzoffsetfrom', {}, 'utc-offset', offsetText(from)],
      ['tzoffsetto', {}, 'utc-offset', offsetText(to)],
    ],
    [],
  ];
}

/** The `VTIMEZONE` of a zone over some years: each change of its offset, month by month. */
export function timeZoneComponent(timeZone: string, from: number, to: number): Component {
  let at = wallOf(from, 1, 1);
  let offset = offsetAt(at, timeZone);
  const parts = [observance(at, offset, offset)];
  while (at < wallOf(to + 1, 1, 1)) {
    const date = new Date(at);
    const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
    const after = offsetAt(next, timeZone);
    if (after !== offset) {
      let [low, high] = [at, next];
      while (high - low > MINUTE_MS) {
        const middle = low + Math.floor((high - low) / (2 * MINUTE_MS)) * MINUTE_MS;
        if (offsetAt(middle, timeZone) === offset) low = middle;
        else high = middle;
      }
      // Written in the wall-clock time before the change.
      parts.push(observance(high + offset * MINUTE_MS, offset, after));
      offset = after;
    }
    at = next;
  }
  return ['vtimezone', [['tzid', {}, 'text', timeZone]], parts];
}
