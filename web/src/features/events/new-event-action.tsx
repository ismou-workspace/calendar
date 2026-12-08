import { MainAction } from '@ismou-workspace/ui';
import { CalendarPlusIcon } from '@phosphor-icons/react';
import { setHours } from 'date-fns';
import { useMessages } from '../../translations';
import { useCalendarWorkspace } from '../layout/calendar-workspace';
import { useCalendarLocation } from '../views/use-calendar-location';

/**
 * The app's main action, at the head of the sidebar on every page: a new event, at 9 on the
 * date shown (today away from the calendar).
 */
export function NewEventAction() {
  const t = useMessages();
  const { date } = useCalendarLocation();
  const { open } = useCalendarWorkspace();
  return (
    <MainAction
      label={t.views.newEvent}
      icon={<CalendarPlusIcon />}
      onClick={() => open({ kind: 'new-event', start: setHours(date, 9), allDay: false })}
    />
  );
}
