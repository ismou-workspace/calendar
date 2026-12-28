import { useUndoable } from '@ismou-workspace/app-react';
import { ApiError } from '@ismou-workspace/web-kit';
import { useCallback } from 'react';
import { useMessages } from '../../translations';

/** Says a write failed: offline, the server's own refusal, or that it didn't answer. */
export function useFailure() {
  const t = useMessages();
  const { done } = useUndoable();
  return useCallback(
    (error: unknown) => {
      const refused = error instanceof ApiError && error.status >= 400 && error.status < 500;
      done({
        message: !navigator.onLine
          ? t.states.offline
          : refused
            ? error.message
            : t.states.saveFailed,
      });
    },
    [done, t],
  );
}
