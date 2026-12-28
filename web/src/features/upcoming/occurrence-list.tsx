import { List } from '@ismou-workspace/ui';
import { EventRow } from '../events/event-row';
import { useOpenOccurrence } from '../events/use-open-event';
import type { Occurrence } from '../model/occurrences';
import type { CalendarData } from '../model/use-calendar-data';

/** Occurrences as rows, each with its calendar's name. */
export function OccurrenceList({
  data,
  occurrences,
}: {
  data: CalendarData;
  occurrences: readonly Occurrence[];
}) {
  const open = useOpenOccurrence();
  return (
    <List>
      {occurrences.map((one) => (
        <EventRow
          key={one.key}
          occurrence={one}
          {...(one.kind === 'event' &&
            one.calendarKey &&
            data.byKey.get(one.calendarKey) && {
              calendarName: data.byKey.get(one.calendarKey)?.data.name as string,
            })}
          onOpen={open}
        />
      ))}
    </List>
  );
}
