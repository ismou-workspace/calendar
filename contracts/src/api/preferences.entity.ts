import { z } from 'zod';
import { AVAILABILITY_TYPE_ID } from '../availability.type.ts';
import { CALENDAR_TYPE_ID, CalendarColorSchema } from '../calendar.type.ts';
import { ReminderSchema } from '../event.type.ts';
import { TimeZoneSchema } from '../recurrence.ts';

export const WEEK_STARTS = ['monday', 'sunday', 'saturday'] as const;
export type WeekStart = (typeof WEEK_STARTS)[number];

/** Minutes a new event lasts. */
export const EVENT_LENGTHS = [30, 60, 120] as const;
export type EventLength = (typeof EVENT_LENGTHS)[number];

/** A calendar of any provider and owner, or the busy times of one. */
export const CalendarReferenceSchema = z.object({
  type: z.enum([CALENDAR_TYPE_ID, AVAILABILITY_TYPE_ID]),
  providerId: z.string().min(1),
  ownerId: z.string().min(1),
  id: z.string().min(1).max(300),
});

export type CalendarReference = z.infer<typeof CalendarReferenceSchema>;

export const MAX_HIDDEN_CALENDARS = 500;

export const CalendarPreferencesSchema = z.object({
  weekStart: z.enum(WEEK_STARTS),
  eventLength: z.literal(EVENT_LENGTHS),
  birthdays: z.boolean(),
  birthdaysColor: CalendarColorSchema,
  reminder: ReminderSchema,
  /** `null`: the device's. */
  timeZone: TimeZoneSchema.nullable(),
  hidden: z.array(CalendarReferenceSchema).max(MAX_HIDDEN_CALENDARS),
});

export type CalendarPreferences = z.infer<typeof CalendarPreferencesSchema>;

/** What the page itself changes. The rest is changed in Settings. */
export const CalendarPreferencesInputSchema = z
  .object({
    birthdays: z.boolean(),
    birthdaysColor: CalendarColorSchema,
    hidden: z.array(CalendarReferenceSchema).max(MAX_HIDDEN_CALENDARS),
    /** What the page sees: reminders are computed and written with them. */
    deviceTimeZone: TimeZoneSchema,
    language: z.enum(['en', 'fr']),
  })
  .partial();

export type CalendarPreferencesInput = z.input<typeof CalendarPreferencesInputSchema>;
