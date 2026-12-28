import { type PageEntity, usePageContext } from '@ismou-workspace/app-react';
import { useSearchParams } from 'react-router';
import { CALENDAR_WEB_PARAMS, parseEventAddress } from '../../app.paths';
import type { EventOccurrence, Occurrence } from '../model/occurrences';

/** As many as the bar is told of. */
const TOLD = 100;

function lineOf(one: EventOccurrence, open: boolean): PageEntity {
  const { event } = one;
  return {
    type: event.type,
    providerId: event.providerId,
    ownerId: event.ownerId,
    id: event.id,
    via: event.access.via,
    title: `${one.title}, ${one.at}`,
    selected: open,
  };
}

/** Tells the bar what a page shows: its place, dates and zone, and the events on it. */
export function usePageOccurrences(
  title: string,
  zone: string,
  occurrences: readonly Occurrence[],
): void {
  const [params] = useSearchParams();
  const opened = parseEventAddress(params.get(CALENDAR_WEB_PARAMS.event));
  usePageContext({
    title,
    description: `Times are read in ${zone}.`,
    entities: occurrences
      .filter((one) => one.kind === 'event')
      .slice(0, TOLD)
      .map((one) =>
        lineOf(one, opened?.id === one.event.id && opened.providerId === one.event.providerId),
      ),
  });
}
