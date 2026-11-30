// 回路の診断（評価ドキュメント P04）。現行の3系統を、1つの配線（src/engine/circuit.ts）と1つの規則一覧にまとめる。
//
// | 現行 | ここでの規則 |
// |---|---|
// | チャンネル診断 getDiagnostics: パーツ制限エラー | part_rule |
// | 同: 送信だけ・受信だけのチャンネル | channel_sender_only、channel_receiver_only |
// | 回路アナライザー: ON・OFF 送信の混在 | on_off_mixed |
// | 回路アナライザー・ストレステスト: ディレイなしの循環 | zero_delay_loop（定義を P03 の伝播規則にそろえた） |
// | ストレステスト: リセット漏れ | missing_reset |
// | ストレステスト: 混合キューブの整合性 | logic_missing_condition、logic_missing_reset |
// | ストレステスト: 連打耐性 | やめた（下の DROPPED_RULES） |
//
// どの警告がゲーム内で実際に問題になるかは、ゲーム仕様のため要判断 J9（評価ドキュメント 9章）。
import { ConnectType, type ConnectTypeId, CubeType, checkPart, formatChannel, isSendType, type Part } from '@/domain';
import { compileCircuit, rowsOf } from '@/engine';
import { channelMatrix, channelStatus } from './channels';
import { zeroDelayCycles } from './propagationGraph';

export type DiagnosticSeverity = 'error' | 'warning';

export type DiagnosticRuleId =
  | 'part_rule'
  | 'channel_sender_only'
  | 'channel_receiver_only'
  | 'on_off_mixed'
  | 'zero_delay_loop'
  | 'missing_reset'
  | 'logic_missing_condition'
  | 'logic_missing_reset';

export interface DiagnosticRule {
  readonly severity: DiagnosticSeverity;
  readonly label: string;
  /** 何を調べるか。 */
  readonly description: string;
}

/** 規則の一覧。並びは診断結果の並び（規則ごとにまとめて出す）。 */
export const DIAGNOSTIC_RULES = {
  part_rule: {
    severity: 'error',
    label: 'パーツ制限エラー',
    description: 'パーツの検証規則（送信数の上限、同じ受信の重複など。src/domain/schema.ts）に反している',
  },
  zero_delay_loop: {
    severity: 'error',
    label: 'ディレイなしの循環',
    description: '遅延なしで信号が一周する配線がある。ディレイ・タイマーを挟む経路と、状態を変えるだけの受信は循環に含めない',
  },
  channel_sender_only: {
    severity: 'warning',
    label: '受信パーツが未接続',
    description: '送信行があるのに、同じチャンネルの受信行がない',
  },
  channel_receiver_only: {
    severity: 'warning',
    label: '送信元パーツが未接続',
    description: '受信行があるのに、同じチャンネルの送信行がない',
  },
  on_off_mixed: {
    severity: 'warning',
    label: 'ON/OFF 送信の混在',
    description: '同じチャンネルに「オンになる時」と「オフになる時」の送信がある',
  },
  missing_reset: {
    severity: 'warning',
    label: 'リセット漏れ',
    description: 'カウンター、タイマー、混合キューブ、初期送受信 OFF または初期非表示のパーツに受信行があり、状態を戻す受信行がない',
  },
  logic_missing_condition: {
    severity: 'warning',
    label: '混合キューブの条件が不足',
    description: '混合キューブに「受信 (条件1)」か「受信 (条件2)」の受信行がない',
  },
  logic_missing_reset: {
    severity: 'warning',
    label: '混合キューブのリセットがない',
    description: '混合キューブに「受信条件リセット」の受信行がなく、2回目の判定ができない',
  },
} as const satisfies Record<DiagnosticRuleId, DiagnosticRule>;

/**
 * 移さなかった規則と理由（評価ドキュメント P04「根拠を示せなければやめる」）。
 * 根拠が示されたら（要判断 J9）、規則として足し直す。
 */
export const DROPPED_RULES = [
  {
    label: '連打耐性: カウンターの目標回数が 1 以下',
    reason: '目標 1 回のカウンターが連打で誤検知するという根拠が、コードにも文書にもない',
  },
  {
    label: '連打耐性: ボタンの送信行が3つ以上で、自身のコネクト送受信を無効にする設定がない',
    reason: '送信行から受信種別 disable を探していたため、送受信を無効にする設定を検出できなかった。送信3行で混雑する根拠もない',
  },
] as const;

export interface Diagnostic {
  readonly rule: DiagnosticRuleId;
  readonly severity: DiagnosticSeverity;
  readonly title: string;
  readonly message: string;
  /** 関係するパーツ（パーツの並び順）。 */
  readonly partIds: readonly string[];
  readonly channel?: number;
}

const RULE_ORDER = Object.keys(DIAGNOSTIC_RULES) as DiagnosticRuleId[];

/** 元に戻す受信（現行のストレステストのリセット網羅性と同じ種別）。 */
const RESET_TYPES: ReadonlySet<ConnectTypeId> = new Set([
  ConnectType.resetCount,
  ConnectType.timerReset,
  ConnectType.resetReceived,
  ConnectType.show,
  ConnectType.hide,
  ConnectType.enable,
  ConnectType.disable,
]);

function isStateful(part: Part): boolean {
  return (
    part.cubeType === CubeType.counter ||
    part.cubeType === CubeType.timerA ||
    part.cubeType === CubeType.timerB ||
    part.cubeType === CubeType.logicAnd ||
    !part.isConnectEnabled ||
    !part.isVisible
  );
}

const names = (parts: readonly Part[]) => parts.map((p) => p.name).join(', ');

/**
 * スペースのパーツを診断する。結果は規則の一覧の順、同じ規則の中はパーツ・チャンネルの順。
 * 純粋な関数なので、呼び出し側はパーツが変わったときだけ計算し直せばよい（#18）。
 */
export function diagnose(parts: readonly Part[]): Diagnostic[] {
  const circuit = compileCircuit(parts);
  const items: Diagnostic[] = [];
  const add = (rule: DiagnosticRuleId, title: string, message: string, partIds: readonly string[], channel?: number) => {
    const severity = DIAGNOSTIC_RULES[rule].severity;
    items.push({ rule, severity, title, message, partIds, ...(channel === undefined ? {} : { channel }) });
  };

  for (const part of circuit.parts) {
    const result = checkPart(part);
    if (result.ok) continue;
    for (const issue of result.issues) add('part_rule', `パーツ制限エラー: ${part.name}`, issue.message, [part.id]);
  }

  for (const cycle of zeroDelayCycles(circuit)) {
    const cycleParts = cycle.map((id) => circuit.partById.get(id)!);
    add(
      'zero_delay_loop',
      'ディレイなしのシグナル無限ループを検知',
      `「${cycleParts.map((p) => p.name).join(' -> ')}」の間で、ディレイ・タイマーを挟まない循環配線があります。ゲーム内でスタック・負荷の原因になる恐れがあります。`,
      cycle,
    );
  }

  for (const info of channelMatrix(circuit.parts)) {
    const ch = formatChannel(info.channel);
    const status = channelStatus(info);
    const unique = (endpoints: typeof info.senders) => [...new Map(endpoints.map((e) => [e.part.id, e.part])).values()];
    if (status === 'sender_only') {
      const senders = unique(info.senders);
      add(
        'channel_sender_only',
        `CH ${ch}: 受信パーツが未接続`,
        `送信パーツ (${names(senders)}) が設定されていますが、受信パーツがありません。`,
        senders.map((p) => p.id),
        info.channel,
      );
    } else if (status === 'receiver_only') {
      const receivers = unique(info.receivers);
      add(
        'channel_receiver_only',
        `CH ${ch}: 送信元パーツが未接続`,
        `受信パーツ (${names(receivers)}) が設定されていますが、シグナルを送信するパーツがありません。`,
        receivers.map((p) => p.id),
        info.channel,
      );
    }
    const on = unique(info.senders.filter((e) => e.row.type === ConnectType.sendOn));
    const off = unique(info.senders.filter((e) => e.row.type === ConnectType.sendOff));
    if (on.length > 0 && off.length > 0) {
      const ids = new Set([...on, ...off].map((p) => p.id));
      add(
        'on_off_mixed',
        `チャンネル CH ${ch} で ON/OFF 送信が混在`,
        '同一チャンネルに ON送信 と OFF送信 の両方が存在します。同時発火時に競合する可能性があります。',
        circuit.parts.filter((p) => ids.has(p.id)).map((p) => p.id),
        info.channel,
      );
    }
  }

  for (const part of circuit.parts) {
    const receives = rowsOf(circuit, part.id).filter((r) => !isSendType(r.type));
    if (isStateful(part) && receives.length > 0 && !receives.some((r) => RESET_TYPES.has(r.type))) {
      add(
        'missing_reset',
        `リセット漏れ: ${part.name}`,
        `${part.name}${part.isConnectEnabled ? '' : '（初期送受信 OFF）'} に、状態を戻す受信行が設定されていません。一度起動した後に元に戻らない（詰み）可能性があります。`,
        [part.id],
      );
    }
    if (part.cubeType !== CubeType.logicAnd) continue;
    const has = (type: ConnectTypeId) => receives.some((r) => r.type === type);
    if (!has(ConnectType.receiveCond1) || !has(ConnectType.receiveCond2)) {
      add(
        'logic_missing_condition',
        `混合キューブの条件が不足: ${part.name}`,
        `${part.name}: 条件1または条件2の受信コネクトが不足しています。`,
        [part.id],
      );
    }
    if (!has(ConnectType.resetReceived)) {
      add(
        'logic_missing_reset',
        `混合キューブのリセットがない: ${part.name}`,
        `${part.name}: 条件1・2のリセットコネクトがありません（2回目の判定ができません）。`,
        [part.id],
      );
    }
  }

  // 規則の一覧の順に並べる（同じ規則の中は追加した順を保つ）
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => RULE_ORDER.indexOf(a.item.rule) - RULE_ORDER.indexOf(b.item.rule) || a.i - b.i)
    .map(({ item }) => item);
}

/** 盤面の「未接続のチャンネルがあります」の表示に使う（現行は未接続を調べない結果で表示していた）。 */
export function hasUnconnectedChannel(items: readonly Diagnostic[]): boolean {
  return items.some((d) => d.rule === 'channel_sender_only' || d.rule === 'channel_receiver_only');
}

/**
 * 健全度（現行の回路アナライザーと同じ配点: エラー1件 -25、警告1件 -10、0〜100）。
 * 現行は ON/OFF の混在と循環だけを数えていた。ここでは全規則を数える（残すかは未決定）。
 */
export function healthScore(items: readonly Diagnostic[]): number {
  let score = 100;
  for (const item of items) score -= item.severity === 'error' ? 25 : 10;
  return Math.min(100, Math.max(0, score));
}
