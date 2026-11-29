import { CubeType, type CubeTypeId } from '@/domain';
import type { PartSupplement, VerificationAspectKey, VerificationStatus } from './types';

export const VERIFICATION_STATUS_ORDER: readonly VerificationStatus[] = [
  'verified',
  'documented',
  'unverified',
] as const;

export const VERIFICATION_STATUS_META: Readonly<
  Record<VerificationStatus, { readonly label: string; readonly description: string }>
> = {
  verified: {
    label: '実機確認済み',
    description: 'ゲーム内での動作確認と検証が完了した項目',
  },
  documented: {
    label: '資料ベース',
    description: '現行実装と移行評価資料に基づき整理済み（実機調査は Issue #40 で予定）',
  },
  unverified: {
    label: '未確認',
    description: 'ゲーム仕様との差異や未接続パラメータを含み、Issue #40 で実機確認が必要',
  },
};

export const VERIFICATION_ASPECT_ORDER: readonly VerificationAspectKey[] = [
  'send',
  'receive',
  'params',
  'behavior',
] as const;

export const VERIFICATION_ASPECT_LABELS: Readonly<Record<VerificationAspectKey, string>> = {
  send: '送信条件',
  receive: '受信後の動作',
  params: 'パラメータ',
  behavior: '挙動・制約',
};

const doc = (note: string) => ({ status: 'documented' as const, note });
const unv = (note: string) => ({ status: 'unverified' as const, note });

const switchSupplement = {
  role: 'プレイヤーの操作または受信信号で ON / OFF 状態を切り替え、状態変化時に信号を送信する基本入力パーツ。',
  usageNotes: [
    'オン時とオフ時で送信先チャンネルを分けられます。',
    '「オンになる時」と「オフになる時」はそれぞれ最大 1 件に制限されます。',
    '同一チャンネルに ON 送信と OFF 送信を混在させると競合警告（on_off_mixed）の対象になります。',
  ],
  verification: {
    send: unv('getSendOptions に send_on / send_off、上限 2 件の検証規則が定義済み。'),
    receive: unv('getReceiveOptions に基本状態制御と turn_on / turn_off が定義済み。'),
    params: unv('固有パラメータなし（基本状態のみ）。'),
    behavior: unv('エンジンで ON / OFF 状態反転と送信を確認済み。長押しや再操作間隔は #40 で確認予定。'),
  },
};

const messageSupplement = {
  role: 'アクセス時の信号送信と、受信によるメッセージ表示を行うパーツ。',
  usageNotes: [
    '受信の「動作: メッセージ表示」を受けると、パーツの説明文（未入力時はパーツ名）を表示します。',
    '初期状態では「接触」設定が有効ですが、現行の受信選択肢には接触オン・オフ切替が含まれません。',
  ],
  verification: {
    send: unv('getSendOptions に send_action_interact（上限 1 件）が定義済み。'),
    receive: unv('初期状態は touchableSupported=true だが getReceiveOptions に接触切替がない理由と、両パーツ間の差は #40 で未確認。'),
    params: unv('固有パラメータなし（基本状態とパーツ説明文を使用）。'),
    behavior: unv('実機での挙動差と、アークスデコイの最大20・メッセージパックの最大15が何を制限するかは未確認。'),
  },
};

/**
 * 段階1の定義（app/src/domain/）にない文章情報（役割・使い方の要点・確認状態）。
 * 実機調査（Issue #40）が進行中のため、現時点では verified（実機確認済み）を付与しない。
 */
export const PART_SUPPLEMENTS = {
  [CubeType.footSwitch]: switchSupplement,
  [CubeType.footSwitchB]: switchSupplement,
  [CubeType.accessSwitch]: switchSupplement,
  [CubeType.commonOther]: {
    role: 'ドアや一般配置物など、固有の制御・演出機能を持たない汎用パーツの区分。',
    usageNotes: [
      '表示・非表示や接触・アクセスの切り替え先として使う場合の標準区分です。',
      '現行エンジンでは、この区分だけが自分で送信した信号を同じチャンネルで受信できます。',
      '操作時は「送信 (基本)」のチャンネルへ発信します。',
    ],
    verification: {
      send: doc('getSendOptions に send（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に基本状態制御一式が定義済み。'),
      params: doc('固有パラメータなし（基本状態のみ）。'),
      behavior: unv('現行エンジンではこの区分のみ自己受信を許可するが、実機の対象範囲と自己ループ可否は #40・J9 で未確認。'),
    },
  },
  [CubeType.logicAnd]: {
    role: '条件1と条件2の両方を受信したときに 1 回だけ送信する AND 論理キューブ。',
    usageNotes: [
      '受信は「動作: 受信 (条件1)」と「動作: 受信 (条件2)」の 2 種類を各最大 1 件設定します。',
      '両条件の成立後に 2 回目以降の判定を行うには「動作: 受信条件リセット」の受信が必要です。',
      '条件1・2の不足やリセット未設定は回路診断で警告対象になります。',
    ],
    verification: {
      send: doc('getSendOptions に send_logic_satisfied（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に receive_cond1 / receive_cond2 / reset_received 等が定義済み。'),
      params: doc('固有パラメータなし（基本状態のみ）。'),
      behavior: doc('エンジンで条件1・2の保持、1回送信（hasSentOnce）、リセット動作を移植済み。条件種別や成立持続の実機仕様は #40 で確認予定。'),
    },
  },
  [CubeType.counter]: {
    role: '受信した回数を数え、目標カウント数に達したときに 1 回だけ送信する制御キューブ。',
    usageNotes: [
      '通常の受信（または「カウント数 +1」）ごとに現在値が 1 増え、目標回数到達で 1 回だけ送信します。',
      '到達後に再びカウントを機能させるには「動作: カウントリセット」の受信が必要です。',
      '受信行の上限（maxReceive: 2）は定義のみ存在し、現在の検証規則では強制していません。',
    ],
    verification: {
      send: doc('getSendOptions に send_count_reached（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に increment_count / reset_count と基本状態制御が定義済み。'),
      params: doc('targetCount が domain/cubeParams.ts に定義済み。'),
      behavior: doc('エンジンでカウント加算・1回送信・リセットを実装済み。上限超過時や到達後の再カウントは #40 で確認予定。'),
    },
  },
  [CubeType.delay]: {
    role: '受信してから設定秒数だけ待機したあとに送信する遅延キューブ。',
    usageNotes: [
      '現在のエンジンでは整数ミリ秒で経過時間を計測し、待機中の再受信で経過時間が 0 に戻ります。',
      'ディレイなしの循環回路（無限ループ）を断ち切る用途にも使います。',
    ],
    verification: {
      send: doc('getSendOptions に send_delay_elapsed（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に receive と基本状態制御（アクセス除く）が定義済み。'),
      params: doc('delaySeconds が domain/cubeParams.ts に定義済み。'),
      behavior: doc('エンジンで実時間ベースの待機と再受信リセットを実装済み。実機での秒数刻みや多重受信の扱いは #40 で確認予定。'),
    },
  },
  [CubeType.random]: {
    role: '受信すると設定した送信行の中からランダムに 1 つだけ選んで送信する制御キューブ。',
    usageNotes: [
      '受信ごとに登録された送信行の 1 件だけが発火します。',
      '現在の定義とエンジンでは登録された送信行の間で均等に抽選します。',
    ],
    verification: {
      send: doc('getSendOptions に send_random（上限 5 件）が定義済み。'),
      receive: doc('getReceiveOptions に receive と基本状態制御（アクセス除く）が定義済み。'),
      params: unv('現行モデルには確率パラメータの定義がない。実機での重み付けや確率設定の有無は #40 で未確認。'),
      behavior: unv('現行エンジンでは登録行から等確率で 1 件選択する実装。実機での抽選タイミングや偏りの仕様は #40 で未確認。'),
    },
  },
  [CubeType.timerA]: {
    role: '0 秒から増加方向にカウントし、設定秒数に達したときに送信するタイマーキューブ。',
    usageNotes: [
      '段階 2 のエンジンでは 0 秒から開始し、設定秒数（timerSeconds）に達すると停止して送信します。',
      '秒数加算は現在値を増やし（満了に近づく）、秒数減算は 0 秒を下限として減らします。増減幅は暫定で 5 秒です。',
      '「送信までの秒数（timerSendSeconds）」は保存のみ対応し、シミュレーション結果には影響しません。',
    ],
    verification: {
      send: doc('getSendOptions に send_timer_expire（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に timer_start / timer_stop / timer_add / timer_sub / timer_reset 等が定義済み。'),
      params: unv('timerSeconds と timerSendSeconds を定義。timerSendSeconds の実機上の役割は未確認（J9・#40）。'),
      behavior: unv('現行 Flutter 実装では上限から始まって進まない食い違いを確認済み。段階 2 で 0 開始へ修正したが、実機挙動と加減算秒数は #40・J9 で未確認。'),
    },
  },
  [CubeType.timerB]: {
    role: '設定秒数から減少方向にカウントダウンし、0 秒に達したときに送信するタイマーキューブ。',
    usageNotes: [
      '初期状態およびリセット時は timerSeconds 秒から開始し、0 秒に達すると停止して送信します。',
      '秒数加算は現在値を増やし、秒数減算は 0 秒を下限として減らします。増減幅は暫定で 5 秒です。',
      '「送信までの秒数（timerSendSeconds）」はシミュレーション結果には影響しません。',
    ],
    verification: {
      send: doc('getSendOptions に send_timer_expire（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に timer_start / timer_stop / timer_add / timer_sub / timer_reset 等が定義済み。'),
      params: unv('timerSeconds と timerSendSeconds を定義。timerSendSeconds の用途は #40・J9 で未確認。'),
      behavior: doc('エンジンで設定秒数からのカウントダウンと満了送信を実装済み。加減算秒数や満了後の扱いは #40・J9 で確認予定。'),
    },
  },
  [CubeType.textEffect]: {
    role: '受信すると設定したテキスト演出を表示し、再生完了後に送信する演出キューブ。',
    usageNotes: [
      '選択肢は GOAL / CLEAR / GAME OVER / SUCCESS / FAILURE / START / TIME UP の 7 種です。',
      '「動作: テキスト演出再生」または基本受信を受けると演出メッセージを表示し、そのまま送信を実行します。',
    ],
    verification: {
      send: doc('getSendOptions に send_effect_end（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に play_text_effect と基本状態制御が定義済み。'),
      params: doc('textEffect が domain/cubeParams.ts に定義済み。'),
      behavior: doc('エンジンでメッセージ表示と演出終了送信を実装済み。実機での表示秒数・重ねがけ・送信タイミングは #40 で確認予定。'),
    },
  },
  [CubeType.soundA]: {
    role: '受信すると成否・クリア系の効果音を再生し、再生完了後に送信するサウンドキューブ。',
    usageNotes: [
      '選べる SE は「正解」「ハズレ」「クエストクリア」の 3 種類です。',
      '送信条件は「演出再生完了後」で、SE の後に別ギミックを繋げられます。',
    ],
    verification: {
      send: doc('getSendOptions に send_effect_end（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に play_sound_effect と基本状態制御が定義済み。'),
      params: doc('soundEffect が定義済み。'),
      behavior: doc('エンジンで SE 表示と再生完了送信を実装済み。実機での再生重複や送信タイミングは #40 で確認予定。'),
    },
  },
  [CubeType.soundB]: {
    role: '受信するとリアクション系の効果音を再生し、再生完了後に送信するサウンドキューブ。',
    usageNotes: [
      '選べる SE は「歓声」「拍手」「ブーイング」の 3 種類です。',
      'サウンドキューブと同じく「演出再生完了後」で次のチャンネルへ送信できます。',
    ],
    verification: {
      send: doc('getSendOptions に send_effect_end（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に play_sound_effect と基本状態制御が定義済み。'),
      params: doc('soundEffect が定義済み。'),
      behavior: doc('エンジンで SE 表示と再生完了送信を実装済み。実機での再生重複や送信タイミングは #40 で確認予定。'),
    },
  },
  [CubeType.arksDecoy]: messageSupplement,
  [CubeType.messagePack]: messageSupplement,
  [CubeType.teleporter]: {
    role: 'アクセス時に信号を送信し、連動番号で移動先を紐づけるテレポーター・転移門の区分。',
    usageNotes: [
      '「連動テレポーター番号」は保存と編集のみ対応し、現在のシミュレーションには影響しません。',
      '初期状態の「接触」設定および受信での接触切り替えには対応しません。',
    ],
    verification: {
      send: doc('getSendOptions に send_action_interact（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に基本・表示・アクセス制御が定義済み（接触制御は対象外）。'),
      params: unv('teleportNumは保存のみでエンジン未使用。実機の連動条件は #40・J9 で未確認。'),
      behavior: unv('転移先の解決方法やテレポーターと転移門の仕様差は #40 で未確認。'),
    },
  },
  [CubeType.floatingMine]: {
    role: '接触や動作によって信号を送信する移動型ギミック。',
    usageNotes: [
      '「移動方向」「復帰時間」「移動距離」の 3 つの固有パラメータを持ちますが、現在のシミュレーションには影響しません。',
      'アクセス機能（初期状態・受信制御）には対応しません。',
    ],
    verification: {
      send: doc('getSendOptions に send_action_interact（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に基本・表示・接触制御が定義済み（アクセス制御は対象外）。'),
      params: unv('mineDirection、mineReturnTime、mineDistanceはいずれもエンジン未使用。実機仕様は #40・J9 で未確認。'),
      behavior: unv('移動距離の単位、起爆条件、復帰中の判定可否は #40 で未確認。'),
    },
  },
  [CubeType.touchArea]: {
    role: 'プレイヤーが判定範囲に接触したときに信号を送信する判定エリア。',
    usageNotes: [
      '新規作成時は初期状態が「非表示（isVisible: false）」かつ「初期無効（initialDisabled: true）」になります。',
      '初期無効のまま使う場合は、他パーツから「動作: 有効化」を受信させる配線が必要です。',
    ],
    verification: {
      send: doc('getSendOptions に send_action_interact（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に基本・表示・接触制御が定義済み。'),
      params: doc('固有パラメータなし（新規作成時の初期非表示・初期無効フラグは domain/schema.ts で定義済み）。'),
      behavior: doc('エンジンで操作時送信と初期非表示・初期無効を実装済み。実機での入退場検知や再入場条件は #40 で確認予定。'),
    },
  },
  [CubeType.actionArea]: {
    role: '判定範囲内で特定のアクションを行ったときに信号を送信する判定エリア。',
    usageNotes: [
      '新規作成時は初期状態が「非表示（isVisible: false）」かつ「初期無効（initialDisabled: true）」になります。',
      '「送信条件になるアクション」は現在のシミュレーションには影響せず、編集時のメモとして保持します。',
      '接触設定およびアクセス設定には対応しません。',
    ],
    verification: {
      send: doc('getSendOptions に send_action_interact（上限 1 件）が定義済み。'),
      receive: doc('getReceiveOptions に基本・有効/無効・表示制御のみ定義済み。'),
      params: unv('actionTypeはエンジン未使用。実機での選択肢網羅は #40・J9 で未確認。'),
      behavior: unv('エリアサイズ設定、アクション判定条件、連続発火の制限は #40 で未確認。'),
    },
  },
} as const satisfies Record<CubeTypeId, PartSupplement>;
