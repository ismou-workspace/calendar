import { describe, expect, it } from 'vitest';
import { formatEventAddress, parseEventAddress } from '../../src/app.paths';
import { fromWall, toWall } from '../../src/features/time/zone';
import {
  chunksOf,
  monthRange,
  periodTitle,
  weekDays,
} from '../../src/features/views/calendar-range';

const wednesday = new Date(2026, 7, 26);
const today = new Date(2026, 7, 26);

describe('the ranges of the views', () => {
  it('takes the week from its first day', () => {
    expect(weekDays(wednesday, 7, 'monday').map((day) => day.getDate())).toEqual([
      24, 25, 26, 27, 28, 29, 30,
    ]);
    expect(weekDays(wednesday, 7, 'sunday')[0]?.getDate()).toBe(23);
    expect(weekDays(wednesday, 7, 'saturday')[0]?.getDate()).toBe(22);
    expect(weekDays(wednesday, 5, 'sunday').map((day) => day.getDate())).toEqual([
      24, 25, 26, 27, 28,
    ]);
    expect(weekDays(wednesday, 1, 'monday')).toEqual([wednesday]);
  });

  it('covers a month with whole weeks', () => {
    const { from, to } = monthRange(wednesday, 'monday');
    expect(from).toEqual(new Date(2026, 6, 27));
    expect(to).toEqual(new Date(2026, 8, 7));
  });

  it('names the dates on screen', () => {
    const title = (date: Date) => periodTitle(weekDays(date, 7, 'monday'), 'en', today);
    expect(title(wednesday)).toBe('24–30 August');
    expect(title(new Date(2026, 8, 2))).toBe('31 August – 6 September');
    expect(periodTitle([wednesday], 'en', today)).toBe('Wednesday, August 26');
    expect(title(new Date(2027, 0, 13))).toContain('2027');
  });

  it('cuts a long range into what a list takes', () => {
    const chunks = chunksOf({ from: new Date(2026, 0, 1), to: new Date(2026, 6, 1) });
    expect(chunks).toHaveLength(3);
    expect(chunks.at(-1)?.to).toEqual(new Date(2026, 6, 1));
  });

  it('reads the clock of the display zone', () => {
    const wall = toWall('2026-08-24T12:00:00Z', 'America/New_York');
    expect(wall.getHours()).toBe(8);
    expect(fromWall(wall, 'America/New_York').toISOString()).toBe('2026-08-24T12:00:00.000Z');
  });

  it('writes and reads the address of an event', () => {
    const address = { providerId: 'google', ownerId: 'me', id: 'a/b c' };
    expect(parseEventAddress(formatEventAddress(address))).toEqual(address);
    expect(parseEventAddress('a/b')).toBeUndefined();
  });
});
