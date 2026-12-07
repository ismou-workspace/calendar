import {
  type CalendarEvent,
  type CalendarEventFields,
  type EventTiming,
  type InstantRange,
  lastEndOf,
} from '@ismou-workspace/calendar-contracts';
import { and, asc, eq, gt, isNull, lt, or, type SQL } from 'drizzle-orm';
import type { CalendarDatabase } from '../../database/calendar-database';
import { calendarEvents } from './calendar-event.entity';

/** An event as stored: its data, and what the envelope tells of it. */
export interface StoredEvent {
  id: string;
  ownerId: string;
  calendarId: string;
  event: CalendarEvent;
  createdAt: Date;
  updatedAt: Date;
}

/** Who created an event, and through which app. */
export interface EventCreator {
  accountId: string;
  appId: string;
}

/** Narrows a list to one calendar, or one event. */
export interface EventScope {
  calendarId?: string;
  eventId?: string;
}

type CalendarEventRow = typeof calendarEvents.$inferSelect;

const toStored = (row: CalendarEventRow): StoredEvent => ({
  id: row.id,
  ownerId: row.ownerId,
  calendarId: row.calendarId,
  event: {
    title: row.title,
    description: row.description,
    location: row.location,
    allDay: row.allDay,
    start: row.startsAt.toISOString(),
    end: row.endsAt.toISOString(),
    timeZone: row.timeZone,
    recurrence: row.recurrence,
    exceptions: row.exceptions,
    createdBy: { accountId: row.createdByAccountId, appId: row.createdByAppId },
  },
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

/** The stored columns of an event's fields, with when its last occurrence ends. */
function columnsOf(fields: CalendarEventFields) {
  const timing: EventTiming = { ...fields, exceptions: [] };
  return {
    title: fields.title,
    description: fields.description,
    location: fields.location,
    allDay: fields.allDay,
    startsAt: new Date(fields.start),
    endsAt: new Date(fields.end),
    lastEndsAt: lastEndOf(timing),
    timeZone: fields.timeZone,
    recurrence: fields.recurrence,
  };
}

/** Whether two timings make the same occurrences, removed ones aside. */
function sameTiming(event: CalendarEvent, fields: CalendarEventFields): boolean {
  return (
    Date.parse(fields.start) === Date.parse(event.start) &&
    Date.parse(fields.end) === Date.parse(event.end) &&
    fields.allDay === event.allDay &&
    fields.timeZone === event.timeZone &&
    JSON.stringify(fields.recurrence) === JSON.stringify(event.recurrence)
  );
}

/** Events, always read for their owner. */
export function createCalendarEventRepository(database: CalendarDatabase) {
  const ownedBy = (ownerId: string, ...conditions: (SQL | undefined)[]) =>
    and(eq(calendarEvents.ownerId, ownerId), ...conditions);
  const inScope = ({ calendarId, eventId }: EventScope) => [
    calendarId === undefined ? undefined : eq(calendarEvents.calendarId, calendarId),
    eventId === undefined ? undefined : eq(calendarEvents.id, eventId),
  ];

  return {
    findOwned(ownerId: string, eventId: string): StoredEvent | undefined {
      const row = database
        .select()
        .from(calendarEvents)
        .where(ownedBy(ownerId, eq(calendarEvents.id, eventId)))
        .get();
      return row && toStored(row);
    },

    /** The owner's events (series whole) in `scope`, at any date, by start. */
    listAll(ownerId: string, scope: EventScope = {}): StoredEvent[] {
      return database
        .select()
        .from(calendarEvents)
        .where(ownedBy(ownerId, ...inScope(scope)))
        .orderBy(asc(calendarEvents.startsAt))
        .all()
        .map(toStored);
    },

    /** The owner's events (series whole) that may have an occurrence overlapping the range. */
    listInRange(
      ownerId: string,
      { from, to }: InstantRange,
      scope: EventScope = {},
    ): StoredEvent[] {
      return database
        .select()
        .from(calendarEvents)
        .where(
          ownedBy(
            ownerId,
            ...inScope(scope),
            lt(calendarEvents.startsAt, to),
            or(isNull(calendarEvents.lastEndsAt), gt(calendarEvents.lastEndsAt, from)),
          ),
        )
        .orderBy(asc(calendarEvents.startsAt))
        .all()
        .map(toStored);
    },

    create(
      ownerId: string,
      calendarId: string,
      fields: CalendarEventFields,
      creator: EventCreator,
    ): StoredEvent {
      const now = new Date();
      return toStored(
        database
          .insert(calendarEvents)
          .values({
            ...columnsOf(fields),
            ownerId,
            calendarId,
            exceptions: [],
            createdByAccountId: creator.accountId,
            createdByAppId: creator.appId,
            createdAt: now,
            updatedAt: now,
          })
          .returning()
          .get(),
      );
    },

    /**
     * Moves it to `calendarId` and replaces every field when `fields` are given. Removed
     * occurrences stay removed while the series keeps its times; once they change, the removed
     * starts match nothing any more and are forgotten.
     */
    update(
      stored: StoredEvent,
      { calendarId, fields }: { calendarId: string; fields: CalendarEventFields | undefined },
    ): void {
      database
        .update(calendarEvents)
        .set({
          calendarId,
          ...(fields && {
            ...columnsOf(fields),
            exceptions: sameTiming(stored.event, fields) ? stored.event.exceptions : [],
          }),
          updatedAt: new Date(),
        })
        .where(eq(calendarEvents.id, stored.id))
        .run();
    },

    setExceptions(eventId: string, exceptions: string[]): void {
      database
        .update(calendarEvents)
        .set({ exceptions, updatedAt: new Date() })
        .where(eq(calendarEvents.id, eventId))
        .run();
    },

    delete(eventId: string): void {
      database.delete(calendarEvents).where(eq(calendarEvents.id, eventId)).run();
    },
  };
}

export type CalendarEventRepository = ReturnType<typeof createCalendarEventRepository>;
