import { Navigate, type RouteObject } from 'react-router';
import { CALENDAR_WEB_PATHS } from './app.paths';
import { CalendarShell } from './features/shell/calendar-shell';
import { CalendarsPage } from './pages/calendars.page';
import { ErrorPage, NotFoundPage } from './pages/error.page';
import { MonthPage } from './pages/month.page';
import { UpcomingPage } from './pages/upcoming.page';
import { WeekPage } from './pages/week.page';

export const appRoutes: RouteObject[] = [
  {
    Component: CalendarShell,
    ErrorBoundary: ErrorPage,
    children: [
      {
        path: CALENDAR_WEB_PATHS.home,
        element: <Navigate to={CALENDAR_WEB_PATHS.week} replace />,
      },
      { path: CALENDAR_WEB_PATHS.week, Component: WeekPage },
      { path: CALENDAR_WEB_PATHS.new, Component: WeekPage },
      { path: CALENDAR_WEB_PATHS.month, Component: MonthPage },
      { path: CALENDAR_WEB_PATHS.upcoming, Component: UpcomingPage },
      { path: CALENDAR_WEB_PATHS.calendars, Component: CalendarsPage },
      { path: '*', Component: NotFoundPage },
    ],
  },
];
