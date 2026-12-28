import {
  AVAILABILITY_OPERATIONS,
  AVAILABILITY_TYPE_ID,
  type BusyTimes,
  CALENDAR_OPERATIONS,
  CALENDAR_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import {
  APP_PROTOCOL_PATHS,
  fillPath,
  type ProviderEntity,
  type ProviderEntityList,
} from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  ADA,
  ada,
  type CalendarTest,
  type Caller,
  createCalendarTest,
  GRACE,
  JUNE,
  MEETING,
} from './support/calendar-test-app';

const within = (calendarId: string): Caller => ({
  ownerId: ADA,
  actorId: GRACE,
  within: { type: AVAILABILITY_TYPE_ID, id: calendarId },
});

const at = (hour: number) => `2026-06-17T${String(hour).padStart(2, '0')}:00:00.000Z`;

async function busy(
  test: CalendarTest,
  caller: Caller,
  entityId: string,
  range: Record<string, string> = JUNE,
) {
  const token = await test.core.providerToken({
    ...caller,
    permission: `${AVAILABILITY_TYPE_ID}:read`,
  });
  const path = fillPath(APP_PROTOCOL_PATHS.providedOperation, {
    type: AVAILABILITY_TYPE_ID,
    entityId,
    operation: AVAILABILITY_OPERATIONS.busyTimes,
  });
  return test.app.request(`${path}?${new URLSearchParams(range)}`, {
    headers: { authorization: `Bearer ${token}` },
  });
}

const list = async (test: CalendarTest, caller: Caller) =>
  (await test.json<ProviderEntityList>(test.call(caller, AVAILABILITY_TYPE_ID, 'read', {})))
    .entities;

async function createBusyCalendar(test: CalendarTest) {
  const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
  for (const [start, end] of [
    [9, 10],
    [10, 11],
    [13, 15],
    [14, 16],
  ] as const) {
    await test.createEvent(ada, work.id, {
      ...MEETING,
      title: 'Secret',
      start: at(start),
      end: at(end),
    });
  }
  return work;
}

describe('a calendar’s busy times', () => {
  it('exist only through their share', async () => {
    const test = createCalendarTest();
    const work = await createBusyCalendar(test);

    expect(await list(test, ada)).toEqual([]);
    const shared = await list(test, within(work.id));
    expect(shared.map(({ data }) => data)).toEqual([{ name: 'Work', color: 'blue' }]);
    const own = await test.json<ProviderEntity>(
      test.call(ada, AVAILABILITY_TYPE_ID, 'read', { entityId: work.id }),
    );
    expect(own.id).toBe(work.id);
  });

  it('are merged blocks that say nothing of the events', async () => {
    const test = createCalendarTest();
    const work = await createBusyCalendar(test);

    const response = await busy(test, within(work.id), work.id);
    expect(await test.json<BusyTimes>(response)).toEqual({
      busy: [
        { start: at(9), end: at(11), allDay: false },
        { start: at(13), end: at(16), allDay: false },
      ],
    });
    const tooLong = { from: '2026-01-01T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z' };
    expect((await busy(test, ada, work.id, tooLong)).status).toBe(400);
  });

  it('change with the events, and go with the calendar', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    await test.core.clearChanges();
    await test.createEvent(ada, work.id);
    expect(await test.core.changes()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: AVAILABILITY_TYPE_ID, id: work.id, change: 'updated' }),
      ]),
    );

    await test.operate(ada, CALENDAR_TYPE_ID, 'write', work.id, CALENDAR_OPERATIONS.trash);
    expect((await busy(test, within(work.id), work.id)).status).toBe(409);
  });
});
