import { type CalendarEventInput, eventInputOf } from '@ismou-workspace/calendar-contracts';
import type { EventEntity } from '../model/entities';

/** The event with other instants: what a drag sends. */
export function movedInput(event: EventEntity, start: Date, end: Date): CalendarEventInput {
  return { ...eventInputOf(event.data), start: start.toISOString(), end: end.toISOString() };
}
