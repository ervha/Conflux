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
            undirectedAdj[rId]?.add(rId);
          }
        }
      }
    }

    // 1. 連結成分（独立した回路の島）に分割
    final visited = <String>{};
    final components = <List<PartItem>>[];

    for (final p in parts) {
      if (!visited.contains(p.id)) {
        final comp = <PartItem>[];
        final queue = <String>[p.id];
        visited.add(p.id);

        while (queue.isNotEmpty) {
          final curId = queue.removeAt(0);
          final curPart = partMap[curId];
          if (curPart != null) comp.add(curPart);

          for (final neighbor in undirectedAdj[curId] ?? <String>{}) {
            if (!visited.contains(neighbor)) {
              visited.add(neighbor);
              queue.add(neighbor);
            }
          }
        }
        components.add(comp);
      }
    }

    // 各成分を優先度順にソート（入力元がありパーツ数が多い主要回路を優先）
    components.sort((a, b) {
      final aHasInput = a.any((p) => (inEdges[p.id] ?? {}).isEmpty && (outEdges[p.id] ?? {}).isNotEmpty);
      final bHasInput = b.any((p) => (inEdges[p.id] ?? {}).isEmpty && (outEdges[p.id] ?? {}).isNotEmpty);
      if (aHasInput != bHasInput) return aHasInput ? -1 : 1;
      return b.length.compareTo(a.length);
    });

    final updatedParts = <PartItem>[];
    const double startX = 120.0;
    const double startY = 120.0;
    const double columnSpacing = SimNodeMetrics.nodeWidth + 110.0; // 400px
    const double minNodeSpacingY = 28.0;
    const double componentSpacingY = 64.0;

    double currentComponentTopY = startY;

    // プレフィックス / ベース名抽出関数（'赤3_F' -> '赤3', '青1_T' -> '青1'）
    String extractBaseName(String name) {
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

    final partBaseNameMap = {for (final p in parts) p.id: extractBaseName(p.partName)};

    for (final comp in components) {
      if (comp.isEmpty) continue;

      if (comp.length == 1 && (outEdges[comp.first.id] ?? {}).isEmpty && (inEdges[comp.first.id] ?? {}).isEmpty) {
        final node = comp.first;
        updatedParts.add(node.copyWith(x: startX, y: currentComponentTopY));
        currentComponentTopY += SimNodeMetrics.getNodeHeight(node) + minNodeSpacingY;
        continue;
      }

      final compIds = comp.map((p) => p.id).toSet();
      final compOut = <String, Set<String>>{};
      final compIn = <String, Set<String>>{};

      for (final id in compIds) {
        compOut[id] = (outEdges[id] ?? {}).where(compIds.contains).toSet();
        compIn[id] = (inEdges[id] ?? {}).where(compIds.contains).toSet();
      }

      // 2. サイクル検出とDAG化（フィードバックエッジ除去）
      final dagOut = <String, Set<String>>{for (final id in compIds) id: {}};
      final dagIn = <String, Set<String>>{for (final id in compIds) id: {}};
      final dfsState = <String, int>{}; // 0: unvisited, 1: visiting, 2: visited

      void dfs(String u) {
        dfsState[u] = 1;
        for (final v in compOut[u] ?? <String>{}) {
          if (dfsState[v] == 1) {
            continue; // バックエッジ
          }
          dagOut[u]?.add(v);
          dagIn[v]?.add(u);
          if (dfsState[v] == null || dfsState[v] == 0) {
            dfs(v);
          }
        }
        dfsState[u] = 2;
      }

      final compRoots = comp.where((p) => (compIn[p.id] ?? {}).isEmpty).map((p) => p.id).toList();
      if (compRoots.isEmpty) {
        final bestRoot = comp.reduce((a, b) => (compOut[a.id]?.length ?? 0) >= (compOut[b.id]?.length ?? 0) ? a : b);
        compRoots.add(bestRoot.id);
      }

      for (final r in compRoots) {
        if (dfsState[r] == null || dfsState[r] == 0) {
          dfs(r);
        }
      }
      for (final p in comp) {
        if (dfsState[p.id] == null || dfsState[p.id] == 0) {
          dfs(p.id);
        }
      }

      // 3. レイヤー（X列）割り当て（ASAP + ALAP スラック最適化）
      final minLayerMap = <String, int>{};
      for (final r in compRoots) {
        minLayerMap[r] = 0;
      }

      bool layerChanged = true;
      int iter = 0;
      while (layerChanged && iter < 30) {
        layerChanged = false;
        iter++;
        for (final id in compIds) {
          final parents = dagIn[id] ?? {};
          if (parents.isNotEmpty) {
            int maxPLayer = -1;
            for (final pid in parents) {
              final pl = minLayerMap[pid];
              if (pl != null && pl > maxPLayer) {
                maxPLayer = pl;
              }
            }
            final newL = math.max(0, maxPLayer + 1);
            if (minLayerMap[id] != newL) {
              minLayerMap[id] = newL;
              layerChanged = true;
            }
          }
        }
      }

      for (final id in compIds) {
        minLayerMap.putIfAbsent(id, () => 0);
      }

      int maxGraphLayer = 0;
      for (final l in minLayerMap.values) {
        if (l > maxGraphLayer) maxGraphLayer = l;
      }

      final maxLayerMap = <String, int>{};
      for (final id in compIds) {
        final children = dagOut[id] ?? {};
        if (children.isEmpty) {
          maxLayerMap[id] = minLayerMap[id] ?? maxGraphLayer;
        }
      }

      bool maxLayerChanged = true;
      int maxIter = 0;
      while (maxLayerChanged && maxIter < 30) {
        maxLayerChanged = false;
        maxIter++;
        for (final id in compIds) {
          final children = dagOut[id] ?? {};
          if (children.isNotEmpty) {
            int minCLayer = 999;
            for (final cid in children) {
              final cl = maxLayerMap[cid];
              if (cl != null && cl < minCLayer) {
                minCLayer = cl;
              }
            }
            if (minCLayer < 999) {
              final newL = math.max(minLayerMap[id] ?? 0, minCLayer - 1);
              if (maxLayerMap[id] != newL) {
                maxLayerMap[id] = newL;
                maxLayerChanged = true;
              }
            }
          }
        }
      }

      for (final id in compIds) {
        maxLayerMap.putIfAbsent(id, () => minLayerMap[id] ?? 0);
      }

      // エッジ長最小化＆右シフト
      final layerMap = <String, int>{};
      for (final id in compIds) {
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
            cost += (candidate - pL).abs() * 1.5;
          }
          for (final cid in children) {
            final cL = maxLayerMap[cid] ?? candidate;
            cost += (cL - candidate).abs() * 1.5;
          }

          if (parents.isEmpty && children.isNotEmpty) {
            cost -= candidate * 0.8;
          }

          if (cost < minCost) {
            minCost = cost;
            bestL = candidate;
          } else if (cost == minCost) {
            bestL = candidate;
          }
        }
        layerMap[id] = bestL;
      }

      // 同一ベース名グループのレイヤー揃え
      final compBaseGroups = <String, List<String>>{};
      for (final id in compIds) {
        final base = partBaseNameMap[id] ?? '';
        if (base.isNotEmpty) {
          compBaseGroups.putIfAbsent(base, () => []).add(id);
        }
      }

      for (final group in compBaseGroups.values) {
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
      for (final p in comp) {
        final l = layerMap[p.id] ?? 0;
        layers.putIfAbsent(l, () => []).add(p);
      }

      final sortedLayerKeys = layers.keys.toList()..sort();

      // 4. アダプティブスペーシング計算
      double getAdaptiveVerticalSpacing(PartItem upper, PartItem lower) {
        final baseUpper = partBaseNameMap[upper.id] ?? '';
        final baseLower = partBaseNameMap[lower.id] ?? '';

        // 同一ベース名グループ（'赤3_T' と '赤3_F'）: 24px（超コンパクト）
        if (baseUpper.isNotEmpty && baseUpper == baseLower) {
          return 24.0;
        }

        // 異なるグループ境界: 48px
        if (baseUpper.isNotEmpty && baseLower.isNotEmpty && baseUpper != baseLower) {
          return 48.0;
        }

        final upperFanOut = (compOut[upper.id] ?? {}).length;
        final lowerFanIn = (compIn[lower.id] ?? {}).length;
        if (upperFanOut >= 2 || lowerFanIn >= 2) {
          return 38.0;
        }

        return 32.0;
      }

      // 5. 【新機軸】メインストリーム・直列チェーン（Trunk / Pipeline）の特定と水平アライメント
      // 直列チェーン（1対1で繋がる主要フロー）をグループ化して、Y座標を1直線にロックする
      final chainPartners = <String, String>{}; // node -> nextNode in direct trunk
      for (final id in compIds) {
        final outList = (compOut[id] ?? {}).toList();
        if (outList.length == 1) {
          final targetId = outList.first;
          final inList = (compIn[targetId] ?? {}).toList();
          // 送信元が1つ、受信先も1つの完全な1対1直列接続
          if (inList.length == 1 && (layerMap[targetId] ?? 0) > (layerMap[id] ?? 0)) {
            chainPartners[id] = targetId;
          }
        }
      }

      // 6. 階層型反復重心配置 (Multi-Pass Barycenter with Horizontal Alignment Anchor)
      final nodeYPositions = <String, double>{};

      // Layer 0 の初期配置
      final layer0Nodes = layers[sortedLayerKeys.first] ?? [];
      layer0Nodes.sort((a, b) {
        final baseA = partBaseNameMap[a.id] ?? '';
        final baseB = partBaseNameMap[b.id] ?? '';
        final baseCmp = baseA.compareTo(baseB);
        if (baseCmp != 0) return baseCmp;
        return a.partName.compareTo(b.partName);
      });

      double initY = 0.0;
      for (int idx = 0; idx < layer0Nodes.length; idx++) {
        final node = layer0Nodes[idx];
        nodeYPositions[node.id] = initY;
        final nodeH = SimNodeMetrics.getNodeHeight(node);
        final spacing = (idx < layer0Nodes.length - 1)
            ? getAdaptiveVerticalSpacing(node, layer0Nodes[idx + 1])
            : minNodeSpacingY;
        initY += nodeH + spacing;
      }

      // 8回のフォワード/バックワードスウィープで幾何学的重心と直線性の一致を収束
      for (int sweep = 0; sweep < 8; sweep++) {
        // Forward Sweep (左 -> 右)
        for (int i = 1; i < sortedLayerKeys.length; i++) {
          final lKey = sortedLayerKeys[i];
          final currentNodes = layers[lKey] ?? [];

          final targetYMap = <String, double>{};
          for (final node in currentNodes) {
            final nodeBase = partBaseNameMap[node.id] ?? '';
            final parents = compIn[node.id] ?? {};

            if (parents.isNotEmpty) {
              double sumIdealY = 0.0;
              double totalWeight = 0.0;
              for (final pid in parents) {
                final parentY = nodeYPositions[pid];
                final parentPart = partMap[pid];
                if (parentY != null && parentPart != null) {
                  final parentBase = partBaseNameMap[pid] ?? '';
                  double weight = 1.0;
                  if (nodeBase.isNotEmpty && nodeBase == parentBase) {
                    weight = 3.0; // 同名親和性
                  }
                  if (chainPartners[pid] == node.id) {
                    weight = 5.0; // 直列チェーンは最優先で水平に揃える
                  }

                  final parentCenterY = parentY + SimNodeMetrics.getNodeHeight(parentPart) / 2.0;
                  final idealY = parentCenterY - (SimNodeMetrics.getNodeHeight(node) / 2.0);
                  sumIdealY += idealY * weight;
                  totalWeight += weight;
                }
              }
              targetYMap[node.id] = totalWeight > 0 ? (sumIdealY / totalWeight) : (nodeYPositions[node.id] ?? 0.0);
            } else {
              targetYMap[node.id] = nodeYPositions[node.id] ?? 0.0;
            }
          }

          // 同一レイヤー内の同名グループ平均化
          final layerBaseGroups = <String, List<PartItem>>{};
          for (final node in currentNodes) {
            final base = partBaseNameMap[node.id] ?? '';
            if (base.isNotEmpty) {
              layerBaseGroups.putIfAbsent(base, () => []).add(node);
            }
          }

          for (final group in layerBaseGroups.values) {
            if (group.length > 1) {
              double groupMeanY = 0.0;
              for (final n in group) {
                groupMeanY += targetYMap[n.id] ?? 0.0;
              }
              groupMeanY /= group.length;

              for (final n in group) {
                final currentTarget = targetYMap[n.id] ?? 0.0;
                targetYMap[n.id] = (currentTarget * 0.5) + (groupMeanY * 0.5);
              }
            }
          }

          // ソート
          currentNodes.sort((a, b) {
            final ya = targetYMap[a.id] ?? 0.0;
            final yb = targetYMap[b.id] ?? 0.0;
            final baseA = partBaseNameMap[a.id] ?? '';
            final baseB = partBaseNameMap[b.id] ?? '';

            if ((ya - yb).abs() < 50.0 && baseA.isNotEmpty && baseA == baseB) {
              return a.partName.compareTo(b.partName);
            }
            return ya.compareTo(yb);
          });

          // Y座標割り当て（目標Yを中心に均等展開）
          _assignLayerYPositions(currentNodes, targetYMap, nodeYPositions, getAdaptiveVerticalSpacing);
        }

        // Backward Sweep (右 -> 左)
        for (int i = sortedLayerKeys.length - 2; i >= 0; i--) {
          final lKey = sortedLayerKeys[i];
          final currentNodes = layers[lKey] ?? [];

          final targetYMap = <String, double>{};
          for (final node in currentNodes) {
            final nodeBase = partBaseNameMap[node.id] ?? '';
            final children = compOut[node.id] ?? {};

            if (children.isNotEmpty) {
              double sumIdealY = 0.0;
              double totalWeight = 0.0;
              for (final cid in children) {
                final childY = nodeYPositions[cid];
                final childPart = partMap[cid];
                if (childY != null && childPart != null) {
                  final childBase = partBaseNameMap[cid] ?? '';
                  double weight = 1.0;
                  if (nodeBase.isNotEmpty && nodeBase == childBase) {
                    weight = 3.0;
                  }
                  if (chainPartners[node.id] == cid) {
                    weight = 5.0; // 直列チェーン水平ロック
                  }

                  final childCenterY = childY + SimNodeMetrics.getNodeHeight(childPart) / 2.0;
                  final idealY = childCenterY - (SimNodeMetrics.getNodeHeight(node) / 2.0);
                  sumIdealY += idealY * weight;
                  totalWeight += weight;
                }
              }
              targetYMap[node.id] = totalWeight > 0 ? (sumIdealY / totalWeight) : (nodeYPositions[node.id] ?? 0.0);
            } else {
              targetYMap[node.id] = nodeYPositions[node.id] ?? 0.0;
            }
          }

          final layerBaseGroups = <String, List<PartItem>>{};
          for (final node in currentNodes) {
            final base = partBaseNameMap[node.id] ?? '';
            if (base.isNotEmpty) {
              layerBaseGroups.putIfAbsent(base, () => []).add(node);
            }
          }

          for (final group in layerBaseGroups.values) {
            if (group.length > 1) {
              double groupMeanY = 0.0;
              for (final n in group) {
                groupMeanY += targetYMap[n.id] ?? 0.0;
              }
              groupMeanY /= group.length;

              for (final n in group) {
                final currentTarget = targetYMap[n.id] ?? 0.0;
                targetYMap[n.id] = (currentTarget * 0.5) + (groupMeanY * 0.5);
              }
            }
          }

          currentNodes.sort((a, b) {
            final ya = targetYMap[a.id] ?? 0.0;
            final yb = targetYMap[b.id] ?? 0.0;
            final baseA = partBaseNameMap[a.id] ?? '';
            final baseB = partBaseNameMap[b.id] ?? '';

            if ((ya - yb).abs() < 50.0 && baseA.isNotEmpty && baseA == baseB) {
              return a.partName.compareTo(b.partName);
            }
            return ya.compareTo(yb);
          });

          _assignLayerYPositions(currentNodes, targetYMap, nodeYPositions, getAdaptiveVerticalSpacing);
        }
      }

      // 7. 【新機軸】垂直方向の全体圧縮＆中心引き締め（Vertical Global Compaction）
      // グラフ全体が上下に広がりすぎないよう、回路全体の中心Yへ均等に引き締める
      double sumAllY = 0.0;
      int countAll = 0;
      for (final p in comp) {
        final y = nodeYPositions[p.id];
        if (y != null) {
          sumAllY += y;
          countAll++;
        }
      }
      final globalCenterY = countAll > 0 ? (sumAllY / countAll) : 0.0;

      for (final lKey in sortedLayerKeys) {
        final currentNodes = layers[lKey] ?? [];
        if (currentNodes.isEmpty) continue;

        // レイヤーごとの重心を globalCenterY に適度に引き寄せる
        double layerSumY = 0.0;
        for (final n in currentNodes) {
          layerSumY += nodeYPositions[n.id] ?? 0.0;
        }
        final layerCenterY = layerSumY / currentNodes.length;
        final shiftDelta = (globalCenterY - layerCenterY) * 0.25;

        for (final n in currentNodes) {
          nodeYPositions[n.id] = (nodeYPositions[n.id] ?? 0.0) + shiftDelta;
        }
      }

      // 8. 最終端子アンカーベース交差削減（2-Opt Local Search）
      int countCrossingsBetweenLayers(List<PartItem> leftNodes, List<PartItem> rightNodes) {
        final edges = <_LayoutEdge>[];
        for (final src in leftNodes) {
          final srcY = nodeYPositions[src.id] ?? 0.0;
          for (int sIdx = 0; sIdx < src.connects.length; sIdx++) {
            final sConn = src.connects[sIdx];
            if (!sConn.isSend || sConn.channelInt <= 0) continue;
            final ch = sConn.channelInt;

            for (final dst in rightNodes) {
              final dstY = nodeYPositions[dst.id] ?? 0.0;
              for (int rIdx = 0; rIdx < dst.connects.length; rIdx++) {
                final rConn = dst.connects[rIdx];
                if (rConn.isSend || rConn.channelInt != ch) continue;

                final y1 = srcY + SimNodeMetrics.getRelativeAnchorY(src, sIdx);
                final y2 = dstY + SimNodeMetrics.getRelativeAnchorY(dst, rIdx);
                edges.add(_LayoutEdge(y1, y2));
              }
            }
          }
        }

        int crossings = 0;
        for (int i = 0; i < edges.length; i++) {
          for (int j = i + 1; j < edges.length; j++) {
            final e1 = edges[i];
            final e2 = edges[j];
            if ((e1.y1 - e2.y1) * (e1.y2 - e2.y2) < 0) {
              crossings++;
            }
          }
        }
        return crossings;
      }

      for (int optPass = 0; optPass < 4; optPass++) {
        bool improved = false;
        for (int i = 0; i < sortedLayerKeys.length; i++) {
          final lKey = sortedLayerKeys[i];
          final currentNodes = layers[lKey] ?? [];
          if (currentNodes.length < 2) continue;

          final prevNodes = (i > 0) ? (layers[sortedLayerKeys[i - 1]] ?? []) : <PartItem>[];
          final nextNodes = (i < sortedLayerKeys.length - 1) ? (layers[sortedLayerKeys[i + 1]] ?? []) : <PartItem>[];

          for (int j = 0; j < currentNodes.length - 1; j++) {
            final currentCrossings = (prevNodes.isNotEmpty ? countCrossingsBetweenLayers(prevNodes, currentNodes) : 0) +
                (nextNodes.isNotEmpty ? countCrossingsBetweenLayers(currentNodes, nextNodes) : 0);

            final nodeA = currentNodes[j];
            final nodeB = currentNodes[j + 1];
            currentNodes[j] = nodeB;
            currentNodes[j + 1] = nodeA;

            final tempYPositions = Map<String, double>.from(nodeYPositions);
            final targetMap = {for (final n in currentNodes) n.id: nodeYPositions[n.id] ?? 0.0};
            _assignLayerYPositions(currentNodes, targetMap, nodeYPositions, getAdaptiveVerticalSpacing);

            final swappedCrossings = (prevNodes.isNotEmpty ? countCrossingsBetweenLayers(prevNodes, currentNodes) : 0) +
                (nextNodes.isNotEmpty ? countCrossingsBetweenLayers(currentNodes, nextNodes) : 0);

            if (swappedCrossings < currentCrossings) {
              improved = true;
            } else {
              currentNodes[j] = nodeA;
              currentNodes[j + 1] = nodeB;
              nodeYPositions.clear();
              nodeYPositions.addAll(tempYPositions);
            }
          }
        }
        if (!improved) break;
      }

      // 9. サブグラフの配置
      double compMinY = double.infinity;
      double compMaxY = -double.infinity;
      for (final p in comp) {
        final y = nodeYPositions[p.id] ?? 0.0;
        final h = SimNodeMetrics.getNodeHeight(p);
        if (y < compMinY) compMinY = y;
        if (y + h > compMaxY) compMaxY = y + h;
      }
      if (compMinY == double.infinity) compMinY = 0.0;

      for (final p in comp) {
        final layerIdx = layerMap[p.id] ?? 0;
        final finalX = startX + (layerIdx * columnSpacing);
        final rawY = nodeYPositions[p.id] ?? 0.0;
        final finalY = currentComponentTopY + (rawY - compMinY);

        updatedParts.add(p.copyWith(x: finalX, y: finalY));
      }

      final compTotalHeight = (compMaxY > compMinY) ? (compMaxY - compMinY) : 200.0;
      currentComponentTopY += compTotalHeight + componentSpacingY;
    }

    // 10. 全体の最小X、最小Yを (120, 120) に合わせて最終正規化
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

  // レイヤー内のノード群のY座標を、目標Y座標（targetY）を尊重しつつ重なりなしで滑らかに割り当てるヘルパー
  static void _assignLayerYPositions(
    List<PartItem> nodes,
    Map<String, double> targetYMap,
    Map<String, double> nodeYPositions,
    double Function(PartItem, PartItem) getSpacing,
  ) {
    if (nodes.isEmpty) return;
    if (nodes.length == 1) {
      nodeYPositions[nodes.first.id] = targetYMap[nodes.first.id] ?? 0.0;
      return;
    }

    // 各ノードの理想中心位置を計算
    final rawYList = <double>[];
    for (final n in nodes) {
      rawYList.add(targetYMap[n.id] ?? 0.0);
    }

    // 上から下への前方パッキング
    final forwardY = List<double>.filled(nodes.length, 0.0);
    forwardY[0] = rawYList[0];
    for (int i = 1; i < nodes.length; i++) {
      final prevNode = nodes[i - 1];
      final curNode = nodes[i];
      final minAllowed = forwardY[i - 1] + SimNodeMetrics.getNodeHeight(prevNode) + getSpacing(prevNode, curNode);
      forwardY[i] = math.max(rawYList[i], minAllowed);
    }

    // 下から上への後方パッキング
    final backwardY = List<double>.filled(nodes.length, 0.0);
    backwardY[nodes.length - 1] = forwardY[nodes.length - 1];
    for (int i = nodes.length - 2; i >= 0; i--) {
      final curNode = nodes[i];
      final nextNode = nodes[i + 1];
      final maxAllowed = backwardY[i + 1] - SimNodeMetrics.getNodeHeight(curNode) - getSpacing(curNode, nextNode);
      backwardY[i] = math.min(forwardY[i], maxAllowed);
    }

    // 重心を尊重した中庸位置の採用
    for (int i = 0; i < nodes.length; i++) {
      nodeYPositions[nodes[i].id] = backwardY[i];
    }
  }
}

class _LayoutEdge {
  final double y1;
  final double y2;
  const _LayoutEdge(this.y1, this.y2);
}
