import 'package:flutter/material.dart';

class ChannelColors {
  static Color getColor(int channel) {
    if (channel < 1) return const Color(0xFF006874);
    final double hue = ((channel * 137.5) % 360.0);
    return HSLColor.fromAHSL(1.0, hue, 0.80, 0.45).toColor();
  }

  static Color getLightBackground(int channel, bool isDark) {
    final base = getColor(channel);
    return isDark
        ? base.withValues(alpha: 0.25)
        : base.withValues(alpha: 0.12);
  }

  static Color getBorderColor(int channel, bool isDark) {
    final base = getColor(channel);
    return isDark
        ? base.withValues(alpha: 0.6)
        : base.withValues(alpha: 0.4);
  }
}
