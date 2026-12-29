import {
  callEntityOperation,
  callEntityOperationJson,
  createEntity,
  deleteEntity,
  deleteEntityShare,
  entityKey,
  entityQueryKeys,
  entityTarget,
  moveAcrossSources,
  updateEntity,
  useUndoable,
} from '@ismou-workspace/app-react';
import {
  type CalendarEvent,
  type CalendarEventInput,
  CalendarEventSchema,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
  eventInputOf,
  type OccurrenceUpdate,
  type Reminder,
} from '@ismou-workspace/calendar-contracts';
import { type EntityList, entityResultSchema } from '@ismou-workspace/contracts';
import { useFormatLocale } from '@ismou-workspace/translations/react';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { z } from 'zod';
import { useMessages } from '../../translations';
import { useTell } from '../invitations/tell';
import type { CalendarEntity, EventEntity } from '../model/entities';
import type { EventOccurrence } from '../model/occurrences';
import { useFailure } from '../model/use-failure';
import { fromWall, toWall } from '../time/zone';
import { dayTitle } from '../views/calendar-range';
import { movedInput } from './event-input';

export function useRefreshEvents() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: entityQueryKeys.lists(EVENT_TYPE_ID) });
}

/** Every write of events: done at once, offering the real way back. */
export function useEventOperations(zone: string) {
  const t = useMessages();
  const locale = useFormatLocale();
  const queryClient = useQueryClient();
  const refresh = useRefreshEvents();
  const { done } = useUndoable();
  const fail = useFailure();
  const tell = useTell();

  return useMemo(() => {
    /** Changes the lists on screen before the refetch lands. */
    const patch = (change: (events: EventEntity[]) => EventEntity[]) =>
      queryClient.setQueriesData<EntityList<unknown>>(
        { queryKey: entityQueryKeys.lists(EVENT_TYPE_ID) },
        (list) =>
          list?.entities && {
            ...list,
            entities: change(list.entities as EventEntity[]),
          },
      );
    const swap = (target: EventEntity, next: EventEntity) =>
      patch((events) => events.map((one) => (entityKey(one) === entityKey(target) ? next : one)));

    /** A drag: the event, or that day of its series, at other times. */
    async function move(occurrence: EventOccurrence, start: Date, end: Date) {
      const { event, at } = occurrence;
      const from = fromWall(start, zone);
      const to = fromWall(end, zone);
      const stretched = start.getTime() === occurrence.start.getTime();
      const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(start);
      const time = (date: Date) =>
        new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
      const message = stretched
        ? t.toasts.stretched(event.data.title, time(end))
        : t.toasts.moved(event.data.title, weekday, time(start));
      const input = movedInput(event, from, to);
      const series = event.data.recurrence !== null;
      try {
        if (series) {
          patch((events) =>
            events.flatMap((one) =>
              entityKey(one) === entityKey(event)
                ? [
                    {
                      ...one,
                      data: { ...one.data, exceptions: [...one.data.exceptions, at] },
                    },
                    {
                      ...one,
                      id: `${one.id}:${at}`,
                      data: {
                        ...one.data,
                        start: from.toISOString(),
                        end: to.toISOString(),
                        recurrence: null,
                        exceptions: [],
                        series: { id: one.id, start: at },
                      },
                    },
                  ]
                : [one],
            ),
          );
          const { entity } = await callEntityOperationJson(
            entityTarget(event),
            EVENT_OPERATIONS.updateOccurrence,
            entityResultSchema(CalendarEventSchema),
            {
              body: { start: at, event: { ...input, recurrence: null } } satisfies OccurrenceUpdate,
            },
          );
          tell.after(entity, false);
          done({
            message,
            undo: async () => {
              await callEntityOperation(entityTarget(event), EVENT_OPERATIONS.restoreOccurrence, {
                body: { start: at },
              });
              await refresh();
            },
          });
        } else {
          swap(event, {
            ...event,
            data: { ...event.data, start: from.toISOString(), end: to.toISOString() },
          });
          const { entity } = await updateEntity(
            entityTarget(event),
            { body: input },
            CalendarEventSchema,
          );
          tell.after(entity, false);
          done({
            message,
            undo: async () => {
              await updateEntity(
                entityTarget(event),
                { body: eventInputOf(event.data) },
                z.unknown(),
              );
              await refresh();
            },
          });
        }
      } catch (error) {
        fail(error);
      }
      await refresh();
    }

    const dayWords = (instant: string, inZone = zone) => dayTitle(toWall(instant, inZone), locale);

    /** Tells the reader's own reminder, where the provider keeps one. */
    async function remind(entity: EventEntity, reminder: Reminder | null) {
      await callEntityOperation(entityTarget(entity), EVENT_OPERATIONS.remind, {
        body: { reminder },
      });
    }

    async function create(calendar: CalendarEntity, input: CalendarEventInput) {
      const { entity } = await createEntity(
        {
          type: EVENT_TYPE_ID,
          providerId: calendar.providerId,
          parent: { ownerId: calendar.ownerId, id: calendar.id, via: calendar.access.via },
          body: input,
        },
        CalendarEventSchema,
      );
      return entity;
    }

    /** Trashes where the provider can, deletes where it can't; answers what brings it back. */
    async function removeOne(
      entity: EventEntity,
      trash: boolean,
      calendar: CalendarEntity | undefined,
    ): Promise<(() => Promise<unknown>) | null> {
      const target = entityTarget(entity);
      if (trash) {
        await callEntityOperation(target, EVENT_OPERATIONS.trash);
        return () => callEntityOperation(target, EVENT_OPERATIONS.restore);
      }
      await deleteEntity(target);
      return calendar ? () => create(calendar, eventInputOf(entity.data)) : null;
    }

    /** A new event, done: says when, and offers to take it back. */
    async function add(
      calendar: CalendarEntity,
      input: CalendarEventInput,
      { trash, reminder }: { trash: boolean; reminder?: Reminder | null },
      message = t.toasts.added(input.title, dayWords(input.start, input.timeZone)),
    ) {
      const entity = await create(calendar, input);
      if (reminder) await remind(entity, reminder);
      await refresh();
      tell.after(entity, true);
      done({
        message,
        undo: async () => {
          await removeOne(entity, trash, undefined);
          await refresh();
        },
      });
      return entity;
    }

    /** Changes an event where it is, or moves it to another calendar of its provider and owner. */
    async function update(
      event: EventEntity,
      input: CalendarEventInput,
      {
        parentId,
        reminder,
        undoable,
        message = t.toasts.saved,
      }: {
        parentId?: string;
        reminder?: Reminder | null;
        undoable: boolean;
        message?: string;
      },
    ) {
      const { entity } = await updateEntity(
        entityTarget(event),
        { body: input, parentId },
        CalendarEventSchema,
      );
      if (reminder !== undefined) await remind(entity, reminder);
      await refresh();
      tell.after(entity, false);
      done({
        message,
        ...(undoable && {
          undo: async () => {
            await updateEntity(
              entityTarget(entity),
              {
                body: eventInputOf(event.data),
                parentId: parentId === undefined ? undefined : event.parent?.id,
              },
              z.unknown(),
            );
            await refresh();
          },
        }),
      });
      return entity;
    }

    /** One day of a series, changed alone. */
    async function updateOccurrence(
      series: EventEntity,
      at: string,
      input: CalendarEventInput,
      reminder?: Reminder | null,
    ) {
      const { entity } = await callEntityOperationJson(
        entityTarget(series),
        EVENT_OPERATIONS.updateOccurrence,
        entityResultSchema(CalendarEventSchema),
        {
          body: { start: at, event: { ...input, recurrence: null } } satisfies OccurrenceUpdate,
        },
      );
      if (reminder !== undefined) await remind(entity, reminder);
      await refresh();
      tell.after(entity, false);
      done({
        message: t.toasts.saved,
        undo: async () => {
          await callEntityOperation(entityTarget(series), EVENT_OPERATIONS.restoreOccurrence, {
            body: { start: at },
          });
          await refresh();
        },
      });
      return entity;
    }

    /** Created elsewhere, then removed here (not atomic), as the move across sources does. */
    async function moveAcross(
      event: EventEntity,
      calendar: CalendarEntity,
      input: CalendarEventInput,
      { trash, from }: { trash: boolean; from: CalendarEntity | undefined },
    ) {
      const result = await moveAcrossSources<CalendarEvent>({
        entity: event,
        to: {
          source: {
            key: calendar.providerId,
            providerId: calendar.providerId,
            placeId: null,
            name: calendar.data.name,
            iconUrl: '',
            writable: true,
            available: true,
          },
          parent: { ownerId: calendar.ownerId, id: calendar.id, via: calendar.access.via },
        },
        create: () => create(calendar, input),
        matches: (copy) => copy.data.title === input.title,
        remove: (entity) =>
          removeOne(entity, trash && entity.providerId === event.providerId, from),
      });
      await refresh();
      if (result.status === 'failed') {
        fail(result.error);
        return undefined;
      }
      if (result.status === 'copied') {
        done({ message: t.toasts.copied(calendar.data.name) });
        return result.copy;
      }
      const { undo } = result;
      done({
        message: t.toasts.movedTo(calendar.data.name),
        ...(undo && {
          undo: async () => {
            await undo();
            await refresh();
          },
        }),
      });
      return result.copy;
    }

    /** Deletes an event, or one day of a series. */
    async function remove(
      event: EventEntity,
      {
        at,
        trash,
        calendar,
        whole = false,
      }: {
        at?: string | undefined;
        trash: boolean;
        calendar: CalendarEntity | undefined;
        /** Every event of a series. */
        whole?: boolean;
      },
    ) {
      try {
        if (at !== undefined) {
          await callEntityOperation(entityTarget(event), EVENT_OPERATIONS.deleteOccurrence, {
            body: { start: at },
          });
          done({
            message: t.toasts.deleted(event.data.title),
            undo: async () => {
              await callEntityOperation(entityTarget(event), EVENT_OPERATIONS.restoreOccurrence, {
                body: { start: at },
              });
              await refresh();
            },
          });
        } else {
          const restore = await removeOne(event, trash, calendar);
          done({
            message: whole ? t.toasts.allDeleted : t.toasts.deleted(event.data.title),
            ...(restore && {
              undo: async () => {
                await restore();
                await refresh();
              },
            }),
          });
        }
      } catch (error) {
        fail(error);
      }
      await refresh();
    }

    /** An event shared alone leaves the account's calendar: only its owner gives it back. */
    async function leave(event: EventEntity, accountId: string) {
      try {
        await deleteEntityShare(entityTarget(event), accountId);
        done({ message: t.toasts.removedMine(event.data.title) });
      } catch (error) {
        fail(error);
      }
      await refresh();
    }

    return { move, add, update, updateOccurrence, moveAcross, remove, leave, remind, refresh };
  }, [queryClient, refresh, done, fail, tell, t, locale, zone]);
}
