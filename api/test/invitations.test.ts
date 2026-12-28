import {
  CALENDAR_INVITATION_OPERATIONS,
  CALENDAR_INVITATION_TYPE_ID,
  type CalendarEvent,
  type CalendarEventInput,
  EVENT_OPERATIONS,
  EVENT_TYPE_ID,
  type InvitationMessage,
} from '@ismou-workspace/calendar-contracts';
import { APP_PROTOCOL_PATHS, type ProviderEntity } from '@ismou-workspace/contracts';
import type { InvitationState, MailInvitation } from '@ismou-workspace/mail-contracts';
import { describe, expect, it } from 'vitest';
import {
  ADA,
  ada,
  createCalendarTest,
  GRACE,
  grace,
  graceWithin,
  MEETING,
  titles,
} from './support/calendar-test-app';
import { act, createMailSide } from './support/mail-side';

const addressOf = (owner: string) => (owner === ADA ? 'ada@example.com' : 'grace@example.com');
const GUEST = { name: 'Grace', address: 'grace@example.com' };
const DAILY = { frequency: 'daily', end: { kind: 'count', count: 3 } } as const;
const SECOND = '2026-06-18T07:00:00.000Z';

/** Two people on one instance, what one's app queues reaching the other's inbox. */
async function instance() {
  const mail = createMailSide();
  const test = createCalendarTest({ routes: mail.routes });
  test.signIn(ADA);
  const work = await test.createCalendar(ada, { name: 'Work', color: 'blue' });
  let delivered = 0;
  let taken = 0;

  const events = async (owner: string) =>
    (await test.events(owner === ADA ? ada : grace)).map((entity) => ({
      ...(entity.data as CalendarEvent),
      id: entity.id,
    }));

  async function operate<T>(owner: string, id: string, operation: string, body: unknown = {}) {
    const caller = owner === ADA ? ada : grace;
    const response = await test.operate(caller, EVENT_TYPE_ID, 'write', id, operation, body);
    if (response.status === 204) return undefined as T;
    return test.json<T>(response);
  }

  const create = (input: Partial<CalendarEventInput> = {}) =>
    test.createEvent(ada, work.id, { ...MEETING, guests: [GUEST], ...input });

  const update = (entity: ProviderEntity, input: Partial<CalendarEventInput>) =>
    test.json<ProviderEntity>(
      test.call(
        ada,
        EVENT_TYPE_ID,
        'write',
        { entityId: entity.id },
        {
          method: 'PATCH',
          body: { ...MEETING, guests: [GUEST], ...input },
        },
      ),
    );

  /** Sends what waits, then hands each message to the mail of whom it is for. */
  async function send(): Promise<
    { id: string; kind: string; method: string; ics: string; subject: string }[]
  > {
    await test.app.send();
    const sent = [];
    for (const { id, ownerId, kind } of mail.asked.slice(taken)) {
      const caller = { ownerId };
      const invitation = await test.json<ProviderEntity>(
        test.call(caller, CALENDAR_INVITATION_TYPE_ID, 'read', { entityId: id }),
      );
      const message = await test.json<InvitationMessage>(
        test.call(
          caller,
          CALENDAR_INVITATION_TYPE_ID,
          'read',
          {
            entityId: id,
            operation: CALENDAR_INVITATION_OPERATIONS.message,
          },
          { query: { from: addressOf(ownerId) } },
        ),
      );
      const { to, method } = invitation.data as { to: string[]; method: string };
      for (const address of to) {
        const emailId = `email-${++delivered}`;
        const owner = address === addressOf(ADA) ? ADA : GRACE;
        const data: MailInvitation = {
          from: addressOf(ownerId),
          addresses: [addressOf(owner)],
          authenticated: true,
          autoFile: true,
        };
        mail.emails.set(emailId, { data, ics: message.ics });
        sent.push({ id: emailId, kind, method, ics: message.ics, owner, subject: message.subject });
      }
    }
    taken = mail.asked.length;
    return sent;
  }

  const run = async (owner: string, action: string, emailId: string) =>
    test.json<InvitationState>(act(test, owner, action, emailId));

  /** Delivers and processes everything queued, as the mail app would. */
  async function deliver() {
    const sent = await send();
    for (const email of sent) {
      await run(email.ics.includes('METHOD:REPLY') ? ADA : GRACE, 'process', email.id);
    }
    return sent;
  }

  return { test, mail, work, events, operate, create, update, send, run, deliver };
}

describe('invitations', () => {
  it('invite, accept, move and cancel, each reflected on the other side', async () => {
    const world = await instance();
    const event = await world.create();
    expect(event.data).toMatchObject({ untold: true, guests: [{ answer: null }] });

    expect(await world.operate(ADA, event.id, EVENT_OPERATIONS.notify)).toEqual({
      state: 'queued',
    });
    expect((await world.events(ADA))[0]?.untold).toBe(false);
    const [invite] = await world.deliver();
    expect(invite).toMatchObject({ kind: 'request', subject: 'Invitation: Planning' });
    expect((await world.events(ADA))[0]?.guests).toMatchObject([{ answer: 'needs-action' }]);
    expect(await world.events(GRACE)).toMatchObject([
      { title: 'Planning', answer: 'needs-action', organizer: { address: 'ada@example.com' } },
    ]);

    const accepted = await world.run(GRACE, 'accept', invite?.id as string);
    expect(accepted).toMatchObject({ known: true, status: 'current', answer: 'accepted' });
    const [reply] = await world.deliver();
    expect(reply).toMatchObject({ method: 'REPLY', subject: 'Accepted: Planning' });
    expect((await world.events(ADA))[0]?.guests).toMatchObject([{ answer: 'accepted' }]);
    expect(world.test.core.state.notifications.at(-1)?.messages.en.title).toBe(
      'Grace accepted “Planning”',
    );

    // Moved: new times ask again.
    const moved = { start: '2026-06-17T12:00:00.000Z', end: '2026-06-17T13:00:00.000Z' };
    expect((await world.update(event, moved)).data).toMatchObject({ untold: true });
    await world.operate(ADA, event.id, EVENT_OPERATIONS.notify);
    const [change] = await world.deliver();
    expect(change?.subject).toBe('Updated: Planning');
    expect(await world.events(GRACE)).toMatchObject([
      { start: moved.start, answer: 'needs-action' },
    ]);
    expect(await world.run(GRACE, 'look', invite?.id as string)).toMatchObject({
      status: 'outdated',
    });
    expect((await act(world.test, GRACE, 'accept', invite?.id as string)).status).toBe(409);

    await world.operate(ADA, event.id, EVENT_OPERATIONS.trash);
    await world.operate(ADA, event.id, EVENT_OPERATIONS.notify);
    const [cancel] = await world.deliver();
    expect(cancel).toMatchObject({ kind: 'cancel' });
    expect(cancel?.ics).toContain('STATUS:CANCELLED');
    expect(await world.events(GRACE)).toEqual([]);
    expect(await world.run(GRACE, 'look', cancel?.id as string)).toMatchObject({
      status: 'cancelled',
    });
    expect(world.test.core.state.notifications.at(-1)?.messages.en.title).toBe(
      '“Planning” was cancelled',
    );
  });

  it('change and cancel one occurrence of a series, both directions', async () => {
    const world = await instance();
    const series = await world.create({ recurrence: DAILY });
    await world.operate(ADA, series.id, EVENT_OPERATIONS.notify);
    const [invite] = await world.deliver();
    await world.run(GRACE, 'accept', invite?.id as string);
    await world.deliver();

    const occurrence = await world.operate<ProviderEntity>(
      ADA,
      series.id,
      EVENT_OPERATIONS.updateOccurrence,
      {
        start: SECOND,
        event: {
          ...MEETING,
          title: 'Moved',
          guests: [GUEST],
          start: SECOND.replace('07', '09'),
          end: SECOND.replace('07', '10'),
        },
      },
    );
    expect(occurrence.data).toMatchObject({ untold: true });
    await world.operate(ADA, occurrence.id, EVENT_OPERATIONS.notify);
    const [one] = await world.deliver();
    expect(one?.ics).toContain('RECURRENCE-ID');
    expect(titles(await world.test.events(grace))).toEqual(['Planning', 'Moved']);

    await world.operate(ADA, series.id, EVENT_OPERATIONS.deleteOccurrence, {
      start: '2026-06-19T07:00:00.000Z',
    });
    await world.operate(ADA, series.id, EVENT_OPERATIONS.notify);
    const sent = await world.deliver();
    expect(sent.map(({ method }) => method)).toEqual(['CANCEL']);
    const theirs = (await world.events(GRACE)).find(({ recurrence }) => recurrence);
    expect(theirs?.exceptions).toContain('2026-06-19T07:00:00.000Z');

    // Grace answers one occurrence.
    await world.operate(GRACE, theirs?.id as string, EVENT_OPERATIONS.respond, {
      answer: 'declined',
      occurrence: '2026-06-17T07:00:00.000Z',
    });
    const [declined] = await world.send();
    expect(declined?.ics).toContain('RECURRENCE-ID');
  });

  it('tell those removed, and nobody unless asked', async () => {
    const world = await instance();
    const event = await world.create();
    await world.send();
    expect(world.mail.asked).toEqual([]);

    await world.operate(ADA, event.id, EVENT_OPERATIONS.notify);
    await world.deliver();
    expect(await world.operate(ADA, event.id, EVENT_OPERATIONS.notify)).toEqual({
      state: 'nothing',
    });
    await world.update(event, { guests: [{ name: null, address: 'mara@example.com' }] });
    await world.operate(ADA, event.id, EVENT_OPERATIONS.notify);
    await world.test.app.send();
    expect(world.mail.asked.slice(1).map(({ kind }) => kind)).toEqual(['cancel', 'request']);
  });

  it('keep a sharee from sending, and an invited person from editing', async () => {
    const world = await instance();
    const event = await world.create();
    const refused = await world.test.operate(
      graceWithin(world.work.id),
      EVENT_TYPE_ID,
      'write',
      event.id,
      EVENT_OPERATIONS.notify,
      {},
    );
    expect(refused.status).toBe(403);

    await world.operate(ADA, event.id, EVENT_OPERATIONS.notify);
    await world.deliver();
    const [theirs] = await world.test.events(grace);
    const edit = await world.test.call(
      grace,
      EVENT_TYPE_ID,
      'write',
      { entityId: theirs?.id },
      {
        method: 'PATCH',
        body: { ...MEETING, title: 'Mine', guests: [GUEST] },
      },
    );
    expect(edit.status).toBe(409);
  });

  it('try again after a failure, and say when it gives up', async () => {
    const world = await instance();
    const event = await world.create();
    await world.operate(ADA, event.id, EVENT_OPERATIONS.notify);
    world.mail.answers.push(new Response(null, { status: 500 }));
    const start = Date.now();
    await world.test.app.send(new Date(start));
    await world.test.app.send(new Date(start + 30_000));
    expect(world.mail.asked).toHaveLength(1);
    world.mail.answers.push(Response.json({ state: 'no-mailbox', message: null }));
    await world.test.app.send(new Date(start + 2 * 60_000));
    expect(world.mail.asked).toHaveLength(2);
    expect(world.test.core.state.notifications.at(-1)?.messages.en.title).toBe(
      'The invitations for “Planning” weren’t sent',
    );
    expect((await world.events(ADA))[0]?.untold).toBe(true);
  });
});

describe('an export', () => {
  it('holds the real UID, the organizer and what each answered', async () => {
    const world = await instance();
    const event = await world.create();
    await world.operate(ADA, event.id, EVENT_OPERATIONS.notify);
    const [invite] = await world.deliver();
    await world.run(GRACE, 'accept', invite?.id as string);
    await world.deliver();
    for (const account of [ADA, GRACE]) {
      const token = await world.test.core.accountDataToken({ accountId: account, kind: 'export' });
      const response = await world.test.app.request(APP_PROTOCOL_PATHS.export, {
        headers: { authorization: `Bearer ${token}` },
      });
      const tar = (await response.text()).replaceAll('\r\n ', '');
      expect(tar).toContain(`UID:${event.id}@ismou`);
      expect(tar).toContain('ORGANIZER');
      expect(tar).toContain('PARTSTAT=ACCEPTED');
    }
  });
});

describe('a hostile message', () => {
  /** Ada invited Grace, who has the event; the forger reuses its `UID`. */
  async function invited() {
    const world = await instance();
    const event = await world.create();
    await world.operate(ADA, event.id, EVENT_OPERATIONS.notify);
    const [invite] = await world.deliver();
    const ics = invite?.ics as string;
    let count = 0;
    const forge = (ownerId: string, text: string, data: Partial<MailInvitation> = {}) => {
      const id = `forged-${++count}`;
      world.mail.emails.set(id, {
        ics: text,
        data: {
          from: 'ada@example.com',
          addresses: [addressOf(ownerId)],
          authenticated: true,
          autoFile: true,
          ...data,
        },
      });
      return id;
    };
    const later = ics.replace('SEQUENCE:0', 'SEQUENCE:9');
    return { ...world, event, ics, later, forge };
  }

  it('changes nothing from another sender, or unauthenticated', async () => {
    const world = await invited();
    const cancel = world.later.replace('METHOD:REQUEST', 'METHOD:CANCEL');
    for (const data of [{ from: 'evil@example.net' }, { authenticated: false }]) {
      const id = world.forge(GRACE, cancel, data);
      const state = await world.run(GRACE, 'process', id);
      expect(state.warning).toBe(data.from ? 'sender' : 'unverified');
      expect(await world.events(GRACE)).toHaveLength(1);
    }
    // Claiming to speak for the organizer changes nothing either.
    const spoofed = cancel
      .replace('SEQUENCE:9', 'SEQUENCE:10')
      .replace('ORGANIZER;', 'ORGANIZER;SENT-BY="mailto:evil@example.net";');
    await world.run(GRACE, 'add', world.forge(GRACE, spoofed, { from: 'evil@example.net' }));
    expect(await world.events(GRACE)).toHaveLength(1);
  });

  it('never changes the person’s own event', async () => {
    const world = await invited();
    const takeover = world.later
      .replace('SUMMARY:Planning', 'SUMMARY:Taken')
      .replaceAll('ada@example.com', 'evil@example.net');
    for (const method of ['REQUEST', 'CANCEL']) {
      const id = world.forge(ADA, takeover.replace('METHOD:REQUEST', `METHOD:${method}`), {
        from: 'evil@example.net',
      });
      await world.run(ADA, 'process', id);
      await world.run(ADA, 'add', id);
    }
    expect(await world.events(ADA)).toMatchObject([{ title: 'Planning', organizer: null }]);
  });

  it('takes a reply from the guest it speaks for only, once', async () => {
    const world = await invited();
    await world.run(GRACE, 'accept', 'email-1');
    const [reply] = await world.send();
    const ics = reply?.ics as string;
    const answerOfGrace = async () => (await world.events(ADA))[0]?.guests[0]?.answer;

    const forged = world.forge(ADA, ics, { from: 'evil@example.net' });
    expect((await world.run(ADA, 'process', forged)).warning).toBe('sender');
    const stranger = world.forge(ADA, ics.replaceAll('grace@', 'mara@'), {
      from: 'mara@example.com',
    });
    await world.run(ADA, 'process', stranger);
    const old = world.forge(ADA, ics.replace('SEQUENCE:0', 'SEQUENCE:4'), {
      from: 'grace@example.com',
    });
    await world.run(ADA, 'process', old);
    expect(await answerOfGrace()).toBe('needs-action');

    await world.run(ADA, 'process', reply?.id as string);
    expect(await answerOfGrace()).toBe('accepted');
    const replayed = world.forge(ADA, ics.replace('PARTSTAT=ACCEPTED', 'PARTSTAT=DECLINED'), {
      from: 'grace@example.com',
    });
    await world.run(ADA, 'process', replayed);
    expect(await answerOfGrace()).toBe('accepted');
  });

  it('is refused through a share, or from another app than the email’s', async () => {
    const world = await invited();
    const id = world.forge(GRACE, world.later);
    const via = { type: 'mail.email', id: 'x' };
    expect((await act(world.test, GRACE, 'look', id, { via })).status).toBe(403);
    expect((await act(world.test, GRACE, 'process', id, { callerAppId: 'drive' })).status).toBe(
      403,
    );
  });

  it('is not filed from spam, from a stranger’s flood, or when unreadable', async () => {
    const world = await instance();
    const file = (uid: string) =>
      [
        'BEGIN:VCALENDAR',
        'METHOD:REQUEST',
        'BEGIN:VEVENT',
        `UID:${uid}`,
        'DTSTART:20260701T100000Z',
        'ORGANIZER:mailto:spam@example.net',
        'ATTENDEE:mailto:grace@example.com',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n');
    const data = {
      from: 'spam@example.net',
      addresses: ['grace@example.com'],
      authenticated: true,
      autoFile: true,
    };
    world.mail.emails.set('junk', { ics: file('junk'), data: { ...data, autoFile: false } });
    await world.run(GRACE, 'process', 'junk');
    expect(await world.test.calendars(grace)).toEqual([]);

    for (let index = 0; index < 52; index++) {
      world.mail.emails.set(`m${index}`, { ics: file(`u${index}`), data });
      await world.run(GRACE, 'process', `m${index}`);
    }
    const events = await world.test.events(grace, {
      from: '2026-07-01T00:00:00.000Z',
      to: '2026-08-01T00:00:00.000Z',
    });
    expect(events).toHaveLength(50);
    expect(events[0]?.data).toMatchObject({ title: 'Untitled event' });

    for (const [id, ics] of [
      ['bad', 'not a calendar'],
      ['huge', `BEGIN:VCALENDAR\r\nX:${'a'.repeat(300_000)}\r\nEND:VCALENDAR`],
    ] as const) {
      world.mail.emails.set(id, { ics, data });
      expect(await world.run(GRACE, 'process', id)).toMatchObject({ status: 'unreadable' });
    }
  });
});

describe('a message naming an occurrence twice', () => {
  it('is kept once', async () => {
    const world = await instance();
    const occurrence = [
      'BEGIN:VEVENT',
      'UID:u',
      'RECURRENCE-ID:20260702T100000Z',
      'DTSTART:20260702T120000Z',
      'ORGANIZER:mailto:boss@example.net',
      'ATTENDEE:mailto:grace@example.com',
      'END:VEVENT',
    ];
    const ics = [
      'BEGIN:VCALENDAR',
      'METHOD:REQUEST',
      'BEGIN:VEVENT',
      'UID:u',
      'DTSTART:20260701T100000Z',
      'RRULE:FREQ=DAILY;COUNT=3',
      'ORGANIZER:mailto:boss@example.net',
      'ATTENDEE:mailto:grace@example.com',
      'END:VEVENT',
      ...occurrence,
      ...occurrence,
      'END:VCALENDAR',
    ].join('\r\n');
    const data = {
      from: 'boss@example.net',
      addresses: ['grace@example.com'],
      authenticated: true,
      autoFile: true,
    };
    world.mail.emails.set('twice', { ics, data });
    await world.run(GRACE, 'process', 'twice');
    const july = { from: '2026-07-01T00:00:00.000Z', to: '2026-08-01T00:00:00.000Z' };
    expect(await world.test.events(grace, july)).toHaveLength(2);
  });
});
