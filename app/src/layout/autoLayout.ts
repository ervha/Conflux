// 自動整列（lib/core/utils/auto_layout_utils.dart の移植。評価ドキュメント P05）。
//
// 現行との違いは1つだけ: 結果を「並べ替えたパーツの配列」ではなく「パーツ ID ごとの座標」で返す。
// パーツの順序はシミュレーションの結果を決めるため、整列では変えない（現行は連結成分の順に並べ替えていた）。
// 座標の計算は現行と同じで、Dart の出力との一致を test/layout/ で確かめる。
//
// 一致させるために、計算の順序（Map と Set の挿入順、配列の並べ替えをその場で行うこと、浮動小数点の演算順）を
// Dart 版のまま残している。並べ替えも Dart の List.sort と同じ手順（dartSort.ts）で行う。読みやすさのために書き換えるときは、スナップショットを使って結果を確かめること。
import { isSendType, type Part } from '@/domain';
import { dartSort } from './dartSort';
import { compareKeys, sortedRows } from './graph';
import { nodeHeight, type Point } from './nodeMetrics';

export type Positions = ReadonlyMap<string, Point>;

const START_X = 120;
const START_Y = 120;
/** 列の間隔（ノードの幅 290px + 140px）。 */
const COLUMN_SPACING = 290 + 140;
const MIN_NODE_SPACING_Y = 32;
const COMPONENT_SPACING_Y = 120;
/** 受信行がこの数以上あるチャンネルは、配置の主経路から外す（盤面のワイヤレス表示と同じ閾値）。 */
const WIRELESS_RECEIVER_THRESHOLD = 4;

/** Dart の double.compareTo と同じ（-0.0 は 0.0 より小さい）。 */
function compareDouble(a: number, b: number): number {
  if (a < b) return -1;
  if (a > b) return 1;
  if (a === 0 && b === 0) {
    const negA = Object.is(a, -0);
    const negB = Object.is(b, -0);
    if (negA === negB) return 0;
    return negA ? -1 : 1;
  }
  return 0;
}

const compareInt = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);

/** 名前のベース（'赤4_T' → '赤4'、'青1_切替' → '青1'）。並びと間隔に使う。 */
export function extractBaseName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') return '';
  const split = /^(.+?)[_\-\s:：#＃/／](.+)$/.exec(trimmed);
  if (split && split[1]!.trim() !== '') return split[1]!.trim();
  const suffix = /^(.+?)(_?[TFA-Za-z0-9]+|切替|判定|スイッチ|タイマー|リセット)$/.exec(trimmed);
  if (suffix && suffix[1]!.trim() !== '') return suffix[1]!.trim();
  return trimmed;
}

/** 名前の大グループ（'赤4_T' → '赤'）。 */
export function extractGroupPrefix(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') return '';
  const prefix =
    /^([赤青緑黄白黒紫橙桃金銀A-Za-z]+|[0-9]+[Ff階層]|STAGE|Stage|Gimmick|ギミック|タイマー|リセット|スイッチ|判定|扉|演出)/.exec(
      trimmed,
    );
  if (prefix && prefix[1]! !== '') return prefix[1]!;
  return trimmed.length > 1 ? trimmed.substring(0, 1) : trimmed;
}

function setOf<K, V>(map: Map<K, Set<V>>, key: K): Set<V> {
  return map.get(key) ?? new Set<V>();
}

/**
 * パーツを列（左から右へ信号が流れる順）に並べた座標を返す。パーツの順序と、座標以外の項目は変えない。
 * parts は盤面の並び順（順序の値の順）で渡す。結果は並び順に依存する。
 */
export function arrangeNodes(input: readonly Part[]): Positions {
  const parts = [...input];
  const result = new Map<string, Point>();
  if (parts.length === 0) return result;
  if (parts.length === 1) {
    result.set(parts[0]!.id, { x: 120, y: 120 });
    return result;
  }

  const partMap = new Map<string, Part>();
  for (const p of parts) partMap.set(p.id, p);
  const rowsOf = new Map(parts.map((p) => [p.id, sortedRows(p)]));
  const sendRows = (p: Part) => rowsOf.get(p.id)!.filter((c) => isSendType(c.type));
  const receiveRows = (p: Part) => rowsOf.get(p.id)!.filter((c) => !isSendType(c.type));

  const outEdges = new Map<string, Set<string>>(parts.map((p) => [p.id, new Set()]));
  const inEdges = new Map<string, Set<string>>(parts.map((p) => [p.id, new Set()]));
  const undirectedAdj = new Map<string, Set<string>>(parts.map((p) => [p.id, new Set()]));

  const channelSenders = new Map<number, string[]>();
  const channelReceivers = new Map<number, string[]>();
  const push = (map: Map<number, string[]>, ch: number, id: string) => {
    let list = map.get(ch);
    if (!list) map.set(ch, (list = []));
    list.push(id);
  };

  for (const p of parts) {
    for (const c of sendRows(p)) push(channelSenders, c.channel, p.id);
    for (const c of receiveRows(p)) push(channelReceivers, c.channel, p.id);
  }

  for (const [ch, senders] of channelSenders) {
    const receivers = channelReceivers.get(ch) ?? [];
    for (const sId of senders) {
      for (const rId of receivers) {
        if (sId !== rId) {
          outEdges.get(sId)?.add(rId);
          inEdges.get(rId)?.add(sId);
          undirectedAdj.get(sId)?.add(rId);
          undirectedAdj.get(rId)?.add(sId);
        }
      }
    }
  }

  // 1. 連結成分（独立した回路グラフ）に分割
  const visited = new Set<string>();
  const components: Part[][] = [];
  for (const p of parts) {
    if (visited.has(p.id)) continue;
    const comp: Part[] = [];
    const queue = [p.id];
    visited.add(p.id);
    while (queue.length > 0) {
      const curId = queue.shift()!;
      const curPart = partMap.get(curId);
      if (curPart) comp.push(curPart);
      for (const neighbor of setOf(undirectedAdj, curId)) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
    components.push(comp);
  }

  const hasInput = (comp: Part[]) =>
    comp.some((p) => setOf(inEdges, p.id).size === 0 && setOf(outEdges, p.id).size > 0);
  dartSort(components, (a, b) => {
    const aHasInput = hasInput(a);
    const bHasInput = hasInput(b);
    if (aHasInput !== bHasInput) return aHasInput ? -1 : 1;
    return compareInt(b.length, a.length);
  });

  const placed: { id: string; x: number; y: number }[] = [];
  let currentComponentTopY = START_Y;

  const partBaseNameMap = new Map(parts.map((p) => [p.id, extractBaseName(p.name)]));
  const partGroupPrefixMap = new Map(parts.map((p) => [p.id, extractGroupPrefix(p.name)]));
  const baseOf = (id: string) => partBaseNameMap.get(id) ?? '';
  const groupOf = (id: string) => partGroupPrefixMap.get(id) ?? '';

  for (const comp of components) {
    if (comp.length === 0) continue;

    if (comp.length === 1 && setOf(outEdges, comp[0]!.id).size === 0 && setOf(inEdges, comp[0]!.id).size === 0) {
      const node = comp[0]!;
      placed.push({ id: node.id, x: START_X, y: currentComponentTopY });
      currentComponentTopY += nodeHeight(node) + MIN_NODE_SPACING_Y;
      continue;
    }

    const compIds = new Set(comp.map((p) => p.id));
    const compOut = new Map<string, Set<string>>();
    const compIn = new Map<string, Set<string>>();
    for (const id of compIds) {
      compOut.set(id, new Set([...setOf(outEdges, id)].filter((x) => compIds.has(x))));
      compIn.set(id, new Set([...setOf(inEdges, id)].filter((x) => compIds.has(x))));
    }

    // 2. サイクル検出とDAG化
    const dagOut = new Map<string, Set<string>>([...compIds].map((id) => [id, new Set()]));
    const dagIn = new Map<string, Set<string>>([...compIds].map((id) => [id, new Set()]));
    const dfsState = new Map<string, number>();
    const unvisited = (id: string) => {
      const s = dfsState.get(id);
      return s === undefined || s === 0;
    };
    const dfs = (u: string): void => {
      dfsState.set(u, 1);
      for (const v of setOf(compOut, u)) {
        if (dfsState.get(v) === 1) continue;
        dagOut.get(u)?.add(v);
        dagIn.get(v)?.add(u);
        if (unvisited(v)) dfs(v);
      }
      dfsState.set(u, 2);
    };

    // ワイヤレスチャンネル（4箇所以上への一括同報、または一括リセット系）を特定
    const wirelessChannels = new Set<number>();
    for (const [ch, receivers] of channelReceivers) {
      if (receivers.length >= WIRELESS_RECEIVER_THRESHOLD) wirelessChannels.add(ch);
    }
    for (const p of parts) {
      for (const c of receiveRows(p)) {
        if (
          c.type === 'reset_received' ||
          c.type === 'timer_reset' ||
          c.type === 'reset_count' ||
          c.type.includes('reset') ||
          c.label.includes('リセット')
        ) {
          wirelessChannels.add(c.channel);
        }
      }
    }

    // 通常の実線制御エッジ（ワイヤレス・リセットを除外した主回路エッジ）
    const regularCompOut = new Map<string, Set<string>>([...compIds].map((id) => [id, new Set()]));
    for (const p of comp) {
      for (const c of sendRows(p)) {
        if (wirelessChannels.has(c.channel)) continue;
        const receivers = (channelReceivers.get(c.channel) ?? []).filter((x) => compIds.has(x));
        for (const rId of receivers) {
          if (rId !== p.id) regularCompOut.get(p.id)?.add(rId);
        }
      }
    }
    const regularCount = (id: string) => regularCompOut.get(id)?.size ?? 0;

    // 主起点（ルートノード）の特定: 通常制御エッジを持つ起点を最優先
    const compRoots = comp.filter((p) => setOf(compIn, p.id).size === 0).map((p) => p.id);
    if (compRoots.length === 0) {
      const bestRoot = comp.reduce((a, b) => (regularCount(a.id) >= regularCount(b.id) ? a : b));
      compRoots.push(bestRoot.id);
    }
    dartSort(compRoots, (a, b) => {
      const regA = regularCount(a);
      const regB = regularCount(b);
      if (regA !== regB) return compareInt(regB, regA);
      return compareInt(compOut.get(b)?.size ?? 0, compOut.get(a)?.size ?? 0);
    });

    for (const r of compRoots) if (unvisited(r)) dfs(r);
    for (const p of comp) if (unvisited(p.id)) dfs(p.id);

    // 3. レイヤー割り当て
    // 3-1. ASAP (最速レイヤー)
    const minLayerMap = new Map<string, number>();
    for (const r of compRoots) minLayerMap.set(r, 0);
    let layerChanged = true;
    let iter = 0;
    while (layerChanged && iter < 30) {
      layerChanged = false;
      iter++;
      for (const id of compIds) {
        const parents = setOf(dagIn, id);
        if (parents.size === 0) continue;
        let maxPLayer = -1;
        for (const pid of parents) {
          const pl = minLayerMap.get(pid);
          if (pl !== undefined && pl > maxPLayer) maxPLayer = pl;
        }
        const newL = Math.max(0, maxPLayer + 1);
        if (minLayerMap.get(id) !== newL) {
          minLayerMap.set(id, newL);
          layerChanged = true;
        }
      }
    }
    for (const id of compIds) if (!minLayerMap.has(id)) minLayerMap.set(id, 0);

    let maxGraphLayer = 0;
    for (const l of minLayerMap.values()) if (l > maxGraphLayer) maxGraphLayer = l;

    // 3-2. ALAP (最遅レイヤー)
    const maxLayerMap = new Map<string, number>();
    for (const id of compIds) {
      if (setOf(dagOut, id).size === 0) maxLayerMap.set(id, minLayerMap.get(id) ?? maxGraphLayer);
    }
    let maxLayerChanged = true;
    let maxIter = 0;
    while (maxLayerChanged && maxIter < 30) {
      maxLayerChanged = false;
      maxIter++;
      for (const id of compIds) {
        const children = setOf(dagOut, id);
        if (children.size === 0) continue;
        let minCLayer = 999;
        for (const cid of children) {
          const cl = maxLayerMap.get(cid);
          if (cl !== undefined && cl < minCLayer) minCLayer = cl;
        }
        if (minCLayer < 999) {
          const newL = Math.max(minLayerMap.get(id) ?? 0, minCLayer - 1);
          if (maxLayerMap.get(id) !== newL) {
            maxLayerMap.set(id, newL);
            maxLayerChanged = true;
          }
        }
      }
    }
    for (const id of compIds) if (!maxLayerMap.has(id)) maxLayerMap.set(id, minLayerMap.get(id) ?? 0);

    // 3-3. 接続相手の直前列に寄せる
    const layerMap = new Map<string, number>();
    for (const id of compIds) {
      const minL = minLayerMap.get(id) ?? 0;
      const maxL = maxLayerMap.get(id) ?? minL;
      if (minL === maxL) {
        layerMap.set(id, minL);
        continue;
      }
      const parents = setOf(dagIn, id);
      const children = setOf(dagOut, id);

      // 親がなく子ノードがある入力系ノードは、送信先ノード群の直前列に引き寄せる
      if (parents.size === 0 && children.size > 0) {
        let minChildL = 999;
        for (const cid of children) {
          const cl = maxLayerMap.get(cid) ?? minLayerMap.get(cid) ?? 0;
          if (cl < minChildL) minChildL = cl;
        }
        if (minChildL > 0 && minChildL < 999) {
          layerMap.set(id, Math.max(minL, Math.min(maxL, minChildL - 1)));
          continue;
        }
      }

      let bestL = minL;
      let minCost = Number.POSITIVE_INFINITY;
      const currentBase = baseOf(id);
      for (let candidate = minL; candidate <= maxL; candidate++) {
        let cost = 0.0;
        for (const pid of parents) {
          const pL = minLayerMap.get(pid) ?? 0;
          const weight = currentBase !== '' && currentBase === baseOf(pid) ? 3.0 : 1.0;
          cost += Math.abs(candidate - (pL + 1)) * weight;
        }
        for (const cid of children) {
          const cL = maxLayerMap.get(cid) ?? candidate;
          const weight = currentBase !== '' && currentBase === baseOf(cid) ? 3.0 : 1.0;
          cost += Math.abs(cL - 1 - candidate) * weight;
        }
        if (cost < minCost) {
          minCost = cost;
          bestL = candidate;
        }
      }
      layerMap.set(id, bestL);
    }

    // 同一ベース名の同列揃え
    const compBaseGroups = new Map<string, string[]>();
    for (const id of compIds) {
      const base = baseOf(id);
      if (base === '') continue;
      let list = compBaseGroups.get(base);
      if (!list) compBaseGroups.set(base, (list = []));
      list.push(id);
    }
    for (const group of compBaseGroups.values()) {
      if (group.length <= 1) continue;
      const receiverNodes = group.filter((id) => setOf(dagIn, id).size > 0);
      const groupReceivers = receiverNodes.length > 0 ? receiverNodes : group;
      const layerCounts = new Map<number, number>();
      for (const id of groupReceivers) {
        const l = layerMap.get(id) ?? 0;
        layerCounts.set(l, (layerCounts.get(l) ?? 0) + 1);
      }
      const targetLayer = [...layerCounts].reduce((a, b) => (a[1] >= b[1] ? a : b))[0];
      for (const id of groupReceivers) {
        const minL = minLayerMap.get(id) ?? 0;
        const maxL = maxLayerMap.get(id) ?? minL;
        if (targetLayer >= minL && targetLayer <= maxL) layerMap.set(id, targetLayer);
      }
    }

    const layers = new Map<number, Part[]>();
    for (const p of comp) {
      const l = layerMap.get(p.id) ?? 0;
      let list = layers.get(l);
      if (!list) layers.set(l, (list = []));
      list.push(p);
    }
    const sortedLayerKeys = [...layers.keys()];
    dartSort(sortedLayerKeys, compareInt);

    // 4. 間隔: 同一ベース名 26px、同じグループ 48px、別グループ 100px
    const spacingBetween = (upper: Part, lower: Part): number => {
      const baseUpper = baseOf(upper.id);
      if (baseUpper !== '' && baseUpper === baseOf(lower.id)) return 26.0;
      const groupUpper = groupOf(upper.id);
      if (groupUpper !== '' && groupUpper === groupOf(lower.id)) return 48.0;
      return 100.0;
    };

    // 5. 主ルートからの分岐（ブランチ）の順序
    const mainRoot = compRoots[0]!;
    const regularChildren = [...(regularCompOut.get(mainRoot) ?? [])];
    const rootChildren = regularChildren.length > 0 ? regularChildren : [...setOf(dagOut, mainRoot)];
    const nodeBranchIndex = new Map<string, number>();
    rootChildren.forEach((bChild, bIdx) => {
      const bQueue = [bChild];
      const bVisited = new Set([bChild]);
      while (bQueue.length > 0) {
        const curr = bQueue.shift()!;
        if (!nodeBranchIndex.has(curr)) nodeBranchIndex.set(curr, bIdx);
        // ワイヤレスリセットによるジャンプを防ぐため、通常制御エッジを優先探索
        const regular = regularCompOut.get(curr);
        const nextNodes = regular && regular.size > 0 ? regular : setOf(dagOut, curr);
        for (const next of nextNodes) {
          if (!bVisited.has(next)) {
            bVisited.add(next);
            bQueue.push(next);
          }
        }
      }
    });
    // 親を持たない入力ノードは、自分の子ノード（送信先）と同じブランチに割り当て
    for (const id of compIds) {
      if (nodeBranchIndex.has(id)) continue;
      for (const cid of setOf(dagOut, id)) {
        const branch = nodeBranchIndex.get(cid);
        if (branch !== undefined) {
          nodeBranchIndex.set(id, branch);
          break;
        }
      }
    }
    const branchOf = (id: string) => nodeBranchIndex.get(id) ?? 99;

    // 6. 各レイヤーの初期の並び（ブランチ順、グループ名順、ベース名順、名前順）
    const nodeYPositions = new Map<string, number>();
    for (const lKey of sortedLayerKeys) {
      dartSort(layers.get(lKey)!, (a, b) => {
        const branchA = branchOf(a.id);
        const branchB = branchOf(b.id);
        if (branchA !== branchB) return compareInt(branchA, branchB);
        const groupCmp = compareKeys(groupOf(a.id), groupOf(b.id));
        if (groupCmp !== 0) return groupCmp;
        const baseCmp = compareKeys(baseOf(a.id), baseOf(b.id));
        if (baseCmp !== 0) return baseCmp;
        return compareKeys(a.name, b.name);
      });
    }

    // Layer 0 の初期Y配置
    const layer0Nodes = layers.get(sortedLayerKeys[0]!) ?? [];
    let initY = 0.0;
    for (let idx = 0; idx < layer0Nodes.length; idx++) {
      const node = layer0Nodes[idx]!;
      nodeYPositions.set(node.id, initY);
      const spacing =
        idx < layer0Nodes.length - 1 ? spacingBetween(node, layer0Nodes[idx + 1]!) : MIN_NODE_SPACING_Y;
      initY += nodeHeight(node) + spacing;
    }

    // 7. 双方向の重心スウィープ（ブランチの境界順序を尊重）
    const sweepLayer = (currentNodes: Part[], neighborsOf: (id: string) => Set<string>) => {
      const targetYMap = new Map<string, number>();
      for (const node of currentNodes) {
        const nodeBase = baseOf(node.id);
        const neighbors = neighborsOf(node.id);
        if (neighbors.size > 0) {
          let sumIdealY = 0.0;
          let totalWeight = 0.0;
          for (const nid of neighbors) {
            const neighborY = nodeYPositions.get(nid);
            const neighborPart = partMap.get(nid);
            if (neighborY !== undefined && neighborPart) {
              const weight = nodeBase !== '' && nodeBase === baseOf(nid) ? 3.5 : 1.0;
              const neighborCenterY = neighborY + nodeHeight(neighborPart) / 2.0;
              const idealY = neighborCenterY - nodeHeight(node) / 2.0;
              sumIdealY += idealY * weight;
              totalWeight += weight;
            }
          }
          targetYMap.set(node.id, totalWeight > 0 ? sumIdealY / totalWeight : (nodeYPositions.get(node.id) ?? 0.0));
        } else {
          targetYMap.set(node.id, nodeYPositions.get(node.id) ?? 0.0);
        }
      }

      // 同一ベース名の平均化
      const layerBaseGroups = new Map<string, Part[]>();
      for (const node of currentNodes) {
        const base = baseOf(node.id);
        if (base === '') continue;
        let list = layerBaseGroups.get(base);
        if (!list) layerBaseGroups.set(base, (list = []));
        list.push(node);
      }
      for (const group of layerBaseGroups.values()) {
        if (group.length <= 1) continue;
        let groupMeanY = 0.0;
        for (const n of group) groupMeanY += targetYMap.get(n.id) ?? 0.0;
        groupMeanY /= group.length;
        for (const n of group) {
          const currentTarget = targetYMap.get(n.id) ?? 0.0;
          targetYMap.set(n.id, currentTarget * 0.3 + groupMeanY * 0.7);
        }
      }

      dartSort(currentNodes, (a, b) => {
        const branchA = branchOf(a.id);
        const branchB = branchOf(b.id);
        if (branchA !== branchB) return compareInt(branchA, branchB);
        const baseA = baseOf(a.id);
        if (baseA !== '' && baseA === baseOf(b.id)) return compareKeys(a.name, b.name);
        return compareDouble(targetYMap.get(a.id) ?? 0.0, targetYMap.get(b.id) ?? 0.0);
      });

      resolveLayerYPositions(currentNodes, targetYMap, nodeYPositions, spacingBetween);
    };

    for (let sweep = 0; sweep < 8; sweep++) {
      for (let i = 1; i < sortedLayerKeys.length; i++) {
        sweepLayer(layers.get(sortedLayerKeys[i]!) ?? [], (id) => setOf(compIn, id));
      }
      for (let i = sortedLayerKeys.length - 2; i >= 0; i--) {
        sweepLayer(layers.get(sortedLayerKeys[i]!) ?? [], (id) => setOf(compOut, id));
      }
    }

    // 8. 成分を currentComponentTopY に置く
    let compMinY = Number.POSITIVE_INFINITY;
    let compMaxY = Number.NEGATIVE_INFINITY;
    for (const p of comp) {
      const y = nodeYPositions.get(p.id) ?? 0.0;
      const h = nodeHeight(p);
      if (y < compMinY) compMinY = y;
      if (y + h > compMaxY) compMaxY = y + h;
    }
    if (compMinY === Number.POSITIVE_INFINITY) compMinY = 0.0;

    for (const p of comp) {
      const layerIdx = layerMap.get(p.id) ?? 0;
      const rawY = nodeYPositions.get(p.id) ?? 0.0;
      placed.push({ id: p.id, x: START_X + layerIdx * COLUMN_SPACING, y: currentComponentTopY + (rawY - compMinY) });
    }

    const compTotalHeight = compMaxY > compMinY ? compMaxY - compMinY : 200.0;
    currentComponentTopY += compTotalHeight + COMPONENT_SPACING_Y;
  }

  // 9. 全体の最小X・最小Yを (120, 120) にそろえる
  let globalMinX = Number.POSITIVE_INFINITY;
  let globalMinY = Number.POSITIVE_INFINITY;
  for (const p of placed) {
    if (p.x < globalMinX) globalMinX = p.x;
    if (p.y < globalMinY) globalMinY = p.y;
  }
  const offsetX = START_X - (globalMinX === Number.POSITIVE_INFINITY ? START_X : globalMinX);
  const offsetY = START_Y - (globalMinY === Number.POSITIVE_INFINITY ? START_Y : globalMinY);

  // パーツの並び順で返す（並び順は変えない）
  const byId = new Map(placed.map((p) => [p.id, p]));
  for (const p of parts) {
    const pos = byId.get(p.id);
    if (pos) result.set(p.id, { x: pos.x + offsetX, y: pos.y + offsetY });
  }
  return result;
}

/** 目標の Y を尊重しつつ、重なりを均等に解消する（Dart の _resolveLayerYPositions）。 */
function resolveLayerYPositions(
  nodes: readonly Part[],
  targetYMap: ReadonlyMap<string, number>,
  nodeYPositions: Map<string, number>,
  getSpacing: (upper: Part, lower: Part) => number,
): void {
  if (nodes.length === 0) return;
  if (nodes.length === 1) {
    nodeYPositions.set(nodes[0]!.id, targetYMap.get(nodes[0]!.id) ?? 0.0);
    return;
  }

  const placedY = nodes.map((n) => targetYMap.get(n.id) ?? 0.0);

  // 1. 重なりを両側へ半分ずつ押し広げる
  for (let pass = 0; pass < 20; pass++) {
    let shifted = false;
    for (let i = 0; i < nodes.length - 1; i++) {
      const nodeA = nodes[i]!;
      const nodeB = nodes[i + 1]!;
      const minDistance = nodeHeight(nodeA) + getSpacing(nodeA, nodeB);
      const currentDistance = placedY[i + 1]! - placedY[i]!;
      if (currentDistance < minDistance) {
        const overlap = minDistance - currentDistance;
        placedY[i]! -= overlap * 0.5;
        placedY[i + 1]! += overlap * 0.5;
        shifted = true;
      }
    }
    if (!shifted) break;
  }

  // 2. 上から下へ最小間隔を確実に守る
  for (let i = 0; i < nodes.length - 1; i++) {
    const nodeA = nodes[i]!;
    const nodeB = nodes[i + 1]!;
    const minDistance = nodeHeight(nodeA) + getSpacing(nodeA, nodeB);
    if (placedY[i + 1]! < placedY[i]! + minDistance) placedY[i + 1] = placedY[i]! + minDistance;
  }

  nodes.forEach((n, i) => nodeYPositions.set(n.id, placedY[i]!));
}
