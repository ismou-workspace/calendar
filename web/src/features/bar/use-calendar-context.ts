import { PageActionError, usePageAction } from '@ismou-workspace/app-react';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import {
  CALENDAR_WEB_PARAMS,
  CALENDAR_WEB_PATHS,
  formatEventAddress,
  parseEventAddress,
} from '../../app.paths';
import { parseDay } from '../time/zone';

const ShowDate = z.object({ date: z.iso.date().describe('The day to show, `YYYY-MM-DD`.') });
const SwitchView = z.object({
  view: z.enum(['week', 'month', 'upcoming']),
  days: z.union([z.literal(1), z.literal(5), z.literal(7)]).optional(),
});
const OpenEvent = z.object({
  event: z.string().describe('The event, as `<providerId>/<ownerId>/<id>`.'),
  start: z.iso.datetime({ offset: true }).optional().describe('The occurrence, for a series.'),
});

/** What Artemis may do on the page: show a date, switch view, open an event. */
export function useCalendarActions() {
  const navigate = useNavigate();
  usePageAction({
    name: 'show_date',
    description: 'Shows the week of a date.',
    input: ShowDate,
    run: ({ date }) => {
      if (!parseDay(date)) throw new PageActionError(`No such day: ${date}.`);
      navigate(`${CALENDAR_WEB_PATHS.week}?${CALENDAR_WEB_PARAMS.date}=${date}`);
    },
  });
  usePageAction({
    name: 'switch_view',
    description: 'Switches to the week, the month or the upcoming events.',
    input: SwitchView,
    run: ({ view, days }) => {
      const query = days ? `?${CALENDAR_WEB_PARAMS.days}=${days}` : '';
      navigate(`${CALENDAR_WEB_PATHS[view]}${query}`);
    },
  });
  usePageAction({
    name: 'open_event',
    description: 'Opens the detail of an event over the page.',
    input: OpenEvent,
    run: ({ event, start }) => {
      const address = parseEventAddress(event);
      if (!address) throw new PageActionError(`No event "${event}".`);
      const query = new URLSearchParams({
        [CALENDAR_WEB_PARAMS.event]: formatEventAddress(address),
        ...(start && { [CALENDAR_WEB_PARAMS.start]: start }),
      });
      navigate(`?${query}`);
    },
  });
}
