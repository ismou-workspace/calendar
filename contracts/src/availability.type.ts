import { defineEntityType } from '@ismou-workspace/contracts';
import { z } from 'zod';
import { CalendarColorSchema } from './calendar.type.ts';

/*
 * `calendar.availability`: when someone is busy, not what they do. A second type over a calendar,
 * with the same id: sharing it gives the busy times only. The owner's own `list` is empty, it is
 * reached through a share.
 */

export const AVAILABILITY_TYPE_ID = 'calendar.availability';

export const AvailabilitySchema = z.object({ name: z.string(), color: CalendarColorSchema });

export type Availability = z.infer<typeof AvailabilitySchema>;

export const AVAILABILITY_OPERATIONS = {
  /** GET `?from&to` (100 days at most) → `BusyTimes`. */
  busyTimes: 'busy-times',
  /** POST `CalendarPersonalization` → 204. */
  personalize: 'personalize',
} as const;

export const MAX_BUSY_TIMES = 5000;

/** Occurrences expanded and merged: nothing says what they are, or how many. */
export const BusyTimesSchema = z.object({
  busy: z
    .array(
      z.object({
        start: z.iso.datetime({ offset: true }),
        end: z.iso.datetime({ offset: true }),
        allDay: z.boolean(),
      }),
    )
    .max(MAX_BUSY_TIMES),
});

export type BusyTimes = z.infer<typeof BusyTimesSchema>;

export const availabilityType = defineEntityType({
  id: AVAILABILITY_TYPE_ID,
  version: 1,
  parent: null,
  titleFields: ['name'],
  data: AvailabilitySchema,
  permissions: { read: null, share: 'read' },
  operations: {
    list: 'read',
    read: 'read',
    [AVAILABILITY_OPERATIONS.busyTimes]: 'read',
    [AVAILABILITY_OPERATIONS.personalize]: 'read',
  },
  view: { shape: 'record', title: { field: 'name' }, tint: { field: 'color' } },
  messages: {
    en: {
      name: 'Busy times',
      plural: 'Busy times',
      permissions: {
        read: {
          label: 'See busy times',
          description: 'See when someone is busy, not what they do.',
        },
        share: {
          label: 'Share busy times',
          description: 'Share when you are busy with other people.',
        },
      },
      operations: {
        list: 'List busy times',
        read: 'View busy times',
        'busy-times': 'See the busy hours',
        personalize: 'Choose your own colour',
      },
    },
    fr: {
      name: 'Disponibilités',
      plural: 'Disponibilités',
      permissions: {
        read: {
          label: 'Voir les heures prises',
          description: 'Voir quand une personne est prise, pas ce qu’elle fait.',
        },
        share: {
          label: 'Partager les heures prises',
          description: 'Partager vos heures prises avec d’autres personnes.',
        },
      },
      operations: {
        list: 'Lister les disponibilités',
        read: 'Voir des disponibilités',
        'busy-times': 'Voir les heures prises',
        personalize: 'Choisir votre couleur',
      },
    },
  },
});
