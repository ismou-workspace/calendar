/** Pages of the calendar web client. */
export const CALENDAR_WEB_PATHS = {
  home: '/',
  week: '/week',
  month: '/month',
  upcoming: '/upcoming',
  calendars: '/calendars',
  /** The New event dialog over Week, filled from the address. It never creates by itself. */
  new: '/new',
} as const;

/** Query parameters, so a refresh restores the screen. */
export const CALENDAR_WEB_PARAMS = {
  /** `YYYY-MM-DD`. */
  date: 'date',
  /** `1`, `5` or `7`. */
  days: 'days',
  /** The words of a search, on Upcoming. */
  search: 'q',
  /** `<providerId>/<ownerId>/<id>`, each percent-encoded: the event's detail, over any page. */
  event: 'event',
  /** The start of the occurrence, ISO. */
  start: 'start',
  /** What New event is filled with. */
  text: 'text',
  time: 'time',
  url: 'url',
} as const;

export interface EventAddress {
  providerId: string;
  ownerId: string;
  id: string;
}

export function formatEventAddress({ providerId, ownerId, id }: EventAddress): string {
  return [providerId, ownerId, id].map(encodeURIComponent).join('/');
}

export function parseEventAddress(value: string | null): EventAddress | undefined {
  const parts = value?.split('/');
  if (parts?.length !== 3 || parts.some((part) => !part)) return undefined;
  try {
    const [providerId = '', ownerId = '', id = ''] = parts.map(decodeURIComponent);
    return { providerId, ownerId, id };
  } catch {
    return undefined;
  }
}
