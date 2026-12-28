import {
  type CalendarEventInput,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
  type Reminder,
} from '@ismou-workspace/calendar-contracts';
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
} from './support/calendar-test-app';

/** An instant of June 2026, UTC. */
const june = (day: number, time: string) => new Date(`2026-06-${day}T${time}:00.000Z`);

async function createMeeting(test: CalendarTest, input: Partial<CalendarEventInput> = {}) {
  const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
  const event = await test.createEvent(ada, work.id, {
    ...MEETING,
    location: 'Harbour Clinic',
    ...input,
  });
  const remindMe = (caller: Caller, reminder: Reminder | null) =>
    test.operate(caller, EVENT_TYPE_ID, 'read', event.id, EVENT_OPERATIONS.remind, { reminder });
  return { work, event, remindMe };
}

const sentTo = (test: CalendarTest) =>
  test.core.state.notifications.map(({ accountId }) => accountId);

describe('reminders', () => {
  it('are sent once, when due, in both languages and in the person’s zone', async () => {
    const test = createCalendarTest();
    const { event } = await createMeeting(test);

    await test.app.remind(june(17, '05:59'));
    expect(sentTo(test)).toEqual([]);
    await test.app.remind(june(17, '06:00'));
    await test.app.remind(june(17, '06:01'));

    expect(test.core.state.notifications).toEqual([
      {
        accountId: ADA,
        level: 'important',
        messages: {
          en: { title: 'Planning', body: 'Today at 9:00, Harbour Clinic' },
          fr: { title: 'Planning', body: 'Aujourd’hui à 9:00, Harbour Clinic' },
        },
        path: `/week?date=2026-06-17&event=calendar/${ADA}/${event.id}&start=2026-06-17T07%3A00%3A00.000Z`,
        tag: `event:${event.id}:2026-06-17T07:00:00.000Z`,
      },
    ]);
  });

  it('follow a series, occurrence by occurrence, the changed ones included', async () => {
    const test = createCalendarTest();
    const { event } = await createMeeting(test, { recurrence: { frequency: 'daily' } });
    await test.operate(ada, EVENT_TYPE_ID, 'write', event.id, EVENT_OPERATIONS.updateOccurrence, {
      start: '2026-06-18T07:00:00.000Z',
      event: {
        ...MEETING,
        title: 'Late',
        start: '2026-06-18T12:00:00.000Z',
        end: '2026-06-18T13:00:00.000Z',
      },
    });

    await test.app.remind(june(17, '06:30'));
    await test.app.remind(june(18, '06:30'));
    await test.app.remind(june(18, '11:30'));

    expect(test.core.state.notifications.map(({ messages }) => messages.en.title)).toEqual([
      'Planning',
      'Late',
    ]);
  });

  it('come the evening before a whole day', async () => {
    const test = createCalendarTest();
    await createMeeting(test, {
      allDay: true,
      start: '2026-06-16T22:00:00.000Z',
      end: '2026-06-17T22:00:00.000Z',
      location: undefined,
    });

    await test.app.remind(june(16, '15:59'));
    expect(sentTo(test)).toEqual([]);
    await test.app.remind(june(16, '16:00'));
    expect(test.core.state.notifications[0]?.messages.en.body).toBe('Tomorrow, all day');
  });

  it('reach someone else only when they ask, naming the event, and forget them once refused', async () => {
    const test = createCalendarTest();
    const { work, event, remindMe } = await createMeeting(test, {
      recurrence: { frequency: 'daily' },
    });
    await remindMe(ada, 'none');
    await test.app.remind(june(17, '06:00'));
    expect(sentTo(test)).toEqual([]);

    await remindMe(graceWithin(work.id), '10-minutes');
    await test.app.remind(june(17, '06:50'));
    expect(test.core.state.notifications).toEqual([
      expect.objectContaining({
        accountId: GRACE,
        entity: { type: EVENT_TYPE_ID, providerId: 'calendar', ownerId: ADA, id: event.id },
      }),
    ]);

    test.core.refuseNotifications(404);
    await test.app.remind(june(18, '06:50'));
    test.core.refuseNotifications(undefined);
    await test.app.remind(june(19, '06:50'));
    expect(sentTo(test)).toEqual([GRACE]);
  });

  it('that failed are tried again until the event starts', async () => {
    const test = createCalendarTest();
    await createMeeting(test);

    test.core.refuseNotifications(500);
    await test.app.remind(june(17, '06:00'));
    test.core.refuseNotifications(undefined);
    await test.app.remind(june(17, '06:01'));
    expect(sentTo(test)).toEqual([ADA]);
  });

  it('are caught up within the hour after a restart, never older ones', async () => {
    const test = createCalendarTest();
    await createMeeting(test);
    await test.app.remind(june(17, '07:01'));
    expect(sentTo(test)).toEqual([]);

    const restarted = createCalendarTest();
    await createMeeting(restarted);
    await restarted.app.remind(june(17, '06:59'));
    expect(sentTo(restarted)).toEqual([ADA]);
  });
});
