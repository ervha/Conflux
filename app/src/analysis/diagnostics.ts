import { ConnectType, type ConnectTypeId, CubeType, checkPart, formatChannel, isSendType, type Part } from '@/domain';
import { compileCircuit, rowsOf } from '@/engine';
import { channelMatrix, channelStatus } from './channels';
import { zeroDelayCycles } from './propagationGraph';
import { overloadRisks } from './overload';

export type DiagnosticSeverity = 'error' | 'warning';

export type DiagnosticRuleId =
  | 'part_rule' | 'zero_delay_loop' | 'channel_sender_only' | 'channel_receiver_only'
  | 'disabled_without_enable' | 'logic_missing_condition' | 'connect_overload_risk' | 'placement_limit';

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
    severity: 'warning',
    label: 'ディレイなしの循環',
    description: '遅延なしで信号が一周する配線がある。ディレイ・タイマーを挟む経路と、状態を変えるだけの受信は循環に含めない',
  },
  channel_sender_only: {
    severity: 'warning',
    label: '受信パーツが未接続',
    description: '送信行があるのに、同じチャンネルで別のパーツに届く受信行がない',
  },
  channel_receiver_only: {
    severity: 'warning',
    label: '送信元パーツが未接続',
    description: '受信行があるのに、同じチャンネルで別のパーツからの送信行がない',
  },
  disabled_without_enable: {
    severity: 'warning', label: '送受信を有効化する設定がない',
    description: '有効化する受信設定がなく、初期送受信が OFF で他の送受信設定があるか、無効化する受信設定がある',
  },
  connect_overload_risk: {
    severity: 'warning', label: 'コネクト通信過剰の恐れ',
    description: '一度の送信または無遅延の連鎖により処理と待機の上限を超える恐れがある',
  },
  placement_limit: {
    severity: 'warning', label: '最大設置数の超過',
    description: '実機で確認されたパーツの最大設置数を超えている',
  },
  logic_missing_condition: {
    severity: 'warning',
    label: '混合キューブの条件が不足',
    description: '混合キューブに「受信 (条件1)」か「受信 (条件2)」の受信行がない',
  },
} as const satisfies Record<DiagnosticRuleId, DiagnosticRule>;

/**
 * 移さなかった規則と理由（評価ドキュメント P04「根拠を示せなければやめる」）。
 * 根拠が示されたら（要判断 J9）、規則として足し直す。
 */
export const DROPPED_RULES = [
  { label: 'ON/OFF 送信の混在', reason: '信号は ON/OFF の値を持たず、混在は正当な回路でも発生するため。' },
  { label: 'リセット漏れ', reason: '一回限りの回路は正当であり、全員退出時などに初期化されるため。' },
  { label: '混合キューブのリセットがない', reason: '一回限りの判定は正当であり、実機での成立時間は未確認のため。' },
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
      'ディレイなしの循環配線を検知',
      `「${cycleParts.map((p) => p.name).join(' -> ')}」の間で、ディレイ・タイマーを挟まない循環配線があります。繰り返し発火すると、実機でコネクトの通信が過剰になり、すべてのコネクトが停止する恐れがあります。`,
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
        `送信パーツ (${names(senders)}) が設定されていますが、他のパーツに受信設定がありません。${info.receivers.length > 0 ? "自分の送信は自分では受信できないため、信号は届きません。" : ""}`,
        senders.map((p) => p.id),
        info.channel,
      );
    } else if (status === 'receiver_only') {
      const receivers = unique(info.receivers);
      add(
        'channel_receiver_only',
        `CH ${ch}: 送信元パーツが未接続`,
        `受信パーツ (${names(receivers)}) が設定されていますが、他のパーツに送信設定がありません。`,
        receivers.map((p) => p.id),
        info.channel,
      );
    }
  }

  for (const part of circuit.parts) {
    const receives = rowsOf(circuit, part.id).filter((r) => !isSendType(r.type));
    const hasEnable = receives.some((r) => r.type === ConnectType.enable);
    if (!part.isConnectEnabled && !hasEnable && rowsOf(circuit, part.id).length > 0) {
      add('disabled_without_enable', `初期送受信 OFF: ${part.name}`,
        `${part.name} は初期状態のコネクト送受信が OFF ですが、送受信を有効にする受信設定がありません。他のパーツから有効化されないまま、設定した送受信が動作しない恐れがあります。`, [part.id]);
    } else if (!hasEnable && receives.some((r) => r.type === ConnectType.disable)) {
      add('disabled_without_enable', `送受信の無効化後に有効化できない: ${part.name}`,
        `${part.name} には送受信を無効にする受信設定がありますが、有効にする受信設定がありません。一度無効になると送受信を再び有効にできません。`, [part.id]);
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
  }

  for (const risk of overloadRisks(circuit)) {
    add('connect_overload_risk', risk.title, risk.message, risk.partIds, risk.channel);
  }
  for (const [cube, limit] of [[CubeType.arksDecoy, 20], [CubeType.messagePack, 15]] as const) {
    const matching = circuit.parts.filter((part) => part.cubeType === cube);
    if (matching.length > limit) {
      add('placement_limit', `最大設置数の超過: ${cube === CubeType.arksDecoy ? 'アークスデコイ' : 'メッセージパック'}`,
        `設置数が ${matching.length} 個あり、実機で確認された上限 ${limit} 個を超えています。`, matching.map((part) => part.id));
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
 * すべての診断を数える。
 */
export function healthScore(items: readonly Diagnostic[]): number {
  let score = 100;
  for (const item of items) score -= item.severity === 'error' ? 25 : 10;
  return Math.min(100, Math.max(0, score));
}
