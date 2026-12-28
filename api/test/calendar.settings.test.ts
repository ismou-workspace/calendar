import { checkSettings } from '@ismou-workspace/app-server/testing';
import { CALENDAR_API_PATHS } from '@ismou-workspace/calendar-contracts/api';
import {
  APP_PROTOCOL_PATHS,
  fillPath,
  SETTINGS_PARAMS,
  SETTINGS_VOCABULARY,
  type SettingsOverview,
  type SettingsPage,
} from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import { createCalendarSettings } from '../src/modules/settings/calendar.settings';
import { ADA, ada, type CalendarTest, createCalendarTest } from './support/calendar-test-app';

const address = (route: string, params: Record<string, string>, locale: string) =>
  `${fillPath(route, { scope: 'account', ...params })}?${SETTINGS_PARAMS.locale}=${locale}&${SETTINGS_PARAMS.vocabulary}=${SETTINGS_VOCABULARY}`;

async function headers(test: CalendarTest) {
  return {
    authorization: `Bearer ${await test.core.settingsToken({ accountId: ADA, scope: 'account' })}`,
  };
}

const page = async (test: CalendarTest, locale = 'en') =>
  test.json<SettingsPage>(
    test.app.request(address(APP_PROTOCOL_PATHS.settingsPage, { page: 'main' }, locale), {
      headers: await headers(test),
    }),
  );

const overview = async (test: CalendarTest, locale: string) =>
  test.json<SettingsOverview>(
    test.app.request(address(APP_PROTOCOL_PATHS.settingsOverview, {}, locale), {
      headers: await headers(test),
    }),
  );

async function change(test: CalendarTest, values: Record<string, unknown>) {
  return test.app.request(address(APP_PROTOCOL_PATHS.settingsPage, { page: 'main' }, 'en'), {
    method: 'PATCH',
    headers: { ...(await headers(test)), 'content-type': 'application/json' },
    body: JSON.stringify({ values }),
  });
}

describe('calendar settings', () => {
  it('saves each field', async () => {
    const test = createCalendarTest();
    for (const [field, value] of [
      ['week-start', 'sunday'],
      ['event-length', '30'],
      ['birthdays', false],
      ['reminder', 'evening-before'],
      ['time-zone', 'Europe/Paris'],
    ] as const) {
      expect((await change(test, { [field]: value })).status, field).toBe(200);
    }
    const preferences = async () =>
      (await test.send(test.signIn(ADA), 'GET', CALENDAR_API_PATHS.preferences)).json();
    expect(await preferences()).toMatchObject({
      weekStart: 'sunday',
      eventLength: 30,
      birthdays: false,
      reminder: 'evening-before',
      timeZone: 'Europe/Paris',
    });

    expect((await change(test, { 'time-zone': 'device' })).status).toBe(200);
    expect(await preferences()).toMatchObject({ timeZone: null });
    expect((await change(test, { 'time-zone': 'Nowhere/Here' })).status).toBe(422);
  });

  it('show the calendars’ count and a summary in both languages', async () => {
    const test = createCalendarTest();
    await test.createCalendar(ada, { name: 'Work', color: 'blue' });

    expect(JSON.stringify((await page(test)).blocks)).toContain('1 calendar"');
    expect((await overview(test, 'en')).summary).toBe(
      'Week starts on Monday, reminder: 1 hour before',
    );
    expect((await overview(test, 'fr')).summary).toBe(
      'La semaine commence le lundi, rappel : 1 heure avant',
    );
  });

  it('offer nothing no code answers for, in either language', async () => {
    const definition = createCalendarSettings({
      preferences: {
        get: () => ({
          weekStart: 'monday',
          eventLength: 60,
          birthdays: true,
          reminder: '1-hour',
          timeZone: null,
        }),
      },
      calendars: { list: () => [] },
    } as unknown as Parameters<typeof createCalendarSettings>[0]);
    for (const locale of ['en', 'fr'] as const) {
      const call = { accountId: ADA, locale, of: undefined, vocabulary: SETTINGS_VOCABULARY };
      await expect(checkSettings(definition, call)).resolves.toHaveLength(1);
    }
  });
});
