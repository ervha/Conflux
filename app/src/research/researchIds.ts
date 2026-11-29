import legacyIds from '../../research/legacy-ids.json';
import type { ResearchKind, ResearchTarget } from './researchRecords';

export const PART_ID = /^R-[0-9]{4,}$/;
export const LEGACY_RESEARCH_ID = /^(R|C)-[0-9]{4,}$/;

const suffixes = {
  詳細確認: 'detail',
  コネクト対応チェック: 'connect',
  カテゴリー確認: 'category',
} as const satisfies Record<ResearchKind, string>;

export const RESEARCH_KINDS = ['詳細確認', 'コネクト対応チェック', 'カテゴリー確認'] as const;

export function researchKey({ id, section }: ResearchTarget) {
  return `${id}-${suffixes[section]}`;
}

const legacyByKey = new Map<string, string>();
const keyByDocumentId = new Map<string, string>();
for (const [id, ids] of Object.entries(legacyIds)) {
  for (const section of RESEARCH_KINDS) {
    const legacyId = ids[suffixes[section]];
    const key = researchKey({ id, section });
    legacyByKey.set(key, legacyId);
    keyByDocumentId.set(legacyId, key);
  }
}

export function researchDocumentId(target: ResearchTarget) {
  const key = researchKey(target);
  // Keep a single Firestore document per section across old and new clients.
  return legacyByKey.get(key) ?? key;
}

export function researchKeyFromDocumentId(id: string) {
  const legacyKey = keyByDocumentId.get(id);
  if (legacyKey) return legacyKey;

  const separator = id.lastIndexOf('-');
  const partId = id.slice(0, separator);
  const suffix = id.slice(separator + 1);
  const section = RESEARCH_KINDS.find((kind) => suffixes[kind] === suffix);
  if (!section || !PART_ID.test(partId)) return undefined;

  // A mapped section always uses its original document.
  const key = researchKey({ id: partId, section });
  return legacyByKey.has(key) ? undefined : key;
}
