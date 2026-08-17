import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../../core/constants/cube_constants.dart';
import '../../models/part_item.dart';

class SimNodeMetrics {
  static const double nodeWidth = 290.0;
  static const double cardPadding = 12.0;

  static const double topBadgesHeight = 22.0;
  static const double topBadgesBottomMargin = 6.0;

  static const double titleHeight = 26.0;
  static const double barTopMargin = 4.0;
  static const double barHeight = 2.5;
  static const double barBottomMargin = 6.0;

  static const double subInfoHeight = 16.0;
  static const double subInfoBottomMargin = 8.0;

  static const double connectRowHeight = 42.0;
  static const double connectRowMargin = 6.0;
  static const double connectRowPaddingH = 8.0;
  static const double anchorDiameter = 8.0;

  static const double descHeight = 30.0;
  static const double descTopMargin = 6.0;

  static const double leftAnchorX =
      cardPadding + connectRowPaddingH + (anchorDiameter / 2);
  static const double rightAnchorX =
      nodeWidth - cardPadding - connectRowPaddingH - (anchorDiameter / 2);

  static bool hasTopBadges(PartItem part) {
    if (part.cubeType == CubeType.buttonOrSwitch) return true;
    if (part.cubeType == CubeType.counter) return true;
    if (part.cubeType.startsWith('タイマー')) return true;
    if (part.cubeType == CubeType.delay) return true;
    if (!part.isVisible || !part.isTouchable || !part.isAccessible || part.initialDisabled) {
      return true;
    }
    if (part.textEffect.isNotEmpty || part.soundEffect.isNotEmpty) return true;
    return false;
  }

  static double getRelativeAnchorY(PartItem part, int connectIndex) {
    double y = cardPadding;

    if (hasTopBadges(part)) {
      y += topBadgesHeight + topBadgesBottomMargin;
    }

    y += titleHeight;
    y += barTopMargin + barHeight + barBottomMargin;
    y += subInfoHeight + subInfoBottomMargin;

    y += connectIndex * (connectRowHeight + connectRowMargin);
    y += (connectRowHeight / 2);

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
    double h = cardPadding;

    if (hasTopBadges(part)) {
      h += topBadgesHeight + topBadgesBottomMargin;
    }

    h += titleHeight;
    h += barTopMargin + barHeight + barBottomMargin;
    h += subInfoHeight + subInfoBottomMargin;

    h += part.connects.length * (connectRowHeight + connectRowMargin);

    if (part.description.trim().isNotEmpty) {
      h += descTopMargin + descHeight;
    }

    h += cardPadding;
    return math.max(100.0, h);
  }
}
