import { entityKey } from '@ismou-workspace/app-react';
import { isOwnProvider, type ProviderSummary } from '@ismou-workspace/contracts';
import { useMemo } from 'react';
import { useMessages } from '../../translations';
import { toWall } from '../time/zone';
import type { DateRange } from '../views/calendar-range';
import type { CalendarEntity } from './entities';
import {
  birthdayOccurrences,
  busyOccurrences,
  byStart,
  eventOccurrences,
  type Occurrence,
} from './occurrences';
import { contactName, useContacts } from './use-birthdays';
import { useBusyTimes } from './use-busy';
import { referenceKey, referenceOf, useCalendars } from './use-calendars';
import { useEvents } from './use-events';
import { usePreferences } from './use-preferences';

/** Everything the views read over a range, and what is hidden from them. */
export function useCalendarData(range: DateRange) {
  const t = useMessages();
  const { preferences, zone, isPending: preferencesPending } = usePreferences();
  const calendars = useCalendars();
  const events = useEvents(range, zone);
  const contacts = useContacts();

  const hidden = useMemo(() => new Set(preferences.hidden.map(referenceKey)), [preferences.hidden]);
  const byKey = useMemo(
    () => new Map(calendars.calendars.map((one) => [entityKey(one), one])),
    [calendars.calendars],
  );
  const shownBusy = calendars.availabilities.filter(
    (one) => !hidden.has(referenceKey(referenceOf(one))),
  );
  const busy = useBusyTimes(shownBusy, range, zone);

  const shownCalendar = (calendar: CalendarEntity | undefined) =>
    !calendar || !hidden.has(referenceKey(referenceOf(calendar)));
  const all = eventOccurrences(
    events.events,
    range,
    (key) => (key ? byKey.get(key) : undefined),
    zone,
  );
  const occurrences: Occurrence[] = [
    ...all.filter((one) => shownCalendar(one.calendarKey ? byKey.get(one.calendarKey) : undefined)),
    ...(preferences.birthdays
      ? birthdayOccurrences(contacts.contacts, range, zone, preferences.birthdaysColor, (contact) =>
          t.birthdays.title(contactName(contact)),
        )
      : []),
    ...busy.flatMap(({ availability, busy }) =>
      busyOccurrences(availability, busy, range, zone, t.events.busy),
    ),
  ].sort(byStart);

  const providers: ProviderSummary[] = events.providers.length
    ? events.providers
    : calendars.providers;
  return {
    preferences,
    zone,
    today: toWall(new Date(), zone),
    calendars: calendars.calendars,
    availabilities: calendars.availabilities,
    calendarProviders: calendars.providers,
    availabilityProviders: calendars.availabilityProviders,
    eventProviders: events.providers,
    events: events.events,
    occurrences,
    byKey,
    hidden,
    contacts,
    /** Sources that didn't answer: their calendars are missing. */
    silent: providers.filter(
      (provider) => !provider.available && (isOwnProvider(provider) || provider.consented),
    ),
    isPending: preferencesPending || calendars.isPending,
    loading: events.isPending,
    failed: (calendars.failed && events.failed) || events.failed,
    hasCalendar: calendars.calendars.length + calendars.availabilities.length > 0,
    refetch: () => {
      calendars.refetch();
      events.refetch();
    },
  };
}

export type CalendarData = ReturnType<typeof useCalendarData>;
