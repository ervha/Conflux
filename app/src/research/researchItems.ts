import { z } from 'zod';

export const RESEARCH_KINDS = ['詳細確認', 'コネクト対応チェック'] as const;
export const RESEARCH_STATES = ['未着手', '調査中', '検証待ち', '検証済み'] as const;

const rosterSchema = z.array(z.object({
  name: z.string().trim().min(1),
  src: z.string().trim(),
  detailConfirmed: z.boolean(),
  wikiOnly: z.boolean(),
}));

const resultSchema = z.object({
  assignee: z.string().optional(),
  state: z.enum(RESEARCH_STATES).default('未着手'),
  evidence: z.string().optional(),
  verifier: z.string().optional(),
  date: z.iso.date().optional(),
  gp: z.number().int().nonnegative().optional(),
  sg: z.number().int().nonnegative().optional(),
});

const initialResult = resultSchema.parse({});
const resultsSchema = z.record(z.string().regex(/^R-\d{4,}$/), resultSchema);
type ResearchKind = (typeof RESEARCH_KINDS)[number];

const checks = {
  詳細確認: {
    content: '説明文と属性',
    method: '実機の詳細パネルで1ページ目の説明文と2ページ目の属性を確認する。',
  },
  コネクト対応チェック: {
    content: '基本設定、送信条件、受信後の動作、ユーザー操作種別',
    method: 'ビルドパーツ設定で表示・接触判定・アクセス機能・コネクトの送受信を確認する。送信可能になるアクションと、コネクトID 000〜999を指定できるかを調べる。受信後の動作を実機で確認し、パーツ種別ごとのユーザー操作が接触のみかアクセスのみかを記録する。',
  },
} satisfies Record<ResearchKind, { content: string; method: string }>;

export function buildResearchItems(rosterData: unknown, resultData: unknown = {}) {
  const roster = rosterSchema.parse(rosterData);
  const results = resultsSchema.parse(resultData);
  return roster.flatMap(({ name, src, detailConfirmed, wikiOnly }, index) =>
    RESEARCH_KINDS.flatMap((kind, offset) => {
      // 確認済みの詳細にも番号を予約し、他の項目の ID を固定する。
      if (kind === '詳細確認' && detailConfirmed) return [];
      const id = 'R-' + String(index * RESEARCH_KINDS.length + offset + 1).padStart(4, '0');
      return [{
        id,
        name,
        source: src || '不明',
        wikiOnly,
        kind,
        ...checks[kind],
        ...(results[id] ?? initialResult),
      }];
    }),
  );
}

export type ResearchItem = ReturnType<typeof buildResearchItems>[number];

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
    if (filters.source && item.source !== filters.source) return false;
    if (!words.length) return true;

    const searchable = normalize([
      item.id, item.name, item.source, item.kind, item.content, item.method,
      item.assignee, item.state, item.evidence, item.verifier, item.date,
      item.wikiOnly ? '文献' : '',
    ].join(' '));
    return words.every((word) => searchable.includes(word));
  });
}
