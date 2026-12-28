import type { SettingsDefinition } from '@ismou-workspace/app-server';
import { REMINDERS, ReminderSchema, TimeZoneSchema } from '@ismou-workspace/calendar-contracts';
import { EVENT_LENGTHS, WEEK_STARTS } from '@ismou-workspace/calendar-contracts/api';
import type { Locale, SettingsOption, SettingsPage } from '@ismou-workspace/contracts';
import { FieldError } from '@ismou-workspace/server-kit';
import { z } from 'zod';
import type { CalendarService } from '../calendars/calendar.service';
import type { PreferencesService } from '../preferences/preferences.service';
import { CALENDAR_SETTINGS_MESSAGES } from './calendar-settings.messages';

export interface CalendarSettingsOptions {
  preferences: PreferencesService;
  calendars: Pick<CalendarService, 'list'>;
}

const WeekStartSchema = z.enum(WEEK_STARTS);
const EventLengthSchema = z.coerce.number().pipe(z.literal(EVENT_LENGTHS));
/** The time zone field's value for "the device's". */
const DEVICE = 'device';

/**
 * The Calendar settings of an account (scope `account`). `services` is read at each call: the
 * platform takes its settings before the services exist.
 */
export function createCalendarSettings(services: CalendarSettingsOptions): SettingsDefinition {
  function main(accountId: string, locale: Locale): SettingsPage {
    const words = CALENDAR_SETTINGS_MESSAGES[locale];
    const preferences = services.preferences.get(accountId);
    const { timeZone } = preferences;
    return {
      title: words.title,
      blocks: [
        {
          block: 'section',
          title: words.display,
          fields: [
            {
              kind: 'choice',
              id: 'week-start',
              label: words.weekStart,
              value: preferences.weekStart,
              options: WEEK_STARTS.map((value) => ({ value, label: words.weekStarts[value] })),
            },
            {
              kind: 'choice',
              id: 'event-length',
              label: words.eventLength,
              value: String(preferences.eventLength),
              options: EVENT_LENGTHS.map((value) => ({
                value: String(value),
                label: words.eventLengths[value],
              })),
            },
            {
              kind: 'toggle',
              id: 'birthdays',
              label: words.birthdays,
              hint: words.birthdaysHint,
              value: preferences.birthdays,
            },
          ],
        },
        {
          block: 'section',
          title: words.reminders,
          fields: [
            {
              kind: 'choice',
              id: 'reminder',
              label: words.reminder,
              value: preferences.reminder,
              options: REMINDERS.map((value) => ({ value, label: words.reminderChoices[value] })),
            },
            {
              kind: 'choice',
              id: 'time-zone',
              label: words.timeZone,
              hint: words.timeZoneHint,
              value: timeZone ?? DEVICE,
              search: true,
              // The picked one: the others come as the person types.
              options: [
                timeZone === null
                  ? { value: DEVICE, label: words.deviceTimeZone }
                  : { value: timeZone, label: timeZone },
              ],
            },
          ],
        },
        {
          block: 'section',
          title: words.calendars,
          note: words.count(services.calendars.list(accountId).length),
          actions: [
            {
              id: 'open-calendars',
              label: words.openCalendars,
              icon: 'calendar-dots',
              to: { path: '/calendars' },
            },
          ],
        },
      ],
    };
  }

  /** The device's, then every zone, those holding what was typed. */
  function zonesMatching(query: string, locale: Locale): SettingsOption[] {
    const wanted = query.trim().toLowerCase().replaceAll(' ', '_');
    const device = CALENDAR_SETTINGS_MESSAGES[locale].deviceTimeZone;
    const all = [
      { value: DEVICE, label: device },
      ...Intl.supportedValuesOf('timeZone').map((zone) => ({ value: zone, label: zone })),
    ];
    return all.filter(({ label }) => label.toLowerCase().replaceAll(' ', '_').includes(wanted));
  }

  return {
    overview({ accountId, locale }) {
      const words = CALENDAR_SETTINGS_MESSAGES[locale];
      const { weekStart, reminder } = services.preferences.get(accountId);
      const entry = (field: string, label: string) => ({ label, page: 'main', field });
      return {
        summary: words.summary(
          words.weekStarts[weekStart],
          words.reminderChoices[reminder].toLowerCase(),
        ),
        entries: [
          entry('week-start', words.weekStart),
          entry('event-length', words.eventLength),
          entry('birthdays', words.birthdays),
          entry('reminder', words.reminder),
          entry('time-zone', words.timeZone),
          entry('open-calendars', words.calendars),
        ],
      };
    },

    pages: {
      main: {
        page: ({ accountId, locale }) => main(accountId, locale),
        fields: {
          'week-start': ({ accountId, value }) =>
            services.preferences.set(accountId, { weekStart: WeekStartSchema.parse(value) }),
          'event-length': ({ accountId, value }) =>
            services.preferences.set(accountId, { eventLength: EventLengthSchema.parse(value) }),
          birthdays: ({ accountId, value }) =>
            services.preferences.set(accountId, { birthdays: z.boolean().parse(value) }),
          reminder: ({ accountId, value }) =>
            services.preferences.set(accountId, { reminder: ReminderSchema.parse(value) }),
          'time-zone': ({ accountId, value, locale }) => {
            const zone = TimeZoneSchema.safeParse(value);
            if (value !== DEVICE && !zone.success) {
              throw new FieldError({
                'time-zone': CALENDAR_SETTINGS_MESSAGES[locale].unknownTimeZone,
              });
            }
            services.preferences.set(accountId, {
              timeZone: value === DEVICE ? null : zone.data,
            });
          },
        },
        options: {
          'time-zone': ({ query, locale }) => zonesMatching(query, locale),
        },
      },
    },
  };
}
