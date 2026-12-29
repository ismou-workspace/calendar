import { useFormatLocale } from '@ismou-workspace/translations/react';
import { DayStrip, PeriodNav, TimeGrid } from '@ismou-workspace/ui';
import { isSameDay } from 'date-fns';
import { useState } from 'react';
import { usePageOccurrences } from '../features/bar/use-page-occurrences';
import { useEventMenu } from '../features/events/use-event-menu';
import { useEventOperations } from '../features/events/use-event-operations';
import { useOpenOccurrence } from '../features/events/use-open-event';
import { useAbilities } from '../features/model/use-abilities';
import { useCalendarData } from '../features/model/use-calendar-data';
import { usePreferences } from '../features/model/use-preferences';
import { useCalendarDialogs } from '../features/shell/calendar-dialogs';
import { useViewItems } from '../features/shell/display-items';
import { PageBody } from '../features/shell/page-states';
import { PlacesPage } from '../features/shell/places-page';
import {
  daysOf,
  dayTitle,
  periodTitle,
  stepDate,
  weekDays,
  weekOf,
} from '../features/views/calendar-range';
import { readStored, store, useCalendarLocation } from '../features/views/use-calendar-location';
import { useIsPhone } from '../features/views/use-is-phone';
import { useNow } from '../features/week/use-now';
import { gridEvents, hoursOf } from '../features/week/week-layout';
import { useMessages } from '../translations';

const NIGHT_KEY = 'ismou.calendar.night';

export function WeekPage() {
  const t = useMessages();
  const locale = useFormatLocale();
  const { preferences, zone } = usePreferences();
  const now = useNow(zone);
  const phone = useIsPhone();
  const { date, days: count, go } = useCalendarLocation(now);
  const [night, setNight] = useState(() => readStored(NIGHT_KEY) === 'true');

  // The week band: over one day on a phone, and on the wide view's single day.
  const strip = daysOf(weekOf(date, preferences.weekStart));
  // A phone shows one day, under the strip of its week.
  const shown = phone ? strip : weekDays(date, count, preferences.weekStart);
  // The dots of the week band need the whole week, not only the day shown.
  const span = phone || count === 1 ? strip : shown;
  const range = { from: span[0] as Date, to: stepDate('day', span.at(-1) as Date, 1) };
  const data = useCalendarData(range);
  const abilities = useAbilities(data.calendarProviders, data.eventProviders);
  const operations = useEventOperations(data.zone);
  const open = useOpenOccurrence();
  const dialogs = useCalendarDialogs();
  const menu = useEventMenu();

  const visible = phone || count === 1 ? [date] : shown;
  const step = (direction: -1 | 1) =>
    go({ date: stepDate(phone || count === 1 ? 'day' : 'week', date, direction) });
  const today = () => go({ date: now });
  const hours = hoursOf(data.occurrences, visible, night);
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const events = gridEvents(data.occurrences, {
    time: (value) => time.format(value),
    until: t.week.until,
    movable: (one) => !phone && abilities.movable(one.event),
    open,
    menu,
  });
  const shownToday = visible.some((day) => isSameDay(day, now));
  const firstEvent = data.occurrences.find(
    (one) => !one.allDay && visible.some((day) => isSameDay(one.start, day)),
  );
  const openAt = shownToday
    ? Math.max(hours.from, now.getHours() - 1)
    : Math.max(hours.from, firstEvent?.start.getHours() ?? hours.from);
  const display = useViewItems(data, {
    ...(!phone && { days: { count, choose: (next) => go({ days: next }) } }),
    night: {
      on: night,
      toggle: () => {
        store(NIGHT_KEY, String(!night));
        setNight(!night);
      },
    },
  });
  const title = phone ? dayTitle(date, locale, now) : periodTitle(visible, locale, now);
  usePageOccurrences(`${t.places.week} ${title}`, data.zone, data.occurrences);

  return (
    <PlacesPage
      place="week"
      display={display.items}
      hiding={display.hiding}
      navigation={{ today, step }}
      onDays={(next) => go({ days: next })}
      occurrences={data.occurrences}
    >
      <div className="grid gap-3">
        <PeriodNav
          title={title}
          value={date}
          onPick={(picked) => go({ date: picked })}
          onStep={step}
          today={now}
          {...(!shownToday && { onToday: today })}
        />
        <PageBody data={data}>
          {(phone || count === 1) && (
            <DayStrip
              days={strip}
              selected={date}
              onSelect={(day) => go({ date: day })}
              busy={(day) =>
                data.occurrences.some((one) => one.start < stepDate('day', day, 1) && one.end > day)
              }
              tint="coral"
            />
          )}
          <TimeGrid
            days={phone ? shown : visible}
            selected={date}
            onSelect={(day) => go({ date: day })}
            events={events}
            now={now}
            from={hours.from}
            to={hours.to}
            openAt={openAt}
            onOpenDay={(day) => go({ date: day, days: 1 })}
            onCreate={(start, end) => dialogs.newEvent({ start, end })}
            onMove={(moved, start, end) => {
              const one = data.occurrences.find((candidate) => candidate.key === moved.id);
              if (one?.kind === 'event') void operations.move(one, start, end);
            }}
            className="h-160 phone:h-140"
          />
        </PageBody>
      </div>
    </PlacesPage>
  );
}
