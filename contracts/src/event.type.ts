import { defineEntityType } from '@ismou-workspace/contracts';
import { z } from 'zod';
import { CALENDAR_TYPE_ID } from './calendar.type.ts';

/*
 * `calendar.event`: an event in a calendar (its parent), whoever provides it. A repeating event
 * is one entity with its rule; lists return series whole and clients expand them
 * (`expandOccurrences`).
 */

export const EVENT_TYPE_ID = 'calendar.event';

export const RECURRENCE_FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export const RecurrenceFrequencySchema = z.enum(RECURRENCE_FREQUENCIES);
export type RecurrenceFrequency = z.infer<typeof RecurrenceFrequencySchema>;

/** Days of the week, as RFC 5545 names them, Monday first. */
export const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export const WeekdaySchema = z.enum(WEEKDAYS);
export type Weekday = z.infer<typeof WeekdaySchema>;

/** When a series stops: never, after a date, or after a number of occurrences. */
export const RecurrenceEndSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('never') }),
  /** The last day an occurrence may start on (`YYYY-MM-DD`, in the event's time zone). */
  z.object({ kind: z.literal('until'), date: z.iso.date() }),
  z.object({ kind: z.literal('count'), count: z.int().min(1).max(999) }),
]);

export type RecurrenceEnd = z.infer<typeof RecurrenceEndSchema>;

/** How an event repeats (a subset of RFC 5545 rules the interface can edit). */
export const RecurrenceSchema = z.object({
  frequency: RecurrenceFrequencySchema,
  /** Every `interval` days, weeks, months or years. */
  interval: z.int().min(1).max(99).default(1),
  /** Weekly only: the days it happens on; the start's day when empty. */
  weekdays: z.array(WeekdaySchema).max(7).default([]),
  end: RecurrenceEndSchema.default({ kind: 'never' }),
});

export type Recurrence = z.output<typeof RecurrenceSchema>;
export type RecurrenceInput = z.input<typeof RecurrenceSchema>;

/** An IANA time zone the runtime knows (`Europe/Paris`). */
export const TimeZoneSchema = z.string().refine(
  (zone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  },
  { message: 'Unknown time zone.' },
);

/** Who created an event, and through which app. */
export const EventProvenanceSchema = z.object({
  accountId: z.string(),
  appId: z.string().min(1),
});

/** An event's data (its id, calendar, owner and dates are the envelope's). */
export const CalendarEventSchema = z.object({
  title: z.string(),
  description: z.string().nullable(),
  location: z.string().nullable(),
  /** All-day events cover whole days of `timeZone`: `start` and `end` are midnights there. */
  allDay: z.boolean(),
  /** The first occurrence's start and end; `end` is exclusive. */
  start: z.iso.datetime({ offset: true }),
  end: z.iso.datetime({ offset: true }),
  /** Where its times are meant: a series keeps its wall-clock time across daylight saving. */
  timeZone: z.string(),
  recurrence: RecurrenceSchema.nullable(),
  /** Starts of the occurrences removed from the series. */
  exceptions: z.array(z.iso.datetime({ offset: true })),
  createdBy: EventProvenanceSchema,
});

export type CalendarEvent = z.infer<typeof CalendarEventSchema>;

const optionalText = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .nullish()
    .transform((value) => (value ? value : null));

/** Events start from 1900: a series is computed from its start, which keeps that bounded. */
const EARLIEST_START = Date.UTC(1900, 0, 1);
/** A series lasts a century at most: its last occurrence is computed when it is saved. */
const LONGEST_SERIES_MS = 100 * 365.25 * 86_400_000;

/**
 * Creating or changing an event (the body of `create` and `update`): every field, the series
 * included. Its calendar is the envelope's parent (`?parent=` on the core).
 */
export const CalendarEventInputSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: optionalText(4000),
    location: optionalText(200),
    allDay: z.boolean().default(false),
    start: z.iso.datetime({ offset: true }),
    end: z.iso.datetime({ offset: true }),
    timeZone: TimeZoneSchema,
    recurrence: RecurrenceSchema.nullable().default(null),
  })
  .refine((event) => Date.parse(event.end) > Date.parse(event.start), {
    message: 'An event ends after it starts.',
    path: ['end'],
  })
  .refine((event) => Date.parse(event.start) >= EARLIEST_START, {
    message: 'An event starts in 1900 or later.',
    path: ['start'],
  })
  .refine(
    ({ start, recurrence }) =>
      recurrence?.end.kind !== 'until' ||
      Date.parse(recurrence.end.date) - Date.parse(start) <= LONGEST_SERIES_MS,
    { message: 'A series ends within a hundred years.', path: ['recurrence'] },
  );

export type CalendarEventInput = z.input<typeof CalendarEventInputSchema>;
export type CalendarEventFields = z.output<typeof CalendarEventInputSchema>;

/** An event's fields, as the input that recreates it elsewhere (moving it to another provider). */
export function eventInputOf(event: CalendarEvent): CalendarEventInput {
  return {
    title: event.title,
    description: event.description,
    location: event.location,
    allDay: event.allDay,
    start: event.start,
    end: event.end,
    timeZone: event.timeZone,
    recurrence: event.recurrence,
  };
}

/**
 * What a list of events takes: the events overlapping `[from, to)`, series included whole (the
 * client expands them). Within a shared calendar, its events only.
 */
export const EventListParamsSchema = z
  .object({
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
  })
  .refine(({ from, to }) => Date.parse(to) > Date.parse(from), {
    message: 'The range ends after it starts.',
  });

export type EventListParams = z.infer<typeof EventListParamsSchema>;

/** The longest range one list asks: a month view and its edges, with room to spare. */
export const MAX_EVENT_RANGE_DAYS = 100;

/**
 * A list may search instead of taking a range: the events (series whole) at any date whose
 * title, location or notes hold every word of `search`, in lower case and without accents
 * (`eventSearchRank`). Those matching by their title come first; a provider answers
 * `MAX_EVENT_SEARCH_RESULTS` at most. Within a shared calendar, its events only.
 */
export const EventSearchParamsSchema = z.object({
  search: z.string().trim().min(1).max(100),
});

export type EventSearchParams = z.infer<typeof EventSearchParamsSchema>;

/** The most events (series) one search answers, per provider. */
export const MAX_EVENT_SEARCH_RESULTS = 200;

/** A text as it is searched: lower case, without accents. */
export function searchKey(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

/** The words of a search, as `searchKey` compares them. */
export function searchWords(search: string): string[] {
  return searchKey(search).split(/\s+/).filter(Boolean);
}

/**
 * How an event matches a search: `0` when its title holds every word, `1` when its title,
 * location and notes hold them together, `undefined` when it does not match. Lower ranks first.
 */
export function eventSearchRank(
  event: Pick<CalendarEvent, 'title' | 'location' | 'description'>,
  search: string,
): 0 | 1 | undefined {
  const words = searchWords(search);
  if (words.length === 0) return undefined;
  const title = searchKey(event.title);
  if (words.every((word) => title.includes(word))) return 0;
  const all = [title, searchKey(event.location ?? ''), searchKey(event.description ?? '')];
  return words.every((word) => all.some((text) => text.includes(word))) ? 1 : undefined;
}

/** The event's own operations, and what they take and answer. */
export const EVENT_OPERATIONS = {
  /** POST `OccurrenceDeletion`: removes one occurrence of a series → 204. */
  deleteOccurrence: 'delete-occurrence',
} as const;

export const OccurrenceDeletionSchema = z.object({
  /** The start of the occurrence to remove, as expanded. */
  start: z.iso.datetime({ offset: true }),
});

export type OccurrenceDeletion = z.infer<typeof OccurrenceDeletionSchema>;

export const eventType = defineEntityType({
  id: EVENT_TYPE_ID,
  version: 1,
  parent: CALENDAR_TYPE_ID,
  titleFields: ['title'],
  data: CalendarEventSchema,
  permissions: { read: null, write: 'read', share: 'read' },
  operations: {
    list: 'read',
    read: 'read',
    create: 'write',
    update: 'write',
    delete: 'write',
    [EVENT_OPERATIONS.deleteOccurrence]: 'write',
  },
  messages: {
    en: {
      name: 'Event',
      plural: 'Events',
      permissions: {
        read: { label: 'View events', description: 'See events and their details.' },
        write: { label: 'Edit events', description: 'Create, change and delete events.' },
        share: { label: 'Share events', description: 'Share events with other people.' },
      },
      operations: {
        list: 'List events',
        read: 'View an event',
        create: 'Create events',
        update: 'Edit events',
        delete: 'Delete events',
        [EVENT_OPERATIONS.deleteOccurrence]: 'Delete one occurrence',
      },
    },
    fr: {
      name: 'Événement',
      plural: 'Événements',
      permissions: {
        read: {
          label: 'Voir les événements',
          description: 'Voir les événements et leurs détails.',
        },
        write: {
          label: 'Modifier les événements',
          description: 'Créer, modifier et supprimer des événements.',
        },
        share: {
          label: 'Partager les événements',
          description: "Partager des événements avec d'autres personnes.",
        },
      },
      operations: {
        list: 'Lister les événements',
        read: 'Voir un événement',
        create: 'Créer des événements',
        update: 'Modifier des événements',
        delete: 'Supprimer des événements',
        [EVENT_OPERATIONS.deleteOccurrence]: 'Supprimer une occurrence',
      },
    },
  },
});
