import type { CoreChangesClient } from '@ismou-workspace/app-server';
import {
  AVAILABILITY_TYPE_ID,
  type CalendarEvent,
  type CalendarEventFields,
  EVENT_TYPE_ID,
  eventSearchRank,
  type InstantRange,
  isOccurrenceStart,
  nearestOccurrence,
} from '@ismou-workspace/calendar-contracts';
import type { ReportedEntityChange } from '@ismou-workspace/contracts';
import { HTTPException } from 'hono/http-exception';
import type { CalendarService } from '../calendars/calendar.service';
import type { StoredGuest } from './calendar-event.entity';
import type {
  CalendarEventRepository,
  EventCreator,
  EventScope,
  StoredEvent,
} from './calendar-event.repository';

export interface CalendarEventServiceOptions {
  events: CalendarEventRepository;
  /** An event lives in a calendar of its owner. */
  calendars: Pick<CalendarService, 'getCalendar'>;
  /** What changes beside what the core wrote, for live updates (fire and forget). */
  changes: Pick<CoreChangesClient, 'entity'>;
  /** Whether guests know of an event, or are about to: a change then needs a later `SEQUENCE`. */
  wasTold: (stored: StoredEvent) => boolean;
}

/** What an update changes: the calendar it moves to, its fields, or both. */
export interface EventChange {
  calendarId?: string;
  fields?: CalendarEventFields;
}

const notFound = () => new HTTPException(404, { message: 'Event not found.' });
// Never a 404 for a trashed event: the core would drop its shares.
const deleted = () => new HTTPException(409, { message: 'This event was deleted.' });
// Not a 404: that would tell the core the event itself is gone.
const noOccurrence = () => new HTTPException(400, { message: 'This occurrence does not exist.' });

/** Whether two timings make the same occurrences, removed ones aside. */
export function sameTiming(event: CalendarEvent, fields: CalendarEventFields): boolean {
  return (
    Date.parse(fields.start) === Date.parse(event.start) &&
    Date.parse(fields.end) === Date.parse(event.end) &&
    fields.allDay === event.allDay &&
    fields.timeZone === event.timeZone &&
    JSON.stringify(fields.recurrence) === JSON.stringify(event.recurrence)
  );
}

// An invited person changes what is theirs: the calendar, their reminder, keeping it or not.
const organizersOnly = () =>
  new HTTPException(409, { message: 'Only the organizer can change this event.' });

const contentOf = (event: CalendarEvent | CalendarEventFields) =>
  JSON.stringify([
    event.title,
    event.description,
    event.location,
    event.guests.map(({ name, address }) => [name, address]),
  ]);

/** The guests of an input, keeping what each had answered; new times ask them again. */
function answeredGuests(
  { sync }: StoredEvent,
  fields: CalendarEventFields,
  retimed: boolean,
): StoredGuest[] {
  return fields.guests.map((guest) => {
    const before = sync.guests.find(({ name, address }) =>
      guest.address ? address === guest.address : name === guest.name,
    );
    if (!before?.answer) return guest;
    return {
      ...guest,
      answer: retimed ? 'needs-action' : before.answer,
      answeredStamp: before.answeredStamp,
    };
  });
}

/** Events to come soonest first, then past ones latest first. */
function inOrderOfInterest(events: readonly { stored: StoredEvent; rank: number }[]) {
  const at = new Date();
  return events
    .map(({ stored, rank }) => {
      const nearest = nearestOccurrence(stored.event, at);
      const start = (nearest?.start ?? new Date(stored.event.start)).getTime();
      const upcoming = nearest?.upcoming ?? false;
      return { stored, rank, past: upcoming ? 0 : 1, order: upcoming ? start : -start };
    })
    .sort(
      (left, right) => left.rank - right.rank || left.past - right.past || left.order - right.order,
    )
    .map(({ stored }) => stored);
}

/** An owner's events, in its calendars. An event of another owner is indistinguishable from none. */
export function createCalendarEventService({
  events,
  calendars,
  changes,
  wasTold,
}: CalendarEventServiceOptions) {
  /** An event that exists, out of the trash, in a calendar out of it. */
  function getEvent(ownerId: string, eventId: string): StoredEvent {
    const event = events.findOwned(ownerId, eventId);
    if (!event) throw notFound();
    calendars.getCalendar(ownerId, event.calendarId);
    if (event.deletedAt) throw deleted();
    return event;
  }

  /** The busy times of a calendar follow its events. */
  function busyChanged(ownerId: string, calendarId: string): void {
    void changes.entity({
      type: AVAILABILITY_TYPE_ID,
      ownerId,
      id: calendarId,
      change: 'updated',
      parentId: null,
    });
  }

  /** What changed beside the event the core's call names, its ancestors read from it. */
  function report(event: StoredEvent, change: ReportedEntityChange): void {
    void changes.entity({
      type: EVENT_TYPE_ID,
      ownerId: event.ownerId,
      id: event.id,
      change,
      parentId: change === 'deleted' ? event.calendarId : undefined,
    });
  }

  function reportAll(changed: readonly StoredEvent[], change: ReportedEntityChange): void {
    for (const event of changed) report(event, change);
  }

  /** The `SEQUENCE` an event takes when it changes: a later one once its guests know of it. */
  const sequenceOf = (stored: StoredEvent) =>
    stored.sync.sequence + (!stored.event.organizer && wasTold(stored) ? 1 : 0);

  return {
    getEvent,

    /** The stored event, whatever became of it: to place it among what it lies in. */
    find(ownerId: string, eventId: string): StoredEvent | undefined {
      return events.findOwned(ownerId, eventId);
    },

    /** Every event of a calendar, series whole. */
    inCalendar(ownerId: string, calendarId: string): StoredEvent[] {
      return events.listAll(ownerId, { calendarId });
    },

    /** The events (series whole) overlapping the range, in `scope`. */
    list(ownerId: string, range: InstantRange, scope?: EventScope): StoredEvent[] {
      return events.listInRange(ownerId, range, scope);
    },

    /** The events (series whole) in `scope` at any date matching `search`, best first. */
    search(ownerId: string, search: string, scope?: EventScope): StoredEvent[] {
      return inOrderOfInterest(
        events.listAll(ownerId, scope).flatMap((stored) => {
          const rank = eventSearchRank(stored.event, search);
          return rank === undefined ? [] : [{ stored, rank }];
        }),
      );
    },

    /** The events having one of these addresses (in lower case) among their guests. */
    withGuests(ownerId: string, addresses: readonly string[], scope?: EventScope): StoredEvent[] {
      const wanted = new Set(addresses);
      return inOrderOfInterest(
        events
          .listAll(ownerId, scope)
          .filter(({ event }) =>
            event.guests.some(({ address }) => address && wanted.has(address.toLowerCase())),
          )
          .map((stored) => ({ stored, rank: 0 })),
      );
    },

    /** Whether the owner's event lies in a calendar, or is a series' changed occurrence. */
    isIn(ownerId: string, eventId: string, ancestor: { calendarId?: string; seriesId?: string }) {
      const event = events.findOwned(ownerId, eventId);
      if (!event) return false;
      return ancestor.calendarId === undefined
        ? event.event.series?.id === ancestor.seriesId
        : event.calendarId === ancestor.calendarId;
    },

    create(
      ownerId: string,
      calendarId: string,
      fields: CalendarEventFields,
      creator: EventCreator,
    ): StoredEvent {
      calendars.getCalendar(ownerId, calendarId);
      const created = events.create(ownerId, calendarId, fields, creator);
      busyChanged(ownerId, calendarId);
      return created;
    },

    /**
     * Replaces the whole series, and moves it to another calendar of the owner. New times make
     * other occurrences: what was removed or changed alone is forgotten.
     */
    update(ownerId: string, eventId: string, { calendarId, fields }: EventChange): StoredEvent {
      const stored = getEvent(ownerId, eventId);
      if (calendarId !== undefined) calendars.getCalendar(ownerId, calendarId);
      if (fields?.recurrence && stored.event.series) {
        throw new HTTPException(400, { message: 'A changed occurrence does not repeat.' });
      }
      const target = calendarId ?? stored.calendarId;
      const retimed = fields !== undefined && !sameTiming(stored.event, fields);
      if (
        fields &&
        stored.event.organizer &&
        (retimed || contentOf(fields) !== contentOf(stored.event))
      ) {
        throw organizersOnly();
      }
      events.update(eventId, {
        calendarId: target,
        fields,
        ...(retimed && { exceptions: [] }),
        ...(fields && {
          sync: {
            guests: answeredGuests(stored, fields, retimed),
            ...(retimed && { sequence: sequenceOf(stored) }),
          },
        }),
      });
      const detached = events.listDetached(eventId);
      if (retimed && detached.length > 0) {
        events.delete(detached.map(({ id }) => id));
        reportAll(detached, 'deleted');
      } else if (target !== stored.calendarId) {
        for (const occurrence of detached) {
          events.update(occurrence.id, { calendarId: target });
          report({ ...occurrence, calendarId: target }, 'updated');
        }
      }
      busyChanged(ownerId, target);
      if (target !== stored.calendarId) busyChanged(ownerId, stored.calendarId);
      return getEvent(ownerId, eventId);
    },

    /** For good: the whole series. */
    delete(ownerId: string, eventId: string): void {
      const stored = events.findOwned(ownerId, eventId);
      if (!stored) throw notFound();
      const detached = events.listDetached(eventId);
      events.delete([eventId, ...detached.map(({ id }) => id)]);
      reportAll(detached, 'deleted');
      busyChanged(ownerId, stored.calendarId);
    },

    /** Out of sight until restored, its changed occurrences with it. */
    trash(ownerId: string, eventId: string): void {
      const stored = getEvent(ownerId, eventId);
      const detached = events.listDetached(eventId).filter(({ deletedAt }) => !deletedAt);
      for (const each of [stored, ...detached]) {
        events.patch(each.id, { sequence: sequenceOf(each) });
      }
      events.setDeletedAt([eventId, ...detached.map(({ id }) => id)], new Date());
      reportAll(detached, 'deleted');
      busyChanged(ownerId, stored.calendarId);
    },

    /** Out of the trash, with what was trashed along. */
    restore(ownerId: string, eventId: string): StoredEvent {
      const stored = events.findOwned(ownerId, eventId);
      if (!stored) throw notFound();
      calendars.getCalendar(ownerId, stored.calendarId);
      const trashedAt = stored.deletedAt?.getTime();
      if (trashedAt === undefined) return stored;
      const along = events
        .listDetached(eventId)
        .filter(({ deletedAt }) => deletedAt?.getTime() === trashedAt);
      // One brought back since, by its `UID`, takes its place.
      const taken = events
        .listByUid(ownerId, stored.sync.uid)
        .some(
          (other) =>
            !other.deletedAt &&
            other.event.series?.start === stored.event.series?.start &&
            other.sync.recurrenceId?.getTime() === stored.sync.recurrenceId?.getTime(),
        );
      if (taken) throw new HTTPException(409, { message: 'This event is already there.' });
      for (const each of [stored, ...along]) {
        events.patch(each.id, { sequence: sequenceOf(each), cancelled: false });
      }
      events.setDeletedAt([eventId, ...along.map(({ id }) => id)], null);
      reportAll(along, 'created');
      busyChanged(ownerId, stored.calendarId);
      return getEvent(ownerId, eventId);
    },

    /** Removes the occurrence of a series starting at `start`; the others stay. */
    deleteOccurrence(ownerId: string, eventId: string, start: Date): void {
      const stored = getEvent(ownerId, eventId);
      const { calendarId, event } = stored;
      if (!event.recurrence || !isOccurrenceStart(event, start)) throw noOccurrence();
      events.patch(eventId, { sequence: sequenceOf(stored) });
      events.setExceptions(eventId, [...event.exceptions, start.toISOString()]);
      busyChanged(ownerId, calendarId);
    },

    /** The occurrence at `start` becomes an event of its own, as `fields` say. */
    updateOccurrence(
      ownerId: string,
      eventId: string,
      start: Date,
      fields: CalendarEventFields,
    ): StoredEvent {
      const stored = getEvent(ownerId, eventId);
      if (!stored.event.recurrence || !isOccurrenceStart(stored.event, start)) {
        throw noOccurrence();
      }
      if (stored.event.organizer) throw organizersOnly();
      const retimed =
        Date.parse(fields.start) !== start.getTime() ||
        Date.parse(fields.end) - Date.parse(fields.start) !==
          Date.parse(stored.event.end) - Date.parse(stored.event.start);
      const made = events.detach(stored, { id: eventId, start }, fields, {
        guests: answeredGuests(stored, fields, retimed),
        sequence: sequenceOf(stored),
      });
      report(made, 'created');
      busyChanged(ownerId, stored.calendarId);
      return made;
    },

    /** Puts the occurrence at `start` back as the series has it. */
    restoreOccurrence(ownerId: string, eventId: string, start: Date): void {
      const stored = getEvent(ownerId, eventId);
      const { calendarId, event } = stored;
      const exceptions = event.exceptions.filter((other) => Date.parse(other) !== start.getTime());
      if (exceptions.length === event.exceptions.length) throw noOccurrence();
      const changed = events
        .listDetached(eventId)
        .filter((occurrence) => occurrence.event.series?.start === start.toISOString());
      events.delete(changed.map(({ id }) => id));
      events.patch(eventId, { sequence: sequenceOf(stored) });
      events.setExceptions(eventId, exceptions);
      reportAll(changed, 'deleted');
      busyChanged(ownerId, calendarId);
    },

    /** Deletes for good what was trashed before `before`, and tells the pages. */
    purgeTrashed(before: Date, ownerId?: string): number {
      const purged = events.deleteTrashed(before, ownerId);
      reportAll(purged, 'deleted');
      return purged.length;
    },

    sizes: (ownerId: string) => events.sizesByOwner(ownerId),
  };
}

export type CalendarEventService = ReturnType<typeof createCalendarEventService>;
