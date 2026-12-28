import type { ActionHandler, Handlers } from '@ismou-workspace/app-server';
import type { Reply } from '@ismou-workspace/calendar-contracts';
import {
  type InvitationState,
  MAIL_INVITATION_ACTIONS,
  MAIL_INVITATION_TYPE_ID,
} from '@ismou-workspace/mail-contracts';
import { HTTPException } from 'hono/http-exception';
import type { PreferencesService } from '../preferences/preferences.service';
import { type CoreWithToken, type Received, readInvitation } from './received';
import type { ReceivingService } from './receiving.service';

export interface InvitationHandlerOptions {
  withToken: CoreWithToken;
  preferences: Pick<PreferencesService, 'stored'>;
  receiving: () => ReceivingService;
}

type Run = (
  ownerId: string,
  received: Received,
  accountApp: string,
) => InvitationState | Promise<InvitationState>;

/** The actions of `mail.invitation`: everything is for the email's owner. */
export function createInvitationHandlers({
  withToken,
  preferences,
  receiving,
}: InvitationHandlerOptions): Handlers {
  const handle =
    (run: Run, { byProvider = false } = {}): ActionHandler =>
    async (call) => {
      const { entity, callerAppId } = call;
      // A share gives the email to read, never its reader's calendar to the sender.
      if (entity.via || (byProvider && callerAppId !== entity.providerId)) {
        throw new HTTPException(403, { message: 'Only the email’s owner acts on it.' });
      }
      const { ownerId } = entity;
      const own = preferences.stored(ownerId);
      const timeZone = own.timeZone ?? own.deviceTimeZone ?? 'UTC';
      const received = await readInvitation(withToken, call, timeZone);
      return Response.json(await run(ownerId, received, entity.providerId));
    };

  const answering = (answer: Reply) =>
    handle((ownerId, received, app) => receiving().answer(ownerId, received, answer, app));

  return {
    [MAIL_INVITATION_TYPE_ID]: {
      [MAIL_INVITATION_ACTIONS.look]: handle((ownerId, received) =>
        receiving().look(ownerId, received),
      ),
      [MAIL_INVITATION_ACTIONS.process]: handle(
        (ownerId, received, app) => receiving().apply(ownerId, received, 'process', app),
        { byProvider: true },
      ),
      [MAIL_INVITATION_ACTIONS.add]: handle((ownerId, received, app) =>
        receiving().apply(ownerId, received, 'add', app),
      ),
      [MAIL_INVITATION_ACTIONS.accept]: answering('accepted'),
      [MAIL_INVITATION_ACTIONS.tentative]: answering('tentative'),
      [MAIL_INVITATION_ACTIONS.decline]: answering('declined'),
    },
  };
}
