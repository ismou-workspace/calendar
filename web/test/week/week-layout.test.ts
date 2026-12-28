import { describe, expect, it } from 'vitest';
import type { Occurrence } from '../../src/features/model/occurrences';
import { gridEvents, hoursOf, isBanded } from '../../src/features/week/week-layout';

const monday = new Date(2026, 7, 24);
const tuesday = new Date(2026, 7, 25);

function timed(start: Date, end: Date, key = 'a'): Occurrence {
  return {
    kind: 'birthday',
    key,
    title: 'x',
    location: null,
    allDay: false,
    start,
    end,
    tint: 'mint',
    contact: undefined as never,
  };
}

const at = (day: number, hour: number) => new Date(2026, 7, day, hour);

describe('the hours of the grid', () => {
  it('shows 8 to 21, and the whole day with the night', () => {
    expect(hoursOf([], [monday], false)).toEqual({ from: 8, to: 21 });
    expect(hoursOf([], [monday], true)).toEqual({ from: 0, to: 24 });
  });

  it('stretches to hold every timed event of the days', () => {
    expect(hoursOf([timed(at(24, 6), at(24, 7))], [monday], false)).toEqual({ from: 6, to: 21 });
    expect(hoursOf([timed(at(24, 22), at(24, 23))], [monday], false)).toEqual({ from: 8, to: 23 });
  });

  it('shows both sides of midnight of an event under 24 hours', () => {
    const night = timed(at(24, 22), at(25, 8));
    expect(isBanded(night)).toBe(false);
    expect(hoursOf([night], [monday], false)).toEqual({ from: 8, to: 23 });
    expect(hoursOf([night], [tuesday], false)).toEqual({ from: 7, to: 21 });
  });

  it('puts 24 hours and more in the band, which does not stretch', () => {
    const long = timed(at(24, 6), at(25, 6));
    expect(isBanded(long)).toBe(true);
    expect(hoursOf([long], [monday], false)).toEqual({ from: 8, to: 21 });
    const [drawn] = gridEvents([long], {
      time: (date) => `${date.getHours()}h`,
      until: (time) => `until ${time}`,
      movable: () => true,
      open: () => {},
    });
    expect(drawn?.detail).toBe('6h – until 6h');
    expect(drawn?.movable).toBe(false);
  });
});
