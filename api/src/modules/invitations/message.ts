import { TZDate } from '@date-fns/tz';
import type { InvitationMessage } from '@ismou-workspace/calendar-contracts';
import { type IcsPerson, invitationIcs } from '@ismou-workspace/calendar-contracts/ics';
import type { OutboxRow } from './outbox.repository';

/* The email an invitation, an answer or a cancellation is sent as, in the person's language. */

const SUBJECTS = {
  en: {
    invitation: 'Invitation: ',
    updated: 'Updated: ',
    cancelled: 'Cancelled: ',
    accepted: 'Accepted: ',
    tentative: 'Maybe: ',
    declined: 'Declined: ',
  },
  fr: {
    invitation: 'Invitation : ',
    updated: 'Modifié : ',
    cancelled: 'Annulé : ',
    accepted: 'Accepté : ',
    tentative: 'Peut-être : ',
    declined: 'Refusé : ',
  },
} as const;

const SUBJECT_MAX = 300;
const TEXT_MAX = 20_000;

function whenOf(row: OutboxRow): string {
  const [first] = row.snapshot.events;
  if (!first) return '';
  const { start, end, allDay, timeZone } = first.event;
  const format = new Intl.DateTimeFormat(row.language, {
    timeZone,
    dateStyle: 'full',
    ...(!allDay && { timeStyle: 'short' }),
  });
  // A whole day's end is the next midnight: its last day is just before.
  const last = new TZDate(Date.parse(end) - (allDay ? 1 : 0), timeZone);
  const range = format.formatRange(new TZDate(Date.parse(start), timeZone), last);
  return allDay ? range : `${range} (${timeZone})`;
}

function kindOf({ method, snapshot }: OutboxRow) {
  if (method === 'CANCEL') return 'cancelled';
  if (method === 'REQUEST') return snapshot.update ? 'updated' : 'invitation';
  const answer = snapshot.attendees?.[0]?.answer;
  return answer && answer !== 'needs-action' ? answer : 'accepted';
}

/** `organizer`: who a request or cancellation is from; a reply holds its own. */
export function messageOf(row: OutboxRow, organizer: IcsPerson): InvitationMessage {
  const { events, attendees, stamp } = row.snapshot;
  const event = events[0]?.event;
  const title = event?.title ?? '';
  return {
    subject: `${SUBJECTS[row.language][kindOf(row)]}${title}`.slice(0, SUBJECT_MAX),
    text: [title, whenOf(row), event?.location, event?.description]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, TEXT_MAX),
    ics: invitationIcs({
      method: row.method,
      events,
      organizer: row.snapshot.organizer ?? organizer,
      attendees,
      stamp: new Date(stamp),
    }),
  };
}
