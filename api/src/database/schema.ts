import { platformTables } from '@ismou-workspace/app-server';

/* Every table of the calendar app. Import as a namespace: `import * as schema`. */

export const { appKeys, appSessions, appSignInAttempts } = platformTables;
export { calendarColors, calendars } from '../modules/calendars/calendar.entity';
export { calendarEvents } from '../modules/events/calendar-event.entity';
export { invitationOutbox } from '../modules/invitations/outbox.entity';
export { hiddenCalendars, preferences } from '../modules/preferences/preferences.entity';
export { eventReminders, sentReminders } from '../modules/reminders/reminder.entity';
