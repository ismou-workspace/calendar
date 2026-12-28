import { entityKey, entityQueryKeys, listEntities } from '@ismou-workspace/app-react';
import { CalendarEventSchema, EVENT_TYPE_ID } from '@ismou-workspace/calendar-contracts';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { z } from 'zod';
import { fromWall } from '../time/zone';
import { chunksOf, type DateRange } from '../views/calendar-range';
import type { EventEntity } from './entities';
import { validEntities } from './use-valid-entities';

const rangeParams = ({ from, to }: DateRange, zone: string) => ({
  from: fromWall(from, zone).toISOString(),
  to: fromWall(to, zone).toISOString(),
});

/**
 * The events of every provider overlapping the range, series whole. A long range is asked in
 * parts, each series once.
 */
export function useEvents(range: DateRange, zone: string) {
  const queries = useQueries({
    queries: chunksOf(range).map((chunk) => {
      const options = { params: rangeParams(chunk, zone) };
      return {
        queryKey: entityQueryKeys.list(EVENT_TYPE_ID, options),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          listEntities(EVENT_TYPE_ID, z.unknown(), options, signal),
      };
    }),
  });
  const lists = queries.map((query) => query.data);
  const data = useMemo(() => {
    const events = new Map<string, EventEntity>();
    let providers: ReturnType<typeof validEntities>['providers'] = [];
    for (const list of lists) {
      if (!list) continue;
      const valid = validEntities(list, CalendarEventSchema);
      providers = valid.providers;
      for (const event of valid.entities) events.set(entityKey(event), event);
    }
    return { events: [...events.values()], providers };
    // The lists' identities change with their data only.
  }, lists);
  return {
    ...data,
    isPending: queries.some((query) => query.isPending),
    failed: queries.every((query) => query.isError && !query.data),
    refetch: () => {
      for (const query of queries) void query.refetch();
    },
  };
}

/** Every event matching words, at any date: the server ranks them. */
export function useSearchedEvents(search: string) {
  const options = { params: { search } };
  const query = useQuery({
    queryKey: entityQueryKeys.list(EVENT_TYPE_ID, options),
    queryFn: ({ signal }) => listEntities(EVENT_TYPE_ID, z.unknown(), options, signal),
    enabled: search !== '',
    placeholderData: keepPreviousData,
  });
  const data = useMemo(
    () => (query.data ? validEntities(query.data, CalendarEventSchema) : undefined),
    [query.data],
  );
  return {
    events: data?.entities ?? [],
    providers: data?.providers ?? [],
    isPending: query.isPending && search !== '',
    failed: query.isError && !query.data,
    refetch: () => void query.refetch(),
  };
}
