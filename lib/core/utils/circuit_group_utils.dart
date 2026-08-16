import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../../models/part_item.dart';

class CircuitGroup {
  final int groupId;
  final List<PartItem> parts;
  final Set<int> channels;

  CircuitGroup({
    required this.groupId,
    required this.parts,
    required this.channels,
  });

  Rect getBoundingBox({double padding = 24.0}) {
    if (parts.isEmpty) return Rect.zero;

    double minX = double.infinity;
    double minY = double.infinity;
    double maxX = -double.infinity;
    double maxY = -double.infinity;

    const nodeWidth = 220.0;
    const nodeHeight = 80.0;

    for (final p in parts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x + nodeWidth > maxX) maxX = p.x + nodeWidth;
      if (p.y + nodeHeight > maxY) maxY = p.y + nodeHeight;
    }

    return Rect.fromLTRB(
      minX - padding,
      minY - padding - 18.0,
      maxX + padding,
      maxY + padding,
    );
  }
}

class CircuitGroupUtils {
  static List<CircuitGroup> findConnectedGroups(List<PartItem> parts) {
    if (parts.isEmpty) return [];

    final adj = <String, Set<String>>{};
    for (final p in parts) {
      adj[p.id] = {};
    }

    final channelMap = <int, List<String>>{};
    for (final p in parts) {
      for (final c in p.connects) {
        if (c.channelInt > 0) {
          channelMap.putIfAbsent(c.channelInt, () => []).add(p.id);
        }
      }
    }

    for (final partIds in channelMap.values) {
      for (int i = 0; i < partIds.length; i++) {
        for (int j = i + 1; j < partIds.length; j++) {
          final id1 = partIds[i];
          final id2 = partIds[j];
          adj[id1]?.add(id2);
          adj[id2]?.add(id1);
        }
      }
    }

    final visited = <String>{};
    final groups = <CircuitGroup>[];
    int currentGroupId = 1;

    for (final p in parts) {
      if (!visited.contains(p.id)) {
        final groupParts = <PartItem>[];
        final groupChannels = <int>{};
        final queue = <String>[p.id];
        visited.add(p.id);

        while (queue.isNotEmpty) {
          final currId = queue.removeAt(0);
          final currPart = parts.firstWhere((item) => item.id == currId);
          groupParts.add(currPart);

          for (final c in currPart.connects) {
            if (c.channelInt > 0) groupChannels.add(c.channelInt);
          }

          for (final neighborId in adj[currId] ?? {}) {
            if (!visited.contains(neighborId)) {
              visited.add(neighborId);
              queue.add(neighborId);
            }
          }
        }

        groups.add(
          CircuitGroup(
            groupId: currentGroupId++,
            parts: groupParts,
            channels: groupChannels,
          ),
        );
      }
    }

    return groups;
  }

  static List<PartItem> arrangeByGroups(List<PartItem> parts) {
    if (parts.isEmpty) return parts;

    final groups = findConnectedGroups(parts);
    final arrangedParts = <PartItem>[];

    double currentGroupX = 100.0;
    const groupSpacingX = 120.0;
    const nodeRowHeight = 110.0;
    const nodeColWidth = 240.0;

    for (final group in groups) {
      final inGroup = group.parts;
      final senders = inGroup.where((p) => p.sendConnects.isNotEmpty && p.receiveConnects.isEmpty).toList();
      final middle = inGroup.where((p) => p.sendConnects.isNotEmpty && p.receiveConnects.isNotEmpty).toList();
      final receivers = inGroup.where((p) => p.sendConnects.isEmpty && p.receiveConnects.isNotEmpty).toList();
      final isolated = inGroup.where((p) => p.sendConnects.isEmpty && p.receiveConnects.isEmpty).toList();

      final cols = [
        if (senders.isNotEmpty) senders,
        if (middle.isNotEmpty) middle,
        if (receivers.isNotEmpty) receivers,
        if (isolated.isNotEmpty) isolated,
      ];

      if (cols.isEmpty) {
        cols.add(inGroup);
      }

      double maxColHeight = 0.0;
      double groupWidth = cols.length * nodeColWidth;

      for (int colIdx = 0; colIdx < cols.length; colIdx++) {
        final colNodes = cols[colIdx];
        double nodeY = 120.0;

        for (final node in colNodes) {
          final newX = currentGroupX + (colIdx * nodeColWidth);
          final newY = nodeY;
          arrangedParts.add(node.copyWith(x: newX, y: newY));
          nodeY += nodeRowHeight;
        }

        if (nodeY > maxColHeight) {
          maxColHeight = nodeY;
        }
      }

      currentGroupX += math.max(groupWidth, 260.0) + groupSpacingX;
    }

    return arrangedParts;
  }
}
