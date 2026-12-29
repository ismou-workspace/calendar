import { useFormatLocale } from '@ismou-workspace/translations/react';
import { MonthGrid, PeriodNav } from '@ismou-workspace/ui';
import { addDays, isSameMonth } from 'date-fns';
import { useRef } from 'react';
import { usePageOccurrences } from '../features/bar/use-page-occurrences';
import { useCalendarData } from '../features/model/use-calendar-data';
import { usePreferences } from '../features/model/use-preferences';
import { useViewItems } from '../features/shell/display-items';
import { PageBody } from '../features/shell/page-states';
import { PlacesPage } from '../features/shell/places-page';
import { toWall } from '../features/time/zone';
import { daysOf, monthRange, monthTitle, stepDate } from '../features/views/calendar-range';
import { useCalendarLocation } from '../features/views/use-calendar-location';
import { useIsPhone } from '../features/views/use-is-phone';
import { stateOf } from '../features/week/week-layout';

/** How far a finger goes sideways before the month turns. */
const SWIPE = 70;

export function MonthPage() {
  const locale = useFormatLocale();
  const phone = useIsPhone();
  const { preferences, zone } = usePreferences();
  const today = toWall(new Date(), zone);
  const { date, go, openWeek } = useCalendarLocation(today);
  const range = monthRange(date, preferences.weekStart);
  const data = useCalendarData(range);
  const display = useViewItems(data, {});
  const step = (direction: -1 | 1) => go({ date: stepDate('month', date, direction) });
  const from = useRef<number>(undefined);
  usePageOccurrences(monthTitle(date, locale), data.zone, data.occurrences);

  return (
    <PlacesPage
      place="month"
      display={display.items}
      hiding={display.hiding}
      navigation={{ today: () => go({ date: today }), step }}
      occurrences={data.occurrences}
    >
      <div className="grid gap-3">
        <PeriodNav
          title={monthTitle(date, locale)}
          value={date}
          onPick={(picked) => go({ date: picked })}
          onStep={step}
          today={today}
          {...(!isSameMonth(date, today) && { onToday: () => go({ date: today }) })}
        />
        <PageBody data={data}>
          <div
            onPointerDown={(event) => {
              from.current = event.pointerType === 'touch' ? event.clientX : undefined;
            }}
            onPointerUp={(event) => {
              const moved = from.current === undefined ? 0 : event.clientX - from.current;
              from.current = undefined;
              if (Math.abs(moved) > SWIPE) step(moved > 0 ? -1 : 1);
            }}
          >
            <MonthGrid
              days={daysOf(range)}
              month={date.getMonth()}
              today={today}
              moments={(day) =>
                data.occurrences
                  .filter((one) => one.start < addDays(day, 1) && one.end > day)
                  .map((one) => {
                    const state = stateOf(one);
                    return {
                      id: one.key,
                      title: one.title,
                      tint: one.tint,
                      ...(state && { state }),
                    };
                  })
              }
              onOpen={(day, moments) => openWeek(day, moments || phone ? 1 : undefined)}
            />
          </div>
        </PageBody>
      </div>
    </PlacesPage>
  );
}
