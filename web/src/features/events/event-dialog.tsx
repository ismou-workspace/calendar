import { entityKey, useAppSession } from '@ismou-workspace/app-react';
import { CalendarEventInputSchema, WEEKDAYS } from '@ismou-workspace/calendar-contracts';
import {
  Button,
  CheckboxField,
  ColorDot,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  ErrorAlert,
  FormField,
  FormGrid,
  Inline,
  Input,
  SegmentedControl,
  SelectButton,
  SelectOptions,
  SelectValue,
  Stack,
} from '@ismou-workspace/ui';
import { parseForm } from '@ismou-workspace/web-kit';
import { ArrowSquareOutIcon } from '@phosphor-icons/react';
import { type FormEvent, useMemo, useState } from 'react';
import { useMessages } from '../../translations';
import { groupCalendars } from '../calendars/calendar-groups';
import { useCalendarWorkspace } from '../layout/calendar-workspace';
import { useDateLocale } from '../views/use-date-locale';
import { type EventFormValues, eventInput, eventValues, newEventValues } from './event-form';
import { canSaveIn, eventSavePlan } from './event-save';
import type { CalendarEntity, EventEntity, EventOccurrence } from './occurrences';
import { useDeleteEvent, useSaveEvent, VIEWER_TIME_ZONE } from './use-events';

const FREQUENCIES = ['none', 'daily', 'weekly', 'monthly', 'yearly'] as const;
const END_KINDS = ['never', 'until', 'count'] as const;

/** The weekdays' short names ("Mon", "lun."), in the order of `WEEKDAYS`. */
function useWeekdayLabels(): string[] {
  const locale = useDateLocale();
  return useMemo(() => {
    const short = new Intl.DateTimeFormat(locale.code, { weekday: 'short' });
    // 1 January 2024 was a Monday, like the first of `WEEKDAYS`.
    return WEEKDAYS.map((_, index) => short.format(new Date(2024, 0, 1 + index)));
  }, [locale]);
}

/** The calendars of every provider, in the sidebar's order: the shared ones, then the own. */
function useOrderedCalendars(): CalendarEntity[] {
  const { account, appId } = useAppSession();
  const { calendarList } = useCalendarWorkspace();
  return useMemo(() => {
    if (!calendarList) return [];
    const { shared, providers } = groupCalendars(calendarList, account.id, appId);
    return [...shared, ...providers.flatMap((group) => group.own)];
  }, [calendarList, account.id, appId]);
}

/** The calendar an event goes in: any calendar of any provider it may be saved in. */
function CalendarField({
  event,
  value,
  onValueChange,
  disabled,
  hint,
}: {
  event?: EventEntity;
  value: string;
  onValueChange: (calendarKey: string) => void;
  disabled: boolean;
  hint?: string;
}) {
  const t = useMessages().events;
  const { account } = useAppSession();
  const { calendarList, abilities } = useCalendarWorkspace();
  const calendars = useOrderedCalendars();
  const providerName = (providerId: string) =>
    calendarList?.providers.find((provider) => provider.id === providerId)?.name ?? providerId;
  const optionOf = (calendar: CalendarEntity) => ({
    value: entityKey(calendar),
    label: calendar.data.name,
    icon: <ColorDot color={calendar.data.color} />,
    group:
      calendar.ownerId === account.id
        ? providerName(calendar.providerId)
        : t.sharedIn(providerName(calendar.providerId)),
  });
  const options = calendars
    .filter((calendar) => canSaveIn(event, calendar, abilities))
    .map(optionOf);
  const currentCalendar = calendars.find((calendar) => entityKey(calendar) === value);
  const current = currentCalendar && optionOf(currentCalendar);
  return (
    <FormField label={t.calendar} htmlFor="event-calendar" hint={hint}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SelectButton id="event-calendar" className="self-start" disabled={disabled}>
            {current ? <SelectValue option={current} /> : t.pickCalendar}
          </SelectButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <SelectOptions value={value} options={options} onValueChange={onValueChange} />
        </DropdownMenuContent>
      </DropdownMenu>
    </FormField>
  );
}

interface EventFormProps {
  /** The event edited; a new one without it. */
  event?: EventEntity;
  /** The occurrence opened, for "Delete this one". */
  occurrence?: EventOccurrence;
  initial: EventFormValues;
  onDone: () => void;
}

function EventForm({ event, occurrence, initial, onDone }: EventFormProps) {
  const { common, events: t } = useMessages();
  const weekdayLabels = useWeekdayLabels();
  const { appId } = useAppSession();
  const { calendarList, eventProviders, abilities } = useCalendarWorkspace();
  const calendars = useOrderedCalendars();
  const save = useSaveEvent();
  // The event leaves the views: they show the deletion.
  const remove = useDeleteEvent({ onDeleted: onDone });
  const frequencyOptions = FREQUENCIES.map((value) => ({ value, label: t.frequencies[value] }));
  const endOptions = END_KINDS.map((value) => ({ value, label: t.endKinds[value] }));
  const [values, setValues] = useState(initial);
  // An event keeps the zone it was made in: its times show and save there.
  const timeZone = event?.data.timeZone ?? VIEWER_TIME_ZONE;
  const [errors, setErrors] = useState<Partial<Record<'title' | 'end', string>>>({});
  const set = <Key extends keyof EventFormValues>(key: Key, value: EventFormValues[Key]) =>
    setValues((current) => ({ ...current, [key]: value }));

  const target = calendars.find((calendar) => entityKey(calendar) === values.calendarKey);
  const readOnly = event !== undefined && !abilities.event(event, 'update');
  // Another app's event: it is changed there, through the core.
  const provider = event && eventProviders.find((candidate) => candidate.id === event.providerId);
  const elsewhere = provider && provider.id !== appId ? provider : undefined;
  const plan = target && eventSavePlan(event, target);
  const targetProvider = calendarList?.providers.find(
    (candidate) => candidate.id === target?.providerId,
  );
  const canDelete = event !== undefined && abilities.event(event, 'delete');
  const canDeleteOne =
    event?.data.recurrence != null &&
    occurrence !== undefined &&
    abilities.event(event, 'delete-occurrence');

  function handleSubmit(submitted: FormEvent<HTMLFormElement>) {
    submitted.preventDefault();
    const input = eventInput(values, timeZone);
    const result = parseForm(CalendarEventInputSchema, input, t.validation);
    if (!result.success) {
      setErrors({
        title: result.fieldErrors.title,
        end: result.fieldErrors.end ?? result.fieldErrors.start,
      });
      return;
    }
    setErrors({});
    if (!target) return;
    save.mutate({ event, calendar: target, input }, { onSuccess: onDone });
  }

  const describe = () => {
    if (elsewhere) return t.fromProvider(elsewhere.name);
    if (readOnly) return t.readOnly;
    return [
      event?.data.recurrence && t.series,
      timeZone === VIEWER_TIME_ZONE ? t.viewerTimeZone : t.eventTimeZone(timeZone),
    ]
      .filter(Boolean)
      .join(' ');
  };

  return (
    <Stack asChild gap="lg">
      <form noValidate onSubmit={handleSubmit}>
        <DialogHeader>
          <DialogTitle>
            {event ? (readOnly ? event.data.title : t.editTitle) : t.newTitle}
          </DialogTitle>
          <DialogDescription>{describe()}</DialogDescription>
        </DialogHeader>
        <fieldset disabled={readOnly} className="contents">
          <Stack gap="md">
            <FormField label={t.title} htmlFor="event-title" error={errors.title}>
              <Input
                id="event-title"
                value={values.title}
                onChange={(change) => set('title', change.target.value)}
                autoComplete="off"
                autoFocus={!event}
              />
            </FormField>
            <CalendarField
              event={event}
              value={values.calendarKey}
              onValueChange={(calendarKey) => set('calendarKey', calendarKey)}
              disabled={readOnly}
              hint={
                event && plan?.kind === 'recreate' && targetProvider
                  ? t.movesAcross(targetProvider.name)
                  : undefined
              }
            />
            <CheckboxField
              id="event-all-day"
              label={t.allDay}
              checked={values.allDay}
              onCheckedChange={(checked) => set('allDay', checked === true)}
            />
            <FormGrid>
              <FormField label={t.starts} htmlFor="event-start-date">
                <Inline>
                  <Input
                    id="event-start-date"
                    type="date"
                    value={values.startDate}
                    onChange={(change) => set('startDate', change.target.value)}
                  />
                  {!values.allDay && (
                    <Input
                      aria-label={t.startTime}
                      type="time"
                      value={values.startTime}
                      onChange={(change) => set('startTime', change.target.value)}
                    />
                  )}
                </Inline>
              </FormField>
              <FormField label={t.ends} htmlFor="event-end-date" error={errors.end}>
                <Inline>
                  <Input
                    id="event-end-date"
                    type="date"
                    value={values.endDate}
                    onChange={(change) => set('endDate', change.target.value)}
                  />
                  {!values.allDay && (
                    <Input
                      aria-label={t.endTime}
                      type="time"
                      value={values.endTime}
                      onChange={(change) => set('endTime', change.target.value)}
                    />
                  )}
                </Inline>
              </FormField>
            </FormGrid>
            <FormField label={t.repeats} htmlFor="event-repeats">
              <SegmentedControl<EventFormValues['frequency']>
                id="event-repeats"
                label={t.repeats}
                value={values.frequency}
                onValueChange={(frequency) => set('frequency', frequency)}
                options={frequencyOptions}
              />
            </FormField>
            {values.frequency === 'weekly' && (
              <Inline wrap gap="md">
                {WEEKDAYS.map((weekday, index) => (
                  <CheckboxField
                    key={weekday}
                    id={`event-weekday-${weekday}`}
                    label={weekdayLabels[index]}
                    checked={values.weekdays.includes(weekday)}
                    onCheckedChange={(checked) =>
                      set(
                        'weekdays',
                        checked === true
                          ? WEEKDAYS.filter(
                              (day) => day === weekday || values.weekdays.includes(day),
                            )
                          : values.weekdays.filter((day) => day !== weekday),
                      )
                    }
                  />
                ))}
              </Inline>
            )}
            {values.frequency !== 'none' && (
              <FormGrid>
                <FormField label={t.interval} htmlFor="event-interval" hint={t.intervalHint}>
                  <Input
                    id="event-interval"
                    type="number"
                    min={1}
                    max={99}
                    value={values.interval}
                    onChange={(change) => set('interval', change.target.value)}
                  />
                </FormField>
                <FormField label={t.seriesEnds} htmlFor="event-series-end">
                  <Stack gap="sm">
                    <SegmentedControl<EventFormValues['endKind']>
                      id="event-series-end"
                      label={t.seriesEnd}
                      value={values.endKind}
                      onValueChange={(endKind) => set('endKind', endKind)}
                      options={endOptions}
                    />
                    {values.endKind === 'until' && (
                      <Input
                        aria-label={t.lastDay}
                        type="date"
                        value={values.untilDate}
                        onChange={(change) => set('untilDate', change.target.value)}
                      />
                    )}
                    {values.endKind === 'count' && (
                      <Input
                        aria-label={t.count}
                        type="number"
                        min={1}
                        max={999}
                        value={values.count}
                        onChange={(change) => set('count', change.target.value)}
                      />
                    )}
                  </Stack>
                </FormField>
              </FormGrid>
            )}
            <FormField label={t.location} htmlFor="event-location">
              <Input
                id="event-location"
                value={values.location}
                onChange={(change) => set('location', change.target.value)}
                autoComplete="off"
              />
            </FormField>
            <FormField label={t.notes} htmlFor="event-description">
              <Input
                id="event-description"
                value={values.description}
                onChange={(change) => set('description', change.target.value)}
                autoComplete="off"
              />
            </FormField>
          </Stack>
        </fieldset>
        <ErrorAlert title={t.saveFailed} error={save.error} />
        <ErrorAlert title={t.deleteFailed} error={remove.error} />
        {event?.url && elsewhere && (
          <Button asChild variant="outline" className="self-start">
            <a href={event.url} target="_blank" rel="noopener noreferrer">
              <ArrowSquareOutIcon />
              {t.openIn(elsewhere.name)}
            </a>
          </Button>
        )}
        {event && (canDelete || canDeleteOne) && (
          <Inline>
            {canDeleteOne && (
              <Button
                type="button"
                variant="outline"
                loading={remove.isPending}
                onClick={() => occurrence && remove.mutate({ event, start: occurrence.start })}
              >
                {t.deleteOne}
              </Button>
            )}
            {canDelete && (
              <Button
                type="button"
                variant="destructive"
                loading={remove.isPending}
                onClick={() => remove.mutate({ event })}
              >
                {event.data.recurrence ? t.deleteAll : common.delete}
              </Button>
            )}
          </Inline>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{readOnly ? common.close : common.cancel}</Button>
          </DialogClose>
          {!readOnly && (
            <Button type="submit" loading={save.isPending} disabled={!target}>
              {event ? common.save : t.create}
            </Button>
          )}
        </DialogFooter>
      </form>
    </Stack>
  );
}

export interface EventDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The occurrence opened: its event (the whole series) is edited. */
  occurrence?: EventOccurrence;
  /** A new event: when it starts. */
  start?: Date;
  allDay: boolean;
  /** A new event: the calendar it goes in (one just created); the first writable without. */
  calendarKey?: string;
}

/** Creates an event in any calendar, or edits (and deletes) the one an occurrence belongs to. */
export function EventDialog({
  open,
  onOpenChange,
  occurrence,
  start,
  allDay,
  calendarKey,
}: EventDialogProps) {
  const t = useMessages().events;
  const { abilities } = useCalendarWorkspace();
  const firstWritable = useOrderedCalendars().find(abilities.addEvents);

  function renderBody() {
    if (occurrence) {
      return (
        <EventForm
          event={occurrence.event}
          occurrence={occurrence}
          initial={eventValues(occurrence.event.data, occurrence.calendarKey ?? '')}
          onDone={() => onOpenChange(false)}
        />
      );
    }
    const newCalendarKey = calendarKey ?? (firstWritable && entityKey(firstWritable));
    // Only when no calendar takes events and the account may create none either.
    if (!newCalendarKey) {
      return (
        <DialogHeader>
          <DialogTitle>{t.noCalendar}</DialogTitle>
          <DialogDescription>{t.noCalendarDescription}</DialogDescription>
        </DialogHeader>
      );
    }
    return (
      <EventForm
        initial={newEventValues(start ?? new Date(), newCalendarKey, allDay)}
        onDone={() => onOpenChange(false)}
      />
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">{renderBody()}</DialogContent>
    </Dialog>
  );
}
