import type { CalendarColor } from '@ismou-workspace/calendar-contracts';
import { enUS, fr } from 'date-fns/locale';
import { describe, expect, it } from 'vitest';
import {
  calendarResults,
  eventResults,
  splitResults,
  whenLabel,
} from '../../src/features/search/search-results';
import { calendar, event } from '../support/calendar-fixtures';

const work = calendar('work', 'Work', {}, 'cyan');
const home = calendar('home', 'Home sweet home', {}, 'green');
const colorOf = (): CalendarColor => 'cyan';
const NOW = new Date('2026-06-10T12:00:00Z');

const weeklyReview = event('weekly', work, {
  title: 'Budget review',
  start: '2026-05-04T08:00:00.000Z',
  end: '2026-05-04T09:00:00.000Z',
  recurrence: { frequency: 'weekly', interval: 1, weekdays: [], end: { kind: 'never' } },
});
const ended = event('ended', work, {
  title: 'Budget kickoff',
  start: '2026-01-05T08:00:00.000Z',
  end: '2026-01-05T09:00:00.000Z',
  recurrence: { frequency: 'weekly', interval: 1, weekdays: [], end: { kind: 'count', count: 3 } },
});
const lunch = event('lunch', home, {
  title: 'Lunch',
  location: 'Le Budget',
  start: '2026-06-20T10:00:00.000Z',
  end: '2026-06-20T11:00:00.000Z',
});
const dinner = event('dinner', home, { title: 'Dinner' });

const summary = (results: ReturnType<typeof eventResults>) =>
  results.map(({ occurrence }) => `${occurrence.title}@${occurrence.start}`);

describe('eventResults', () => {
  it('gives one result per series, by its next occurrence or its last', () => {
    const results = eventResults([weeklyReview, ended, lunch, dinner], 'BUDGET', NOW, colorOf);

    expect(summary(results)).toEqual([
      'Budget review@2026-06-15T08:00:00.000Z',
      'Budget kickoff@2026-01-19T08:00:00.000Z',
      'Lunch@2026-06-20T10:00:00.000Z',
    ]);
    expect(results.map(({ upcoming, rank }) => [upcoming, rank])).toEqual([
      [true, 0],
      [false, 0],
      [true, 1],
    ]);
  });

  it('orders those to come soonest first, the past latest first, titles first in the palette', () => {
    const results = eventResults([weeklyReview, ended, lunch], 'budget', NOW, colorOf);

    const byRank = splitResults(results, { byRank: true });
    expect(byRank.upcoming.map(({ occurrence }) => occurrence.title)).toEqual([
      'Budget review',
      'Lunch',
    ]);
    expect(byRank.past.map(({ occurrence }) => occurrence.title)).toEqual(['Budget kickoff']);

    const lunchFirst = eventResults(
      [
        weeklyReview,
        {
          ...lunch,
          data: {
            ...lunch.data,
            start: '2026-06-11T10:00:00.000Z',
            end: '2026-06-11T11:00:00.000Z',
          },
        },
      ],
      'budget',
      NOW,
      colorOf,
    );
    expect(
      splitResults(lunchFirst, { byRank: true }).upcoming.map(({ occurrence }) => occurrence.title),
    ).toEqual(['Budget review', 'Lunch']);
    expect(
      splitResults(lunchFirst, { byRank: false }).upcoming.map(
        ({ occurrence }) => occurrence.title,
      ),
    ).toEqual(['Lunch', 'Budget review']);
  });
});

describe('calendarResults', () => {
  it('finds calendars holding every word of their name, without case nor accents', () => {
    expect(calendarResults([work, home], 'HOME swe')).toEqual([home]);
    expect(calendarResults([work, home], 'wörk')).toEqual([work]);
    expect(calendarResults([work, home], ' ')).toEqual([]);
  });
});

describe('whenLabel', () => {
  it('tells the day and the times in the language spoken, the year when another', () => {
    const timed = { start: '2026-06-16T08:00:00', end: '2026-06-16T09:30:00', allDay: false };
    expect(whenLabel(timed, enUS, NOW)).toBe('Tue 16 Jun, 8:00 AM – 9:30 AM');
    expect(whenLabel(timed, fr, NOW)).toBe('Mar. 16 juin, 08:00 – 09:30');
    const days = { start: '2027-08-02T00:00:00', end: '2027-08-07T00:00:00', allDay: true };
    expect(whenLabel(days, enUS, NOW)).toBe('Mon 2 Aug 2027 – Fri 6 Aug 2027');
  });
});
