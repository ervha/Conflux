import { z } from 'zod';
import { foldKanaVariants, normalizeSearchText } from '../search/searchText';
import type { ResearchKind, ResearchRecord, ResearchRecords } from './researchRecords';

import { LEGACY_RESEARCH_ID, PART_ID, RESEARCH_KINDS, researchDocumentId, researchKey } from './researchIds';

export const RESEARCH_STATES = ['未着手', '調査中', '検証待ち', '検証済み'] as const;
export const RESEARCH_SOURCES = [
  'GP', 'SG', 'AC', 'ACスクラッチ', 'コラボ', 'シーズナルイベント交換', '初期パーツ', '実機未確認',
] as const;

const rosterSchema = z.array(z.object({
  id: z.string().regex(PART_ID),
  name: z.string().trim().min(1),
  src: z.array(z.enum(RESEARCH_SOURCES)).min(1),
  detailConfirmed: z.boolean(),
  priority: z.boolean().default(false),
})).refine((entries) => new Set(entries.map(({ id }) => id)).size === entries.length,
  '調査項目 ID が重複しています');

const legacyResultSchema = z.object({
  assignee: z.string().optional(),
  state: z.enum(RESEARCH_STATES).default('未着手'),
  evidence: z.string().optional(),
  verifier: z.string().optional(),
  date: z.iso.date().optional(),
  gp: z.number().int().nonnegative().optional(),
  sg: z.number().int().nonnegative().optional(),
});

const initialResult = legacyResultSchema.parse({});
const resultsSchema = z.record(z.string().regex(LEGACY_RESEARCH_ID), legacyResultSchema);

const checks = {
  詳細確認: {
    content: '説明文、回転、スケール、カラー',
    method: '実機の詳細パネルとビルドパーツ設定で確認する。',
  },
  コネクト対応チェック: {
    content: '基本設定、送信条件、受信後の動作、ユーザー操作種別',
    method: 'ビルドパーツ設定を開き、マスターの各項目の有無とパーツ種別のユーザー操作を確認する。',
  },
  カテゴリー確認: {
    content: 'サブカテゴリーの割り当て',
    method: '文献を確認し、該当するサブカテゴリーを登録する。',
  },
} satisfies Record<ResearchKind, { content: string; method: string }>;

export function buildResearchItems(rosterData: unknown, resultData: unknown = {}) {
  const roster = rosterSchema.parse(rosterData);
  const results = resultsSchema.parse(resultData);
  return roster.map(({ id, name, src, detailConfirmed, priority }) => ({
    id, name, sources: src, priority,
    sections: RESEARCH_KINDS.map((kind): ResearchSection => {
      const check = kind === '詳細確認' && detailConfirmed
        ? { ...checks[kind], content: '回転、スケール、カラー' }
        : checks[kind];
      const result = results[researchDocumentId({ id, section: kind })] ?? initialResult;
      return { kind, detailConfirmed, ...check, ...result };
    }),
  }));
}

export type ResearchSection = z.infer<typeof legacyResultSchema> & {
  kind: ResearchKind;
  detailConfirmed: boolean;
  content: string;
  method: string;
  record?: ResearchRecord;
};

export type ResearchItem = ReturnType<typeof buildResearchItems>[number];

export function applyResearchRecords(items: readonly ResearchItem[], records: ResearchRecords) {
  return items.map((item) => ({
    ...item,
    sections: item.sections.map((section): ResearchSection => {
      const record = records.get(researchKey({ id: item.id, section: section.kind }));
      if (!record || ('result' in record && record.result.kind !== section.kind)) return section;
      return {
        ...section,
        record,
        state: record.state,
        assignee: record.assignee,
        verifier: record.state === '検証済み' ? record.verifier : undefined,
        evidence: 'evidence' in record ? record.evidence : undefined,
        date: 'date' in record ? record.date : undefined,
      };
    }),
  }));
}

export type ResearchFilters = {
  kind: ResearchKind | '';
  state: ResearchSection['state'] | '';
  source: (typeof RESEARCH_SOURCES)[number] | '';
  query: string;
};

export function filterResearchItems(items: readonly ResearchItem[], filters: ResearchFilters) {
  const words = normalizeSearchText(filters.query).trim().split(/\s+/).filter(Boolean)
    .map((word) => ({ word, folded: foldKanaVariants(word) }));
  return items.filter((item) => {
    if (filters.source && !item.sources.includes(filters.source)) return false;
    const sections = item.sections.filter(({ kind, state }) =>
      (!filters.kind || kind === filters.kind) && (!filters.state || state === filters.state));
    if (!sections.length) return false;
    if (!words.length) return true;

    const searchable = normalizeSearchText([
      item.id, item.name, ...item.sources,
      ...sections.flatMap(({ kind, content, method, assignee, state, evidence, verifier, date }) =>
        [kind, content, method, assignee, state, evidence, verifier, date]),
    ].join(' '));
    const foldedSearchable = foldKanaVariants(searchable);
    return words.every(({ word, folded }) =>
      searchable.includes(word) || (folded !== '' && foldedSearchable.includes(folded)),
    );
  });
}
