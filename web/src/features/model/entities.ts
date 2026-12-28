import type { Availability, Calendar, CalendarEvent } from '@ismou-workspace/calendar-contracts';
import type { Contact } from '@ismou-workspace/contacts-contracts';
import type { Entity } from '@ismou-workspace/contracts';

export type CalendarEntity = Entity<Calendar>;
export type AvailabilityEntity = Entity<Availability>;
export type EventEntity = Entity<CalendarEvent>;
export type ContactEntity = Entity<Contact>;
