import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:connect_app/core/constants/cube_constants.dart';
import 'package:connect_app/core/utils/auto_layout_utils.dart';
import 'package:connect_app/core/utils/circuit_analyzer_utils.dart';
import 'package:connect_app/core/utils/circuit_optimizer_utils.dart';
import 'package:connect_app/core/utils/circuit_stress_test_utils.dart';
import 'package:connect_app/core/utils/file_io_utils.dart';
import 'package:connect_app/core/utils/validation_utils.dart';
import 'package:connect_app/models/connect_item.dart';
import 'package:connect_app/models/live_room.dart';
import 'package:connect_app/models/part_item.dart';
import 'package:connect_app/providers/connect_provider.dart';
import 'package:connect_app/providers/simulation_controller.dart';
import 'package:connect_app/repositories/connect_repository.dart';
import 'package:connect_app/services/live_room_service.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('Connect App Models and Utils Tests', () {
    test('ConnectItem serialization and formatted channel test', () {
      final item = ConnectItem(
        id: '1',
        type: ConnectDefinitions.send,
        label: 'テスト送信',
        channelNumber: '5',
      );

      expect(item.formattedChannel, '005');
      expect(item.isSend, true);
      expect(item.isReceive, false);

      final json = item.toJson();
      final fromJson = ConnectItem.fromJson(json);
      expect(fromJson.formattedChannel, '005');
      expect(fromJson.type, ConnectDefinitions.send);
    });

    test('ValidationUtils should detect send limit violation', () {
      final connects = [
        ConnectItem(
          id: '1',
          type: ConnectDefinitions.send,
          channelNumber: '001',
        ),
        ConnectItem(
          id: '2',
          type: ConnectDefinitions.send,
          channelNumber: '002',
        ),
      ];

      final errors = ValidationUtils.validatePart(
        partName: 'ディレイパーツ',
        cubeType: CubeType.delay,
        connects: connects,
      );

      expect(errors.isNotEmpty, true);
      expect(errors.first.contains('送信設定は最大 1 個まで'), true);
    });

    test('ValidationUtils should validate logicAnd condition1/condition2 and duplicate action limits', () {
      final validConnects = [
        ConnectItem(
          id: '1',
          type: ConnectDefinitions.receiveCond1,
          channelNumber: '001',
        ),
        ConnectItem(
          id: '2',
          type: ConnectDefinitions.receiveCond2,
          channelNumber: '002',
        ),
        ConnectItem(
          id: '3',
          type: ConnectDefinitions.enable,
          channelNumber: '003',
        ),
        ConnectItem(
          id: '4',
          type: ConnectDefinitions.show,
          channelNumber: '004',
        ),
      ];

      final noErrors = ValidationUtils.validatePart(
        partName: '混合キューブ',
        cubeType: CubeType.logicAnd,
        connects: validConnects,
      );
      expect(noErrors.isEmpty, true);

      final duplicateConnects = [
        ConnectItem(
          id: '1',
          type: ConnectDefinitions.receiveCond1,
          channelNumber: '001',
        ),
        ConnectItem(
          id: '2',
          type: ConnectDefinitions.receiveCond1,
          channelNumber: '002',
        ),
        ConnectItem(
          id: '3',
          type: ConnectDefinitions.enable,
          channelNumber: '003',
        ),
        ConnectItem(
          id: '4',
          type: ConnectDefinitions.enable,
          channelNumber: '004',
        ),
      ];

      final errors = ValidationUtils.validatePart(
        partName: '混合キューブ',
        cubeType: CubeType.logicAnd,
        connects: duplicateConnects,
      );
      expect(errors.length >= 2, true);
      expect(errors.any((e) => e.contains('条件1')), true);
      expect(errors.any((e) => e.contains('有効化')), true);
    });

    test('FileIOUtils JSON export and import test', () {
      final parts = [
        PartItem(
          id: 'test_1',
          space: 'スペース1',
          partName: 'テストスイッチ',
          cubeType: CubeType.buttonOrSwitch,
          connects: [
            ConnectItem(
              id: 'c1',
              type: ConnectDefinitions.sendOn,
              channelNumber: '010',
            ),
          ],
        ),
      ];

      final jsonStr = FileIOUtils.exportToJson(
        spaces: ['スペース1'],
        parts: parts,
      );

      final parsed = FileIOUtils.parseJson(jsonStr);
      expect(parsed != null, true);
      expect(parsed!['spaces'].length, 1);
      expect((parsed['parts'] as List).length, 1);

      final loadedPart = (parsed['parts'] as List<PartItem>).first;
      expect(loadedPart.partName, 'テストスイッチ');
      expect(loadedPart.connects.first.formattedChannel, '010');
    });
  });

  group('ConnectProvider Advanced Features Tests', () {
    late ConnectProvider provider;

    setUp(() async {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      final repo = ConnectRepository(prefs);
      provider = ConnectProvider(repo);
    });

    test('Channel Memo and FocusedChannel should be saved and retrieved', () async {
      await provider.setChannelMemo(5, 'ボス部屋ゲート');
      expect(provider.getChannelMemo(5), 'ボス部屋ゲート');

      expect(provider.focusedChannel, null);
      provider.setFocusedChannel(5);
      expect(provider.focusedChannel, 5);
      provider.setFocusedChannel(null);
      expect(provider.focusedChannel, null);

      final matrix = provider.getChannelMatrix();
      if (matrix.containsKey(5)) {
        expect(matrix[5]!.memo, 'ボス部屋ゲート');
      }
    });

    test('Shift Channels should offset channel numbers correctly', () async {
      final part = PartItem(
        id: 'shift_test',
        space: provider.currentSpace,
        partName: 'シフト対象',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(
            id: 'c_shift',
            type: ConnectDefinitions.sendOn,
            channelNumber: '005',
          ),
        ],
      );
      await provider.addPart(part);

      final count = await provider.shiftChannels(offset: 10);
      expect(count > 0, true);

      final updated = provider.allParts.firstWhere((p) => p.id == 'shift_test');
      expect(updated.connects.first.formattedChannel, '015');
    });

    test('Replace Channel should substitute specific channel correctly', () async {
      final part = PartItem(
        id: 'replace_test',
        space: provider.currentSpace,
        partName: '置換対象',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(
            id: 'c_rep',
            type: ConnectDefinitions.sendOn,
            channelNumber: '002',
          ),
        ],
      );
      await provider.addPart(part);

      final count = await provider.replaceChannel(2, 50);
      expect(count > 0, true);

      final updated = provider.allParts.firstWhere((p) => p.id == 'replace_test');
      expect(updated.connects.first.formattedChannel, '050');
    });

    test('Clone Space should duplicate all parts and memos', () async {
      final originalSpace = provider.currentSpace;
      await provider.addPart(PartItem(
        id: 'clone_test_part',
        space: originalSpace,
        partName: 'クローン元パーツ',
        cubeType: CubeType.buttonOrSwitch,
      ));
      await provider.setChannelMemo(1, 'メインゲート');

      await provider.cloneSpace(originalSpace, '複製スペース');
      expect(provider.spaces.contains('複製スペース'), true);
      expect(provider.currentSpace, '複製スペース');

      final clonedParts = provider.currentSpaceParts;
      expect(clonedParts.isNotEmpty, true);
      expect(clonedParts.first.partName, 'クローン元パーツ');
      expect(provider.getChannelMemo(1), 'メインゲート');
    });

    test('Batch delete and batch tag should work correctly', () async {
      final p1 = PartItem(
        id: 'p1',
        space: provider.currentSpace,
        partName: 'バッチ1',
        cubeType: CubeType.buttonOrSwitch,
      );
      final p2 = PartItem(
        id: 'p2',
        space: provider.currentSpace,
        partName: 'バッチ2',
        cubeType: CubeType.buttonOrSwitch,
      );
      await provider.addPart(p1);
      await provider.addPart(p2);

      await provider.batchAddTagToParts(['p1', 'p2'], '一括エリア');
      final updatedP1 = provider.allParts.firstWhere((p) => p.id == 'p1');
      expect(updatedP1.tagList.contains('一括エリア'), true);

      await provider.batchDeleteParts(['p1', 'p2']);
      expect(provider.allParts.any((p) => p.id == 'p1'), false);
      expect(provider.allParts.any((p) => p.id == 'p2'), false);
    });

    test('Wiring Checklist toggle and clear tests', () async {
      final p = PartItem(
        id: 'p_check',
        space: provider.currentSpace,
        partName: '配線テストパーツ',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(
            id: 'c_chk_1',
            type: ConnectDefinitions.sendOn,
            channelNumber: '001',
          ),
          ConnectItem(
            id: 'c_chk_2',
            type: ConnectDefinitions.sendOff,
            channelNumber: '002',
          ),
        ],
      );
      await provider.addPart(p);

      expect(provider.checkedConnectIds.contains('c_chk_1'), false);
      await provider.toggleCheckedConnectId('c_chk_1');
      expect(provider.checkedConnectIds.contains('c_chk_1'), true);

      await provider.setAllConnectsChecked(true);
      expect(provider.checkedConnectIds.contains('c_chk_1'), true);
      expect(provider.checkedConnectIds.contains('c_chk_2'), true);

      await provider.clearCheckedConnectIds();
      expect(provider.checkedConnectIds.isEmpty, true);
    });
  });

  group('SimulationController Logic Propagation Tests', () {
    test('Simulation button trigger and counter increment test', () {
      final controller = SimulationController();
      final btn = PartItem(
        id: 'btn_1',
        space: 'スペース1',
        partName: 'スイッチ',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(
            id: 'c1',
            type: ConnectDefinitions.sendOn,
            channelNumber: '001',
          ),
        ],
      );

      final counter = PartItem(
        id: 'cnt_1',
        space: 'スペース1',
        partName: 'カウンター',
        cubeType: CubeType.counter,
        targetCount: 2,
        connects: [
          ConnectItem(
            id: 'c2',
            type: ConnectDefinitions.incrementCount,
            channelNumber: '001',
          ),
          ConnectItem(
            id: 'c3',
            type: ConnectDefinitions.sendCountReached,
            channelNumber: '002',
          ),
        ],
      );

      controller.updateParts([btn, counter]);
      controller.toggleSimulationMode();

      expect(controller.nodeStates['btn_1']!.isPoweredOn, false);
      expect(controller.nodeStates['cnt_1']!.currentCount, 0);

      controller.userTriggerPart(btn);
      expect(controller.nodeStates['btn_1']!.isPoweredOn, true);
      expect(controller.nodeStates['cnt_1']!.currentCount, 1);

      controller.userTriggerPart(btn);
      controller.userTriggerPart(btn);
      expect(controller.nodeStates['cnt_1']!.currentCount, 2);

      controller.togglePause();
      expect(controller.isPaused, true);

      controller.stepTick();
      controller.dispose();
    });

    test('Simulation individual channel send and label reset test', () {
      final controller = SimulationController();
      final p1 = PartItem(
        id: 'p_send_multi',
        space: 'スペース1',
        partName: '複数送信パーツ',
        cubeType: CubeType.commonOther,
        connects: [
          ConnectItem(
            id: 'c_s1',
            type: ConnectDefinitions.send,
            channelNumber: '001',
          ),
          ConnectItem(
            id: 'c_s2',
            type: ConnectDefinitions.send,
            channelNumber: '002',
          ),
        ],
      );

      final logicAnd = PartItem(
        id: 'p_and',
        space: 'スペース1',
        partName: '混合キューブ',
        cubeType: CubeType.logicAnd,
        connects: [
          ConnectItem(
            id: 'c_r1',
            type: ConnectDefinitions.receiveCond1,
            channelNumber: '001',
          ),
          ConnectItem(
            id: 'c_r2',
            type: ConnectDefinitions.receiveCond2,
            channelNumber: '002',
          ),
          ConnectItem(
            id: 'c_reset',
            type: ConnectDefinitions.resetReceived,
            label: 'リセット信号',
            channelNumber: '099',
          ),
        ],
      );

      controller.updateParts([p1, logicAnd]);
      controller.toggleSimulationMode();

      expect(controller.nodeStates['p_and']!.isLogicCondition1Met, false);
      expect(controller.nodeStates['p_and']!.isLogicCondition2Met, false);

      controller.triggerPartChannelSend(p1, p1.connects[0]);
      expect(controller.nodeStates['p_and']!.isLogicCondition1Met, true);
      expect(controller.nodeStates['p_and']!.isLogicCondition2Met, false);
      expect(controller.nodeStates['p_and']!.hasSentOnce, false);

      controller.triggerPartChannelSend(p1, p1.connects[1]);
      expect(controller.nodeStates['p_and']!.isLogicCondition1Met, true);
      expect(controller.nodeStates['p_and']!.isLogicCondition2Met, true);
      expect(controller.nodeStates['p_and']!.hasSentOnce, true);

      controller.triggerPartChannelReceive(logicAnd, logicAnd.connects[2]);
      expect(controller.nodeStates['p_and']!.isLogicCondition1Met, false);
      expect(controller.nodeStates['p_and']!.isLogicCondition2Met, false);
      expect(controller.nodeStates['p_and']!.hasSentOnce, false);
      controller.dispose();
    });

    test('Disabled part should only receive enable signal and ignore others', () {
      final controller = SimulationController();
      final triggerSwitch = PartItem(
        id: 'sw_1',
        space: 'スペース1',
        partName: 'トリガースイッチ',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(
            id: 'c_send_cnt',
            type: ConnectDefinitions.sendOn,
            channelNumber: '010',
          ),
          ConnectItem(
            id: 'c_send_enable',
            type: ConnectDefinitions.sendOn,
            channelNumber: '020',
          ),
        ],
      );

      final disabledCounter = PartItem(
        id: 'cnt_disabled',
        space: 'スペース1',
        partName: '初期無効カウンター',
        cubeType: CubeType.counter,
        initialDisabled: true,
        targetCount: 3,
        connects: [
          ConnectItem(
            id: 'c_recv_cnt',
            type: ConnectDefinitions.incrementCount,
            channelNumber: '010',
          ),
          ConnectItem(
            id: 'c_recv_enable',
            type: ConnectDefinitions.enable,
            channelNumber: '020',
          ),
        ],
      );

      controller.updateParts([triggerSwitch, disabledCounter]);
      controller.toggleSimulationMode();

      final cntState = controller.nodeStates['cnt_disabled']!;
      expect(cntState.isEnabled, false);
      expect(cntState.currentCount, 0);

      controller.triggerPartChannelSend(triggerSwitch, triggerSwitch.connects[0]);
      expect(cntState.isEnabled, false);
      expect(cntState.currentCount, 0);

      controller.triggerPartChannelSend(triggerSwitch, triggerSwitch.connects[1]);
      expect(cntState.isEnabled, true);
      expect(cntState.currentCount, 0);

      controller.triggerPartChannelSend(triggerSwitch, triggerSwitch.connects[0]);
      expect(cntState.currentCount, 1);

      controller.dispose();
    });

    test('ConnectProvider Base64 space export and import test', () async {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      final repo = ConnectRepository(prefs);
      final provider = ConnectProvider(repo);

      final p1 = PartItem(
        id: 'p1',
        space: provider.currentSpace,
        partName: 'スイッチ1',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(
            id: 'c1',
            type: ConnectDefinitions.send,
            label: '送信',
            channelNumber: '001',
          ),
        ],
      );
      await provider.addPart(p1);

      // Base64共有の検証
      final b64 = provider.exportCurrentSpaceAsBase64();
      expect(b64.isNotEmpty, true);

      final imported = await provider.importSpaceFromBase64(
        b64,
        spaceName: 'Base64復元スペース',
      );
      expect(imported, true);
      expect(provider.spaces.contains('Base64復元スペース'), true);
      expect(provider.currentSpace, 'Base64復元スペース');
    });

    test('AutoLayoutUtils and CircuitAnalyzerUtils tests', () {
      final pA = PartItem(
        id: 'p_a',
        space: 'スペース1',
        partName: 'スイッチA',
        cubeType: CubeType.buttonOrSwitch,
        tag: 'ループ回路',
        x: 500,
        y: 500,
        connects: [
          ConnectItem(
            id: 'ca1',
            type: ConnectDefinitions.sendOn,
            channelNumber: '001',
          ),
          ConnectItem(
            id: 'ca2',
            type: ConnectDefinitions.receive,
            channelNumber: '002',
          ),
        ],
      );

      final pB = PartItem(
        id: 'p_b',
        space: 'スペース1',
        partName: 'スイッチB',
        cubeType: CubeType.buttonOrSwitch,
        tag: 'ループ回路',
        x: 100,
        y: 100,
        connects: [
          ConnectItem(
            id: 'cb1',
            type: ConnectDefinitions.receive,
            channelNumber: '001',
          ),
          ConnectItem(
            id: 'cb2',
            type: ConnectDefinitions.sendOn,
            channelNumber: '002',
          ),
        ],
      );

      final report = CircuitAnalyzerUtils.analyzeCircuit([pA, pB]);
      expect(report.hasErrors, true);
      expect(report.items.any((i) => i.title.contains('無限ループ')), true);

      final arranged = AutoLayoutUtils.arrangeNodes([pA, pB]);
      expect(arranged.length, 2);
      expect(arranged.first.x, isNotNull);
    });

    test('findNonOverlappingPosition should place multiple parts without collision', () async {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      final repo = ConnectRepository(prefs);
      final testProvider = ConnectProvider(repo);

      final pos1 = testProvider.findNonOverlappingPosition();
      expect(pos1, const Offset(120.0, 120.0));

      final p1 = PartItem(
        id: 'p_auto_1',
        space: testProvider.currentSpace,
        partName: '自動配置1',
        cubeType: CubeType.buttonOrSwitch,
        x: pos1.dx,
        y: pos1.dy,
      );
      await testProvider.addPart(p1);

      final pos2 = testProvider.findNonOverlappingPosition();
      expect(pos2 != pos1, true);

      final p2 = PartItem(
        id: 'p_auto_2',
        space: testProvider.currentSpace,
        partName: '自動配置2',
        cubeType: CubeType.buttonOrSwitch,
        x: pos2.dx,
        y: pos2.dy,
      );
      await testProvider.addPart(p2);

      final pos3 = testProvider.findNonOverlappingPosition();
      expect(pos3 != pos1 && pos3 != pos2, true);
    });

    test('Simulation timeline replay and snapshot seeking test', () {
      final controller = SimulationController();
      final btn = PartItem(
        id: 'btn_tl',
        space: 'スペース1',
        partName: 'スイッチ',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(
            id: 'c1',
            type: ConnectDefinitions.sendOn,
            channelNumber: '001',
          ),
        ],
      );
      final light = PartItem(
        id: 'light_tl',
        space: 'スペース1',
        partName: 'ライト',
        cubeType: CubeType.commonOther,
        isVisible: true,
        connects: [
          ConnectItem(
            id: 'c2',
            type: ConnectDefinitions.hide,
            channelNumber: '001',
          ),
        ],
      );

      controller.updateParts([btn, light]);
      controller.toggleSimulationMode();

      expect(controller.historySnapshots.length, 1);
      expect(controller.nodeStates['light_tl']?.isVisible, true);

      controller.userTriggerPart(btn);

      expect(controller.historySnapshots.length, 3);
      expect(controller.nodeStates['light_tl']?.isVisible, false);

      controller.seekHistory(0);
      expect(controller.nodeStates['light_tl']?.isVisible, true);

      controller.seekHistory(2);
      expect(controller.nodeStates['light_tl']?.isVisible, false);
    });

    test('LiveRoom model and share url generation test', () {
      final room = LiveRoom(
        roomId: 'AB12CD',
        roomName: '共有ラボ',
        ownerId: 'user_123',
        editCode: 'edt789',
        viewCode: 'viw456',
        currentRole: RoomRole.editor,
        updatedAt: DateTime.now(),
      );

      expect(room.canEdit, true);
      expect(room.roomId, 'AB12CD');

      final editUrl = LiveRoomService.buildShareUrl(
        roomId: room.roomId,
        code: room.editCode,
        isEdit: true,
      );
      expect(editUrl, 'https://ngs.reiun.com/?room=AB12CD&edit=edt789');

      final viewUrl = LiveRoomService.buildShareUrl(
        roomId: room.roomId,
        code: room.viewCode,
        isEdit: false,
      );
      expect(viewUrl, 'https://ngs.reiun.com/?room=AB12CD&view=viw456');

      final viewerRoom = LiveRoom.fromMap(room.toJson(), role: RoomRole.viewer);
      expect(viewerRoom.canEdit, false);
    });

    test('CircuitOptimizerUtils should detect isolated parts and duplicate channels', () {
      final isolated = PartItem(
        id: 'iso',
        space: 'スペース1',
        partName: '孤立パーツ',
        cubeType: CubeType.buttonOrSwitch,
      );

      final sender1 = PartItem(
        id: 's1',
        space: 'スペース1',
        partName: '送信元1',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(id: 'c1', type: ConnectDefinitions.sendOn, channelNumber: '001'),
        ],
      );

      final sender2 = PartItem(
        id: 's2',
        space: 'スペース1',
        partName: '送信元2',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(id: 'c2', type: ConnectDefinitions.sendOn, channelNumber: '002'),
        ],
      );

      final receiver = PartItem(
        id: 'r1',
        space: 'スペース1',
        partName: '共通受信先',
        cubeType: CubeType.commonOther,
        connects: [
          ConnectItem(id: 'rc1', type: ConnectDefinitions.show, channelNumber: '001'),
          ConnectItem(id: 'rc2', type: ConnectDefinitions.show, channelNumber: '002'),
        ],
      );

      final suggestions = CircuitOptimizerUtils.analyzeCircuit([isolated, sender1, sender2, receiver]);
      expect(suggestions.any((s) => s.id.startsWith('isolated_')), true);
      expect(suggestions.any((s) => s.id.startsWith('dup_ch_')), true);
    });

    test('CircuitStressTestUtils should run full test suite and detect zero delay loops', () {
      final p1 = PartItem(
        id: 'loop1',
        space: 'スペース1',
        partName: 'ループ1',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(id: 'c_l1', type: ConnectDefinitions.sendOn, channelNumber: '010'),
          ConnectItem(id: 'c_r1', type: ConnectDefinitions.turnOn, channelNumber: '011'),
        ],
      );

      final p2 = PartItem(
        id: 'loop2',
        space: 'スペース1',
        partName: 'ループ2',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(id: 'c_l2', type: ConnectDefinitions.sendOn, channelNumber: '011'),
          ConnectItem(id: 'c_r2', type: ConnectDefinitions.turnOn, channelNumber: '010'),
        ],
      );

      final results = CircuitStressTestUtils.runAllStressTests([p1, p2]);
      expect(results.length, 4);
      expect(results.any((r) => r.status == StressTestStatus.failed), true);
    });

    test('AutoLayoutUtils should neatly arrange complex branched circuits with horizontal trunk alignment', () {
      final root = PartItem(
        id: 'root',
        space: 'スペース1',
        partName: '赤3',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(id: 'c_r1', type: ConnectDefinitions.sendOn, channelNumber: '001'),
          ConnectItem(id: 'c_r2', type: ConnectDefinitions.sendOn, channelNumber: '002'),
        ],
      );

      final branch1 = PartItem(
        id: 'b1',
        space: 'スペース1',
        partName: '赤3_F',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(id: 'c_b1_in', type: ConnectDefinitions.turnOn, channelNumber: '001'),
          ConnectItem(id: 'c_b1_out', type: ConnectDefinitions.sendOn, channelNumber: '010'),
        ],
      );

      final branch2 = PartItem(
        id: 'b2',
        space: 'スペース1',
        partName: '赤3_T',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(id: 'c_b2_in', type: ConnectDefinitions.turnOn, channelNumber: '002'),
          ConnectItem(id: 'c_b2_out', type: ConnectDefinitions.sendOn, channelNumber: '011'),
        ],
      );

      // 直列チェーン: chain1 -> chain2 -> chain3
      final chain1 = PartItem(
        id: 'ch1',
        space: 'スペース1',
        partName: '青1',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(id: 'c_c1_in', type: ConnectDefinitions.turnOn, channelNumber: '010'),
          ConnectItem(id: 'c_c1_out', type: ConnectDefinitions.sendOn, channelNumber: '020'),
        ],
      );

      final chain2 = PartItem(
        id: 'ch2',
        space: 'スペース1',
        partName: '青2',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(id: 'c_c2_in', type: ConnectDefinitions.turnOn, channelNumber: '020'),
          ConnectItem(id: 'c_c2_out', type: ConnectDefinitions.sendOn, channelNumber: '021'),
        ],
      );

      final chain3 = PartItem(
        id: 'ch3',
        space: 'スペース1',
        partName: '青3',
        cubeType: CubeType.buttonOrSwitch,
        connects: [
          ConnectItem(id: 'c_c3_in', type: ConnectDefinitions.turnOn, channelNumber: '021'),
        ],
      );

      final arranged = AutoLayoutUtils.arrangeNodes([root, branch1, branch2, chain1, chain2, chain3]);
      expect(arranged.length, 6);

      final map = {for (final p in arranged) p.id: p};
      // root は一番左
      expect(map['root']!.x < map['b1']!.x, true);
      // branch は chain1 より左
      expect(map['b1']!.x < map['ch1']!.x, true);
      // chain1, chain2, chain3 は順に右へ進む
      expect(map['ch1']!.x < map['ch2']!.x, true);
      expect(map['ch2']!.x < map['ch3']!.x, true);
      // chain1 と chain2 は水平（Y座標の差が小さい）
      expect((map['ch1']!.y - map['ch2']!.y).abs() <= 50.0, true);
    });
  });
}
