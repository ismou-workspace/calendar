import { PageState } from '@ismou-workspace/ui';
import { PageNotFound } from '../features/shell/page-states';
import { PlacesPage } from '../features/shell/places-page';
import { useMessages } from '../translations';

export function NotFoundPage() {
  return (
    <PlacesPage place="week">
      <PageNotFound />
    </PlacesPage>
  );
}

/** A rendering that failed: outside the shell, so without its bar or dialogs. */
export function ErrorPage() {
  const t = useMessages();
  return (
    <PageState
      state="broken"
      title={t.states.failedTitle}
      action={{ label: t.common.retry, onAct: () => window.location.reload() }}
    />
  );
}
