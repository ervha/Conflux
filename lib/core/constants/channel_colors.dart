import 'package:flutter/material.dart';

class ChannelColors {
  static const List<Color> palette = [
    Color(0xFF1E88E5),
    Color(0xFF43A047),
    Color(0xFFE53935),
    Color(0xFFFB8C00),
    Color(0xFF8E24AA),
    Color(0xFF00ACC1),
    Color(0xFFD81B60),
    Color(0xFF3949AB),
    Color(0xFF00897B),
    Color(0xFFF4511E),
    Color(0xFF6D4C41),
    Color(0xFF546E7A),
    Color(0xFF7CB342),
    Color(0xFFC0CA33),
    Color(0xFF5E35B1),
  ];

  static Color getColor(int channel) {
    if (channel < 1) return const Color(0xFF757575);
    final index = (channel - 1) % palette.length;
    return palette[index];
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
