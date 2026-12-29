import { entityKey } from '@ismou-workspace/app-react';
import type { MenuItem } from '@ismou-workspace/ui';
import { CalendarBlankIcon, ColumnsIcon, MoonIcon, SquareIcon } from '@phosphor-icons/react';
import { useMessages } from '../../translations';
import type { CalendarData } from '../model/use-calendar-data';
import { referenceKey, referenceOf } from '../model/use-calendars';
import { useToggleShown } from '../model/use-toggle-shown';
import type { DayCount } from '../views/calendar-range';

export interface ViewChoices {
  days?: { count: DayCount; choose: (count: DayCount) => void };
  night?: { on: boolean; toggle: () => void };
}

/** The lines of `Display`: days, night hours, then which calendars show. */
export function useViewItems(data: CalendarData, { days, night }: ViewChoices) {
  const t = useMessages();
  const toggle = useToggleShown();
  const items: MenuItem[] = [];
  if (days) {
    const choices = [
      { value: 1, label: t.display.oneDay, icon: SquareIcon },
      { value: 5, label: t.display.weekdays, icon: ColumnsIcon },
      { value: 7, label: t.display.fullWeek, icon: CalendarBlankIcon },
    ] as const;
    items.push(
      { heading: t.display.days },
      ...choices.map(({ value, label, icon }) => ({
        id: `days-${value}`,
        label,
        icon,
        shortcut: String(value),
        checked: days.count === value,
        onSelect: () => days.choose(value),
      })),
    );
  }
  if (night) {
    items.push({
      id: 'night',
      label: t.display.night,
      icon: MoonIcon,
      checked: night.on,
      onSelect: night.toggle,
    });
  }
  const calendars = [...data.calendars, ...data.availabilities];
  if (calendars.length > 0) items.push({ heading: t.display.calendars });
  let hiding = false;
  for (const one of calendars) {
    const reference = referenceOf(one);
    const shown = !data.hidden.has(referenceKey(reference));
    hiding ||= !shown;
    items.push({
      id: entityKey(one),
      label: one.data.name,
      dot: one.data.color,
      checked: shown,
      onSelect: () => toggle(reference),
    });
  }
  return { items, hiding };
}
