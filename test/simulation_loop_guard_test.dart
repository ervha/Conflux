import 'package:flutter_test/flutter_test.dart';
import 'package:connect_app/core/constants/cube_constants.dart';
import 'package:connect_app/models/connect_item.dart';
import 'package:connect_app/models/part_item.dart';
import 'package:connect_app/providers/simulation_controller.dart';

ConnectItem _conn(String id, String type, int channel) =>
    ConnectItem(id: id, type: type, channelNumber: '$channel');

PartItem _part(
  String id,
  List<ConnectItem> connects, {
  String cubeType = CubeType.commonOther,
  int targetCount = 2,
}) =>
    PartItem(
      id: id,
      space: 'スペース1',
      partName: id,
      cubeType: cubeType,
      targetCount: targetCount,
      connects: connects,
    );

/// recv チャンネルを受けて、すぐ send チャンネルへ流す中継パーツ
PartItem _relay(String id, {required int recv, required int send}) => _part(id, [
      _conn('${id}_r', ConnectDefinitions.receive, recv),
      _conn('${id}_s', ConnectDefinitions.send, send),
    ]);

SimulationController _start(List<PartItem> parts) {
  final controller = SimulationController();
  controller.updateParts(parts);
  controller.toggleSimulationMode();
  // ティッカーだけ止める。dispose すると、後続テストの実行中に発火する
  // ハイライト解除の遅延処理が破棄済みコントローラーへ通知して失敗する。
  addTearDown(controller.toggleSimulationMode);
  return controller;
}

/// CH 001 を1回送ると [count] 個のカウンターが1件ずつ受信する回路
List<PartItem> _fanOut(int count) => [
      _part('source', [_conn('s', ConnectDefinitions.send, 1)]),
      for (var i = 0; i < count; i++)
        _part('counter$i', [
          _conn('c${i}_r', ConnectDefinitions.incrementCount, 1),
        ], cubeType: CubeType.counter, targetCount: 5),
    ];

int _countedCounters(SimulationController c) =>
    c.nodeStates.values.where((s) => s.currentCount == 1).length;

int _receivedCount(SimulationController c, String partId) =>
    c.eventLogs.where((e) => e.toPartId == partId).length;

void main() {
  group('ゼロ遅延ループの打ち切り', () {
    test('2パーツの相互ループでも伝播が終了する', () {
      final a = _relay('a', recv: 2, send: 1);
      final b = _relay('b', recv: 1, send: 2);
      final controller = _start([a, b]);

      controller.triggerPartChannelSend(a, a.connects[1]);

      // b が受信 → a が受信 → b への2回目の受信は打ち切られる
      expect(_receivedCount(controller, 'b'), 1);
      expect(_receivedCount(controller, 'a'), 1);
    });

    test('自分の送信を自分で受ける自己ループでも伝播が終了する', () {
      final self = _relay('self', recv: 1, send: 1);
      final controller = _start([self]);

      controller.triggerPartChannelSend(self, self.connects[1]);

      expect(_receivedCount(controller, 'self'), 1);
    });

    test('演出終了送信を挟むループでも伝播が終了する', () {
      final effect = _part('effect', [
        _conn('e_r', ConnectDefinitions.receive, 1),
        _conn('e_s', ConnectDefinitions.sendEffectEnd, 2),
      ], cubeType: CubeType.textEffect);
      final back = _relay('back', recv: 2, send: 1);
      final controller = _start([effect, back]);

      controller.triggerPartChannelSend(back, back.connects[1]);

      expect(_receivedCount(controller, 'back'), 1);
    });

    test('打ち切り状態は次の伝播に持ち越さない', () {
      final a = _relay('a', recv: 2, send: 1);
      final b = _relay('b', recv: 1, send: 2);
      final controller = _start([a, b]);

      controller.triggerPartChannelSend(a, a.connects[1]);
      controller.triggerPartChannelSend(a, a.connects[1]);

      expect(_receivedCount(controller, 'b'), 2);
    });

    test('同じパーツでも別の受信設定からの再入は通す', () {
      final a = _part('a', [
        _conn('a_r1', ConnectDefinitions.receive, 1),
        _conn('a_r3', ConnectDefinitions.receive, 3),
        _conn('a_s', ConnectDefinitions.send, 2),
      ]);
      final b = _relay('b', recv: 2, send: 3);
      final source = _part('source', [_conn('s', ConnectDefinitions.send, 1)]);
      final controller = _start([source, a, b]);

      controller.triggerPartChannelSend(source, source.connects[0]);

      // a は ch1 と ch3 の2回受信してから打ち切られる
      expect(_receivedCount(controller, 'a'), 2);
    });
  });

  group('1回の伝播あたりの上限', () {
    const limit = SimulationController.maxEventsPerPropagation;

    test('上限ちょうどの受信は打ち切らない', () {
      final parts = _fanOut(limit);
      final controller = _start(parts);

      controller.triggerPartChannelSend(parts.first, parts.first.connects[0]);

      expect(_countedCounters(controller), limit);
      expect(
        controller.eventLogs.where((e) => e.actionLabel.contains('打ち切り')),
        isEmpty,
      );
    });

    test('上限を超える受信は打ち切り、ログに残す', () {
      final parts = _fanOut(limit + 5);
      final controller = _start(parts);

      controller.triggerPartChannelSend(parts.first, parts.first.connects[0]);

      expect(_countedCounters(controller), limit);
      expect(controller.eventLogs.last.actionLabel, contains('打ち切り'));
      expect(controller.eventLogs.last.actionLabel, contains('$limit件'));
      expect(
        controller.eventLogs.where((e) => e.actionLabel.contains('打ち切り')),
        hasLength(1),
      );
    });

    test('経路が急増するループは上限で終了し、打ち切りログが最後に残る', () {
      // 全パーツが CH 001 を受けて CH 001 へ送るため、循環の打ち切りだけでは経路が階乗で増える
      final relays = [
        for (var i = 0; i < 8; i++) _relay('relay$i', recv: 1, send: 1),
      ];
      final controller = _start(relays);

      controller.triggerPartChannelSend(relays[0], relays[0].connects[1]);

      expect(controller.eventLogs.last.actionLabel, contains('打ち切り'));
    });

    test('打ち切りは次の伝播に持ち越さない', () {
      final relays = [
        for (var i = 0; i < 8; i++) _relay('relay$i', recv: 1, send: 1),
      ];
      final source = _part('source', [_conn('s', ConnectDefinitions.send, 9)]);
      final target = _part('target', [_conn('t', ConnectDefinitions.receive, 9)]);
      final controller = _start([...relays, source, target]);

      controller.triggerPartChannelSend(relays[0], relays[0].connects[1]);
      controller.triggerPartChannelSend(source, source.connects[0]);

      expect(_receivedCount(controller, 'target'), 1);
    });
  });

  group('ループでない回路の挙動は変えない', () {
    test('2経路が合流するカウンターは1回の操作で2回数える', () {
      final source = _part('source', [_conn('s', ConnectDefinitions.send, 1)]);
      final left = _relay('left', recv: 1, send: 2);
      final right = _relay('right', recv: 1, send: 2);
      final counter = _part('counter', [
        _conn('c_r', ConnectDefinitions.incrementCount, 2),
      ], cubeType: CubeType.counter, targetCount: 5);
      final controller = _start([source, left, right, counter]);

      controller.triggerPartChannelSend(source, source.connects[0]);

      expect(controller.nodeStates['counter']!.currentCount, 2);
    });

    test('1回の操作で条件1・2が両方届く混合キューブは成立する', () {
      final source = _part('source', [_conn('s', ConnectDefinitions.send, 1)]);
      final left = _relay('left', recv: 1, send: 2);
      final right = _relay('right', recv: 1, send: 3);
      final and = _part('and', [
        _conn('and_r1', ConnectDefinitions.receiveCond1, 2),
        _conn('and_r2', ConnectDefinitions.receiveCond2, 3),
        _conn('and_s', ConnectDefinitions.sendLogicSatisfied, 4),
      ], cubeType: CubeType.logicAnd);
      final goal = _part('goal', [_conn('g_r', ConnectDefinitions.receive, 4)]);
      final controller = _start([source, left, right, and, goal]);

      controller.triggerPartChannelSend(source, source.connects[0]);

      expect(_receivedCount(controller, 'goal'), 1);
    });

    test('ディレイを挟むループは遅延が明けるたびに回り続ける', () {
      final delay = _part('delay', [
        _conn('d_r', ConnectDefinitions.receive, 1),
        _conn('d_s', ConnectDefinitions.sendDelayElapsed, 2),
      ], cubeType: CubeType.delay);
      final back = _relay('back', recv: 2, send: 1);
      final controller = _start([delay, back]);

      controller.triggerPartChannelSend(back, back.connects[1]);
      for (var i = 0; i < 3; i++) {
        controller.stepSignal();
      }

      expect(_receivedCount(controller, 'back'), 3);
      expect(controller.nodeStates['delay']!.isDelayPending, true);
    });
  });
}
