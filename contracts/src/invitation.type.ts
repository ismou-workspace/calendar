import { defineEntityType } from '@ismou-workspace/contracts';
import { z } from 'zod';

/*
 * `calendar.invitation`: one message about an event, to send by email (iMIP). Whoever sends mail
 * handles its `send` action; it reads this entity and its message, and nothing else of the
 * calendar. Its id is never reused and survives the deletion of its event.
 */

export const CALENDAR_INVITATION_TYPE_ID = 'calendar.invitation';

export const CALENDAR_INVITATION_METHODS = ['REQUEST', 'REPLY', 'CANCEL'] as const;
export type CalendarInvitationMethod = (typeof CALENDAR_INVITATION_METHODS)[number];

export const CalendarInvitationSchema = z.object({
  method: z.enum(CALENDAR_INVITATION_METHODS),
  to: z.array(z.email()).min(1).max(50),
  /** The address it must leave from (a REPLY: the one invited). `null`: the handler's default. */
  from: z.email().nullable(),
  title: z.string(),
});

export type CalendarInvitation = z.infer<typeof CalendarInvitationSchema>;

/** The kinds of `calendar.invitation`, naming what its handlers send. */
export const CALENDAR_INVITATION_KINDS = ['request', 'reply', 'cancel'] as const;

export const CALENDAR_INVITATION_OPERATIONS = {
  /** GET `?from=<address>` → `InvitationMessage`, `from` being the organizer. */
  message: 'message',
} as const;

export const CALENDAR_INVITATION_ACTIONS = {
  /** A server sending the message, answering `SendOutcome`. */
  send: 'send',
} as const;

/** The largest `.ics` an invitation holds. */
export const MAX_INVITATION_ICS_BYTES = 256 * 1024;

export const InvitationMessageSchema = z.object({
  subject: z.string().max(300),
  text: z.string().max(20_000),
  ics: z.string().max(MAX_INVITATION_ICS_BYTES),
});

export type InvitationMessage = z.infer<typeof InvitationMessageSchema>;

export const SendOutcomeSchema = z.object({
  state: z.enum(['sent', 'no-mailbox', 'refused']),
  message: z.string().nullable(),
});

export type SendOutcome = z.infer<typeof SendOutcomeSchema>;

export const calendarInvitationType = defineEntityType({
  id: CALENDAR_INVITATION_TYPE_ID,
  version: 1,
  parent: null,
  titleFields: ['title'],
  data: CalendarInvitationSchema,
  permissions: { read: null, share: 'read' },
  operations: { list: 'read', read: 'read', [CALENDAR_INVITATION_OPERATIONS.message]: 'read' },
  kinds: [...CALENDAR_INVITATION_KINDS],
  actions: { [CALENDAR_INVITATION_ACTIONS.send]: { permission: 'read', target: 'server' } },
  messages: {
    en: {
      name: 'Invitation to send',
      plural: 'Invitations to send',
      permissions: {
        read: {
          label: 'See invitations to send',
          description: 'Read the invitations waiting to be emailed, to send them.',
        },
        share: { label: 'Share invitations', description: 'Invitations are not shared.' },
      },
      operations: {
        list: 'List invitations to send',
        read: 'View an invitation to send',
        message: 'Write its email',
      },
      kinds: { request: 'Invitation', reply: 'Answer', cancel: 'Cancellation' },
      actions: { send: 'Send' },
    },
    fr: {
      name: 'Invitation à envoyer',
      plural: 'Invitations à envoyer',
      permissions: {
        read: {
          label: 'Voir les invitations à envoyer',
          description: 'Lire les invitations en attente d’envoi, pour les envoyer.',
        },
        share: {
          label: 'Partager les invitations',
          description: 'Les invitations ne se partagent pas.',
        },
      },
      operations: {
        list: 'Lister les invitations à envoyer',
        read: 'Voir une invitation à envoyer',
        message: 'Rédiger son e-mail',
      },
      kinds: { request: 'Invitation', reply: 'Réponse', cancel: 'Annulation' },
      actions: { send: 'Envoyer' },
    },
  },
});
