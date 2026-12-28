import { useSyncExternalStore } from 'react';

const QUERY = '(max-width: 700px)';

function subscribe(onChange: () => void) {
  const media = window.matchMedia?.(QUERY);
  media?.addEventListener('change', onChange);
  return () => media?.removeEventListener('change', onChange);
}

/** As the design system's `phone` variant: the app fills the window. */
export const useIsPhone = () =>
  useSyncExternalStore(subscribe, () => window.matchMedia?.(QUERY).matches ?? false);
