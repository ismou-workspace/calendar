import { CALENDAR_TYPE_ID } from '@ismou-workspace/calendar-contracts';
import { describe, expect, it } from 'vitest';
import { groupCalendars, takesNewCalendars } from '../../src/features/calendars/calendar-groups';
import { canSaveIn, eventSavePlan } from '../../src/features/events/event-save';
import {
  birthdayOccurrences,
  calendarKeyOf,
  contactName,
  eventOccurrences,
} from '../../src/features/events/occurrences';
import {
  ADA,
  CALENDAR_APP,
  calendar,
  contact,
  event,
  GOOGLE,
  GRACE,
  provider,
} from '../support/calendar-fixtures';

const work = calendar('work', 'Work');
const home = calendar('home', 'Home', {}, 'green');
const team = calendar('team', 'Team', { ownerId: GRACE.id, permissions: ['read', 'write'] });
const holidays = calendar('holidays', 'Holidays', { providerId: 'google' }, 'red');
const june = { from: new Date('2026-06-01T00:00:00Z'), to: new Date('2026-07-01T00:00:00Z') };

describe('groupCalendars', () => {
  it('lists the shared calendars together, then the account’s own by provider, this app first', () => {
    const notes = provider('notes', 'Notes', { consented: false });
    const lost = provider('lost', 'Lost', { available: false });
    const groups = groupCalendars(
      {
        providers: [GOOGLE, notes, CALENDAR_APP, lost],
        entities: [team, work, holidays, home],
      },
      ADA.id,
      'calendar',
    );

    expect(groups.shared.map((entry) => entry.data.name)).toEqual(['Team']);
    expect(
      groups.providers.map(({ provider: { id }, own }) => [
        id,
        own.map((entry) => entry.data.name),
      ]),
    ).toEqual([
      ['calendar', ['Home', 'Work']],
      ['google', ['Holidays']],
      // Unreachable, but it keeps the account's own calendars: it shows.
      ['lost', []],
    ]);
  });

  it('leaves out a provider offering the account nothing now, unless it holds calendars of its', () => {
    const off = { ...GOOGLE, active: false };
    const shown = (entities: (typeof work)[]) =>
      groupCalendars(
        { providers: [CALENDAR_APP, off], entities },
        ADA.id,
        'calendar',
      ).providers.map(({ provider: { id } }) => id);

    expect(shown([work])).toEqual(['calendar']);
    expect(shown([work, holidays])).toEqual(['calendar', 'google']);
  });

  it('takes new calendars only at providers that store the account’s own and create', () => {
    expect(takesNewCalendars({ ...GOOGLE, active: false })).toBe(false);
    expect(takesNewCalendars(CALENDAR_APP)).toBe(true);
    expect(takesNewCalendars(provider('notes', 'Notes', { consented: false }))).toBe(false);
    expect(takesNewCalendars(provider('ro', 'Read only', { operations: ['list', 'read'] }))).toBe(
      false,
    );
    expect(takesNewCalendars(provider('lost', 'Lost', { available: false }))).toBe(false);
  });
});

describe('eventSavePlan', () => {
  const planning = event('planning', work);

  it('creates a new event, updates in place, moves within a provider and owner', () => {
    expect(eventSavePlan(undefined, work)).toEqual({ kind: 'create' });
    expect(eventSavePlan(planning, work)).toEqual({ kind: 'update', parentId: undefined });
    expect(eventSavePlan(planning, home)).toEqual({ kind: 'update', parentId: 'home' });
  });

  it('recreates an event moving to another provider or owner', () => {
    expect(eventSavePlan(planning, holidays)).toEqual({ kind: 'recreate' });
    expect(eventSavePlan(planning, team)).toEqual({ kind: 'recreate' });
  });

  it('moves a shared event by an update only within the share reaching both calendars', () => {
    const shared = (id: string) =>
      calendar(id, id, { ownerId: GRACE.id, via: { type: CALENDAR_TYPE_ID, id } });
    const [first, second] = [shared('first'), shared('second')];
    const meeting = event('meeting', first);

    // Each calendar shared apart: no single call reaches both.
    expect(eventSavePlan(meeting, second)).toEqual({ kind: 'recreate' });
    expect(eventSavePlan(meeting, first)).toEqual({ kind: 'update', parentId: undefined });
  });

  it('offers a calendar only when the account may do what the plan needs', () => {
    const abilities = (operations: string[], writable: string[]) => ({
      addEvents: (target: typeof work) => writable.includes(target.id),
      event: (_event: typeof planning, operation: string) => operations.includes(operation),
    });

    expect(canSaveIn(undefined, team, abilities([], ['team']))).toBe(true);
    expect(canSaveIn(planning, work, abilities(['update'], []))).toBe(true);
    expect(canSaveIn(planning, home, abilities(['update'], []))).toBe(false);
    expect(canSaveIn(planning, holidays, abilities(['update'], ['holidays']))).toBe(false);
    expect(canSaveIn(planning, holidays, abilities(['update', 'delete'], ['holidays']))).toBe(true);
  });
});

describe('occurrences', () => {
  it('expands series in the range, coloured by their calendar', () => {
    const standup = event('standup', work, {
      title: 'Standup',
      start: '2026-06-29T07:00:00.000Z',
      end: '2026-06-29T07:15:00.000Z',
      recurrence: { frequency: 'daily', interval: 1, weekdays: [], end: { kind: 'never' } },
      exceptions: ['2026-06-30T07:00:00.000Z'],
    });
    const colorOf = (key: string | undefined) => (key === calendarKeyOf(standup) ? 'cyan' : 'red');

    expect(
      eventOccurrences([standup], june, colorOf).map(({ start, color, title }) => [
        start,
        color,
        title,
      ]),
    ).toEqual([['2026-06-29T07:00:00.000Z', 'cyan', 'Standup']]);
  });

  it('shows the contacts’ birthdays every year, titled by the client', () => {
    const contacts = [contact('c1', 'Linus', '1969-06-28'), contact('c2', 'Nobody', null)];
    const birthdays = birthdayOccurrences(
      contacts,
      june,
      'UTC',
      (entry) => `${contactName(entry)}’s birthday`,
    );

    expect(birthdays.map(({ title, start, allDay }) => [title, start, allDay])).toEqual([
      ['Linus’s birthday', '2026-06-28T00:00:00.000Z', true],
    ]);
  });
});
