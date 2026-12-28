import { addDays } from 'date-fns';
import { CalendarList } from '../features/calendars/calendar-list';
import { useCalendarData } from '../features/model/use-calendar-data';
import { usePreferences } from '../features/model/use-preferences';
import { PageBody } from '../features/shell/page-states';
import { PlacesPage } from '../features/shell/places-page';
import { dayKey, parseDay, toWall } from '../features/time/zone';

/** The events counted beside each calendar. */
const COUNTED_DAYS = 100;

export function CalendarsPage() {
  const { zone } = usePreferences();
  const from = parseDay(dayKey(toWall(new Date(), zone))) as Date;
  const data = useCalendarData({ from, to: addDays(from, COUNTED_DAYS) });
  return (
    <PlacesPage place="calendars">
      <PageBody data={data}>
        <CalendarList data={data} />
      </PageBody>
    </PlacesPage>
  );
}
