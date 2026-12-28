import {
  availabilityType,
  calendarInvitationType,
  calendarType,
  eventType,
} from '@ismou-workspace/calendar-contracts';
import { contactType } from '@ismou-workspace/contacts-contracts';
import { APP_PROTOCOL_PATHS, type AppManifestDeclaration } from '@ismou-workspace/contracts';
import {
  MAIL_INVITATION_ACTIONS,
  MAIL_INVITATION_KINDS,
  MAIL_INVITATION_TYPE_ID,
  mailInvitationType,
} from '@ismou-workspace/mail-contracts';

export const calendarManifest: AppManifestDeclaration = {
  id: 'calendar',
  name: 'Calendar',
  description: 'Plan events, share calendars and keep your contacts’ birthdays in sight.',
  tint: 'coral',
  goKey: 'k',
  settings: { scopes: ['account'], place: 'apps' },
  search: '/upcoming',
  // What another app opens to propose an event.
  opens: { 'web+event': '/new' },
  commands: [
    { id: 'new-event', icon: 'calendar-plus', path: '/new', shortcut: 'c' },
    { id: 'today', icon: 'calendar-dot', path: '/week' },
    { id: 'quick-event', icon: 'calendar-plus', path: '/new', accepts: 'text', suits: 'date' },
  ],
  messages: {
    en: {
      commands: {
        'new-event': { label: 'New event', keywords: ['add', 'plan', 'appointment'] },
        today: { label: 'See today in Calendar', keywords: ['today', 'agenda'] },
        'quick-event': { label: 'Add “{text}” to Calendar', keywords: ['event', 'calendar'] },
      },
    },
    fr: {
      commands: {
        'new-event': {
          label: 'Nouvel événement',
          keywords: ['ajouter', 'planifier', 'rendez-vous'],
        },
        today: { label: 'Voir aujourd’hui dans Agenda', keywords: ['jour', 'planning'] },
        'quick-event': {
          label: 'Ajouter « {text} » à l’agenda',
          keywords: ['événement', 'agenda'],
        },
      },
    },
  },
  permissions: [
    'account:read',
    'directory:read',
    'calendar.calendar:read',
    'calendar.calendar:write',
    'calendar.calendar:share',
    'calendar.event:read',
    'calendar.event:write',
    'calendar.event:share',
    'calendar.availability:read',
    'calendar.availability:share',
    // Used only: the contacts' birthdays, from every provider.
    'contacts.contact:read',
    // The invitations received by email, and those it has a mail app send.
    'mail.invitation:read',
    'mail.invitation:respond',
    'calendar.invitation:read',
  ],
  types: [
    calendarType,
    eventType,
    availabilityType,
    contactType,
    calendarInvitationType,
    mailInvitationType,
  ],
  kinds: {
    [MAIL_INVITATION_TYPE_ID]: MAIL_INVITATION_KINDS.map((kind) => ({
      kind,
      icon: APP_PROTOCOL_PATHS.icon,
    })),
  },
  handles: {
    [MAIL_INVITATION_TYPE_ID]: Object.fromEntries(
      Object.values(MAIL_INVITATION_ACTIONS).map((action) => [action, [...MAIL_INVITATION_KINDS]]),
    ),
  },
};
