import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../../core/constants/cube_constants.dart';
import '../../models/part_item.dart';

class CircuitGroup {
  final int groupId;
  final String name;
  final List<PartItem> parts;
  final Set<int> channels;

  CircuitGroup({
    required this.groupId,
    this.name = '',
    required this.parts,
    required this.channels,
  });

  static double getConnectAnchorY(PartItem part, int connectIndex) {
    double topOffset = 10.0 + 15.0 + 4.0 + 17.0;
    if (part.cubeType == CubeType.counter) topOffset += 18.0;
    if (part.cubeType.startsWith('タイマー')) topOffset += 18.0;
    if (part.cubeType == CubeType.delay) topOffset += 18.0;
    if (part.description.isNotEmpty ||
        part.textEffect.isNotEmpty ||
        part.soundEffect.isNotEmpty) {
      topOffset += 18.0;
    }
    topOffset += 6.0;

    const rowHeight = 34.0;
    const rowMargin = 5.0;
    return part.y +
        topOffset +
        (connectIndex * (rowHeight + rowMargin)) +
        (rowHeight / 2);
  }

  static double getNodeHeight(PartItem part) {
    double h = 60.0;
    if (part.cubeType == CubeType.counter) h += 18.0;
    if (part.cubeType.startsWith('タイマー')) h += 18.0;
    if (part.cubeType == CubeType.delay) h += 18.0;
    if (part.description.isNotEmpty ||
        part.textEffect.isNotEmpty ||
        part.soundEffect.isNotEmpty) {
      h += 18.0;
    }
    h += part.connects.length * 39.0;
    return math.max(80.0, h + 16.0);
  }

  Rect getBoundingBox({double padding = 24.0}) {
    if (parts.isEmpty) return Rect.zero;

    double minX = double.infinity;
    double minY = double.infinity;
    double maxX = -double.infinity;
    double maxY = -double.infinity;

    const nodeWidth = 260.0;

    for (final p in parts) {
      final nodeHeight = getNodeHeight(p);
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x + nodeWidth > maxX) maxX = p.x + nodeWidth;
      if (p.y + nodeHeight > maxY) maxY = p.y + nodeHeight;
    }

    return Rect.fromLTRB(
      minX - padding,
      minY - padding - 22.0,
      maxX + padding,
      maxY + padding,
    );
  }
}

class CircuitGroupUtils {
  static List<CircuitGroup> findUserGroups(List<PartItem> parts) {
    if (parts.isEmpty) return [];

    final groupMap = <String, List<PartItem>>{};

    for (final p in parts) {
      final primaryTag = p.tag.trim();
      if (primaryTag.isNotEmpty) {
        final groupName = primaryTag.split(RegExp(r'[,、\s]+')).first.trim();
        if (groupName.isNotEmpty) {
          groupMap.putIfAbsent(groupName, () => []).add(p);
        }
      }
    }

    final groups = <CircuitGroup>[];
    int currentId = 1;

    groupMap.forEach((name, groupParts) {
      final groupChannels = <int>{};
      for (final p in groupParts) {
        for (final c in p.connects) {
          if (c.channelInt > 0) groupChannels.add(c.channelInt);
        }
      }

      groups.add(
        CircuitGroup(
          groupId: currentId++,
          name: name,
          parts: groupParts,
          channels: groupChannels,
        ),
      );
    });

    return groups;
  }

  static List<CircuitGroup> findConnectedGroups(List<PartItem> parts) {
    final userGroups = findUserGroups(parts);
    if (userGroups.isNotEmpty) {
      return userGroups;
    }

    return [];
  }

  static List<PartItem> arrangeByGroups(List<PartItem> parts) {
    if (parts.isEmpty) return parts;

    final groups = findUserGroups(parts);
    if (groups.isEmpty) return parts;

    final arrangedParts = <PartItem>[];
    double currentGroupX = 100.0;
    const groupSpacingX = 120.0;
    const nodeColWidth = 260.0;

    for (final group in groups) {
      final inGroup = group.parts;
      final senders = inGroup
          .where((p) => p.sendConnects.isNotEmpty && p.receiveConnects.isEmpty)
          .toList();
      final middle = inGroup
          .where((p) => p.sendConnects.isNotEmpty && p.receiveConnects.isNotEmpty)
          .toList();
      final receivers = inGroup
          .where((p) => p.sendConnects.isEmpty && p.receiveConnects.isNotEmpty)
          .toList();
      final isolated = inGroup
          .where((p) => p.sendConnects.isEmpty && p.receiveConnects.isEmpty)
          .toList();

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
          nodeY += CircuitGroup.getNodeHeight(node) + 24.0;
        }

        if (nodeY > maxColHeight) {
          maxColHeight = nodeY;
        }
      }

      currentGroupX += math.max(groupWidth, 280.0) + groupSpacingX;
    }

    for (final p in parts) {
      if (!arrangedParts.any((ap) => ap.id == p.id)) {
        arrangedParts.add(p);
      }
    }

    return arrangedParts;
  }
}
