import { AppAccount, AppBar, usePlatformShortcuts } from '@ismou-workspace/app-react';
import { AppPage, Display, type MenuItem, Words } from '@ismou-workspace/ui';
import type { ReactNode } from 'react';
import { useHref, useNavigate } from 'react-router';
import { CALENDAR_WEB_PATHS } from '../../app.paths';
import { useMessages } from '../../translations';
import { useDialogData } from '../events/use-dialog-data';
import type { EventOccurrence, Occurrence } from '../model/occurrences';
import { useCalendarDialogs } from './calendar-dialogs';

export type Place = 'week' | 'month' | 'upcoming' | 'calendars';
const PLACES: readonly Place[] = ['week', 'month', 'upcoming', 'calendars'];

/** What the keys of a page do with its dates. */
export interface PageNavigation {
  today: () => void;
  step: (direction: -1 | 1) => void;
}

/** The elements a key moves between: the events and rows of a page. */
const ITEMS = 'main [data-event], main li > button';

function moveFocus(direction: -1 | 1): void {
  const items = [...document.querySelectorAll<HTMLElement>(ITEMS)];
  const at = items.indexOf(document.activeElement as HTMLElement);
  items[at < 0 ? 0 : Math.min(items.length - 1, Math.max(0, at + direction))]?.focus();
}

/** A page of the app's four places: the words, what it displays, the bar and the keys. */
export function PlacesPage({
  place,
  display = [],
  hiding = false,
  navigation,
  onDays,
  occurrences,
  children,
}: {
  place: Place;
  display?: MenuItem[];
  /** Something is hidden by what `display` chose. */
  hiding?: boolean;
  navigation?: PageNavigation;
  onDays?: (count: 1 | 5 | 7) => void;
  /** What Delete acts on, when its event is focused. */
  occurrences?: readonly Occurrence[];
  children: ReactNode;
}) {
  const t = useMessages();
  const navigate = useNavigate();
  const dialogs = useCalendarDialogs();
  const { abilities } = useDialogData();
  const canDelete = ({ event }: EventOccurrence) => abilities.event(event, 'delete');
  const hrefs: Record<Place, string> = {
    week: useHref(CALENDAR_WEB_PATHS.week),
    month: useHref(CALENDAR_WEB_PATHS.month),
    upcoming: useHref(CALENDAR_WEB_PATHS.upcoming),
    calendars: useHref(CALENDAR_WEB_PATHS.calendars),
  };

  usePlatformShortcuts(
    [
      { keys: 'A', label: t.keys.today, when: navigation !== undefined, run: navigation?.today },
      {
        keys: '←',
        label: t.keys.previous,
        when: navigation !== undefined,
        run: () => navigation?.step(-1),
      },
      {
        keys: '→',
        label: t.keys.next,
        when: navigation !== undefined,
        run: () => navigation?.step(1),
      },
      { keys: '1', label: t.keys.oneDay, when: onDays !== undefined, run: () => onDays?.(1) },
      { keys: '5', label: t.keys.weekdays, when: onDays !== undefined, run: () => onDays?.(5) },
      { keys: '7', label: t.keys.fullWeek, when: onDays !== undefined, run: () => onDays?.(7) },
      { keys: 'M', label: t.keys.month, run: () => navigate(CALENDAR_WEB_PATHS.month) },
      { keys: 'S', label: t.keys.week, run: () => navigate(CALENDAR_WEB_PATHS.week) },
      { keys: 'J', label: t.keys.nextItem, run: () => moveFocus(1) },
      { keys: 'K', label: t.keys.previousItem, run: () => moveFocus(-1) },
      {
        keys: 'Delete',
        label: t.keys.delete,
        run: () => {
          const key = (document.activeElement as HTMLElement | null)?.dataset.event;
          const one = occurrences?.find((candidate) => candidate.key === key);
          if (one?.kind === 'event' && canDelete(one)) dialogs.deleteEvent(one);
        },
      },
    ],
    { group: t.keys.group },
  );

  return (
    <AppPage
      words={
        <Words
          places={PLACES.map((id) => ({ id, label: t.places[id], href: hrefs[id] }))}
          current={place}
          onSelect={(id) => navigate(CALENDAR_WEB_PATHS[id as Place])}
        />
      }
      tools={display.length > 0 ? <Display items={display} active={hiding} /> : undefined}
      account={<AppAccount />}
      bar={<CalendarBar />}
    >
      {children}
    </AppPage>
  );
}

/** The bar of every page, its plus opening New event. */
export function CalendarBar() {
  const t = useMessages();
  const dialogs = useCalendarDialogs();
  return (
    <AppBar
      placeholder={t.frame.placeholder}
      add={{ label: t.frame.newEvent, onAct: () => dialogs.newEvent() }}
    />
  );
}
