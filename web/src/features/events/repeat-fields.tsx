import { WEEKDAYS } from '@ismou-workspace/calendar-contracts';
import { useFormatLocale } from '@ismou-workspace/translations/react';
import { DatePicker, Field, Filter, Select } from '@ismou-workspace/ui';
import { useMessages } from '../../translations';
import type { EventForm, FormErrors } from './event-form';

const FREQUENCIES = ['never', 'daily', 'weekly', 'monthly', 'yearly'] as const;
const ENDS = ['never', 'until', 'count'] as const;

/** 2024-01-01 was a Monday. */
const weekdayName = (index: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(new Date(2024, 0, 1 + index));

export function RepeatFields({
  form,
  errors,
  onChange,
}: {
  form: EventForm;
  errors: FormErrors;
  onChange: (change: Partial<EventForm>) => void;
}) {
  const t = useMessages();
  const locale = useFormatLocale();
  return (
    <div className="grid gap-4">
      <Select
        label={t.form.repeat}
        value={form.frequency}
        options={FREQUENCIES.map((value) => ({ value, label: t.form.frequencies[value] }))}
        onChange={(frequency) => onChange({ frequency })}
      />
      {form.frequency === 'weekly' && (
        <div className="grid gap-2">
          <span className="text-small">{t.form.repeatOn}</span>
          <Filter
            label={t.form.repeatOn}
            options={WEEKDAYS.map((value, index) => ({
              value,
              label: weekdayName(index, locale),
            }))}
            value={form.weekdays}
            onToggle={(day) => {
              const next = form.weekdays.includes(day)
                ? form.weekdays.filter((one) => one !== day)
                : [...form.weekdays, day];
              if (next.length > 0) onChange({ weekdays: next });
            }}
          />
        </div>
      )}
      {form.frequency !== 'never' && (
        <>
          <Field
            label={t.form.interval}
            type="number"
            min={1}
            max={99}
            suffix={t.form.units[form.frequency]}
            value={form.interval}
            onChange={(event) => onChange({ interval: event.target.value })}
            {...(errors.interval && { error: t.form.errors.interval })}
          />
          <Select
            label={t.form.ends}
            value={form.endKind}
            options={ENDS.map((value) => ({ value, label: t.form.endKinds[value] }))}
            onChange={(endKind) => onChange({ endKind })}
          />
          {form.endKind === 'until' && (
            <DatePicker
              label={t.form.lastDay}
              value={form.untilDate}
              onChange={(untilDate) => onChange({ untilDate })}
            />
          )}
          {form.endKind === 'count' && (
            <Field
              label={t.form.count}
              type="number"
              min={1}
              max={999}
              value={form.count}
              onChange={(event) => onChange({ count: event.target.value })}
              {...(errors.count && { error: t.form.errors.count })}
            />
          )}
        </>
      )}
    </div>
  );
}
