import {
  CALENDAR_OPERATIONS,
  CALENDAR_TYPE_ID,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import {
  APP_PROTOCOL_PATHS,
  EXPORT_CONTENT_TYPE,
  type TrashEmptied,
  type UsageAnswer,
} from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  ADA,
  ada,
  type CalendarTest,
  createCalendarTest,
  grace,
  MEETING,
} from './support/calendar-test-app';

async function accountData(test: CalendarTest, kind: 'usage' | 'export' | 'trash') {
  const routes = {
    usage: ['GET', APP_PROTOCOL_PATHS.usage],
    export: ['GET', APP_PROTOCOL_PATHS.export],
    trash: ['POST', APP_PROTOCOL_PATHS.emptyTrash],
  } as const;
  const [method, path] = routes[kind];
  const token = await test.core.accountDataToken({ accountId: ADA, kind });
  return test.app.request(path, { method, headers: { authorization: `Bearer ${token}` } });
}

describe('the account’s data', () => {
  it('is exported as one file per calendar, repeated names told apart', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const other = await test.createCalendar(ada, { name: 'Work', color: 'mint' });
    const gone = await test.createCalendar(ada, { name: 'Gone', color: 'mint' });
    await test.createCalendar(grace, { name: 'Theirs', color: 'mint' });
    await test.createEvent(ada, work.id);
    await test.createEvent(ada, other.id, { ...MEETING, title: 'Review' });
    await test.operate(ada, CALENDAR_TYPE_ID, 'write', gone.id, CALENDAR_OPERATIONS.trash);

    const response = await accountData(test, 'export');
    expect(response.headers.get('content-type')).toBe(EXPORT_CONTENT_TYPE);
    const tar = Buffer.from(await response.arrayBuffer()).toString('utf8');
    expect(tar).toContain('Work.ics');
    expect(tar).toContain('Work (2).ics');
    expect(tar).toContain('SUMMARY:Planning');
    expect(tar).toContain('SUMMARY:Review');
    expect(tar).not.toContain('Gone');
    expect(tar).not.toContain('Theirs');
  });

  it('tells what it weighs, and empties its trash', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const event = await test.createEvent(ada, work.id);
    const usage = () => test.json<UsageAnswer>(accountData(test, 'usage'));
    const before = await usage();
    expect(before).toMatchObject({ trashBytes: 0 });

    await test.operate(ada, EVENT_TYPE_ID, 'write', event.id, EVENT_OPERATIONS.trash);
    const trashed = await usage();
    expect(trashed.trashBytes).toBeGreaterThan(0);
    expect(trashed.bytes).toBeGreaterThan(trashed.trashBytes);

    const emptied = await test.json<TrashEmptied>(accountData(test, 'trash'));
    expect(emptied).toEqual({ items: 1, bytes: trashed.trashBytes });
    expect((await usage()).trashBytes).toBe(0);
  });
});

describe('a calendar exported as one file', () => {
  const FAR_PAST = {
    ...MEETING,
    title: 'Long ago',
    start: '2001-03-05T07:00:00.000Z',
    end: '2001-03-05T08:00:00.000Z',
  };
  const FAR_FUTURE = {
    ...MEETING,
    title: 'Someday',
    start: '2040-09-01T07:00:00.000Z',
    end: '2040-09-01T08:00:00.000Z',
  };

  it('holds every event of the calendar, whatever its date, series whole', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const other = await test.createCalendar(ada, { name: 'Other', color: 'mint' });
    await test.createEvent(ada, work.id, FAR_PAST);
    await test.createEvent(ada, work.id, FAR_FUTURE);
    await test.createEvent(ada, work.id, {
      ...MEETING,
      title: 'Daily',
      recurrence: { frequency: 'daily', end: { kind: 'count', count: 3 } },
    });
    await test.createEvent(ada, other.id, { ...MEETING, title: 'Elsewhere' });

    const response = await test.call(ada, CALENDAR_TYPE_ID, 'read', {
      entityId: work.id,
      operation: CALENDAR_OPERATIONS.export,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/calendar');
    const file = await response.text();
    expect(file).toContain('SUMMARY:Long ago');
    expect(file).toContain('SUMMARY:Someday');
    expect(file).toMatch(/RRULE:FREQ=DAILY;COUNT=3/);
    expect(file).not.toContain('Elsewhere');
  });

  it('leaves out what is in the trash', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const gone = await test.createEvent(ada, work.id, FAR_PAST);
    await test.operate(ada, EVENT_TYPE_ID, 'write', gone.id, EVENT_OPERATIONS.trash);

    const response = await test.call(ada, CALENDAR_TYPE_ID, 'read', {
      entityId: work.id,
      operation: CALENDAR_OPERATIONS.export,
    });
    expect(await response.text()).not.toContain('Long ago');
  });

  it('is asked with GET only', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const response = await test.call(
      ada,
      CALENDAR_TYPE_ID,
      'read',
      { entityId: work.id, operation: CALENDAR_OPERATIONS.export },
      { method: 'POST', body: {} },
    );
    expect(response.status).toBe(405);
  });
});
