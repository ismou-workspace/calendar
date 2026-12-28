import {
  CALENDAR_OPERATIONS,
  CALENDAR_TYPE_ID,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import {
  APP_PROTOCOL_PATHS,
  type AppManifest,
  SECURITY_EVENT_CONTENT_TYPE,
  SECURITY_EVENTS,
} from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import { ADA, ada, createCalendarTest, grace } from './support/calendar-test-app';

describe('manifest', () => {
  it('provides calendars and events, and uses contacts', async () => {
    const test = createCalendarTest();
    const manifest = await test.json<AppManifest>(test.app.request(APP_PROTOCOL_PATHS.manifest));

    expect(manifest).toMatchObject({
      tint: 'coral',
      goKey: 'k',
      search: '/upcoming',
      opens: { 'web+event': '/new' },
      settings: { scopes: ['account'], place: 'apps' },
      commands: [{ id: 'new-event' }, { id: 'today' }, { id: 'quick-event' }],
    });
    expect(manifest.types.map((type) => type.id)).toEqual([
      CALENDAR_TYPE_ID,
      EVENT_TYPE_ID,
      'calendar.availability',
      'contacts.contact',
      'calendar.invitation',
      'mail.invitation',
    ]);
    expect(manifest.provides).toMatchObject({
      [CALENDAR_TYPE_ID]: {
        operations: expect.arrayContaining(Object.values(CALENDAR_OPERATIONS).slice(0, 3)),
      },
      [EVENT_TYPE_ID]: {
        // `notify` and `respond` come with invitations.
        operations: expect.arrayContaining(
          Object.values(EVENT_OPERATIONS).filter((name) => !['notify', 'respond'].includes(name)),
        ),
      },
    });
  });
});

describe('account deletion', () => {
  it('drops the calendars and events of the deleted account', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    await test.createEvent(ada, work.id);
    await test.createCalendar(grace, { name: 'Grace', color: 'coral' });

    const response = await test.app.request(APP_PROTOCOL_PATHS.events, {
      method: 'POST',
      headers: { 'content-type': SECURITY_EVENT_CONTENT_TYPE },
      body: await test.core.securityEvent(SECURITY_EVENTS.accountDeleted, ADA),
    });

    expect(response.status).toBe(202);
    expect(await test.calendars(ada)).toEqual([]);
    expect(await test.events(ada)).toEqual([]);
    expect(await test.calendars(grace)).toHaveLength(1);
  });
});
