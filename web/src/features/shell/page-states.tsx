import {
  Button,
  Empty,
  FailureBanner,
  PageState,
  PartialFailure,
  Skeleton,
} from '@ismou-workspace/ui';
import { useNavigate } from 'react-router';
import { CALENDAR_WEB_PATHS } from '../../app.paths';
import { useMessages } from '../../translations';
import type { CalendarData } from '../model/use-calendar-data';
import { useCalendarDialogs } from './calendar-dialogs';

const BLOCKS = ['a', 'b', 'c', 'd', 'e', 'f'];

/** The shape of a page's grid or list while it comes. */
export function CalendarSkeleton() {
  return (
    <div role="status" aria-busy="true" className="grid gap-2">
      {BLOCKS.map((block) => (
        <Skeleton key={block} className="h-14 w-full rounded-inner" />
      ))}
    </div>
  );
}

/** A load that failed, inline where the page was loading: the banner, with "Try again". */
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const t = useMessages();
  return (
    <FailureBanner title={t.states.failedTitle} onRetry={onRetry} className="mb-4">
      {t.states.failedText}
    </FailureBanner>
  );
}

/** One notice for the sources that didn't answer. */
export function SilentSources({ data }: { data: CalendarData }) {
  const t = useMessages();
  if (data.silent.length === 0) return null;
  const names = data.silent.map((provider) => provider.name);
  return (
    <PartialFailure
      sources={names}
      title={t.states.partial(names.join(', '))}
      onRetry={data.refetch}
      className="mb-4"
    >
      {t.states.partialText}
    </PartialFailure>
  );
}

function NoCalendar() {
  const t = useMessages();
  const dialogs = useCalendarDialogs();
  return (
    <Empty
      title={t.states.emptyTitle}
      action={
        <Button variant="ink" onClick={() => dialogs.newCalendar()}>
          {t.states.createCalendar}
        </Button>
      }
    >
      {t.states.emptyText}
    </Empty>
  );
}

/** What stands in place of a page's content: loading, failed, or no calendar at all. */
export function PageBody({
  data,
  searching = false,
  children,
}: {
  data: CalendarData;
  /** A search shows its results even with no calendar. */
  searching?: boolean;
  children: React.ReactNode;
}) {
  if (data.failed) return <LoadFailed onRetry={data.refetch} />;
  if (data.isPending) return <CalendarSkeleton />;
  return (
    <>
      <SilentSources data={data} />
      {!searching && !data.hasCalendar && data.silent.length === 0 ? <NoCalendar /> : children}
    </>
  );
}

export function PageNotFound() {
  const t = useMessages();
  const navigate = useNavigate();
  return (
    <PageState
      state="notFound"
      title={t.frame.notFound}
      text=""
      action={{
        label: t.frame.backToCalendar,
        onAct: () => navigate(CALENDAR_WEB_PATHS.week),
      }}
    />
  );
}
