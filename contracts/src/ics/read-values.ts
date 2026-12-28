import { z } from 'zod';
import { ANSWERS, type Answer, type EventGuest, MAX_GUESTS } from '../guests.ts';
import { type Recurrence, RecurrenceSchema, WEEKDAYS, type Weekday } from '../recurrence.ts';
import { oneLine } from './text.ts';
import { type Wall, wallIn, wallOf, wallText } from './zones.ts';

/* The values of a received file, each checked: everything in it is hostile. */

/** A property of a file, as `ical.js` splits it. */
export interface Property {
  name: string;
  params: Record<string, string | string[]>;
  values: unknown[];
}

export const paramOf = ({ params }: Property, name: string): string | undefined =>
  [params[name] ?? []].flat()[0];

export const textOf = (property: Property | undefined, length: number): string =>
  typeof property?.values[0] === 'string'
    ? property.values[0].slice(0, length).trim().replace(/\r\n?/g, '\n')
    : '';

/** An address from a `mailto:`, in lower case; `null` for anything else. */
export function addressOf(value: unknown): string | null {
  if (typeof value !== 'string' || !/^mailto:/i.test(value)) return null;
  const address = value.slice(7).trim().toLowerCase();
  return address.length <= 254 && z.email().safeParse(address).success ? address : null;
}

export const nameOf = (property: Property): string | null =>
  oneLine(paramOf(property, 'cn') ?? '').slice(0, 200) || null;

export function guestsOf(attendees: readonly Property[]): EventGuest[] {
  const guests = new Map<string, EventGuest>();
  for (const attendee of attendees) {
    if (guests.size >= MAX_GUESTS) break;
    const address = addressOf(attendee.values[0]);
    if (address === null || guests.has(address)) continue;
    const said = paramOf(attendee, 'partstat')?.toLowerCase() as Answer;
    guests.set(address, {
      name: nameOf(attendee),
      address,
      answer: ANSWERS.includes(said) ? said : 'needs-action',
    });
  }
  return [...guests.values()];
}

/** A time as a file writes it. */
export interface FileTime {
  wall: Wall;
  dateOnly: boolean;
  utc: boolean;
}

const TIME = /^(\d{4})-?(\d{2})-?(\d{2})(?:T(\d{2}):?(\d{2}):?(\d{2})(Z)?)?$/;
const YEARS = { first: 1900, last: 2200 };

/** `null` for what is no date, or one outside 1900–2200. */
export function fileTime(value: unknown): FileTime | null {
  const match = typeof value === 'string' ? TIME.exec(value) : null;
  if (!match) return null;
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = match
    .slice(1, 7)
    .map((part) => Number(part ?? 0));
  if (year < YEARS.first || year > YEARS.last || hour > 23 || minute > 59 || second > 60) {
    return null;
  }
  const wall = wallOf(year, month, day, hour, minute, second);
  if (new Date(wall).getUTCDate() !== day || new Date(wall).getUTCMonth() !== month - 1)
    return null;
  return { wall, dateOnly: match[4] === undefined, utc: match[7] !== undefined };
}

const DURATION = /^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

/** Milliseconds of a `DURATION`; `null` for a negative or unreadable one. */
export function durationOf(value: unknown): number | null {
  const match = typeof value === 'string' ? DURATION.exec(value) : null;
  if (!match) return null;
  const [weeks = 0, days = 0, hours = 0, minutes = 0, seconds = 0] = match
    .slice(1)
    .map((part) => Number(part ?? 0));
  return ((((weeks * 7 + days) * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

const KNOWN_PARTS = [
  'FREQ',
  'INTERVAL',
  'COUNT',
  'UNTIL',
  'WKST',
  'BYDAY',
  'BYMONTHDAY',
  'BYMONTH',
];
const NTH = /^([+-]?\d)(MO|TU|WE|TH|FR|SA|SU)$/;

/**
 * The series a rule says, `start` being its first wall-clock time in `timeZone`; `null` for a
 * rule a series here can't say. Never iterated: an impossible rule could loop.
 */
export function recurrenceOf(rule: string, start: Wall, timeZone: string): Recurrence | null {
  const parts = new Map(
    rule
      .toUpperCase()
      .split(';')
      .filter(Boolean)
      .map((part) => {
        const [key = '', value = ''] = part.split('=');
        return [key, value] as const;
      }),
  );
  if ([...parts.keys()].some((key) => !KNOWN_PARTS.includes(key))) return null;
  if (parts.has('COUNT') && parts.has('UNTIL')) return null;
  const frequency = parts.get('FREQ')?.toLowerCase();
  const first = new Date(start);
  const month = parts.get('BYMONTH');
  if (month && (frequency !== 'yearly' || Number(month) !== first.getUTCMonth() + 1)) return null;
  const monthDay = parts.get('BYMONTHDAY');
  if (
    monthDay &&
    ((frequency !== 'monthly' && frequency !== 'yearly') || Number(monthDay) !== first.getUTCDate())
  ) {
    return null;
  }
  let weekdays: string[] = [];
  let nth: { week: number; day: string } | null = null;
  const byDay = parts.get('BYDAY')?.split(',');
  if (byDay && frequency === 'weekly') {
    if (!byDay.every((day) => WEEKDAYS.includes(day as Weekday))) return null;
    weekdays = byDay;
  } else if (byDay) {
    const match = byDay.length === 1 && !monthDay ? NTH.exec(byDay[0] ?? '') : null;
    if (!match || frequency !== 'monthly') return null;
    nth = { week: Number(match[1]), day: match[2] ?? '' };
  }
  let end: unknown = { kind: 'never' };
  const count = parts.get('COUNT');
  if (count) end = { kind: 'count', count: Number(count) };
  const until = parts.get('UNTIL');
  if (until) {
    const time = fileTime(until);
    if (!time) return null;
    const wall = time.utc ? wallIn(time.wall, timeZone) : time.wall;
    // A series lasts a century at most.
    if (wall - start > 100 * 365.25 * 86_400_000) return null;
    end = { kind: 'until', date: wallText(wall, true) };
  }
  const recurrence = RecurrenceSchema.safeParse({
    frequency,
    interval: Number(parts.get('INTERVAL') ?? 1),
    weekdays,
    nth,
    end,
  });
  return recurrence.success ? recurrence.data : null;
}
