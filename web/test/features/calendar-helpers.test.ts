import type { CalendarEvent } from '@ismou-workspace/calendar-contracts';
import { enUS, fr } from 'date-fns/locale';
import { describe, expect, it } from 'vitest';
import { eventInput, eventValues, newEventValues } from '../../src/features/events/event-form';
import {
  daysOf,
  happensOn,
  isAllDayLike,
  minutesWithin,
  parseCalendarView,
  rangeOf,
  stepOf,
  titleOf,
} from '../../src/features/views/calendar-range';

const local = (text: string) => new Date(text);

const occurrence = (start: string, end: string, allDay = false) => ({
  allDay,
  start: local(start).toISOString(),
  end: local(end).toISOString(),
});

describe('calendar ranges', () => {
  it('covers six whole weeks from the Monday before the month', () => {
    const { from, to } = rangeOf('month', local('2026-06-17T12:00'));

    expect(from).toEqual(local('2026-06-01T00:00'));
    expect(daysOf({ from, to })).toHaveLength(42);
  });

  it('covers a week from Monday, and steps by the view', () => {
    expect(rangeOf('week', local('2026-06-17T12:00')).from).toEqual(local('2026-06-15T00:00'));
    expect(stepOf('month', local('2026-01-31T00:00'), 1)).toEqual(local('2026-02-28T00:00'));
    expect(stepOf('day', local('2026-06-17T00:00'), -1)).toEqual(local('2026-06-16T00:00'));
  });

  it('places occurrences on their days and hours', () => {
    const overnight = occurrence('2026-06-17T22:00', '2026-06-18T02:00');

    expect(happensOn(overnight, local('2026-06-17T00:00'))).toBe(true);
    expect(happensOn(overnight, local('2026-06-18T00:00'))).toBe(true);
    expect(minutesWithin(overnight, local('2026-06-18T00:00'))).toEqual({ start: 0, end: 120 });
    expect(isAllDayLike(overnight)).toBe(false);
    expect(isAllDayLike(occurrence('2026-06-17T00:00', '2026-06-19T00:00'))).toBe(true);
  });
});

describe('the view of the address', () => {
  it('falls back to the month for a view it does not know', () => {
    expect(parseCalendarView('week')).toBe('week');
    expect(parseCalendarView('year')).toBe('month');
    expect(parseCalendarView(null)).toBe('month');
  });

  it('titles each view in the language spoken, naming both months of a week across two', () => {
    const date = local('2026-06-17T12:00');

    expect(titleOf('month', date, enUS)).toBe('June 2026');
    expect(titleOf('month', date, fr)).toBe('Juin 2026');
    expect(titleOf('day', date, enUS)).toBe('Wednesday 17 June 2026');
    expect(titleOf('week', date, enUS)).toBe('15 – 21 June 2026');
    expect(titleOf('week', local('2026-06-30T12:00'), enUS)).toBe('29 Jun – 5 Jul 2026');
  });

  it('steps an agenda by its whole span, a day view by a day', () => {
    expect(stepOf('agenda', local('2026-06-17T00:00'), 1)).toEqual(local('2026-07-17T00:00'));
    expect(rangeOf('agenda', local('2026-06-17T12:00')).to).toEqual(local('2026-07-17T00:00'));
  });
});

describe('event form', () => {
  const values = {
    ...newEventValues(new Date(), 'calendar'),
    title: 'Planning',
    startDate: '2026-06-17',
    startTime: '09:00',
    endDate: '2026-06-17',
    endTime: '10:00',
  };

  it('turns a timed event into instants of its time zone', () => {
    expect(eventInput(values, 'Europe/Paris')).toMatchObject({
      title: 'Planning',
      start: '2026-06-17T07:00:00.000Z',
      end: '2026-06-17T08:00:00.000Z',
      timeZone: 'Europe/Paris',
      recurrence: null,
    });
    expect(eventInput(values, 'America/New_York').start).toBe('2026-06-17T13:00:00.000Z');
  });

  it('falls back to every one occurrence when the numbers of a series are blank, and keeps weekdays to weekly ones', () => {
    const daily = eventInput(
      {
        ...values,
        frequency: 'daily',
        interval: '',
        weekdays: ['MO'],
        endKind: 'count',
        count: '',
      },
      'Europe/Paris',
    );

    expect(daily.recurrence).toEqual({
      frequency: 'daily',
      interval: 1,
      weekdays: [],
      end: { kind: 'count', count: 1 },
    });
  });

  it('leaves an unfinished date empty, for the provider to refuse', () => {
    const input = eventInput({ ...values, startDate: '', endTime: '' }, 'Europe/Paris');

    expect([input.start, input.end]).toEqual(['', '']);
  });

  it('ends an all-day event the midnight after its last day, and shows it back in its zone', () => {
    const input = eventInput(
      {
        ...values,
        allDay: true,
        endDate: '2026-06-18',
        frequency: 'weekly',
        weekdays: ['MO'],
      },
      'Europe/Paris',
    );

    expect([input.start, input.end]).toEqual([
      '2026-06-16T22:00:00.000Z',
      '2026-06-18T22:00:00.000Z',
    ]);
    expect(input.recurrence).toMatchObject({ frequency: 'weekly', weekdays: ['MO'] });

    const event: CalendarEvent = {
      title: input.title,
      description: null,
      location: null,
      allDay: true,
      start: input.start,
      end: input.end,
      timeZone: 'Europe/Paris',
      recurrence: { frequency: 'weekly', interval: 1, weekdays: ['MO'], end: { kind: 'never' } },
      exceptions: [],
      createdBy: { accountId: 'a', appId: 'calendar' },
    };
    // Whatever the viewer's zone, the days are the event's.
    expect(eventValues(event, 'calendar')).toMatchObject({
      calendarKey: 'calendar',
      startDate: '2026-06-17',
      endDate: '2026-06-18',
    });
  });
});
