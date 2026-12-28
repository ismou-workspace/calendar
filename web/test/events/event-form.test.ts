import { CalendarEventSchema } from '@ismou-workspace/calendar-contracts';
import { describe, expect, it } from 'vitest';
import {
  inputOf,
  losesExceptions,
  newForm,
  validate,
  wholeSeries,
} from '../../src/features/events/event-form';

const series = CalendarEventSchema.parse({
  title: 'Choir',
  description: null,
  location: null,
  allDay: false,
  start: '2026-08-03T17:00:00Z',
  end: '2026-08-03T18:00:00Z',
  timeZone: 'UTC',
  recurrence: { frequency: 'weekly', weekdays: ['MO', 'TH'] },
  exceptions: ['2026-08-10T17:00:00Z'],
  createdBy: { accountId: 'a', appId: 'calendar' },
});

const form = (start: Date) => ({
  ...newForm({ calendarKey: 'c', start, length: 60, title: 'Choir' }),
  frequency: 'weekly' as const,
  weekdays: ['MO' as const, 'TH' as const],
});

describe('the event form', () => {
  it('refuses what a provider would', () => {
    const start = new Date(2026, 7, 3, 9);
    expect(validate(form(start))).toEqual({});
    expect(validate({ ...form(start), title: '  ' }).title).toBe('titleMissing');
    expect(validate({ ...form(start), title: 'a'.repeat(201) }).title).toBe('titleLong');
    expect(validate({ ...form(start), endTime: '08:00' }).end).toBe('end');
    expect(validate({ ...form(start), endDate: new Date(2026, 7, 1) }).end).toBe('lastDay');
    expect(validate({ ...form(start), interval: '100' }).interval).toBe('interval');
    expect(validate({ ...form(start), endKind: 'count', count: '0' }).count).toBe('count');
  });

  it('ends an all-day event the midnight after its last day', () => {
    const input = inputOf({ ...form(new Date(2026, 7, 3, 9)), allDay: true }, 'UTC');
    expect(input.start).toBe('2026-08-03T00:00:00.000Z');
    expect(input.end).toBe('2026-08-04T00:00:00.000Z');
  });

  it('moves all the events with their weekdays', () => {
    // The Thursday of the second week, moved to Friday at 18:00.
    const opened = { start: new Date(2026, 7, 13, 17) };
    const moved = wholeSeries(form(new Date(2026, 7, 14, 18)), series, opened);
    expect(moved.startDate).toEqual(new Date(2026, 7, 4));
    expect(moved.weekdays).toEqual(['TU', 'FR']);
    const input = inputOf(moved, 'UTC', series);
    expect(input.start).toBe('2026-08-04T18:00:00.000Z');
    expect(losesExceptions(series, input)).toBe(true);
  });

  it('keeps the changed days for a change of words', () => {
    const input = inputOf(form(new Date(2026, 7, 3, 17)), 'UTC', series);
    expect(losesExceptions(series, { ...input, title: 'Singing' })).toBe(false);
  });
});
