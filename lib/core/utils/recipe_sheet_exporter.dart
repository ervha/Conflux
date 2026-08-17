import 'dart:convert';
import 'package:share_plus/share_plus.dart';
import '../../core/constants/cube_constants.dart';
import '../../models/part_item.dart';

class RecipeSheetExporter {
  static String generateMarkdown({
    required String spaceName,
    required List<PartItem> parts,
  }) {
    final sb = StringBuffer();
    sb.writeln('# Connect 配線設計図 & レシピシート');
    sb.writeln('対象スペース: **$spaceName** | パーツ総数: **${parts.length}個**');
    sb.writeln('作成日時: ${DateTime.now().toIso8601String().substring(0, 19).replaceAll('T', ' ')}');
    sb.writeln();
    sb.writeln('---');
    sb.writeln('## ゲーム内設定手順チェックリスト');
    sb.writeln();

    for (int i = 0; i < parts.length; i++) {
      final part = parts[i];
      sb.writeln('### [ ] ${i + 1}. ${part.partName} (${part.cubeType})');
      if (part.tag.isNotEmpty) {
        sb.writeln('- タグ: `${part.tag}`');
      }

      sb.writeln('- **初期状態設定**:');
      sb.writeln('  - [ ] 表示: ${part.isVisible ? "ON" : "OFF (非表示)"}');
      sb.writeln('  - [ ] 接触: ${part.isTouchable ? "ON" : "OFF (無効)"}');
      sb.writeln('  - [ ] アクセス: ${part.isAccessible ? "ON" : "OFF (無効)"}');
      sb.writeln('  - [ ] 送受信: ${part.initialDisabled ? "OFF (初期無効)" : "ON (有効)"}');

      if (part.cubeType == CubeType.delay) {
        sb.writeln('  - [ ] 遅延秒数: ${part.delaySeconds}秒');
      } else if (part.cubeType == CubeType.counter) {
        sb.writeln('  - [ ] 目標カウント: ${part.targetCount}回');
      } else if (part.cubeType.startsWith('タイマー')) {
        sb.writeln('  - [ ] タイマー秒数: ${part.timerSeconds}秒 (送信間隔: ${part.timerSendSeconds}秒)');
      }

      if (part.connects.isNotEmpty) {
        sb.writeln('- **コネクト接続設定**:');
        for (final conn in part.connects) {
          final dir = conn.isSend ? '送信 ↑' : '受信 ↓';
          final action = ConnectDefinitions.getLabel(conn.type);
          final memo = conn.label.isNotEmpty ? ' (${conn.label})' : '';
          sb.writeln('  - [ ] **CH ${conn.formattedChannel}** [$dir] $action$memo');
        }
      } else {
        sb.writeln('- **コネクト接続**: なし');
      }

      if (part.description.isNotEmpty) {
        sb.writeln('- *メモ・説明*: ${part.description}');
      }
      sb.writeln();
    }

    return sb.toString();
  }

  static String generateHtml({
    required String spaceName,
    required List<PartItem> parts,
  }) {
    final sb = StringBuffer();
    sb.writeln('<!DOCTYPE html>');
    sb.writeln('<html lang="ja">');
    sb.writeln('<head>');
    sb.writeln('<meta charset="UTF-8">');
    sb.writeln('<meta name="viewport" content="width=device-width, initial-scale=1.0">');
    sb.writeln('<title>Connect 配線設計図 - $spaceName</title>');
    sb.writeln('<style>');
    sb.writeln('body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0F172A; color: #F8FAFC; padding: 24px; line-height: 1.6; }');
    sb.writeln('.container { max-width: 900px; margin: 0 auto; }');
    sb.writeln('h1 { color: #38BDF8; border-bottom: 2px solid #38BDF8; padding-bottom: 8px; }');
    sb.writeln('.card { background: #1E293B; border-radius: 12px; padding: 16px; margin-bottom: 16px; border: 1px solid #334155; }');
    sb.writeln('.tag { background: #0284C7; color: white; padding: 2px 8px; border-radius: 4px; font-size: 12px; font-weight: bold; }');
    sb.writeln('.badge-send { background: #10B981; color: white; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: bold; }');
    sb.writeln('.badge-recv { background: #6366F1; color: white; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: bold; }');
    sb.writeln('.ch { font-family: monospace; font-weight: 900; color: #F59E0B; }');
    sb.writeln('ul { list-style: none; padding-left: 0; }');
    sb.writeln('li { margin-bottom: 6px; }');
    sb.writeln('input[type="checkbox"] { width: 18px; height: 18px; margin-right: 8px; vertical-align: middle; }');
    sb.writeln('@media print { body { background: white; color: black; } .card { border: 1px solid #ccc; background: white; break-inside: avoid; } }');
    sb.writeln('</style>');
    sb.writeln('</head>');
    sb.writeln('<body>');
    sb.writeln('<div class="container">');
    sb.writeln('<h1>Connect 配線設計図 & レシピシート</h1>');
    sb.writeln('<p>対象スペース: <strong>$spaceName</strong> | パーツ総数: <strong>${parts.length}個</strong></p>');

    for (int i = 0; i < parts.length; i++) {
      final p = parts[i];
      sb.writeln('<div class="card">');
      sb.writeln('<h2><input type="checkbox"> ${i + 1}. ${p.partName} <span class="tag">${p.cubeType}</span></h2>');
      if (p.tag.isNotEmpty) sb.writeln('<p>タグ: <strong>${p.tag}</strong></p>');

      sb.writeln('<h4>初期状態設定</h4>');
      sb.writeln('<ul>');
      sb.writeln('<li><input type="checkbox"> 表示: <strong>${p.isVisible ? "ON" : "OFF"}</strong> | 接触: <strong>${p.isTouchable ? "ON" : "OFF"}</strong> | アクセス: <strong>${p.isAccessible ? "ON" : "OFF"}</strong> | 送受信: <strong>${p.initialDisabled ? "初期無効" : "有効"}</strong></li>');
      if (p.cubeType == CubeType.delay) sb.writeln('<li><input type="checkbox"> 遅延秒数: <strong>${p.delaySeconds}秒</strong></li>');
      if (p.cubeType == CubeType.counter) sb.writeln('<li><input type="checkbox"> 目標カウント: <strong>${p.targetCount}回</strong></li>');
      if (p.cubeType.startsWith('タイマー')) sb.writeln('<li><input type="checkbox"> タイマー秒数: <strong>${p.timerSeconds}秒</strong></li>');
      sb.writeln('</ul>');

      if (p.connects.isNotEmpty) {
        sb.writeln('<h4>コネクト接続設定</h4>');
        sb.writeln('<ul>');
        for (final c in p.connects) {
          final badge = c.isSend ? '<span class="badge-send">送信</span>' : '<span class="badge-recv">受信</span>';
          final label = ConnectDefinitions.getLabel(c.type);
          final memo = c.label.isNotEmpty ? ' (${c.label})' : '';
          sb.writeln('<li><input type="checkbox"> <span class="ch">CH ${c.formattedChannel}</span> $badge <strong>$label</strong>$memo</li>');
        }
        sb.writeln('</ul>');
      }

      if (p.description.isNotEmpty) {
        sb.writeln('<p><em>説明: ${p.description}</em></p>');
      }
      sb.writeln('</div>');
    }

    sb.writeln('</div>');
    sb.writeln('</body>');
    sb.writeln('</html>');

    return sb.toString();
  }

  static Future<void> exportAndShareRecipeHtml({
    required String spaceName,
    required List<PartItem> parts,
  }) async {
    final html = generateHtml(spaceName: spaceName, parts: parts);
    final bytes = utf8.encode(html);
    final dateStr = DateTime.now().toIso8601String().substring(0, 10);
    final filename = 'Connect_Recipe_${spaceName}_$dateStr.html';

    await Share.shareXFiles(
      [
        XFile.fromData(
          bytes,
          name: filename,
          mimeType: 'text/html',
        ),
      ],
      subject: 'Connect 配線レシピシート - $spaceName',
    );
  }

  static Future<void> exportAndShareRecipeMarkdown({
    required String spaceName,
    required List<PartItem> parts,
  }) async {
    final md = generateMarkdown(spaceName: spaceName, parts: parts);
    final bytes = utf8.encode(md);
    final dateStr = DateTime.now().toIso8601String().substring(0, 10);
    final filename = 'Connect_Recipe_${spaceName}_$dateStr.md';

    await Share.shareXFiles(
      [
        XFile.fromData(
          bytes,
          name: filename,
          mimeType: 'text/markdown',
        ),
      ],
      subject: 'Connect 配線レシピシート - $spaceName',
    );
  }
}
