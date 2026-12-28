import ICAL from 'ical.js';
import type { CalendarEvent } from '../event.type.ts';
import type { EventGuest } from '../guests.ts';
import { lastEndOf } from '../occurrences.ts';
import { clean, oneLine } from './text.ts';
import { type Component, instantIn, timeZoneComponent, wallIn, wallOf, wallText } from './zones.ts';

/* Writing `.ics` files (RFC 5545) and the messages of invitations (iMIP, RFC 6047). */

export interface IcsEvent {
  id: string;
  event: CalendarEvent;
  updatedAt: string | null;
  /** As received or first made; `<id>@ismou` when left out (its series' for an occurrence). */
  uid?: string;
  sequence?: number;
  /** A received occurrence kept without its series: the start it replaces. */
  recurrenceId?: string;
}

export interface IcsPerson {
  name: string | null;
  address: string;
}

export interface InvitationIcs {
  method: 'REQUEST' | 'REPLY' | 'CANCEL';
  /** A single event, or a series and its changed occurrences; or one occurrence. */
  events: readonly IcsEvent[];
  organizer: IcsPerson;
  /** Who it is for or from; left out: each event's guests. A reply holds the replying one. */
  attendees?: readonly EventGuest[];
  stamp: Date;
}

const PRODUCT = '-//Ismou//Calendar//EN';
/** How many years of a zone are written for a series without end. */
const ENDLESS_YEARS = 10;

const uidOf = ({ id, event, uid }: IcsEvent) => uid ?? `${event.series?.id ?? id}@ismou`;

/** How a time is written: a day, a wall-clock time of a zone, or an instant. */
interface Form {
  allDay: boolean;
  timeZone: string;
  local: boolean;
}

type Property = unknown[];

function timeProperty(name: string, instants: readonly string[], form: Form): Property {
  const wall = (instant: string) => wallIn(Date.parse(instant), form.timeZone);
  if (form.allDay) {
    return [name, {}, 'date', ...instants.map((instant) => wallText(wall(instant), true))];
  }
  if (!form.local) {
    return [
      name,
      {},
      'date-time',
      ...instants.map((instant) => `${wallText(Date.parse(instant))}Z`),
    ];
  }
  return [
    name,
    { tzid: form.timeZone },
    'date-time',
    ...instants.map((instant) => wallText(wall(instant))),
  ];
}

function ruleOf({ recurrence, allDay, timeZone }: CalendarEvent): Record<string, unknown> | null {
  if (!recurrence) return null;
  const { frequency, interval, weekdays, nth, end } = recurrence;
  const rule: Record<string, unknown> = { freq: frequency.toUpperCase() };
  if (interval > 1) rule.interval = interval;
  if (nth) rule.byday = `${nth.week}${nth.day}`;
  else if (frequency === 'weekly' && weekdays.length > 0) rule.byday = weekdays;
  if (end.kind === 'count') rule.count = end.count;
  if (end.kind === 'until') {
    const [year = 0, month = 0, day = 0] = end.date.split('-').map(Number);
    // The last instant of that day in the zone.
    const last = instantIn(wallOf(year, month, day, 23, 59, 59), timeZone);
    rule.until = allDay ? end.date : `${wallText(last)}Z`;
  }
  return rule;
}

const personProperty = (
  name: string,
  { name: cn, address }: IcsPerson,
  params: Record<string, string> = {},
): Property => [
  name,
  { ...(cn && { cn: oneLine(cn).replaceAll('"', "'") }), ...params },
  'cal-address',
  `mailto:${oneLine(address)}`,
];

interface Written {
  method?: InvitationIcs['method'];
  organizer?: IcsPerson;
  attendees?: readonly EventGuest[] | undefined;
  stamp?: Date;
}

function eventComponent(
  item: IcsEvent,
  series: IcsEvent | undefined,
  detached: readonly string[],
  { method, organizer, attendees, stamp }: Written,
): Component {
  const { event, updatedAt, sequence } = item;
  const form: Form = {
    allDay: event.allDay,
    timeZone: event.timeZone,
    // A series keeps its wall-clock time; a single event is an instant.
    local: event.recurrence !== null,
  };
  const guests = attendees ?? event.guests;
  const unnamed = guests.flatMap(({ name, address }) => (address === null && name ? [name] : []));
  const notes = [event.description, unnamed.join(', ')].filter(Boolean).join('\n\n');
  const properties: Property[] = [
    ['uid', {}, 'text', oneLine(uidOf(item))],
    [
      'dtstamp',
      {},
      'date-time',
      `${wallText((stamp ?? new Date(updatedAt ?? event.start)).getTime())}Z`,
    ],
    timeProperty('dtstart', [event.start], form),
    timeProperty('dtend', [event.end], form),
    ['summary', {}, 'text', clean(event.title)],
  ];
  if (sequence !== undefined) properties.push(['sequence', {}, 'integer', sequence]);
  if (notes) properties.push(['description', {}, 'text', clean(notes)]);
  if (event.location) properties.push(['location', {}, 'text', clean(event.location)]);
  const replaced = event.series?.start ?? item.recurrenceId;
  if (replaced !== undefined) {
    // Written as the series writes its starts.
    const master = series?.event ?? event;
    properties.push(
      timeProperty('recurrence-id', [replaced], {
        allDay: master.allDay,
        timeZone: master.timeZone,
        local: true,
      }),
    );
  }
  const rule = ruleOf(event);
  if (rule) {
    properties.push(['rrule', {}, 'recur', rule]);
    const removed = event.exceptions.filter(
      (start) => !detached.some((other) => Date.parse(other) === Date.parse(start)),
    );
    if (removed.length > 0) properties.push(timeProperty('exdate', removed, form));
  }
  if (method === 'CANCEL') properties.push(['status', {}, 'text', 'CANCELLED']);
  const from = organizer ?? event.organizer;
  if (from?.address) properties.push(personProperty('organizer', from as IcsPerson));
  for (const { name, address, answer } of guests) {
    if (address === null) continue;
    properties.push(
      personProperty(
        'attendee',
        { name, address },
        {
          ...(answer && { partstat: answer.toUpperCase() }),
          ...(method === 'REQUEST' && { rsvp: 'TRUE' }),
        },
      ),
    );
  }
  return ['vevent', properties, []];
}

/** The years each zone written with its wall-clock times spans. */
function zonesOf(events: readonly IcsEvent[], masters: Map<string, IcsEvent>): Component[] {
  const spans = new Map<string, [number, number]>();
  for (const item of events) {
    const master = item.event.series ? (masters.get(uidOf(item)) ?? item) : item;
    const { event } = master;
    const replaces = item.event.series !== null || item.recurrenceId !== undefined;
    if (event.allDay || (!event.recurrence && !replaces)) continue;
    const first = new Date(event.start).getUTCFullYear();
    const written = new Date(item.updatedAt ?? item.event.start).getUTCFullYear();
    const last = lastEndOf(event)?.getUTCFullYear() ?? Math.max(first, written) + ENDLESS_YEARS;
    const [from, to] = spans.get(event.timeZone) ?? [first, last];
    spans.set(event.timeZone, [Math.min(from, first), Math.max(to, last)]);
  }
  return [...spans].map(([zone, [from, to]]) => timeZoneComponent(zone, from, to));
}

function calendarOf(properties: Property[], events: readonly IcsEvent[], written: Written): string {
  const masters = new Map(
    events.filter(({ event }) => !event.series).map((item) => [uidOf(item), item]),
  );
  const components = events.map((item) => {
    const detached = events.flatMap((other) =>
      other.event.series?.id === item.id ? [other.event.series.start] : [],
    );
    return eventComponent(item, masters.get(uidOf(item)), detached, written);
  });
  const calendar = [
    'vcalendar',
    [['version', {}, 'text', '2.0'], ['prodid', {}, 'text', PRODUCT], ...properties],
    [...zonesOf(events, masters), ...components],
  ];
  return `${ICAL.stringify(calendar as unknown as unknown[])}\r\n`;
}

/** A calendar as a file. Reminders are personal: none is written. */
export function icsOf(calendar: { name: string }, events: readonly IcsEvent[]): string {
  return calendarOf([['x-wr-calname', {}, 'unknown', oneLine(calendar.name)]], events, {});
}

/** The `.ics` of one invitation, answer or cancellation. */
export function invitationIcs({ method, events, ...written }: InvitationIcs): string {
  return calendarOf([['method', {}, 'text', method]], events, { method, ...written });
}

const FILE_NAME_LENGTH = 100;

export const icsFileName = (name: string) => {
  const safe = oneLine(name).replace(/[/\\]/g, '').slice(0, FILE_NAME_LENGTH).trim();
  return `${safe || 'calendar'}.ics`;
};
