import { describe, expect, it } from 'vitest';
import { birthdaysInRange } from '../src/index.ts';

const range = (from: string, to: string) => ({ from: new Date(from), to: new Date(to) });

describe('birthdaysInRange', () => {
  const ada = { name: 'Ada', birthday: '1815-12-10' };
  const leapling = { name: 'Leap', birthday: '2000-02-29' };
  const nobody = { name: 'Nobody', birthday: null };

  it('shows each birthday as a whole day of the viewer’s time zone, every year', () => {
    const birthdays = birthdaysInRange(
      [nobody, ada],
      range('2026-12-01T00:00:00Z', '2028-01-01T00:00:00Z'),
      'Europe/Paris',
    );

    expect(
      birthdays.map(({ person, year, start, end }) => [
        person.name,
        year,
        start.toISOString(),
        end.toISOString(),
      ]),
    ).toEqual([
      ['Ada', 2026, '2026-12-09T23:00:00.000Z', '2026-12-10T23:00:00.000Z'],
      ['Ada', 2027, '2027-12-09T23:00:00.000Z', '2027-12-10T23:00:00.000Z'],
    ]);
  });

  it('puts February 29th on the 28th in other years, and keeps to the range', () => {
    const birthdays = birthdaysInRange(
      [leapling, ada],
      range('2027-02-01T00:00:00Z', '2027-03-01T00:00:00Z'),
      'UTC',
    );

    expect(birthdays.map(({ person, start }) => [person.name, start.toISOString()])).toEqual([
      ['Leap', '2027-02-28T00:00:00.000Z'],
    ]);
  });

  it('shows a birthday without a year (--MM-DD) every year, February 29th included', () => {
    const noYear = { name: 'Grace', birthday: '--12-09' };
    const noYearLeap = { name: 'Leap', birthday: '--02-29' };
    const birthdays = birthdaysInRange(
      [noYear, noYearLeap],
      range('2026-12-01T00:00:00Z', '2027-03-01T00:00:00Z'),
      'Europe/Paris',
    );
    expect(birthdays.map(({ person, start }) => [person.name, start.toISOString()])).toEqual([
      ['Grace', '2026-12-08T23:00:00.000Z'],
      ['Leap', '2027-02-27T23:00:00.000Z'],
    ]);
  });
});
