import {
  CALENDAR_TYPE_ID,
  type CalendarEvent,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import { ENTITY_PARAMS, type ProviderEntity } from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  ADA,
  ada,
  type CalendarTest,
  createCalendarTest,
  GRACE,
  graceWithin,
  MEETING,
  titles,
} from './support/calendar-test-app';

const SECOND = '2026-06-18T07:00:00.000Z';
const data = (entity: ProviderEntity | undefined) => entity?.data as CalendarEvent;

/** A daily meeting of Ada's, in her calendar Work. */
async function createSeries(test: CalendarTest) {
  const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
  const series = await test.createEvent(ada, work.id, {
    ...MEETING,
    recurrence: { frequency: 'daily', end: { kind: 'count', count: 3 } },
  });
  const operate = (operation: string, body?: unknown, id = series.id) =>
    test.operate(ada, EVENT_TYPE_ID, 'write', id, operation, body);
  const detach = (start = SECOND) =>
    test.json<ProviderEntity>(
      operate(EVENT_OPERATIONS.updateOccurrence, {
        start,
        event: {
          ...MEETING,
          title: 'Moved',
          start: '2026-06-18T12:00:00.000Z',
          end: '2026-06-18T13:00:00.000Z',
        },
      }),
    );
  const update = (input: object) =>
    test.json<ProviderEntity>(
      test.call(
        ada,
        EVENT_TYPE_ID,
        'write',
        { entityId: series.id },
        {
          method: 'PATCH',
          body: { ...MEETING, recurrence: data(series).recurrence, ...input },
        },
      ),
    );
  return { work, series, operate, detach, update };
}

describe('one occurrence of a series', () => {
  it('is changed alone, then put back', async () => {
    const test = createCalendarTest();
    const { work, series, operate, detach } = await createSeries(test);

    const made = await detach();
    expect(data(made)).toMatchObject({
      title: 'Moved',
      recurrence: null,
      series: { id: series.id, start: SECOND },
    });
    expect(made.parentId).toBe(work.id);
    const listed = await test.events(ada);
    expect(titles(listed)).toEqual(['Planning', 'Moved']);
    expect(data(listed[0])).toMatchObject({
      exceptions: [SECOND],
      occurrences: ['2026-06-17T07:00:00.000Z', '2026-06-19T07:00:00.000Z'],
    });
    // It is no occurrence of the series any more.
    expect((await operate(EVENT_OPERATIONS.deleteOccurrence, { start: SECOND })).status).toBe(400);

    expect((await operate(EVENT_OPERATIONS.restoreOccurrence, { start: SECOND })).status).toBe(204);
    const restored = await test.events(ada);
    expect(titles(restored)).toEqual(['Planning']);
    expect(data(restored[0]).exceptions).toEqual([]);
    expect((await operate(EVENT_OPERATIONS.restoreOccurrence, { start: SECOND })).status).toBe(400);
  });

  it('stays with a series whose text changes, and goes with one that is retimed', async () => {
    const test = createCalendarTest();
    const { detach, update } = await createSeries(test);
    await detach();

    await update({ title: 'Renamed' });
    expect(titles(await test.events(ada))).toEqual(['Renamed', 'Moved']);

    const retimed = await update({
      start: '2026-06-17T08:00:00.000Z',
      end: '2026-06-17T09:00:00.000Z',
    });
    expect(data(retimed).exceptions).toEqual([]);
    expect(titles(await test.events(ada))).toEqual(['Planning']);
  });

  it('moves, is trashed and comes back with its series', async () => {
    const test = createCalendarTest();
    const { series, operate, detach } = await createSeries(test);
    const home = await test.createCalendar(ada, { name: 'Home', color: 'mint' });
    const made = await detach();

    const moved = await test.call(
      ada,
      EVENT_TYPE_ID,
      'write',
      { entityId: series.id },
      { method: 'PATCH', query: { [ENTITY_PARAMS.parent]: home.id } },
    );
    expect(moved.status).toBe(200);
    expect((await test.events(ada)).map(({ parentId }) => parentId)).toEqual([home.id, home.id]);

    expect((await operate(EVENT_OPERATIONS.trash)).status).toBe(204);
    expect(await test.events(ada)).toEqual([]);
    const read = await test.call(ada, EVENT_TYPE_ID, 'read', { entityId: made.id });
    expect(read.status).toBe(409);
    expect((await operate(EVENT_OPERATIONS.restore)).status).toBe(204);
    expect(titles(await test.events(ada))).toEqual(['Planning', 'Moved']);
  });

  it('is shared with its series', async () => {
    const test = createCalendarTest();
    const { series, detach } = await createSeries(test);
    const made = await detach();
    const within = { ownerId: ADA, actorId: GRACE, within: { type: EVENT_TYPE_ID, id: series.id } };

    expect(titles(await test.events(within))).toEqual(['Planning', 'Moved']);
    const read = await test.call(within, EVENT_TYPE_ID, 'read', { entityId: made.id });
    expect(read.status).toBe(200);
  });
});

describe('the events with some people', () => {
  it('match addresses whatever their case, the next first then the latest', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const create = (title: string, year: string, address = 'mara@example.com') =>
      test.createEvent(ada, work.id, {
        ...MEETING,
        title,
        start: `${year}-06-17T07:00:00.000Z`,
        end: `${year}-06-17T08:00:00.000Z`,
        guests: [{ name: 'Mara', address }],
      });
    await create('Older', '2001');
    await create('Far', '2099', 'MARA@example.com');
    await create('Recent', '2002');
    await create('Near', '2098');
    await create('Someone else', '2097', 'kofi@example.com');

    const found = await test.events(ada, { with: 'Mara@Example.com' });
    expect(titles(found)).toEqual(['Near', 'Far', 'Recent', 'Older']);
  });
});

describe('the reader’s reminder', () => {
  it('follows their settings until they choose, and a sharee has none', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const event = await test.createEvent(ada, work.id);
    const reminder = async (caller: typeof ada) => data((await test.events(caller))[0]).reminder;
    const remind = (caller: typeof ada, value: string | null) =>
      test.operate(caller, EVENT_TYPE_ID, 'read', event.id, EVENT_OPERATIONS.remind, {
        reminder: value,
      });
    const sharee = graceWithin(work.id);
    expect(await reminder(ada)).toBe('1-hour');
    expect(await reminder(sharee)).toBe('none');
    await test.core.clearChanges();

    expect((await remind(sharee, '10-minutes')).status).toBe(204);
    expect(await reminder(sharee)).toBe('10-minutes');
    expect(await reminder(ada)).toBe('1-hour');
    expect(await test.core.changes()).toEqual([
      expect.objectContaining({
        type: EVENT_TYPE_ID,
        id: event.id,
        change: 'updated',
        ancestors: [{ type: CALENDAR_TYPE_ID, id: work.id }],
      }),
    ]);

    await remind(sharee, null);
    expect(await reminder(sharee)).toBe('none');
  });
});
