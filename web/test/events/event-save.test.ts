import { describe, expect, it } from 'vitest';
import { canSaveIn, eventSavePlan } from '../../src/features/events/event-save';
import { CAMILLE, calendar, event } from '../support/calendar-app';

const family = calendar();

describe('where an event lands', () => {
  const dentist = event({}, { in: family });

  it('creates a new event in the calendar picked', () => {
    expect(eventSavePlan(undefined, family)).toEqual({ kind: 'create' });
  });

  it('updates it where it is', () => {
    expect(eventSavePlan(dentist, family)).toEqual({ kind: 'update', parentId: undefined });
  });

  it('moves it by an update within one provider and owner', () => {
    const work = calendar({ name: 'Work' });
    expect(eventSavePlan(dentist, work)).toEqual({ kind: 'update', parentId: work.id });
  });

  it('creates it again for another provider, owner or share', () => {
    expect(eventSavePlan(dentist, calendar({}, { providerId: 'google' })).kind).toBe('recreate');
    expect(eventSavePlan(dentist, calendar({}, { ownerId: CAMILLE })).kind).toBe('recreate');
    const via = { type: 'calendar.calendar', id: crypto.randomUUID() };
    expect(eventSavePlan(dentist, calendar({}, { via })).kind).toBe('recreate');
  });

  it('asks for what each plan writes', () => {
    const work = calendar({ name: 'Work' });
    const abilities = { addEvents: () => true, event: () => false };
    expect(canSaveIn(undefined, work, abilities)).toBe(true);
    expect(canSaveIn(dentist, family, abilities)).toBe(false);
    expect(canSaveIn(dentist, work, { addEvents: () => false, event: () => true })).toBe(false);
    expect(canSaveIn(dentist, family, { addEvents: () => false, event: () => true })).toBe(true);
  });
});
