import { useFormatLocale } from '@ismou-workspace/translations/react';
import { Row } from '@ismou-workspace/ui';
import { ArrowsClockwiseIcon, ClockIcon, GiftIcon, SunIcon } from '@phosphor-icons/react';
import { useMessages } from '../../translations';
import type { Occurrence } from '../model/occurrences';
import { lineOfTime } from './when';

function iconOf(one: Occurrence) {
  if (one.kind === 'birthday') return GiftIcon;
  if (one.allDay) return SunIcon;
  return one.kind === 'event' && (one.event.data.recurrence || one.event.data.series)
    ? ArrowsClockwiseIcon
    : ClockIcon;
}

/** An occurrence as a line of a list: when, where, with whom, and its calendar. */
export function EventRow({
  occurrence,
  calendarName,
  onOpen,
}: {
  occurrence: Occurrence;
  calendarName?: string;
  onOpen: (occurrence: Occurrence) => void;
}) {
  const t = useMessages();
  const locale = useFormatLocale();
  const data = occurrence.kind === 'event' ? occurrence.event.data : undefined;
  const guests = data?.guests.map((guest) => guest.name ?? guest.address).filter(Boolean);
  const detail = [
    lineOfTime(occurrence, locale, t.when),
    occurrence.location,
    guests?.length ? t.when.with(guests.join(', ')) : undefined,
    data?.organizer && data.answer === 'needs-action' ? t.upcoming.toAnswer : undefined,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <Row
      media={{ icon: iconOf(occurrence), tint: occurrence.tint }}
      title={occurrence.title}
      detail={detail}
      {...(calendarName !== undefined && { end: calendarName })}
      onOpen={() => onOpen(occurrence)}
    />
  );
}
