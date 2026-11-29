import { z } from 'zod';

export const RESEARCH_ID = /^(R|C)-[0-9]{4,}$/;
export const NAME_LIMIT = 80;
const name = z.string().trim().min(1).max(NAME_LIMIT);
const optionId = z.string().regex(/^[a-zA-Z0-9-]{1,50}$/);
export const labelSchema = z.string().trim().min(1).max(100);
export const CAPABILITIES = ['対応', '非対応'] as const;
export const COLORS = ['両方に対応', '片方のみ', '変更できない'] as const;
export const PRESENCE = ['あった', 'なかった'] as const;
export const OPERATIONS = ['接触のみ', 'アクセスのみ', 'その他・対象外'] as const;
export const MASTER_KINDS = ['connect', 'category'] as const;

export const masterSchema = z.object({
  id: optionId,
  kind: z.enum(MASTER_KINDS),
  label: labelSchema,
});
export type MasterItem = z.infer<typeof masterSchema>;
const optionSchema = masterSchema.pick({ id: true, label: true });

export const initialConnectItems: readonly MasterItem[] = [
  ['basic-display', '基本設定・表示'],
  ['basic-contact', '基本設定・接触判定'],
  ['basic-access', '基本設定・アクセス機能'],
  ['basic-connect', '基本設定・コネクトの送受信'],
  ['send-actions', '送信条件・送信可能になるアクションの種類'],
  ['send-id', '送信条件・コネクトIDの指定'],
  ['receive-display', '受信後の動作・表示／非表示'],
  ['receive-contact', '受信後の動作・接触判定の有効／無効'],
  ['receive-access', '受信後の動作・アクセス判定の有効／無効'],
  ['receive-connect', '受信後の動作・送受信の有効／無効'],
  ['receive-open', '受信後の動作・開ける／閉める'],
  ['receive-cutin', '受信後の動作・カットイン'],
  ['receive-se', '受信後の動作・SE'],
  ['special-teleporter', 'パーツ特殊項目・連動テレポーター番号'],
  ['special-action', 'パーツ特殊項目・送信条件になるアクション'],
  ['special-mine-direction', 'パーツ特殊項目・マイン系の方向'],
  ['special-mine-distance', 'パーツ特殊項目・マイン系の距離'],
  ['special-mine-return', 'パーツ特殊項目・マイン系の戻り時間'],
].map(([id, label]) => masterSchema.parse({ id, label, kind: 'connect' }));

export const resultSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('詳細確認'),
    description: z.string().trim().max(4000),
    rotation: z.enum(CAPABILITIES),
    scale: z.enum(CAPABILITIES),
    color: z.enum(COLORS),
  }),
  z.object({
    kind: z.literal('コネクト対応チェック'),
    partType: labelSchema,
    operation: z.enum(OPERATIONS),
    options: z.array(optionSchema.extend({ presence: z.enum(PRESENCE) })).min(1).max(300),
  }),
  z.object({
    kind: z.literal('カテゴリー確認'),
    categories: z.array(optionSchema).max(300),
  }),
]);

export type ResearchResult = z.infer<typeof resultSchema>;
export type ResearchKind = ResearchResult['kind'];

const actor = z.object({ assignee: name, assigneeUid: z.string().min(1) });
const submitted = actor.extend({
  result: resultSchema,
  evidence: z.string().trim().max(1000),
  date: z.iso.date(),
});

export const researchRecordSchema = z.discriminatedUnion('state', [
  actor.extend({ state: z.literal('調査中') }),
  submitted.extend({ state: z.literal('検証待ち') }),
  submitted.extend({ state: z.literal('検証済み'), verifier: name, verifierUid: z.string().min(1) }),
]);
export type ResearchRecord = z.infer<typeof researchRecordSchema>;
export type ResearchRecords = ReadonlyMap<string, ResearchRecord>;

export type ResearchAction =
  | { kind: 'claim'; id: string; name: string }
  | { kind: 'submit'; id: string; name: string; result: ResearchResult; evidence: string }
  | { kind: 'verify'; id: string; name: string };

export function advanceResearch(
  current: ResearchRecord | undefined,
  action: ResearchAction,
  uid: string,
  date: string,
): ResearchRecord {
  if (action.kind === 'claim' && !current) {
    return researchRecordSchema.parse({ state: '調査中', assignee: action.name, assigneeUid: uid });
  }
  if (action.kind === 'submit' && current?.state === '調査中' &&
      current.assigneeUid === uid && current.assignee === action.name) {
    return researchRecordSchema.parse({
      ...current, state: '検証待ち', result: action.result, evidence: action.evidence, date,
    });
  }
  if (action.kind === 'verify' && current?.state === '検証待ち' &&
      current.assigneeUid !== uid && current.assignee !== action.name) {
    return researchRecordSchema.parse({
      ...current, state: '検証済み', verifier: action.name, verifierUid: uid,
    });
  }
  throw new Error('現在の担当者・調査状態では送信できません。一覧の最新の状態を確認してください。');
}
