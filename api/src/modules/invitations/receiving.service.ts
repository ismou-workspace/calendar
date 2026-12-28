import type { CoreNotificationsClient } from '@ismou-workspace/app-server';
import { isOccurrenceStart, REPLIES, type Reply } from '@ismou-workspace/calendar-contracts';
import type { ReadIcsEvent } from '@ismou-workspace/calendar-contracts/ics';
import type { InvitationState } from '@ismou-workspace/mail-contracts';
import { HTTPException } from 'hono/http-exception';
import type { CalendarService } from '../calendars/calendar.service';
import { dayIn, eventPath } from '../events/calendar-event.envelope';
import type { CalendarEventRepository, StoredEvent } from '../events/calendar-event.repository';
import { sameTiming } from '../events/calendar-event.service';
import type { PreferencesService } from '../preferences/preferences.service';
import type { AnswerService } from './answers';
import {
  occurrenceStartOf,
  repliedTo,
  type Standing,
  standingOf,
  stateOf,
  unreadableState,
} from './invitation-state';
import { noticeOf } from './notices';
import { fieldsOf, type Received, type ReceivedMessage } from './received';

/** Invitations of one sender waiting for an answer beyond which no more are filed unasked. */
const MAX_UNANSWERED = 50;
/** Changed occurrences kept of one message. */
const MAX_OVERRIDES = 100;
const NEW_CALENDAR = { en: 'Calendar', fr: 'Agenda' };
const UNTITLED = { en: 'Untitled event', fr: 'Événement sans titre' };

const REPLIED: Record<Reply, Record<'en' | 'fr', (name: string, title: string) => string>> = {
  accepted: {
    en: (name, title) => `${name} accepted “${title}”`,
    fr: (name, title) => `${name} a accepté « ${title} »`,
  },
  declined: {
    en: (name, title) => `${name} declined “${title}”`,
    fr: (name, title) => `${name} a refusé « ${title} »`,
  },
  tentative: {
    en: (name, title) => `${name} may come to “${title}”`,
    fr: (name, title) => `${name} viendra peut-être à « ${title} »`,
  },
};
const CANCELLED = {
  en: (title: string) => `“${title}” was cancelled`,
  fr: (title: string) => `« ${title} » est annulé`,
};

export type How = 'process' | 'add' | 'answer';

export interface ReceivingServiceOptions {
  /** The calendar app's manifest id. */
  appId: string;
  appUrl: string;
  events: CalendarEventRepository;
  calendars: Pick<CalendarService, 'list' | 'create'>;
  preferences: Pick<PreferencesService, 'stored'>;
  answers: Pick<AnswerService, 'respond'>;
  notifications: Pick<CoreNotificationsClient, 'send'>;
  changed: (event: StoredEvent, change: 'created' | 'updated' | 'deleted') => void;
  /** Adds the events of a file the person was sent to one of their calendars. */
  publish: (ownerId: string, calendarId: string, events: ReadIcsEvent[]) => void;
}

/**
 * Applies what an email says to the person's events. A message never changes an event of their
 * own but their guests' answers, never one of another organizer, and never sends anything.
 */
export function createReceivingService({
  appId,
  appUrl,
  events,
  calendars,
  preferences,
  answers,
  notifications,
  changed,
  publish,
}: ReceivingServiceOptions) {
  const languageOf = (ownerId: string) => preferences.stored(ownerId).language;

  const urlOf = ({ id, ownerId, event }: StoredEvent) =>
    `${appUrl}${eventPath(appId, ownerId, id, dayIn(event.start, event.timeZone))}`;

  const standing = (ownerId: string, message: ReceivedMessage, received: Received) =>
    standingOf(message, received.mail, events.listByUid(ownerId, message.primary.uid));

  /** Their oldest calendar, made for them when they have none. */
  function calendarOf(ownerId: string): string {
    const [oldest] = calendars
      .list(ownerId)
      .toSorted((left, right) => left.createdAt.getTime() - right.createdAt.getTime());
    const name = NEW_CALENDAR[languageOf(ownerId)];
    return (oldest ?? calendars.create(ownerId, { name, color: 'lilac' })).id;
  }

  /** The guests as the message has them, the person's own answer being what they said. */
  const guestsOf = (event: ReadIcsEvent, invited: string | null, answer: string | null) =>
    event.event.guests.map((guest) =>
      guest.address === invited && answer ? { ...guest, answer: answer as Reply } : { ...guest },
    );

  /** The columns every row of a received event takes from its message. */
  const received = (event: ReadIcsEvent, state: Standing, answer: string | null) => ({
    sequence: event.sequence,
    stamp: event.stamp === null ? null : Date.parse(event.stamp),
    guests: guestsOf(event, state.invited ?? state.rows[0]?.sync.invitedAddress ?? null, answer),
    cancelled: false,
    deletedAt: null,
  });

  /** A new row of the message's `UID`: the series, a lone occurrence, or one changed. */
  function insert(
    ownerId: string,
    state: Standing,
    event: ReadIcsEvent,
    accountApp: string,
    { series, answer }: { series?: StoredEvent; answer?: string | null } = {},
  ): StoredEvent | undefined {
    const fields = fieldsOf(event, UNTITLED[languageOf(ownerId)]);
    const known = series ?? state.rows[0];
    const organizer =
      known?.event.organizer ??
      (state.message.primary.organizer && {
        name: state.message.primary.organizer.name,
        address: state.message.primary.organizer.address,
      });
    if (!fields || !organizer) return undefined;
    const said = answer ?? 'needs-action';
    const rid = event.recurrenceId;
    const made = events.create(
      ownerId,
      known?.calendarId ?? calendarOf(ownerId),
      series ? { ...fields, recurrence: null } : fields,
      { accountId: ownerId, appId: accountApp },
      {
        ...received(event, state, said),
        uid: event.uid,
        organizer,
        organizerSender: known?.sync.organizerSender ?? state.mail.from?.toLowerCase(),
        invitedAddress: known?.sync.invitedAddress ?? state.invited,
        answer: said as Reply,
        recurrenceId: !series && rid ? new Date(rid) : null,
        exceptions: series ? [] : event.event.exceptions,
      },
      series && rid ? { id: series.id, start: new Date(rid) } : undefined,
    );
    changed(made, 'created');
    return made;
  }

  /** Replaces what a row says by what the message says; new times ask the person again. */
  function replace(state: Standing, row: StoredEvent, event: ReadIcsEvent): boolean {
    const fields = fieldsOf(event, UNTITLED[languageOf(row.ownerId)]);
    if (!fields) return false;
    const detached = row.event.series !== null;
    const retimed = !sameTiming(row.event, detached ? { ...fields, recurrence: null } : fields);
    const answer = retimed ? 'needs-action' : row.event.answer;
    events.update(row.id, {
      calendarId: row.calendarId,
      fields: detached ? { ...fields, recurrence: null } : fields,
      sync: { ...received(event, state, answer), answer },
    });
    changed(row, row.deletedAt ? 'created' : 'updated');
    return true;
  }

  /** The series' occurrences the message changes, and those it removes. */
  function applySeries(
    state: Standing,
    master: StoredEvent,
    retimed: boolean,
    accountApp: string,
  ): void {
    const { primary, overrides } = state.message;
    const detached = events.listDetached(master.id);
    if (retimed && detached.length > 0) {
      events.delete(detached.map(({ id }) => id));
      for (const row of detached) changed(row, 'deleted');
    }
    const kept = retimed ? [] : detached;
    const exceptions = new Set([
      ...primary.event.exceptions,
      ...(retimed ? [] : (master.event.exceptions ?? [])),
    ]);
    for (const override of overrides.slice(0, MAX_OVERRIDES)) {
      const start = override.recurrenceId as string;
      const existing = kept.find((row) => occurrenceStartOf(row) === start);
      if (existing) replace(state, existing, override);
      else if (
        !insert(master.ownerId, state, override, accountApp, {
          series: master,
          answer: master.event.answer,
        })
      ) {
        continue;
      }
      exceptions.add(start);
    }
    events.setExceptions(master.id, [...exceptions]);
  }

  function request(ownerId: string, state: Standing, how: How, accountApp: string): void {
    const { message, rows, master, current, version, invited, mail } = state;
    const { primary } = message;
    if (state.own) return;
    if (rows.length === 0) {
      if (!invited) return;
      if (
        how === 'process' &&
        (!mail.autoFile ||
          events.countUnanswered(ownerId, mail.from?.toLowerCase() ?? '') >= MAX_UNANSWERED)
      ) {
        return;
      }
    }
    const rid = primary.recurrenceId;
    if (!rid) {
      if (!master) {
        const made = insert(ownerId, state, primary, accountApp);
        if (!made) return;
        // Occurrences kept without their series join it.
        const lone = rows.filter((row) => row.sync.recurrenceId).map(({ id }) => id);
        if (lone.length > 0) events.delete(lone);
        applySeries(state, made, false, accountApp);
        return;
      }
      // One the person threw away stays there, unless they ask for it back.
      const thrown = !!master.deletedAt && !master.sync.cancelled;
      if (thrown && how === 'process') return;
      if (version !== 'newer' && !(how !== 'process' && master.deletedAt)) return;
      const fields = fieldsOf(primary, UNTITLED[languageOf(ownerId)]);
      if (!fields) return;
      const retimed = !sameTiming(master.event, fields);
      if (replace(state, master, primary)) applySeries(state, master, retimed, accountApp);
      return;
    }
    const own = current && occurrenceStartOf(current) === rid ? current : undefined;
    if (own) {
      if (own.deletedAt && !own.sync.cancelled && how === 'process') return;
      if (version === 'newer' || (how !== 'process' && own.deletedAt)) replace(state, own, primary);
      return;
    }
    if (version === 'older') return;
    const occurs =
      !!master?.event.recurrence &&
      (master.event.exceptions.includes(rid) || isOccurrenceStart(master.event, new Date(rid)));
    const made = insert(ownerId, state, primary, accountApp, {
      ...(occurs && { series: master, answer: master?.event.answer }),
    });
    if (made && occurs && master) {
      events.setExceptions(master.id, [...new Set([...master.event.exceptions, rid])]);
    }
  }

  function throwAway(row: StoredEvent, event: ReadIcsEvent): void {
    events.patch(row.id, {
      cancelled: true,
      sequence: event.sequence,
      stamp: event.stamp === null ? null : Date.parse(event.stamp),
      deletedAt: row.deletedAt ?? new Date(),
    });
    if (!row.deletedAt) changed(row, 'deleted');
  }

  async function cancel(state: Standing): Promise<void> {
    const { message, rows, master, current, version } = state;
    const { primary } = message;
    if (state.own || rows.length === 0 || version !== 'newer') return;
    const rid = primary.recurrenceId;
    let gone: StoredEvent | undefined;
    if (!rid) {
      gone = rows.find((row) => !row.deletedAt);
      for (const row of rows) throwAway(row, primary);
    } else if (current && occurrenceStartOf(current) === rid) {
      gone = current.deletedAt ? undefined : current;
      throwAway(current, primary);
    } else if (master?.event.recurrence && !master.event.exceptions.includes(rid)) {
      if (!isOccurrenceStart(master.event, new Date(rid))) return;
      gone = master.deletedAt ? undefined : master;
      events.setExceptions(master.id, [...master.event.exceptions, rid]);
      changed(master, 'updated');
    }
    if (!gone) return;
    const title = gone.event.title.slice(0, 80);
    await notifications.send({
      accountId: gone.ownerId,
      level: 'important',
      messages: noticeOf((language) => CANCELLED[language](title)),
      tag: `cancelled:${gone.id}:${rid ?? ''}`,
    });
  }

  async function reply(state: Standing): Promise<void> {
    const replied = repliedTo(state);
    if (!replied) return;
    const { row, attendee, guest } = replied;
    const { primary } = state.message;
    const answer = REPLIES.find((candidate) => candidate === attendee.answer);
    const series = row.event.series
      ? events.findOwned(row.ownerId, row.event.series.id)
      : undefined;
    const stamp = primary.stamp === null ? 0 : Date.parse(primary.stamp);
    // Only those told are heard, about what they were last told.
    if (!answer || row.deletedAt || !(row.sync.told ?? series?.sync.told)) return;
    if (primary.sequence !== row.sync.sequence || stamp <= (guest.answeredStamp ?? -1)) return;
    events.patch(row.id, {
      guests: row.sync.guests.map((other) =>
        other === guest ? { ...guest, answer, answeredStamp: stamp } : other,
      ),
    });
    changed(row, 'updated');
    const name = (guest.name ?? guest.address ?? '').slice(0, 40);
    const title = row.event.title.slice(0, 60);
    await notifications.send({
      accountId: row.ownerId,
      level: 'normal',
      messages: noticeOf((language) => REPLIED[answer][language](name, title)),
      path: eventPath(appId, row.ownerId, row.id, dayIn(row.event.start, row.event.timeZone)),
      tag: `reply:${row.id}:${guest.address}`,
    });
  }

  /** Does what the message asks, as far as `how` allows. */
  async function apply(ownerId: string, state: Standing, how: How, accountApp: string) {
    if (!state.senderOk || (how === 'process' && !state.mail.authenticated)) return;
    switch (state.message.method) {
      case 'REQUEST':
        return request(ownerId, state, how, accountApp);
      case 'CANCEL':
        return cancel(state);
      case 'REPLY':
        return reply(state);
      default:
        // A file sent to the person is added when they ask only.
        if (how === 'add' && state.rows.length === 0) {
          publish(ownerId, calendarOf(ownerId), state.message.events);
        }
    }
  }

  const show = (ownerId: string, message: ReceivedMessage, from: Received): InvitationState =>
    stateOf(standing(ownerId, message, from), urlOf);

  return {
    /** What the card shows; changes nothing. */
    look(ownerId: string, from: Received): InvitationState {
      return from.message ? show(ownerId, from.message, from) : unreadableState();
    },

    async apply(
      ownerId: string,
      from: Received,
      how: Exclude<How, 'answer'>,
      accountApp: string,
    ): Promise<InvitationState> {
      if (!from.message) return unreadableState();
      await apply(ownerId, standing(ownerId, from.message, from), how, accountApp);
      return show(ownerId, from.message, from);
    },

    /** The person answers: the event is filed if need be, their reply queued. */
    async answer(
      ownerId: string,
      from: Received,
      answer: Reply,
      accountApp: string,
    ): Promise<InvitationState> {
      const { message } = from;
      if (!message) return unreadableState();
      const before = standing(ownerId, message, from);
      const { status } = stateOf(before, urlOf);
      if (
        message.method !== 'REQUEST' ||
        !before.senderOk ||
        before.own ||
        status === 'outdated' ||
        status === 'cancelled'
      ) {
        throw new HTTPException(409, { message: 'This invitation can’t be answered.' });
      }
      await apply(ownerId, before, 'answer', accountApp);
      const { current } = standing(ownerId, message, from);
      const rid = message.primary.recurrenceId;
      if (!current || current.deletedAt) {
        throw new HTTPException(409, { message: 'This invitation can’t be answered.' });
      }
      const occurrence = rid && occurrenceStartOf(current) !== rid ? rid : undefined;
      answers.respond(current, answer, occurrence);
      return show(ownerId, message, from);
    },
  };
}

export type ReceivingService = ReturnType<typeof createReceivingService>;
