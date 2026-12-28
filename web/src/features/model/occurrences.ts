import { entityKey } from '@ismou-workspace/app-react';
import {
  birthdaysInRange,
  type CalendarEvent,
  expandOccurrences,
} from '@ismou-workspace/calendar-contracts';
import type { Tint } from '@ismou-workspace/contracts';
import { addDays, startOfDay } from 'date-fns';
import { fromWall, toWall } from '../time/zone';
import type { DateRange } from '../views/calendar-range';
import type { AvailabilityEntity, CalendarEntity, ContactEntity, EventEntity } from './entities';

interface Base {
  /** Unique among the occurrences of a range. */
  key: string;
  title: string;
  location: string | null;
  allDay: boolean;
  /** Wall-clock of the display zone (an all-day event: its own days); `end` is exclusive. */
  start: Date;
  end: Date;
  tint: Tint;
}

export interface EventOccurrence extends Base {
  kind: 'event';
  event: EventEntity;
  /** Its calendar's key (`entityKey`); `undefined` for an event without one. */
  calendarKey: string | undefined;
  /** The start of this occurrence, ISO, as the API names it. */
  at: string;
}

export interface BirthdayOccurrence extends Base {
  kind: 'birthday';
  contact: ContactEntity;
}

export interface BusyOccurrence extends Base {
  kind: 'busy';
  availability: AvailabilityEntity;
}

/** What the views show: an event's occurrence, a birthday, or a busy time. */
export type Occurrence = EventOccurrence | BirthdayOccurrence | BusyOccurrence;

/** The key of an event's calendar: the same provider and owner, its parent's id. */
export function calendarKeyOf(event: EventEntity): string | undefined {
  return event.parent
    ? entityKey({ providerId: event.providerId, ownerId: event.ownerId, id: event.parent.id })
    : undefined;
}

/** The colour of an event whose calendar the account doesn't see (an event shared alone). */
export const tintOf = (event: EventEntity, calendar: CalendarEntity | undefined): Tint =>
  calendar?.data.color ?? event.data.color;

/** A start and end of instants as the wall-clock days or times they are drawn at. */
export function wallSpan(
  start: Date,
  end: Date,
  { allDay, timeZone }: Pick<CalendarEvent, 'allDay' | 'timeZone'>,
  zone: string,
): { start: Date; end: Date } {
  if (!allDay) return { start: toWall(start, zone), end: toWall(end, zone) };
  // An all-day event keeps its days, wherever it is read from.
  const first = startOfDay(toWall(start, timeZone));
  const last = startOfDay(toWall(end, timeZone));
  return { start: first, end: last > first ? last : addDays(first, 1) };
}

export function eventOccurrence(
  event: EventEntity,
  time: { start: Date; end: Date },
  calendar: CalendarEntity | undefined,
  zone: string,
): EventOccurrence {
  return {
    kind: 'event',
    key: `${entityKey(event)}@${time.start.toISOString()}`,
    title: event.data.title,
    location: event.data.location,
    allDay: event.data.allDay,
    ...wallSpan(time.start, time.end, event.data, zone),
    tint: tintOf(event, calendar),
    event,
    calendarKey: calendarKeyOf(event),
    at: time.start.toISOString(),
  };
}

/** A day's margin on each side, for the events read in another zone. */
function instantRange({ from, to }: DateRange, zone: string) {
  return { from: fromWall(addDays(from, -1), zone), to: fromWall(addDays(to, 1), zone) };
}

export const overlaps = (one: { start: Date; end: Date }, { from, to }: DateRange) =>
  one.start < to && one.end > from;

/** The occurrences of these events (series expanded) in a wall-clock range. */
export function eventOccurrences(
  events: readonly EventEntity[],
  range: DateRange,
  calendarOf: (key: string | undefined) => CalendarEntity | undefined,
  zone: string,
): EventOccurrence[] {
  const instants = instantRange(range, zone);
  return events.flatMap((event) => {
    const calendar = calendarOf(calendarKeyOf(event));
    return expandOccurrences(event.data, instants)
      .map((time) => eventOccurrence(event, time, calendar, zone))
      .filter((one) => overlaps(one, range));
  });
}

export function birthdayOccurrences(
  contacts: readonly ContactEntity[],
  range: DateRange,
  zone: string,
  tint: Tint,
  titleOf: (contact: ContactEntity) => string,
): BirthdayOccurrence[] {
  const people = contacts.map((contact) => ({ contact, birthday: contact.data.birthday }));
  return birthdaysInRange(people, instantRange(range, zone), zone)
    .map(
      ({ person: { contact }, year, start, end }): BirthdayOccurrence => ({
        kind: 'birthday',
        key: `birthday:${entityKey(contact)}@${year}`,
        title: titleOf(contact),
        location: null,
        allDay: true,
        start: toWall(start, zone),
        end: toWall(end, zone),
        tint,
        contact,
      }),
    )
    .filter((one) => overlaps(one, range));
}

export function busyOccurrences(
  availability: AvailabilityEntity,
  busy: readonly { start: string; end: string; allDay: boolean }[],
  range: DateRange,
  zone: string,
  title: string,
): BusyOccurrence[] {
  return busy
    .map(
      (span): BusyOccurrence => ({
        kind: 'busy',
        key: `busy:${entityKey(availability)}@${span.start}`,
        title,
        location: null,
        allDay: span.allDay,
        start: toWall(span.start, zone),
        end: toWall(span.end, zone),
        tint: availability.data.color,
        availability,
      }),
    )
    .filter((one) => overlaps(one, range));
}

export const byStart = (a: Occurrence, b: Occurrence) =>
  Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime();
