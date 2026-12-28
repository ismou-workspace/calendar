import type { TypeProvider } from '@ismou-workspace/app-server';
import {
  AVAILABILITY_OPERATIONS,
  CalendarPersonalizationSchema,
  EventListParamsSchema,
  MAX_EVENT_RANGE_DAYS,
} from '@ismou-workspace/calendar-contracts';
import type { ProviderEntity } from '@ismou-workspace/contracts';
import { HTTPException } from 'hono/http-exception';
import type { CalendarEnvelopeOptions } from '../calendars/calendar.envelope';
import { done, operationBody, requireMethod } from '../calendars/calendar.providers';
import type { StoredCalendar } from '../calendars/calendar.repository';
import type { CalendarService } from '../calendars/calendar.service';
import type { CalendarEventService } from '../events/calendar-event.service';
import { busyTimes } from './busy-times';

const DAY_MS = 86_400_000;

export interface AvailabilityProviderOptions extends CalendarEnvelopeOptions {
  /** Reached once requests come in: the services take the platform's changes. */
  calendarService: () => CalendarService;
  calendarEventService: () => CalendarEventService;
}

/** The range a consumer asks busy times for. */
function rangeOf(request: Request) {
  const parsed = EventListParamsSchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  const range = parsed.success
    ? { from: new Date(parsed.data.from), to: new Date(parsed.data.to) }
    : undefined;
  if (!range || range.to.getTime() - range.from.getTime() > MAX_EVENT_RANGE_DAYS * DAY_MS) {
    throw new HTTPException(400, {
      message: `Expected \`from\` and \`to\`, ${MAX_EVENT_RANGE_DAYS} days apart at most.`,
    });
  }
  return range;
}

/**
 * `calendar.availability`: a calendar's busy times, under the calendar's id. It exists to be
 * shared, so a list shows it only through its share.
 */
export function createAvailabilityProvider({
  appUrl,
  colorsOf,
  calendarService,
  calendarEventService,
}: AvailabilityProviderOptions): TypeProvider {
  const envelope = (readerId: string, calendar: StoredCalendar): ProviderEntity => ({
    id: calendar.id,
    parentId: null,
    url: `${appUrl}/calendars`,
    createdAt: calendar.createdAt.toISOString(),
    updatedAt: calendar.updatedAt.toISOString(),
    data: { name: calendar.name, color: colorsOf(readerId).get(calendar.id) ?? calendar.color },
  });

  return {
    list: async ({ ownerId, actorId, within }) =>
      calendarService()
        .list(ownerId)
        .filter(({ id }) => id === within?.id)
        .map((calendar) => envelope(actorId, calendar)),
    read: async ({ ownerId, actorId }, calendarId) =>
      envelope(actorId, calendarService().getCalendar(ownerId, calendarId)),

    operations: {
      [AVAILABILITY_OPERATIONS.busyTimes]: async ({ ownerId }, calendarId, request) => {
        requireMethod(request, 'GET');
        const range = rangeOf(request);
        calendarService().getCalendar(ownerId, calendarId);
        const events = calendarEventService().list(ownerId, range, { calendarId });
        return Response.json(busyTimes(events, range));
      },
      [AVAILABILITY_OPERATIONS.personalize]: async ({ ownerId, actorId }, calendarId, request) => {
        const { color } = await operationBody(CalendarPersonalizationSchema, request);
        calendarService().personalize(ownerId, calendarId, actorId, color);
        return done();
      },
    },
  };
}
