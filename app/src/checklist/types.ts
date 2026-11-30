// P09 配線チェックリストの公開境界型。
import type { CheckMap, MemoMap } from '@/data';
import type { Part } from '@/domain';

export type ChecklistViewMode = 'channel' | 'part';

export interface CheckRowEntry {
  readonly partId: string;
  readonly rowId: string;
  readonly checked: boolean;
}

export interface WiringChecklistPanelProps {
  readonly spaceName: string;
  readonly parts: readonly Part[];
  readonly memos: MemoMap;
  readonly checked: CheckMap;
  readonly canEdit: boolean;
  readonly loading?: boolean;
  readonly error?: unknown | null;
  readonly onToggle: (partId: string, rowId: string) => void;
  readonly onSetMany: (entries: readonly CheckRowEntry[]) => void;
  readonly onSaveMemo: (channel: number, text: string) => void;
  readonly onFocusChannel?: (channel: number) => void;
  readonly onClose: () => void;
}
