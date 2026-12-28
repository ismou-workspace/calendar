import {
  EntityTypeDefinitionSchema,
  manifestProblems,
  resolveToolPreview,
  resolveView,
} from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  availabilityType,
  BusyTimesSchema,
  CalendarEventInputSchema,
  calendarInvitationType,
  calendarType,
  EventSearchParamsSchema,
  eventSearchRank,
  eventType,
  RecurrenceSchema,
  RescheduleSchema,
  ScheduleSchema,
} from '../src/index.ts';

describe('calendar types', () => {
  it('are valid definitions, an event living in a calendar', () => {
    expect(EntityTypeDefinitionSchema.parse(calendarType)).toEqual(calendarType);
    expect(EntityTypeDefinitionSchema.parse(eventType)).toEqual(eventType);
    expect(eventType.parent).toBe(calendarType.id);
  });

  it('can be provided together, and only together', () => {
    const provides = (ids: string[]) =>
      Object.fromEntries(ids.map((id) => [id, { operations: ['list', 'read'], tools: [] }]));
    const manifest = { permissions: [], types: [calendarType, eventType] };

    expect(
      manifestProblems({ ...manifest, provides: provides([calendarType.id, eventType.id]) }),
    ).toEqual([]);
    expect(manifestProblems({ ...manifest, provides: provides([eventType.id]) })).toHaveLength(1);
  });

  it('refuses an event ending before it starts', () => {
    const parsed = CalendarEventInputSchema.safeParse({
      title: 'Standup',
      start: '2026-01-01T10:00:00Z',
      end: '2026-01-01T09:00:00Z',
      timeZone: 'Europe/Paris',
    });
    expect(parsed.success).toBe(false);
  });

  it('ranks an event matching a search by its title first, without case nor accents', () => {
    const event = {
      title: 'Réunion budget',
      location: 'Salle Ada',
      description: 'Prévoir café',
      guests: [{ name: 'Grace Hopper', address: 'grace@example.com', answer: null }],
    };

    expect(eventSearchRank(event, 'REUNION')).toBe(0);
    expect(eventSearchRank(event, 'budget réu')).toBe(0);
    expect(eventSearchRank(event, 'reunion ada')).toBe(1);
    expect(eventSearchRank(event, 'cafe')).toBe(1);
    expect(eventSearchRank(event, 'dinner')).toBeUndefined();
    expect(eventSearchRank({ ...event, location: null, description: null }, 'ada')).toBe(undefined);
    expect(eventSearchRank(event, 'reunion hopper')).toBe(1);
    expect(eventSearchRank(event, 'grace@example')).toBe(1);
    expect(EventSearchParamsSchema.safeParse({ search: '  ' }).success).toBe(false);
  });

  it('asks a guest for a name or an address, and keeps each address once', () => {
    const input = {
      title: 'Standup',
      start: '2026-01-01T09:00:00Z',
      end: '2026-01-01T10:00:00Z',
      timeZone: 'Europe/Paris',
    };
    const guest = (name: string | null, address: string | null) => ({ name, address });
    expect(
      CalendarEventInputSchema.parse({
        ...input,
        guests: [guest(null, 'Ada@Example.com'), guest('Ada', 'ada@example.com')],
      }).guests,
    ).toEqual([guest(null, 'ada@example.com')]);
    expect(
      CalendarEventInputSchema.safeParse({ ...input, guests: [guest(null, null)] }).success,
    ).toBe(false);
  });

  it('repeats on a weekday of the month only monthly', () => {
    const nth = { week: -1, day: 'FR' } as const;
    expect(RecurrenceSchema.safeParse({ frequency: 'monthly', nth }).success).toBe(true);
    expect(RecurrenceSchema.safeParse({ frequency: 'weekly', nth }).success).toBe(false);
  });

  it('shows an event and a calendar through their views', () => {
    const entity = {
      providerId: 'calendar',
      ownerId: 'ada',
      id: '1',
      updatedAt: null,
      access: { permissions: ['read'], via: null },
    };
    const data = {
      title: 'Standup',
      description: null,
      location: 'Room 2',
      allDay: false,
      start: '2026-01-01T09:00:00Z',
      end: '2026-01-01T10:00:00Z',
      timeZone: 'Europe/Paris',
      recurrence: null,
      exceptions: [],
      color: 'mint',
      createdBy: { accountId: 'ada', appId: 'calendar' },
    };
    expect(resolveView(eventType, { ...entity, type: eventType.id, data }, 'en')).toMatchObject({
      shape: 'event',
      title: 'Standup',
      place: 'Room 2',
      tint: 'mint',
    });
    expect(
      resolveView(
        calendarType,
        { ...entity, type: calendarType.id, data: { name: 'Home', color: 'coral' } },
        'fr',
      ),
    ).toMatchObject({ shape: 'record', title: 'Home', tint: 'coral' });
  });

  it('gives busy times without saying anything of them', () => {
    const busy = { start: '2026-01-01T09:00:00Z', end: '2026-01-01T10:00:00Z', allDay: false };
    expect(BusyTimesSchema.parse({ busy: [{ ...busy, title: 'Secret' }] })).toEqual({
      busy: [busy],
    });
    expect(EntityTypeDefinitionSchema.parse(availabilityType)).toEqual(availabilityType);
    expect(EntityTypeDefinitionSchema.parse(calendarInvitationType)).toEqual(
      calendarInvitationType,
    );
  });

  it('previews each tool from what it takes', () => {
    const times = {
      start: '2026-01-01T09:00:00Z',
      end: '2026-01-01T10:00:00Z',
      timeZone: 'Europe/Paris',
    };
    const input = ScheduleSchema.parse({ title: 'Lunch', ...times });
    expect(resolveToolPreview(eventType, 'schedule', input, 'en')).toMatchObject({
      title: 'Lunch',
      start: times.start,
    });
    expect(
      resolveToolPreview(eventType, 'reschedule', RescheduleSchema.parse(times), 'en', 'Lunch'),
    ).toMatchObject({ title: 'Lunch', end: times.end });
    expect(resolveToolPreview(eventType, 'edit', {}, 'en')).toBeUndefined();
    expect(Object.keys(eventType.tools)).toEqual([
      'schedule',
      'reschedule',
      'edit',
      'cancel',
      'restore',
      'respond',
    ]);
  });
});
