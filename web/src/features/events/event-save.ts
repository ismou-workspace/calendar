import type { CalendarEntity, EventEntity } from '../model/entities';

/** How an event lands in the calendar picked for it. */
export type EventSavePlan =
  /** A new event, created in that calendar. */
  | { kind: 'create' }
  /** Changed where it is, or moved to another calendar of its provider and owner (`parentId`). */
  | { kind: 'update'; parentId: string | undefined }
  /** Where one call can't move it (another provider, owner or share): created there, removed here. */
  | { kind: 'recreate' };

/**
 * Whether the event can move to the calendar by an update: same provider and owner, reached the
 * same way (as their owner, or through one share holding both). Calendars shared apart can't be
 * reached by a single call.
 */
function movesWithin(event: EventEntity, calendar: CalendarEntity): boolean {
  return (
    event.providerId === calendar.providerId &&
    event.ownerId === calendar.ownerId &&
    event.access.via?.type === calendar.access.via?.type &&
    event.access.via?.id === calendar.access.via?.id
  );
}

export const isInCalendar = (event: EventEntity, calendar: CalendarEntity) =>
  event.parent?.id === calendar.id &&
  event.providerId === calendar.providerId &&
  event.ownerId === calendar.ownerId;

export function eventSavePlan(
  event: EventEntity | undefined,
  calendar: CalendarEntity,
): EventSavePlan {
  if (!event) return { kind: 'create' };
  if (isInCalendar(event, calendar)) return { kind: 'update', parentId: undefined };
  return movesWithin(event, calendar)
    ? { kind: 'update', parentId: calendar.id }
    : { kind: 'recreate' };
}

/** Whether the account may put the event in that calendar, given what each plan needs. */
export function canSaveIn(
  event: EventEntity | undefined,
  calendar: CalendarEntity,
  abilities: {
    addEvents: (calendar: CalendarEntity) => boolean;
    event: (event: EventEntity, operation: string) => boolean;
  },
): boolean {
  const plan = eventSavePlan(event, calendar);
  if (plan.kind === 'create') return abilities.addEvents(calendar);
  if (!event) return false;
  if (plan.kind === 'recreate') {
    return abilities.addEvents(calendar) && abilities.event(event, 'delete');
  }
  return (
    abilities.event(event, 'update') &&
    (plan.parentId === undefined || abilities.addEvents(calendar))
  );
}
