import type { CheckMap } from '@/data';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useSpaceStore } from '@/stores/useSpaceStore';

const emptyChecks: CheckMap = {};

export function useBoardChecks(): CheckMap {
  const isPreview = useSpaceStore((s) => s.versionPreview !== null);
  return useChecklistStore((s) => isPreview ? emptyChecks : s.checked);
}
