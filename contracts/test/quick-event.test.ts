import { describe, expect, it } from 'vitest';
import { parseQuickEvent, type QuickEventOptions } from '../src/index.ts';

// Monday 24 August 2026, 10:00 in Paris.
const options: QuickEventOptions = {
  now: new Date('2026-08-24T08:00:00Z'),
  timeZone: 'Europe/Paris',
  eventLength: 60,
  language: 'en',
};

const at = (hours: number, minutes = 0) => hours * 60 + minutes;

const CASES: [string, 'en' | 'fr', string, string, number | null, number?][] = [
  ['dentist Thursday 16:00', 'en', 'Dentist', '2026-08-27', at(16), 60],
  ['dentiste jeudi 16h', 'fr', 'Dentiste', '2026-08-27', at(16), 60],
  ['lunch with Tom tomorrow at 1', 'en', 'Lunch with Tom', '2026-08-25', at(13), 60],
  ['déjeuner avec Tom demain à midi', 'fr', 'Déjeuner avec Tom', '2026-08-25', at(12), 60],
  ['meeting 2-4pm Friday', 'en', 'Meeting', '2026-08-28', at(14), 120],
  ['réunion vendredi de 14h à 16h30', 'fr', 'Réunion', '2026-08-28', at(14), 150],
  ['party tomorrow evening at 8', 'en', 'Party', '2026-08-25', at(20), 60],
  ['dîner à Lyon demain soir', 'fr', 'Dîner à Lyon', '2026-08-25', at(19), 60],
  ['holiday 3 September', 'en', 'Holiday', '2026-09-03', null],
  ['vacances le 1er août', 'fr', 'Vacances', '2027-08-01', null],
  ['gym monday 9:00', 'en', 'Gym', '2026-08-31', at(9), 60],
  ['foot lundi prochain 18h', 'fr', 'Foot', '2026-08-31', at(18), 60],
  ['late show 23:30', 'en', 'Late show', '2026-08-24', at(23, 30), 30],
];

describe('parseQuickEvent', () => {
  for (const language of ['en', 'fr'] as const) {
    it(`reads every case with ${language} tried first`, () => {
      for (const [phrase, , title, day, startMinutes, duration] of CASES) {
        const read = parseQuickEvent(phrase, { ...options, language });
        expect(read, phrase).toMatchObject({
          title,
          day,
          startMinutes,
          ...(duration && { durationMinutes: duration }),
        });
      }
    });
  }

  it('refuses what repeats, asks, orders or says no date', () => {
    for (const phrase of [
      'yoga every Tuesday 18:00',
      'yoga tous les mardis 18h',
      'when is the dentist?',
      'add milk to the list',
      'buy 3 lemons',
      'acheter 3 citrons',
      'dentist 31/2',
      'call at 26:00',
      `dentist tomorrow ${'x'.repeat(200)}`,
      'ok tomorrow',
    ]) {
      expect(parseQuickEvent(phrase, options), phrase).toBeNull();
    }
  });

  it('keeps who it is with in the title', () => {
    expect(parseQuickEvent('coffee with Ada Lovelace friday', options)).toMatchObject({
      title: 'Coffee with Ada Lovelace',
      withText: 'Ada Lovelace',
      startMinutes: null,
    });
  });

  it('reads other ways of writing times and days', () => {
    const read = (phrase: string) => parseQuickEvent(phrase, options);
    expect(read('call tonight at 8')).toMatchObject({ day: '2026-08-24', startMinutes: at(20) });
    expect(read('standup Sept 3rd, 2027 9.30')).toMatchObject({
      day: '2027-09-03',
      startMinutes: at(9, 30),
    });
    expect(read('shift from 9 to 5 on Friday')).toMatchObject({
      startMinutes: at(9),
      durationMinutes: 480,
    });
    expect(read('drink at 7 with Bob Friday evening')).toMatchObject({
      title: 'Drink with Bob',
      day: '2026-08-28',
      startMinutes: at(19),
    });
    expect(read('walk in the evening')).toMatchObject({ startMinutes: at(19) });
    expect(read('dentist next Monday')).toMatchObject({ day: '2026-08-31' });
    expect(read('dentist next Thursday')).toMatchObject({ day: '2026-09-03' });
    expect(read('dentist on thu 3pm')).toMatchObject({ day: '2026-08-27', title: 'Dentist' });
  });

  it('counts days in the zone given, over a change of year and of clocks', () => {
    const late = { ...options, now: new Date('2026-12-31T23:30:00Z') };
    expect(parseQuickEvent('brunch tomorrow', late)).toMatchObject({ day: '2027-01-02' });
    expect(parseQuickEvent('brunch 28 March 2027 10:00', options)).toMatchObject({
      day: '2027-03-28',
      startMinutes: at(10),
    });
  });
});
