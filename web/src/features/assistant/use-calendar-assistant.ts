import {
  AssistantActionError,
  entityKey,
  useAssistantAction,
  useAssistantContext,
} from '@ismou-workspace/app-react';
import type { Entity, PageEntity } from '@ismou-workspace/contracts';
import { addDays, format, parseISO } from 'date-fns';
import { z } from 'zod';
import type { Occurrence } from '../events/occurrences';
import { useCalendarWorkspace } from '../layout/calendar-workspace';
import { CALENDAR_VIEWS, type CalendarView, type DateRange } from '../views/calendar-range';
import { useCalendarLocation } from '../views/use-calendar-location';

/** The most occurrences the description lists, one a line (the entities say the rest). */
const LISTED_OCCURRENCES = 40;

const ShowDateInput = z.object({ date: z.iso.date() });

const SwitchViewInput = z.object({ view: z.enum(CALENDAR_VIEWS) });

const OpenEventInput = z.object({
  providerId: z.string().min(1),
  ownerId: z.string().min(1),
  id: z.string().min(1),
  /** Which occurrence of a recurring event: its start, as the page lists it. */
  start: z.iso.datetime({ offset: true }).optional(),
});

/** What an occurrence shows: an event, or a contact's birthday. */
const entityOf = (occurrence: Occurrence): Entity =>
  occurrence.kind === 'event' ? occurrence.event : occurrence.contact;

/** One line of the description: when, then what, in the person's time zone. */
function lineOf(occurrence: Occurrence): string {
  const start = new Date(occurrence.start);
  const when = occurrence.allDay
    ? `${format(start, 'yyyy-MM-dd')} (all day)`
    : `${format(start, 'yyyy-MM-dd HH:mm')}–${format(new Date(occurrence.end), 'HH:mm')}`;
  const what =
    occurrence.kind === 'birthday' ? `Birthday of ${occurrence.title}` : occurrence.title;
  return `- ${when} ${what} (start ${occurrence.start})`;
}

/** What the page shows, for the model, in English. */
function placeOf(view: CalendarView, range: DateRange, search: string): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (search) {
    return `The agenda lists every event matching "${search}", at any date, one occurrence a series (the person's time zone is ${zone}).`;
  }
  const last = format(addDays(range.to, -1), 'yyyy-MM-dd');
  return `The ${view} view, from ${format(range.from, 'yyyy-MM-dd')} to ${last} (the person's time zone is ${zone}).`;
}

/**
 * Tells the platform's assistant what the calendar shows (the view, its range, the occurrences
 * and the one open) and lets it show a date, switch the view and open an event shown.
 */
export function useCalendarAssistant({
  title,
  range,
  occurrences,
}: {
  /** The page's title, as the page heads it. */
  title: string;
  /** The days shown, outside a search. */
  range: DateRange;
  /** The occurrences shown, in their order; `undefined` while loading. */
  occurrences: readonly Occurrence[] | undefined;
}) {
  const { view, search, go } = useCalendarLocation();
  const { openOccurrence, opened } = useCalendarWorkspace();
  const shown = occurrences ?? [];
  const openedKey = opened && entityKey(entityOf(opened));

  const description = [
    placeOf(view, range, search),
    occurrences === undefined
      ? 'Its events are loading.'
      : shown.length === 0
        ? 'Nothing is shown.'
        : [`Shown (${shown.length}):`, ...shown.slice(0, LISTED_OCCURRENCES).map(lineOf)].join(
            '\n',
          ),
    opened && `Open: "${opened.title}", at ${opened.start}.`,
  ]
    .filter(Boolean)
    .join('\n');

  useAssistantContext({
    title,
    description,
    entities: shown.map((occurrence): PageEntity => {
      const entity = entityOf(occurrence);
      return {
        type: entity.type,
        providerId: entity.providerId,
        ownerId: entity.ownerId,
        id: entity.id,
        via: entity.access.via,
        title: occurrence.title,
        selected: entityKey(entity) === openedKey,
      };
    }),
  });

  useAssistantAction({
    name: 'show_date',
    description: 'Shows the days around a date (YYYY-MM-DD) in the current view, leaving a search.',
    input: ShowDateInput,
    run: ({ date }) => {
      go({ date: parseISO(date) });
      return { shown: date };
    },
  });

  useAssistantAction({
    name: 'switch_view',
    description:
      'Switches the view: `month`, `week`, `day`, or `agenda` (the coming days, one after the other).',
    input: SwitchViewInput,
    run: ({ view: next }) => {
      go({ view: next });
      return { view: next };
    },
  });

  useAssistantAction({
    name: 'open_event',
    description:
      'Opens an event (or a birthday) shown on the page, as a click on it does: its details, and its form when the person may change it. For a recurring event, give the `start` of the occurrence as listed.',
    input: OpenEventInput,
    run: (ref) => {
      const key = entityKey(ref);
      const candidates = shown.filter((occurrence) => entityKey(entityOf(occurrence)) === key);
      const occurrence = ref.start
        ? candidates.find(({ start }) => Date.parse(start) === Date.parse(ref.start ?? ''))
        : candidates[0];
      if (!occurrence) {
        throw new AssistantActionError(
          'This event is not shown: show its date first (`show_date`).',
        );
      }
      openOccurrence(occurrence);
      return { opened: occurrence.title, start: occurrence.start };
    },
  });
}
