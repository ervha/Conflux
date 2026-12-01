// チャンネルの集計と一括操作（評価ドキュメント P08 のロジック）。画面に依存しない純粋な関数だけを置く。
//
// 一括操作は「計画（plan）を作る → 衝突を見せて確認を取る → 計画を当てる」の3段にする。
// 現行は確認なしで統合し、メモが衝突すると一方が消えていた。
import { CHANNEL_RANGE, formatChannel, isSendType, type Part } from '@/domain';
import { compileCircuit, type Endpoint } from '@/engine';

/** スペースのチャンネルの用途メモ。キーはチャンネル番号。空のメモは持たない。 */
export type ChannelMemos = ReadonlyMap<number, string>;

export interface ChannelInfo {
  readonly channel: number;
  readonly memo: string;
  /** 送信行。パーツの並び順、次にコネクト行の並び順。 */
  readonly senders: readonly Endpoint[];
  /** 受信行。並びは senders と同じ。 */
  readonly receivers: readonly Endpoint[];
}

export type ChannelStatus = 'connected' | 'sender_only' | 'receiver_only';

export function channelStatus(info: ChannelInfo): ChannelStatus {
  if (info.senders.some((sender) => info.receivers.some((receiver) => sender.part.id !== receiver.part.id))) return 'connected';
  return info.senders.length > 0 ? 'sender_only' : 'receiver_only';
}

/** 使っているチャンネルの一覧（現行の getChannelMatrix）。チャンネル番号の昇順。 */
export function channelMatrix(parts: readonly Part[], memos: ChannelMemos = new Map()): ChannelInfo[] {
  const circuit = compileCircuit(parts);
  const channels = new Set([...circuit.sendersByChannel.keys(), ...circuit.receiversByChannel.keys()]);
  return [...channels]
    .sort((a, b) => a - b)
    .map((channel) => ({
      channel,
      memo: memos.get(channel) ?? '',
      senders: circuit.sendersByChannel.get(channel) ?? [],
      receivers: circuit.receiversByChannel.get(channel) ?? [],
    }));
}

export class InsufficientFreeChannelsError extends Error {
  readonly requested: number;
  readonly available: number;

  constructor(requested: number, available: number) {
    super(`空きチャンネルが足りません（必要: ${requested}、空き: ${available}）`);
    this.name = 'InsufficientFreeChannelsError';
    this.requested = requested;
    this.available = available;
  }
}

/** 盤面の空きチャンネルを昇順で count 個返す。不足時は例外を投げる。盤面は変更しない。 */
export function allocateFreeChannels(parts: readonly Part[], count: number): readonly number[] {
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new RangeError('必要なチャンネル数は 0 以上の整数で指定してください。');
  }
  if (count === 0) return [];

  const used = new Set<number>();
  for (const part of parts) {
    for (const row of Object.values(part.connects)) used.add(row.channel);
  }

  const channels: number[] = [];
  for (let channel = CHANNEL_RANGE.min; channel <= CHANNEL_RANGE.max; channel++) {
    if (used.has(channel)) continue;
    channels.push(channel);
    if (channels.length === count) return channels;
  }
  throw new InsufficientFreeChannelsError(count, channels.length);
}

/** 相対チャンネルを重複なく昇順に並べ、空きチャンネルに対応させる。 */
export function allocateRelativeChannels(
  parts: readonly Part[],
  relativeChannels: readonly number[],
): ReadonlyMap<number, number> {
  const relative = [...new Set(relativeChannels)].sort((a, b) => a - b);
  const channels = allocateFreeChannels(parts, relative.length);
  return new Map(relative.map((channel, index) => [channel, channels[index]!]));
}

/** 入力欄で提案する最小の空きチャンネル。空きがなければ null。 */
export function nextAvailableChannel(parts: readonly Part[]): number | null {
  try {
    return allocateFreeChannels(parts, 1)[0]!;
  } catch (error) {
    if (error instanceof InsufficientFreeChannelsError) return null;
    throw error;
  }
}

export interface SpaceStats {
  readonly totalParts: number;
  readonly totalConnects: number;
  readonly usedChannels: number;
  readonly sendRows: number;
  readonly receiveRows: number;
  /** キューブ種別ごとのパーツ数。 */
  readonly cubeCounts: ReadonlyMap<Part['cubeType'], number>;
}

/** スペースの統計（現行の getSpaceStats。診断の件数は diagnose の結果から数える）。 */
export function spaceStats(parts: readonly Part[]): SpaceStats {
  const cubeCounts = new Map<Part['cubeType'], number>();
  const channels = new Set<number>();
  let sendRows = 0;
  let receiveRows = 0;
  for (const p of parts) {
    cubeCounts.set(p.cubeType, (cubeCounts.get(p.cubeType) ?? 0) + 1);
    for (const row of Object.values(p.connects)) {
      channels.add(row.channel);
      if (isSendType(row.type)) sendRows++;
      else receiveRows++;
    }
  }
  return {
    totalParts: parts.length,
    totalConnects: sendRows + receiveRows,
    usedChannels: channels.size,
    sendRows,
    receiveRows,
    cubeCounts,
  };
}

// ---------------------------------------------------------------------------
// 一括操作（シフト・置換）

export interface RowChange {
  readonly partId: string;
  readonly rowId: string;
  readonly from: number;
  readonly to: number;
}

/** 1つのチャンネルに、別々のチャンネルの行がまとまること。 */
export interface ChannelMerge {
  readonly channel: number;
  /** まとまる元のチャンネル（昇順）。動かない行のチャンネル（= channel）を含むことがある。 */
  readonly sources: readonly number[];
  /** 1〜999 の丸めでまとまったか。 */
  readonly clamped: boolean;
}

/** 1つのチャンネルに、複数のメモが集まること。どれを残すかは利用者が決める。 */
export interface MemoConflict {
  readonly channel: number;
  /** 集まるメモ。元のチャンネルの昇順（そのチャンネルに残るメモを含む）。 */
  readonly memos: readonly { readonly from: number; readonly memo: string }[];
}

/** どう動かすか。シフトは範囲内を offset だけずらし、置換は1つのチャンネルを別の番号にする。 */
export type ChannelMove =
  | { readonly kind: 'shift'; readonly from: number; readonly to: number; readonly offset: number }
  | { readonly kind: 'replace'; readonly channel: number; readonly to: number };

export interface ChannelPlan {
  readonly move: ChannelMove;
  /** 番号が変わる行。パーツの並び順、次にコネクト行の並び順。 */
  readonly rowChanges: readonly RowChange[];
  /** 動くメモ（元のチャンネル → 新しいチャンネル）。 */
  readonly memoMoves: ReadonlyMap<number, number>;
  /** 統合が起きるチャンネル。実行前に利用者へ見せる。 */
  readonly merges: readonly ChannelMerge[];
  /** メモの衝突。実行するときに、チャンネルごとに残すメモを渡す必要がある。 */
  readonly memoConflicts: readonly MemoConflict[];
}

const clampChannel = (ch: number) => Math.min(CHANNEL_RANGE.max, Math.max(CHANNEL_RANGE.min, ch));

/** 丸める前の行き先。対象外のチャンネルはそのまま。 */
function rawTarget(move: ChannelMove, ch: number): number {
  if (move.kind === 'replace') return ch === move.channel ? move.to : ch;
  return ch >= move.from && ch <= move.to ? ch + move.offset : ch;
}

/** チャンネルの行き先（1〜999 に丸める）。対象外のチャンネルはそのまま。 */
export function targetChannel(move: ChannelMove, ch: number): number {
  return clampChannel(rawTarget(move, ch));
}

function makePlan(parts: readonly Part[], memos: ChannelMemos, move: ChannelMove): ChannelPlan {
  const circuit = compileCircuit(parts);
  const rowChanges: RowChange[] = [];
  /** 行き先ごとの、元のチャンネル */
  const arriving = new Map<number, Set<number>>();
  for (const part of circuit.parts) {
    for (const row of circuit.rowsByPart.get(part.id) ?? []) {
      const to = targetChannel(move, row.channel);
      let set = arriving.get(to);
      if (!set) arriving.set(to, (set = new Set()));
      set.add(row.channel);
      if (to !== row.channel) rowChanges.push({ partId: part.id, rowId: row.id, from: row.channel, to });
    }
  }

  const merges: ChannelMerge[] = [];
  for (const [channel, sources] of [...arriving].sort((a, b) => a[0] - b[0])) {
    if (sources.size < 2) continue;
    const list = [...sources].sort((a, b) => a - b);
    merges.push({ channel, sources: list, clamped: list.some((s) => rawTarget(move, s) !== channel) });
  }

  const memoMoves = new Map<number, number>();
  const memoTargets = new Map<number, { from: number; memo: string }[]>();
  for (const [ch, memo] of [...memos].sort((a, b) => a[0] - b[0])) {
    if (memo === '') continue;
    const to = targetChannel(move, ch);
    if (to !== ch) memoMoves.set(ch, to);
    let list = memoTargets.get(to);
    if (!list) memoTargets.set(to, (list = []));
    list.push({ from: ch, memo });
  }
  const memoConflicts: MemoConflict[] = [...memoTargets]
    .filter(([, list]) => list.length > 1)
    .sort((a, b) => a[0] - b[0])
    .map(([channel, list]) => ({ channel, memos: list }));

  return { move, rowChanges, memoMoves, merges, memoConflicts };
}

export interface ShiftOptions {
  readonly offset: number;
  /** 対象の最小のチャンネル（含む）。省くと 1。 */
  readonly from?: number;
  /** 対象の最大のチャンネル（含む）。省くと 999。 */
  readonly to?: number;
}

/**
 * 範囲内のチャンネルを offset だけずらす計画（現行の shiftChannels）。
 * 1〜999 を超える分は丸めるので、複数のチャンネルが1つにまとまることがある（merges の clamped）。
 */
export function planShift(parts: readonly Part[], memos: ChannelMemos, options: ShiftOptions): ChannelPlan {
  if (!Number.isInteger(options.offset)) throw new RangeError(`ずらす量は整数で指定してください: ${options.offset}`);
  const move: ChannelMove = {
    kind: 'shift',
    from: options.from ?? CHANNEL_RANGE.min,
    to: options.to ?? CHANNEL_RANGE.max,
    offset: options.offset,
  };
  return makePlan(parts, memos, move);
}

/** channel の行とメモを newChannel へ移す計画（現行の replaceChannel）。newChannel が使用中なら統合になる。 */
export function planReplace(parts: readonly Part[], memos: ChannelMemos, channel: number, newChannel: number): ChannelPlan {
  for (const ch of [channel, newChannel]) {
    if (!Number.isInteger(ch) || ch < CHANNEL_RANGE.min || ch > CHANNEL_RANGE.max) {
      throw new RangeError(`チャンネル番号は 001〜999 の範囲で指定してください: ${ch}`);
    }
  }
  return makePlan(parts, memos, { kind: 'replace', channel, to: newChannel });
}

export interface PlanResult {
  /** 番号を変えたパーツだけ（変えていないパーツは含めない）。並びはパーツの並び順。 */
  readonly changedParts: readonly Part[];
  readonly memos: ChannelMemos;
}

/**
 * 計画を当てる。memoChoices には、memoConflicts の各チャンネルに残すメモを渡す（空文字ならメモを消す）。
 * 衝突があるのに選んでいなければ、何も変えずに例外を投げる（黙って一方を消さない）。
 */
export function applyChannelPlan(
  parts: readonly Part[],
  memos: ChannelMemos,
  channelPlan: ChannelPlan,
  memoChoices: ReadonlyMap<number, string> = new Map(),
): PlanResult {
  const missing = channelPlan.memoConflicts.filter((c) => !memoChoices.has(c.channel)).map((c) => c.channel);
  if (missing.length > 0) {
    throw new Error(`メモの衝突を解決していません: ${missing.map(formatChannel).join(', ')}`);
  }

  const byPart = new Map<string, Map<string, number>>();
  for (const change of channelPlan.rowChanges) {
    let rows = byPart.get(change.partId);
    if (!rows) byPart.set(change.partId, (rows = new Map()));
    rows.set(change.rowId, change.to);
  }
  const changedParts: Part[] = [];
  for (const part of compileCircuit(parts).parts) {
    const rows = byPart.get(part.id);
    if (!rows) continue;
    const connects = { ...part.connects };
    for (const [rowId, to] of rows) {
      const row = connects[rowId];
      if (row) connects[rowId] = { ...row, channel: to };
    }
    changedParts.push({ ...part, connects });
  }

  const next = new Map<number, string>();
  for (const [ch, memo] of memos) {
    if (memo === '') continue;
    const to = channelPlan.memoMoves.get(ch) ?? ch;
    if (!next.has(to)) next.set(to, memo);
  }
  for (const conflict of channelPlan.memoConflicts) {
    const chosen = memoChoices.get(conflict.channel)!.trim();
    if (chosen === '') next.delete(conflict.channel);
    else next.set(conflict.channel, chosen);
  }
  return { changedParts, memos: new Map([...next].sort((a, b) => a[0] - b[0])) };
}

/**
 * 計画を作った後に追加・変更された行のうち、計画の範囲にあるのに計画に含まれないもの。
 * 実行後に数えて、漏れがあれば再実行を案内する（評価ドキュメント 3.5「実行中の追加」）。
 */
export function rowsMissedByPlan(parts: readonly Part[], channelPlan: ChannelPlan): RowChange[] {
  const planned = new Set(channelPlan.rowChanges.map((c) => `${c.partId}\u0000${c.rowId}`));
  const circuit = compileCircuit(parts);
  const missed: RowChange[] = [];
  for (const part of circuit.parts) {
    for (const row of circuit.rowsByPart.get(part.id) ?? []) {
      const to = targetChannel(channelPlan.move, row.channel);
      if (to === row.channel || planned.has(`${part.id}\u0000${row.id}`)) continue;
      missed.push({ partId: part.id, rowId: row.id, from: row.channel, to });
    }
  }
  return missed;
}
