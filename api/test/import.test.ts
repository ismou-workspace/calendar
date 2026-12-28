import {
  CALENDAR_OPERATIONS,
  CALENDAR_TYPE_ID,
  type CalendarEvent,
  type ImportResult,
} from '@ismou-workspace/calendar-contracts';
import { APP_PROTOCOL_PATHS, fillPath } from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import { ADA, ada, createCalendarTest, MEETING, titles } from './support/calendar-test-app';

const file = (...events: string[][]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flat(), 'END:VCALENDAR', ''].join('\r\n');

const vevent = (uid: string, ...lines: string[]) => [
  'BEGIN:VEVENT',
  `UID:${uid}`,
  ...lines,
  'END:VEVENT',
];

/** As Google exports: a series with a changed occurrence, and an invitation received. */
const EXPORTED = file(
  vevent(
    's@google.com',
    'DTSTART;TZID=Europe/Paris:20260601T090000',
    'DTEND;TZID=Europe/Paris:20260601T100000',
    'RRULE:FREQ=WEEKLY;COUNT=3',
    'DTSTAMP:20260101T000000Z',
    'SUMMARY:Standup',
  ),
  vevent(
    's@google.com',
    'RECURRENCE-ID;TZID=Europe/Paris:20260608T090000',
    'DTSTART;TZID=Europe/Paris:20260608T110000',
    'DTEND;TZID=Europe/Paris:20260608T120000',
    'DTSTAMP:20260101T000000Z',
    'SUMMARY:Standup, later',
  ),
  vevent(
    'i@example.net',
    'DTSTART:20260610T090000Z',
    'DTSTAMP:20260101T000000Z',
    'ORGANIZER;CN=Boss:mailto:boss@example.net',
    `ATTENDEE;PARTSTAT=ACCEPTED:mailto:${ADA}@example.com`,
    'SUMMARY:Review',
  ),
  vevent('r@example.net', 'DTSTART:20260612T090000Z', 'RRULE:FREQ=HOURLY', 'SUMMARY:Ping'),
  vevent('bad', 'DTSTART:18000101T000000Z'),
);

async function setup() {
  const test = createCalendarTest();
  // Signed in once: the app knows the person's address.
  test.signIn(ADA);
  const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
  const upload = async (text: string) => {
    const form = new FormData();
    form.set('file', new File([text], 'events.ics', { type: 'text/calendar' }));
    const path = fillPath(APP_PROTOCOL_PATHS.providedOperation, {
      type: CALENDAR_TYPE_ID,
      entityId: work.id,
      operation: CALENDAR_OPERATIONS.import,
    });
    const token = await test.core.providerToken({
      ...ada,
      permission: `${CALENDAR_TYPE_ID}:write`,
    });
    return test.app.request(path, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: form,
    });
  };
  const listed = async () => (await test.events(ada)).map((entity) => entity.data as CalendarEvent);
  return { test, work, upload, listed };
}

describe('importing a file', () => {
  it('adds once, replaces what is newer, and tells nobody', async () => {
    const { test, upload, listed } = await setup();
    const first = await test.json<ImportResult>(upload(EXPORTED));
    expect(first).toMatchObject({ added: 3, updated: 0, skipped: 1, simplified: 1 });
    const events = await listed();
    expect(events.map(({ title }) => title).sort()).toEqual([
      'Ping',
      'Review',
      'Standup',
      'Standup, later',
    ]);
    expect(events.find(({ title }) => title === 'Review')).toMatchObject({
      organizer: { address: 'boss@example.net' },
      answer: 'accepted',
      untold: false,
    });
    expect(events.every(({ untold }) => !untold)).toBe(true);

    expect(await test.json<ImportResult>(upload(EXPORTED))).toMatchObject({
      added: 0,
      updated: 0,
    });
    const newer = EXPORTED.replace('DTSTAMP:20260101', 'DTSTAMP:20260201').replace(
      'SUMMARY:Standup\r\n',
      'SUMMARY:Daily\r\n',
    );
    expect(await test.json<ImportResult>(upload(newer))).toMatchObject({ added: 0, updated: 1 });
    expect((await listed()).map(({ title }) => title)).toContain('Daily');
    await test.app.send();
  });

  it('is undone, what was there before staying', async () => {
    const { test, work, upload } = await setup();
    await test.createEvent(ada, work.id, MEETING);
    const { batch } = await test.json<ImportResult>(upload(EXPORTED));
    const undone = await test.operate(
      ada,
      CALENDAR_TYPE_ID,
      'write',
      work.id,
      CALENDAR_OPERATIONS.undoImport,
      { batch },
    );
    expect(undone.status).toBe(204);
    expect(titles(await test.events(ada))).toEqual(['Planning']);
    // And comes back.
    expect(await test.json<ImportResult>(upload(EXPORTED))).toMatchObject({ added: 3 });
  });

  it('refuses what is no calendar, or too large', async () => {
    const { upload } = await setup();
    expect((await upload('hello')).status).toBe(400);
    expect((await upload(`BEGIN:VCALENDAR\r\nX:${'a'.repeat(6 * 1024 * 1024)}`)).status).toBe(413);
  });
});
