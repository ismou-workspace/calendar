import {
  CALENDAR_COLORS,
  type CalendarColor,
  CalendarInputSchema,
} from '@ismou-workspace/calendar-contracts';
import {
  AppLogo,
  Button,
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
  Input,
  SegmentedControl,
  SelectButton,
  SelectOptions,
  SelectValue,
  Stack,
} from '@ismou-workspace/ui';
import { parseForm } from '@ismou-workspace/web-kit';
import { type FormEvent, useState } from 'react';
import { useMessages } from '../../translations';
import type { CalendarEntity } from '../events/occurrences';
import { useCalendarWorkspace } from '../layout/calendar-workspace';
import { useSaveCalendar } from './use-calendars';

/** Where a new calendar goes: the providers that take the account's new calendars. */
function ProviderField({
  providerId,
  onProviderIdChange,
}: {
  providerId: string;
  onProviderIdChange: (providerId: string) => void;
}) {
  const t = useMessages().calendars.form;
  const { calendarList, abilities } = useCalendarWorkspace();
  const options = (calendarList?.providers ?? [])
    .filter((provider) => abilities.createCalendarAt(provider))
    .map((provider) => ({
      value: provider.id,
      label: provider.name,
      icon: <AppLogo src={provider.iconUrl} name={provider.name} size="inline" />,
    }));
  const current = options.find((option) => option.value === providerId);
  // A choice of one is no choice.
  if (options.length < 2 || !current) return null;
  return (
    <FormField label={t.provider} htmlFor="calendar-provider">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SelectButton id="calendar-provider" className="self-start">
            <SelectValue option={current} />
          </SelectButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <SelectOptions value={providerId} options={options} onValueChange={onProviderIdChange} />
        </DropdownMenuContent>
      </DropdownMenu>
    </FormField>
  );
}

interface CalendarFormProps {
  calendar?: CalendarEntity;
  /** A new calendar: the provider picked first. */
  providerId?: string;
  /** With the saved calendar's key (`entityKey`), once the lists show it. */
  onSaved: (calendarKey: string) => void;
}

function CalendarForm({ calendar, providerId: initialProviderId, onSaved }: CalendarFormProps) {
  const { common, calendars: messages } = useMessages();
  const t = messages.form;
  const save = useSaveCalendar();
  const colorOptions = CALENDAR_COLORS.map((option) => ({
    value: option,
    label: t.colors[option],
    icon: <ColorDot color={option} />,
  }));
  const [providerId, setProviderId] = useState(initialProviderId ?? '');
  const [name, setName] = useState(calendar?.data.name ?? '');
  const [color, setColor] = useState<CalendarColor>(calendar?.data.color ?? 'cyan');
  const [error, setError] = useState<string>();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseForm(CalendarInputSchema, { name, color }, { name: t.invalidName });
    if (!result.success) {
      setError(result.fieldErrors.name);
      return;
    }
    setError(undefined);
    save.mutate(calendar ? { calendar, input: result.data } : { providerId, input: result.data }, {
      onSuccess: onSaved,
    });
  }

  return (
    <Stack asChild gap="lg">
      <form noValidate onSubmit={handleSubmit}>
        <DialogHeader>
          <DialogTitle>{calendar ? t.editTitle : t.createTitle}</DialogTitle>
          <DialogDescription>
            {calendar ? t.editDescription : t.createDescription}
          </DialogDescription>
        </DialogHeader>
        {!calendar && <ProviderField providerId={providerId} onProviderIdChange={setProviderId} />}
        <FormField label={t.name} htmlFor="calendar-name" error={error}>
          <Input
            id="calendar-name"
            value={name}
            onChange={(change) => setName(change.target.value)}
            autoComplete="off"
            autoFocus
          />
        </FormField>
        <FormField label={t.color} htmlFor="calendar-color">
          <SegmentedControl<CalendarColor>
            id="calendar-color"
            label={t.color}
            value={color}
            onValueChange={setColor}
            options={colorOptions}
            iconOnly
          />
        </FormField>
        <ErrorAlert title={t.failed} error={save.error} />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{common.cancel}</Button>
          </DialogClose>
          <Button type="submit" loading={save.isPending}>
            {calendar ? common.save : t.create}
          </Button>
        </DialogFooter>
      </form>
    </Stack>
  );
}

export interface CalendarDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The calendar to edit; without one, the dialog creates a calendar. */
  calendar?: CalendarEntity;
  /** A new calendar: the provider picked first (the account may pick another). */
  providerId?: string;
  /** Once a new calendar is created (and listed), with its key (`entityKey`). */
  onCreated?: (calendarKey: string) => void;
}

/** Creates a calendar at a provider, or changes a calendar's name and colour. */
export function CalendarDialog({
  open,
  onOpenChange,
  calendar,
  providerId,
  onCreated,
}: CalendarDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <CalendarForm
          calendar={calendar}
          providerId={providerId}
          onSaved={(calendarKey) => {
            onOpenChange(false);
            if (!calendar) onCreated?.(calendarKey);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
