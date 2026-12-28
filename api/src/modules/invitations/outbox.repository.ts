import { and, asc, desc, eq, lt, lte, ne } from 'drizzle-orm';
import type { CalendarDatabase } from '../../database/calendar-database';
import { invitationOutbox } from './outbox.entity';

export type OutboxRow = typeof invitationOutbox.$inferSelect;

export function createOutboxRepository(database: CalendarDatabase) {
  const ofBatch = (batch: string) => eq(invitationOutbox.batch, batch);

  return {
    add(rows: readonly OutboxRow[]): void {
      if (rows.length > 0)
        database
          .insert(invitationOutbox)
          .values([...rows])
          .run();
    },

    find(id: string): OutboxRow | undefined {
      return database.select().from(invitationOutbox).where(eq(invitationOutbox.id, id)).get();
    },

    /** The pending ones whose time came, oldest first. */
    due(now: Date): OutboxRow[] {
      return database
        .select()
        .from(invitationOutbox)
        .where(and(eq(invitationOutbox.state, 'pending'), lte(invitationOutbox.nextAt, now)))
        .orderBy(asc(invitationOutbox.createdAt))
        .all();
    },

    update(id: string, values: Partial<OutboxRow>): void {
      database.update(invitationOutbox).set(values).where(eq(invitationOutbox.id, id)).run();
    },

    ofBatch(batch: string): OutboxRow[] {
      return database.select().from(invitationOutbox).where(ofBatch(batch)).all();
    },

    /** The newest batch of an event still on its way, nothing of it having failed. */
    onItsWay(eventId: string): OutboxRow | undefined {
      const pending = database
        .select()
        .from(invitationOutbox)
        .where(and(eq(invitationOutbox.eventId, eventId), eq(invitationOutbox.state, 'pending')))
        .orderBy(desc(invitationOutbox.createdAt))
        .all();
      return pending.find(
        (row) =>
          row.told &&
          !database
            .select()
            .from(invitationOutbox)
            .where(and(ofBatch(row.batch), eq(invitationOutbox.state, 'failed')))
            .get(),
      );
    },

    /** Deletes what left, or gave up, before `before`. */
    purge(before: Date): void {
      database
        .delete(invitationOutbox)
        .where(and(ne(invitationOutbox.state, 'pending'), lt(invitationOutbox.createdAt, before)))
        .run();
    },

    deleteOwnedBy(ownerId: string): void {
      database.delete(invitationOutbox).where(eq(invitationOutbox.ownerId, ownerId)).run();
    },
  };
}

export type OutboxRepository = ReturnType<typeof createOutboxRepository>;
