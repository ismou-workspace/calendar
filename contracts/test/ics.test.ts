import { describe, expect, it } from 'vitest';
import {
  type IcsEvent,
  icsFileName,
  icsOf,
  invitationIcs,
  type ReadIcsEvent,
  readIcs,
} from '../src/ics/index.ts';
import { type CalendarEvent, expandOccurrences } from '../src/index.ts';

const PARIS = { timeZone: 'Europe/Paris', as: 'invitation' } as const;

const base: CalendarEvent = {
  title: 'Réunion, budget; "Q3"',
  description: `Line one\nLine two ${'long é '.repeat(30)}`,
  location: 'Room 2',
  allDay: false,
  start: '2026-03-23T08:00:00.000Z',
  end: '2026-03-23T09:00:00.000Z',
  timeZone: 'Europe/Paris',
  recurrence: null,
  exceptions: [],
  guests: [],
  series: null,
  color: 'blue',
  reminder: null,
  organizer: null,
  answer: null,
  untold: false,
  createdBy: { accountId: 'ada', appId: 'calendar' },
};

const item = (id: string, changes: Partial<CalendarEvent> = {}): IcsEvent => ({
  id,
  event: { ...base, ...changes },
  updatedAt: '2026-03-01T00:00:00.000Z',
});

const read = (text: string, options = PARIS as Parameters<typeof readIcs>[1]) => {
  const result = readIcs(text, options);
  if (!result.readable) throw new Error('unreadable');
  return result;
};

const file = (...lines: string[]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', ...lines, 'END:VCALENDAR', ''].join('\r\n');

const vevent = (...lines: string[]) => ['BEGIN:VEVENT', 'UID:x', ...lines, 'END:VEVENT'];

const startsOf = ({ event }: ReadIcsEvent) =>
  expandOccurrences(
    { ...event, start: event.start ?? '', end: event.end ?? '' },
    { from: new Date('2026-01-01'), to: new Date('2027-01-01') },
  ).map(({ start }) => start.toISOString());

describe('icsOf', () => {
  it('writes a calendar that reads back the same', () => {
    const series = item('s', {
      recurrence: {
        frequency: 'weekly',
        interval: 1,
        weekdays: ['MO'],
        nth: null,
        end: { kind: 'until', date: '2026-04-13' },
      },
      exceptions: ['2026-03-30T07:00:00.000Z', '2026-04-06T07:00:00.000Z'],
      guests: [
        { name: 'Grace', address: 'grace@example.com', answer: 'accepted' },
        { name: 'Paul', address: null, answer: null },
      ],
    });
    const moved = item('o', {
      title: 'Moved',
      start: '2026-04-06T12:00:00.000Z',
      end: '2026-04-06T13:00:00.000Z',
      series: { id: 's', start: '2026-04-06T07:00:00.000Z' },
    });
    const text = icsOf({ name: 'Work' }, [series, moved]);

    expect(text).toContain('BEGIN:VTIMEZONE\r\nTZID:Europe/Paris');
    expect(text).toContain('DTSTART;TZID=Europe/Paris:20260323T090000');
    expect(text).toContain('EXDATE;TZID=Europe/Paris:20260330T090000\r\n');
    expect(text).toContain('RECURRENCE-ID;TZID=Europe/Paris:20260406T090000');
    expect(text).not.toContain('VALARM');

    const [master, detached] = read(text).events;
    expect(master).toMatchObject({ uid: 's@ismou', simplified: false });
    expect(master?.event).toMatchObject({
      title: base.title,
      location: 'Room 2',
      timeZone: 'Europe/Paris',
      recurrence: series.event.recurrence,
      exceptions: ['2026-03-30T07:00:00.000Z'],
      guests: [{ name: 'Grace', address: 'grace@example.com', answer: 'accepted' }],
    });
    expect(master?.event.description).toBe(`${base.description}\n\nPaul`);
    expect(detached).toMatchObject({ uid: 's@ismou', recurrenceId: '2026-04-06T07:00:00.000Z' });
  });

  it('writes whole days as dates, and counts across a change of clocks', () => {
    const allDay = item('d', {
      allDay: true,
      start: '2026-03-28T23:00:00.000Z',
      end: '2026-03-29T22:00:00.000Z',
    });
    const counted = item('c', {
      recurrence: {
        frequency: 'daily',
        interval: 2,
        weekdays: [],
        nth: null,
        end: { kind: 'count', count: 3 },
      },
    });
    const text = icsOf({ name: 'Home' }, [allDay, counted]);
    expect(text).toContain('DTSTART;VALUE=DATE:20260329\r\nDTEND;VALUE=DATE:20260330');

    const [day, series] = read(text).events;
    expect(day?.event).toMatchObject({
      allDay: true,
      start: allDay.event.start,
      end: allDay.event.end,
    });
    expect(series?.event.recurrence).toEqual(counted.event.recurrence);
  });

  it('names a file safely', () => {
    expect(icsFileName('a/b\r\nc')).toBe('ab c.ics');
    expect(icsFileName('  ')).toBe('calendar.ics');
  });
});

describe('invitationIcs', () => {
  it('asks guests to answer, and cancels', () => {
    const events = [{ ...item('e'), sequence: 2 }];
    const organizer = { name: 'Ada', address: 'ada@example.com' };
    const guests = [{ name: null, address: 'grace@example.com', answer: 'needs-action' as const }];
    const stamp = new Date('2026-03-01T10:00:00Z');
    const request = invitationIcs({
      method: 'REQUEST',
      events,
      organizer,
      attendees: guests,
      stamp,
    });

    expect(request).toContain('METHOD:REQUEST');
    expect(request.replaceAll('\r\n ', '')).toContain(
      'ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:grace@example.com',
    );
    expect(read(request)).toMatchObject({
      method: 'REQUEST',
      events: [
        { sequence: 2, stamp: stamp.toISOString(), organizer: { address: 'ada@example.com' } },
      ],
    });
    const cancel = invitationIcs({ method: 'CANCEL', events, organizer, stamp });
    expect(read(cancel).events[0]?.cancelled).toBe(true);
  });
});

describe('readIcs', () => {
  it('reads Outlook’s zone names and weekdays of the month', () => {
    const [event] = read(
      file(
        'METHOD:REQUEST',
        ...vevent(
          'DTSTART;TZID=Romance Standard Time:20260310T140000',
          'DURATION:PT1H30M',
          'RRULE:FREQ=MONTHLY;BYDAY=2TU;COUNT=4',
          'SUMMARY:Board',
        ),
      ),
    ).events;
    expect(event?.event).toMatchObject({
      timeZone: 'Europe/Paris',
      end: '2026-03-10T14:30:00.000Z',
      recurrence: { frequency: 'monthly', nth: { week: 2, day: 'TU' } },
    });
    expect(event && startsOf(event)).toEqual([
      '2026-03-10T13:00:00.000Z',
      '2026-04-14T12:00:00.000Z',
      '2026-05-12T12:00:00.000Z',
      '2026-06-09T12:00:00.000Z',
    ]);
  });

  it('reads a zone only the file defines, into the person’s', () => {
    const zone = [
      'BEGIN:VTIMEZONE',
      'TZID:Custom',
      'BEGIN:STANDARD',
      'DTSTART:19701101T020000',
      'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
      'TZOFFSETFROM:-0400',
      'TZOFFSETTO:-0500',
      'END:STANDARD',
      'BEGIN:DAYLIGHT',
      'DTSTART:19700308T020000',
      'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
      'TZOFFSETFROM:-0500',
      'TZOFFSETTO:-0400',
      'END:DAYLIGHT',
      'END:VTIMEZONE',
    ];
    const at = (date: string) =>
      read(file(...zone, ...vevent(`DTSTART;TZID=Custom:${date}T100000`))).events[0]?.event;
    expect(at('20260701')).toMatchObject({
      start: '2026-07-01T14:00:00.000Z',
      timeZone: 'Europe/Paris',
    });
    expect(at('20261201')?.start).toBe('2026-12-01T15:00:00.000Z');
  });

  it('keeps the first date only of a rule it can’t say', () => {
    for (const rule of [
      'FREQ=SECONDLY',
      'FREQ=MONTHLY;BYDAY=MO,TU;BYSETPOS=-1',
      'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30',
      'FREQ=DAILY;COUNT=100000',
      'nonsense',
    ]) {
      const [event] = read(file(...vevent('DTSTART:20260310T140000Z', `RRULE:${rule}`))).events;
      expect(event, rule).toMatchObject({ simplified: true, event: { recurrence: null } });
    }
  });

  it('takes addresses from mailto only, and ignores alarms and pages', () => {
    const attendees = Array.from({ length: 10_000 }, (_, i) => `ATTENDEE:mailto:g${i}@example.com`);
    const [event] = read(
      file(
        ...vevent(
          'DTSTART:20260310T140000',
          'ORGANIZER:https://evil.example.com',
          'URL:https://evil.example.com',
          'ATTACH:https://evil.example.com/a',
          'ATTENDEE:javascript:alert(1)',
          ...attendees.slice(0, 2000),
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          'END:VALARM',
        ),
      ),
    ).events;
    expect(event?.organizer).toBeNull();
    expect(event?.event.guests).toHaveLength(50);
    expect(event?.event.start).toBe('2026-03-10T13:00:00.000Z');
  });

  it('skips what has no sense, and refuses what is too large or no calendar', () => {
    const skipped = read(
      file(
        ...vevent('DTSTART:18000101T000000Z'),
        ...vevent('DTSTART:20260310T140000Z', 'DTEND:20260310T130000Z'),
        ...vevent('SUMMARY:no date'),
        'BEGIN:VEVENT',
        'DTSTART:20260310T140000Z',
        'END:VEVENT',
      ),
    );
    expect(skipped).toMatchObject({ events: [], skipped: 4 });
    const many = Array.from({ length: 600 }, () => vevent('DTSTART:20260310T140000Z')).flat();
    for (const text of [
      'not a calendar',
      'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n',
      file(...many),
      file(...vevent(`SUMMARY:${'x'.repeat(300_000)}`)),
    ]) {
      expect(readIcs(text, PARIS)).toEqual({ readable: false });
    }
    expect(read(file(...many), { timeZone: 'UTC', as: 'import' }).events).toHaveLength(600);
  });

  it('cuts text and drops control characters', () => {
    const [event] = read(
      file(...vevent('DTSTART:20260310T140000Z', `SUMMARY:a\\nb\u0007${'x'.repeat(400)}`)),
    ).events;
    expect(event?.event.title.startsWith('a b x')).toBe(true);
    expect(event?.event.title.length).toBeLessThanOrEqual(200);
  });
});
