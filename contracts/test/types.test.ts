import { EntityTypeDefinitionSchema, manifestProblems } from '@ismou-workspace/contracts';
import { describe, expect, it } from 'vitest';
import {
  CalendarEventInputSchema,
  calendarType,
  EventSearchParamsSchema,
  eventSearchRank,
  eventType,
} from '../src/index.ts';

describe('calendar types', () => {
  it('are valid definitions, an event living in a calendar', () => {
    expect(EntityTypeDefinitionSchema.parse(calendarType)).toEqual(calendarType);
    expect(EntityTypeDefinitionSchema.parse(eventType)).toEqual(eventType);
    expect(eventType.parent).toBe(calendarType.id);
  });

  it('can be provided together, and only together', () => {
    const provides = (ids: string[]) =>
      Object.fromEntries(ids.map((id) => [id, { operations: ['list', 'read'] }]));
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
    const event = { title: 'Réunion budget', location: 'Salle Ada', description: 'Prévoir café' };

    expect(eventSearchRank(event, 'REUNION')).toBe(0);
    expect(eventSearchRank(event, 'budget réu')).toBe(0);
    expect(eventSearchRank(event, 'reunion ada')).toBe(1);
    expect(eventSearchRank(event, 'cafe')).toBe(1);
    expect(eventSearchRank(event, 'dinner')).toBeUndefined();
    expect(eventSearchRank({ ...event, location: null, description: null }, 'ada')).toBe(undefined);
    expect(EventSearchParamsSchema.safeParse({ search: '  ' }).success).toBe(false);
  });
});
