import 'dart:math' as math;
import 'package:flutter/material.dart';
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
    return true;
  }

  static double getRelativeAnchorY(PartItem part, int connectIndex) {
    double y = cardPadding;

    y += topBadgesHeight + topBadgesBottomMargin;

    y += titleHeight;
    y += barTopMargin + barHeight + barBottomMargin;
    y += subInfoHeight + subInfoBottomMargin;

    y += connectIndex * (connectRowHeight + connectRowMargin);
    y += (connectRowHeight / 2);

    return y;
  }

  static double getNodeHeight(PartItem part) {
    double h = cardPadding * 2;

    h += topBadgesHeight + topBadgesBottomMargin;

    h += titleHeight;
    h += barTopMargin + barHeight + barBottomMargin;
    h += subInfoHeight + subInfoBottomMargin;

    final connCount = math.max(1, part.connects.length);
    h += connCount * connectRowHeight;
    h += (connCount - 1) * connectRowMargin;

    if (part.description.trim().isNotEmpty) {
      h += descTopMargin + descHeight;
    }

    return h;
  }

  static Offset getSendAnchorPos(PartItem part, int connectIndex) {
    final x = part.x + rightAnchorX;
    final y = part.y + getRelativeAnchorY(part, connectIndex);
    return Offset(x, y);
  }

  static Offset getRecvAnchorPos(PartItem part, int connectIndex) {
    final x = part.x + leftAnchorX;
    final y = part.y + getRelativeAnchorY(part, connectIndex);
    return Offset(x, y);
  }
}
