import { EmptyState, ErrorAlert, SectionLabel, Skeleton, Stack } from '@ismou-workspace/ui';
import { MagnifyingGlassIcon } from '@phosphor-icons/react';
import { startOfDay } from 'date-fns';
import { useMemo } from 'react';
import { useMessages } from '../../translations';
import type { EventOccurrence } from '../events/occurrences';
import { useCalendarWorkspace } from '../layout/calendar-workspace';
import { AgendaDays } from '../views/calendar-views';
import { type EventResult, eventResults, splitResults } from './search-results';
import { useEventSearch } from './use-event-search';

/** The results, by the day of their occurrence, in their order. */
function byDay(results: readonly EventResult[]) {
  const days: { day: Date; occurrences: EventOccurrence[] }[] = [];
  for (const { occurrence } of results) {
    const day = startOfDay(new Date(occurrence.start));
    const last = days.at(-1);
    if (last && last.day.getTime() === day.getTime()) last.occurrences.push(occurrence);
    else days.push({ day, occurrences: [occurrence] });
  }
  return days;
}

/**
 * A search's agenda: every event matching `words` at any date, one per series by its occurrence
 * to come (or its last), those to come first, soonest first, then the past ones, latest first.
 * Idle without words.
 */
export function useSearchAgenda(words: string) {
  const { colorOf } = useCalendarWorkspace();
  const found = useEventSearch(words);
  const results = useMemo(
    () =>
      found.events &&
      splitResults(eventResults(found.events, found.search, new Date(), colorOf), {
        byRank: false,
      }),
    [found.events, found.search, colorOf],
  );
  return { found, results };
}

export type SearchAgendaState = ReturnType<typeof useSearchAgenda>;

/** The agenda of a search (`useSearchAgenda`). */
export function SearchAgenda({ agenda: { found, results } }: { agenda: SearchAgendaState }) {
  const t = useMessages();

  if (found.failed && !results)
    return <ErrorAlert title={t.search.loadFailed} error={found.error} />;
  if (!results) return <Skeleton className="h-full w-full rounded-lg" />;
  if (results.upcoming.length === 0 && results.past.length === 0) {
    return (
      <EmptyState
        variant="plain"
        icon={<MagnifyingGlassIcon />}
        title={t.search.nothingFound}
        description={t.search.nothingFoundDescription(found.search)}
      />
    );
  }
  return (
    <Stack gap="lg">
      {results.upcoming.length > 0 && (
        <Stack gap="sm">
          <SectionLabel>{t.search.upcoming}</SectionLabel>
          <AgendaDays days={byDay(results.upcoming)} />
        </Stack>
      )}
      {results.past.length > 0 && (
        <Stack gap="sm">
          <SectionLabel>{t.search.past}</SectionLabel>
          <AgendaDays days={byDay(results.past)} />
        </Stack>
      )}
    </Stack>
  );
}
