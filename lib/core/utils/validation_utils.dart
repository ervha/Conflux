import '../../models/connect_item.dart';
import '../../models/part_item.dart';
import '../constants/cube_constants.dart';

class ValidationUtils {
  static List<String> validatePart({
    required String partName,
    required String cubeType,
    required List<ConnectItem> connects,
  }) {
    final errors = <String>[];

    if (partName.trim().isEmpty) {
      errors.add('パーツ名を入力してください。');
    }

    final maxSend = CubeType.getMaxSendLimit(cubeType);

    int sendCount = 0;
    int sendOnCount = 0;
    int sendOffCount = 0;

    final typeCounts = <String, int>{};

    for (final c in connects) {
      typeCounts[c.type] = (typeCounts[c.type] ?? 0) + 1;

      if (c.isSend) {
        sendCount++;
        if (c.type == ConnectDefinitions.sendOn) sendOnCount++;
        if (c.type == ConnectDefinitions.sendOff) sendOffCount++;
      }

      final ch = c.channelInt;
      if (ch < 1 || ch > 999) {
        errors.add('チャンネル番号は 001〜999 の範囲で指定してください。');
      }
    }

    if (sendCount > maxSend) {
      if (cubeType == CubeType.random) {
        errors.add('ランダムキューブの送信設定は最大 5 個までです。（現在: $sendCount 個）');
      } else if (cubeType == CubeType.buttonOrSwitch) {
        errors.add('ボタン・スイッチの送信設定は最大 2 個までです。（現在: $sendCount 個）');
      } else {
        errors.add('「$cubeType」の送信設定は最大 $maxSend 個までです。（現在: $sendCount 個）');
      }
    }

    if (cubeType == CubeType.buttonOrSwitch) {
      if (sendOnCount > 1) {
        errors.add('「送信: オンになる時」は最大 1 個まで設定可能です。');
      }
      if (sendOffCount > 1) {
        errors.add('「送信: オフになる時」は最大 1 個まで設定可能です。');
      }
    }

    // 混合キューブの条件1・条件2の上限チェック（各1個まで）
    if (cubeType == CubeType.logicAnd) {
      final cond1Count = typeCounts[ConnectDefinitions.receiveCond1] ?? 0;
      final cond2Count = typeCounts[ConnectDefinitions.receiveCond2] ?? 0;
      if (cond1Count > 1) {
        errors.add('混合キューブの「動作: 受信 (条件1)」は最大 1 個まで設定可能です。');
      }
      if (cond2Count > 1) {
        errors.add('混合キューブの「動作: 受信 (条件2)」は最大 1 個まで設定可能です。');
      }
    }

    // 各動作タイプ（受信動作・基本状態設定等）の重複設定チェック（同じ種別は2つ以上設定不可）
    for (final entry in typeCounts.entries) {
      final type = entry.key;
      final count = entry.value;

      if (!ConnectDefinitions.isSendType(type) && count > 1) {
        final label = ConnectDefinitions.getLabel(type);
        errors.add('「$label」は 1 パーツにつき最大 1 個までしか設定できません。（現在: $count 個）');
      }
    }

    return errors;
  }

  static List<String> validatePartsList(List<PartItem> parts) {
    final errors = <String>[];
    for (final p in parts) {
      final partErrors = validatePart(
        partName: p.partName,
        cubeType: p.cubeType,
        connects: p.connects,
      );
      if (partErrors.isNotEmpty) {
        errors.add('${p.partName}: ${partErrors.join(", ")}');
      }
    }
    return errors;
  }
}
