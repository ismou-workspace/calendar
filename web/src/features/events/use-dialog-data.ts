import { useState } from 'react';
import { useAbilities } from '../model/use-abilities';
import { useContacts } from '../model/use-birthdays';
import { useCalendars } from '../model/use-calendars';
import { useEvents } from '../model/use-events';
import { usePreferences } from '../model/use-preferences';
import { toWall } from '../time/zone';
import { weekOf } from '../views/calendar-range';

/** What the dialogs read, whatever page opened them. */
export function useDialogData() {
  const { preferences, zone } = usePreferences();
  const [now] = useState(() => new Date());
  const calendars = useCalendars();
  // This week's events say what each provider can do with events.
  const events = useEvents(weekOf(toWall(now, zone), preferences.weekStart), zone);
  const contacts = useContacts();
  const abilities = useAbilities(calendars.providers, events.providers);
  return {
    preferences,
    zone,
    calendars: calendars.calendars,
    availabilities: calendars.availabilities,
    calendarProviders: calendars.providers,
    eventProviders: events.providers,
    contacts,
    abilities,
    ready: !calendars.isPending && !events.isPending,
  };
}

export type DialogData = ReturnType<typeof useDialogData>;
