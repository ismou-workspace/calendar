import { TZDate } from '@date-fns/tz';
import { searchKey } from './event.type.ts';

/*
 * A dated phrase ("dentist Thursday 16:00", "déjeuner avec Tom demain à midi") as an event, in
 * English and French. A pure function: no clock and no locale but the ones given.
 */

export interface QuickEvent {
  title: string;
  /** Wall-clock day in the given zone, `YYYY-MM-DD`. */
  day: string;
  /** Minutes from midnight; `null`: all day. */
  startMinutes: number | null;
  durationMinutes: number;
  /** What followed "with" / "avec", still in the title. The page matches it to a contact. */
  withText: string | null;
}

export interface QuickEventOptions {
  now: Date;
  timeZone: string;
  /** Preferences' `eventLength`. */
  eventLength: number;
  /** Tried first; the other language is tried too, and wins when it reads more. */
  language: 'en' | 'fr';
}

type Language = QuickEventOptions['language'];
type Part = 'morning' | 'afternoon' | 'evening';

const MAX_LENGTH = 200;
const DAY_MINUTES = 1440;
const MIN_DURATION = 15;
const PART_MINUTES: Record<Part, number> = { morning: 540, afternoon: 840, evening: 1140 };

const REFUSED = new RegExp(
  [
    String.raw`\?$`,
    `^(what|who|when|where|how|which|why|is|are|am|does|did|do (i|we|you)|have (i|we|you)|can|could|should|add|put|remind|tell|let|write|message|text|email|reply|send|ask|show (me|my|the|all)|look for|find|search|tidy|organise|organize|delete|remove|summarise|summarize)(?![a-z])`,
    `^(qui|que|quoi|quand|ou (est|sont)|comment|pourquoi|quel(le)?s?|combien|est-ce|qu'est-ce|ai-je|peux-tu|pouvez-vous|ajoute[rz]?|mets|mettez|rappelle|dis|ecris|ecrivez|envoie|envoyez|reponds|demande|montre|affiche|cherche|trouve|range|supprime|efface|resume)(?![a-z])`,
    String.raw`\b(every|chaque|tous les|toutes les)\b`,
  ].join('|'),
);

/** The phrase as it is searched, matched parts blanked, positions kept. */
interface Phrase {
  text: string;
  key: string;
  /** Where the last match stood. */
  last: number;
}

function blank(phrase: Phrase, start: number, length: number): void {
  const spaces = ' '.repeat(length);
  phrase.text = phrase.text.slice(0, start) + spaces + phrase.text.slice(start + length);
  phrase.key = phrase.key.slice(0, start) + spaces + phrase.key.slice(start + length);
}

/** The first match of `pattern` that `accept` takes, removed from the phrase. */
function take<Found>(
  phrase: Phrase,
  pattern: RegExp,
  accept: (match: RegExpExecArray) => Found | undefined,
): Found | undefined {
  for (const match of phrase.key.matchAll(new RegExp(pattern, 'g'))) {
    const found = accept(match as RegExpExecArray);
    if (found === undefined) continue;
    blank(phrase, match.index, match[0].length);
    phrase.last = match.index;
    return found;
  }
  return undefined;
}

const EN_MONTHS =
  'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec';
const FR_MONTHS =
  'janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|janv|fevr|avr|juil|sept|oct|nov|dec';
const MONTH_STARTS: Record<Language, string[]> = {
  en: ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'],
  fr: ['janv', 'fev', 'mars', 'avr', 'mai', 'juin', 'juil', 'aou', 'sep', 'oct', 'nov', 'dec'],
};

function monthOf(word: string, language: Language): number {
  const starts = MONTH_STARTS[language];
  return starts.findIndex((start) => word.startsWith(start)) + 1;
}

// Times ----------------------------------------------------------------------------------------

/** A time as written; its hour is settled once the part of day is known. */
interface Time {
  hour: number;
  minute: number;
  meridiem: 'am' | 'pm' | undefined;
  /** Written so that the 24-hour clock is meant, or with minutes: never guessed. */
  exact: boolean;
  /** A number alone, a time only where the words around it say so. */
  bare: boolean;
}

const ATOMS: Record<Language, string> = {
  en: String.raw`(?:noon|midday|midnight|\d{1,2}(?:[:.]\d{2})?\s?(?:am|pm)|\d{1,2}[:.]\d{2}|\d{1,2}h(?:\d{2})?|\d{1,2} o'clock|\d{1,2})`,
  fr: String.raw`(?:midi et demie?|midi|minuit|\d{1,2}\s?heures?(?: \d{2})?|\d{1,2}\s?h(?:\s?\d{2})?|\d{1,2}:\d{2}|\d{1,2})`,
};

function timeOf(atom: string): Time {
  const word = (hour: number, minute = 0): Time => ({
    hour,
    minute,
    meridiem: undefined,
    exact: true,
    bare: false,
  });
  if (atom === 'noon' || atom === 'midday' || atom === 'midi') return word(12);
  if (atom.startsWith('midi et')) return word(12, 30);
  if (atom === 'midnight' || atom === 'minuit') return word(24);
  const [, hour = '', minute] = /^(\d{1,2})(?:\D+(\d{2}))?/.exec(atom) ?? [];
  const meridiem = /(am|pm)$/.exec(atom)?.[1] as Time['meridiem'];
  return {
    hour: Number(hour),
    minute: Number(minute ?? 0),
    meridiem,
    exact: minute !== undefined || /h/.test(atom.replace("o'clock", '')),
    bare: /^\d+$/.test(atom),
  };
}

/** Not part of a date, a year or a word; not the day before a month's name. */
const START = `(?<![a-z0-9/.:])`;
const end = (language: Language) =>
  String.raw`(?![a-z0-9/]|[.:]\d|\s?(?:er )?(?:of )?(?:${language === 'en' ? EN_MONTHS : FR_MONTHS})(?![a-z]))`;

interface Span {
  from: Time;
  to: Time | undefined;
}

function takeTimes(phrase: Phrase, language: Language): Span | undefined {
  const atom = ATOMS[language];
  const open = language === 'en' ? '(from|between)' : '(de|entre)';
  const link = language === 'en' ? `(?:to|and|until|till|-|–)` : `(?:jusqu'a|a|et|-|–)`;
  const bareLink = language === 'en' ? '(?:to|until|till|-|–)' : `(?:jusqu'a|a|-|–)`;
  const intro = language === 'en' ? '(?:at|around)' : '(?:a|vers|des)';
  const range = (from: string, to: string, written: boolean): Span | undefined => {
    const [first, last] = [timeOf(from), timeOf(to)];
    // One end clearly a time, or words or a dash that say it is a range.
    return written || !first.bare || !last.bare ? { from: first, to: last } : undefined;
  };
  return (
    take(phrase, new RegExp(`${START}${open} (${atom}) ?${link} ?(${atom})${end(language)}`), (m) =>
      range(m[2] ?? '', m[3] ?? '', true),
    ) ??
    take(phrase, new RegExp(`${START}(${atom}) ?[-–] ?(${atom})${end(language)}`), (m) =>
      range(m[1] ?? '', m[2] ?? '', true),
    ) ??
    take(phrase, new RegExp(`${START}(${atom}) ${bareLink} (${atom})${end(language)}`), (m) =>
      range(m[1] ?? '', m[2] ?? '', false),
    ) ??
    take(phrase, new RegExp(`${START}(?:(${intro}) )?(${atom})${end(language)}`), (m) => {
      const time = timeOf(m[2] ?? '');
      return m[1] || !time.bare ? { from: time, to: undefined } : undefined;
    })
  );
}

/** Minutes from midnight of a time, `null` for one that can't be. */
function minutesOf({ hour, minute, meridiem, exact }: Time, part: Part | undefined) {
  if (hour > 24 || minute > 59 || (hour === 24 && minute > 0)) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    return ((hour % 12) + (meridiem === 'pm' ? 12 : 0)) * 60 + minute;
  }
  if (exact) return hour * 60 + minute;
  const evening = part === 'afternoon' || part === 'evening';
  const afternoon = part === 'morning' ? false : evening ? hour < 12 : hour <= 6;
  return (afternoon && hour >= 1 ? hour + 12 : hour) * 60 + minute;
}

// Days -----------------------------------------------------------------------------------------

/** A calendar day, as UTC midnight: days are counted without offsets. */
const dayNumber = (year: number, month: number, day: number) =>
  Date.UTC(year, month - 1, day) / 86_400_000;

const dayText = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);

interface Today {
  number: number;
  year: number;
  /** Monday first, from 0. */
  weekday: number;
  minutes: number;
}

function todayIn(now: Date, timeZone: string): Today {
  const zoned = new TZDate(now.getTime(), timeZone);
  return {
    number: dayNumber(zoned.getFullYear(), zoned.getMonth() + 1, zoned.getDate()),
    year: zoned.getFullYear(),
    weekday: (zoned.getDay() + 6) % 7,
    minutes: zoned.getHours() * 60 + zoned.getMinutes(),
  };
}

interface Day {
  number: number;
  part?: Part;
}

/** `null`: a date that doesn't exist, which refuses the phrase. */
function dateOf(today: Today, day: number, month: number, year: number | undefined): Day | null {
  const on = (inYear: number) => {
    const number = dayNumber(inYear, month, day);
    const date = new Date(number * 86_400_000);
    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? number : null;
  };
  if (year !== undefined) {
    const number = on(year);
    return number === null ? null : { number };
  }
  const number = on(today.year);
  const next = number !== null && number < today.number ? on(today.year + 1) : number;
  return next === null ? null : { number: next };
}

const WEEKDAY_NAMES: Record<Language, { full: string[]; short: string[] }> = {
  en: {
    full: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    short: ['mon', 'tues?', 'wed(?:s)?', 'thu(?:rs?)?', 'fri', 'sat', 'sun'],
  },
  fr: {
    full: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'],
    short: ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'],
  },
};

const RELATIVE: Record<Language, [string, number, Part?][]> = {
  en: [
    ['day after tomorrow', 2],
    ['tomorrow|tmrw', 1],
    ['today', 0],
    ['tonight', 0, 'evening'],
    ['this morning', 0, 'morning'],
    ['this afternoon', 0, 'afternoon'],
    ['this evening', 0, 'evening'],
  ],
  fr: [
    ['apres-demain', 2],
    ['demain', 1],
    ["aujourd'hui", 0],
    ['ce matin', 0, 'morning'],
    ['cet apres-midi', 0, 'afternoon'],
    ['ce soir', 0, 'evening'],
  ],
};

function takeDate(phrase: Phrase, language: Language, today: Today): Day | null | undefined {
  const numeric = take(
    phrase,
    language === 'en'
      ? /(?<![a-z0-9/])(?:on )?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?![a-z0-9/])/
      : /(?<![a-z0-9/])(?:le )?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?![a-z0-9/])/,
    (m) => dateOf(today, Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined),
  );
  if (numeric !== undefined) return numeric;
  const written = (day: string, month: string, year: string | undefined) =>
    dateOf(today, Number(day), monthOf(month, language), year ? Number(year) : undefined);
  if (language === 'fr') {
    return take(
      phrase,
      new RegExp(String.raw`\b(?:le )?(\d{1,2})(?: ?er)? (${FR_MONTHS})(?![a-z])\.?(?: (\d{4}))?`),
      (m) => written(m[1] ?? '', m[2] ?? '', m[3]),
    );
  }
  return (
    take(
      phrase,
      new RegExp(
        String.raw`\b(?:on )?(?:the )?(\d{1,2})(?:st|nd|rd|th)?(?: of)? (${EN_MONTHS})(?![a-z])\.?(?:,? (\d{4}))?`,
      ),
      (m) => written(m[1] ?? '', m[2] ?? '', m[3]),
    ) ??
    take(
      phrase,
      new RegExp(
        String.raw`\b(?:on )?(${EN_MONTHS})\.? (\d{1,2})(?:st|nd|rd|th)?(?![a-z0-9:])(?:,? (\d{4}))?`,
      ),
      (m) => written(m[2] ?? '', m[1] ?? '', m[3]),
    )
  );
}

function takeRelative(phrase: Phrase, language: Language, today: Today): Day | undefined {
  for (const [words, offset, part] of RELATIVE[language]) {
    const found = take(phrase, new RegExp(`(?<![a-z'-])(?:${words})(?![a-z'-])`), () => ({
      number: today.number + offset,
      ...(part && { part }),
    }));
    if (found) return found;
  }
  return undefined;
}

function takeWeekday(
  phrase: Phrase,
  language: Language,
  today: Today,
  startMinutes: number | undefined,
): Day | undefined {
  const { full, short } = WEEKDAY_NAMES[language];
  const before = language === 'en' ? '(on|this|next)' : '(le|ce)';
  const after = language === 'fr' ? '( prochain)?' : '()';
  const names = [...full, ...short].join('|');
  return take(phrase, new RegExp(`(?<![a-z-])(?:${before} )?(${names})(?![a-z-])${after}`), (m) => {
    const [, lead, name = '', next] = m;
    let weekday = full.indexOf(name);
    if (weekday < 0) {
      // An abbreviation is a day only where the rest says so.
      if (!lead && startMinutes === undefined) return undefined;
      weekday = short.findIndex((pattern) => new RegExp(`^${pattern}$`).test(name));
    }
    let ahead = (weekday - today.weekday + 7) % 7;
    if (next || lead === 'next') ahead += 7;
    else if (ahead === 0 && startMinutes !== undefined && startMinutes <= today.minutes) {
      ahead = 7;
    }
    return { number: today.number + ahead };
  });
}

const PARTS: Record<Language, { words: [string, Part][]; alone: string }> = {
  en: {
    words: [
      ['morning', 'morning'],
      ['afternoon', 'afternoon'],
      ['evening', 'evening'],
      ['night', 'evening'],
    ],
    alone: '(?:in the )',
  },
  fr: {
    words: [
      ['matin', 'morning'],
      ['apres-midi', 'afternoon'],
      ['soir', 'evening'],
    ],
    alone: "(?:le |l'|dans l')",
  },
};

/** The part of day, right after the day (`at`) or standing as "in the evening". */
function takePart(phrase: Phrase, language: Language, at: number | undefined): Part | undefined {
  const { words, alone } = PARTS[language];
  for (const [word, part] of words) {
    const follows =
      at === undefined
        ? undefined
        : take(phrase, new RegExp(`(?<![a-z'-])${word}(?![a-z'-])`), (m) =>
            m.index >= at && phrase.key.slice(at, m.index).trim() === '' ? part : undefined,
          );
    const found =
      follows ?? take(phrase, new RegExp(String.raw`\b${alone}${word}(?![a-z])`), () => part);
    if (found) return found;
  }
  return undefined;
}

// Reading --------------------------------------------------------------------------------------

interface Reading {
  event: Omit<QuickEvent, 'title' | 'withText'>;
  rest: string;
  /** How much was understood: a day, a time. */
  score: number;
}

/** `undefined`: nothing found; `null`: the phrase is refused. */
function read(
  text: string,
  key: string,
  language: Language,
  { now, timeZone, eventLength }: QuickEventOptions,
): Reading | null | undefined {
  const phrase: Phrase = { text, key, last: 0 };
  const today = todayIn(now, timeZone);
  const times = takeTimes(phrase, language);
  const rough = times && minutesOf(times.from, undefined);
  const date = takeDate(phrase, language, today);
  if (date === null) return null;
  let day: Day | undefined = date ?? takeRelative(phrase, language, today);
  day ??= takeWeekday(phrase, language, today, rough ?? undefined);
  // What follows the day may name a part of it.
  const part = day?.part ?? takePart(phrase, language, day && phrase.last);
  if (!day && !times && !part) return undefined;

  let startMinutes: number | null = part ? PART_MINUTES[part] : null;
  let duration = eventLength;
  if (times) {
    const { from, to } = times;
    const last = to && minutesOf(to, part);
    let start = minutesOf(from, part);
    if (to?.meridiem === 'pm' && !from.meridiem && last !== null && last !== undefined) {
      const later = ((from.hour % 12) + 12) * 60 + from.minute;
      if (later < last) start = later;
    }
    if (start === null || start >= DAY_MINUTES || last === null) return null;
    startMinutes = start;
    if (last !== undefined) {
      let finish = last;
      if (finish <= start) finish = finish + 720 > start ? finish + 720 : DAY_MINUTES;
      duration = Math.min(finish, DAY_MINUTES) - start;
    }
  }
  if (startMinutes !== null) {
    duration = Math.min(Math.max(duration, MIN_DURATION), DAY_MINUTES - startMinutes);
  }
  return {
    event: {
      day: dayText(day?.number ?? today.number),
      startMinutes,
      durationMinutes: duration,
    },
    rest: phrase.text,
    score: (day ? 2 : 0) + (times || part ? 1 : 0),
  };
}

const TRAILING = new Set(['at', 'on', 'from', 'for', 'the', 'a', 'le', 'la', 'de', 'pour', 'vers']);
const PUNCTUATION = /^[\s,;:–-]+|[\s,;:–-]+$/g;

function titleOf(rest: string): string {
  let title = rest.replace(/\s+/g, ' ').replace(PUNCTUATION, '');
  for (;;) {
    const words = title.split(' ');
    if (words.length < 2 || !TRAILING.has(searchKey(words.at(-1) ?? ''))) break;
    title = words.slice(0, -1).join(' ').replace(PUNCTUATION, '');
  }
  return title.charAt(0).toUpperCase() + title.slice(1);
}

/** The event a phrase says, `null` when it says none. */
export function parseQuickEvent(text: string, options: QuickEventOptions): QuickEvent | null {
  const original = text.normalize('NFC').replace(/[ʼ’]/g, "'").replace(/\s+/g, ' ').trim();
  if (original.length > MAX_LENGTH) return null;
  const folded = searchKey(original);
  // Positions must be those of the original: a ligature would shift them.
  const key = folded.length === original.length ? folded : original.toLowerCase();
  if (REFUSED.test(key)) return null;
  const languages: Language[] = options.language === 'en' ? ['en', 'fr'] : ['fr', 'en'];
  let best: Reading | undefined;
  for (const language of languages) {
    const reading = read(original, key, language, options);
    if (reading === null) return null;
    if (reading && reading.score > (best?.score ?? 0)) best = reading;
  }
  if (!best) return null;
  const title = titleOf(best.rest);
  if (title.replace(/[^\p{L}]/gu, '').length < 3) return null;
  const withText = /^.*\s(?:with|avec)\s+(.+)$/i.exec(title)?.[1] ?? null;
  return { title, ...best.event, withText };
}
