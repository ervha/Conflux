import 'dart:math' as math;
import '../../models/part_item.dart';
import '../constants/cube_constants.dart';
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

    // 1. 連結成分（独立した回路グラフ）に分割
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

    components.sort((a, b) {
      final aHasInput = a.any((p) => (inEdges[p.id] ?? {}).isEmpty && (outEdges[p.id] ?? {}).isNotEmpty);
      final bHasInput = b.any((p) => (inEdges[p.id] ?? {}).isEmpty && (outEdges[p.id] ?? {}).isNotEmpty);
      if (aHasInput != bHasInput) return aHasInput ? -1 : 1;
      return b.length.compareTo(a.length);
    });

    final updatedParts = <PartItem>[];
    const double startX = 120.0;
    const double startY = 120.0;
    const double columnSpacing = SimNodeMetrics.nodeWidth + 140.0; // 430px
    const double minNodeSpacingY = 32.0;
    const double componentSpacingY = 120.0;

    double currentComponentTopY = startY;

    // 名前類似度判定用ベース名抽出（'赤4_T' -> '赤4', '青1_切替' -> '青1'）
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

    // 大グループ名抽出（'赤4_T' -> '赤'）
    String extractGroupPrefix(String name) {
      final trimmed = name.trim();
      if (trimmed.isEmpty) return '';
      final prefixMatch = RegExp(r'^([赤青緑黄白黒紫橙桃金銀A-Za-z]+|[0-9]+[Ff階層]|STAGE|Stage|Gimmick|ギミック|タイマー|リセット|スイッチ|判定|扉|演出)').firstMatch(trimmed);
      if (prefixMatch != null && prefixMatch.group(1)!.isNotEmpty) {
        return prefixMatch.group(1)!;
      }
      return trimmed.length > 1 ? trimmed.substring(0, 1) : trimmed;
    }

    final partBaseNameMap = {for (final p in parts) p.id: extractBaseName(p.partName)};
    final partGroupPrefixMap = {for (final p in parts) p.id: extractGroupPrefix(p.partName)};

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

      // 2. サイクル検出とDAG化
      final dagOut = <String, Set<String>>{for (final id in compIds) id: {}};
      final dagIn = <String, Set<String>>{for (final id in compIds) id: {}};
      final dfsState = <String, int>{};

      void dfs(String u) {
        dfsState[u] = 1;
        for (final v in compOut[u] ?? <String>{}) {
          if (dfsState[v] == 1) continue;
          dagOut[u]?.add(v);
          dagIn[v]?.add(u);
          if (dfsState[v] == null || dfsState[v] == 0) dfs(v);
        }
        dfsState[u] = 2;
      }

    // ワイヤレスチャンネル（4箇所以上への一括同報、または一括リセット系）を特定
    final wirelessChannels = <int>{};
    for (final entry in channelReceivers.entries) {
      if (entry.value.length >= 4) {
        wirelessChannels.add(entry.key);
      }
    }
    for (final p in parts) {
      for (final c in p.receiveConnects) {
        if (c.channelInt > 0 &&
            (c.type == ConnectDefinitions.resetReceived ||
                c.type == ConnectDefinitions.timerReset ||
                c.type == ConnectDefinitions.resetCount ||
                c.type.contains('reset') ||
                c.label.contains('リセット'))) {
          wirelessChannels.add(c.channelInt);
        }
      }
    }

    // 通常の実線制御エッジ（ワイヤレス・リセットを除外した主回路エッジ）を計算
    final regularCompOut = <String, Set<String>>{for (final id in compIds) id: {}};
    for (final p in comp) {
      for (final c in p.sendConnects) {
        if (c.channelInt > 0 && !wirelessChannels.contains(c.channelInt)) {
          final receivers = (channelReceivers[c.channelInt] ?? []).where(compIds.contains);
          for (final rId in receivers) {
            if (rId != p.id) {
              regularCompOut[p.id]?.add(rId);
            }
          }
        }
      }
    }

    // 主起点（ルートノード）の特定: 通常制御エッジを持つ起点を最優先
    final compRoots = comp.where((p) => (compIn[p.id] ?? {}).isEmpty).map((p) => p.id).toList();
    if (compRoots.isEmpty) {
      final bestRoot = comp.reduce((a, b) => (regularCompOut[a.id]?.length ?? 0) >= (regularCompOut[b.id]?.length ?? 0) ? a : b);
      compRoots.add(bestRoot.id);
    }

    // 通常制御エッジ数が多い主ルート（開始スイッチ等）を先頭にソート（リセットボタン等のワイヤレス専用ノードは後順位）
    compRoots.sort((a, b) {
      final regA = regularCompOut[a]?.length ?? 0;
      final regB = regularCompOut[b]?.length ?? 0;
      if (regA != regB) return regB.compareTo(regA);

      final outA = compOut[a]?.length ?? 0;
      final outB = compOut[b]?.length ?? 0;
      return outB.compareTo(outA);
    });

      for (final r in compRoots) {
        if (dfsState[r] == null || dfsState[r] == 0) dfs(r);
      }
      for (final p in comp) {
        if (dfsState[p.id] == null || dfsState[p.id] == 0) dfs(p.id);
      }

      // 3. 普遍的エッジ長最小化レイヤー割り当て (Minimum Edge-Length Layering)
      // 3-1. ASAP (最速レイヤー)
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

      // 3-2. ALAP (最遅レイヤー)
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

      // 3-3. 普遍的エッジ長最小化: 接続相手の直前列に自然配置
      final layerMap = <String, int>{};
      for (final id in compIds) {
        final minL = minLayerMap[id] ?? 0;
        final maxL = maxLayerMap[id] ?? minL;

        if (minL == maxL) {
          layerMap[id] = minL;
          continue;
        }

        final parents = dagIn[id] ?? {};
        final children = dagOut[id] ?? {};

        // 親がなく子ノードがある入力系ノードは、送信先ノード群の直前列に自然に引き寄せる
        if (parents.isEmpty && children.isNotEmpty) {
          int minChildL = 999;
          for (final cid in children) {
            final cl = maxLayerMap[cid] ?? minLayerMap[cid] ?? 0;
            if (cl < minChildL) minChildL = cl;
          }
          if (minChildL > 0 && minChildL < 999) {
            layerMap[id] = math.max(minL, math.min(maxL, minChildL - 1));
            continue;
          }
        }

        int bestL = minL;
        double minCost = double.infinity;
        final currentBase = partBaseNameMap[id] ?? '';

        for (int candidate = minL; candidate <= maxL; candidate++) {
          double cost = 0.0;
          for (final pid in parents) {
            final pL = minLayerMap[pid] ?? 0;
            final pBase = partBaseNameMap[pid] ?? '';
            final weight = (currentBase.isNotEmpty && currentBase == pBase) ? 3.0 : 1.0;
            cost += (candidate - (pL + 1)).abs() * weight;
          }
          for (final cid in children) {
            final cL = maxLayerMap[cid] ?? candidate;
            final cBase = partBaseNameMap[cid] ?? '';
            final weight = (currentBase.isNotEmpty && currentBase == cBase) ? 3.0 : 1.0;
            cost += (cL - 1 - candidate).abs() * weight;
          }

          if (cost < minCost) {
            minCost = cost;
            bestL = candidate;
          }
        }
        layerMap[id] = bestL;
      }

      // 同一ベース名の同列揃え（普遍的DAG判定）
      final compBaseGroups = <String, List<String>>{};
      for (final id in compIds) {
        final base = partBaseNameMap[id] ?? '';
        if (base.isNotEmpty) {
          compBaseGroups.putIfAbsent(base, () => []).add(id);
        }
      }

      for (final group in compBaseGroups.values) {
        if (group.length > 1) {
          final receiverNodes = group.where((id) => (dagIn[id] ?? {}).isNotEmpty).toList();
          final groupReceivers = receiverNodes.isNotEmpty ? receiverNodes : group;

          final layerCounts = <int, int>{};
          for (final id in groupReceivers) {
            final l = layerMap[id] ?? 0;
            layerCounts[l] = (layerCounts[l] ?? 0) + 1;
          }
          final targetLayer = layerCounts.entries.reduce((a, b) => a.value >= b.value ? a : b).key;

          for (final id in groupReceivers) {
            final minL = minLayerMap[id] ?? 0;
            final maxL = maxLayerMap[id] ?? minL;
            if (targetLayer >= minL && targetLayer <= maxL) {
              layerMap[id] = targetLayer;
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

      // 4. アダプティブスペーシング計算（2枚目のゆったりとした美しいメリハリを再現）
      double getAdaptiveVerticalSpacing(PartItem upper, PartItem lower) {
        final baseUpper = partBaseNameMap[upper.id] ?? '';
        final baseLower = partBaseNameMap[lower.id] ?? '';
        final groupUpper = partGroupPrefixMap[upper.id] ?? '';
        final groupLower = partGroupPrefixMap[lower.id] ?? '';

        // 1. 同一ベース名（'青3_T' と '青3_F'）: 26px（密着ペア）
        if (baseUpper.isNotEmpty && baseUpper == baseLower) {
          return 26.0;
        }

        // 2. 同じグループ・同じブランチ内の別パーツ（'青3' と '青4'）: 48px
        if (groupUpper.isNotEmpty && groupUpper == groupLower) {
          return 48.0;
        }

        // 3. 異なる大ブランチ・別グループ間: 100px（ゆったりと大きく開いて視覚的に完全分離）
        return 100.0;
      }

      // 5. 【普遍的ブランチレーン分離】主ルートからのツリー分岐順序を計算
      // ルートから出ている各大ブランチ（上・中・下）に属するノードのインデックスを特定
      final mainRoot = compRoots.first;
      final regularChildren = (regularCompOut[mainRoot] ?? {}).toList();
      final rootChildren = regularChildren.isNotEmpty ? regularChildren : (dagOut[mainRoot] ?? {}).toList();

      // 各ノードがどの主ブランチに属しているかを判定
      final nodeBranchIndex = <String, int>{};
      for (int bIdx = 0; bIdx < rootChildren.length; bIdx++) {
        final bChild = rootChildren[bIdx];
        final bQueue = <String>[bChild];
        final bVisited = <String>{bChild};

        while (bQueue.isNotEmpty) {
          final curr = bQueue.removeAt(0);
          nodeBranchIndex.putIfAbsent(curr, () => bIdx);

          // ワイヤレスリセットによるジャンプを防ぐため、通常制御エッジを優先探索
          final nextNodes = regularCompOut[curr]?.isNotEmpty == true
              ? regularCompOut[curr]!
              : (dagOut[curr] ?? <String>{});

          for (final next in nextNodes) {
            if (!bVisited.contains(next)) {
              bVisited.add(next);
              bQueue.add(next);
            }
          }
        }
      }

      // 親を持たない入力ノード（切替スイッチ等）は、自分の子ノード（送信先）と同じブランチに割り当て
      for (final id in compIds) {
        if (!nodeBranchIndex.containsKey(id)) {
          final children = dagOut[id] ?? {};
          for (final cid in children) {
            if (nodeBranchIndex.containsKey(cid)) {
              nodeBranchIndex[id] = nodeBranchIndex[cid]!;
              break;
            }
          }
        }
      }

      // 6. 各レイヤーの初期配置（ブランチ順序を保持）
      final nodeYPositions = <String, double>{};

      for (final lKey in sortedLayerKeys) {
        final nodes = layers[lKey] ?? [];
        nodes.sort((a, b) {
          // 1. ブランチインデックス順（上ブランチ -> 中ブランチ -> 下ブランチ）
          final branchA = nodeBranchIndex[a.id] ?? 99;
          final branchB = nodeBranchIndex[b.id] ?? 99;
          if (branchA != branchB) return branchA.compareTo(branchB);

          // 2. 大グループ名順
          final groupA = partGroupPrefixMap[a.id] ?? '';
          final groupB = partGroupPrefixMap[b.id] ?? '';
          final groupCmp = groupA.compareTo(groupB);
          if (groupCmp != 0) return groupCmp;

          // 3. ベース名順
          final baseA = partBaseNameMap[a.id] ?? '';
          final baseB = partBaseNameMap[b.id] ?? '';
          final baseCmp = baseA.compareTo(baseB);
          if (baseCmp != 0) return baseCmp;

          return a.partName.compareTo(b.partName);
        });
      }

      // Layer 0 の初期Y配置
      final layer0Nodes = layers[sortedLayerKeys.first] ?? [];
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

      // 7. 双方向重心スウィープ（ブランチの境界順序を尊重）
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
                  final weight = (nodeBase.isNotEmpty && nodeBase == parentBase) ? 3.5 : 1.0;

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

          // 同一ベース名の平均化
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
                targetYMap[n.id] = (currentTarget * 0.3) + (groupMeanY * 0.7);
              }
            }
          }

          currentNodes.sort((a, b) {
            // ブランチ順序を最優先保持
            final branchA = nodeBranchIndex[a.id] ?? 99;
            final branchB = nodeBranchIndex[b.id] ?? 99;
            if (branchA != branchB) return branchA.compareTo(branchB);

            final ya = targetYMap[a.id] ?? 0.0;
            final yb = targetYMap[b.id] ?? 0.0;
            final baseA = partBaseNameMap[a.id] ?? '';
            final baseB = partBaseNameMap[b.id] ?? '';

            if (baseA.isNotEmpty && baseA == baseB) {
              return a.partName.compareTo(b.partName);
            }
            return ya.compareTo(yb);
          });

          _resolveLayerYPositions(currentNodes, targetYMap, nodeYPositions, getAdaptiveVerticalSpacing);
        }

        // Backward Sweep (右 -> 左: 親や切替ノードを子ノードの中心高さに引き寄せる)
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
                  final weight = (nodeBase.isNotEmpty && nodeBase == childBase) ? 3.5 : 1.0;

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
                targetYMap[n.id] = (currentTarget * 0.3) + (groupMeanY * 0.7);
              }
            }
          }

          currentNodes.sort((a, b) {
            final branchA = nodeBranchIndex[a.id] ?? 99;
            final branchB = nodeBranchIndex[b.id] ?? 99;
            if (branchA != branchB) return branchA.compareTo(branchB);

            final ya = targetYMap[a.id] ?? 0.0;
            final yb = targetYMap[b.id] ?? 0.0;
            final baseA = partBaseNameMap[a.id] ?? '';
            final baseB = partBaseNameMap[b.id] ?? '';

            if (baseA.isNotEmpty && baseA == baseB) {
              return a.partName.compareTo(b.partName);
            }
            return ya.compareTo(yb);
          });

          _resolveLayerYPositions(currentNodes, targetYMap, nodeYPositions, getAdaptiveVerticalSpacing);
        }
      }

      // 8. サブグラフを currentComponentTopY に配置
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

    // 9. 全体の最小X、最小Yを (120, 120) に合わせて正規化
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

  // 無理な上詰めをせず、目標Y座標（水平ライン）を尊重しつつ重なりを均等に解消するヘルパー
  static void _resolveLayerYPositions(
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

    final placedY = List<double>.filled(nodes.length, 0.0);
    for (int i = 0; i < nodes.length; i++) {
      placedY[i] = targetYMap[nodes[i].id] ?? 0.0;
    }

    // 1. 重なり解消（Overlap Removal with Equal Expansion）
    for (int pass = 0; pass < 20; pass++) {
      bool shifted = false;
      for (int i = 0; i < nodes.length - 1; i++) {
        final nodeA = nodes[i];
        final nodeB = nodes[i + 1];
        final minDistance = SimNodeMetrics.getNodeHeight(nodeA) + getSpacing(nodeA, nodeB);
        final currentDistance = placedY[i + 1] - placedY[i];

        if (currentDistance < minDistance) {
          final overlap = minDistance - currentDistance;
          placedY[i] -= overlap * 0.5;
          placedY[i + 1] += overlap * 0.5;
          shifted = true;
        }
      }
      if (!shifted) break;
    }

    // 2. 厳密な非重複保証（上から下へ最小間隔を確実に強制）
    for (int i = 0; i < nodes.length - 1; i++) {
      final nodeA = nodes[i];
      final nodeB = nodes[i + 1];
      final minDistance = SimNodeMetrics.getNodeHeight(nodeA) + getSpacing(nodeA, nodeB);
      if (placedY[i + 1] < placedY[i] + minDistance) {
        placedY[i + 1] = placedY[i] + minDistance;
      }
    }

    for (int i = 0; i < nodes.length; i++) {
      nodeYPositions[nodes[i].id] = placedY[i];
    }
  }
}
