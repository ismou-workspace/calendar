import { describe, expect, it } from 'vitest';
import { reminderTime } from '../src/index.ts';

const timed = { start: new Date('2026-08-27T14:00:00Z'), allDay: false };
// 27 August in Paris.
const allDay = { start: new Date('2026-08-26T22:00:00Z'), allDay: true };
const iso = (date: Date | null) => date?.toISOString() ?? null;

describe('reminderTime', () => {
  it('counts back from a timed event', () => {
    expect(iso(reminderTime(timed, '10-minutes', 'Europe/Paris'))).toBe('2026-08-27T13:50:00.000Z');
    expect(iso(reminderTime(timed, '1-hour', 'Europe/Paris'))).toBe('2026-08-27T13:00:00.000Z');
    expect(iso(reminderTime(timed, 'evening-before', 'Europe/Paris'))).toBe(
      '2026-08-26T16:00:00.000Z',
    );
    expect(reminderTime(timed, 'none', 'Europe/Paris')).toBeNull();
  });

  it('reminds of a whole day the evening before, where the person is', () => {
    for (const reminder of ['10-minutes', '1-hour', 'evening-before'] as const) {
      expect(iso(reminderTime(allDay, reminder, 'Europe/Paris'))).toBe('2026-08-26T16:00:00.000Z');
    }
    expect(iso(reminderTime(allDay, '1-hour', 'America/New_York'))).toBe(
      '2026-08-26T22:00:00.000Z',
    );
    expect(reminderTime(allDay, 'none', 'Europe/Paris')).toBeNull();
  });

  it('keeps the wall-clock evening across a change of clocks', () => {
    const start = new Date('2026-03-29T12:00:00Z');
    expect(iso(reminderTime({ start, allDay: false }, 'evening-before', 'Europe/Paris'))).toBe(
      '2026-03-28T17:00:00.000Z',
    );
  });
});
