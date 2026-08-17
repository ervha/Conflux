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
    Color(0xFF34D399), // 18: ミント / Mint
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
    Color(0xFF0891B2), // 33: ディープシアン
    Color(0xFF22C55E), // 34: ネオングリーン
    Color(0xFFB45309), // 35: ブロンズ
    Color(0xFFDB2777), // 36: フューシャ
    Color(0xFF7E22CE), // 37: ダークパープル
    Color(0xFF1D4ED8), // 38: コバルト
    Color(0xFFDC2626), // 39: スカーレット
    Color(0xFF0F766E), // 40: ピーコック
    Color(0xFF4D7C0F), // 41: オリーブ
    Color(0xFFC2410C), // 42: テラコッタ
    Color(0xFF6D28D9), // 43: プラム
    Color(0xFF0369A1), // 44: セルリアン
    Color(0xFF9F1239), // 45: マルーン
    Color(0xFF047857), // 46: ジェイド
    Color(0xFFA16207), // 47: オーカー
    Color(0xFF4338CA), // 48: ミッドナイトブルー
    Color(0xFF00ACC1), // 49: パシフィック
    Color(0xFF43A047), // 50: シャムロック
    Color(0xFFFFB300), // 51: トパーズ
    Color(0xFFE91E63), // 52: ホットピンク
    Color(0xFF8E24AA), // 53: オーキッド
    Color(0xFF1E88E5), // 54: デニム
    Color(0xFFE53935), // 55: バーミリオン
    Color(0xFF00897B), // 56: ユーカリ
    Color(0xFF7CB342), // 57: ピスタチオ
    Color(0xFFFB8C00), // 58: タンジェリン
    Color(0xFF5E35B1), // 59: アイリス
    Color(0xFF039BE5), // 60: カプリ
    Color(0xFFD81B60), // 61: ベリー
    Color(0xFF2E7D32), // 62: サップグリーン
    Color(0xFFFF8F00), // 63: サフラン
    Color(0xFF3949AB), // 64: ペルシアンブルー
  ];

  static Color getColor(int channel) {
    if (channel < 1) return const Color(0xFF006874);
    if (channel <= _curatedColors.length) {
      return _curatedColors[channel - 1];
    }

    // 黄金角（137.507764°）による色相分散 ＋ 3重素数周期（7, 11, 13）による彩度・明度変調
    final double hue = ((channel * 137.507764) % 360.0);
    final double saturation = 0.74 + (((channel * 7) % 5) * 0.045); // 0.74 ~ 0.92
    final double lightness = 0.42 + (((channel * 11) % 4) * 0.040); // 0.42 ~ 0.54
    return HSLColor.fromAHSL(
      1.0,
      hue,
      saturation.clamp(0.70, 0.95),
      lightness.clamp(0.40, 0.56),
    ).toColor();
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
