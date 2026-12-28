import { TZDate } from '@date-fns/tz';
import type { CalendarEvent } from '@ismou-workspace/calendar-contracts';
import { dayIn } from '../events/calendar-event.envelope';

const TITLE_MAX = 120;
const BODY_MAX = 300;
const NOON_MS = 12 * 60 * 60 * 1000;

const WORDS = {
  en: { today: 'Today', tomorrow: 'Tomorrow', at: 'at', allDay: 'all day' },
  fr: { today: 'Aujourd’hui', tomorrow: 'Demain', at: 'à', allDay: 'toute la journée' },
};

/**
 * What a reminder says of the occurrence starting at `start`, seen at `now` in the person's
 * zone: its title, when it is and, if the event says, where. In both languages: the core picks.
 */
export function reminderMessages(event: CalendarEvent, start: Date, timeZone: string, now: Date) {
  // A whole day is a date, whatever zone reads it: its noon falls on it.
  const day = dayIn(new Date(start.getTime() + (event.allDay ? NOON_MS : 0)), timeZone);
  const soon = day > dayIn(now, timeZone) ? 'tomorrow' : 'today';
  const local = new TZDate(start.getTime(), timeZone);
  const time = `${local.getHours()}:${String(local.getMinutes()).padStart(2, '0')}`;

  const message = (words: (typeof WORDS)['en']) => {
    const when = event.allDay
      ? `${words[soon]}, ${words.allDay}`
      : `${words[soon]} ${words.at} ${time}`;
    return {
      title: event.title.slice(0, TITLE_MAX),
      body: [when, event.location].filter(Boolean).join(', ').slice(0, BODY_MAX),
    };
  };
  return { en: message(WORDS.en), fr: message(WORDS.fr) };
}
