import type { ProviderCall } from '@ismou-workspace/app-server';
import { CALENDAR_TYPE_ID, CalendarEventInputSchema } from '@ismou-workspace/calendar-contracts';
import { describe, expect, it } from 'vitest';
import { createCalendarRepository } from '../src/modules/calendars/calendar.repository';
import { createCalendarService } from '../src/modules/calendars/calendar.service';
import { createCalendarEventProvider } from '../src/modules/events/calendar-event.providers';
import { createCalendarEventRepository } from '../src/modules/events/calendar-event.repository';
import { createCalendarEventService } from '../src/modules/events/calendar-event.service';
import { ADA, GRACE, MEETING, PUBLIC_URL } from './support/calendar-test-app';
import { createCalendarTestDatabase } from './support/calendar-test-database';

const call = (ownerId: string): ProviderCall => ({
  ownerId,
  actorId: ownerId,
  appId: 'calendar',
  within: undefined,
});

function createEvents() {
  const database = createCalendarTestDatabase();
  const calendarService = createCalendarService({
    calendars: createCalendarRepository(database),
    changes: { entity: async () => {} },
  });
  const calendarEventService = createCalendarEventService({
    events: createCalendarEventRepository(database),
    calendars: calendarService,
  });
  const provider = createCalendarEventProvider({
    appUrl: PUBLIC_URL,
    calendarEventService: () => calendarEventService,
  });
  return { calendarService, calendarEventService, provider };
}

describe('the events’ ancestors', () => {
  it('are their calendar, from the event’s own row', async () => {
    const { calendarService, calendarEventService, provider } = createEvents();
    const work = calendarService.create(ADA, { name: 'Work', color: 'blue' });
    const event = calendarEventService.create(
      ADA,
      work.id,
      CalendarEventInputSchema.parse(MEETING),
      { accountId: ADA, appId: 'calendar' },
    );

    expect(await provider.ancestors?.(call(ADA), event.id)).toEqual([
      { type: CALENDAR_TYPE_ID, id: work.id },
    ]);
    // Another owner's event is none.
    await expect(provider.ancestors?.(call(GRACE), event.id)).rejects.toThrow();
  });
});
