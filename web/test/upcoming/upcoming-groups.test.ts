import { describe, expect, it } from 'vitest';
import type { Occurrence } from '../../src/features/model/occurrences';
import { groupByDay } from '../../src/features/upcoming/upcoming-groups';

const occurrence = (start: Date, key: string) => ({ key, start, end: start }) as Occurrence;

describe('groupByDay', () => {
  it('puts each day once, where its first occurrence comes', () => {
    const days = groupByDay([
      occurrence(new Date(2026, 11, 30, 9), 'a'),
      occurrence(new Date(2026, 11, 30, 17), 'b'),
      occurrence(new Date(2026, 11, 31, 8), 'c'),
    ]);
    expect(days.map((group) => group.occurrences.map((one) => one.key))).toEqual([
      ['a', 'b'],
      ['c'],
    ]);
  });

  it('keeps the order given, so past days come newest first', () => {
    const days = groupByDay([
      occurrence(new Date(2026, 11, 28, 10), 'late'),
      occurrence(new Date(2026, 11, 27, 10), 'earlier'),
    ]);
    expect(days.map((group) => group.occurrences[0]?.key)).toEqual(['late', 'earlier']);
  });
});
