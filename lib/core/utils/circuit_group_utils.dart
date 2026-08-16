import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../../core/constants/cube_constants.dart';
import '../../models/part_item.dart';

class SimNodeMetrics {
  static const double nodeWidth = 280.0;
  static const double padding = 12.0;

  static const double titleHeight = 22.0;
  static const double barSpacing = 4.0;
  static const double barHeight = 2.5;
  static const double subInfoSpacing = 6.0;
  static const double subInfoHeight = 16.0;

  static const double paramRowHeight = 18.0;
  static const double connectsTopMargin = 8.0;
  static const double connectRowHeight = 34.0;
  static const double connectRowMargin = 6.0;

  static const double leftAnchorX = 16.0;
  static const double rightAnchorX = nodeWidth - 16.0;

  static double getRelativeAnchorY(PartItem part, int connectIndex) {
    double y = padding;
    y += titleHeight + barSpacing + barHeight + subInfoSpacing + subInfoHeight;

    if (part.cubeType == CubeType.counter) y += paramRowHeight;
    if (part.cubeType.startsWith('タイマー')) y += paramRowHeight;
    if (part.cubeType == CubeType.delay) y += paramRowHeight;
    if (part.description.isNotEmpty ||
        part.textEffect.isNotEmpty ||
        part.soundEffect.isNotEmpty) {
      y += paramRowHeight;
    }

    y += connectsTopMargin;
    y += connectIndex * (connectRowHeight + connectRowMargin) +
        (connectRowHeight / 2);
    return y;
  }

  static Offset getSendAnchorPos(PartItem part, int connectIndex) {
    final relY = getRelativeAnchorY(part, connectIndex);
    return Offset(part.x + rightAnchorX, part.y + relY);
  }

  static Offset getRecvAnchorPos(PartItem part, int connectIndex) {
    final relY = getRelativeAnchorY(part, connectIndex);
    return Offset(part.x + leftAnchorX, part.y + relY);
  }

  static double getNodeHeight(PartItem part) {
    double h = padding;
    h += titleHeight + barSpacing + barHeight + subInfoSpacing + subInfoHeight;

    if (part.cubeType == CubeType.counter) h += paramRowHeight;
    if (part.cubeType.startsWith('タイマー')) h += paramRowHeight;
    if (part.cubeType == CubeType.delay) h += paramRowHeight;
    if (part.description.isNotEmpty ||
        part.textEffect.isNotEmpty ||
        part.soundEffect.isNotEmpty) {
      h += paramRowHeight;
    }

    h += connectsTopMargin;
    h += part.connects.length * (connectRowHeight + connectRowMargin);
    h += padding;
    return math.max(90.0, h);
  }
}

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
    return part.y + SimNodeMetrics.getRelativeAnchorY(part, connectIndex);
  }

  static double getNodeHeight(PartItem part) {
    return SimNodeMetrics.getNodeHeight(part);
  }

  Rect getBoundingBox({double padding = 24.0}) {
    if (parts.isEmpty) return Rect.zero;

    double minX = double.infinity;
    double minY = double.infinity;
    double maxX = -double.infinity;
    double maxY = -double.infinity;

    const nodeWidth = SimNodeMetrics.nodeWidth;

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
  static List<CircuitGroup> findConnectedGroups(List<PartItem> parts) {
    if (parts.isEmpty) return [];

    final Map<String, List<PartItem>> taggedGroups = {};
    final List<PartItem> untaggedParts = [];

    for (final part in parts) {
      final tags = part.tagList;
      if (tags.isNotEmpty) {
        final primaryTag = tags.first;
        taggedGroups.putIfAbsent(primaryTag, () => []).add(part);
      } else {
        untaggedParts.add(part);
      }
    }

    final result = <CircuitGroup>[];
    int groupIdCounter = 1;

    for (final entry in taggedGroups.entries) {
      final groupParts = entry.value;
      final groupChannels = <int>{};
      for (final p in groupParts) {
        for (final c in p.connects) {
          if (c.channelInt > 0) groupChannels.add(c.channelInt);
        }
      }
      result.add(
        CircuitGroup(
          groupId: groupIdCounter++,
          name: entry.key,
          parts: groupParts,
          channels: groupChannels,
        ),
      );
    }

    if (untaggedParts.isNotEmpty) {
      final groupChannels = <int>{};
      for (final p in untaggedParts) {
        for (final c in p.connects) {
          if (c.channelInt > 0) groupChannels.add(c.channelInt);
        }
      }
      result.add(
        CircuitGroup(
          groupId: groupIdCounter++,
          name: '',
          parts: untaggedParts,
          channels: groupChannels,
        ),
      );
    }

    return result;
  }

  static List<PartItem> arrangeByGroups(List<PartItem> parts) {
    if (parts.isEmpty) return [];

    final groups = findConnectedGroups(parts);
    final arranged = <PartItem>[];

    double currentX = 100.0;
    const double groupGap = 120.0;
    const double nodeGapY = 40.0;
    const double startY = 100.0;

    for (final group in groups) {
      double currentY = startY;
      for (final part in group.parts) {
        arranged.add(
          part.copyWith(
            x: currentX,
            y: currentY,
          ),
        );
        final height = SimNodeMetrics.getNodeHeight(part);
        currentY += height + nodeGapY;
      }
      currentX += SimNodeMetrics.nodeWidth + groupGap;
    }

    return arranged;
  }
}
