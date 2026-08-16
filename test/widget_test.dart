import 'package:flutter_test/flutter_test.dart';
import 'package:connect_app/core/constants/cube_constants.dart';
import 'package:connect_app/core/utils/file_io_utils.dart';
import 'package:connect_app/core/utils/validation_utils.dart';
import 'package:connect_app/models/connect_item.dart';
import 'package:connect_app/models/part_item.dart';

void main() {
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
}
