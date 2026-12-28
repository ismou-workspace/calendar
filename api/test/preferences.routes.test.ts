import { CALENDAR_TYPE_ID } from '@ismou-workspace/calendar-contracts';
import { CALENDAR_API_PATHS, CALENDAR_TOPICS } from '@ismou-workspace/calendar-contracts/api';
import { describe, expect, it } from 'vitest';
import { ADA, createCalendarTest, GRACE } from './support/calendar-test-app';

const DEFAULTS = {
  weekStart: 'monday',
  eventLength: 60,
  birthdays: true,
  birthdaysColor: 'butter',
  reminder: '1-hour',
  timeZone: null,
  hidden: [],
};

describe('the preferences', () => {
  it('start at their defaults and change field by field, for one account', async () => {
    const test = createCalendarTest();
    const ada = test.signIn(ADA);
    const grace = test.signIn(GRACE);
    const get = async (headers: Record<string, string>) =>
      (await test.send(headers, 'GET', CALENDAR_API_PATHS.preferences)).json();
    const patch = async (body: unknown) =>
      test.send(ada, 'PATCH', CALENDAR_API_PATHS.preferences, body);

    expect(await get(ada)).toEqual(DEFAULTS);
    await test.core.clearChanges();

    const hidden = [{ type: CALENDAR_TYPE_ID, providerId: 'calendar', ownerId: GRACE, id: '7' }];
    expect((await patch({ birthdays: false, hidden })).status).toBe(200);
    expect(await get(ada)).toEqual({ ...DEFAULTS, birthdays: false, hidden });
    expect(await get(grace)).toEqual(DEFAULTS);
    expect(await test.core.changes()).toEqual([
      expect.objectContaining({ topic: CALENDAR_TOPICS.preferences }),
    ]);
    await test.core.clearChanges();

    // What the page says of its device changes nothing anyone shows.
    expect((await patch({ deviceTimeZone: 'Europe/Paris', language: 'fr' })).status).toBe(200);
    expect(await test.core.changes()).toEqual([]);
    expect((await patch({ deviceTimeZone: 'Nowhere/Here' })).status).toBe(400);
  });

  it('need a session that reads calendars', async () => {
    const test = createCalendarTest();
    expect((await test.app.request(CALENDAR_API_PATHS.preferences)).status).toBe(401);
    const response = await test.send(test.signIn(ADA, []), 'GET', CALENDAR_API_PATHS.preferences);
    expect(response.status).toBe(403);
  });
});
