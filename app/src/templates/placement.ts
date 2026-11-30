import type { Part } from '@/domain';
import { GRID_SIZE, nodeHeight, type Point } from '@/layout';
import { NODE } from '@/theme/dimensions';

type Node = Pick<Part, 'x' | 'y' | 'connects' | 'description'>;

function bounds(node: Node) {
  return {
    left: node.x, right: node.x + NODE.width,
    top: node.y, bottom: node.y + nodeHeight(node),
  };
}

/** グループ全体に同じオフセットを足し、既存ノードと交差しない最短の移動を選ぶ。 */
export function nearestTemplateOffset(
  parts: readonly Node[],
  existing: readonly Node[],
  origin: Point,
): Point {
  const placed = parts.map((node) => {
    const x = origin.x + node.x;
    const y = origin.y + node.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError('テンプレートの配置先が座標の範囲を超えています。');
    }
    return bounds({ ...node, x, y });
  });
  const occupied = existing.map(bounds);
  const fits = (x: number, y: number) => placed.every((node) =>
    occupied.every((other) =>
      node.left + x >= other.right || node.right + x <= other.left ||
      node.top + y >= other.bottom || node.bottom + y <= other.top,
    ),
  );

  if (fits(0, 0)) return { x: 0, y: 0 };

  let nearest: Point | undefined;
  let distanceSquared = Infinity;
  const consider = (col: number, row: number) => {
    const distance = col ** 2 + row ** 2;
    const x = col * GRID_SIZE;
    const y = row * GRID_SIZE;
    if (distance < distanceSquared && fits(x, y)) {
      nearest = { x, y };
      distanceSquared = distance;
    }
  };

  // 正方形の外周を広げる。次の外周までの最短距離を下回ったら探索を終える。
  for (let ring = 1; ring ** 2 < distanceSquared; ring++) {
    for (let i = -ring; i <= ring; i++) {
      consider(i, ring);
      consider(i, -ring);
      if (Math.abs(i) < ring) {
        consider(ring, i);
        consider(-ring, i);
      }
    }
  }
  if (!nearest) throw new Error('テンプレートを配置できません。');
  return nearest;
}

export function centeredTemplateOrigin(parts: readonly Node[], center: Point): Point {
  const rectangles = parts.map(bounds);
  const left = Math.min(...rectangles.map((rect) => rect.left));
  const top = Math.min(...rectangles.map((rect) => rect.top));
  const right = Math.max(...rectangles.map((rect) => rect.right));
  const bottom = Math.max(...rectangles.map((rect) => rect.bottom));
  return { x: center.x - (left + right) / 2, y: center.y - (top + bottom) / 2 };
}
