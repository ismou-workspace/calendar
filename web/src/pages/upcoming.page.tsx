import { searchKey, searchWords } from '@ismou-workspace/calendar-contracts';
import { useFormatLocale } from '@ismou-workspace/translations/react';
import { Button, Empty, FilterTags, GroupTitle } from '@ismou-workspace/ui';
import { MagnifyingGlassIcon } from '@phosphor-icons/react';
import { addDays } from 'date-fns';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { CALENDAR_WEB_PARAMS, CALENDAR_WEB_PATHS } from '../app.paths';
import { usePageOccurrences } from '../features/bar/use-page-occurrences';
import { birthdayOccurrences } from '../features/model/occurrences';
import { contactName } from '../features/model/use-birthdays';
import { useCalendarData } from '../features/model/use-calendar-data';
import { useSearchedEvents } from '../features/model/use-events';
import { usePreferences } from '../features/model/use-preferences';
import { useViewItems } from '../features/shell/display-items';
import { CalendarSkeleton, LoadFailed, PageBody } from '../features/shell/page-states';
import { PlacesPage } from '../features/shell/places-page';
import { dayKey, parseDay, toWall } from '../features/time/zone';
import { OccurrenceList } from '../features/upcoming/occurrence-list';
import {
  byDay,
  type DayGroup,
  found,
  groupByDay,
  isToday,
  isTomorrow,
} from '../features/upcoming/upcoming-groups';
import { dayTitle } from '../features/views/calendar-range';
import { useMessages } from '../translations';

/** How far Upcoming looks at first, and what Show more adds. */
const FIRST_DAYS = 21;
const MORE_DAYS = 90;

export function UpcomingPage() {
  const t = useMessages();
  const locale = useFormatLocale();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const search = (params.get(CALENDAR_WEB_PARAMS.search) ?? '').trim();
  const [extra, setExtra] = useState(0);
  const { zone } = usePreferences();
  const now = toWall(new Date(), zone);
  const today = parseDay(dayKey(now)) as Date;
  const data = useCalendarData({ from: today, to: addDays(today, FIRST_DAYS + extra) });
  const searched = useSearchedEvents(search);
  const display = useViewItems(data, {});
  const clear = () => navigate(CALENDAR_WEB_PATHS.upcoming);
  usePageOccurrences(t.places.upcoming, data.zone, data.occurrences);

  const results = () => {
    if (searched.failed) return <LoadFailed onRetry={searched.refetch} />;
    if (searched.isPending) return <CalendarSkeleton />;
    const words = searchWords(search);
    const named = data.contacts.contacts.filter((contact) =>
      words.every((word) => searchKey(contactName(contact)).includes(word)),
    );
    // The next birthday of each, within a year.
    const birthdays = data.preferences.birthdays
      ? birthdayOccurrences(
          named,
          { from: today, to: addDays(today, 366) },
          data.zone,
          data.preferences.birthdaysColor,
          (contact) => t.birthdays.title(contactName(contact)),
        )
      : [];
    const { upcoming, past } = found(
      searched.events,
      (key) => (key ? data.byKey.get(key) : undefined),
      data.zone,
      now,
      birthdays,
    );
    if (upcoming.length + past.length === 0) {
      return (
        <Empty
          title={t.search.nothingTitle(search)}
          action={
            <Button variant="white" onClick={clear}>
              {t.search.clear}
            </Button>
          }
        >
          {t.search.nothingText}
        </Empty>
      );
    }
    return (
      <div className="max-w-[560px]">
        {upcoming.length > 0 && (
          <>
            <h2 className="text-title">{t.places.upcoming}</h2>
            {groupByDay(upcoming).map(dayRows)}
          </>
        )}
        {past.length > 0 && (
          <>
            <h2 className="mt-7 text-title">{t.search.past}</h2>
            {groupByDay(past).map(dayRows)}
          </>
        )}
      </div>
    );
  };

  /** A day's title, its count and its rows: the same for what comes and for a search. */
  const dayRows = ({ day, occurrences }: DayGroup) => (
    <div key={day.getTime()}>
      <GroupTitle>
        {isToday(day, today)
          ? t.keys.today
          : isTomorrow(day, today)
            ? t.upcoming.tomorrow
            : dayTitle(day, locale, now)}
        {occurrences.length > 1 && (
          <span className="ml-3 text-grey text-small">{t.upcoming.count(occurrences.length)}</span>
        )}
      </GroupTitle>
      <OccurrenceList data={data} occurrences={occurrences} />
    </div>
  );

  const coming = () => {
    if (data.loading) return <CalendarSkeleton />;
    const groups = byDay(data.occurrences, today);
    return (
      <div className="max-w-[560px]">
        {groups.length === 0 ? (
          <Empty title={t.upcoming.emptyTitle}>{t.upcoming.emptyText}</Empty>
        ) : (
          <div>{groups.map(dayRows)}</div>
        )}
        <Button variant="white" className="mt-7" onClick={() => setExtra(extra + MORE_DAYS)}>
          {t.upcoming.more}
        </Button>
      </div>
    );
  };

  return (
    <PlacesPage place="upcoming" display={display.items} hiding={display.hiding}>
      {search && (
        <FilterTags
          tags={[{ id: 'q', label: `“${search}”`, icon: MagnifyingGlassIcon, onRemove: clear }]}
          className="mb-4"
        />
      )}
      <PageBody data={data} searching={search !== ''}>
        {search ? results() : coming()}
      </PageBody>
    </PlacesPage>
  );
}
