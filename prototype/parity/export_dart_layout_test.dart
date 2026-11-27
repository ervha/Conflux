// 現行の AutoLayoutUtils.arrangeNodes で app/test/layout/fixtures/layout-cases.json を整列し、座標を書き出す。
// 本体は変更しない。リポジトリ直下で実行する:
//   flutter test prototype/parity/export_dart_layout_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:connect_app/core/utils/auto_layout_utils.dart';
import 'package:connect_app/models/part_item.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('現行の自動整列の座標を書き出す', () {
    const input = 'app/test/layout/fixtures/layout-cases.json';
    const output = 'app/test/layout/fixtures/dart-layout.json';
    final cases = jsonDecode(File(input).readAsStringSync()) as List<dynamic>;
    final result = [
      for (final raw in cases)
        () {
          final c = raw as Map<String, dynamic>;
          final parts = (c['parts'] as List<dynamic>)
              .map((e) => PartItem.fromJson(e as Map<String, dynamic>))
              .toList();
          final arranged = AutoLayoutUtils.arrangeNodes(parts);
          return {
            'name': c['name'],
            // 戻り値の並び（現行は連結成分の順に並べ替える）も残す
            'positions': [
              for (final p in arranged) [p.id, p.x, p.y],
            ],
          };
        }(),
    ];
    File(output).writeAsStringSync(jsonEncode(result));
  });
}
