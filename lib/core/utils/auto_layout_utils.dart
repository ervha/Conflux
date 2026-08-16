import 'dart:math' as math;
import '../../models/part_item.dart';
import 'circuit_group_utils.dart';

class AutoLayoutUtils {
  static List<PartItem> arrangeNodes(List<PartItem> parts) {
    if (parts.isEmpty) return parts;

    final senders = <String, Set<String>>{};
    final receivers = <String, Set<String>>{};

    for (final p in parts) {
      senders[p.id] = {};
      receivers[p.id] = {};
    }

    final channelSenders = <int, List<String>>{};
    final channelReceivers = <int, List<String>>{};

    for (final p in parts) {
      for (final c in p.sendConnects) {
        channelSenders.putIfAbsent(c.channelInt, () => []).add(p.id);
      }
      for (final c in p.receiveConnects) {
        channelReceivers.putIfAbsent(c.channelInt, () => []).add(p.id);
      }
    }

    for (final entry in channelSenders.entries) {
      final ch = entry.key;
      final sndList = entry.value;
      final rcvList = channelReceivers[ch] ?? [];

      for (final sId in sndList) {
        for (final rId in rcvList) {
          if (sId != rId) {
            senders[sId]?.add(rId);
            receivers[rId]?.add(sId);
          }
        }
      }
    }

    final layers = <int, List<PartItem>>{};
    final nodeLayerMap = <String, int>{};

    // 1. レイヤー計算（送信元を持たないノードを Layer 0 とする）
    for (final p in parts) {
      final inNodes = receivers[p.id] ?? {};
      if (inNodes.isEmpty) {
        nodeLayerMap[p.id] = 0;
      }
    }

    // 2. 依存関係に沿って後続レイヤーを計算（最大深さ 20 まで循環防止）
    bool changed = true;
    int iteration = 0;
    while (changed && iteration < 20) {
      changed = false;
      iteration++;

      for (final p in parts) {
        final inNodes = receivers[p.id] ?? {};
        if (inNodes.isNotEmpty) {
          int maxParentLayer = -1;
          for (final inId in inNodes) {
            final parentL = nodeLayerMap[inId];
            if (parentL != null && parentL > maxParentLayer) {
              maxParentLayer = parentL;
            }
          }

          final newLayer = math.max(1, maxParentLayer + 1);
          if (nodeLayerMap[p.id] != newLayer) {
            nodeLayerMap[p.id] = newLayer;
            changed = true;
          }
        }
      }
    }

    // 未分類ノードは Layer 0
    for (final p in parts) {
      final l = nodeLayerMap[p.id] ?? 0;
      layers.putIfAbsent(l, () => []).add(p);
    }

    final sortedLayers = layers.keys.toList()..sort();
    final updatedParts = <PartItem>[];

    const double startX = 120.0;
    const double startY = 120.0;
    // ノード幅 290px + 余裕間隔 110px = 列間隔 400px
    const double columnSpacing = SimNodeMetrics.nodeWidth + 110.0;
    const double nodeMarginBottom = 48.0;

    for (int colIndex = 0; colIndex < sortedLayers.length; colIndex++) {
      final layerKey = sortedLayers[colIndex];
      final columnNodes = layers[layerKey] ?? [];

      double currentY = startY;

      for (int rowIndex = 0; rowIndex < columnNodes.length; rowIndex++) {
        final node = columnNodes[rowIndex];
        final newX = startX + (colIndex * columnSpacing);
        final newY = currentY;

        updatedParts.add(node.copyWith(x: newX, y: newY));

        final nodeHeight = SimNodeMetrics.getNodeHeight(node);
        currentY += nodeHeight + nodeMarginBottom;
      }
    }

    return updatedParts;
  }
}
