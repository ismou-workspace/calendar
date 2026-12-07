import {
  createEntity,
  deleteEntity,
  entityKey,
  entityTarget,
  invalidateEntities,
  updateEntity,
} from '@ismou-workspace/app-react';
import {
  CALENDAR_TYPE_ID,
  type CalendarInput,
  CalendarSchema,
  EVENT_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { z } from 'zod';
import { useValidEntities } from '../entities/use-valid-entities';
import type { CalendarEntity } from '../events/occurrences';

/** The calendars of every provider the account reaches: its own and those shared with it. */
export function useCalendarList() {
  return useValidEntities(CALENDAR_TYPE_ID, CalendarSchema);
}

/** Refetches the calendars and the events (a calendar's events follow it). */
export function useRefreshCalendars() {
  const queryClient = useQueryClient();
  return () => invalidateEntities(queryClient, CALENDAR_TYPE_ID, EVENT_TYPE_ID);
}

/** What a calendar save changes: a calendar, or a new one at a provider. */
export type CalendarSave =
  | { calendar: CalendarEntity; input: CalendarInput }
  | { providerId: string; input: CalendarInput };

/**
 * Saves a calendar, and answers its key (`entityKey`): `onSuccess` runs once the lists are
 * refetched, the calendar in them.
 */
export function useSaveCalendar() {
  const refresh = useRefreshCalendars();
  return useMutation({
    mutationFn: async (save: CalendarSave): Promise<string> => {
      const { entity } =
        'calendar' in save
          ? await updateEntity(entityTarget(save.calendar), { body: save.input }, z.unknown())
          : await createEntity(
              { type: CALENDAR_TYPE_ID, providerId: save.providerId, body: save.input },
              z.unknown(),
            );
      return entityKey(entity);
    },
    onSuccess: () => refresh(),
  });
}

/** With its events. */
export function useDeleteCalendar() {
  const refresh = useRefreshCalendars();
  return useMutation({
    mutationFn: (calendar: CalendarEntity) => deleteEntity(entityTarget(calendar)),
    onSettled: () => refresh(),
  });
}

const HIDDEN_KEY = 'ismou.calendar.hidden';

function readHidden(): Set<string> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(HIDDEN_KEY) ?? '[]');
    return new Set(Array.isArray(stored) ? stored.filter((key) => typeof key === 'string') : []);
  } catch {
    return new Set();
  }
}

/**
 * The calendars the viewer chose not to show (by `entityKey`, or `BIRTHDAYS_KEY`), remembered
 * in this browser only: a viewing preference, not a property of the calendars.
 */
export function useHiddenCalendars() {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(readHidden);
  /** Hides it when shown, shows it when hidden; or shows it (`shown`: true). */
  const set = useCallback((key: string, shown?: boolean) => {
    setHidden((current) => {
      const hide = shown === undefined ? !current.has(key) : !shown;
      if (hide === current.has(key)) return current;
      const next = new Set(current);
      if (hide) next.add(key);
      else next.delete(key);
      try {
        window.localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
      } catch {
        // Not remembered: the choice still holds for this visit.
      }
      return next;
    });
  }, []);
  const toggle = useCallback((key: string) => set(key), [set]);
  const show = useCallback((key: string) => set(key, true), [set]);
  return { hidden, toggle, show };
}
