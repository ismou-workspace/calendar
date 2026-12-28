import type { CalendarColor, CalendarInvites } from '@ismou-workspace/calendar-contracts';
import type { ProviderEntity } from '@ismou-workspace/contracts';
import type { StoredCalendar } from './calendar.repository';

/** Who emails the guests of this app's calendars: the app, when asked. */
const INVITES: CalendarInvites = 'ask';

export interface CalendarEnvelopeOptions {
  /** The calendar app's public origin: its Calendars page shows every calendar. */
  appUrl: string;
  colorsOf: (accountId: string) => ReadonlyMap<string, CalendarColor>;
}

/** Calendars as the provider answers them to one reader, in their colours. */
export function createCalendarEnvelope({ appUrl, colorsOf }: CalendarEnvelopeOptions) {
  const envelope = (
    calendar: StoredCalendar,
    color: CalendarColor | undefined,
  ): ProviderEntity => ({
    id: calendar.id,
    parentId: null,
    url: `${appUrl}/calendars`,
    createdAt: calendar.createdAt.toISOString(),
    updatedAt: calendar.updatedAt.toISOString(),
    data: { name: calendar.name, color: color ?? calendar.color, invites: INVITES },
  });

  return {
    one: (readerId: string, calendar: StoredCalendar) =>
      envelope(calendar, colorsOf(readerId).get(calendar.id)),

    many(readerId: string, calendars: readonly StoredCalendar[]): ProviderEntity[] {
      const colors = colorsOf(readerId);
      return calendars.map((calendar) => envelope(calendar, colors.get(calendar.id)));
    },
  };
}

export type CalendarEnvelope = ReturnType<typeof createCalendarEnvelope>;
