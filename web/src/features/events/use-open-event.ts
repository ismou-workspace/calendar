import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { CALENDAR_WEB_PARAMS, formatEventAddress } from '../../app.paths';
import type { Occurrence } from '../model/occurrences';

/** Opens the detail of what was pressed, over the page: its address says which. */
export function useOpenOccurrence() {
  const [, setParams] = useSearchParams();
  return useCallback(
    (one: Occurrence) => {
      const [entity, start] =
        one.kind === 'event'
          ? [one.event, one.at]
          : one.kind === 'birthday'
            ? [one.contact, one.start.toISOString()]
            : [one.availability, one.start.toISOString()];
      setParams((current) => {
        const query = new URLSearchParams(current);
        query.set(CALENDAR_WEB_PARAMS.event, formatEventAddress(entity));
        query.set(CALENDAR_WEB_PARAMS.start, start);
        return query;
      });
    },
    [setParams],
  );
}
