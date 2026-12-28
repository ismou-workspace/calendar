import { describe, expect, it } from 'vitest';
import {
  type EventTiming,
  expandOccurrences,
  isOccurrenceStart,
  lastEndOf,
  nearestOccurrence,
  type Recurrence,
  type RecurrenceEnd,
} from '../src/index.ts';

const range = (from: string, to: string) => ({ from: new Date(from), to: new Date(to) });
const starts = (timing: EventTiming, from: string, to: string) =>
  expandOccurrences(timing, range(from, to)).map((occurrence) => occurrence.start.toISOString());

/** Every Monday and Wednesday at 9:00 in Paris, from Monday 2026-03-23. */
const STANDUP: EventTiming = {
  start: '2026-03-23T08:00:00.000Z',
  end: '2026-03-23T08:30:00.000Z',
  allDay: false,
  timeZone: 'Europe/Paris',
  recurrence: {
    frequency: 'weekly',
    interval: 1,
    weekdays: ['MO', 'WE'],
    nth: null,
    end: { kind: 'never' },
  },
  exceptions: [],
};

describe('expandOccurrences', () => {
  it('gives a single event when it overlaps the range', () => {
    const single: EventTiming = { ...STANDUP, recurrence: null };

    expect(starts(single, '2026-03-23T08:29:00Z', '2026-03-24T00:00:00Z')).toEqual([
      '2026-03-23T08:00:00.000Z',
    ]);
    expect(starts(single, '2026-03-23T08:30:00Z', '2026-03-24T00:00:00Z')).toEqual([]);
  });

  it('keeps the wall-clock time across daylight saving', () => {
    // Paris moves to summer time on 2026-03-29: 9:00 becomes 07:00 UTC.
    expect(starts(STANDUP, '2026-03-23T00:00:00Z', '2026-04-02T00:00:00Z')).toEqual([
      '2026-03-23T08:00:00.000Z',
      '2026-03-25T08:00:00.000Z',
      '2026-03-30T07:00:00.000Z',
      '2026-04-01T07:00:00.000Z',
    ]);
  });

  it('includes an occurrence started before the range that still runs in it', () => {
    expect(starts(STANDUP, '2026-03-23T08:15:00Z', '2026-03-23T09:00:00Z')).toEqual([
      '2026-03-23T08:00:00.000Z',
    ]);
  });

  it('leaves out removed occurrences, whatever their offset, and stops at its end', () => {
    const timing: EventTiming = {
      ...STANDUP,
      recurrence: {
        frequency: 'daily',
        interval: 2,
        weekdays: [],
        nth: null,
        end: { kind: 'count', count: 3 },
      },
      exceptions: ['2026-03-25T09:00:00+01:00'],
    };

    expect(starts(timing, '2026-03-01T00:00:00Z', '2026-05-01T00:00:00Z')).toEqual([
      '2026-03-23T08:00:00.000Z',
      '2026-03-27T08:00:00.000Z',
    ]);
    expect(lastEndOf(timing)?.toISOString()).toBe('2026-03-27T08:30:00.000Z');
    expect(lastEndOf(STANDUP)).toBeNull();
  });

  it('repeats all-day events over whole days of their zone', () => {
    const holiday: EventTiming = {
      start: '2026-03-27T23:00:00.000Z',
      end: '2026-03-28T23:00:00.000Z',
      allDay: true,
      timeZone: 'Europe/Paris',
      recurrence: {
        frequency: 'yearly',
        interval: 1,
        weekdays: [],
        nth: null,
        end: { kind: 'until', date: '2027-12-31' },
      },
    };

    expect(
      expandOccurrences(holiday, range('2027-01-01T00:00:00Z', '2027-12-31T00:00:00Z')).map(
        ({ start, end }) => [start.toISOString(), end.toISOString()],
      ),
    ).toEqual([['2027-03-27T23:00:00.000Z', '2027-03-28T22:00:00.000Z']]);
  });

  it('starts with the event itself, as Google does, even on a day the rule skips', () => {
    // From Monday 2026-03-23, on Tuesdays and Thursdays.
    const onTuesdaysAndThursdays = (end: RecurrenceEnd): EventTiming => ({
      ...STANDUP,
      recurrence: { frequency: 'weekly', interval: 1, weekdays: ['TU', 'TH'], nth: null, end },
    });
    const endless = onTuesdaysAndThursdays({ kind: 'never' });
    expect(starts(endless, '2026-03-23T00:00:00Z', '2026-03-27T00:00:00Z')).toEqual([
      '2026-03-23T08:00:00.000Z',
      '2026-03-24T08:00:00.000Z',
      '2026-03-26T08:00:00.000Z',
    ]);
    expect(isOccurrenceStart(endless, new Date('2026-03-23T08:00:00Z'))).toBe(true);

    // The event counts among `count`: three occurrences in all.
    const counted = onTuesdaysAndThursdays({ kind: 'count', count: 3 });
    expect(starts(counted, '2026-03-01T00:00:00Z', '2026-05-01T00:00:00Z')).toEqual([
      '2026-03-23T08:00:00.000Z',
      '2026-03-24T08:00:00.000Z',
      '2026-03-26T08:00:00.000Z',
    ]);
    expect(lastEndOf(counted)?.toISOString()).toBe('2026-03-26T08:30:00.000Z');
    const once = onTuesdaysAndThursdays({ kind: 'count', count: 1 });
    expect(starts(once, '2026-03-01T00:00:00Z', '2026-05-01T00:00:00Z')).toEqual([
      '2026-03-23T08:00:00.000Z',
    ]);
  });

  it('knows the starts of its occurrences', () => {
    expect(isOccurrenceStart(STANDUP, new Date('2026-03-25T08:00:00Z'))).toBe(true);
    expect(isOccurrenceStart(STANDUP, new Date('2026-03-24T08:00:00Z'))).toBe(false);
    expect(
      isOccurrenceStart(
        { ...STANDUP, exceptions: ['2026-03-25T08:00:00.000Z'] },
        new Date('2026-03-25T08:00:00Z'),
      ),
    ).toBe(false);
  });
});

describe('nearestOccurrence', () => {
  const near = (timing: EventTiming, at: string) => {
    const found = nearestOccurrence(timing, new Date(at));
    return found && { start: found.start.toISOString(), upcoming: found.upcoming };
  };

  it('finds a series by its occurrence under way or next', () => {
    // Wednesday 2026-04-01 9:10 in Paris: that morning's standup is under way.
    expect(near(STANDUP, '2026-04-01T07:10:00Z')).toEqual({
      start: '2026-04-01T07:00:00.000Z',
      upcoming: true,
    });
    expect(near(STANDUP, '2026-04-01T07:30:00Z')).toEqual({
      start: '2026-04-06T07:00:00.000Z',
      upcoming: true,
    });
    // Removed occurrences are skipped.
    const skipping = { ...STANDUP, exceptions: ['2026-04-06T07:00:00.000Z'] };
    expect(near(skipping, '2026-04-01T07:30:00Z')?.start).toBe('2026-04-08T07:00:00.000Z');
    // Years later, without listing them all.
    expect(near(STANDUP, '2046-01-01T00:00:00Z')?.start).toBe('2046-01-01T08:00:00.000Z');
  });

  it('finds an ended series by its last occurrence, and a single event by itself', () => {
    const twice: EventTiming = {
      ...STANDUP,
      recurrence: { ...(STANDUP.recurrence as Recurrence), end: { kind: 'count', count: 2 } },
    };
    expect(near(twice, '2026-06-01T00:00:00Z')).toEqual({
      start: '2026-03-25T08:00:00.000Z',
      upcoming: false,
    });
    expect(
      near({ ...twice, exceptions: ['2026-03-25T08:00:00.000Z'] }, '2026-06-01T00:00:00Z')?.start,
    ).toBe('2026-03-23T08:00:00.000Z');
    expect(
      near(
        { ...twice, exceptions: ['2026-03-23T08:00:00.000Z', '2026-03-25T08:00:00.000Z'] },
        '2026-06-01T00:00:00Z',
      ),
    ).toBeUndefined();

    const single: EventTiming = { ...STANDUP, recurrence: null };
    expect(near(single, '2026-03-23T08:10:00Z')?.upcoming).toBe(true);
    expect(near(single, '2026-03-23T08:30:00Z')).toEqual({
      start: '2026-03-23T08:00:00.000Z',
      upcoming: false,
    });
  });
});

describe('a weekday of the month', () => {
  it('keeps its wall-clock time across a change of clocks', () => {
    const starts = expandOccurrences(
      {
        // The last Friday of February, 09:00 in Paris.
        start: '2026-02-27T08:00:00Z',
        end: '2026-02-27T09:00:00Z',
        allDay: false,
        timeZone: 'Europe/Paris',
        recurrence: {
          frequency: 'monthly',
          interval: 1,
          weekdays: [],
          nth: { week: -1, day: 'FR' },
          end: { kind: 'count', count: 3 },
        },
      },
      { from: new Date('2026-01-01'), to: new Date('2027-01-01') },
    ).map(({ start }) => start.toISOString());
    expect(starts).toEqual([
      '2026-02-27T08:00:00.000Z',
      '2026-03-27T08:00:00.000Z',
      '2026-04-24T07:00:00.000Z',
    ]);
  });
});
