import {
  CALENDAR_OPERATIONS,
  CALENDAR_TYPE_ID,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import { describe, expect, it } from 'vitest';
import { ada, createCalendarTest } from './support/calendar-test-app';

const HOUR_MS = 60 * 60 * 1000;
const after = (hours: number) => new Date(Date.now() + hours * HOUR_MS);

describe('the purge', () => {
  it('keeps what was trashed for a day, then deletes it and tells the pages', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const home = await test.createCalendar(ada, { name: 'Home', color: 'mint' });
    const event = await test.createEvent(ada, work.id);
    await test.createEvent(ada, home.id);
    await test.operate(ada, EVENT_TYPE_ID, 'write', event.id, EVENT_OPERATIONS.trash);
    await test.operate(ada, CALENDAR_TYPE_ID, 'write', home.id, CALENDAR_OPERATIONS.trash);
    const status = async (type: string, entityId: string) =>
      (await test.call(ada, type, 'read', { entityId })).status;
    await test.core.clearChanges();

    test.app.purge(after(23));
    expect(await status(EVENT_TYPE_ID, event.id)).toBe(409);
    expect(await status(CALENDAR_TYPE_ID, home.id)).toBe(409);
    expect(await test.core.changes()).toEqual([]);

    test.app.purge(after(25));
    expect(await status(EVENT_TYPE_ID, event.id)).toBe(410);
    expect(await status(CALENDAR_TYPE_ID, home.id)).toBe(410);
    for (const [type, id] of [
      [EVENT_TYPE_ID, event.id],
      [CALENDAR_TYPE_ID, home.id],
    ]) {
      expect(await test.core.changes()).toContainEqual(
        expect.objectContaining({ type, id, change: 'deleted' }),
      );
    }
    expect((await test.calendars(ada)).map(({ id }) => id)).toEqual([work.id]);
  });
});
