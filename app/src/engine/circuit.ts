// パーツの一覧から、エンジン・診断・自動整列が参照する索引を作る。
// 配線（どの送信がどの受信に届くか）はこの1か所で決める（評価ドキュメント P04・P06）。
import { isSendType, type OrderedConnectRow, type Part, sortConnectRows } from '@/domain';

export interface Endpoint {
  readonly part: Part;
  readonly row: OrderedConnectRow;
}

export interface Circuit {
  /**
   * 並び順に意味がある（送信先はこの順に深さ優先で処理する）。
   * 順序の値（order）で並べ、同じ値のときは ID で決める。
   */
  readonly parts: readonly Part[];
  readonly partById: ReadonlyMap<string, Part>;
  /** パーツごとのコネクト行（順序の値で並べたもの）。 */
  readonly rowsByPart: ReadonlyMap<string, readonly OrderedConnectRow[]>;
  /** チャンネルごとの受信行。パーツ順、次にコネクト行順で並ぶ。 */
  readonly receiversByChannel: ReadonlyMap<number, readonly Endpoint[]>;
  /** チャンネルごとの送信行。パーツ順、次にコネクト行順で並ぶ。 */
  readonly sendersByChannel: ReadonlyMap<number, readonly Endpoint[]>;
}

function compareKeys(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** パーツを順序の値で並べる。同じ値のときは ID の文字コード順（どのクライアントでも同じ並びになる）。 */
export function sortParts<P extends Part>(parts: readonly P[]): P[] {
  return [...parts].sort((a, b) => compareKeys(a.order, b.order) || compareKeys(a.id, b.id));
}

export function compileCircuit(input: readonly Part[]): Circuit {
  const parts = sortParts(input);
  const partById = new Map<string, Part>();
  const rowsByPart = new Map<string, OrderedConnectRow[]>();
  const receiversByChannel = new Map<number, Endpoint[]>();
  const sendersByChannel = new Map<number, Endpoint[]>();
  for (const part of parts) {
    partById.set(part.id, part);
    const rows = sortConnectRows(part.connects);
    rowsByPart.set(part.id, rows);
    for (const row of rows) {
      const index = isSendType(row.type) ? sendersByChannel : receiversByChannel;
      let list = index.get(row.channel);
      if (!list) index.set(row.channel, (list = []));
      list.push({ part, row });
    }
  }
  return { parts, partById, rowsByPart, receiversByChannel, sendersByChannel };
}

export function rowsOf(circuit: Circuit, partId: string): readonly OrderedConnectRow[] {
  return circuit.rowsByPart.get(partId) ?? [];
}
