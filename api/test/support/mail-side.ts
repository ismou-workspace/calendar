import { APP_PROTOCOL_PATHS, CORE_API_PATHS, fillPath } from '@ismou-workspace/contracts';
import type { MailInvitation } from '@ismou-workspace/mail-contracts';
import { Hono } from 'hono';
import type { CalendarTest } from './calendar-test-app';

/*
 * The mail side as the calendar app sees it through the core: what it is asked to send, and the
 * invitations emails carry.
 */

export interface Email {
  data: MailInvitation;
  ics: string;
}

export function createMailSide() {
  const emails = new Map<string, Email>();
  const asked: { id: string; ownerId: string; kind: string }[] = [];
  const answers: Response[] = [];

  const routes = new Hono()
    .post('/api/entities/calendar.invitation/:provider/:owner/:id/actions/send', (context) => {
      const { owner, id } = context.req.param();
      asked.push({ id, ownerId: owner, kind: context.req.query('kind') ?? '' });
      return answers.shift() ?? context.json({ state: 'sent', message: null });
    })
    .get(CORE_API_PATHS.entityOperation, (context) => {
      const email = emails.get(context.req.param('entityId'));
      return email ? context.body(email.ics) : context.body(null, 404);
    })
    .get(CORE_API_PATHS.entity, (context) => {
      const email = emails.get(context.req.param('entityId'));
      return email ? context.json({ entity: { data: email.data } }) : context.body(null, 404);
    });

  return { routes, emails, asked, answers };
}

export type MailSide = ReturnType<typeof createMailSide>;

/** Runs an action of `mail.invitation` as the core calls it, on an email of `ownerId`. */
export async function act(
  test: CalendarTest,
  ownerId: string,
  action: string,
  emailId: string,
  { callerAppId = 'mail', via = null as { type: string; id: string } | null } = {},
): Promise<Response> {
  const type = 'mail.invitation';
  return test.app.request(fillPath(APP_PROTOCOL_PATHS.handledAction, { type, action }), {
    method: 'POST',
    headers: {
      authorization: `Bearer ${await test.core.handlerToken({ subject: ownerId, callerAppId })}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      entity: { type, providerId: 'mail', ownerId, id: emailId, via },
      kind: 'invitation',
      grant: { accessToken: 'grant', expiresAt: new Date(Date.now() + 60_000).toISOString() },
    }),
  });
}
