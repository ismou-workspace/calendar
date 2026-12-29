import { addDays } from 'date-fns';
import { CalendarList } from '../features/calendars/calendar-list';
import { useCalendarData } from '../features/model/use-calendar-data';
import { usePreferences } from '../features/model/use-preferences';
import { useViewItems } from '../features/shell/display-items';
import { PageBody } from '../features/shell/page-states';
import { PlacesPage } from '../features/shell/places-page';
import { dayKey, parseDay, toWall } from '../features/time/zone';

/** The events counted beside each calendar. */
const COUNTED_DAYS = 100;

export function CalendarsPage() {
  const { zone } = usePreferences();
  const from = parseDay(dayKey(toWall(new Date(), zone))) as Date;
  const data = useCalendarData({ from, to: addDays(from, COUNTED_DAYS) });
  const display = useViewItems(data, {});
  return (
    <PlacesPage place="calendars" display={display.items} hiding={display.hiding}>
      <PageBody data={data}>
        <CalendarList data={data} />
      </PageBody>
    </PlacesPage>
  );
}
