import type { ProviderCall, ToolContext, TypeProvider } from '@ismou-workspace/app-server';
import {
  CalendarEventInputSchema,
  CancelEventSchema,
  EditEventSchema,
  type EventGuest,
  eventInputOf,
  isOccurrenceStart,
  RescheduleSchema,
  RespondToolSchema,
  ScheduleSchema,
} from '@ismou-workspace/calendar-contracts';
import type { ToolResult } from '@ismou-workspace/contracts';
import { NeedsError } from '@ismou-workspace/server-kit';
import { HTTPException } from 'hono/http-exception';
import type { AnswerService } from '../invitations/answers';
import type { NotifyService } from '../invitations/notify.service';
import type { EventEnvelope } from './calendar-event.envelope';
import type { StoredEvent } from './calendar-event.repository';
import { type CalendarEventService, sameTiming } from './calendar-event.service';

export interface CalendarEventToolsOptions {
  service: () => CalendarEventService;
  envelope: EventEnvelope;
  /** Where an event goes when no calendar is named: the owner's first, if they have one. */
  defaultCalendarOf: (ownerId: string) => string | undefined;
  /** Tells the pages of an event the answer doesn't carry. */
  changed: (ownerId: string, eventId: string) => void;
  notify: () => Pick<NotifyService, 'notify'>;
  answers: () => Pick<AnswerService, 'respond'>;
  /** Refuses whoever acts on another's event. */
  requireOwner: (call: ProviderCall) => void;
}

const ANSWER = 'The organizer is told by email: agree to go on.';
const INVITE = 'Its guests are told: agree to go on.';
const LOSE =
  'The occurrences removed or changed alone in this series are lost: agree to move it all.';

type Guest = Pick<EventGuest, 'name' | 'address'>;

/** The target of a tool of `target: "entity"`: the platform checked there is one. */
const targetOf = ({ entityId }: ToolContext) => entityId as string;

function agreedToInvite({ confirmed }: ToolContext, guests: readonly Guest[]): void {
  if (guests.length > 0 && !confirmed) throw new NeedsError('invite', INVITE);
}

/** Who they are, whatever they answered. */
const peopleOf = (guests: readonly Guest[]) =>
  guests.map(({ name, address }) => ({ name, address }));

const sameGuests = (left: readonly Guest[], right: readonly Guest[]) =>
  JSON.stringify(peopleOf(left)) === JSON.stringify(peopleOf(right));

/** One occurrence of a series as an event of its own, to change from. */
function occurrenceOf({ event }: StoredEvent, start: string) {
  const at = new Date(start);
  if (!event.recurrence || !isOccurrenceStart(event, at)) {
    throw new HTTPException(400, { message: 'Not an occurrence of this series.' });
  }
  const duration = Date.parse(event.end) - Date.parse(event.start);
  return {
    ...eventInputOf(event),
    start: at.toISOString(),
    end: new Date(at.getTime() + duration).toISOString(),
    recurrence: null,
  };
}

/**
 * The tools of `calendar.event`: each answers the event as it is now and the call that takes it
 * back. What reaches guests, or loses something, asks first; what was sent can't be taken back.
 */
export function createCalendarEventTools({
  service,
  envelope,
  defaultCalendarOf,
  changed,
  notify,
  answers,
  requireOwner,
}: CalendarEventToolsOptions): NonNullable<TypeProvider['tools']> {
  const answer = (call: ProviderCall, event: StoredEvent) =>
    envelope.one(call.actorId, event, call.appId);

  /**
   * Once the person agreed, their guests are told, which nothing takes back: `true` then. A
   * sharee's change waits for the owner to tell them.
   */
  const told = (call: ProviderCall, eventId: string, guests: readonly Guest[]) =>
    guests.length > 0 &&
    call.actorId === call.ownerId &&
    notify().notify(call.ownerId, eventId).state === 'queued';

  /** Changes one occurrence alone; `restore` with its start takes it back. */
  function changeOccurrence(
    call: ProviderCall,
    eventId: string,
    start: string,
    input: object,
    guests: readonly Guest[],
  ): ToolResult {
    const fields = CalendarEventInputSchema.parse(input);
    const made = service().updateOccurrence(call.ownerId, eventId, new Date(start), fields);
    const sent = told(call, made.id, [...guests, ...fields.guests]);
    changed(call.ownerId, eventId);
    return {
      entity: answer(call, service().getEvent(call.ownerId, made.id)),
      ...(!sent && {
        undo: { tool: 'restore', entity: eventId, input: { occurrence: start } },
      }),
    };
  }

  /** The event as it is once its guests were told, and what takes the change back. */
  function changedEvent(
    call: ProviderCall,
    eventId: string,
    guests: readonly Guest[],
    undo: NonNullable<ToolResult['undo']>,
  ): ToolResult {
    const sent = told(call, eventId, guests);
    return {
      entity: answer(call, service().getEvent(call.ownerId, eventId)),
      ...(!sent && { undo }),
    };
  }

  return {
    async schedule(call, tool): Promise<ToolResult> {
      const { notes, ...input } = ScheduleSchema.parse(tool.input);
      const calendarId = tool.parentId ?? defaultCalendarOf(call.ownerId);
      if (calendarId === undefined) {
        throw new HTTPException(422, { message: 'There is no calendar to add the event to.' });
      }
      const fields = CalendarEventInputSchema.parse({ ...input, description: notes });
      agreedToInvite(tool, fields.guests);
      const creator = { accountId: call.actorId, appId: call.appId };
      const event = service().create(call.ownerId, calendarId, fields, creator);
      return changedEvent(call, event.id, fields.guests, {
        tool: 'cancel',
        entity: event.id,
        input: {},
      });
    },

    async reschedule(call, tool): Promise<ToolResult> {
      const id = targetOf(tool);
      const { occurrence, ...times } = RescheduleSchema.parse(tool.input);
      const stored = service().getEvent(call.ownerId, id);
      const { event } = stored;
      if (occurrence !== undefined) {
        const input = { ...occurrenceOf(stored, occurrence), ...times };
        agreedToInvite(tool, event.guests);
        return changeOccurrence(call, id, occurrence, input, event.guests);
      }
      const fields = CalendarEventInputSchema.parse({ ...eventInputOf(event), ...times });
      const loses = event.exceptions.length > 0 && !sameTiming(event, fields);
      if (loses && !tool.confirmed) {
        throw new NeedsError('destroy', event.guests.length > 0 ? `${LOSE} ${INVITE}` : LOSE);
      }
      agreedToInvite(tool, event.guests);
      const { start, end, allDay, timeZone } = event;
      service().update(call.ownerId, id, { fields });
      return changedEvent(call, id, event.guests, {
        tool: 'reschedule',
        entity: id,
        input: { start, end, allDay, timeZone },
      });
    },

    async edit(call, tool): Promise<ToolResult> {
      const id = targetOf(tool);
      const { occurrence, notes, ...patch } = EditEventSchema.parse(tool.input);
      const stored = service().getEvent(call.ownerId, id);
      const before =
        occurrence === undefined ? eventInputOf(stored.event) : occurrenceOf(stored, occurrence);
      const fields = CalendarEventInputSchema.parse({
        ...before,
        ...patch,
        ...(notes !== undefined && { description: notes }),
      });
      if (!sameGuests(stored.event.guests, fields.guests)) {
        agreedToInvite(tool, [...stored.event.guests, ...fields.guests]);
      }
      if (occurrence !== undefined) {
        return changeOccurrence(call, id, occurrence, fields, stored.event.guests);
      }

      const { event } = stored;
      const old = {
        ...(patch.title !== undefined && { title: event.title }),
        ...(patch.location !== undefined && { location: event.location }),
        ...(notes !== undefined && { notes: event.description }),
        ...(patch.guests !== undefined && { guests: eventInputOf(event).guests ?? [] }),
      };
      service().update(call.ownerId, id, { fields });
      return changedEvent(call, id, [...event.guests, ...fields.guests], {
        tool: 'edit',
        entity: id,
        input: old,
      });
    },

    async cancel(call, tool): Promise<ToolResult> {
      const id = targetOf(tool);
      const { occurrence } = CancelEventSchema.parse(tool.input);
      const { event } = service().getEvent(call.ownerId, id);
      // Removing an invitation tells no one.
      const guests = event.organizer ? [] : event.guests;
      agreedToInvite(tool, guests);
      if (occurrence === undefined) {
        service().trash(call.ownerId, id);
        // No entity in the answer: the platform reports it gone.
        return told(call, id, guests) ? {} : { undo: { tool: 'restore', entity: id, input: {} } };
      }
      service().deleteOccurrence(call.ownerId, id, new Date(occurrence));
      return changedEvent(call, id, guests, {
        tool: 'restore',
        entity: id,
        input: { occurrence },
      });
    },

    async respond(call, tool): Promise<ToolResult> {
      const id = targetOf(tool);
      const { answer: reply, occurrence } = RespondToolSchema.parse(tool.input);
      requireOwner(call);
      const stored = service().getEvent(call.ownerId, id);
      if (!tool.confirmed) throw new NeedsError('send', ANSWER);
      return { entity: answer(call, answers().respond(stored, reply, occurrence)) };
    },

    async restore(call, tool): Promise<ToolResult> {
      const id = targetOf(tool);
      const { occurrence } = CancelEventSchema.parse(tool.input);
      if (occurrence === undefined) {
        return { entity: answer(call, service().restore(call.ownerId, id)) };
      }
      service().restoreOccurrence(call.ownerId, id, new Date(occurrence));
      return { entity: answer(call, service().getEvent(call.ownerId, id)) };
    },
  };
}
