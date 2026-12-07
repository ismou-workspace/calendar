import { isValid, parseISO, startOfDay } from 'date-fns';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { CALENDAR_WEB_PARAMS } from '../../app.paths';
import { type CalendarView, dateParam, parseCalendarView } from './calendar-range';

/**
 * The view and the date the URL carries (`?view=week&date=2026-06-01`), the words the agenda
 * lists every matching event of (`?view=agenda&q=budget`), and their setters.
 */
export function useCalendarLocation() {
  const [params, setParams] = useSearchParams();
  const view = parseCalendarView(params.get(CALENDAR_WEB_PARAMS.view));
  const dateText = params.get(CALENDAR_WEB_PARAMS.date);
  const date = useMemo(() => {
    const parsed = dateText ? parseISO(dateText) : undefined;
    return parsed && isValid(parsed) ? startOfDay(parsed) : startOfDay(new Date());
  }, [dateText]);
  // Only the agenda searches.
  const search = view === 'agenda' ? (params.get(CALENDAR_WEB_PARAMS.search) ?? '') : '';

  /** Another view or date; leaving the agenda, or going to a date, leaves its search. */
  const go = useCallback(
    (next: { view?: CalendarView; date?: Date }) =>
      setParams((current) => {
        const query = new URLSearchParams(current);
        const nextView = next.view ?? view;
        if (nextView === 'month') query.delete(CALENDAR_WEB_PARAMS.view);
        else query.set(CALENDAR_WEB_PARAMS.view, nextView);
        if (nextView !== 'agenda' || next.date) query.delete(CALENDAR_WEB_PARAMS.search);
        if (next.date) query.set(CALENDAR_WEB_PARAMS.date, dateParam(next.date));
        return query;
      }),
    [setParams, view],
  );

  /**
   * The agenda of every event matching `words`; none: the agenda of the coming days. `replace`
   * while the words are typed, so going back leaves the search at once.
   */
  const setSearch = useCallback(
    (words: string, { replace = false }: { replace?: boolean } = {}) =>
      setParams(
        (current) => {
          const query = new URLSearchParams(current);
          query.set(CALENDAR_WEB_PARAMS.view, 'agenda');
          if (words) query.set(CALENDAR_WEB_PARAMS.search, words);
          else query.delete(CALENDAR_WEB_PARAMS.search);
          return query;
        },
        { replace },
      ),
    [setParams],
  );

  return { view, date, search, go, setSearch };
}
