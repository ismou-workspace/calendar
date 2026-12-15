import {
  AppAccountMenu,
  AssistantDock,
  useHasPermission,
  useLauncherApps,
} from '@ismou-workspace/app-react';
import { CALENDAR_TYPE_ID, EVENT_TYPE_ID } from '@ismou-workspace/calendar-contracts';
import { typePermission } from '@ismou-workspace/contracts';
import { AppFrame, CalendarAppIcon, SidebarNavNote } from '@ismou-workspace/ui';
import { LockIcon } from '@phosphor-icons/react';
import { Link, Outlet, useLocation, useNavigationType } from 'react-router';
import { CALENDAR_WEB_PATHS } from '../../app.paths';
import { useMessages } from '../../translations';
import { CalendarsNavigation } from '../calendars/calendars-navigation';
import { NewEventAction } from '../events/new-event-action';
import { CalendarSearch } from '../search/calendar-search';
import { CalendarWorkspace } from './calendar-workspace';

/** Tells accounts that may change neither calendars nor events why nothing is editable. */
function ReadOnlyNotice() {
  const t = useMessages();
  return (
    <SidebarNavNote asChild icon={<LockIcon />}>
      <p>{t.layout.readOnly}</p>
    </SidebarNavNote>
  );
}

export function CalendarLayout() {
  const t = useMessages();
  const canWriteCalendars = useHasPermission(typePermission(CALENDAR_TYPE_ID, 'write'));
  const canWriteEvents = useHasPermission(typePermission(EVENT_TYPE_ID, 'write'));
  const canWrite = canWriteCalendars || canWriteEvents;
  const apps = useLauncherApps();
  // A page entered by a link comes from the right, one reached by the history's back from the left.
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  return (
    <CalendarWorkspace>
      <AppFrame
        appIcon={<CalendarAppIcon />}
        appName={t.layout.appName}
        brandLink={<Link to={CALENDAR_WEB_PATHS.home} />}
        apps={apps}
        action={canWriteEvents ? <NewEventAction /> : undefined}
        search={<CalendarSearch />}
        navigation={<CalendarsNavigation />}
        sidebarFooter={canWrite ? undefined : <ReadOnlyNotice />}
        account={<AppAccountMenu />}
        pageKey={pathname}
        pageDirection={navigationType === 'POP' ? 'back' : 'forward'}
        layout="panels"
      >
        <Outlet />
      </AppFrame>
      <AssistantDock />
    </CalendarWorkspace>
  );
}
