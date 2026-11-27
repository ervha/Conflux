// 性能計測用の盤面。乱数を使わず、同じ引数なら同じ盤面になる。React に依存しない。
import { ConnectType, CubeType } from '../engine/constants.generated.ts';
import { createConnect, createPart, type PartItem } from '../engine/model.ts';

/**
 * - sparse: 1本の長い直列。テキスト演出キューブをつなぐので、先頭の送信1回で全パーツの状態が変わる
 * - dense: 3パーツを1段にして、隣の段を 3×3 本で結ぶ。先頭の送信は伝播の上限で打ち切られる
 * - fanout: 送信1つを、残り全部のカウンターが受ける（ワイヤレスになり、線は描かれない）
 */
export type BoardKind = 'sparse' | 'dense' | 'fanout';

const COLUMN_GAP = 380;
const ROW_GAP = 300;

function position(index: number, count: number) {
  const columns = Math.ceil(Math.sqrt(count));
  const row = Math.floor(index / columns);
  const column = index % columns;
  // 1行ごとに向きを変えて、直列の線が盤面を横切らないようにする。位置は 40px の格子から少しずらす
  const ordered = row % 2 === 0 ? column : columns - 1 - column;
  return { x: ordered * COLUMN_GAP + ((index * 7) % 23), y: row * ROW_GAP + ((index * 11) % 31) };
}

export function generateBoard(kind: BoardKind, count: number): PartItem[] {
  return Array.from({ length: count }, (_, i) => {
    const id = `part${i}`;
    const connects: Array<[string, number]> = [];
    let cubeType: string = CubeType.commonOther;
    let targetCount = 2;

    if (kind === 'fanout') {
      if (i === 0) connects.push([ConnectType.send, 1]);
      else {
        cubeType = CubeType.counter;
        // 何回送っても数が増えるように、目標は届かない値にする
        targetCount = 1_000_000;
        connects.push([ConnectType.incrementCount, 1]);
      }
    } else if (kind === 'sparse') {
      if (i > 0) {
        cubeType = CubeType.textEffect;
        connects.push([ConnectType.receive, i]);
      }
      // チャンネルは 999 までなので、1,000 パーツでは末尾は受信だけになる
      if (i < count - 1 && i + 1 <= 999) {
        connects.push([i === 0 ? ConnectType.send : ConnectType.sendEffectEnd, i + 1]);
      }
    } else {
      const layer = Math.floor(i / 3);
      const lastLayer = Math.floor((count - 1) / 3);
      if (layer > 0) connects.push([ConnectType.receive, layer]);
      if (layer < lastLayer) connects.push([ConnectType.send, layer + 1]);
    }

    return createPart({
      id,
      partName: `パーツ${i}`,
      cubeType,
      targetCount,
      ...position(i, count),
      connects: connects.map(([type, channel], j) => createConnect({ id: `${id}c${j}`, type, channel })),
    });
  });
}
