import { entityKey } from '@ismou-workspace/app-react';
import {
  birthdaysInRange,
  type Calendar,
  type CalendarColor,
  type CalendarEvent,
  expandOccurrences,
  type InstantRange,
  type OccurrenceTime,
} from '@ismou-workspace/calendar-contracts';
import type { Contact } from '@ismou-workspace/contacts-contracts';
import type { Entity } from '@ismou-workspace/contracts';

export type CalendarEntity = Entity<Calendar>;
export type EventEntity = Entity<CalendarEvent>;
export type ContactEntity = Entity<Contact>;

/** The key the birthdays go by, beside the calendars' `entityKey`s (to hide them). */
export const BIRTHDAYS_KEY = 'birthdays';

/** The colour of the birthdays. */
export const BIRTHDAYS_COLOR: CalendarColor = 'violet';

/** The colour of an event whose calendar the account doesn't see (an event shared alone). */
export const UNLISTED_CALENDAR_COLOR: CalendarColor = 'blue';

interface OccurrenceBase {
  /** Unique among the occurrences of a range. */
  key: string;
  title: string;
  location: string | null;
  allDay: boolean;
  /** ISO instants; `end` is exclusive. */
  start: string;
  end: string;
  color: CalendarColor;
}

/** One occurrence of an event of any provider. */
export interface EventOccurrence extends OccurrenceBase {
  kind: 'event';
  event: EventEntity;
  /** Its calendar's key (`entityKey`); `undefined` for an event without one. */
  calendarKey: string | undefined;
}

/** One year's birthday of a contact. */
export interface BirthdayOccurrence extends OccurrenceBase {
  kind: 'birthday';
  contact: ContactEntity;
}

/** What the views show: an event's occurrence, or a birthday. */
export type Occurrence = EventOccurrence | BirthdayOccurrence;

/** The key of an event's calendar: the same provider and owner, its parent's id. */
export function calendarKeyOf(event: EventEntity): string | undefined {
  return event.parent
    ? entityKey({ providerId: event.providerId, ownerId: event.ownerId, id: event.parent.id })
    : undefined;
}

/** One occurrence of an event, in its calendar's colour. */
export function eventOccurrence(
  event: EventEntity,
  { start, end }: OccurrenceTime,
  colorOf: (calendarKey: string | undefined) => CalendarColor,
): EventOccurrence {
  const calendarKey = calendarKeyOf(event);
  return {
    kind: 'event',
    key: `${entityKey(event)}@${start.toISOString()}`,
    title: event.data.title,
    location: event.data.location,
    allDay: event.data.allDay,
    start: start.toISOString(),
    end: end.toISOString(),
    color: colorOf(calendarKey),
    event,
    calendarKey,
  };
}

/** The occurrences of these events (series expanded) overlapping the range. */
export function eventOccurrences(
  events: readonly EventEntity[],
  range: InstantRange,
  colorOf: (calendarKey: string | undefined) => CalendarColor,
): EventOccurrence[] {
  return events.flatMap((event) =>
    expandOccurrences(event.data, range).map((time) => eventOccurrence(event, time, colorOf)),
  );
}

/** The contacts' birthdays overlapping the range, as all-day events of `timeZone`. */
export function birthdayOccurrences(
  contacts: readonly ContactEntity[],
  range: InstantRange,
  timeZone: string,
  titleOf: (contact: ContactEntity) => string,
): BirthdayOccurrence[] {
  const people = contacts.map((contact) => ({ contact, birthday: contact.data.birthday }));
  return birthdaysInRange(people, range, timeZone).map(
    ({ person: { contact }, year, start, end }): BirthdayOccurrence => ({
      kind: 'birthday',
      key: `${BIRTHDAYS_KEY}:${entityKey(contact)}@${year}`,
      title: titleOf(contact),
      location: null,
      allDay: true,
      start: start.toISOString(),
      end: end.toISOString(),
      color: BIRTHDAYS_COLOR,
      contact,
    }),
  );
}

/** A contact's name, as the birthdays show it. */
export function contactName({ data }: ContactEntity): string {
  return `${data.firstName} ${data.lastName}`.trim();
}
