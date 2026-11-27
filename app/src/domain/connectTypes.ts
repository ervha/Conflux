// コネクト種別（送信・受信の動作）の定義。
// 元データ: lib/core/constants/cube_constants.dart の ConnectDefinitions、
// prototype/src/engine/constants.generated.ts の ConnectType・CONNECT_LABELS・CONNECT_SHORT_LABELS。
// 内部 ID は現行の値（英数字）をそのまま使う。表示名は ID と分けて持ち、データや判定には使わない。

/** コネクト種別の内部 ID。保存・同期・判定にはこの値だけを使う。 */
export const ConnectType = {
  // 送信
  send: 'send',
  sendOn: 'send_on',
  sendOff: 'send_off',
  sendTimerExpire: 'send_timer_expire',
  sendEffectEnd: 'send_effect_end',
  sendLogicSatisfied: 'send_logic_satisfied',
  sendCountReached: 'send_count_reached',
  sendDelayElapsed: 'send_delay_elapsed',
  sendRandom: 'send_random',
  sendActionInteract: 'send_action_interact',
  // 受信: 基本・論理条件
  receive: 'receive',
  receiveCond1: 'receive_cond1',
  receiveCond2: 'receive_cond2',
  // 受信: 送受信（動作）の有効・無効
  enable: 'enable',
  disable: 'disable',
  toggleEnable: 'toggle_enable',
  // 受信: 表示
  show: 'show',
  hide: 'hide',
  toggleVisible: 'toggle_visible',
  // 受信: 接触
  enableTouchable: 'enable_touchable',
  disableTouchable: 'disable_touchable',
  toggleTouchable: 'toggle_touchable',
  // 受信: アクセス
  enableAccessible: 'enable_accessible',
  disableAccessible: 'disable_accessible',
  toggleAccessible: 'toggle_accessible',
  // 受信: ボタン・スイッチのオン・オフ
  turnOn: 'turn_on',
  turnOff: 'turn_off',
  toggleOnOff: 'toggle_on_off',
  // 受信: タイマー
  timerStart: 'timer_start',
  timerStop: 'timer_stop',
  timerStartStop: 'timer_start_stop',
  timerAdd: 'timer_add',
  timerSub: 'timer_sub',
  timerAddSub: 'timer_add_sub',
  timerReset: 'timer_reset',
  // 受信: カウンター
  incrementCount: 'increment_count',
  resetCount: 'reset_count',
  // 受信: 演出・メッセージ・論理
  playTextEffect: 'play_text_effect',
  playSoundEffect: 'play_sound_effect',
  showMessage: 'show_message',
  resetReceived: 'reset_received',
} as const;

export type ConnectTypeId = (typeof ConnectType)[keyof typeof ConnectType];

export type ConnectDirection = 'send' | 'receive';

export interface ConnectTypeDef {
  readonly direction: ConnectDirection;
  /** 一覧やエラーメッセージでの表示名（現行の getLabel）。 */
  readonly label: string;
  /** 盤面のノードなどでの短い表示名（現行の getShortLabel）。 */
  readonly shortLabel: string;
  /**
   * 編集画面の選択肢での表示名（現行の getSendOptions・getReceiveOptions の label）。
   * 現行では getLabel と文言が違うものがある。選択肢に出ない種別は null。
   */
  readonly menuLabel: string | null;
  /** 基本状態（有効・表示・接触・アクセス・オンオフ）を変える受信か（現行の isBasicStateReceiveType）。 */
  readonly basicState: boolean;
}

const send = (label: string, shortLabel: string, menuLabel: string | null): ConnectTypeDef => ({
  direction: 'send',
  label,
  shortLabel,
  menuLabel,
  basicState: false,
});

const receive = (
  label: string,
  shortLabel: string,
  menuLabel: string | null,
  basicState = false,
): ConnectTypeDef => ({ direction: 'receive', label, shortLabel, menuLabel, basicState });

/** コネクト種別の定義表。並びは現行の定数の宣言順。 */
export const CONNECT_TYPES = {
  [ConnectType.send]: send('送信 (基本)', '送信', '送信 (基本)'),
  [ConnectType.sendOn]: send('送信: オンになる時', '送信(ON時)', '送信: オンになる時'),
  [ConnectType.sendOff]: send('送信: オフになる時', '送信(OFF時)', '送信: オフになる時'),
  [ConnectType.sendTimerExpire]: send('送信: タイマー達成時', '送信(タイマー達成)', '送信: タイマー秒数達成時'),
  [ConnectType.sendEffectEnd]: send('送信: 演出再生完了後', '送信(演出終了後)', '送信: 演出再生完了後'),
  [ConnectType.sendLogicSatisfied]: send('送信: 条件1・2達成時', '送信(論理達成)', '送信: 条件1・2達成時'),
  [ConnectType.sendCountReached]: send('送信: 指定回数受信時', '送信(カウント達成)', '送信: 指定回数以上受信時'),
  [ConnectType.sendDelayElapsed]: send('送信: 指定時間経過後', '送信(遅延後)', '送信: 指定時間経過後'),
  [ConnectType.sendRandom]: send('送信: ランダム送信', '送信(ランダム)', '送信: ランダム送信'),
  [ConnectType.sendActionInteract]: send('送信: 動作・操作・接触時', '送信(操作/接触)', '送信: 動作・操作・接触時'),

  [ConnectType.receive]: receive('受信 (基本)', '受信', '受信 (基本)'),
  [ConnectType.receiveCond1]: receive('動作: 受信 (条件1)', '受信(条件1)', '動作: 受信 (条件1)'),
  [ConnectType.receiveCond2]: receive('動作: 受信 (条件2)', '受信(条件2)', '動作: 受信 (条件2)'),

  [ConnectType.enable]: receive('動作: 有効化 (送受信有効)', '動作(有効化)', '動作: 有効化 (送受信を有効にする)', true),
  [ConnectType.disable]: receive('動作: 無効化 (送受信無効)', '動作(無効化)', '動作: 無効化 (送受信を無効にする)', true),
  [ConnectType.toggleEnable]: receive('動作: 有効/無効切替', '動作(有効/無効切替)', null, true),

  [ConnectType.show]: receive('動作: 表示する (表示ON)', '動作(表示ON)', '動作: 表示する (表示ON)', true),
  [ConnectType.hide]: receive('動作: 非表示にする (表示OFF)', '動作(表示OFF)', '動作: 非表示にする (表示OFF)', true),
  [ConnectType.toggleVisible]: receive('動作: 表示/非表示切替', '動作(表示切替)', null, true),

  [ConnectType.enableTouchable]: receive('動作: 接触有効 (接触ON)', '動作(接触ON)', '動作: 接触を有効にする (接触ON)', true),
  [ConnectType.disableTouchable]: receive('動作: 接触無効 (接触OFF)', '動作(接触OFF)', '動作: 接触を無効にする (接触OFF)', true),
  [ConnectType.toggleTouchable]: receive('動作: 接触切替', '動作(接触切替)', null, true),

  [ConnectType.enableAccessible]: receive(
    '動作: アクセス有効 (アクセスON)',
    '動作(アクセスON)',
    '動作: アクセスを有効にする (アクセスON)',
    true,
  ),
  [ConnectType.disableAccessible]: receive(
    '動作: アクセス無効 (アクセスOFF)',
    '動作(アクセスOFF)',
    '動作: アクセスを無効にする (アクセスOFF)',
    true,
  ),
  [ConnectType.toggleAccessible]: receive('動作: アクセス切替', '動作(アクセス切替)', null, true),

  [ConnectType.turnOn]: receive('動作: オン(ON)にする', '動作(ON)', '動作: オン(ON)にする', true),
  [ConnectType.turnOff]: receive('動作: オフ(OFF)にする', '動作(OFF)', '動作: オフ(OFF)にする', true),
  [ConnectType.toggleOnOff]: receive('動作: オン/オフ切替', '動作(ON/OFF切替)', null, true),

  [ConnectType.timerStart]: receive('動作: カウント開始', '動作(タイマー開始)', '動作: カウント開始'),
  [ConnectType.timerStop]: receive('動作: カウント停止', '動作(タイマー停止)', '動作: カウント停止'),
  [ConnectType.timerStartStop]: receive('動作: 開始/停止切替', '動作(開始/停止)', null),
  [ConnectType.timerAdd]: receive('動作: 秒数加算', '動作(秒数加算)', '動作: タイマー秒数加算'),
  [ConnectType.timerSub]: receive('動作: 秒数減算', '動作(秒数減算)', '動作: タイマー秒数減算'),
  [ConnectType.timerAddSub]: receive('動作: 秒数加減', '動作(秒数加減)', null),
  [ConnectType.timerReset]: receive('動作: タイマーリセット', '動作(タイマーリセット)', '動作: タイマーリセット'),

  [ConnectType.incrementCount]: receive('動作: カウント+1', '動作(カウント+1)', '動作: カウント数 +1'),
  [ConnectType.resetCount]: receive('動作: カウントリセット', '動作(カウントリセット)', '動作: カウントリセット'),

  [ConnectType.playTextEffect]: receive('動作: テキスト演出再生', '動作(テキスト演出)', '動作: テキスト演出再生'),
  [ConnectType.playSoundEffect]: receive('動作: SE再生', '動作(SE再生)', '動作: SE再生'),
  [ConnectType.showMessage]: receive('動作: メッセージ表示', '動作(メッセージ表示)', '動作: メッセージ表示'),
  [ConnectType.resetReceived]: receive('動作: 条件リセット', '動作(受信リセット)', '動作: 受信条件リセット'),
} as const satisfies Record<ConnectTypeId, ConnectTypeDef>;

/** すべてのコネクト種別の ID（定義表の並び）。Zod の enum に使う。 */
export const CONNECT_TYPE_IDS = Object.values(ConnectType) as [ConnectTypeId, ...ConnectTypeId[]];

const CONNECT_TYPE_ID_SET: ReadonlySet<string> = new Set(CONNECT_TYPE_IDS);

export function isConnectTypeId(value: string): value is ConnectTypeId {
  return CONNECT_TYPE_ID_SET.has(value);
}

/** 送信の種別か。現行の `startsWith('send_')` の代わりに、定義表の向きで判定する。 */
export function isSendType(type: ConnectTypeId): boolean {
  return CONNECT_TYPES[type].direction === 'send';
}

/** 送受信を有効にする種別か（現行の isEnableType）。 */
export function isEnableType(type: ConnectTypeId): boolean {
  return type === ConnectType.enable || type === ConnectType.toggleEnable;
}

export function getConnectLabel(type: ConnectTypeId): string {
  return CONNECT_TYPES[type].label;
}

export function getConnectShortLabel(type: ConnectTypeId): string {
  return CONNECT_TYPES[type].shortLabel;
}

/** 選択肢での表示名。選択肢に出ない種別は通常の表示名を返す。 */
export function getConnectMenuLabel(type: ConnectTypeId): string {
  const def: ConnectTypeDef = CONNECT_TYPES[type];
  return def.menuLabel ?? def.label;
}

/** チャンネル番号を3桁で表示する（保存は数値）。 */
export function formatChannel(channel: number): string {
  return String(channel).padStart(3, '0');
}
