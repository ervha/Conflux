import '../../models/part_item.dart';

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

    for (final p in parts) {
      int layer = 0;
      final inNodes = receivers[p.id] ?? {};
      if (inNodes.isNotEmpty) {
        layer = 1;
        for (final inId in inNodes) {
          final parentIn = receivers[inId] ?? {};
          if (parentIn.isNotEmpty) {
            layer = 2;
            break;
          }
        }
      }
      layers.putIfAbsent(layer, () => []).add(p);
    }

    final sortedLayers = layers.keys.toList()..sort();
    final updatedParts = <PartItem>[];

    const startX = 100.0;
    const startY = 100.0;
    const columnSpacing = 280.0;
    const rowSpacing = 140.0;

    for (int colIndex = 0; colIndex < sortedLayers.length; colIndex++) {
      final layerKey = sortedLayers[colIndex];
      final columnNodes = layers[layerKey] ?? [];

      for (int rowIndex = 0; rowIndex < columnNodes.length; rowIndex++) {
        final node = columnNodes[rowIndex];
        final newX = startX + (colIndex * columnSpacing);
        final newY = startY + (rowIndex * rowSpacing);

        updatedParts.add(node.copyWith(x: newX, y: newY));
      }
    }

    return updatedParts;
  }
}
