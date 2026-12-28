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
  type Caller,
  createCalendarTest,
  GRACE,
  grace,
  graceWithin,
  MEETING,
  PUBLIC_URL,
  titles,
} from './support/calendar-test-app';

describe('events', () => {
  it('are created in a calendar of the owner, by whoever acts through which app', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });

    const event = await test.createEvent(
      {
        ownerId: ADA,
        actorId: GRACE,
        appId: 'google',
        within: { type: CALENDAR_TYPE_ID, id: work.id },
      },
      work.id,
    );

    expect(event).toMatchObject({
      parentId: work.id,
      data: {
        title: 'Planning',
        description: null,
        recurrence: null,
        exceptions: [],
        createdBy: { accountId: GRACE, appId: 'google' },
      },
    });
    expect(event.url).toBe(`${PUBLIC_URL}/week?date=2026-06-17&event=calendar/${ADA}/${event.id}`);
    expect((await test.events(ada)).map(({ id }) => id)).toEqual([event.id]);
    // Not in someone else's calendar, nor at the top.
    const elsewhere = await test.call(
      grace,
      EVENT_TYPE_ID,
      'write',
      {},
      {
        method: 'POST',
        query: { [ENTITY_PARAMS.parent]: work.id },
        body: MEETING,
      },
    );
    expect(elsewhere.status).toBe(404);
    const loose = await test.call(
      ada,
      EVENT_TYPE_ID,
      'write',
      {},
      { method: 'POST', body: MEETING },
    );
    expect(loose.status).toBe(400);
  });

  it('list the series overlapping the range, whole', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    await test.createEvent(ada, work.id, {
      ...MEETING,
      title: 'Standup',
      start: '2026-05-04T07:00:00.000Z',
      end: '2026-05-04T07:15:00.000Z',
      recurrence: { frequency: 'weekly', end: { kind: 'count', count: 10 } },
    });
    await test.createEvent(ada, work.id, {
      ...MEETING,
      title: 'Retro',
      start: '2026-05-04T13:00:00.000Z',
      end: '2026-05-04T14:00:00.000Z',
      recurrence: { frequency: 'weekly', end: { kind: 'count', count: 2 } },
    });

    const listed = await test.events(ada);
    expect(titles(listed)).toEqual(['Standup']);
    expect((listed[0]?.data as CalendarEvent | undefined)?.occurrences).toEqual(
      ['06-01', '06-08', '06-15', '06-22', '06-29'].map((day) => `2026-${day}T07:00:00.000Z`),
    );
  });

  it('are searched at any date, by title first, without case nor accents', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const home = await test.createCalendar(ada, { name: 'Home', color: 'mint' });
    await test.createEvent(ada, work.id, {
      ...MEETING,
      title: 'Budget review',
      location: 'Salle Réunion',
      start: '2024-02-01T09:00:00.000Z',
      end: '2024-02-01T10:00:00.000Z',
    });
    await test.createEvent(ada, home.id, {
      ...MEETING,
      title: 'Dîner',
      description: 'Après la réunion',
      start: '2020-01-01T18:00:00.000Z',
      end: '2020-01-01T20:00:00.000Z',
    });
    await test.createEvent(ada, work.id, {
      ...MEETING,
      title: 'Réunion d’équipe',
      start: '2031-09-01T07:00:00.000Z',
      end: '2031-09-01T08:00:00.000Z',
      recurrence: { frequency: 'weekly' },
    });
    await test.createEvent(ada, work.id, { ...MEETING, title: 'Lunch' });
    await test.createEvent(
      grace,
      (await test.createCalendar(grace, { name: 'G', color: 'coral' })).id,
      {
        ...MEETING,
        title: 'Réunion de Grace',
      },
    );
    const search = (caller: Caller, words: string) =>
      test.events(caller, { search: words }).then(titles);

    // Its title first, then its place or notes; to come first, then the latest past.
    expect(await search(ada, 'REUNION')).toEqual(['Réunion d’équipe', 'Budget review', 'Dîner']);
    expect(await search(ada, 'diner reunion')).toEqual(['Dîner']);
    expect(await search(ada, 'nothing')).toEqual([]);
    // Within a calendar shared with Grace: its events only.
    expect(await search(graceWithin(home.id), 'reunion')).toEqual(['Dîner']);
  });

  it('move between the calendars of their owner', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const home = await test.createCalendar(ada, { name: 'Home', color: 'mint' });
    const event = await test.createEvent(ada, work.id);

    const moved = await test.json<ProviderEntity>(
      test.call(
        ada,
        EVENT_TYPE_ID,
        'write',
        { entityId: event.id },
        {
          method: 'PATCH',
          query: { [ENTITY_PARAMS.parent]: home.id },
        },
      ),
    );
    expect(moved).toMatchObject({ parentId: home.id, data: { title: 'Planning' } });

    const changed = await test.json<ProviderEntity>(
      test.call(
        ada,
        EVENT_TYPE_ID,
        'write',
        { entityId: event.id },
        {
          method: 'PATCH',
          query: { [ENTITY_PARAMS.parent]: work.id },
          body: { ...MEETING, title: 'Planning poker' },
        },
      ),
    );
    expect(changed).toMatchObject({ parentId: work.id, data: { title: 'Planning poker' } });

    const theirs = await test.createCalendar(grace, { name: 'Grace', color: 'coral' });
    const stolen = await test.call(
      ada,
      EVENT_TYPE_ID,
      'write',
      { entityId: event.id },
      {
        method: 'PATCH',
        query: { [ENTITY_PARAMS.parent]: theirs.id },
      },
    );
    expect(stolen.status).toBe(404);
  });

  it('refuse invalid inputs and ranges', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const invalid = await test.call(
      ada,
      EVENT_TYPE_ID,
      'write',
      {},
      {
        method: 'POST',
        query: { [ENTITY_PARAMS.parent]: work.id },
        body: { ...MEETING, end: MEETING.start },
      },
    );
    expect(invalid.status).toBe(400);

    const noRange = await test.call(ada, EVENT_TYPE_ID, 'read', {});
    expect(noRange.status).toBe(400);
    const tooLong = await test.call(
      ada,
      EVENT_TYPE_ID,
      'read',
      {},
      {
        query: { from: '2026-01-01T00:00:00.000Z', to: '2026-12-31T00:00:00.000Z' },
      },
    );
    expect(tooLong.status).toBe(400);
    const emptySearch = await test.call(ada, EVENT_TYPE_ID, 'read', {}, { query: { search: ' ' } });
    expect(emptySearch.status).toBe(400);
  });

  it('lose one occurrence of a series', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const standup = await test.createEvent(ada, work.id, {
      ...MEETING,
      recurrence: { frequency: 'daily' },
    });
    const deleteOccurrence = (start: string) =>
      test.call(
        ada,
        EVENT_TYPE_ID,
        'write',
        {
          entityId: standup.id,
          operation: EVENT_OPERATIONS.deleteOccurrence,
        },
        { method: 'POST', body: { start } },
      );

    expect((await deleteOccurrence('2026-06-18T07:00:00.000Z')).status).toBe(204);
    expect((await test.events(ada))[0]?.data).toMatchObject({
      exceptions: ['2026-06-18T07:00:00.000Z'],
    });
    // Not an occurrence (any more): refused, without saying the event is gone.
    expect((await deleteOccurrence('2026-06-18T07:00:00.000Z')).status).toBe(400);
    expect((await deleteOccurrence('2026-06-18T08:00:00.000Z')).status).toBe(400);
  });
});

describe('events, changed and removed', () => {
  it('are replaced in place by an update, which refuses an invalid event', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const event = await test.createEvent(ada, work.id);
    const patch = (body: unknown) =>
      test.call(ada, EVENT_TYPE_ID, 'write', { entityId: event.id }, { method: 'PATCH', body });

    const updated = await test.json<ProviderEntity>(
      patch({
        ...MEETING,
        title: 'Planning poker',
        description: 'Bring cards',
        start: '2026-06-18T07:00:00.000Z',
        end: '2026-06-18T08:00:00.000Z',
      }),
    );
    expect(updated).toMatchObject({
      id: event.id,
      parentId: work.id,
      url: `${PUBLIC_URL}/week?date=2026-06-18&event=calendar/${ADA}/${event.id}`,
      data: { title: 'Planning poker', description: 'Bring cards' },
    });
    expect((await patch({ ...MEETING, end: '2026-06-17T06:00:00.000Z' })).status).toBe(400);
    expect(
      titles(
        await test.events(ada, {
          from: '2026-06-18T00:00:00.000Z',
          to: '2026-06-19T00:00:00.000Z',
        }),
      ),
    ).toEqual(['Planning poker']);
  });

  it('are the owner’s alone to read, change and delete', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const event = await test.createEvent(ada, work.id);

    for (const method of ['GET', 'PATCH', 'DELETE']) {
      const response = await test.call(
        grace,
        EVENT_TYPE_ID,
        method === 'GET' ? 'read' : 'write',
        { entityId: event.id },
        { method, body: method === 'PATCH' ? MEETING : undefined },
      );
      expect(response.status, method).toBe(410);
    }
    expect(await test.events(ada)).toEqual([event]);
  });

  it('refuse to lose an occurrence of a single event, or without its start', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const single = await test.createEvent(ada, work.id);
    const deleteOccurrence = (method: string, body?: unknown) =>
      test.call(
        ada,
        EVENT_TYPE_ID,
        'write',
        { entityId: single.id, operation: EVENT_OPERATIONS.deleteOccurrence },
        { method, body },
      );

    expect((await deleteOccurrence('POST', { start: MEETING.start })).status).toBe(400);
    expect((await deleteOccurrence('POST', {})).status).toBe(400);
    expect((await deleteOccurrence('PUT', { start: MEETING.start })).status).toBe(405);
    expect(await test.events(ada)).toEqual([single]);
  });
});
