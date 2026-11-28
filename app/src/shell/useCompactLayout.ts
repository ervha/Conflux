import { useSyncExternalStore } from 'react';

const COMPACT_LAYOUT_QUERY = '(width < 768px)';

function subscribe(onChange: () => void) {
  const query = window.matchMedia?.(COMPACT_LAYOUT_QUERY);
  query?.addEventListener?.('change', onChange);
  return () => query?.removeEventListener?.('change', onChange);
}

function getSnapshot() {
  return window.matchMedia?.(COMPACT_LAYOUT_QUERY).matches ?? false;
}

export function useCompactLayout() {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
