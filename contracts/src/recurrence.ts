import { z } from 'zod';

/* How an event repeats, and the time zones it is meant in. */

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

/** A weekday of the month: the second Tuesday, the last (`-1`) Friday. */
export const NthWeekdaySchema = z.object({
  week: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(-1)]),
  day: WeekdaySchema,
});

export type NthWeekday = z.infer<typeof NthWeekdaySchema>;

/** How an event repeats (a subset of RFC 5545 rules the interface can edit). */
export const RecurrenceSchema = z
  .object({
    frequency: RecurrenceFrequencySchema,
    /** Every `interval` days, weeks, months or years. */
    interval: z.int().min(1).max(99).default(1),
    /** Weekly only: the days it happens on; the start's day when empty. */
    weekdays: z.array(WeekdaySchema).max(7).default([]),
    /** Monthly only: a weekday of the month rather than the start's day of the month. */
    nth: NthWeekdaySchema.nullable().default(null),
    end: RecurrenceEndSchema.default({ kind: 'never' }),
  })
  .refine(({ frequency, nth }) => nth === null || frequency === 'monthly', {
    message: 'Only a monthly series repeats on a weekday of the month.',
    path: ['nth'],
  })
  .refine(({ nth, weekdays }) => nth === null || weekdays.length === 0, {
    message: 'A weekday of the month takes no other weekdays.',
    path: ['weekdays'],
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
