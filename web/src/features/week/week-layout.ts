import type { CalendarEvent, MenuItem } from '@ismou-workspace/ui';
import { addDays } from 'date-fns';
import type { EventOccurrence, Occurrence } from '../model/occurrences';

/** The hours the grid shows without the night. */
const DAY_HOURS = { from: 8, to: 21 } as const;
const DAY_MS = 86_400_000;

/** Long enough for the band above the days. */
export const isBanded = ({ allDay, start, end }: Occurrence) =>
  allDay || end.getTime() - start.getTime() >= DAY_MS;

/**
 * The hours drawn: 8 to 21, stretched to hold every timed event of the days; the whole day with
 * the night.
 */
export function hoursOf(
  occurrences: readonly Occurrence[],
  days: readonly Date[],
  night: boolean,
): { from: number; to: number } {
  if (night) return { from: 0, to: 24 };
  let from: number = DAY_HOURS.from;
  let to: number = DAY_HOURS.to;
  for (const day of days) {
    const next = addDays(day, 1);
    for (const one of occurrences) {
      if (isBanded(one) || one.start >= next || one.end <= day) continue;
      const first = one.start < day ? 0 : one.start.getHours();
      const last = one.end >= next ? 24 : Math.ceil(one.end.getHours() + one.end.getMinutes() / 60);
      // The part cut at midnight shows at least its last or first hour.
      from = Math.min(from, one.start < day ? Math.max(0, last - 1) : first);
      to = Math.max(to, one.end > next ? Math.min(24, first + 1) : last);
    }
  }
  return { from, to };
}

export interface GridEventOptions {
  time: (date: Date) => string;
  until: (time: string) => string;
  movable: (occurrence: EventOccurrence) => boolean;
  open: (occurrence: Occurrence) => void;
  menu?: (occurrence: Occurrence) => MenuItem[] | undefined;
}

/** How an invited event stands. */
export function stateOf(one: Occurrence): CalendarEvent['state'] {
  if (one.kind === 'busy') return 'busy';
  if (one.kind !== 'event' || !one.event.data.organizer) return undefined;
  if (one.event.data.answer === 'needs-action') return 'pending';
  return one.event.data.answer === 'declined' ? 'declined' : undefined;
}

/** What the grid draws of each occurrence. */
export function gridEvents(
  occurrences: readonly Occurrence[],
  { time, until, movable, open, menu }: GridEventOptions,
): CalendarEvent[] {
  return occurrences.map((one): CalendarEvent => {
    const long = !one.allDay && isBanded(one);
    const detail = one.allDay
      ? undefined
      : long
        ? `${time(one.start)} – ${until(time(one.end))}`
        : time(one.start);
    const state = stateOf(one);
    const items = menu?.(one);
    return {
      id: one.key,
      title: one.title,
      ...(detail && { detail }),
      start: one.start,
      end: one.end,
      allDay: one.allDay,
      tint: one.tint,
      ...(state && { state }),
      ...(items && { menu: items }),
      movable: one.kind === 'event' && !isBanded(one) && movable(one),
      onOpen: () => open(one),
    };
  });
}
