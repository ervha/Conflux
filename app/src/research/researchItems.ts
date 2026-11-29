import { z } from 'zod';
import type { ResearchKind, ResearchRecord, ResearchRecords } from './researchRecords';

export const RESEARCH_KINDS = ['詳細確認', 'コネクト対応チェック', 'カテゴリー確認'] as const;
export const RESEARCH_STATES = ['未着手', '調査中', '検証待ち', '検証済み'] as const;

const rosterSchema = z.array(z.object({
  name: z.string().trim().min(1),
  src: z.array(z.string().trim().min(1)).min(1),
  detailConfirmed: z.boolean(),
  ids: z.object({
    詳細確認: z.string().regex(/^R-\d{4,}$/),
    コネクト対応チェック: z.string().regex(/^R-\d{4,}$/),
    カテゴリー確認: z.string().regex(/^C-\d{4,}$/),
  }),
})).refine((entries) => {
  const ids = entries.flatMap((entry) => Object.values(entry.ids));
  return new Set(ids).size === ids.length;
}, '調査項目 ID が重複しています');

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
const resultsSchema = z.record(z.string().regex(/^R-\d{4,}$/), legacyResultSchema);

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
    content: 'カテゴリーの割り当て',
    method: '文献を確認し、該当するカテゴリーを登録する。',
  },
} satisfies Record<ResearchKind, { content: string; method: string }>;

export function buildResearchItems(rosterData: unknown, resultData: unknown = {}) {
  const roster = rosterSchema.parse(rosterData);
  const results = resultsSchema.parse(resultData);
  return roster.flatMap(({ name, src, detailConfirmed, ids }) =>
    RESEARCH_KINDS.map((kind) => {
      const id = ids[kind];
      const check = kind === '詳細確認' && detailConfirmed
        ? { ...checks[kind], content: '回転、スケール、カラー' }
        : checks[kind];
      return { id, name, sources: src, detailConfirmed, kind, ...check, ...(results[id] ?? initialResult) };
    }),
  );
}

export type ResearchItem = ReturnType<typeof buildResearchItems>[number] & { record?: ResearchRecord };

export function applyResearchRecords(items: readonly ResearchItem[], records: ResearchRecords) {
  return items.map((item): ResearchItem => {
    const record = records.get(item.id);
    if (!record || ('result' in record && record.result.kind !== item.kind)) return item;
    return {
      ...item,
      record,
      state: record.state,
      assignee: record.assignee,
      verifier: record.state === '検証済み' ? record.verifier : undefined,
      evidence: 'evidence' in record ? record.evidence : undefined,
      date: 'date' in record ? record.date : undefined,
    };
  });
}

export type ResearchFilters = {
  kind: ResearchKind | '';
  state: ResearchItem['state'] | '';
  source: string;
  query: string;
};

function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase();
}

export function filterResearchItems(items: readonly ResearchItem[], filters: ResearchFilters) {
  const words = normalize(filters.query).trim().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    if (filters.kind && item.kind !== filters.kind) return false;
    if (filters.state && item.state !== filters.state) return false;
    if (filters.source && !item.sources.includes(filters.source)) return false;
    if (!words.length) return true;

    const searchable = normalize([
      item.id, item.name, ...item.sources, item.kind, item.content, item.method,
      item.assignee, item.state, item.evidence, item.verifier, item.date,
    ].join(' '));
    return words.every((word) => searchable.includes(word));
  });
}
