import { CalendarEventSchema, EVENT_TYPE_ID } from '@ismou-workspace/calendar-contracts';
import { startOfDay } from 'date-fns';
import { useMemo } from 'react';
import { useDebounce } from 'use-debounce';
import { useValidEntities } from '../entities/use-valid-entities';
import { rangeOf } from '../views/calendar-range';

/** How long typing settles before the words go to the providers. */
export const SEARCH_DELAY_MS = 250;

/**
 * The events of every provider matching the words typed, at any date (series whole): asked
 * once typing settles, the last results staying until the next arrive. `search` is the words
 * the results are for.
 */
export function useEventSearch(query: string) {
  const [search] = useDebounce(query.trim(), SEARCH_DELAY_MS);
  const list = useValidEntities(
    EVENT_TYPE_ID,
    CalendarEventSchema,
    { params: { search } },
    { enabled: search !== '', keepPrevious: true },
  );
  return {
    search,
    events: search ? list.data?.entities : undefined,
    /** The words typed are not searched yet, or their results are on their way. */
    loading: query.trim() !== search || (search !== '' && list.isFetching),
    failed: search !== '' && list.isError,
    error: search !== '' ? list.error : null,
  };
}

/** The events of the coming days (the agenda's), while `enabled`: what is likely looked for. */
export function useComingEvents(enabled: boolean) {
  const today = startOfDay(new Date()).getTime();
  const { from, to } = useMemo(() => rangeOf('agenda', new Date(today)), [today]);
  return useValidEntities(
    EVENT_TYPE_ID,
    CalendarEventSchema,
    { params: { from: from.toISOString(), to: to.toISOString() } },
    { enabled },
  ).data?.entities;
}
