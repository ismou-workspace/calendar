import { entityKey, usePageCommands } from '@ismou-workspace/app-react';
import { parseQuickEvent } from '@ismou-workspace/calendar-contracts';
import { useFormatLocale, useLocale } from '@ismou-workspace/translations/react';
import { useNavigate } from 'react-router';
import { CALENDAR_WEB_PARAMS, CALENDAR_WEB_PATHS } from '../../app.paths';
import { useMessages } from '../../translations';
import { defaultCalendar, LAST_CALENDAR_KEY } from '../events/event-dialog';
import { inputOf, newForm } from '../events/event-form';
import type { DialogData } from '../events/use-dialog-data';
import { useEventOperations } from '../events/use-event-operations';
import { clock, lineOfQuick } from '../events/when';
import { providerById } from '../model/use-abilities';
import { useFailure } from '../model/use-failure';
import { prefillOfQuick } from '../shell/address-prefill';
import { dayKey, parseDay } from '../time/zone';
import { dayTitle } from '../views/calendar-range';
import { store } from '../views/use-calendar-location';

/** "Dentist Thursday 4pm" typed in the bar: added at once in the default calendar, with Undo. */
export function useQuickEvent(data: DialogData): void {
  const t = useMessages();
  const locale = useLocale();
  const dates = useFormatLocale();
  const navigate = useNavigate();
  const operations = useEventOperations(data.zone);
  const fail = useFailure();
  const writable = data.calendars.filter((one) => data.abilities.addEvents(one));

  const read = (text: string) =>
    parseQuickEvent(text, {
      now: new Date(),
      timeZone: data.zone,
      eventLength: data.preferences.eventLength,
      language: locale.startsWith('fr') ? 'fr' : 'en',
    });

  usePageCommands(
    writable.length === 0
      ? []
      : [
          {
            name: 'quick_event',
            icon: 'calendar-plus',
            label: t.frame.newEvent,
            match: (text) => {
              const event = read(text);
              return (
                event && {
                  label: t.frame.add(event.title),
                  hint: lineOfQuick(
                    prefillOfQuick(event).start as Date,
                    event.startMinutes === null,
                    dates,
                  ),
                }
              );
            },
            run: async (text) => {
              const event = read(text);
              const calendar = defaultCalendar(writable);
              if (!event || !calendar) return;
              const prefill = prefillOfQuick(event);
              const input = inputOf(
                newForm({
                  calendarKey: entityKey(calendar),
                  start: prefill.start as Date,
                  end: prefill.end,
                  allDay: prefill.allDay,
                  length: data.preferences.eventLength,
                  title: event.title,
                }),
                data.zone,
              );
              const provider = providerById(data.eventProviders, calendar.providerId);
              try {
                const start = prefill.start as Date;
                const words = dayTitle(start, dates);
                await operations.add(
                  calendar,
                  input,
                  { trash: provider?.operations.includes('trash') === true },
                  event.startMinutes === null
                    ? t.toasts.added(event.title, words)
                    : t.toasts.addedAt(event.title, words, clock(start, dates)),
                );
              } catch (error) {
                fail(error);
                return;
              }
              store(LAST_CALENDAR_KEY, entityKey(calendar));
              const day = dayKey(parseDay(event.day) as Date);
              navigate(`${CALENDAR_WEB_PATHS.week}?${CALENDAR_WEB_PARAMS.date}=${day}`);
            },
          },
        ],
  );
}
