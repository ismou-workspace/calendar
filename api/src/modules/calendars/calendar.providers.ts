import type { ProviderCall, ProviderInput, TypeProvider } from '@ismou-workspace/app-server';
import { CALENDAR_TYPE_ID, CalendarInputSchema } from '@ismou-workspace/calendar-contracts';
import type { ProviderEntity } from '@ismou-workspace/contracts';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';
import type { StoredCalendar } from './calendar.repository';
import type { CalendarService } from './calendar.service';

/** A body the core passed on, read with a type package's input schema: a 400 when invalid. */
export async function parseInput<Schema extends z.ZodType>(
  schema: Schema,
  input: ProviderInput | null,
): Promise<z.output<Schema>> {
  const parsed = schema.safeParse(input ? await input.json() : undefined);
  if (!parsed.success) {
    throw new HTTPException(400, { message: parsed.error.issues[0]?.message ?? 'Invalid input.' });
  }
  return parsed.data;
}

/** The calendar a call is limited to, when it acts through a share of one. */
export function sharedCalendarOf({ within }: ProviderCall): string | undefined {
  return within?.type === CALENDAR_TYPE_ID ? within.id : undefined;
}

export interface CalendarProviderOptions {
  /** The calendar app's public origin: its web client shows every calendar. */
  appUrl: string;
  /** Reached once requests come in: the service takes the platform's changes. */
  calendarService: () => CalendarService;
}

/** `calendar.calendar`, as the core reaches it: the owner's calendars. */
export function createCalendarProvider({
  appUrl,
  calendarService: service,
}: CalendarProviderOptions): TypeProvider {
  const url = `${appUrl}/`;
  const toEntity = (stored: StoredCalendar): ProviderEntity => ({
    id: stored.id,
    parentId: null,
    url,
    createdAt: stored.createdAt.toISOString(),
    updatedAt: stored.updatedAt.toISOString(),
    data: stored.calendar,
  });

  return {
    list: async (call) => {
      const calendars = service().list(call.ownerId);
      // A share of one event shows no calendar; a share of a calendar shows it alone.
      if (!call.within) return calendars.map(toEntity);
      const shared = sharedCalendarOf(call);
      return calendars.filter((calendar) => calendar.id === shared).map(toEntity);
    },
    read: async ({ ownerId }, calendarId) => toEntity(service().getCalendar(ownerId, calendarId)),
    create: async ({ ownerId }, _parentId, input) =>
      toEntity(service().create(ownerId, await parseInput(CalendarInputSchema, input))),
    update: async ({ ownerId }, calendarId, { input }) =>
      toEntity(service().update(ownerId, calendarId, await parseInput(CalendarInputSchema, input))),
    delete: async ({ ownerId }, calendarId) => service().delete(ownerId, calendarId),
  };
}
