import { useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { CALENDAR_WEB_PARAMS, CALENDAR_WEB_PATHS } from '../../app.paths';
import { dayKey, parseDay } from '../time/zone';
import { DAY_COUNTS, type DayCount } from './calendar-range';

const DAYS_KEY = 'ismou.calendar.days';

export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function store(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not remembered: the choice still holds for this visit.
  }
}

const countOf = (value: string | null): DayCount | undefined =>
  DAY_COUNTS.find((count) => String(count) === value);

/** The date and the number of days the address says, and how to go elsewhere. */
export function useCalendarLocation(today: Date) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const dateText = params.get(CALENDAR_WEB_PARAMS.date);
  const day = dayKey(today);
  const date = useMemo(() => parseDay(dateText) ?? (parseDay(day) as Date), [dateText, day]);
  const days: DayCount =
    countOf(params.get(CALENDAR_WEB_PARAMS.days)) ?? countOf(readStored(DAYS_KEY)) ?? 7;

  /** Another date or number of days, here. */
  const go = useCallback(
    (next: { date?: Date; days?: DayCount }) =>
      setParams((current) => {
        const query = new URLSearchParams(current);
        if (next.date) query.set(CALENDAR_WEB_PARAMS.date, dayKey(next.date));
        if (next.days) {
          store(DAYS_KEY, String(next.days));
          query.set(CALENDAR_WEB_PARAMS.days, String(next.days));
        }
        return query;
      }),
    [setParams],
  );

  /** The week (or one day) of a date. */
  const openWeek = useCallback(
    (to: Date, count?: DayCount) => {
      const query = new URLSearchParams({ [CALENDAR_WEB_PARAMS.date]: dayKey(to) });
      if (count) {
        store(DAYS_KEY, String(count));
        query.set(CALENDAR_WEB_PARAMS.days, String(count));
      }
      navigate(`${CALENDAR_WEB_PATHS.week}?${query}`);
    },
    [navigate],
  );

  return { date, days, go, openWeek };
}
