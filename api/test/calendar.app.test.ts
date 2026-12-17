import {
  CALENDAR_TYPE_ID,
  type CalendarEvent,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
} from '@ismou-workspace/calendar-contracts';
import {
  APP_PROTOCOL_PATHS,
  type AppManifest,
  ENTITY_PARAMS,
  type ProviderEntity,
  SECURITY_EVENT_CONTENT_TYPE,
  SECURITY_EVENTS,
} from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  ADA,
  type Caller,
  createCalendarTest,
  GRACE,
  MEETING,
  PUBLIC_URL,
} from './support/calendar-test-app';

const ada: Caller = { ownerId: ADA };
const grace: Caller = { ownerId: GRACE };
/** Grace, acting on Ada's calendar `calendarId` shared with her. */
const graceWithin = (calendarId: string): Caller => ({
  ownerId: ADA,
  actorId: GRACE,
  appId: 'calendar',
  within: { type: CALENDAR_TYPE_ID, id: calendarId },
});

const titles = (entities: ProviderEntity[]) =>
  entities.map((entity) => (entity.data as CalendarEvent).title);

describe('manifest', () => {
  it('provides calendars and events, and uses contacts', async () => {
    const test = createCalendarTest();
    const manifest = await test.json<AppManifest>(test.app.request(APP_PROTOCOL_PATHS.manifest));

    expect(manifest.types.map((type) => type.id)).toEqual([
      CALENDAR_TYPE_ID,
      EVENT_TYPE_ID,
      'contacts.contact',
    ]);
    expect(manifest.provides).toEqual({
      [CALENDAR_TYPE_ID]: { operations: ['list', 'read', 'create', 'update', 'delete'] },
      [EVENT_TYPE_ID]: {
        operations: [
          'list',
          'read',
          'create',
          'update',
          'delete',
          EVENT_OPERATIONS.deleteOccurrence,
        ],
      },
    });
  });
});

describe('calendars', () => {
  it('belong to their owner only', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });

    expect(work).toMatchObject({
      parentId: null,
      url: `${PUBLIC_URL}/`,
      data: { name: 'Work', color: 'blue' },
    });
    expect(await test.calendars(ada)).toEqual([work]);
    expect(await test.calendars(grace)).toEqual([]);
    const read = await test.call(grace, CALENDAR_TYPE_ID, 'read', { entityId: work.id });
    // For Grace, the owner the token names, it is no calendar: gone, as far as she goes.
    expect(read.status).toBe(410);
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
          body: { name: 'Office', color: 'green' },
        },
      ),
    );
    expect(renamed.data).toEqual({ name: 'Office', color: 'green' });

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
});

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
      url: `${PUBLIC_URL}/?date=2026-06-17`,
      data: {
        title: 'Planning',
        description: null,
        recurrence: null,
        exceptions: [],
        createdBy: { accountId: GRACE, appId: 'google' },
      },
    });
    expect(await test.events(ada)).toEqual([event]);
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

    expect(titles(await test.events(ada))).toEqual(['Standup']);
  });

  it('are searched at any date, by title first, without case nor accents', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const home = await test.createCalendar(ada, { name: 'Home', color: 'green' });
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
      (await test.createCalendar(grace, { name: 'G', color: 'red' })).id,
      {
        ...MEETING,
        title: 'Réunion de Grace',
      },
    );
    const search = (caller: Caller, words: string) =>
      test.events(caller, { search: words }).then(titles);

    // Its title first, then its place or notes; each by start.
    expect(await search(ada, 'REUNION')).toEqual(['Réunion d’équipe', 'Dîner', 'Budget review']);
    expect(await search(ada, 'diner reunion')).toEqual(['Dîner']);
    expect(await search(ada, 'nothing')).toEqual([]);
    // Within a calendar shared with Grace: its events only.
    expect(await search(graceWithin(home.id), 'reunion')).toEqual(['Dîner']);
  });

  it('move between the calendars of their owner', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const home = await test.createCalendar(ada, { name: 'Home', color: 'green' });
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

    const theirs = await test.createCalendar(grace, { name: 'Grace', color: 'red' });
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
      url: `${PUBLIC_URL}/?date=2026-06-18`,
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

describe('a calendar shared with another account', () => {
  it('shows only that calendar and its events', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const home = await test.createCalendar(ada, { name: 'Home', color: 'green' });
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
    const home = await test.createCalendar(ada, { name: 'Home', color: 'green' });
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
        body: { name: 'Mine', color: 'red' },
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
    expect(await test.events(within)).toEqual([planning]);
  });
});

describe('live updates', () => {
  const entity = (
    type: string,
    id: string | null,
    change: string,
    ancestors: { type: string; id: string }[] = [],
  ) => ({ kind: 'entity', type, ownerId: ADA, id, change, ancestors });
  const inCalendar = (calendarId: string) => [{ type: CALENDAR_TYPE_ID, id: calendarId }];

  it('report an event’s changes within its calendar', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    const home = await test.createCalendar(ada, { name: 'Home', color: 'green' });
    await test.core.clearChanges();
    const standup = await test.createEvent(ada, work.id, {
      ...MEETING,
      recurrence: { frequency: 'daily' },
    });
    expect(await test.core.changes()).toEqual([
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
    expect(await test.core.changes()).toEqual([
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
    expect(await test.core.changes()).toEqual([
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
    expect(await test.core.changes()).toEqual(
      expect.arrayContaining([
        entity(CALENDAR_TYPE_ID, work.id, 'deleted'),
        entity(EVENT_TYPE_ID, null, 'deleted', inCalendar(work.id)),
      ]),
    );
    expect(await test.core.changes()).toHaveLength(2);
  });
});

describe('account deletion', () => {
  it('drops the calendars and events of the deleted account', async () => {
    const test = createCalendarTest();
    const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
    await test.createEvent(ada, work.id);
    await test.createCalendar(grace, { name: 'Grace', color: 'red' });

    const response = await test.app.request(APP_PROTOCOL_PATHS.events, {
      method: 'POST',
      headers: { 'content-type': SECURITY_EVENT_CONTENT_TYPE },
      body: await test.core.securityEvent(SECURITY_EVENTS.accountDeleted, ADA),
    });

    expect(response.status).toBe(202);
    expect(await test.calendars(ada)).toEqual([]);
    expect(await test.events(ada)).toEqual([]);
    expect(await test.calendars(grace)).toHaveLength(1);
  });
});
