import 'package:flutter/material.dart';

class ChannelColors {
  static const List<Color> _curatedColors = [
    Color(0xFF06B6D4), // 1: シアン / Cyan
    Color(0xFF10B981), // 2: エメラルド / Emerald
    Color(0xFFF59E0B), // 3: アンバー / Amber
    Color(0xFFEC4899), // 4: ピンク / Pink
    Color(0xFF8B5CF6), // 5: バイオレット / Violet
    Color(0xFF3B82F6), // 6: ブルー / Blue
    Color(0xFFEF4444), // 7: レッド / Red
    Color(0xFF14B8A6), // 8: ティール / Teal
    Color(0xFF84CC16), // 9: ライム / Lime
    Color(0xFFF97316), // 10: オレンジ / Orange
    Color(0xFFA855F7), // 11: パープル / Purple
    Color(0xFF0EA5E9), // 12: スカイブルー / Sky Blue
    Color(0xFFE11D48), // 13: ローズ / Rose
    Color(0xFF059669), // 14: ディープグリーン / Deep Green
    Color(0xFFD97706), // 15: ゴールド / Gold
    Color(0xFF6366F1), // 16: インディゴ / Indigo
    Color(0xFF0284C7), // 17: オーシャン / Ocean
    Color(0xFF10B981), // 18: ミント / Mint
    Color(0xFFFB923C), // 19: コーラル / Coral
    Color(0xFFC084FC), // 20: ラベンダー / Lavender
    Color(0xFF2DD4BF), // 21: ターコイズ / Turquoise
    Color(0xFFF43F5E), // 22: クリムゾン / Crimson
    Color(0xFFEAB308), // 23: イエロー / Yellow
    Color(0xFF4F46E5), // 24: ディープインディゴ / Deep Indigo
    Color(0xFF0D9488), // 25: マリン / Marine
    Color(0xFF65A30D), // 26: アップルグリーン / Apple Green
    Color(0xFFEA580C), // 27: フレイム / Flame
    Color(0xFF9333EA), // 28: マゼンタ / Magenta
    Color(0xFF2563EB), // 29: ロイヤルブルー / Royal Blue
    Color(0xFFBE185D), // 30: ルビー / Ruby
    Color(0xFF15803D), // 31: フォレスト / Forest
    Color(0xFF7C3AED), // 32: アメジスト / Amethyst
  ];

  static Color getColor(int channel) {
    if (channel < 1) return const Color(0xFF006874);
    if (channel <= _curatedColors.length) {
      return _curatedColors[channel - 1];
    }

    final double hue = ((channel * 137.507764) % 360.0);
    final double saturation = 0.78 + (((channel * 7) % 5) * 0.03); // 0.78 ~ 0.90
    final double lightness = 0.44 + (((channel * 13) % 4) * 0.03); // 0.44 ~ 0.53
    return HSLColor.fromAHSL(1.0, hue, saturation.clamp(0.70, 0.95), lightness.clamp(0.40, 0.55)).toColor();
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
