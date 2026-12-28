import {
  type CalendarEvent,
  type CalendarEventInput,
  type EventGuestInput,
  type Recurrence,
  type RecurrenceFrequency,
  type Reminder,
  WEEKDAYS,
  type Weekday,
} from '@ismou-workspace/calendar-contracts';
import { addDays, addMinutes, differenceInCalendarDays, format, set, startOfDay } from 'date-fns';
import { fromWall, toWall } from '../time/zone';

/** What the form edits: days and times in the wall clock of the event's zone. */
export interface EventForm {
  title: string;
  /** `entityKey` of the calendar it goes in. */
  calendarKey: string;
  allDay: boolean;
  startDate: Date;
  /** `HH:mm`. */
  startTime: string;
  /** The last day, included. */
  endDate: Date;
  endTime: string;
  location: string;
  notes: string;
  guests: EventGuestInput[];
  frequency: 'never' | RecurrenceFrequency;
  interval: string;
  weekdays: Weekday[];
  endKind: 'never' | 'until' | 'count';
  untilDate: Date;
  count: string;
  /** The reader's own reminder; `default` follows their settings. */
  reminder: Reminder | 'default';
}

const TIME = 'HH:mm';

export const weekdayOf = (day: Date): Weekday => WEEKDAYS[(day.getDay() + 6) % 7] as Weekday;

const withTime = (day: Date, time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return set(startOfDay(day), { hours, minutes });
};

export const startOfForm = (form: EventForm) =>
  withTime(form.startDate, form.allDay ? '00:00' : form.startTime);

/** Exclusive, as the event's. */
export const endOfForm = (form: EventForm) =>
  form.allDay ? addDays(startOfDay(form.endDate), 1) : withTime(form.endDate, form.endTime);

/** A new event at `start`, until `end` or for the default length. */
export function newForm({
  calendarKey,
  start,
  end,
  allDay = false,
  length,
  title = '',
  guests = [],
}: {
  calendarKey: string;
  start: Date;
  end?: Date | undefined;
  allDay?: boolean | undefined;
  /** Minutes. */
  length: number;
  title?: string | undefined;
  guests?: EventGuestInput[] | undefined;
}): EventForm {
  const last = end ?? (allDay ? addDays(startOfDay(start), 1) : addMinutes(start, length));
  return {
    title,
    calendarKey,
    allDay,
    startDate: startOfDay(start),
    startTime: format(start, TIME),
    endDate: startOfDay(allDay ? addDays(last, -1) : last),
    endTime: format(last, TIME),
    location: '',
    notes: '',
    guests,
    frequency: 'never',
    interval: '1',
    weekdays: [weekdayOf(start)],
    endKind: 'never',
    untilDate: addDays(startOfDay(start), 30),
    count: '10',
    reminder: 'default',
  };
}

/** The form of an event, or of one occurrence of it (its wall-clock `span`). */
export function formOfEvent(
  event: CalendarEvent,
  calendarKey: string,
  span: { start: Date; end: Date },
): EventForm {
  const { recurrence } = event;
  const base = newForm({
    calendarKey,
    start: span.start,
    end: span.end,
    allDay: event.allDay,
    length: 60,
    title: event.title,
    guests: event.guests.map(({ name, address }) => ({ name, address })),
  });
  return {
    ...base,
    location: event.location ?? '',
    notes: event.description ?? '',
    frequency: recurrence?.frequency ?? 'never',
    interval: String(recurrence?.interval ?? 1),
    weekdays: recurrence?.weekdays.length ? recurrence.weekdays : base.weekdays,
    endKind: recurrence?.end.kind ?? 'never',
    untilDate:
      recurrence?.end.kind === 'until'
        ? new Date(`${recurrence.end.date}T00:00:00`)
        : base.untilDate,
    count: recurrence?.end.kind === 'count' ? String(recurrence.end.count) : base.count,
    reminder: 'default',
  };
}

/** The wall-clock span of an event's own instants, in its zone. */
export function spanInZone(event: CalendarEvent, start = event.start, end = event.end) {
  return { start: toWall(start, event.timeZone), end: toWall(end, event.timeZone) };
}

export type FormError = 'titleMissing' | 'titleLong' | 'interval' | 'count' | 'end' | 'lastDay';

export interface FormErrors {
  title?: FormError;
  interval?: FormError;
  count?: FormError;
  end?: FormError;
}

const whole = (text: string, max: number) => {
  const value = Number(text);
  return Number.isInteger(value) && value >= 1 && value <= max;
};

export function validate(form: EventForm): FormErrors {
  const errors: FormErrors = {};
  const title = form.title.trim();
  if (!title) errors.title = 'titleMissing';
  else if (title.length > 200) errors.title = 'titleLong';
  if (form.endDate < form.startDate) errors.end = 'lastDay';
  else if (!form.allDay && endOfForm(form) <= startOfForm(form)) errors.end = 'end';
  if (form.frequency !== 'never') {
    if (!whole(form.interval, 99)) errors.interval = 'interval';
    if (form.endKind === 'count' && !whole(form.count, 999)) errors.count = 'count';
  }
  return errors;
}

export function recurrenceOf(form: EventForm, previous?: Recurrence | null): Recurrence | null {
  if (form.frequency === 'never') return null;
  return {
    frequency: form.frequency,
    interval: Number(form.interval),
    weekdays: form.frequency === 'weekly' ? form.weekdays : [],
    // A weekday of the month, as received, stays while the series stays monthly.
    nth: form.frequency === 'monthly' ? (previous?.nth ?? null) : null,
    end:
      form.endKind === 'until'
        ? { kind: 'until', date: format(form.untilDate, 'yyyy-MM-dd') }
        : form.endKind === 'count'
          ? { kind: 'count', count: Number(form.count) }
          : { kind: 'never' },
  };
}

/** What a provider takes: instants of `zone`, where the event's times are meant. */
export function inputOf(
  form: EventForm,
  zone: string,
  previous?: CalendarEvent,
): CalendarEventInput {
  return {
    title: form.title.trim(),
    description: form.notes.trim() || null,
    location: form.location.trim() || null,
    allDay: form.allDay,
    start: fromWall(startOfForm(form), zone).toISOString(),
    end: fromWall(endOfForm(form), zone).toISOString(),
    timeZone: zone,
    recurrence: recurrenceOf(form, previous?.recurrence),
    guests: form.guests,
  };
}

/**
 * The form of one occurrence applied to the whole series: the move from the opened occurrence is
 * applied to the series' first start, in wall-clock time, keeping the length; weekdays turn by as
 * many days.
 */
export function wholeSeries(
  form: EventForm,
  series: CalendarEvent,
  opened: { start: Date },
): EventForm {
  const first = spanInZone(series).start;
  const shift = differenceInCalendarDays(form.startDate, opened.start);
  const startDate = addDays(startOfDay(first), shift);
  const length = differenceInCalendarDays(form.endDate, form.startDate);
  const turn = ((shift % 7) + 7) % 7;
  return {
    ...form,
    startDate,
    endDate: addDays(startDate, length),
    weekdays:
      turn === 0
        ? form.weekdays
        : form.weekdays.map((day) => WEEKDAYS[(WEEKDAYS.indexOf(day) + turn) % 7] as Weekday),
  };
}

/** Whether what changed means the changed or removed occurrences of a series are dropped. */
export function losesExceptions(before: CalendarEvent, after: CalendarEventInput): boolean {
  if (before.exceptions.length === 0) return false;
  return (
    Date.parse(before.start) !== Date.parse(after.start) ||
    Date.parse(before.end) !== Date.parse(after.end) ||
    before.allDay !== after.allDay ||
    before.timeZone !== after.timeZone ||
    JSON.stringify(before.recurrence) !== JSON.stringify(after.recurrence)
  );
}
