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

  static const double leftAnchorX = 14.0;
  static const double rightAnchorX = nodeWidth - 14.0;

  static double getRelativeAnchorY(PartItem part, int connectIndex) {
    double y = padding;
    if (part.cubeType == CubeType.buttonOrSwitch) {
      y += 18.0 + 4.0;
    }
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
    if (part.cubeType == CubeType.buttonOrSwitch) {
      h += 18.0 + 4.0;
    }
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
