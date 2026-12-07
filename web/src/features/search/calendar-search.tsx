import { entityKey, useAppSession } from '@ismou-workspace/app-react';
import {
  ColorDot,
  IconMark,
  SearchPalette,
  type SearchPaletteFilter,
  type SearchPaletteGroup,
  type SearchPaletteItem,
} from '@ismou-workspace/ui';
import {
  CalendarDotsIcon,
  ClockCounterClockwiseIcon,
  SquaresFourIcon,
} from '@phosphor-icons/react';
import { startOfDay } from 'date-fns';
import { type ReactNode, useMemo, useState } from 'react';
import { useMessages } from '../../translations';
import { type CalendarEntity, calendarKeyOf } from '../events/occurrences';
import { useCalendarWorkspace } from '../layout/calendar-workspace';
import { useCalendarLocation } from '../views/use-calendar-location';
import { useDateLocale } from '../views/use-date-locale';
import {
  calendarResults,
  type EventResult,
  eventResults,
  splitResults,
  whenLabel,
} from './search-results';
import { useComingEvents, useEventSearch } from './use-event-search';

/** How many results of each kind show together; more once a chip narrows them to one kind. */
const RESULTS_PER_KIND = 5;
const RESULTS_OF_ONE_KIND = 50;

type ResultKind = 'upcoming' | 'past' | 'calendars';

/**
 * The search across the calendar, in the sidebar: the events of every calendar at any date (one
 * per series, by its occurrence to come, or its last), to come or past, and the calendars by
 * name. With no words, the next events. An event opens on its day, its detail open; a calendar
 * shows; "See all" lists every matching event in the agenda.
 */
export function CalendarSearch() {
  const t = useMessages();
  const locale = useDateLocale();
  const { account } = useAppSession();
  const { calendarList, colorOf, hidden, openOccurrence, showCalendar } = useCalendarWorkspace();
  const { go, setSearch } = useCalendarLocation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<string>();
  const found = useEventSearch(query);
  const coming = useComingEvents(open && !query.trim());

  const calendarNames = useMemo(
    () =>
      new Map(calendarList?.entities.map((calendar) => [entityKey(calendar), calendar.data.name])),
    [calendarList],
  );
  const providerName = (providerId: string) =>
    calendarList?.providers.find((provider) => provider.id === providerId)?.name ?? providerId;

  const now = new Date();
  const results = found.events
    ? splitResults(eventResults(found.events, found.search, now, colorOf), { byRank: true })
    : undefined;
  const calendars = found.search ? calendarResults(calendarList?.entities ?? [], found.search) : [];

  const eventItem = ({ occurrence }: EventResult): SearchPaletteItem => ({
    id: occurrence.key,
    title: occurrence.title,
    media: (
      <IconMark>
        <ColorDot color={occurrence.color} />
      </IconMark>
    ),
    details: [
      whenLabel(occurrence, locale, now),
      occurrence.calendarKey && calendarNames.get(occurrence.calendarKey),
      occurrence.location,
    ].filter((detail): detail is string => Boolean(detail)),
    onSelect: () => {
      go({ view: 'day', date: startOfDay(new Date(occurrence.start)) });
      openOccurrence(occurrence);
    },
  });
  const calendarItem = (calendar: CalendarEntity): SearchPaletteItem => ({
    id: entityKey(calendar),
    title: calendar.data.name,
    media: (
      <IconMark>
        <ColorDot color={calendar.data.color} />
      </IconMark>
    ),
    details: [
      providerName(calendar.providerId),
      calendar.ownerId === account.id ? undefined : t.calendars.sharedWithYou,
    ].filter((detail): detail is string => Boolean(detail)),
    onSelect: () => showCalendar(entityKey(calendar)),
  });

  let groups: SearchPaletteGroup[];
  let filters: SearchPaletteFilter[] | undefined;
  if (!query.trim()) {
    // What is likely looked for: the next event of each series, of the calendars shown.
    const next = splitResults(
      eventResults(
        (coming ?? []).filter((event) => {
          const calendarKey = calendarKeyOf(event);
          return !calendarKey || !hidden.has(calendarKey);
        }),
        '',
        now,
        colorOf,
      ),
      { byRank: false },
    ).upcoming;
    groups = [
      {
        id: 'upcoming',
        label: t.search.upcoming,
        items: next.slice(0, RESULTS_PER_KIND).map(eventItem),
      },
    ];
  } else {
    const kinds: Record<
      ResultKind,
      { label: string; icon: ReactNode; items: SearchPaletteItem[] }
    > = {
      upcoming: {
        label: t.search.upcoming,
        icon: <CalendarDotsIcon />,
        items: (results?.upcoming ?? []).map(eventItem),
      },
      past: {
        label: t.search.past,
        icon: <ClockCounterClockwiseIcon />,
        items: (results?.past ?? []).map(eventItem),
      },
      calendars: {
        label: t.search.calendars,
        icon: <SquaresFourIcon />,
        items: calendars.map(calendarItem),
      },
    };
    const order: ResultKind[] = ['upcoming', 'past', 'calendars'];
    filters = order.map((id) => ({
      id,
      label: kinds[id].label,
      icon: kinds[id].icon,
      count: kinds[id].items.length,
    }));
    groups = order
      .filter((id) => filter === undefined || filter === id)
      .map((id) => ({
        id,
        label: kinds[id].label,
        items: kinds[id].items.slice(0, filter ? RESULTS_OF_ONE_KIND : RESULTS_PER_KIND),
      }));
  }

  return (
    <SearchPalette
      query={query}
      onQueryChange={setQuery}
      placeholder={t.search.placeholder}
      groups={groups}
      filters={filters}
      filter={filter}
      onFilterChange={setFilter}
      loading={found.loading}
      failed={found.failed}
      onSeeAll={(words) => setSearch(words)}
      onOpenChange={setOpen}
    />
  );
}
