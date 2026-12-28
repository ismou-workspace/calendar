import { entityKey, entityOperationUrl, entityTarget } from '@ismou-workspace/app-react';
import {
  AVAILABILITY_OPERATIONS,
  BusyTimesSchema,
  EVENT_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import { fetchJson } from '@ismou-workspace/web-kit';
import { useQueries } from '@tanstack/react-query';
import { fromWall } from '../time/zone';
import { chunksOf, type DateRange } from '../views/calendar-range';
import type { AvailabilityEntity } from './entities';

/** When those who shared only their busy times are taken, over the range. */
export function useBusyTimes(
  availabilities: readonly AvailabilityEntity[],
  range: DateRange,
  zone: string,
) {
  const asked = availabilities.flatMap((availability) =>
    chunksOf(range).map((chunk) => ({
      availability,
      from: fromWall(chunk.from, zone).toISOString(),
      to: fromWall(chunk.to, zone).toISOString(),
    })),
  );
  const queries = useQueries({
    queries: asked.map(({ availability, from, to }) => ({
      // Under the events' lists: what changes them changes these.
      queryKey: ['entities', EVENT_TYPE_ID, 'busy', entityKey(availability), from, to],
      queryFn: () => {
        const url = entityOperationUrl(
          entityTarget(availability),
          AVAILABILITY_OPERATIONS.busyTimes,
        );
        const query = new URLSearchParams({ from, to });
        return fetchJson(`${url}${url.includes('?') ? '&' : '?'}${query}`, BusyTimesSchema);
      },
    })),
  });
  return asked.map(({ availability }, index) => ({
    availability,
    busy: queries[index]?.data?.busy ?? [],
  }));
}
