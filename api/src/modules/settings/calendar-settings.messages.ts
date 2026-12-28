import type { Reminder } from '@ismou-workspace/calendar-contracts';
import type { EventLength, WeekStart } from '@ismou-workspace/calendar-contracts/api';
import type { Locale } from '@ismou-workspace/contracts';

/* The words of the Calendar settings, which the core draws. */

const en = {
  title: 'Calendar',
  display: 'Display',
  weekStart: 'Week starts on',
  weekStarts: { monday: 'Monday', sunday: 'Sunday', saturday: 'Saturday' } satisfies Record<
    WeekStart,
    string
  >,
  eventLength: 'Default event length',
  eventLengths: { 30: '30 min', 60: '1 hour', 120: '2 hours' } satisfies Record<
    EventLength,
    string
  >,
  birthdays: 'Birthdays',
  birthdaysHint: 'From your contacts',
  reminders: 'Reminders and time zone',
  reminder: 'Default reminder',
  reminderChoices: {
    '10-minutes': '10 minutes before',
    '1-hour': '1 hour before',
    'evening-before': 'The evening before',
    none: 'None',
  } satisfies Record<Reminder, string>,
  timeZone: 'Time zone',
  timeZoneHint: 'Events keep their own',
  deviceTimeZone: 'Same as device',
  unknownTimeZone: 'This time zone is unknown.',
  calendars: 'Your calendars',
  openCalendars: 'Names, colours and sharing',
  count: (count: number) => `${count} ${count === 1 ? 'calendar' : 'calendars'}`,
  summary: (day: string, reminder: string) => `Week starts on ${day}, reminder: ${reminder}`,
};

export type CalendarSettingsMessages = typeof en;

const fr: CalendarSettingsMessages = {
  title: 'Agenda',
  display: 'Affichage',
  weekStart: 'Premier jour de la semaine',
  weekStarts: { monday: 'lundi', sunday: 'dimanche', saturday: 'samedi' },
  eventLength: 'Durée par défaut',
  eventLengths: { 30: '30 min', 60: '1 heure', 120: '2 heures' },
  birthdays: 'Anniversaires',
  birthdaysHint: 'Depuis vos contacts',
  reminders: 'Rappels et fuseau horaire',
  reminder: 'Rappel par défaut',
  reminderChoices: {
    '10-minutes': '10 minutes avant',
    '1-hour': '1 heure avant',
    'evening-before': 'la veille au soir',
    none: 'aucun',
  },
  timeZone: 'Fuseau horaire',
  timeZoneHint: 'Les événements gardent le leur',
  deviceTimeZone: 'Celui de l’appareil',
  unknownTimeZone: 'Ce fuseau horaire est inconnu.',
  calendars: 'Vos agendas',
  openCalendars: 'Noms, couleurs et partage',
  count: (count) => `${count} ${count === 1 ? 'agenda' : 'agendas'}`,
  summary: (day, reminder) => `La semaine commence le ${day}, rappel : ${reminder}`,
};

export const CALENDAR_SETTINGS_MESSAGES: Record<Locale, CalendarSettingsMessages> = { en, fr };
