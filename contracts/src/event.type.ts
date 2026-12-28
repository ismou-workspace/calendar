import { defineEntityType, EntityIdSchema } from '@ismou-workspace/contracts';
import { z } from 'zod';
import { CALENDAR_TYPE_ID, CalendarColorSchema } from './calendar.type.ts';
import {
  CancelEventSchema,
  EditEventSchema,
  RescheduleSchema,
  RespondToolSchema,
  ScheduleSchema,
} from './event.tools.ts';
import { AnswerSchema, EventGuestSchema, GuestListSchema, ReplySchema } from './guests.ts';
import { RecurrenceSchema, TimeZoneSchema } from './recurrence.ts';

/*
 * `calendar.event`: an event in a calendar (its parent), whoever provides it. A repeating event
 * is one entity with its rule; lists return series whole and clients expand them
 * (`expandOccurrences`). An occurrence changed alone is an event of its own (`series`).
 */

export const EVENT_TYPE_ID = 'calendar.event';

/** When someone wants to be reminded of an event. */
export const REMINDERS = ['10-minutes', '1-hour', 'evening-before', 'none'] as const;
export const ReminderSchema = z.enum(REMINDERS);
export type Reminder = z.infer<typeof ReminderSchema>;

/** Who created an event, and through which app. */
export const EventProvenanceSchema = z.object({
  accountId: z.string(),
  appId: z.string().min(1),
});

/** The most occurrences a list names for one series. */
export const MAX_LISTED_OCCURRENCES = 100;

const instant = z.iso.datetime({ offset: true });

/** An event's data (its id, calendar, owner and dates are the envelope's). */
export const CalendarEventSchema = z.object({
  title: z.string(),
  description: z.string().nullable(),
  location: z.string().nullable(),
  /** All-day events cover whole days of `timeZone`: `start` and `end` are midnights there. */
  allDay: z.boolean(),
  /** The first occurrence's start and end; `end` is exclusive. */
  start: instant,
  end: instant,
  /** Where its times are meant: a series keeps its wall-clock time across daylight saving. */
  timeZone: z.string(),
  recurrence: RecurrenceSchema.nullable(),
  /** Starts of the occurrences removed from the series, or changed alone. */
  exceptions: z.array(instant),
  /** On a list asked with a range: the starts of the series' occurrences in it. */
  occurrences: z.array(instant).max(MAX_LISTED_OCCURRENCES).optional(),
  guests: z.array(EventGuestSchema).max(50).default([]),
  /** Set on an occurrence changed alone: its series, and the start it replaces there. */
  series: z.object({ id: EntityIdSchema, start: instant }).nullable().default(null),
  /** Its calendar's colour, for the reader. */
  color: CalendarColorSchema.default('blue'),
  /** What will remind the reader. `null`: this provider doesn't say. */
  reminder: ReminderSchema.nullable().default(null),
  /** Who invited the person; `null`: the event is theirs. */
  organizer: z.object({ name: z.string().nullable(), address: z.email() }).nullable().default(null),
  /** The person's answer, on an event they were invited to. */
  answer: AnswerSchema.nullable().default(null),
  /** Its guests haven't been told of its last change. */
  untold: z.boolean().default(false),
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
    guests: GuestListSchema.default([]),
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
    guests: event.guests.map(({ name, address }) => ({ name, address })),
  };
}

/** The most events one list answers, per provider. */
export const MAX_EVENT_SEARCH_RESULTS = 200;

const limit = z.coerce.number().int().min(1).max(MAX_EVENT_SEARCH_RESULTS).optional();

/*
 * A list takes exactly one of three forms: a range, words, or people. Within a shared calendar,
 * its events only. The last two answer events to come soonest first, then past ones latest
 * first, those matching by their title before the others.
 */

/** The events overlapping `[from, to)`, series included whole (the client expands them). */
export const EventListParamsSchema = z
  .object({ from: instant, to: instant, limit })
  .refine(({ from, to }) => Date.parse(to) > Date.parse(from), {
    message: 'The range ends after it starts.',
  });

export type EventListParams = z.infer<typeof EventListParamsSchema>;

/** The longest range one list asks: a month view and its edges, with room to spare. */
export const MAX_EVENT_RANGE_DAYS = 100;

/**
 * The events (series whole) at any date whose title, location, notes or guests hold every word
 * of `search`, in lower case and without accents (`eventSearchRank`).
 */
export const EventSearchParamsSchema = z.object({
  search: z.string().trim().min(1).max(100),
  limit,
});

export type EventSearchParams = z.infer<typeof EventSearchParamsSchema>;

/** The most addresses `with` takes. */
export const MAX_EVENT_WITH_ADDRESSES = 10;

/** The events having one of these addresses among their guests. */
export const EventWithParamsSchema = z.object({
  with: z
    .string()
    .trim()
    .min(3)
    .max(2600)
    .transform((value, context) => {
      const addresses = value.split(',').map((address) => address.trim().toLowerCase());
      if (addresses.length > MAX_EVENT_WITH_ADDRESSES) {
        context.addIssue({ code: 'custom', message: 'Too many addresses.' });
      }
      return addresses;
    }),
  limit,
});

export type EventWithParams = z.input<typeof EventWithParamsSchema>;

/** What Artemis is told a list takes besides words and a limit. */
const AssistantListParamsSchema = z.object({
  from: instant.optional().describe('With `to`: the events of this range, 100 days at most.'),
  to: instant.optional().describe('The end of the range, exclusive.'),
  with: z
    .string()
    .optional()
    .describe('Email addresses, comma separated, 10 at most: events with one as a guest.'),
});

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
 * location, notes and guests hold them together, `undefined` when it does not match. Lower ranks
 * first.
 */
export function eventSearchRank(
  event: Pick<CalendarEvent, 'title' | 'location' | 'description' | 'guests'>,
  search: string,
): 0 | 1 | undefined {
  const words = searchWords(search);
  if (words.length === 0) return undefined;
  const title = searchKey(event.title);
  if (words.every((word) => title.includes(word))) return 0;
  const all = [
    title,
    searchKey(event.location ?? ''),
    searchKey(event.description ?? ''),
    ...event.guests.flatMap(({ name, address }) => [searchKey(name ?? ''), address ?? '']),
  ];
  return words.every((word) => all.some((text) => text.includes(word))) ? 1 : undefined;
}

/** The event's own operations, and what they take and answer. */
export const EVENT_OPERATIONS = {
  /** POST `OccurrenceReference` → 204. Removes one occurrence of a series. */
  deleteOccurrence: 'delete-occurrence',
  /** POST `OccurrenceUpdate` → `Entity`: the occurrence, as an event of its own. */
  updateOccurrence: 'update-occurrence',
  /** POST `OccurrenceReference` → 204. Puts back an occurrence removed or changed. */
  restoreOccurrence: 'restore-occurrence',
  /** POST `EventReminder` → 204. The reader's reminder; `null` follows their settings. */
  remind: 'remind',
  /** POST → 204. Hidden; `restore` brings it back for 24 hours. */
  trash: 'trash',
  /** POST → 204. */
  restore: 'restore',
  /** POST `EventNotification` → `NotificationOutcome`: tells the guests what changed. */
  notify: 'notify',
  /** POST `EventResponse` → `Entity`: the person's answer to an invitation. */
  respond: 'respond',
} as const;

export const OccurrenceReferenceSchema = z.object({
  /** The start of the occurrence, as expanded from the series. */
  start: instant,
});

export type OccurrenceReference = z.infer<typeof OccurrenceReferenceSchema>;

export const OccurrenceUpdateSchema = z.object({
  start: instant,
  /** The whole event the occurrence becomes. It doesn't repeat. */
  event: CalendarEventInputSchema.refine(({ recurrence }) => recurrence === null, {
    message: 'An occurrence does not repeat.',
    path: ['recurrence'],
  }),
});

export type OccurrenceUpdate = z.input<typeof OccurrenceUpdateSchema>;

export const EventReminderSchema = z.object({ reminder: ReminderSchema.nullable() });

export type EventReminder = z.infer<typeof EventReminderSchema>;

export const EventNotificationSchema = z.object({ occurrence: instant.optional() });

export type EventNotification = z.infer<typeof EventNotificationSchema>;

export const NotificationOutcomeSchema = z.object({ state: z.enum(['queued', 'nothing']) });

export type NotificationOutcome = z.infer<typeof NotificationOutcomeSchema>;

export const EventResponseSchema = z.object({
  answer: ReplySchema,
  occurrence: instant.optional(),
});

export type EventResponse = z.infer<typeof EventResponseSchema>;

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
    [EVENT_OPERATIONS.updateOccurrence]: 'write',
    [EVENT_OPERATIONS.restoreOccurrence]: 'write',
    [EVENT_OPERATIONS.remind]: 'read',
    [EVENT_OPERATIONS.trash]: 'write',
    [EVENT_OPERATIONS.restore]: 'write',
    [EVENT_OPERATIONS.notify]: 'write',
    [EVENT_OPERATIONS.respond]: 'write',
  },
  view: {
    shape: 'event',
    title: { field: 'title' },
    start: { field: 'start' },
    end: { field: 'end' },
    allDay: { field: 'allDay' },
    timeZone: { field: 'timeZone' },
    place: { field: 'location' },
    tint: { field: 'color' },
  },
  searchable: true,
  listParams: AssistantListParamsSchema,
  lostInMove: [
    { field: 'exceptions', message: 'lostExceptions' },
    { field: 'reminder', message: 'lostReminder' },
    { field: 'organizer', message: 'lostOrganizer' },
    { field: 'answer', message: 'lostAnswer' },
  ],
  tools: {
    schedule: {
      description: 'Add an event to a calendar.',
      input: ScheduleSchema,
      permission: 'write',
      target: 'parent',
      effect: 'change',
      preview: {
        shape: 'event',
        title: { field: 'title' },
        start: { field: 'start' },
        end: { field: 'end' },
        allDay: { field: 'allDay' },
        timeZone: { field: 'timeZone' },
        place: { field: 'location' },
      },
    },
    reschedule: {
      description: 'Move an event, or one occurrence of a series, to other times.',
      input: RescheduleSchema,
      permission: 'write',
      target: 'entity',
      effect: 'change',
      preview: {
        shape: 'event',
        start: { field: 'start' },
        end: { field: 'end' },
        allDay: { field: 'allDay' },
        timeZone: { field: 'timeZone' },
      },
    },
    edit: {
      description: 'Change the title, place, notes or guests of an event.',
      input: EditEventSchema,
      permission: 'write',
      target: 'entity',
      effect: 'change',
    },
    cancel: {
      description: 'Remove an event, or one occurrence of a series.',
      input: CancelEventSchema,
      permission: 'write',
      target: 'entity',
      effect: 'trash',
    },
    restore: {
      description: 'Put back an event or an occurrence removed or changed just before.',
      input: CancelEventSchema,
      permission: 'write',
      target: 'entity',
      effect: 'change',
    },
    respond: {
      description: 'Answer an invitation: the organizer is told by email.',
      input: RespondToolSchema,
      permission: 'write',
      target: 'entity',
      effect: 'send',
    },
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
        delete: 'Delete events for good',
        'delete-occurrence': 'Delete one occurrence',
        'update-occurrence': 'Change one occurrence',
        'restore-occurrence': 'Put back an occurrence',
        remind: 'Choose your reminder',
        trash: 'Delete events',
        restore: 'Put back deleted events',
        notify: 'Tell the guests',
        respond: 'Answer an invitation',
      },
      tools: {
        schedule: { name: 'Add events', done: 'Added “{title}”' },
        reschedule: { name: 'Move events', done: 'Moved “{title}”' },
        edit: { name: 'Change events', done: 'Changed “{title}”' },
        cancel: { name: 'Remove events', done: 'Removed “{title}”' },
        restore: { name: 'Put back events', done: 'Put back “{title}”' },
        respond: { name: 'Answer invitations', done: 'Answered “{title}”' },
      },
      texts: {
        lostExceptions: 'Occurrences you removed will come back.',
        lostReminder: 'Its reminder will be lost.',
        lostOrganizer: 'It will no longer say who organizes it.',
        lostAnswer: 'Your answer will be lost.',
      },
      fields: {
        title: 'Title',
        start: 'Starts',
        end: 'Ends',
        allDay: 'All day',
        timeZone: 'Time zone',
        location: 'Place',
        notes: 'Notes',
        guests: 'Guests',
        recurrence: 'Repeats',
        occurrence: 'Occurrence',
        answer: 'Answer',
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
          description: 'Partager des événements avec d’autres personnes.',
        },
      },
      operations: {
        list: 'Lister les événements',
        read: 'Voir un événement',
        create: 'Créer des événements',
        update: 'Modifier des événements',
        delete: 'Supprimer définitivement des événements',
        'delete-occurrence': 'Supprimer une occurrence',
        'update-occurrence': 'Modifier une occurrence',
        'restore-occurrence': 'Remettre une occurrence',
        remind: 'Choisir votre rappel',
        trash: 'Supprimer des événements',
        restore: 'Remettre des événements supprimés',
        notify: 'Prévenir les invités',
        respond: 'Répondre à une invitation',
      },
      tools: {
        schedule: { name: 'Ajouter des événements', done: '« {title} » ajouté' },
        reschedule: { name: 'Déplacer des événements', done: '« {title} » déplacé' },
        edit: { name: 'Modifier des événements', done: '« {title} » modifié' },
        cancel: { name: 'Retirer des événements', done: '« {title} » retiré' },
        restore: { name: 'Remettre des événements', done: '« {title} » remis' },
        respond: {
          name: 'Répondre aux invitations',
          done: 'Réponse envoyée pour « {title} »',
        },
      },
      texts: {
        lostExceptions: 'Les occurrences supprimées reviendront.',
        lostReminder: 'Son rappel sera perdu.',
        lostOrganizer: 'Son organisateur ne sera plus indiqué.',
        lostAnswer: 'Votre réponse sera perdue.',
      },
      fields: {
        title: 'Titre',
        start: 'Début',
        end: 'Fin',
        allDay: 'Toute la journée',
        timeZone: 'Fuseau horaire',
        location: 'Lieu',
        notes: 'Notes',
        guests: 'Invités',
        recurrence: 'Répétition',
        occurrence: 'Occurrence',
        answer: 'Réponse',
      },
    },
  },
});
