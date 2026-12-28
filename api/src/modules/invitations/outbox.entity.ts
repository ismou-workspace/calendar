import type { CalendarEvent, CalendarInvitationMethod } from '@ismou-workspace/calendar-contracts';
import type { IcsEvent, IcsPerson } from '@ismou-workspace/calendar-contracts/ics';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { Told } from '../events/calendar-event.entity';

/** The events a message holds, as they were when it was queued. */
export interface Snapshot {
  events: IcsEvent[];
  /** Who it is for, or from; left out: each event's guests. */
  attendees?: CalendarEvent['guests'];
  /** A reply: whom it answers. A request or cancellation: written when the message is. */
  organizer?: IcsPerson;
  /** A request about an event the guests already know. */
  update: boolean;
  /** When it was queued: its `DTSTAMP`. */
  stamp: string;
}

/**
 * The messages to email (`calendar.invitation`), one row each, kept after their event. A sent
 * or failed one is kept a week.
 */
export const invitationOutbox = sqliteTable(
  'invitation_outbox',
  {
    id: text().primaryKey(),
    ownerId: text().notNull(),
    eventId: text().notNull(),
    /** The messages one request to tell the guests made. */
    batch: text().notNull(),
    method: text().$type<CalendarInvitationMethod>().notNull(),
    recipients: text({ mode: 'json' }).$type<string[]>().notNull(),
    /** The address it must leave from, when there is one. */
    from: text(),
    snapshot: text({ mode: 'json' }).$type<Snapshot>().notNull(),
    /** What the guests will have been told once the whole batch left; `null`: a reply. */
    told: text({ mode: 'json' }).$type<Told>(),
    language: text().$type<'en' | 'fr'>().notNull(),
    state: text().$type<'pending' | 'sent' | 'failed'>().notNull(),
    attempts: integer().notNull(),
    nextAt: integer({ mode: 'timestamp_ms' }).notNull(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('invitation_outbox_event_index').on(table.eventId),
    index('invitation_outbox_due_index').on(table.state, table.nextAt),
  ],
);
