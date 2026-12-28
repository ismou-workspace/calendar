import {
  AVAILABILITY_TYPE_ID,
  CALENDAR_TYPE_ID,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import { ENTITY_PARAMS, type ProviderEntity } from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  ADA,
  ada,
  type CalendarTest,
  type Caller,
  createCalendarTest,
  GRACE,
  graceWithin,
  MEETING,
  titles,
} from './support/calendar-test-app';

describe('a calendar shared with another account', () => {
  it('shows only that calendar and its events', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const home = await test.createCalendar(ada, { name: 'Home', color: 'mint' });
    await test.createEvent(ada, work.id, { ...MEETING, title: 'Planning' });
    const dinner = await test.createEvent(ada, home.id, { ...MEETING, title: 'Dinner' });

    expect(await test.calendars(graceWithin(work.id))).toEqual([work]);
    expect(titles(await test.events(graceWithin(work.id)))).toEqual(['Planning']);
    const outside = await test.call(graceWithin(work.id), EVENT_TYPE_ID, 'read', {
      entityId: dinner.id,
    });
    expect(outside.status).toBe(404);
  });

  it('takes events in it, never elsewhere', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const home = await test.createCalendar(ada, { name: 'Home', color: 'mint' });
    const planning = await test.createEvent(ada, work.id);

    await test.createEvent(graceWithin(work.id), work.id, { ...MEETING, title: 'Review' });
    const inHome = await test.call(
      graceWithin(work.id),
      EVENT_TYPE_ID,
      'write',
      {},
      {
        method: 'POST',
        query: { [ENTITY_PARAMS.parent]: home.id },
        body: MEETING,
      },
    );
    expect(inHome.status).toBe(404);
    const moved = await test.call(
      graceWithin(work.id),
      EVENT_TYPE_ID,
      'write',
      {
        entityId: planning.id,
      },
      { method: 'PATCH', query: { [ENTITY_PARAMS.parent]: home.id } },
    );
    expect(moved.status).toBe(404);
    const calendar = await test.call(
      graceWithin(work.id),
      CALENDAR_TYPE_ID,
      'write',
      {},
      {
        method: 'POST',
        body: { name: 'Mine', color: 'coral' },
      },
    );
    expect(calendar.status).toBe(404);
    expect(titles(await test.events(ada)).sort()).toEqual(['Planning', 'Review']);
  });

  it('lets the account read events of the calendar and lose their occurrences', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const standup = await test.createEvent(ada, work.id, {
      ...MEETING,
      recurrence: { frequency: 'daily' },
    });
    const caller = graceWithin(work.id);

    const read = await test.json<ProviderEntity>(
      test.call(caller, EVENT_TYPE_ID, 'read', { entityId: standup.id }),
    );
    expect(read.id).toBe(standup.id);
    const removed = await test.call(
      caller,
      EVENT_TYPE_ID,
      'write',
      { entityId: standup.id, operation: EVENT_OPERATIONS.deleteOccurrence },
      { method: 'POST', body: { start: '2026-06-18T07:00:00.000Z' } },
    );
    expect(removed.status).toBe(204);
    expect(titles(await test.events(caller))).toEqual(['Planning']);
  });

  it('an event shared alone shows without its calendar', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const planning = await test.createEvent(ada, work.id);
    await test.createEvent(ada, work.id, { ...MEETING, title: 'Other' });
    const within: Caller = {
      ownerId: ADA,
      actorId: GRACE,
      within: { type: EVENT_TYPE_ID, id: planning.id },
    };

    expect(await test.calendars(within)).toEqual([]);
    const listed = await test.events(within);
    expect(listed.map(({ id }) => id)).toEqual([planning.id]);
  });
});

describe('live updates', () => {
  const entity = (
    type: string,
    id: string | null,
    change: string,
    ancestors: { type: string; id: string }[] = [],
  ) => ({ kind: 'entity', type, ownerId: ADA, id, change, ancestors });
  /** But the busy times, which follow every change (see the availability's tests). */
  const reported = async (test: CalendarTest) =>
    (await test.core.changes()).filter(
      (change) => !('type' in change) || change.type !== AVAILABILITY_TYPE_ID,
    );
  const inCalendar = (calendarId: string) => [{ type: CALENDAR_TYPE_ID, id: calendarId }];

  it('report an event’s changes within its calendar', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const home = await test.createCalendar(ada, { name: 'Home', color: 'mint' });
    await test.core.clearChanges();
    const standup = await test.createEvent(ada, work.id, {
      ...MEETING,
      recurrence: { frequency: 'daily' },
    });
    expect(await reported(test)).toEqual([
      entity(EVENT_TYPE_ID, standup.id, 'created', inCalendar(work.id)),
    ]);
    await test.core.clearChanges();

    const removed = await test.call(
      ada,
      EVENT_TYPE_ID,
      'write',
      { entityId: standup.id, operation: EVENT_OPERATIONS.deleteOccurrence },
      { method: 'POST', body: { start: '2026-06-18T07:00:00.000Z' } },
    );
    expect(removed.status).toBe(204);
    // The occurrence removed: the event changed, its calendar read from its own row.
    expect(await reported(test)).toEqual([
      entity(EVENT_TYPE_ID, standup.id, 'updated', inCalendar(work.id)),
    ]);
    await test.core.clearChanges();

    const moved = await test.call(
      ada,
      EVENT_TYPE_ID,
      'write',
      { entityId: standup.id },
      { method: 'PATCH', query: { [ENTITY_PARAMS.parent]: home.id } },
    );
    expect(moved.status).toBe(200);
    // Where it lands, and where it left.
    expect(await reported(test)).toEqual([
      entity(EVENT_TYPE_ID, standup.id, 'updated', inCalendar(home.id)),
      entity(EVENT_TYPE_ID, standup.id, 'updated', inCalendar(work.id)),
    ]);
  });

  it('report the events a deleted calendar took with it, all at once', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    await test.createEvent(ada, work.id);
    await test.createEvent(ada, work.id, { ...MEETING, title: 'Review' });
    await test.core.clearChanges();

    const deleted = await test.call(
      ada,
      CALENDAR_TYPE_ID,
      'write',
      { entityId: work.id },
      { method: 'DELETE' },
    );

    expect(deleted.status).toBe(204);
    expect(await reported(test)).toEqual(
      expect.arrayContaining([
        entity(CALENDAR_TYPE_ID, work.id, 'deleted'),
        entity(EVENT_TYPE_ID, null, 'deleted', inCalendar(work.id)),
      ]),
    );
    expect(await reported(test)).toHaveLength(2);
  });
});
