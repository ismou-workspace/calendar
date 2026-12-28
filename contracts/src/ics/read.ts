import ICAL from 'ical.js';
import type { EventGuest } from '../guests.ts';
import type { Recurrence } from '../recurrence.ts';
import {
  addressOf,
  durationOf,
  fileTime,
  guestsOf,
  nameOf,
  type Property,
  paramOf,
  recurrenceOf,
  textOf,
} from './read-values.ts';
import { type Observance, observanceOf, type Zones, zonesOfFile } from './read-zones.ts';
import { oneLine } from './text.ts';
import { wallIn } from './zones.ts';

/*
 * Reading a received `.ics`, hostile until proven otherwise: only `VEVENT` and `VTIMEZONE` are
 * looked at, alarms, attachments, addresses of pages, HTML and unknown properties are ignored,
 * nothing is fetched, and no rule is ever iterated. It never throws.
 */

export const ICS_METHODS = ['REQUEST', 'REPLY', 'CANCEL', 'PUBLISH'] as const;
export type IcsMethod = (typeof ICS_METHODS)[number];

export interface ReadIcsEvent {
  uid: string;
  sequence: number;
  /** `DTSTAMP`, an instant. */
  stamp: string | null;
  /** The occurrence it replaces in its series, an instant. */
  recurrenceId: string | null;
  cancelled: boolean;
  /** `title` may be empty; `start` and `end` are `null` in an answer or cancellation saying none. */
  event: {
    title: string;
    description: string | null;
    location: string | null;
    allDay: boolean;
    start: string | null;
    end: string | null;
    timeZone: string;
    recurrence: Recurrence | null;
    exceptions: string[];
    guests: EventGuest[];
  };
  organizer: { name: string | null; address: string; sentBy: string | null } | null;
  /** Its rule couldn't be kept: its first date only. */
  simplified: boolean;
}

export type IcsRead =
  | { readable: true; method: IcsMethod | null; events: ReadIcsEvent[]; skipped: number }
  | { readable: false };

export interface IcsReadOptions {
  /** The person's: that of floating times. */
  timeZone: string;
  /** An invitation is held to less than a file a person imports. */
  as: 'invitation' | 'import';
}

export const ICS_READ_LIMITS = {
  invitation: { bytes: 256 * 1024, events: 500, components: 500 },
  import: { bytes: 5 * 1024 * 1024, events: 5000, components: 20_000 },
} as const;

/** Events of a zero duration still take room. */
const SHORTEST_MS = 30 * 60_000;
const DAY_MS = 86_400_000;

type Jcal = [string, [string, Property['params'], string, ...unknown[]][], Jcal[]];

const propertiesOf = ([, properties]: Jcal): Property[] =>
  properties.map(([name, params, , ...values]) => ({ name, params, values }));

const instantText = (instant: number) => new Date(instant).toISOString();

function eventOf(component: Jcal, zones: Zones, personZone: string): ReadIcsEvent | null {
  const properties = propertiesOf(component);
  const find = (name: string) => properties.find((property) => property.name === name);
  const all = (name: string) => properties.filter((property) => property.name === name);
  const uid = oneLine(textOf(find('uid'), 255));
  if (!uid) return null;

  const instantOf = (property: Property | undefined, value = property?.values[0]) => {
    const time = fileTime(value);
    return time && property ? zones.instant(time, paramOf(property, 'tzid')) : null;
  };
  const startProperty = find('dtstart');
  const startTime = fileTime(startProperty?.values[0]);
  if (startProperty && !startTime) return null;
  const start = instantOf(startProperty);
  const allDay = startTime?.dateOnly ?? false;
  const rules = all('x-ismou-rrule');
  const tzid = startProperty && paramOf(startProperty, 'tzid');
  // A series written in UTC repeats in UTC; a single instant is shown where the person is.
  const timeZone = allDay
    ? personZone
    : startTime?.utc
      ? rules.length > 0
        ? 'UTC'
        : personZone
      : zones.zoneOf(tzid);

  let end: number | null = null;
  if (start !== null) {
    const written = instantOf(find('dtend'));
    const duration = durationOf(find('duration')?.values[0]);
    if (find('dtend') && written === null) return null;
    if (find('duration') && duration === null) return null;
    end = written ?? (duration === null ? start : start + duration);
    if (end < start) return null;
    if (end === start) end = start + (allDay ? DAY_MS : SHORTEST_MS);
  }

  let recurrence: Recurrence | null = null;
  let simplified = false;
  if (rules.length > 0 || all('rdate').length > 0) {
    const rule = rules.length === 1 ? rules[0]?.values[0] : undefined;
    if (typeof rule === 'string' && start !== null && all('rdate').length === 0) {
      const wall = wallIn(start, timeZone);
      recurrence = recurrenceOf(rule, wall, timeZone);
      // Days named in a zone only the file knows may not be the same in the person's.
      const moved =
        recurrence !== null &&
        recurrence.weekdays.length > 0 &&
        startTime !== null &&
        !startTime.utc &&
        new Date(startTime.wall).getUTCDay() !== new Date(wall).getUTCDay();
      if (moved) recurrence = null;
    }
    simplified = recurrence === null;
  }

  const recurrenceId = instantOf(find('recurrence-id'));
  const organizerProperty = find('organizer');
  const organizer = addressOf(organizerProperty?.values[0]);
  const stamp = instantOf(find('dtstamp'));
  const sequence = Number(find('sequence')?.values[0] ?? 0);
  return {
    uid,
    sequence: Number.isSafeInteger(sequence) && sequence >= 0 ? sequence : 0,
    stamp: stamp === null ? null : instantText(stamp),
    recurrenceId: recurrenceId === null ? null : instantText(recurrenceId),
    cancelled: textOf(find('status'), 20).toUpperCase() === 'CANCELLED',
    event: {
      title: oneLine(textOf(find('summary'), 200)),
      description: textOf(find('description'), 4000) || null,
      location: oneLine(textOf(find('location'), 200)) || null,
      allDay,
      start: start === null ? null : instantText(start),
      end: end === null ? null : instantText(end),
      timeZone,
      recurrence,
      exceptions: recurrence
        ? all('exdate')
            .flatMap((property) => property.values.map((value) => instantOf(property, value)))
            .flatMap((instant) => (instant === null ? [] : [instantText(instant)]))
        : [],
      guests: guestsOf(all('attendee')),
    },
    organizer:
      organizer && organizerProperty
        ? {
            name: nameOf(organizerProperty),
            address: organizer,
            sentBy: addressOf(paramOf(organizerProperty, 'sent-by')?.replaceAll('"', '')),
          }
        : null,
    simplified,
  };
}

function parse(text: string): Jcal[] {
  // Rules are read by us, never by the parser: it neither throws on one nor expands it.
  const parsed = ICAL.parse(text.replace(/^RRULE(?=[;:])/gim, 'X-ISMOU-RRULE')) as unknown as
    | Jcal
    | Jcal[];
  return (typeof parsed[0] === 'string' ? [parsed as Jcal] : (parsed as Jcal[])).filter(
    ([name]) => name === 'vcalendar',
  );
}

export function readIcs(text: string, { timeZone, as }: IcsReadOptions): IcsRead {
  const limits = ICS_READ_LIMITS[as];
  if (new TextEncoder().encode(text).length > limits.bytes) return { readable: false };
  let components = 0;
  for (const _ of text.matchAll(/^BEGIN:/gim)) {
    if (++components > limits.components) return { readable: false };
  }
  try {
    const calendars = parse(text);
    if (calendars.length === 0) return { readable: false };
    const parts = calendars.flatMap(([, , inner]) => inner);
    const defined = new Map<string, Observance[]>();
    for (const part of parts.filter(([name]) => name === 'vtimezone')) {
      const tzid = textOf(
        propertiesOf(part).find(({ name }) => name === 'tzid'),
        200,
      );
      defined.set(
        tzid,
        part[2].flatMap((inner) => observanceOf(propertiesOf(inner)) ?? []),
      );
    }
    const vevents = parts.filter(([name]) => name === 'vevent');
    if (vevents.length > limits.events) return { readable: false };
    const zones = zonesOfFile(defined, timeZone);
    const method = calendars[0]
      ? textOf(
          propertiesOf(calendars[0]).find(({ name }) => name === 'method'),
          20,
        ).toUpperCase()
      : '';
    const known = ICS_METHODS.find((name) => name === method) ?? null;
    const timeless = known === 'REPLY' || known === 'CANCEL';
    const events: ReadIcsEvent[] = [];
    for (const vevent of vevents) {
      const event = eventOf(vevent, zones, timeZone);
      if (event && (event.event.start !== null || timeless)) events.push(event);
    }
    return { readable: true, method: known, events, skipped: vevents.length - events.length };
  } catch {
    return { readable: false };
  }
}
