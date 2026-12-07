import { capitalize } from '@ismou-workspace/translations';
import {
  ColorDot,
  EmptyState,
  EventChip,
  Identity,
  MonthGrid,
  type MonthGridDay,
  RowList,
  RowListGroup,
  RowListItem,
  RowTarget,
  Stack,
  TimeGrid,
  type TimeGridColumn,
} from '@ismou-workspace/ui';
import { CalendarBlankIcon } from '@phosphor-icons/react';
import { format, isSameDay, isSameMonth, isSameYear, setHours } from 'date-fns';
import { useId } from 'react';
import { useMessages } from '../../translations';
import type { Occurrence } from '../events/occurrences';
import { useCalendarWorkspace } from '../layout/calendar-workspace';
import {
  atMinutes,
  type DateRange,
  daysOf,
  happensOn,
  isAllDayLike,
  minutesWithin,
  timeLabel,
} from './calendar-range';
import { useCalendarLocation } from './use-calendar-location';
import { useDateLocale } from './use-date-locale';

/** How many events a day of the month shows before "N more". */
const MONTH_DAY_CHIPS = 3;

interface ViewProps {
  range: DateRange;
  /** The visible occurrences of the range, by start. */
  occurrences: readonly Occurrence[];
}

/** An occurrence as a chip of its calendar's colour, opening it. */
function OccurrenceChip({
  occurrence,
  variant,
}: {
  occurrence: Occurrence;
  variant: 'line' | 'block';
}) {
  const { openOccurrence } = useCalendarWorkspace();
  const t = useMessages();
  const locale = useDateLocale();
  const timed = !isAllDayLike(occurrence);
  return (
    <EventChip
      color={occurrence.color}
      title={
        variant === 'line' && timed
          ? `${format(new Date(occurrence.start), 'p', { locale })} ${occurrence.title}`
          : occurrence.title
      }
      meta={variant === 'block' ? timeLabel(occurrence, t.views.allDay, locale) : undefined}
      variant={variant}
      onClick={() => openOccurrence(occurrence)}
    />
  );
}

/** Six weeks around the month, each day with its first events. */
export function MonthView({ range, occurrences }: ViewProps) {
  const { date, go } = useCalendarLocation();
  const { open } = useCalendarWorkspace();
  const locale = useDateLocale();
  const today = new Date();
  const days = daysOf(range);
  const cells = days.map((day): MonthGridDay => {
    const ofDay = occurrences
      .filter((occurrence) => happensOn(occurrence, day))
      .sort((left, right) => Number(isAllDayLike(right)) - Number(isAllDayLike(left)));
    return {
      key: format(day, 'yyyy-MM-dd'),
      label: format(day, 'd'),
      description: capitalize(format(day, 'EEEE d MMMM', { locale }), locale.code ?? 'en'),
      outside: !isSameMonth(day, date),
      today: isSameDay(day, today),
      onOpen: () => go({ view: 'day', date: day }),
      onSelect: () => open({ kind: 'new-event', start: setHours(day, 9), allDay: false }),
      more: ofDay.length - MONTH_DAY_CHIPS,
      children: ofDay
        .slice(0, MONTH_DAY_CHIPS)
        .map((occurrence) => (
          <OccurrenceChip key={occurrence.key} occurrence={occurrence} variant="line" />
        )),
    };
  });
  const weeks = Array.from({ length: cells.length / 7 }, (_, week) =>
    cells.slice(week * 7, week * 7 + 7),
  );
  return (
    <MonthGrid
      weekdays={days
        .slice(0, 7)
        .map((day) => capitalize(format(day, 'EEE', { locale }), locale.code ?? 'en'))}
      weeks={weeks}
    />
  );
}

/** Days as columns of hours: a week, or one day. */
export function TimeView({ range, occurrences }: ViewProps) {
  const { open } = useCalendarWorkspace();
  const locale = useDateLocale();
  const hourFormat = new Intl.DateTimeFormat(locale.code, { hour: 'numeric' });
  const today = new Date();
  const columns = daysOf(range).map((day): TimeGridColumn => {
    const ofDay = occurrences.filter((occurrence) => happensOn(occurrence, day));
    return {
      key: format(day, 'yyyy-MM-dd'),
      label: capitalize(format(day, 'EEE d', { locale }), locale.code ?? 'en'),
      today: isSameDay(day, today),
      allDay: ofDay
        .filter(isAllDayLike)
        .map((occurrence) => (
          <OccurrenceChip key={occurrence.key} occurrence={occurrence} variant="line" />
        )),
      events: ofDay
        .filter((occurrence) => !isAllDayLike(occurrence))
        .map((occurrence) => {
          const { start, end } = minutesWithin(occurrence, day);
          return {
            key: occurrence.key,
            startMinutes: start,
            endMinutes: end,
            node: <OccurrenceChip occurrence={occurrence} variant="block" />,
          };
        }),
      onSlotSelect: (minutes) =>
        open({ kind: 'new-event', start: atMinutes(day, minutes), allDay: false }),
    };
  });
  return (
    <TimeGrid
      columns={columns}
      hourLabel={(hour) => hourFormat.format(setHours(new Date(0), hour))}
    />
  );
}

/** Days, each with its occurrences: a list of their events under the day's heading. */
export function AgendaDays({
  days,
}: {
  days: readonly { day: Date; occurrences: readonly Occurrence[] }[];
}) {
  const { openOccurrence } = useCalendarWorkspace();
  const t = useMessages();
  const locale = useDateLocale();
  const headingPrefix = useId();
  const now = new Date();
  return (
    <Stack>
      {days.map(({ day, occurrences }) => {
        const key = format(day, 'yyyy-MM-dd');
        return (
          <RowListGroup
            key={key}
            headingId={`${headingPrefix}-${key}`}
            label={capitalize(
              format(day, isSameYear(day, now) ? 'EEEE d MMMM' : 'EEEE d MMMM yyyy', { locale }),
              locale.code ?? 'en',
            )}
            count={occurrences.length}
          >
            <RowList>
              {occurrences.map((occurrence) => (
                <RowListItem key={occurrence.key}>
                  <RowTarget onClick={() => openOccurrence(occurrence)}>
                    <Identity
                      media={<ColorDot color={occurrence.color} />}
                      title={occurrence.title}
                      description={[
                        timeLabel(occurrence, t.views.allDay, locale),
                        occurrence.location,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    />
                  </RowTarget>
                </RowListItem>
              ))}
            </RowList>
          </RowListGroup>
        );
      })}
    </Stack>
  );
}

/** The coming days, as a list of their events. */
export function AgendaView({ range, occurrences }: ViewProps) {
  const t = useMessages();
  const days = daysOf(range)
    .map((day) => ({
      day,
      occurrences: occurrences.filter((occurrence) => happensOn(occurrence, day)),
    }))
    .filter((ofDay) => ofDay.occurrences.length > 0);

  if (days.length === 0) {
    return (
      <EmptyState
        variant="plain"
        icon={<CalendarBlankIcon />}
        title={t.views.nothingPlanned}
        description={t.views.nothingPlannedDescription}
      />
    );
  }
  return <AgendaDays days={days} />;
}
