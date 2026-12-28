import { type CalendarEvent, EVENT_TYPE_ID } from '@ismou-workspace/calendar-contracts';
import {
  APP_PROTOCOL_PATHS,
  fillPath,
  type ToolResult,
  type ToolUndo,
} from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  ADA,
  ada,
  type CalendarTest,
  createCalendarTest,
  MEETING,
  titles,
} from './support/calendar-test-app';

const SECOND = '2026-06-18T07:00:00.000Z';
const GUESTS = [{ name: 'Mara', address: 'Mara@Example.com' }];
const TIMES = {
  start: '2026-06-17T12:00:00.000Z',
  end: '2026-06-17T13:00:00.000Z',
  timeZone: 'Europe/Paris',
};
const DAILY = { frequency: 'daily', end: { kind: 'count', count: 3 } };

/** A call of a tool as the core makes it. */
async function call(
  test: CalendarTest,
  { tool, ...body }: ToolUndo,
  confirmed?: boolean,
): Promise<Response> {
  const token = await test.core.providerToken({
    ownerId: ADA,
    permission: `${EVENT_TYPE_ID}:write`,
  });
  return test.app.request(
    fillPath(APP_PROTOCOL_PATHS.providedTool, { type: EVENT_TYPE_ID, tool }),
    {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, ...(confirmed && { confirmed }) }),
    },
  );
}

const run = async (test: CalendarTest, tool: ToolUndo, confirmed?: boolean) =>
  test.json<ToolResult>(call(test, tool, confirmed));

async function needs(response: Response) {
  expect(response.status).toBe(409);
  return ((await response.json()) as { error: { needs: string } }).error.needs;
}

const data = (result: ToolResult) => result.entity?.data as CalendarEvent;

async function createCalendar(test: CalendarTest) {
  return test.createCalendar(ada, { name: 'Work', color: 'blue' });
}

describe('the tools of events', () => {
  it('schedule an event, in the calendar given or else the first one, and take it back', async () => {
    const test = createCalendarTest();
    const input = { title: 'Lunch', ...TIMES, notes: 'Bring cash' };
    expect((await call(test, { tool: 'schedule', input })).status).toBe(422);
    const work = await createCalendar(test);
    await test.createCalendar(ada, { name: 'Alpha', color: 'mint' });

    const added = await run(test, { tool: 'schedule', input });
    expect(added.entity?.parentId).toBe(work.id);
    expect(data(added)).toMatchObject({ title: 'Lunch', description: 'Bring cash' });
    expect(added.undo).toEqual({ tool: 'cancel', entity: added.entity?.id, input: {} });

    const removed = await run(test, added.undo as ToolUndo);
    expect(removed.entity).toBeUndefined();
    expect(await test.events(ada)).toEqual([]);
    await run(test, removed.undo as ToolUndo);
    expect(titles(await test.events(ada))).toEqual(['Lunch']);
  });

  it('ask before anything reaches guests', async () => {
    const test = createCalendarTest();
    await createCalendar(test);
    const schedule = { tool: 'schedule', input: { title: 'Call', ...TIMES, guests: GUESTS } };
    expect(await needs(await call(test, schedule))).toBe('invite');
    expect(await test.events(ada)).toEqual([]);
    const added = await run(test, schedule, true);
    const entity = added.entity?.id as string;
    expect(data(added).guests).toMatchObject([{ name: 'Mara', address: 'mara@example.com' }]);

    const reaching: ToolUndo[] = [
      { tool: 'reschedule', entity, input: TIMES },
      { tool: 'edit', entity, input: { guests: [] } },
      { tool: 'cancel', entity, input: {} },
    ];
    for (const tool of reaching) {
      expect(await needs(await call(test, tool)), tool.tool).toBe('invite');
    }
    // Its guests unchanged, a change of text reaches nobody.
    await run(test, { tool: 'edit', entity, input: { title: 'Phone call', guests: GUESTS } });
    expect(titles(await test.events(ada))).toEqual(['Phone call']);
  });

  it('move and change an event, each with its way back', async () => {
    const test = createCalendarTest();
    const work = await createCalendar(test);
    const { id: entity } = await test.createEvent(ada, work.id);

    const moved = await run(test, { tool: 'reschedule', entity, input: TIMES });
    expect(data(moved)).toMatchObject({ start: TIMES.start, title: 'Planning' });
    const back = await run(test, moved.undo as ToolUndo);
    expect(data(back)).toMatchObject({ start: MEETING.start, end: MEETING.end });

    const edited = await run(test, {
      tool: 'edit',
      entity,
      input: { title: 'Poker', location: 'Room 2', notes: 'Cards' },
    });
    expect(data(edited)).toMatchObject({ location: 'Room 2', description: 'Cards' });
    const undone = await run(test, edited.undo as ToolUndo);
    expect(data(undone)).toMatchObject({ title: 'Planning', location: null, description: null });
  });

  it('act on one occurrence of a series, and put it back', async () => {
    const test = createCalendarTest();
    const work = await createCalendar(test);
    const { id: entity } = await test.createEvent(ada, work.id, {
      ...MEETING,
      recurrence: DAILY as never,
    });
    const occurrence = SECOND;

    const calls: ToolUndo[] = [
      {
        tool: 'reschedule',
        entity,
        input: {
          ...TIMES,
          occurrence,
          start: '2026-06-18T12:00:00.000Z',
          end: '2026-06-18T13:00:00.000Z',
        },
      },
      { tool: 'edit', entity, input: { title: 'Poker', occurrence } },
      { tool: 'cancel', entity, input: { occurrence } },
    ];
    for (const tool of calls) {
      const result = await run(test, tool);
      expect(result.undo).toEqual({ tool: 'restore', entity, input: { occurrence } });
      await run(test, result.undo as ToolUndo);
      const listed = await test.events(ada);
      expect(titles(listed), tool.tool).toEqual(['Planning']);
      expect((listed[0]?.data as CalendarEvent | undefined)?.exceptions).toEqual([]);
    }
  });

  it('ask before a series moved whole loses what was changed alone', async () => {
    const test = createCalendarTest();
    const work = await createCalendar(test);
    const { id: entity } = await test.createEvent(ada, work.id, {
      ...MEETING,
      recurrence: DAILY as never,
    });
    await run(test, { tool: 'cancel', entity, input: { occurrence: SECOND } });
    const reschedule = {
      tool: 'reschedule',
      entity,
      input: { ...TIMES },
    };

    expect(await needs(await call(test, reschedule))).toBe('destroy');
    expect(data(await run(test, reschedule, true)).exceptions).toEqual([]);
  });

  it('tell the guests once agreed, which nothing takes back', async () => {
    const test = createCalendarTest();
    await createCalendar(test);
    const schedule = { tool: 'schedule', input: { title: 'Call', ...TIMES, guests: GUESTS } };
    const added = await run(test, schedule, true);
    const entity = added.entity?.id as string;
    expect(added.undo).toBeUndefined();
    expect(data(added).untold).toBe(false);

    const moved = await run(
      test,
      {
        tool: 'reschedule',
        entity,
        input: { ...TIMES, start: TIMES.start.replace('12', '10') },
      },
      true,
    );
    expect(moved.undo).toBeUndefined();
    const cancelled = await run(test, { tool: 'cancel', entity, input: {} }, true);
    expect(cancelled.undo).toBeUndefined();

    const asked: string[] = [];
    await test.app.send();
    asked.push(...test.core.state.notifications.map(({ messages }) => messages.en.title));
    // Nothing here sends mail: the owner hears the messages didn't leave.
    expect(asked).toContain('The invitations for “Call” weren’t sent');
  });
});
