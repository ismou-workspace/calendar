import { parseQuickEvent, type QuickEvent } from '@ismou-workspace/calendar-contracts';
import { addDays, addMinutes } from 'date-fns';
import { CALENDAR_WEB_PARAMS } from '../../app.paths';
import type { ContactEntity } from '../model/entities';
import { contactName } from '../model/use-birthdays';
import { parseDay, toWall } from '../time/zone';
import type { NewEventPrefill } from './calendar-dialogs';

export function prefillOfQuick(event: QuickEvent): NewEventPrefill {
  const day = parseDay(event.day) as Date;
  if (event.startMinutes === null) {
    return { title: event.title, start: day, end: addDays(day, 1), allDay: true };
  }
  const start = addMinutes(day, event.startMinutes);
  return { title: event.title, start, end: addMinutes(start, event.durationMinutes) };
}

export interface AddressContext {
  zone: string;
  eventLength: number;
  language: 'en' | 'fr';
  contacts: readonly ContactEntity[];
  fallbackTitle: string;
}

const instant = (value: string | null, zone: string) =>
  value && !Number.isNaN(Date.parse(value)) ? toWall(new Date(value), zone) : undefined;

/** `web+event:?title=…&with=<address>&start=<ISO>&end=<ISO>`, as a link elsewhere hands it. */
function prefillOfLink(link: string, context: AddressContext): NewEventPrefill | undefined {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'web+event:') return undefined;
  const query = url.searchParams;
  const address = query.get('with')?.trim().toLowerCase();
  const contact = context.contacts.find((one) =>
    one.data.emails.some((email) => email.address.toLowerCase() === address),
  );
  const title = query.get('title');
  const start = instant(query.get('start'), context.zone);
  const end = instant(query.get('end'), context.zone);
  return {
    ...(title && { title }),
    ...(address && { guests: [{ name: contact ? contactName(contact) : null, address }] }),
    ...(start && { start }),
    ...(end && { end }),
  };
}

/** What `/new` is filled with: a phrase, a day and time, or a link. Nothing is ever created. */
export function prefillOfAddress(
  params: URLSearchParams,
  context: AddressContext,
): NewEventPrefill | undefined {
  const link = params.get(CALENDAR_WEB_PARAMS.url);
  if (link) return prefillOfLink(link, context);
  const day = parseDay(params.get(CALENDAR_WEB_PARAMS.date));
  const time = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(params.get(CALENDAR_WEB_PARAMS.time) ?? '');
  const start = day && time ? addMinutes(day, Number(time[1]) * 60 + Number(time[2])) : undefined;
  const text = params.get(CALENDAR_WEB_PARAMS.text)?.trim();
  if (text) {
    const read = parseQuickEvent(text, {
      now: new Date(),
      timeZone: context.zone,
      eventLength: context.eventLength,
      language: context.language,
    });
    return read ? prefillOfQuick(read) : { title: text, ...(start && { start }) };
  }
  return start ? { start } : undefined;
}
