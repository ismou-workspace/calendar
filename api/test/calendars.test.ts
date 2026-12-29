import {
  CALENDAR_OPERATIONS,
  CALENDAR_TYPE_ID,
  type CalendarEvent,
  EVENT_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import type { ProviderEntity } from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  ada,
  type Caller,
  createCalendarTest,
  grace,
  graceWithin,
  PUBLIC_URL,
} from './support/calendar-test-app';

describe('calendars', () => {
  it('belong to their owner only', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });

    expect(work).toMatchObject({
      parentId: null,
      url: `${PUBLIC_URL}/calendars`,
      data: { name: 'Work', color: 'blue', invites: 'ask' },
    });
    expect(await test.calendars(ada)).toEqual([work]);
    expect(await test.calendars(grace)).toEqual([]);
    const read = await test.call(grace, CALENDAR_TYPE_ID, 'read', { entityId: work.id });
    // For Grace, the owner the token names, it is no calendar: gone, as far as she goes.
    expect(read.status).toBe(410);
  });

  it('are listed in the order they were made, not by name', async () => {
    const test = createCalendarTest();
    const family = await test.createCalendar(ada, { name: 'Family', color: 'coral' });
    const garden = await test.createCalendar(ada, { name: 'Allotment', color: 'mint' });

    expect((await test.calendars(ada)).map((one) => one.id)).toEqual([family.id, garden.id]);
  });

  it('are renamed and deleted with their events', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    await test.createEvent(ada, work.id);

    const renamed = await test.json<ProviderEntity>(
      test.call(
        ada,
        CALENDAR_TYPE_ID,
        'write',
        { entityId: work.id },
        {
          method: 'PATCH',
          body: { name: 'Office', color: 'mint' },
        },
      ),
    );
    expect(renamed.data).toMatchObject({ name: 'Office', color: 'mint' });

    const deleted = await test.call(
      ada,
      CALENDAR_TYPE_ID,
      'write',
      { entityId: work.id },
      {
        method: 'DELETE',
      },
    );
    expect(deleted.status).toBe(204);
    expect(await test.calendars(ada)).toEqual([]);
    expect(await test.events(ada)).toEqual([]);
  });

  it('refuses an invalid calendar', async () => {
    const test = createCalendarTest();
    const response = await test.call(
      ada,
      CALENDAR_TYPE_ID,
      'write',
      {},
      {
        method: 'POST',
        body: { name: ' ', color: 'blue' },
      },
    );
    expect(response.status).toBe(400);
  });

  it('take the colour each reader chooses, the sharee never changing the owner’s', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const event = await test.createEvent(ada, work.id);
    const color = async (caller: Caller) => {
      const [calendar] = await test.calendars(caller);
      const [listed] = await test.events(caller);
      return {
        calendar: (calendar?.data as CalendarEvent | undefined)?.color,
        event: (listed?.data as CalendarEvent | undefined)?.color,
      };
    };
    const personalize = (caller: Caller, chosen: string | null) =>
      test.operate(caller, CALENDAR_TYPE_ID, 'read', work.id, CALENDAR_OPERATIONS.personalize, {
        color: chosen,
      });

    expect((await personalize(graceWithin(work.id), 'coral')).status).toBe(204);
    expect(await color(graceWithin(work.id))).toEqual({ calendar: 'coral', event: 'coral' });
    expect(await color(ada)).toEqual({ calendar: 'blue', event: 'blue' });

    // A sharee's update renames, and keeps the colour to themselves.
    await test.json(
      test.call(
        graceWithin(work.id),
        CALENDAR_TYPE_ID,
        'write',
        { entityId: work.id },
        { method: 'PATCH', body: { name: 'Office', color: 'mint' } },
      ),
    );
    expect(await color(graceWithin(work.id))).toEqual({ calendar: 'mint', event: 'mint' });
    expect(await color(ada)).toEqual({ calendar: 'blue', event: 'blue' });

    expect((await personalize(graceWithin(work.id), null)).status).toBe(204);
    expect(await color(graceWithin(work.id))).toEqual({ calendar: 'blue', event: 'blue' });
    expect(event.parentId).toBe(work.id);
  });

  it('leave every list when trashed, answer 409 and come back', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const event = await test.createEvent(ada, work.id);
    const operate = (operation: string) =>
      test.operate(ada, CALENDAR_TYPE_ID, 'write', work.id, operation);
    await test.core.clearChanges();

    expect((await operate(CALENDAR_OPERATIONS.trash)).status).toBe(204);
    expect(await test.calendars(ada)).toEqual([]);
    expect(await test.events(ada)).toEqual([]);
    for (const [type, id] of [
      [CALENDAR_TYPE_ID, work.id],
      [EVENT_TYPE_ID, event.id],
    ] as const) {
      const read = await test.call(ada, type, 'read', { entityId: id });
      expect(read.status).toBe(409);
    }
    expect(await test.core.changes()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: CALENDAR_TYPE_ID, id: work.id, change: 'updated' }),
        expect.objectContaining({ type: EVENT_TYPE_ID, id: null, change: 'deleted' }),
      ]),
    );

    expect((await operate(CALENDAR_OPERATIONS.restore)).status).toBe(204);
    expect((await test.calendars(ada)).map(({ id }) => id)).toEqual([work.id]);
    expect((await test.events(ada)).map(({ id }) => id)).toEqual([event.id]);
  });
});
