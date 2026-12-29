import { entityKey, useAppSession, useGivenShares, useUndoable } from '@ismou-workspace/app-react';
import {
  CALENDAR_TYPE_ID,
  type CalendarColor,
  CalendarInputSchema,
} from '@ismou-workspace/calendar-contracts';
import { Button, Dialog, Field, Select, Swatches } from '@ismou-workspace/ui';
import { type FormEvent, useId, useState } from 'react';
import { useMessages } from '../../translations';
import type { CalendarEntity } from '../model/entities';
import { useAbilities } from '../model/use-abilities';
import { useCalendars } from '../model/use-calendars';
import { useFailure } from '../model/use-failure';
import { usePreferences, useSavePreferences } from '../model/use-preferences';
import { type Listed, useCalendarOperations } from './use-calendar-operations';

/** What the dialog changes: a new calendar, one's name and colour, or only its colour. */
export type CalendarDialogTarget =
  | { kind: 'new' }
  | { kind: 'edit'; calendar: CalendarEntity }
  | { kind: 'colour'; calendar: Listed }
  | { kind: 'birthdays' };

export function CalendarDialog({
  target,
  onClose,
}: {
  target: CalendarDialogTarget;
  onClose: (created: boolean) => void;
}) {
  const t = useMessages();
  const { account } = useAppSession();
  const { calendars, providers } = useCalendars();
  const abilities = useAbilities(providers, []);
  const shares = useGivenShares(CALENDAR_TYPE_ID);
  const { preferences } = usePreferences();
  const save = useSavePreferences();
  const operations = useCalendarOperations();
  const fail = useFailure();
  const { done } = useUndoable();
  const formId = useId();
  const calendar = target.kind === 'edit' || target.kind === 'colour' ? target.calendar : undefined;
  const takers = providers.filter(abilities.createCalendarAt);
  const [name, setName] = useState(calendar?.data.name ?? '');
  const [color, setColor] = useState<CalendarColor>(
    target.kind === 'birthdays' ? preferences.birthdaysColor : (calendar?.data.color ?? 'lilac'),
  );
  const [providerId, setProviderId] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const received = calendar !== undefined && calendar.ownerId !== account.id;
  const named = target.kind === 'new' || target.kind === 'edit';
  const destination = providerId ?? takers[0]?.id;
  if (target.kind === 'new' && calendars.length === 0 && takers.length === 0) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = CalendarInputSchema.safeParse({ name: named ? name : 'x', color });
    if (!parsed.success) {
      setError(name.trim() === '' ? t.calendars.errors.name : t.calendars.errors.long);
      return;
    }
    setBusy(true);
    try {
      if (target.kind === 'birthdays') await save({ birthdaysColor: color });
      else if (target.kind === 'new') {
        if (!destination) return;
        await operations.create(destination, parsed.data);
      } else if (target.kind === 'colour') await operations.personalize(target.calendar, color);
      else {
        const whole = target.calendar;
        // A received calendar's colour stays the reader's own.
        await operations.update(whole, {
          name: parsed.data.name,
          color: received ? whole.data.color : color,
        });
        if (received && color !== whole.data.color) await operations.personalize(whole, color);
      }
      if (target.kind !== 'new') done({ message: t.toasts.saved });
    } catch (failure) {
      fail(failure);
      setBusy(false);
      return;
    }
    onClose(target.kind === 'new');
  };

  return (
    <Dialog
      open
      onClose={() => onClose(false)}
      title={
        target.kind === 'new'
          ? t.calendars.newTitle
          : target.kind === 'birthdays'
            ? t.calendars.birthdays
            : (calendar?.data.name ?? '')
      }
      actions={
        <>
          <Button onClick={() => onClose(false)}>{t.common.cancel}</Button>
          <Button variant="ink" type="submit" form={formId} busy={busy}>
            {target.kind === 'new' ? t.calendars.create : t.common.save}
          </Button>
        </>
      }
    >
      <form id={formId} className="grid gap-4" noValidate onSubmit={(e) => void submit(e)}>
        {named && (
          <Field
            label={t.calendars.name}
            placeholder={t.calendars.nameHint}
            autoFocus
            value={name}
            onChange={(input) => {
              setName(input.target.value);
              setError(undefined);
            }}
            {...(error && { error })}
          />
        )}
        <div className="grid gap-2">
          <span className="font-medium">{t.calendars.colour}</span>
          <Swatches
            value={color}
            onChange={(swatch) => setColor(swatch as CalendarColor)}
            label={t.calendars.colour}
          />
        </div>
        {target.kind === 'new' && takers.length > 1 && destination && (
          <Select
            label={t.calendars.saveTo}
            value={destination}
            options={takers.map((provider) => ({ value: provider.id, label: provider.name }))}
            onChange={setProviderId}
          />
        )}
        {(target.kind === 'colour' || (target.kind === 'edit' && received)) && (
          <p className="text-grey text-small">{t.calendars.onlyYou}</p>
        )}
        {target.kind === 'edit' && calendar && (received || shares.has(entityKey(calendar))) && (
          <p className="text-grey text-small">{t.calendars.everyone}</p>
        )}
      </form>
    </Dialog>
  );
}
