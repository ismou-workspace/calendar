import { z } from 'zod';
import { GuestListSchema, ReplySchema } from './guests.ts';
import { RecurrenceSchema, TimeZoneSchema } from './recurrence.ts';

/*
 * The inputs of `calendar.event`'s tools: only what makes sense to say. The calendar a new event
 * goes in (`parent`) and the event acted on (`ref`) are the call's own.
 */

const instant = z.iso.datetime({ offset: true });

const optionalText = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .nullish()
    .transform((value) => (value ? value : null));

const occurrence = instant
  .optional()
  .describe('The start of one occurrence of a series. Left out: the whole series.');

const times = {
  start: instant,
  end: instant.describe('Exclusive.'),
  allDay: z.boolean().default(false),
  timeZone: TimeZoneSchema.describe('IANA time zone, e.g. Europe/Paris.'),
};

export const ScheduleSchema = z.object({
  title: z.string().trim().min(1).max(200),
  ...times,
  location: optionalText(200),
  notes: optionalText(4000),
  guests: GuestListSchema.default([]).describe('Guests are emailed only once the person agrees.'),
  recurrence: RecurrenceSchema.nullable().default(null),
});

export const RescheduleSchema = z.object({ ...times, occurrence });

export const EditEventSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  location: z.string().trim().max(200).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
  guests: GuestListSchema.optional(),
  occurrence,
});

/** What `cancel` and `restore` take. */
export const CancelEventSchema = z.object({ occurrence });

export const RespondToolSchema = z.object({ answer: ReplySchema, occurrence });

export type ScheduleTool = z.infer<typeof ScheduleSchema>;
export type RescheduleTool = z.infer<typeof RescheduleSchema>;
export type EditEventTool = z.infer<typeof EditEventSchema>;
export type CancelEventTool = z.infer<typeof CancelEventSchema>;
export type RespondTool = z.infer<typeof RespondToolSchema>;
