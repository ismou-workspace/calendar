import { randomUUID } from 'node:crypto';
import {
  type CalendarEvent,
  type CalendarEventFields,
  type EventTiming,
  type InstantRange,
  lastEndOf,
} from '@ismou-workspace/calendar-contracts';
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  notInArray,
  or,
  type SQL,
} from 'drizzle-orm';
import type { CalendarDatabase } from '../../database/calendar-database';
import { calendars } from '../calendars/calendar.entity';
import { calendarEvents, type StoredGuest, type Told } from './calendar-event.entity';

/** An event as stored: its data, and what the envelope tells of it. */
export interface StoredEvent {
  id: string;
  ownerId: string;
  calendarId: string;
  /** `color` and `reminder` are the reader's: placeholders until whoever answers sets them. */
  event: CalendarEvent;
  createdAt: Date;
  updatedAt: Date;
  /** In the trash since then. */
  deletedAt: Date | null;
  sync: EventSync;
}

/** What invitations keep of an event, beyond what anyone reads of it. */
export interface EventSync {
  uid: string;
  recurrenceId: Date | null;
  sequence: number;
  organizerSender: string | null;
  organizerAddress: string | null;
  invitedAddress: string | null;
  stamp: number | null;
  told: Told | null;
  cancelled: boolean;
  guests: StoredGuest[];
}

/** The columns invitations set, beside an event's fields. */
export type SyncColumns = Partial<
  Pick<
    typeof calendarEvents.$inferInsert,
    | 'uid'
    | 'recurrenceId'
    | 'sequence'
    | 'organizer'
    | 'organizerSender'
    | 'organizerAddress'
    | 'invitedAddress'
    | 'answer'
    | 'stamp'
    | 'told'
    | 'cancelled'
    | 'importBatch'
    | 'guests'
    | 'exceptions'
    | 'deletedAt'
    | 'calendarId'
  >
>;

/** Who created an event, and through which app. */
export interface EventCreator {
  accountId: string;
  appId: string;
}

/** Narrows a list to one calendar, or one event with the occurrences changed alone. */
export interface EventScope {
  calendarId?: string;
  eventId?: string;
}

/** The series an occurrence changed alone comes from, and the start it replaces. */
export interface SeriesOccurrence {
  id: string;
  start: Date;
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
    guests: row.guests.map(({ name, address, answer }) => ({
      name,
      address,
      answer: answer ?? null,
    })),
    series:
      row.seriesId && row.seriesStart
        ? { id: row.seriesId, start: row.seriesStart.toISOString() }
        : null,
    color: 'blue',
    reminder: null,
    organizer: row.organizer,
    answer: row.answer,
    untold: false,
    createdBy: { accountId: row.createdByAccountId, appId: row.createdByAppId },
  },
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  deletedAt: row.deletedAt,
  sync: {
    uid: row.uid,
    recurrenceId: row.recurrenceId,
    sequence: row.sequence,
    organizerSender: row.organizerSender,
    organizerAddress: row.organizerAddress,
    invitedAddress: row.invitedAddress,
    stamp: row.stamp,
    told: row.told,
    cancelled: row.cancelled,
    guests: row.guests,
  },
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
    guests: fields.guests,
  };
}

/** Events, always read for their owner. */
export function createCalendarEventRepository(database: CalendarDatabase) {
  const ownedBy = (ownerId: string, ...conditions: (SQL | undefined)[]) =>
    and(eq(calendarEvents.ownerId, ownerId), ...conditions);

  const inScope = ({ calendarId, eventId }: EventScope) => [
    calendarId === undefined ? undefined : eq(calendarEvents.calendarId, calendarId),
    eventId === undefined
      ? undefined
      : or(eq(calendarEvents.id, eventId), eq(calendarEvents.seriesId, eventId)),
  ];

  /** Neither trashed, nor in a trashed calendar. */
  const listed = () => [
    isNull(calendarEvents.deletedAt),
    notInArray(
      calendarEvents.calendarId,
      database.select({ id: calendars.id }).from(calendars).where(isNotNull(calendars.deletedAt)),
    ),
  ];

  const select = (where: SQL | undefined) =>
    database
      .select()
      .from(calendarEvents)
      .where(where)
      .orderBy(asc(calendarEvents.startsAt))
      .all()
      .map(toStored);

  function insert(
    ownerId: string,
    calendarId: string,
    fields: CalendarEventFields,
    creator: EventCreator,
    series?: SeriesOccurrence,
    sync: SyncColumns = {},
  ) {
    const now = new Date();
    const id = randomUUID();
    return {
      ...columnsOf(fields),
      id,
      uid: `${id}@ismou`,
      ownerId,
      calendarId,
      exceptions: [],
      seriesId: series?.id,
      seriesStart: series?.start,
      createdByAccountId: creator.accountId,
      createdByAppId: creator.appId,
      createdAt: now,
      updatedAt: now,
      ...sync,
    };
  }

  const remove = (where: SQL | undefined) =>
    database.delete(calendarEvents).where(where).returning().all().map(toStored);

  return {
    /** Trashed ones too. */
    findOwned(ownerId: string, eventId: string): StoredEvent | undefined {
      return select(ownedBy(ownerId, eq(calendarEvents.id, eventId)))[0];
    },

    /** The owner's events (series whole) in `scope`, at any date, by start. */
    listAll(ownerId: string, scope: EventScope = {}): StoredEvent[] {
      return select(ownedBy(ownerId, ...inScope(scope), ...listed()));
    },

    /** The owner's events (series whole) that may have an occurrence overlapping the range. */
    listInRange(
      ownerId: string,
      { from, to }: InstantRange,
      scope: EventScope = {},
    ): StoredEvent[] {
      return select(
        ownedBy(
          ownerId,
          ...inScope(scope),
          ...listed(),
          lt(calendarEvents.startsAt, to),
          or(isNull(calendarEvents.lastEndsAt), gt(calendarEvents.lastEndsAt, from)),
        ),
      );
    },

    /** Everyone's events that may have an occurrence overlapping the range. */
    listAllInRange({ from, to }: InstantRange): StoredEvent[] {
      return select(
        and(
          ...listed(),
          lt(calendarEvents.startsAt, to),
          or(isNull(calendarEvents.lastEndsAt), gt(calendarEvents.lastEndsAt, from)),
        ),
      );
    },

    /** The occurrences of a series changed alone, trashed ones included. */
    listDetached(seriesId: string): StoredEvent[] {
      return select(eq(calendarEvents.seriesId, seriesId));
    },

    create(
      ownerId: string,
      calendarId: string,
      fields: CalendarEventFields,
      creator: EventCreator,
      sync?: SyncColumns,
      series?: SeriesOccurrence,
    ): StoredEvent {
      return toStored(
        database
          .insert(calendarEvents)
          .values(insert(ownerId, calendarId, fields, creator, series, sync))
          .returning()
          .get(),
      );
    },

    /** The series loses the occurrence at `series.start`, which becomes an event of its own. */
    detach(
      stored: StoredEvent,
      series: SeriesOccurrence,
      fields: CalendarEventFields,
      sync: SyncColumns = {},
    ): StoredEvent {
      return database.transaction((transaction) => {
        transaction
          .update(calendarEvents)
          .set({
            exceptions: [...stored.event.exceptions, series.start.toISOString()],
            updatedAt: new Date(),
          })
          .where(eq(calendarEvents.id, stored.id))
          .run();
        return toStored(
          transaction
            .insert(calendarEvents)
            .values(
              insert(stored.ownerId, stored.calendarId, fields, stored.event.createdBy, series, {
                uid: stored.sync.uid,
                organizer: stored.event.organizer,
                organizerSender: stored.sync.organizerSender,
                organizerAddress: stored.sync.organizerAddress,
                invitedAddress: stored.sync.invitedAddress,
                answer: stored.event.answer,
                ...sync,
              }),
            )
            .returning()
            .get(),
        );
      });
    },

    /** Replaces the fields given, and moves it to `calendarId`. */
    update(
      eventId: string,
      {
        calendarId,
        fields,
        exceptions,
        sync,
      }: {
        calendarId: string;
        fields?: CalendarEventFields;
        exceptions?: string[];
        sync?: SyncColumns;
      },
    ): void {
      database
        .update(calendarEvents)
        .set({
          calendarId,
          ...(fields && columnsOf(fields)),
          ...(exceptions && { exceptions }),
          ...sync,
          updatedAt: new Date(),
        })
        .where(eq(calendarEvents.id, eventId))
        .run();
    },

    setExceptions(eventId: string, exceptions: string[]): void {
      database
        .update(calendarEvents)
        .set({ exceptions, updatedAt: new Date() })
        .where(eq(calendarEvents.id, eventId))
        .run();
    },

    /** Sets what invitations keep; the event reads as unchanged (`updatedAt` stays). */
    patch(eventId: string, values: SyncColumns): void {
      database.update(calendarEvents).set(values).where(eq(calendarEvents.id, eventId)).run();
    },

    /** Every event of the owner with this `UID`, trashed ones included. */
    listByUid(ownerId: string, uid: string): StoredEvent[] {
      return select(ownedBy(ownerId, eq(calendarEvents.uid, uid)));
    },

    listByImport(ownerId: string, calendarId: string, batch: string): StoredEvent[] {
      return select(
        ownedBy(
          ownerId,
          eq(calendarEvents.calendarId, calendarId),
          eq(calendarEvents.importBatch, batch),
          isNull(calendarEvents.deletedAt),
        ),
      );
    },

    /** The invitations from a sender still to answer. */
    countUnanswered(ownerId: string, sender: string): number {
      return select(
        ownedBy(
          ownerId,
          eq(calendarEvents.organizerSender, sender),
          eq(calendarEvents.answer, 'needs-action'),
          isNull(calendarEvents.seriesId),
          isNull(calendarEvents.deletedAt),
        ),
      ).length;
    },

    /** The addresses the owner was invited at, or wrote to their guests from. */
    addressesOf(ownerId: string): string[] {
      return database
        .selectDistinct({
          from: calendarEvents.organizerAddress,
          invited: calendarEvents.invitedAddress,
        })
        .from(calendarEvents)
        .where(eq(calendarEvents.ownerId, ownerId))
        .all()
        .flatMap(({ from, invited }) => [from, invited].filter((address) => address !== null));
    },

    /** Into the trash (`at`), or out of it (`null`). */
    setDeletedAt(eventIds: readonly string[], at: Date | null): void {
      database
        .update(calendarEvents)
        .set({ deletedAt: at, updatedAt: new Date() })
        .where(inArray(calendarEvents.id, [...eventIds]))
        .run();
    },

    delete(eventIds: readonly string[]): void {
      remove(inArray(calendarEvents.id, [...eventIds]));
    },

    /** Deletes what was trashed before `before`, of one owner or of everyone. */
    deleteTrashed(before: Date, ownerId?: string): StoredEvent[] {
      return remove(
        and(
          isNotNull(calendarEvents.deletedAt),
          lt(calendarEvents.deletedAt, before),
          ownerId === undefined ? undefined : eq(calendarEvents.ownerId, ownerId),
        ),
      );
    },

    /** What the owner's events weigh, those in the trash, theirs or their calendar's, apart. */
    sizesByOwner(ownerId: string): { bytes: number; trashed: boolean }[] {
      const trashedCalendars = new Set(
        database
          .select({ id: calendars.id })
          .from(calendars)
          .where(isNotNull(calendars.deletedAt))
          .all()
          .map(({ id }) => id),
      );
      return database
        .select()
        .from(calendarEvents)
        .where(eq(calendarEvents.ownerId, ownerId))
        .all()
        .map((row) => ({
          bytes: Buffer.byteLength(JSON.stringify(row)),
          trashed: row.deletedAt !== null || trashedCalendars.has(row.calendarId),
        }));
    },
  };
}

export type CalendarEventRepository = ReturnType<typeof createCalendarEventRepository>;
