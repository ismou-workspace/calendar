import type { CalendarReference } from '@ismou-workspace/calendar-contracts/api';
import { useCallback } from 'react';
import { referenceKey } from './use-calendars';
import { useFailure } from './use-failure';
import { usePreferences, useSavePreferences } from './use-preferences';

/** Hides a calendar that shows, shows one that is hidden. */
export function useToggleShown() {
  const { preferences } = usePreferences();
  const save = useSavePreferences();
  const fail = useFailure();
  return useCallback(
    (reference: CalendarReference) => {
      const key = referenceKey(reference);
      const others = preferences.hidden.filter((one) => referenceKey(one) !== key);
      const hidden =
        others.length < preferences.hidden.length ? others : [...preferences.hidden, reference];
      void save({ hidden }).catch(fail);
    },
    [preferences.hidden, save, fail],
  );
}
