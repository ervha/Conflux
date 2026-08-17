import 'dart:math' as math;
import '../../models/part_item.dart';
import 'sim_node_metrics.dart';

class AutoLayoutUtils {
  static List<PartItem> arrangeNodes(List<PartItem> parts) {
    if (parts.isEmpty) return parts;
    if (parts.length == 1) {
      return [parts.first.copyWith(x: 120.0, y: 120.0)];
    }

    final partMap = {for (final p in parts) p.id: p};

    final outEdges = <String, Set<String>>{for (final p in parts) p.id: {}};
    final inEdges = <String, Set<String>>{for (final p in parts) p.id: {}};
    final undirectedAdj = <String, Set<String>>{for (final p in parts) p.id: {}};

    final channelSenders = <int, List<String>>{};
    final channelReceivers = <int, List<String>>{};

    for (final p in parts) {
      for (final c in p.sendConnects) {
        if (c.channelInt > 0) {
          channelSenders.putIfAbsent(c.channelInt, () => []).add(p.id);
        }
      }
      for (final c in p.receiveConnects) {
        if (c.channelInt > 0) {
          channelReceivers.putIfAbsent(c.channelInt, () => []).add(p.id);
        }
      }
    }

    for (final entry in channelSenders.entries) {
      final ch = entry.key;
      final senders = entry.value;
      final receivers = channelReceivers[ch] ?? [];

      for (final sId in senders) {
        for (final rId in receivers) {
          if (sId != rId) {
            outEdges[sId]?.add(rId);
            inEdges[rId]?.add(sId);
            undirectedAdj[sId]?.add(rId);
            undirectedAdj[rId]?.add(sId);
          }
        }
      }
    }

    // プレフィックス / 機能グループ名抽出関数
    // 例: '赤3_F' -> '赤', '赤3_切替' -> '赤', '青1_T' -> '青', 'タイマー1' -> 'タイマー'
    String extractGroupPrefix(String name) {
      final trimmed = name.trim();
      if (trimmed.isEmpty) return 'その他';

      // 1. 先頭の日本語/英字プレフィックス（例: '赤', '青', '緑', '黄', 'Main', 'Door', 'Stage'）
      final prefixMatch = RegExp(r'^([赤青緑黄白黒紫橙桃金銀A-Za-z]+|[0-9]+[Ff階層]|STAGE|Stage|Gimmick|ギミック|タイマー|リセット|スイッチ|判定|扉|演出)').firstMatch(trimmed);
      if (prefixMatch != null && prefixMatch.group(1)!.isNotEmpty) {
        return prefixMatch.group(1)!;
      }

      // 2. 区切り文字での分割
      final splitMatch = RegExp(r'^(.+?)[_\-\s:：#＃/／]').firstMatch(trimmed);
      if (splitMatch != null && splitMatch.group(1)!.trim().isNotEmpty) {
        return splitMatch.group(1)!.trim();
      }

      return trimmed.length > 2 ? trimmed.substring(0, 2) : trimmed;
    }

    // 詳細ベース名抽出（'赤3_F' -> '赤3', '赤3_T' -> '赤3'）
    String extractDetailedBase(String name) {
      final trimmed = name.trim();
      if (trimmed.isEmpty) return '';
      final splitMatch = RegExp(r'^(.+?)[_\-\s:：#＃/／](.+)$').firstMatch(trimmed);
      if (splitMatch != null && splitMatch.group(1)!.trim().isNotEmpty) {
        return splitMatch.group(1)!.trim();
      }
      final suffixMatch = RegExp(r'^(.+?)(_?[TFA-Za-z0-9]+|切替|判定|スイッチ|タイマー|リセット)$').firstMatch(trimmed);
      if (suffixMatch != null && suffixMatch.group(1)!.trim().isNotEmpty) {
        return suffixMatch.group(1)!.trim();
      }
      return trimmed;
    }

    final groupPrefixMap = {for (final p in parts) p.id: extractGroupPrefix(p.partName)};
    final detailedBaseMap = {for (final p in parts) p.id: extractDetailedBase(p.partName)};

    // 1. 機能ブロック（Circuit Blocks / Clusters）の分割
    // ノードのグループプレフィックスおよび強連結性を考慮してブロック化
    final clusterMap = <String, List<PartItem>>{};
    for (final p in parts) {
      final group = groupPrefixMap[p.id] ?? 'その他';
      clusterMap.putIfAbsent(group, () => []).add(p);
    }

    // 各クラスタ間の依存関係（エッジ数）を計算して、上流ブロックから順に並べる
    final clusterOrder = clusterMap.keys.toList();
    final clusterDependencies = <String, Set<String>>{for (final k in clusterOrder) k: {}};

    for (final p in parts) {
      final srcCluster = groupPrefixMap[p.id] ?? 'その他';
      for (final targetId in outEdges[p.id] ?? {}) {
        final dstCluster = groupPrefixMap[targetId] ?? 'その他';
        if (srcCluster != dstCluster) {
          clusterDependencies[srcCluster]?.add(dstCluster);
        }
      }
    }

    clusterOrder.sort((a, b) {
      // a が b に送信しているなら a を上に（先頭に）
      if (clusterDependencies[a]?.contains(b) == true) return -1;
      if (clusterDependencies[b]?.contains(a) == true) return 1;

      // 入力元（親がないノード）が多いクラスタを上に
      final aRoots = clusterMap[a]?.where((p) => (inEdges[p.id] ?? {}).isEmpty).length ?? 0;
      final bRoots = clusterMap[b]?.where((p) => (inEdges[p.id] ?? {}).isEmpty).length ?? 0;
      if (aRoots != bRoots) return bRoots.compareTo(aRoots);

      return (clusterMap[b]?.length ?? 0).compareTo(clusterMap[a]?.length ?? 0);
    });

    final updatedParts = <PartItem>[];
    const double startX = 120.0;
    const double startY = 120.0;
    const double columnSpacing = SimNodeMetrics.nodeWidth + 120.0; // 410px
    const double minNodeSpacingY = 28.0;
    const double clusterSpacingY = 88.0;

    double currentBlockTopY = startY;

    // 各機能ブロック（クラスタ）ごとに独立して美しい階層レイアウトを実行
    for (final clusterName in clusterOrder) {
      final blockNodes = clusterMap[clusterName] ?? [];
      if (blockNodes.isEmpty) continue;

      final blockIds = blockNodes.map((p) => p.id).toSet();
      final blockOut = <String, Set<String>>{};
      final blockIn = <String, Set<String>>{};

      for (final id in blockIds) {
        blockOut[id] = (outEdges[id] ?? {}).where(blockIds.contains).toSet();
        blockIn[id] = (inEdges[id] ?? {}).where(blockIds.contains).toSet();
      }

      // 2. クラスタ内DAG構築
      final dagOut = <String, Set<String>>{for (final id in blockIds) id: {}};
      final dagIn = <String, Set<String>>{for (final id in blockIds) id: {}};
      final dfsState = <String, int>{};

      void dfs(String u) {
        dfsState[u] = 1;
        for (final v in blockOut[u] ?? <String>{}) {
          if (dfsState[v] == 1) continue;
          dagOut[u]?.add(v);
          dagIn[v]?.add(u);
          if (dfsState[v] == null || dfsState[v] == 0) {
            dfs(v);
          }
        }
        dfsState[u] = 2;
      }

      final roots = blockNodes.where((p) => (blockIn[p.id] ?? {}).isEmpty).map((p) => p.id).toList();
      if (roots.isEmpty) {
        final bestRoot = blockNodes.reduce((a, b) => (blockOut[a.id]?.length ?? 0) >= (blockOut[b.id]?.length ?? 0) ? a : b);
        roots.add(bestRoot.id);
      }

      for (final r in roots) {
        if (dfsState[r] == null || dfsState[r] == 0) dfs(r);
      }
      for (final p in blockNodes) {
        if (dfsState[p.id] == null || dfsState[p.id] == 0) dfs(p.id);
      }

      // 3. レイヤー（X列）割り当て (Longest Path + Slack Min-Cost)
      final minLayerMap = <String, int>{};
      for (final r in roots) {
        minLayerMap[r] = 0;
      }

      bool changed = true;
      int iter = 0;
      while (changed && iter < 30) {
        changed = false;
        iter++;
        for (final id in blockIds) {
          final parents = dagIn[id] ?? {};
          if (parents.isNotEmpty) {
            int maxP = -1;
            for (final pid in parents) {
              final pl = minLayerMap[pid];
              if (pl != null && pl > maxP) maxP = pl;
            }
            final newL = math.max(0, maxP + 1);
            if (minLayerMap[id] != newL) {
              minLayerMap[id] = newL;
              changed = true;
            }
          }
        }
      }

      for (final id in blockIds) {
        minLayerMap.putIfAbsent(id, () => 0);
      }

      int maxBlockLayer = 0;
      for (final l in minLayerMap.values) {
        if (l > maxBlockLayer) maxBlockLayer = l;
      }

      final maxLayerMap = <String, int>{};
      for (final id in blockIds) {
        final children = dagOut[id] ?? {};
        if (children.isEmpty) {
          maxLayerMap[id] = minLayerMap[id] ?? maxBlockLayer;
        }
      }

      bool maxChanged = true;
      int maxIter = 0;
      while (maxChanged && maxIter < 30) {
        maxChanged = false;
        maxIter++;
        for (final id in blockIds) {
          final children = dagOut[id] ?? {};
          if (children.isNotEmpty) {
            int minC = 999;
            for (final cid in children) {
              final cl = maxLayerMap[cid];
              if (cl != null && cl < minC) minC = cl;
            }
            if (minC < 999) {
              final newL = math.max(minLayerMap[id] ?? 0, minC - 1);
              if (maxLayerMap[id] != newL) {
                maxLayerMap[id] = newL;
                maxChanged = true;
              }
            }
          }
        }
      }

      for (final id in blockIds) {
        maxLayerMap.putIfAbsent(id, () => minLayerMap[id] ?? 0);
      }

      final layerMap = <String, int>{};
      for (final id in blockIds) {
        final minL = minLayerMap[id] ?? 0;
        final maxL = maxLayerMap[id] ?? minL;

        if (minL == maxL) {
          layerMap[id] = minL;
          continue;
        }

        int bestL = minL;
        double minCost = double.infinity;
        final parents = dagIn[id] ?? {};
        final children = dagOut[id] ?? {};

        for (int candidate = minL; candidate <= maxL; candidate++) {
          double cost = 0.0;
          for (final pid in parents) {
            final pL = minLayerMap[pid] ?? 0;
            cost += (candidate - pL).abs();
          }
          for (final cid in children) {
            final cL = maxLayerMap[cid] ?? candidate;
            cost += (cL - candidate).abs();
          }

          if (cost < minCost) {
            minCost = cost;
            bestL = candidate;
          }
        }
        layerMap[id] = bestL;
      }

      // 詳細ベース名（例: '赤3_T', '赤3_F'）の同列揃え
      final baseGroups = <String, List<String>>{};
      for (final id in blockIds) {
        final base = detailedBaseMap[id] ?? '';
        if (base.isNotEmpty) {
          baseGroups.putIfAbsent(base, () => []).add(id);
        }
      }

      for (final group in baseGroups.values) {
        if (group.length > 1) {
          final layerCounts = <int, int>{};
          for (final id in group) {
            final l = layerMap[id] ?? 0;
            layerCounts[l] = (layerCounts[l] ?? 0) + 1;
          }
          final commonLayer = layerCounts.entries.reduce((a, b) => a.value >= b.value ? a : b).key;

          for (final id in group) {
            final minL = minLayerMap[id] ?? 0;
            final maxL = maxLayerMap[id] ?? minL;
            if (commonLayer >= minL && commonLayer <= maxL) {
              layerMap[id] = commonLayer;
            }
          }
        }
      }

      final layers = <int, List<PartItem>>{};
      for (final p in blockNodes) {
        final l = layerMap[p.id] ?? 0;
        layers.putIfAbsent(l, () => []).add(p);
      }

      final sortedLayerKeys = layers.keys.toList()..sort();

      // 余白計算
      double getAdaptiveSpacing(PartItem upper, PartItem lower) {
        final baseUpper = detailedBaseMap[upper.id] ?? '';
        final baseLower = detailedBaseMap[lower.id] ?? '';
        if (baseUpper.isNotEmpty && baseUpper == baseLower) {
          return 24.0;
        }
        return 36.0;
      }

      // 4. 重心法（Barycenter）によるレイヤー内順序付け
      final layer0 = layers[sortedLayerKeys.first] ?? [];
      layer0.sort((a, b) {
        final baseA = detailedBaseMap[a.id] ?? '';
        final baseB = detailedBaseMap[b.id] ?? '';
        final cmp = baseA.compareTo(baseB);
        if (cmp != 0) return cmp;
        return a.partName.compareTo(b.partName);
      });

      for (int sweep = 0; sweep < 6; sweep++) {
        // Forward Sweep
        for (int i = 1; i < sortedLayerKeys.length; i++) {
          final prevKey = sortedLayerKeys[i - 1];
          final curKey = sortedLayerKeys[i];
          final prevNodes = layers[prevKey] ?? [];
          final curNodes = layers[curKey] ?? [];

          final prevIndexMap = {for (int idx = 0; idx < prevNodes.length; idx++) prevNodes[idx].id: idx.toDouble()};

          final barycenters = <String, double>{};
          for (final node in curNodes) {
            final parents = blockIn[node.id] ?? {};
            if (parents.isNotEmpty) {
              double sumIdx = 0.0;
              int count = 0;
              for (final pid in parents) {
                final pIdx = prevIndexMap[pid];
                if (pIdx != null) {
                  sumIdx += pIdx;
                  count++;
                }
              }
              barycenters[node.id] = count > 0 ? (sumIdx / count) : 999.0;
            } else {
              barycenters[node.id] = 999.0;
            }
          }

          curNodes.sort((a, b) {
            final ba = barycenters[a.id] ?? 999.0;
            final bb = barycenters[b.id] ?? 999.0;
            if ((ba - bb).abs() > 0.01) return ba.compareTo(bb);
            final baseA = detailedBaseMap[a.id] ?? '';
            final baseB = detailedBaseMap[b.id] ?? '';
            if (baseA.isNotEmpty && baseA == baseB) return a.partName.compareTo(b.partName);
            return a.partName.compareTo(b.partName);
          });
        }

        // Backward Sweep
        for (int i = sortedLayerKeys.length - 2; i >= 0; i--) {
          final nextKey = sortedLayerKeys[i + 1];
          final curKey = sortedLayerKeys[i];
          final nextNodes = layers[nextKey] ?? [];
          final curNodes = layers[curKey] ?? [];

          final nextIndexMap = {for (int idx = 0; idx < nextNodes.length; idx++) nextNodes[idx].id: idx.toDouble()};

          final barycenters = <String, double>{};
          for (final node in curNodes) {
            final children = blockOut[node.id] ?? {};
            if (children.isNotEmpty) {
              double sumIdx = 0.0;
              int count = 0;
              for (final cid in children) {
                final cIdx = nextIndexMap[cid];
                if (cIdx != null) {
                  sumIdx += cIdx;
                  count++;
                }
              }
              barycenters[node.id] = count > 0 ? (sumIdx / count) : 999.0;
            } else {
              barycenters[node.id] = 999.0;
            }
          }

          curNodes.sort((a, b) {
            final ba = barycenters[a.id] ?? 999.0;
            final bb = barycenters[b.id] ?? 999.0;
            if ((ba - bb).abs() > 0.01) return ba.compareTo(bb);
            final baseA = detailedBaseMap[a.id] ?? '';
            final baseB = detailedBaseMap[b.id] ?? '';
            if (baseA.isNotEmpty && baseA == baseB) return a.partName.compareTo(b.partName);
            return a.partName.compareTo(b.partName);
          });
        }
      }

      // 5. 幾何学的Y座標割り当て
      final nodeYPositions = <String, double>{};

      double curY0 = 0.0;
      for (int idx = 0; idx < layer0.length; idx++) {
        final node = layer0[idx];
        nodeYPositions[node.id] = curY0;
        final h = SimNodeMetrics.getNodeHeight(node);
        final sp = (idx < layer0.length - 1) ? getAdaptiveSpacing(node, layer0[idx + 1]) : minNodeSpacingY;
        curY0 += h + sp;
      }

      for (int i = 1; i < sortedLayerKeys.length; i++) {
        final curKey = sortedLayerKeys[i];
        final currentNodes = layers[curKey] ?? [];
        if (currentNodes.isEmpty) continue;

        final idealYList = <double>[];
        for (final node in currentNodes) {
          final parents = blockIn[node.id] ?? {};
          if (parents.isNotEmpty) {
            double sumParentCenterY = 0.0;
            int count = 0;
            for (final pid in parents) {
              final py = nodeYPositions[pid];
              final pPart = partMap[pid];
              if (py != null && pPart != null) {
                final parentCenter = py + SimNodeMetrics.getNodeHeight(pPart) / 2.0;
                sumParentCenterY += parentCenter;
                count++;
              }
            }
            if (count > 0) {
              final avgCenter = sumParentCenterY / count;
              idealYList.add(avgCenter - SimNodeMetrics.getNodeHeight(node) / 2.0);
            } else {
              idealYList.add(0.0);
            }
          } else {
            idealYList.add(0.0);
          }
        }

        final placedY = List<double>.filled(currentNodes.length, 0.0);
        placedY[0] = idealYList[0];

        for (int j = 1; j < currentNodes.length; j++) {
          final prevNode = currentNodes[j - 1];
          final curNode = currentNodes[j];
          final minAllowed = placedY[j - 1] + SimNodeMetrics.getNodeHeight(prevNode) + getAdaptiveSpacing(prevNode, curNode);
          placedY[j] = math.max(idealYList[j], minAllowed);
        }

        double sumIdeal = 0.0;
        double sumPlaced = 0.0;
        for (int j = 0; j < currentNodes.length; j++) {
          sumIdeal += idealYList[j];
          sumPlaced += placedY[j];
        }
        final shift = (sumIdeal / currentNodes.length) - (sumPlaced / currentNodes.length);

        for (int j = 0; j < currentNodes.length; j++) {
          nodeYPositions[currentNodes[j].id] = placedY[j] + shift;
        }
      }

      // 6. 直列チェーン（パイプライン）の水平アライメント
      for (final p in blockNodes) {
        final outList = (blockOut[p.id] ?? {}).toList();
        if (outList.length == 1) {
          final targetId = outList.first;
          final inList = (blockIn[targetId] ?? {}).toList();
          if (inList.length == 1) {
            final parentY = nodeYPositions[p.id];
            final childY = nodeYPositions[targetId];
            final targetPart = partMap[targetId];

            if (parentY != null && childY != null && targetPart != null) {
              final targetLayer = layerMap[targetId] ?? 0;
              final targetLayerNodes = layers[targetLayer] ?? [];
              final idx = targetLayerNodes.indexWhere((n) => n.id == targetId);

              if (idx != -1) {
                final idealHorizontalY = parentY + (SimNodeMetrics.getNodeHeight(p) / 2.0) - (SimNodeMetrics.getNodeHeight(targetPart) / 2.0);

                double minY = -double.infinity;
                double maxY = double.infinity;

                if (idx > 0) {
                  final prevNode = targetLayerNodes[idx - 1];
                  final prevY = nodeYPositions[prevNode.id] ?? 0.0;
                  minY = prevY + SimNodeMetrics.getNodeHeight(prevNode) + getAdaptiveSpacing(prevNode, targetPart);
                }
                if (idx < targetLayerNodes.length - 1) {
                  final nextNode = targetLayerNodes[idx + 1];
                  final nextY = nodeYPositions[nextNode.id] ?? 0.0;
                  maxY = nextY - SimNodeMetrics.getNodeHeight(targetPart) - getAdaptiveSpacing(targetPart, nextNode);
                }

                if (idealHorizontalY >= minY && idealHorizontalY <= maxY) {
                  nodeYPositions[targetId] = idealHorizontalY;
                }
              }
            }
          }
        }
      }

      // 7. クラスタ内の座標を確定
      double blockMinY = double.infinity;
      double blockMaxY = -double.infinity;
      for (final p in blockNodes) {
        final y = nodeYPositions[p.id] ?? 0.0;
        final h = SimNodeMetrics.getNodeHeight(p);
        if (y < blockMinY) blockMinY = y;
        if (y + h > blockMaxY) blockMaxY = y + h;
      }
      if (blockMinY == double.infinity) blockMinY = 0.0;

      // 上流ブロックからの入力エッジに基づく blockStartX の決定
      double blockStartX = startX;
      int maxUpstreamLayer = -1;
      for (final p in blockNodes) {
        for (final upstreamId in inEdges[p.id] ?? {}) {
          final placedUpstream = updatedParts.where((u) => u.id == upstreamId);
          if (placedUpstream.isNotEmpty) {
            final upX = placedUpstream.first.x;
            final upLayer = ((upX - startX) / columnSpacing).round();
            if (upLayer > maxUpstreamLayer) {
              maxUpstreamLayer = upLayer;
            }
          }
        }
      }

      if (maxUpstreamLayer >= 0) {
        blockStartX = startX + ((maxUpstreamLayer + 1) * columnSpacing);
      }

      for (final p in blockNodes) {
        final layerIdx = layerMap[p.id] ?? 0;
        final finalX = blockStartX + (layerIdx * columnSpacing);
        final rawY = nodeYPositions[p.id] ?? 0.0;
        final finalY = currentBlockTopY + (rawY - blockMinY);

        updatedParts.add(p.copyWith(x: finalX, y: finalY));
      }

      final blockHeight = (blockMaxY > blockMinY) ? (blockMaxY - blockMinY) : 200.0;
      currentBlockTopY += blockHeight + clusterSpacingY;
    }

    // 8. 全体の最小X、最小Yを (120, 120) に合わせて正規化
    double globalMinX = double.infinity;
    double globalMinY = double.infinity;
    for (final p in updatedParts) {
      if (p.x < globalMinX) globalMinX = p.x;
      if (p.y < globalMinY) globalMinY = p.y;
    }

    final offsetX = startX - (globalMinX == double.infinity ? startX : globalMinX);
    final offsetY = startY - (globalMinY == double.infinity ? startY : globalMinY);

    return updatedParts.map((p) => p.copyWith(x: p.x + offsetX, y: p.y + offsetY)).toList();
  }
}
