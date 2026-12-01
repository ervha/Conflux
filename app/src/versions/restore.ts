import { diffParts } from '@/data/diffHistory';
import type { SpaceContent } from '@/data/model';

export interface VersionRestoreSummary {
  readonly added: number;
  readonly changed: number;
  readonly trashed: number;
  readonly memosChanged: number;
}

/** ごみ箱から復帰するパーツも、盤面への追加として数える。 */
export function summarizeVersionRestore(current: SpaceContent, target: SpaceContent): VersionRestoreSummary {
  let added = 0;
  let changed = 0;
  let trashed = 0;
  let memosChanged = 0;

  for (const [id, part] of target.parts) {
    const existing = current.parts.get(id);
    if (!existing) added += 1;
    else if (diffParts(existing, part).length > 0) changed += 1;
  }
  for (const id of current.parts.keys()) {
    if (!target.parts.has(id)) trashed += 1;
  }
  for (const ch of new Set([...Object.keys(current.memos), ...Object.keys(target.memos)])) {
    if (current.memos[ch] !== target.memos[ch]) memosChanged += 1;
  }

  return { added, changed, trashed, memosChanged };
}
