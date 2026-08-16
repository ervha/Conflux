import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:connect_app/core/constants/cube_constants.dart';
import 'package:connect_app/core/utils/auto_layout_utils.dart';
import 'package:connect_app/core/utils/circuit_analyzer_utils.dart';
import 'package:connect_app/core/utils/circuit_group_utils.dart';
import 'package:connect_app/core/utils/file_io_utils.dart';
import 'package:connect_app/core/utils/validation_utils.dart';
import 'package:connect_app/models/connect_item.dart';
import 'package:connect_app/models/part_item.dart';
import 'package:connect_app/providers/connect_provider.dart';
import 'package:connect_app/providers/simulation_controller.dart';
import 'package:connect_app/repositories/connect_repository.dart';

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

    test('Channel Memo should be saved and retrieved', () async {
      await provider.setChannelMemo(5, 'ボス部屋ゲート');
      expect(provider.getChannelMemo(5), 'ボス部屋ゲート');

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
      await provider.setChannelMemo(1, 'メインゲート');

      await provider.cloneSpace(originalSpace, '複製スペース');
      expect(provider.spaces.contains('複製スペース'), true);
      expect(provider.currentSpace, '複製スペース');

      final clonedParts = provider.currentSpaceParts;
      expect(clonedParts.isNotEmpty, true);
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

    test('ConnectProvider Preset and Base64 Quick Sharing test', () async {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      final repo = ConnectRepository(prefs);
      final provider = ConnectProvider(repo);

      expect(provider.allPresets.isNotEmpty, true);
      final firstPreset = provider.allPresets.first;

      await provider.applyPreset(
        firstPreset,
        createNewSpace: true,
        newSpaceName: 'プリセット検証スペース',
      );

      expect(provider.spaces.contains('プリセット検証スペース'), true);
      expect(provider.currentSpace, 'プリセット検証スペース');
      expect(provider.currentSpaceParts.length, firstPreset.parts.length);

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

      final groups = CircuitGroupUtils.findConnectedGroups([pA, pB]);
      expect(groups.length, 1);
      expect(groups.first.parts.length, 2);
      expect(groups.first.channels.contains(1), true);
      expect(groups.first.channels.contains(2), true);

      final groupArranged = CircuitGroupUtils.arrangeByGroups([pA, pB]);
      expect(groupArranged.length, 2);
    });
  });
}
