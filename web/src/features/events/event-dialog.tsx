import { entityKey, useEntityHandlers } from '@ismou-workspace/app-react';
import { CALENDAR_INVITATION_TYPE_ID, REMINDERS } from '@ismou-workspace/calendar-contracts';
import {
  Button,
  DatePicker,
  Dialog,
  Field,
  Notice,
  Segments,
  Select,
  Switch,
  TextArea,
} from '@ismou-workspace/ui';
import { CalendarBlankIcon } from '@phosphor-icons/react';
import { addDays, addMinutes, differenceInCalendarDays, format } from 'date-fns';
import { useId, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { CALENDAR_WEB_PARAMS, CALENDAR_WEB_PATHS } from '../../app.paths';
import { useMessages } from '../../translations';
import type { CalendarEntity } from '../model/entities';
import type { EventOccurrence } from '../model/occurrences';
import { providerById } from '../model/use-abilities';
import { referenceKey, referenceOf } from '../model/use-calendars';
import { useFailure } from '../model/use-failure';
import { useSavePreferences } from '../model/use-preferences';
import type { NewEventPrefill } from '../shell/calendar-dialogs';
import { dayKey, parseDay, toWall } from '../time/zone';
import { weekOf } from '../views/calendar-range';
import { readStored, store } from '../views/use-calendar-location';
import {
  type EventForm,
  endOfForm,
  type FormErrors,
  formOfEvent,
  inputOf,
  losesExceptions,
  newForm,
  spanInZone,
  startOfForm,
  validate,
  wholeSeries,
} from './event-form';
import { canSaveIn, eventSavePlan } from './event-save';
import { GuestsField } from './guests-field';
import { RepeatFields } from './repeat-fields';
import { useDialogData } from './use-dialog-data';
import { useEventOperations } from './use-event-operations';

export const LAST_CALENDAR_KEY = 'ismou.calendar.last';

/** The calendar a new event proposes: the last used, else one of this app, else any. */
export function defaultCalendar(
  writable: readonly CalendarEntity[],
  appId = 'calendar',
): CalendarEntity | undefined {
  const last = readStored(LAST_CALENDAR_KEY);
  return (
    writable.find((one) => entityKey(one) === last) ??
    writable.find((one) => one.providerId === appId && one.access.via === null) ??
    writable[0]
  );
}

/** The next full hour of a day. */
function nextHour(day: Date, now: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), now.getHours() + 1);
}

export interface EventDialogProps {
  /** The occurrence edited; left out: a new event. */
  editing?: EventOccurrence | undefined;
  prefill?: NewEventPrefill | undefined;
  onClose: (saved: boolean) => void;
  onCreateCalendar: () => void;
}

export function EventDialog(props: EventDialogProps) {
  const data = useDialogData();
  if (!data.ready) return null;
  return <EventFormDialog {...props} data={data} />;
}

function EventFormDialog({
  editing,
  prefill,
  onClose,
  onCreateCalendar,
  data,
}: EventDialogProps & { data: ReturnType<typeof useDialogData> }) {
  const t = useMessages();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const operations = useEventOperations(data.zone);
  const fail = useFailure();
  const save = useSavePreferences();
  const formId = useId();
  const handlers = useEntityHandlers(CALENDAR_INVITATION_TYPE_ID);
  const { abilities, preferences } = data;
  const event = editing?.event;
  const writable = data.calendars.filter((one) => canSaveIn(event, one, abilities));
  const current = event
    ? data.calendars.find(
        (one) => one.providerId === event.providerId && one.id === event.parent?.id,
      )
    : undefined;
  const choices = current && !writable.includes(current) ? [current, ...writable] : writable;

  const [initial] = useState<EventForm>(() => {
    if (editing && event) {
      const span = spanInZone(
        event.data,
        editing.at,
        new Date(
          Date.parse(editing.at) + Date.parse(event.data.end) - Date.parse(event.data.start),
        ).toISOString(),
      );
      const key = current ? entityKey(current) : '';
      const own = event.data.reminder;
      return {
        ...formOfEvent(event.data, key, span),
        reminder: own && own !== preferences.reminder ? own : 'default',
      };
    }
    const now = toWall(new Date(), data.zone);
    const start =
      prefill?.start ?? nextHour(parseDay(params.get(CALENDAR_WEB_PARAMS.date)) ?? now, now);
    const chosen = defaultCalendar(writable);
    return newForm({
      calendarKey: chosen ? entityKey(chosen) : '',
      start,
      end: prefill?.end,
      allDay: prefill?.allDay,
      length: preferences.eventLength,
      title: prefill?.title,
      guests: prefill?.guests,
    });
  });
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<FormErrors>({});
  const [scope, setScope] = useState<'one' | 'all'>('one');
  const [discarding, setDiscarding] = useState(false);
  const [busy, setBusy] = useState(false);
  const change = (next: Partial<EventForm>) => setForm((value) => ({ ...value, ...next }));

  if (!editing && writable.length === 0) {
    return (
      <Dialog
        open
        onClose={() => onClose(false)}
        title={t.form.noCalendarTitle}
        actions={
          <>
            <Button onClick={() => onClose(false)}>{t.common.cancel}</Button>
            <Button variant="ink" onClick={onCreateCalendar}>
              {t.states.createCalendar}
            </Button>
          </>
        }
      >
        <p>{t.form.noCalendarText}</p>
      </Dialog>
    );
  }

  const calendar = choices.find((one) => entityKey(one) === form.calendarKey) ?? current;
  const series = event?.data.recurrence != null;
  const moving = event && calendar && eventSavePlan(event, calendar).kind === 'recreate';
  // A move takes the whole series.
  const oneAllowed =
    series &&
    calendar !== undefined &&
    current !== undefined &&
    entityKey(calendar) === entityKey(current) &&
    abilities.event(event, 'update-occurrence');
  const effective = oneAllowed ? scope : 'all';
  const provider = calendar && providerById(data.calendarProviders, calendar.providerId);
  const targetProvider = calendar && providerById(data.eventProviders, calendar.providerId);
  const canRemind = targetProvider?.operations.includes('remind') === true;
  const zone = event?.data.timeZone ?? data.zone;
  const tellingNote = () => {
    if (calendar?.data.invites === 'source') {
      return provider && t.invitations.sourceTells(provider.name);
    }
    if (calendar?.data.invites === 'none') return t.invitations.noneTold;
    return handlers.length === 0 ? t.invitations.noMailApp : undefined;
  };
  const lengthDays = differenceInCalendarDays(form.endDate, form.startDate);
  const duration = () => {
    if (lengthDays < 1) return '';
    if (form.allDay) return t.form.days(lengthDays + 1);
    const minutes = Math.round((endOfForm(form).getTime() - startOfForm(form).getTime()) / 60_000);
    if (minutes <= 0) return '';
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const rest = minutes % 60;
    return [days && t.form.days(days), hours && `${hours} h`, rest && `${rest} min`]
      .filter(Boolean)
      .join(' ');
  };
  const losing =
    series && effective === 'all' && event
      ? losesExceptions(
          event.data,
          inputOf(
            wholeSeries(form, event.data, spanInZone(event.data, editing?.at)),
            zone,
            event.data,
          ),
        )
      : false;
  const zoneName = zone.split('/').at(-1)?.replace(/_/g, ' ') ?? zone;

  /** Moving the start keeps the length. */
  const moveStart = (day: Date, time: string) => {
    const before = startOfForm(form);
    const length = endOfForm(form).getTime() - before.getTime();
    const next = startOfForm({ ...form, startDate: day, startTime: time });
    const end = addMinutes(next, length / 60_000);
    const last = form.allDay ? addDays(end, -1) : end;
    change({
      startDate: day,
      startTime: time,
      endDate: new Date(last.getFullYear(), last.getMonth(), last.getDate()),
      ...(!form.allDay && { endTime: format(end, 'HH:mm') }),
      // The start's weekday repeats, when it is the only one.
      ...(form.weekdays.length === 1 && {
        weekdays: newForm({ calendarKey: '', start: next, length: 60 }).weekdays,
      }),
    });
  };

  const submit = async () => {
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0 || !calendar) return;
    setBusy(true);
    const reminder = form.reminder === 'default' ? null : form.reminder;
    const reminderChanged = canRemind && form.reminder !== initial.reminder;
    const trash = targetProvider?.operations.includes('trash') === true;
    let start: string;
    try {
      if (!event) {
        const input = inputOf(form, data.zone);
        start = input.start;
        await operations.add(calendar, input, {
          trash,
          ...(reminderChanged && { reminder }),
        });
      } else if (series && effective === 'one') {
        const input = inputOf({ ...form, frequency: 'never' }, zone, event.data);
        start = input.start;
        await operations.updateOccurrence(
          event,
          editing.at,
          input,
          reminderChanged ? reminder : undefined,
        );
      } else {
        const base = series
          ? wholeSeries(form, event.data, spanInZone(event.data, editing.at))
          : form;
        const input = inputOf(base, zone, event.data);
        start = series ? inputOf(form, zone).start : input.start;
        const plan = eventSavePlan(event, calendar);
        if (plan.kind === 'recreate') {
          await operations.moveAcross(event, calendar, input, {
            trash:
              providerById(data.eventProviders, event.providerId)?.operations.includes('trash') ===
              true,
            from: current,
          });
        } else if (plan.kind === 'update') {
          await operations.update(event, input, {
            parentId: plan.parentId,
            ...(reminderChanged && { reminder }),
            undoable: !losesExceptions(event.data, input),
            ...(series && { message: t.toasts.allUpdated }),
          });
        }
      }
    } catch (error) {
      fail(error);
      setBusy(false);
      return;
    }
    store(LAST_CALENDAR_KEY, entityKey(calendar));
    // A hidden calendar is shown again.
    const key = referenceKey(referenceOf(calendar));
    const hidden = preferences.hidden.filter((one) => referenceKey(one) !== key);
    if (hidden.length < preferences.hidden.length) void save({ hidden }).catch(fail);
    onClose(true);
    showDay(toWall(start, data.zone));
  };

  /** The week goes to the event's day, unless it is on screen. */
  function showDay(day: Date) {
    if (pathname !== CALENDAR_WEB_PATHS.week && pathname !== CALENDAR_WEB_PATHS.new) return;
    const now = toWall(new Date(), data.zone);
    // `/new` goes back to the current week once closed.
    const asked = pathname === CALENDAR_WEB_PATHS.week && params.get(CALENDAR_WEB_PARAMS.date);
    const range = weekOf(parseDay(asked || null) ?? now, preferences.weekStart);
    if (day >= range.from && day < range.to) return;
    navigate(`${CALENDAR_WEB_PATHS.week}?${CALENDAR_WEB_PARAMS.date}=${dayKey(day)}`);
  }

  const close = () => {
    if (JSON.stringify(form) !== JSON.stringify(initial)) setDiscarding(true);
    else onClose(false);
  };
  const more = Boolean(
    initial.location || initial.notes || initial.guests.length || initial.frequency !== 'never',
  );
  const defaultReminder = t.form.reminders[preferences.reminder];

  return (
    <>
      <Dialog
        open
        wide
        onClose={close}
        title={editing ? t.form.editTitle : t.frame.newEvent}
        actions={
          <>
            <Button onClick={close}>{t.common.cancel}</Button>
            <Button variant="ink" type="submit" form={formId} busy={busy}>
              {editing ? t.common.save : t.form.add}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="grid gap-4"
          noValidate
          onSubmit={(submitted) => {
            submitted.preventDefault();
            void submit();
          }}
          onKeyDown={(key) => {
            if (key.key === 'Enter' && (key.ctrlKey || key.metaKey)) {
              key.preventDefault();
              void submit();
            }
          }}
        >
          <Field
            label={t.form.title}
            placeholder={t.form.titleHint}
            autoFocus
            value={form.title}
            onChange={(input) => change({ title: input.target.value })}
            {...(errors.title && { error: t.form.errors[errors.title] })}
          />
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
            <DatePicker
              label={t.form.starts}
              value={form.startDate}
              onChange={(day) => moveStart(day, form.startTime)}
            />
            {!form.allDay && (
              <Field
                label={t.form.time}
                aria-label={t.form.startTime}
                type="time"
                value={form.startTime}
                onChange={(input) => moveStart(form.startDate, input.target.value)}
              />
            )}
            <DatePicker
              label={t.form.endsOn}
              value={form.endDate}
              onChange={(endDate) => change({ endDate })}
              {...(errors.end === 'lastDay' && { error: t.form.errors.lastDay })}
            />
            {!form.allDay && (
              <Field
                label={t.form.time}
                aria-label={t.form.endTime}
                type="time"
                value={form.endTime}
                onChange={(input) => change({ endTime: input.target.value })}
                {...(errors.end === 'end' && { error: t.form.errors.end })}
              />
            )}
          </div>
          <p aria-live="polite" className="text-grey text-small">
            {duration()}
          </p>
          <Switch
            label={t.form.allDay}
            checked={form.allDay}
            onCheckedChange={(allDay) => change({ allDay })}
          />
          <Select
            label={t.form.calendar}
            value={form.calendarKey}
            options={choices.map((one) => {
              const source = providerById(data.calendarProviders, one.providerId);
              return {
                value: entityKey(one),
                label: one.data.name,
                media: { icon: CalendarBlankIcon, tint: one.data.color },
                ...(data.calendarProviders.length > 1 && source && { hint: source.name }),
              };
            })}
            onChange={(calendarKey) => change({ calendarKey })}
          />
          {event && moving && provider && (
            <Notice small>
              {[
                t.form.movesTo(provider.name),
                event.data.exceptions.length > 0 ? t.form.deletedComeBack : '',
                !canRemind && event.data.reminder && event.data.reminder !== 'none'
                  ? t.form.reminderLost
                  : '',
              ]
                .filter(Boolean)
                .join(' ')}
            </Notice>
          )}
          {event && !moving && provider?.external && (
            <p className="text-grey text-small">{t.form.savedIn(provider.name)}</p>
          )}
          <details open={more} className="grid gap-4">
            <summary className="min-h-11 cursor-pointer content-center font-medium">
              {t.form.more}
            </summary>
            <div className="grid gap-4 pt-2">
              <Field
                label={t.form.location}
                value={form.location}
                maxLength={200}
                onChange={(input) => change({ location: input.target.value })}
              />
              <GuestsField
                guests={form.guests}
                onChange={(guests) => change({ guests })}
                contacts={data.contacts.contacts}
                note={tellingNote()}
              />
              {!(series && effective === 'one') && (
                <RepeatFields form={form} errors={errors} onChange={change} />
              )}
              {canRemind && (
                <Select
                  label={t.form.reminder}
                  value={form.reminder}
                  options={(['default', ...REMINDERS] as const).map((value) => ({
                    value,
                    label:
                      value === 'default'
                        ? t.form.defaultReminder(defaultReminder.toLowerCase())
                        : t.form.reminders[value],
                  }))}
                  onChange={(reminder) => change({ reminder })}
                />
              )}
              <TextArea
                label={t.form.notes}
                maxLength={4000}
                value={form.notes}
                onChange={(input) => change({ notes: input.target.value })}
              />
              <p className="text-grey text-small">
                {event ? t.form.eventZone(zoneName) : t.form.yourZone(zoneName)}
              </p>
            </div>
          </details>
          {series && (
            <div className="grid gap-2">
              <span className="text-small">{t.form.applyTo}</span>
              <Segments
                label={t.form.applyTo}
                full
                value={effective}
                onChange={setScope}
                options={[
                  ...(oneAllowed ? [{ value: 'one' as const, label: t.form.thisEvent }] : []),
                  { value: 'all' as const, label: t.form.allEvents },
                ]}
              />
            </div>
          )}
          {losing && <Notice small>{t.form.losing}</Notice>}
        </form>
      </Dialog>
      {discarding && (
        <Dialog
          open
          onClose={() => setDiscarding(false)}
          title={t.form.discardTitle}
          actions={
            <>
              <Button onClick={() => setDiscarding(false)}>{t.form.keepEditing}</Button>
              <Button variant="danger" onClick={() => onClose(false)}>
                {t.form.discard}
              </Button>
            </>
          }
        />
      )}
    </>
  );
}
