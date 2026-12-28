import type { CalendarColor, CalendarFields } from '@ismou-workspace/calendar-contracts';
import { and, asc, eq, isNotNull, isNull, lt, type SQL } from 'drizzle-orm';
import type { CalendarDatabase } from '../../database/calendar-database';
import { calendarEvents } from '../events/calendar-event.entity';
import { calendarColors, calendars } from './calendar.entity';

/** A calendar as stored. */
export type StoredCalendar = typeof calendars.$inferSelect;

/** Calendars, always read for their owner; their colours, for each reader. */
export function createCalendarRepository(database: CalendarDatabase) {
  const colorOf = (calendarId: string, accountId: string) =>
    and(eq(calendarColors.calendarId, calendarId), eq(calendarColors.accountId, accountId));

  /** Deletes the calendars matching, their events with them; what was deleted. */
  function remove(where: SQL | undefined): StoredCalendar[] {
    return database.transaction((transaction) => {
      const removed = transaction.delete(calendars).where(where).returning().all();
      for (const { id } of removed) {
        transaction.delete(calendarEvents).where(eq(calendarEvents.calendarId, id)).run();
      }
      return removed;
    });
  }

  return {
    /** Trashed ones too. */
    findOwned(ownerId: string, calendarId: string): StoredCalendar | undefined {
      return database
        .select()
        .from(calendars)
        .where(and(eq(calendars.ownerId, ownerId), eq(calendars.id, calendarId)))
        .get();
    },

    /** Out of the trash, by name. */
    listOwned(ownerId: string): StoredCalendar[] {
      return database
        .select()
        .from(calendars)
        .where(and(eq(calendars.ownerId, ownerId), isNull(calendars.deletedAt)))
        .orderBy(asc(calendars.name), asc(calendars.createdAt))
        .all();
    },

    create(ownerId: string, fields: CalendarFields): StoredCalendar {
      const now = new Date();
      return database
        .insert(calendars)
        .values({ ...fields, ownerId, createdAt: now, updatedAt: now })
        .returning()
        .get();
    },

    update(calendarId: string, values: Partial<CalendarFields>): void {
      database
        .update(calendars)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(calendars.id, calendarId))
        .run();
    },

    /** Into the trash (`at`), or out of it (`null`). */
    setDeletedAt(calendarId: string, at: Date | null): void {
      database
        .update(calendars)
        .set({ deletedAt: at, updatedAt: new Date() })
        .where(eq(calendars.id, calendarId))
        .run();
    },

    /** The colours `accountId` chose, by calendar. */
    colorsOf(accountId: string): Map<string, CalendarColor> {
      const rows = database
        .select()
        .from(calendarColors)
        .where(eq(calendarColors.accountId, accountId))
        .all();
      return new Map(rows.map((row) => [row.calendarId, row.color]));
    },

    /** The reader's own colour; `null` goes back to the calendar's. */
    setColor(calendarId: string, accountId: string, color: CalendarColor | null): void {
      if (color === null) {
        database.delete(calendarColors).where(colorOf(calendarId, accountId)).run();
        return;
      }
      database
        .insert(calendarColors)
        .values({ calendarId, accountId, color })
        .onConflictDoUpdate({
          target: [calendarColors.calendarId, calendarColors.accountId],
          set: { color },
        })
        .run();
    },

    /** Its events go with it. */
    delete(calendarId: string): void {
      remove(eq(calendars.id, calendarId));
    },

    /** Deletes what was trashed before `before`, of one owner or of everyone. */
    deleteTrashed(before: Date, ownerId?: string): StoredCalendar[] {
      return remove(
        and(
          isNotNull(calendars.deletedAt),
          lt(calendars.deletedAt, before),
          ownerId === undefined ? undefined : eq(calendars.ownerId, ownerId),
        ),
      );
    },

    /** Every calendar and event of an account, and its colours on the calendars of others. */
    deleteOwnedBy(ownerId: string): void {
      database.delete(calendarColors).where(eq(calendarColors.accountId, ownerId)).run();
      database.delete(calendarEvents).where(eq(calendarEvents.ownerId, ownerId)).run();
      remove(eq(calendars.ownerId, ownerId));
    },

    /** What the owner's calendars weigh, those in the trash told apart. */
    sizesByOwner(ownerId: string): { bytes: number; trashed: boolean }[] {
      return database
        .select()
        .from(calendars)
        .where(eq(calendars.ownerId, ownerId))
        .all()
        .map((row) => ({
          bytes: Buffer.byteLength(JSON.stringify(row)),
          trashed: row.deletedAt !== null,
        }));
    },
  };
}

export type CalendarRepository = ReturnType<typeof createCalendarRepository>;
