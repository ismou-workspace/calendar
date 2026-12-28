import { findIana } from 'windows-iana';
import { type FileTime, fileTime, type Property } from './read-values.ts';
import { instantIn, type Wall, wallOf } from './zones.ts';

/*
 * The zones of a received file: an IANA name as it is, a Windows name through CLDR's table, else
 * the file's own `VTIMEZONE`, read without iterating its rules.
 */

/** One `STANDARD` or `DAYLIGHT` part of a `VTIMEZONE`. */
export interface Observance {
  start: FileTime;
  from: number;
  to: number;
  rule: string | undefined;
}

export interface Zones {
  /** The instant of a wall-clock time written with `tzid` (none: floating). */
  instant: (time: FileTime, tzid: string | undefined) => number;
  /** The zone an event written with `tzid` takes. */
  zoneOf: (tzid: string | undefined) => string;
}

function isKnown(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function ianaOf(tzid: string): string | undefined {
  if (isKnown(tzid)) return tzid;
  return findIana(tzid as Parameters<typeof findIana>[0])[0];
}

const OFFSET = /^([+-])(\d{2}):?(\d{2})/;

/** Milliseconds of a `TZOFFSETFROM` or `TZOFFSETTO`. */
function offsetOf(value: unknown): number | null {
  const match = typeof value === 'string' ? OFFSET.exec(value) : null;
  if (!match) return null;
  const size = (Number(match[2]) * 60 + Number(match[3])) * 60_000;
  return match[1] === '-' ? -size : size;
}

export function observanceOf(properties: readonly Property[]): Observance | null {
  const value = (name: string) => properties.find((property) => property.name === name)?.values[0];
  const start = fileTime(value('dtstart'));
  const from = offsetOf(value('tzoffsetfrom'));
  const to = offsetOf(value('tzoffsetto'));
  const rule = value('x-ismou-rrule');
  if (!start || from === null || to === null) return null;
  return { start, from, to, rule: typeof rule === 'string' ? rule.toUpperCase() : undefined };
}

const SUNDAY_FIRST = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** When an observance took effect last, at or before `wall`. */
function onsetBefore({ start, rule }: Observance, wall: Wall): Wall | null {
  if (start.wall > wall) return null;
  // The yearly rules zones are written with: the nth weekday of a month.
  const month = Number(/BYMONTH=(\d{1,2})(?:;|$)/.exec(rule ?? '')?.[1]);
  const day = /BYDAY=([+-]?\d)(SU|MO|TU|WE|TH|FR|SA)/.exec(rule ?? '');
  if (!month || !day || !rule?.includes('FREQ=YEARLY')) return start.wall;
  const [, week = '1', name = 'SU'] = day;
  const clock = new Date(start.wall);
  const onsetIn = (year: number) => {
    const nth = Number(week);
    const anchor = new Date(Date.UTC(year, nth > 0 ? month - 1 : month, nth > 0 ? 1 : 0));
    const shift = (SUNDAY_FIRST.indexOf(name) - anchor.getUTCDay() + 7) % 7;
    const date =
      nth > 0
        ? anchor.getUTCDate() + shift + (nth - 1) * 7
        : anchor.getUTCDate() - ((7 - shift) % 7) + (nth + 1) * 7;
    return wallOf(
      year,
      month,
      date,
      clock.getUTCHours(),
      clock.getUTCMinutes(),
      clock.getUTCSeconds(),
    );
  };
  const year = new Date(wall).getUTCFullYear();
  return (
    [onsetIn(year), onsetIn(year - 1)].find((onset) => onset <= wall && onset >= start.wall) ??
    start.wall
  );
}

function offsetAt(observances: readonly Observance[], wall: Wall): number {
  let latest: { onset: Wall; offset: number } | undefined;
  for (const observance of observances) {
    const onset = onsetBefore(observance, wall);
    if (onset !== null && (!latest || onset > latest.onset)) {
      latest = { onset, offset: observance.to };
    }
  }
  const earliest = [...observances].sort((a, b) => a.start.wall - b.start.wall)[0];
  return latest?.offset ?? earliest?.from ?? 0;
}

/** `timeZone` is the person's: that of floating times, and of zones known by the file only. */
export function zonesOfFile(
  defined: ReadonlyMap<string, readonly Observance[]>,
  timeZone: string,
): Zones {
  return {
    instant: ({ wall, dateOnly, utc }, tzid) => {
      if (utc) return wall;
      if (dateOnly || tzid === undefined) return instantIn(wall, timeZone);
      const iana = ianaOf(tzid);
      if (iana) return instantIn(wall, iana);
      const observances = defined.get(tzid);
      return observances?.length ? wall - offsetAt(observances, wall) : instantIn(wall, timeZone);
    },
    zoneOf: (tzid) => (tzid === undefined ? timeZone : (ianaOf(tzid) ?? timeZone)),
  };
}
