import { z } from 'zod';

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

// These IDs may still be present in saved results or master label overrides.
export const retiredConnectItemIds: ReadonlySet<string> = new Set([
  'send-actions',
  'send-id',
  'receive-display',
  'receive-contact',
  'receive-access',
  'receive-connect',
  'receive-open',
  'special-action',
]);

export const initialSubcategoryItems: readonly MasterItem[] = ([
  ['category-furniture', '家具類'],
  ['category-accessories', '小物類'],
  ['category-basic-parts', '基本パーツ'],
  ['category-cubes', 'キューブ類'],
  ['category-gimmicks', 'ギミック類'],
  ['category-structures', '構造・建材類'],
  ['category-shapes', '形状類'],
] satisfies [string, string][]).map(([id, label]) => ({ id, label, kind: 'category' }));

export const initialConnectItems: readonly MasterItem[] = [
  ['basic-display', '基本設定・ビルドパーツの表示'],
  ['basic-contact', '基本設定・ビルドパーツの接触判定'],
  ['basic-access', '基本設定・ビルドパーツのアクセス機能'],
  ['basic-connect', '基本設定・コネクトの送受信'],
  ['basic-timer-add', '基本設定・コネクト受信時のタイマーの秒数増加'],
  ['basic-timer-subtract', '基本設定・コネクト受信時のタイマーの秒数減少'],
  ['basic-timer-send', '基本設定・コネクトを送信する秒数'],
  ['basic-timer-initial', '基本設定・タイマーの初期秒数'],
  ['basic-text-effect', '基本設定・再生するテキスト演出'],
  ['basic-sound-effect', '基本設定・再生するSE'],
  ['basic-forward-count', '基本設定・次のビルドパーツに送信するまでのコネクト受信回数'],
  ['basic-forward-delay', '基本設定・次のビルドパーツに送信するまでの時間'],
  ['special-teleporter', '基本設定・連動するテレポーター番号'],
  ['basic-switch-initial', '基本設定・スイッチの初期状態'],
  ['basic-object-movement', '基本設定・オブジェクトの移動'],
  ['basic-movement-return', '基本設定・移動時に元の位置に戻るまでの時間'],
  ['basic-movement-distance', '基本設定・移動距離'],
  ['basic-speed-boost-duration', '基本設定・移動速度上昇の効果時間'],
  ['basic-trigger-action', '基本設定・送信条件になるアクション'],

  ['send-timer-threshold', '送信条件・タイマーの設定時間以上になる'],
  ['send-timer-zero', '送信条件・タイマーが0になる'],
  ['send-play-text', '送信条件・テキスト演出を再生する'],
  ['send-play-se', '送信条件・SEを再生する'],
  ['send-both-conditions', '送信条件・送信条件1と2を受信する'],
  ['send-count-threshold', '送信条件・コネクトを指定回数以上受信する'],
  ['send-delay-elapsed', '送信条件・設定した時間が経過する'],
  ['send-random-target-1', '送信条件・ランダム送信する送信先のコネクトIDの指定1'],
  ['send-random-target-2', '送信条件・ランダム送信する送信先のコネクトIDの指定2'],
  ['send-random-target-3', '送信条件・ランダム送信する送信先のコネクトIDの指定3'],
  ['send-random-target-4', '送信条件・ランダム送信する送信先のコネクトIDの指定4'],
  ['send-random-target-5', '送信条件・ランダム送信する送信先のコネクトIDの指定5'],
  ['send-access', '送信条件・アクセスする'],
  ['send-switch-on', '送信条件・オンにする'],
  ['send-switch-off', '送信条件・オフにする'],
  ['send-teleport', '送信条件・テレポートする'],
  ['send-touch', '送信条件・接触する'],
  ['send-leave', '送信条件・接触後にビルドパーツから離れる'],
  ['send-perform-action', '送信条件・アクションを行う'],
  ['send-destroy', '送信条件・破壊する'],
  ['send-pick-up', '送信条件・とる'],
  ['send-sit', '送信条件・座る'],
  ['send-ride-updrafter', '送信条件・アップドラフターに乗る'],

  ['receive-show', '受信後の動作・ビルドパーツを表示する'],
  ['receive-hide', '受信後の動作・ビルドパーツを非表示にする'],
  ['receive-contact-enable', '受信後の動作・ビルドパーツの接触判定を有効にする'],
  ['receive-contact-disable', '受信後の動作・ビルドパーツの接触判定を無効にする'],
  ['receive-access-enable', '受信後の動作・ビルドパーツのアクセス判定を有効にする'],
  ['receive-access-disable', '受信後の動作・ビルドパーツのアクセス判定を無効にする'],
  ['receive-connect-disable', '受信後の動作・コネクトの送受信を無効にする'],
  ['receive-connect-enable', '受信後の動作・コネクトの送受信を有効にする'],
  ['receive-count-up-start', '受信後の動作・カウントアップを開始する'],
  ['receive-count-up-stop', '受信後の動作・カウントアップを停止する'],
  ['receive-countdown-start', '受信後の動作・カウントダウンを開始する'],
  ['receive-countdown-stop', '受信後の動作・カウントダウンを停止する'],
  ['receive-timer-add', '受信後の動作・タイマーの秒数を増やす'],
  ['receive-timer-subtract', '受信後の動作・タイマーの秒数を減らす'],
  ['receive-timer-reset', '受信後の動作・タイマーをリセットする'],
  ['receive-show-message', '受信後の動作・メッセージを表示する'],
  ['receive-show-time', '受信後の動作・時間を表示する'],
  ['receive-cutin', '受信後の動作・テキスト演出を再生する'],
  ['receive-se', '受信後の動作・SEを再生する'],
  ['receive-count-increment', '受信後の動作・カウント数を1増やす'],
  ['receive-count-reset', '受信後の動作・カウント数をリセットする'],
  ['receive-source-1', '受信後の動作・受信元のコネクトIDの指定1'],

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

export type ResearchTarget = { id: string; section: ResearchKind };

export type ResearchAction = ResearchTarget & (
  | { kind: 'claim'; name: string }
  | { kind: 'submit'; name: string; result: ResearchResult; evidence: string }
  | { kind: 'verify'; name: string }
  | { kind: 'withdraw' }
);

export function canWithdrawResearch(record: ResearchRecord, uid: string | undefined, isAdmin = false): boolean {
  return (isAdmin || record.assigneeUid === uid) && record.state !== '検証済み';
}

export function advanceResearch(
  current: ResearchRecord | undefined,
  action: ResearchAction,
  uid: string,
  date: string,
  isAdmin = false,
): ResearchRecord | undefined {
  if (action.kind === 'withdraw' && current && canWithdrawResearch(current, uid, isAdmin)) {
    return undefined;
  }
  if (isAdmin) throw new Error('管理者モードでは担当表明の取り消しのみ行えます。');
  if (action.kind === 'claim' && !current) {
    return researchRecordSchema.parse({ state: '調査中', assignee: action.name, assigneeUid: uid });
  }
  if (action.kind === 'submit' && action.result.kind === action.section && current?.state === '調査中' &&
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
