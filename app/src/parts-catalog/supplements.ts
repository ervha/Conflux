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
    description: '資料とシミュレータの仕様をもとに整理した項目。実機での確認は今後行います。',
  },
  unverified: {
    label: '未確認',
    description: 'ゲーム内での動作を確認する必要がある項目。シミュレーションに反映されない設定も含みます。',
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
const verified = (note: string) => ({ status: 'verified' as const, note });
const unv = (note: string) => ({ status: 'unverified' as const, note });

const switchSupplement = {
  role: 'プレイヤーの操作または受信信号で ON / OFF 状態を切り替え、状態変化時に信号を送信する基本入力パーツ。',
  usageNotes: [
    'オン時とオフ時で送信先チャンネルを分けられます。',
    '受信でもオン・オフを切り替えられます。',
    '「オンになる時」と「オフになる時」はそれぞれ最大 1 件に制限されます。',
    'オン時とオフ時の送信先を同じチャンネルにすると、回路診断で競合の警告が出ます。',
  ],
  verification: {
    send: unv('オンになる時とオフになる時の送信を、合計 2 件まで設定できます。'),
    receive: unv('基本状態の切り替えに加え、受信でオン・オフを切り替えられます。'),
    params: unv('固有パラメータなし（基本状態のみ）。'),
    behavior: unv('シミュレータではオン・オフの切り替えと送信を確認しています。実機での長押しや、次の操作までに必要な間隔は未確認です。'),
  },
};

const teleporterSupplement: PartSupplement = {
  role: 'アクセス時に信号を送信し、同種・同番号のパーツを転移先候補にする。',
  usageNotes: [
    '同じ種類で、同じ番号のパーツだけが連動します。',
    'シミュレーションでは、操作時に転移先候補をすべてログに記録します。',
    '初期状態の「接触」設定および受信での接触切り替えには対応しません。',
  ],
  verification: {
    send: doc('「動作・操作・接触時」の送信を 1 件まで設定できます。'),
    receive: doc('受信でコネクト送受信、表示、アクセスを切り替えられます。接触の切り替えには対応しません。'),
    params: doc('連動テレポーター番号は 1〜10。'),
    behavior: doc('同じ種類で、同じ番号のパーツだけが連動します。'),
  },
};

/**
 * 段階1の定義（app/src/domain/）にない文章情報（役割・使い方の要点・確認状態）。
 * 実機調査（Issue #40）で確認した項目には verified（実機確認済み）を付与する。
 */
export const PART_SUPPLEMENTS = {
  [CubeType.footSwitch]: switchSupplement,
  [CubeType.footSwitchB]: switchSupplement,

  [CubeType.accessSwitch]: switchSupplement,
  [CubeType.commonOther]: {
    role: 'ドアや一般配置物など、固有の制御・演出機能を持たない汎用パーツの区分。',
    usageNotes: [
      '表示・非表示や接触・アクセスの切り替え先として使う場合の標準区分です。',
      'どのパーツも、自分で送信した信号を受信しません。',
    ],
    verification: {
      send: doc(''),
      receive: doc('受信でコネクト送受信、表示、接触、アクセスを切り替えられます。'),
      params: doc('固有パラメータなし（基本状態のみ）。'),
      behavior: verified('実機・シミュレータともに、どのパーツも自分で送信した信号を受信しません。'),
    },
  },
  [CubeType.logicAnd]: {
    role: '条件1と条件2の両方を受信したときに 1 回だけ送信する AND 論理キューブ。',
    usageNotes: [
      '受信は「動作: 受信 (条件1)」と「動作: 受信 (条件2)」の 2 種類を各最大 1 件設定します。',
      '両条件の成立後に 2 回目以降の判定を行うには「動作: 受信条件リセット」の受信が必要です。',
      '条件1・2の不足やリセット未設定は回路診断で警告対象になります。',
      'シミュレータでは条件1・2の成立を記録し、両方がそろうと 1 回だけ送信します。',
    ],
    verification: {
      send: doc('条件1・2の両方が成立したときの送信を 1 件まで設定できます。'),
      receive: doc('条件1・条件2の受信と、受信条件のリセットなどを設定できます。'),
      params: doc('固有パラメータなし（基本状態のみ）。'),
      behavior: doc('シミュレータでは条件1・2の成立を記録し、両方がそろうと 1 回だけ送信します。受信条件をリセットすると再び判定できます。実機で使える条件の種類や成立が続く時間は未確認です。'),
    },
  },
  [CubeType.counter]: {
    role: '受信した回数を数え、目標カウント数に達したときに 1 回だけ送信する制御キューブ。',
    usageNotes: [
      '「カウント数 +1」を受信するごとに現在値が 1 増え、目標回数到達で 1 回だけ送信します。',
      '到達後に再びカウントを機能させるには「動作: カウントリセット」の受信が必要です。',
      '受信上限の参考値は 2 件です。',
    ],
    verification: {
      send: doc('目標カウント数に達したときの送信を 1 件まで設定できます。'),
      receive: doc('受信でカウントを 1 増やす、リセットする、基本状態を切り替えるといった操作ができます。'),
      params: doc('目標カウント数を設定できます。'),
      behavior: doc('シミュレータではカウントを加算し、目標に達すると 1 回だけ送信します。カウントのリセットにも対応しています。実機で上限を超えた場合や、目標に達した後に再びカウントする場合の動作は未確認です。'),
    },
  },
  [CubeType.delay]: {
    role: '受信してから設定秒数だけ待機したあとに送信する遅延キューブ。',
    usageNotes: [
      'シミュレータでは経過時間を 1 ミリ秒単位で測ります。待機中に再受信すると、待機時間を最初から数え直します。',
      'ディレイなしの循環回路（無限ループ）を断ち切る用途にも使います。',
    ],
    verification: {
      send: doc('指定時間が経過したときの送信を 1 件まで設定できます。'),
      receive: verified('受信すると、指定した時間の経過後に送信できます。基本状態の切り替えも設定できます。'),
      params: doc('遅延時間を設定できます。'),
      behavior: doc('シミュレータでは実際に経過した時間を測り、再受信すると待機時間を数え直します。実機で設定できる時間の刻み幅や、複数回受信したときの動作は未確認です。'),
    },
  },
  [CubeType.random]: {
    role: '受信すると設定した送信行の中からランダムに 1 つだけ選んで送信する制御キューブ。',
    usageNotes: [
      '受信ごとに登録された送信行の 1 件だけが発火します。',
      'シミュレータでは登録した送信設定の中から等しい確率で選びます。',
    ],
    verification: {
      send: doc('ランダム送信を 5 件まで設定できます。'),
      receive: verified('受信すると、指定したコネクトIDのいずれかに送信できます。基本状態の切り替えも設定できます。'),
      params: unv('実機で重み付けや確率の設定ができるかは未確認です。'),
      behavior: unv('シミュレータでは登録した送信設定から等しい確率で 1 件を選びます。実機でいつ抽選するかや、抽選に偏りがあるかは未確認です。'),
    },
  },
  [CubeType.timerA]: {
    role: '0 秒から増加方向にカウントし、設定秒数に達したときに送信するタイマーキューブ。',
    usageNotes: [
      '0 秒から開始し、「コネクトを送信する秒数」に達すると停止して送信します。',
      'コネクトを受信すると、「秒数増加」または「秒数減少」で設定した秒数だけ現在値が変わります。',
    ],
    verification: {
      send: doc('タイマーが目標の秒数に達したときの送信を 1 件まで設定できます。'),
      receive: doc('受信でカウントの開始・停止、秒数の加算・減算、タイマーのリセットなどができます。'),
      params: doc('送信までの秒数、加算する秒数、減算する秒数を設定できます。'),
      behavior: doc('シミュレータでは 0 秒から数え始め、設定した秒数に達すると送信します。'),
    },
  },
  [CubeType.timerB]: {
    role: '設定秒数から減少方向にカウントダウンし、0 秒に達したときに送信するタイマーキューブ。',
    usageNotes: [
      '「タイマーの初期秒数」から開始し、0 秒に達すると停止して送信します。リセットすると初期秒数に戻ります。',
      'コネクトを受信すると、「秒数増加」または「秒数減少」で設定した秒数だけ現在値が変わります。',
    ],
    verification: {
      send: doc('タイマーが 0 秒に達したときの送信を 1 件まで設定できます。'),
      receive: doc('受信でカウントの開始・停止、秒数の加算・減算、タイマーのリセットなどができます。'),
      params: doc('初期秒数、加算する秒数、減算する秒数を設定できます。'),
      behavior: doc('シミュレータでは初期秒数から数え始め、0 秒に達すると送信します。'),
    },
  },
  [CubeType.textEffect]: {
    role: '受信すると設定したテキスト演出を表示し、再生完了後に送信する演出キューブ。',
    usageNotes: [
      '選択肢は GOAL / CLEAR / GAME OVER / SUCCESS / FAILURE / START / TIME UP の 7 種です。',
      '「動作: テキスト演出再生」を受けると演出メッセージを表示し、そのまま送信を実行します。',
    ],
    verification: {
      send: doc('演出再生が終わったときの送信を 1 件まで設定できます。'),
      receive: doc('受信でテキスト演出を再生したり、基本状態を切り替えたりできます。'),
      params: doc('テキスト演出の種類を選べます。'),
      behavior: doc('シミュレータではメッセージの表示と演出終了時の送信に対応しています。実機での表示時間、演出が重なったときの動作、送信のタイミングは未確認です。'),
    },
  },
  [CubeType.soundA]: {
    role: '受信すると成否・クリア系の効果音を再生し、再生完了後に送信するサウンドキューブ。',
    usageNotes: [
      '選べる SE は「正解」「ハズレ」「クエストクリア」の 3 種類です。',
      '送信条件は「演出再生完了後」で、SE の後に別ギミックを繋げられます。',
      'シミュレータでは効果音の名前を表示し、そのまま送信します。',
    ],
    verification: {
      send: doc('演出再生が終わったときの送信を 1 件まで設定できます。'),
      receive: doc('受信で効果音を再生したり、基本状態を切り替えたりできます。'),
      params: doc('効果音の種類を選べます。'),
      behavior: doc('シミュレータでは効果音の名前を表示し、そのまま送信します。実機で再生が重なったときの動作や、送信のタイミングは未確認です。'),
    },
  },
  [CubeType.soundB]: {
    role: '受信するとリアクション系の効果音を再生し、再生完了後に送信するサウンドキューブ。',
    usageNotes: [
      '選べる SE は「歓声」「拍手」「ブーイング」の 3 種類です。',
      'サウンドキューブと同じく「演出再生完了後」で次のチャンネルへ送信できます。',
      'シミュレータでは効果音の名前を表示し、そのまま送信します。',
    ],
    verification: {
      send: doc('演出再生が終わったときの送信を 1 件まで設定できます。'),
      receive: doc('受信で効果音を再生したり、基本状態を切り替えたりできます。'),
      params: doc('効果音の種類を選べます。'),
      behavior: doc('シミュレータでは効果音の名前を表示し、そのまま送信します。実機で再生が重なったときの動作や、送信のタイミングは未確認です。'),
    },
  },
  [CubeType.arksDecoy]: {
    role: 'アクセス時に信号を送信するパーツ。',
    usageNotes: [
      '接触判定とアクセス機能は、基本設定とコネクト受信で切り替えられます。',
      '最大設置可能数は 20 です。',
    ],
    verification: {
      send: doc('シミュレータではパーツにアクセスすると送信します。'),
      receive: doc('シミュレータでは受信で接触判定とアクセス判定を切り替えられます。'),
      params: doc('接触判定とアクセス機能の初期状態を設定できます。'),
      behavior: verified('最大設置可能数は 20 です。'),
    },
  },
  [CubeType.messagePack]: {
    role: 'アクセス時に信号を送信し、コネクト受信でメッセージを表示するパーツ。',
    usageNotes: [
      '「メッセージを表示する」を受信すると、パーツの説明文を表示します。説明文が空の場合はパーツ名を表示します。',
      '最大設置可能数は 15 です。',
    ],
    verification: {
      send: doc('シミュレータではパーツにアクセスすると送信します。'),
      receive: doc('シミュレータでは受信でメッセージを表示したり、アクセス判定を切り替えたりできます。'),
      params: doc('表示とアクセス機能の初期状態や、送受信を設定できます。'),
      behavior: verified('最大設置可能数は 15 です。'),
    },
  },
  [CubeType.teleporter]: teleporterSupplement,
  [CubeType.transferGate]: teleporterSupplement,
  [CubeType.floatingMine]: {
    role: '接触や動作によって信号を送信する移動型ギミック。',
    usageNotes: [
      '「移動方向」「復帰時間」「移動距離」の 3 つの固有パラメータを持ちますが、現在のシミュレーションには影響しません。',
      'アクセス機能（初期状態・受信制御）には対応しません。',
    ],
    verification: {
      send: doc('「動作・操作・接触時」の送信を 1 件まで設定できます。'),
      receive: doc('受信でコネクト送受信、表示、接触を切り替えられます。アクセスの切り替えには対応しません。'),
      params: unv('移動方向、復帰時間、移動距離はシミュレーションに反映されません。実機での動作は未確認です。'),
      behavior: unv('実機での移動距離の単位、起爆条件、復帰中に判定するかどうかは未確認です。'),
    },
  },
  [CubeType.touchArea]: {
    role: 'プレイヤーが判定範囲に接触したときに信号を送信する判定エリア。',
    usageNotes: [
      '新規作成時は表示 OFF、送受信 OFF です。',
      '送受信 OFF で開始する場合は、他のパーツから「動作: 有効化」を受信すると送受信を開始できます。',
      'シミュレータでは操作時の送信に対応しています。',
    ],
    verification: {
      send: doc('「動作・操作・接触時」の送信を 1 件まで設定できます。'),
      receive: doc('受信でコネクト送受信、表示、接触を切り替えられます。'),
      params: doc('固有パラメータはありません。新規作成時は表示 OFF、送受信 OFF です。'),
      behavior: doc('シミュレータでは操作時の送信に対応しています。新規作成時は表示 OFF、送受信 OFF です。実機で判定範囲に入ったり出たりしたときの検知や、入り直したときに再び判定される条件は未確認です。'),
    },
  },
  [CubeType.actionArea]: {
    role: '判定範囲内で特定のアクションを行ったときに信号を送信する判定エリア。',
    usageNotes: [
      '新規作成時は表示 OFF、送受信 OFF です。',
      '「送信条件になるアクション」は現在のシミュレーションには影響せず、編集時のメモとして保持します。',
      '接触設定およびアクセス設定には対応しません。',
    ],
    verification: {
      send: doc('「動作・操作・接触時」の送信を 1 件まで設定できます。'),
      receive: doc('受信でコネクト送受信と表示を切り替えられます。'),
      params: unv('「送信条件になるアクション」はシミュレーションに反映されません。実機で選べるアクションの全種類は未確認です。'),
      behavior: unv('実機でのエリアの大きさの設定、アクションを検知する条件、連続して送信するときの制限は未確認です。'),
    },
  },
} as const satisfies Record<CubeTypeId, PartSupplement>;
