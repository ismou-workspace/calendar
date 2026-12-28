import { defineEntityType, TINTS, TintSchema } from '@ismou-workspace/contracts';
import { z } from 'zod';

/*
 * `calendar.calendar`: a calendar, whoever provides it (the calendar app, a Google bridge). Its
 * events are `calendar.event`s whose parent it is: sharing a calendar shares its events, the
 * permissions inheriting by name.
 */

export const CALENDAR_TYPE_ID = 'calendar.calendar';

/** The colours a calendar can take: the six tints. */
export const CALENDAR_COLORS = TINTS;
export const CalendarColorSchema = TintSchema;
export type CalendarColor = z.infer<typeof CalendarColorSchema>;

/** Who emails a calendar's guests: this app when asked; the source by itself; nobody. */
export const CALENDAR_INVITES = ['ask', 'source', 'none'] as const;
export type CalendarInvites = (typeof CALENDAR_INVITES)[number];

/** A calendar's data (its id, owner and dates are the envelope's). */
export const CalendarSchema = z.object({
  name: z.string(),
  /** The reader's own colour when they chose one, else the calendar's. */
  color: CalendarColorSchema,
  invites: z.enum(CALENDAR_INVITES).default('none'),
});

export type Calendar = z.infer<typeof CalendarSchema>;

/**
 * Creating or changing a calendar (the body of `create` and `update`). A colour set by anyone
 * but the owner is their own: the owner's stays.
 */
export const CalendarInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: CalendarColorSchema,
});

export type CalendarInput = z.input<typeof CalendarInputSchema>;
export type CalendarFields = z.output<typeof CalendarInputSchema>;

/** What `create` takes as a tool: a colour is chosen when none is said. */
export const CreateCalendarToolSchema = CalendarInputSchema.partial({ color: true });

/** The calendar's own operations, and what they take and answer. */
export const CALENDAR_OPERATIONS = {
  /** POST `CalendarPersonalization` → 204. The reader's colour; `null`: the calendar's. */
  personalize: 'personalize',
  /** POST → 204. Hides the calendar and its events; `restore` brings them back for 24 hours. */
  trash: 'trash',
  /** POST → 204. */
  restore: 'restore',
  /** GET → the whole calendar as an `.ics` file: every event, series whole, trashed ones left out. */
  export: 'export',
  /** POST multipart (`file`: an `.ics`) → `ImportResult`. */
  import: 'import',
  /** POST `ImportReference` → 204: trashes what an import added. */
  undoImport: 'undo-import',
} as const;

export const CalendarPersonalizationSchema = z.object({ color: CalendarColorSchema.nullable() });

export type CalendarPersonalization = z.infer<typeof CalendarPersonalizationSchema>;

/** The largest `.ics` file imported, and the most events of one. */
export const MAX_ICS_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_ICS_IMPORT_EVENTS = 5000;

export const ImportResultSchema = z.object({
  batch: z.string(),
  added: z.int(),
  updated: z.int(),
  skipped: z.int(),
  /** Events kept with their first date only: their rule can't be kept. */
  simplified: z.int(),
});

export type ImportResult = z.infer<typeof ImportResultSchema>;

export const ImportReferenceSchema = z.object({ batch: z.string().min(1) });

export type ImportReference = z.infer<typeof ImportReferenceSchema>;

export const calendarType = defineEntityType({
  id: CALENDAR_TYPE_ID,
  version: 1,
  parent: null,
  titleFields: ['name'],
  data: CalendarSchema,
  permissions: { read: null, write: 'read', share: 'read' },
  operations: {
    list: 'read',
    read: 'read',
    create: 'write',
    update: 'write',
    delete: 'write',
    [CALENDAR_OPERATIONS.personalize]: 'read',
    [CALENDAR_OPERATIONS.trash]: 'write',
    [CALENDAR_OPERATIONS.restore]: 'write',
    [CALENDAR_OPERATIONS.export]: 'read',
    [CALENDAR_OPERATIONS.import]: 'write',
    [CALENDAR_OPERATIONS.undoImport]: 'write',
  },
  view: { shape: 'record', title: { field: 'name' }, tint: { field: 'color' } },
  tools: {
    create: {
      description: 'Create a calendar.',
      input: CreateCalendarToolSchema,
      permission: 'write',
      target: 'none',
      effect: 'change',
      preview: { shape: 'record', title: { field: 'name' }, tint: { field: 'color' } },
    },
  },
  messages: {
    en: {
      name: 'Calendar',
      plural: 'Calendars',
      permissions: {
        read: { label: 'View calendars', description: 'See calendars and their events.' },
        write: {
          label: 'Edit calendars',
          description: 'Create, rename and delete calendars, and their events.',
        },
        share: { label: 'Share calendars', description: 'Share calendars with other people.' },
      },
      operations: {
        list: 'List calendars',
        read: 'View a calendar',
        create: 'Create calendars',
        update: 'Rename calendars',
        delete: 'Delete calendars for good',
        personalize: 'Choose your own colour',
        trash: 'Delete calendars',
        restore: 'Put back deleted calendars',
        export: 'Export a calendar to a file',
        import: 'Import events from a file',
        'undo-import': 'Undo an import',
      },
      tools: {
        create: {
          name: 'Create calendars',
          done: 'Created “{title}”. You can delete it in Calendar.',
        },
      },
      fields: { name: 'Name', color: 'Colour' },
    },
    fr: {
      name: 'Agenda',
      plural: 'Agendas',
      permissions: {
        read: { label: 'Voir les agendas', description: 'Voir les agendas et leurs événements.' },
        write: {
          label: 'Modifier les agendas',
          description: 'Créer, renommer et supprimer des agendas, et leurs événements.',
        },
        share: {
          label: 'Partager les agendas',
          description: 'Partager des agendas avec d’autres personnes.',
        },
      },
      operations: {
        list: 'Lister les agendas',
        read: 'Voir un agenda',
        create: 'Créer des agendas',
        update: 'Renommer des agendas',
        delete: 'Supprimer définitivement des agendas',
        personalize: 'Choisir votre couleur',
        trash: 'Supprimer des agendas',
        restore: 'Remettre des agendas supprimés',
        export: 'Exporter un agenda vers un fichier',
        import: 'Importer des événements depuis un fichier',
        'undo-import': 'Annuler un import',
      },
      tools: {
        create: {
          name: 'Créer des agendas',
          done: '« {title} » créé. Vous pouvez le supprimer dans Agenda.',
        },
      },
      fields: { name: 'Nom', color: 'Couleur' },
    },
  },
});
