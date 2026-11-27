// 現行の SimulationController で cases.json を実行し、結果を書き出す。
// 本体は変更しない。リポジトリ直下で実行する:
//   flutter test prototype/parity/export_dart_traces_test.dart
// 入出力先は環境変数 PARITY_CASES / PARITY_OUT で差し替えられる。
import 'dart:convert';
import 'dart:io';

import 'package:connect_app/models/part_item.dart';
import 'package:connect_app/models/simulation_state.dart';
import 'package:connect_app/providers/simulation_controller.dart';
import 'package:flutter_test/flutter_test.dart';

/// 順序は shared.ts の NODE_FIELDS と一致させる。
List<Object> _dumpNode(NodeSimulationState n) => [
      n.isEnabled,
      n.isVisible,
      n.isTouchable,
      n.isAccessible,
      n.isPoweredOn,
      n.currentCount,
      n.currentTimerSeconds,
      n.isTimerRunning,
      n.isDelayPending,
      n.delayProgress,
      n.isLogicCondition1Met,
      n.isLogicCondition2Met,
      n.hasSentOnce,
      n.currentDisplayMessage,
    ];

Map<String, Object> _dumpNodes(Map<String, NodeSimulationState> nodes) =>
    {for (final e in nodes.entries) e.key: _dumpNode(e.value)};

List<PartItem> _parts(dynamic raw) => (raw as List<dynamic>)
    .map((e) => PartItem.fromJson(e as Map<String, dynamic>))
    .toList();

Map<String, Object> _runCase(Map<String, dynamic> testCase) {
  var parts = _parts(testCase['parts']);
  final controller = SimulationController();
  controller.updateParts(parts);
  controller.toggleSimulationMode();

  PartItem? find(String id) {
    for (final p in parts) {
      if (p.id == id) return p;
    }
    return null;
  }

  final steps = <Object>[];
  for (final raw in testCase['ops'] as List<dynamic>) {
    final op = raw as Map<String, dynamic>;
    final target = op['part'] == null ? null : find(op['part'] as String);
    final index = op['connect'] as int?;
    final hasConnect =
        target != null && index != null && index < target.connects.length;
    switch (op['op'] as String) {
      case 'send':
        if (hasConnect) {
          controller.triggerPartChannelSend(target, target.connects[index]);
        }
      case 'receive':
        if (hasConnect) {
          controller.triggerPartChannelReceive(target, target.connects[index]);
        }
      case 'userTrigger':
        if (target != null) controller.userTriggerPart(target);
      case 'step':
        controller.stepSignal();
      case 'stepBack':
        controller.stepBack();
      case 'stepForward':
        controller.stepForward();
      case 'seek':
        controller.seekHistory(op['index'] as int);
      case 'toggleMode':
        controller.toggleSimulationMode();
      case 'togglePause':
        controller.togglePause();
      case 'sync':
        parts = _parts(op['parts']);
        controller.syncWithParts(parts);
      default:
        throw StateError('unknown op ${op['op']}');
    }
    steps.add({
      'nodes': _dumpNodes(controller.nodeStates),
      'logs': [
        for (final e in controller.eventLogs)
          [e.channelNumber, e.fromPartId, e.toPartId, e.signalType, e.actionLabel],
      ],
      'historyLength': controller.historySnapshots.length,
      'historyIndex': controller.currentHistoryIndex,
      'isPaused': controller.isPaused,
      'isSimulationMode': controller.isSimulationMode,
    });
  }

  final history = [
    for (final s in controller.historySnapshots) _dumpNodes(s.nodeStates),
  ];
  // ティッカーだけ止める。dispose すると、ハイライト解除の遅延処理が失敗する
  if (controller.isSimulationMode) controller.toggleSimulationMode();
  return {'name': testCase['name'] as String, 'steps': steps, 'history': history};
}

void main() {
  test('現行エンジンの実行結果を書き出す', () {
    final env = Platform.environment;
    final input = env['PARITY_CASES'] ?? 'prototype/parity/fixtures/cases.json';
    final output =
        env['PARITY_OUT'] ?? 'prototype/parity/fixtures/dart-traces.json.gz';
    final cases = jsonDecode(File(input).readAsStringSync()) as List<dynamic>;
    final traces = [
      for (final c in cases) _runCase(c as Map<String, dynamic>),
    ];
    final json = utf8.encode(jsonEncode(traces));
    File(output).writeAsBytesSync(
        output.endsWith('.gz') ? gzip.encode(json) : json);
  });
}
