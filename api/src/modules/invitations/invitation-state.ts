import type { ReadIcsEvent } from '@ismou-workspace/calendar-contracts/ics';
import type { InvitationState, MailInvitation } from '@ismou-workspace/mail-contracts';
import type { StoredEvent } from '../events/calendar-event.repository';
import type { ReceivedMessage } from './received';

/*
 * How a received message stands against what the person's calendars hold: pure. `rows` are
 * their events of its `UID`.
 */

/** What a `ReadIcsEvent` or a stored event says of its place in the series' history. */
const stampOf = ({ stamp }: ReadIcsEvent) => (stamp === null ? 0 : Date.parse(stamp));

export interface Standing {
  message: ReceivedMessage;
  mail: MailInvitation;
  /** The person's address among the guests. */
  invited: string | null;
  rows: StoredEvent[];
  /** The event the message is about: the occurrence's own, else the series. */
  current: StoredEvent | undefined;
  /** The series, or the single event. */
  master: StoredEvent | undefined;
  own: boolean;
  senderOk: boolean;
  /** Against `current`: newer (to apply), the same, or older. */
  version: 'newer' | 'same' | 'older';
}

export const occurrenceStartOf = ({ event, sync }: StoredEvent) =>
  event.series?.start ?? sync.recurrenceId?.toISOString();

function versionOf(event: ReadIcsEvent, row: StoredEvent | undefined): Standing['version'] {
  if (!row) return 'newer';
  const sequence = event.sequence - row.sync.sequence;
  const later = sequence || stampOf(event) - (row.sync.stamp ?? 0);
  return later > 0 ? 'newer' : later < 0 ? 'older' : 'same';
}

export function standingOf(
  message: ReceivedMessage,
  mail: MailInvitation,
  found: readonly StoredEvent[],
): Standing {
  const { method, primary } = message;
  const addresses = new Set(mail.addresses.map((address) => address.toLowerCase()));
  const from = mail.from?.toLowerCase() ?? null;
  const invited =
    primary.event.guests.find(({ address }) => address && addresses.has(address))?.address ?? null;
  // Those out of the trash first.
  const rows = found.toSorted(
    (left, right) => Number(!!left.deletedAt) - Number(!!right.deletedAt),
  );
  const master = rows.find((row) => !occurrenceStartOf(row));
  const { recurrenceId } = primary;
  const current = recurrenceId
    ? (rows.find((row) => occurrenceStartOf(row) === recurrenceId) ?? master)
    : master;
  const any = master ?? rows[0];
  const own = !!any && !any.event.organizer;

  let senderOk: boolean;
  if (method === 'PUBLISH') senderOk = true;
  else if (from === null) senderOk = false;
  else if (method === 'REPLY') {
    const [attendee, ...others] = primary.event.guests;
    senderOk = others.length === 0 && attendee?.address === from;
  } else if (own) senderOk = addresses.has(from);
  else if (any) senderOk = from === (any.sync.organizerSender ?? any.event.organizer?.address);
  else senderOk = from === primary.organizer?.address || from === primary.organizer?.sentBy;

  return {
    message,
    mail,
    invited,
    rows,
    current,
    master,
    own,
    senderOk,
    version: versionOf(primary, current),
  };
}

function isCancelled({ current, master, message, rows }: Standing): boolean {
  const { recurrenceId } = message.primary;
  if (current?.sync.cancelled) return true;
  return (
    !!recurrenceId &&
    !!master?.event.exceptions.includes(recurrenceId) &&
    !rows.some((row) => !row.deletedAt && occurrenceStartOf(row) === recurrenceId)
  );
}

/** The person's own event a reply answers, and the guest who replied. */
export function repliedTo({ current, message, own }: Standing) {
  const { recurrenceId, event } = message.primary;
  // One occurrence is answered only where it is an event of its own.
  if (!own || !current || (recurrenceId && occurrenceStartOf(current) !== recurrenceId)) {
    return null;
  }
  const attendee = event.guests[0];
  const guest = current.sync.guests.find(({ address }) => address === attendee?.address);
  return attendee && guest ? { row: current, attendee, guest } : null;
}

function statusOf(standing: Standing): { known: boolean; status: InvitationState['status'] } {
  const { message, rows, current, own, version, invited } = standing;
  const { primary } = message;
  switch (message.method) {
    case 'PUBLISH':
      return { known: true, status: rows.length > 0 ? 'applied' : 'new' };
    case 'REPLY': {
      const replied = repliedTo(standing);
      if (!replied) return { known: false, status: 'outdated' };
      const last = replied.guest.answeredStamp;
      const older =
        primary.sequence < replied.row.sync.sequence ||
        (last !== undefined && stampOf(primary) < last);
      const applied = last === stampOf(primary);
      return { known: true, status: older ? 'outdated' : applied ? 'applied' : 'new' };
    }
    case 'CANCEL':
      return {
        known: rows.length > 0,
        status:
          rows.length === 0 || isCancelled(standing)
            ? 'cancelled'
            : version === 'older'
              ? 'outdated'
              : 'new',
      };
    default: {
      if (rows.length === 0) return { known: invited !== null, status: 'new' };
      if (own) return { known: true, status: 'current' };
      if (version === 'older') return { known: true, status: 'outdated' };
      if (version === 'newer') return { known: true, status: current ? 'changed' : 'new' };
      if (current?.sync.cancelled) return { known: true, status: 'cancelled' };
      const unanswered = current?.event.answer === 'needs-action';
      return {
        known: true,
        status: unanswered ? (primary.sequence > 0 ? 'changed' : 'new') : 'current',
      };
    }
  }
}

/** What the card shows of the invitation. */
export function stateOf(
  standing: Standing,
  urlOf: (event: StoredEvent) => string,
): InvitationState {
  const { message, mail, current, invited, senderOk, own } = standing;
  const { primary, method } = message;
  // A reply or a cancellation may say nothing of the event: what is kept of it does.
  const said = primary.event.start === null && current ? current.event : primary.event;
  const organizer = current?.event.organizer ?? (own ? null : primary.organizer);
  const replier = method === 'REPLY' ? primary.event.guests[0] : undefined;
  return {
    ...statusOf(standing),
    method,
    title: said.title || current?.event.title || '',
    start: said.start,
    end: said.end,
    allDay: said.allDay,
    timeZone: said.timeZone,
    location: said.location,
    repeats: said.recurrence !== null,
    organizer: organizer ? (organizer.name ?? organizer.address) : null,
    guests: (current?.event.guests ?? primary.event.guests).map(
      ({ name, address }) => name ?? address ?? '',
    ),
    answer: replier ? replier.answer : (current?.event.answer ?? (invited ? 'needs-action' : null)),
    replier: replier ? (replier.name ?? replier.address) : null,
    warning: !senderOk ? 'sender' : mail.authenticated ? null : 'unverified',
    url: current && !current.deletedAt ? urlOf(current) : null,
    count: new Set(message.events.map(({ uid }) => uid)).size,
  };
}

export const unreadableState = (): InvitationState => ({
  known: false,
  method: 'REQUEST',
  status: 'unreadable',
  title: '',
  start: null,
  end: null,
  allDay: false,
  timeZone: null,
  location: null,
  repeats: false,
  count: 1,
  organizer: null,
  guests: [],
  answer: null,
  replier: null,
  warning: null,
  url: null,
});
