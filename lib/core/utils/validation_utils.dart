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
    final maxReceive = CubeType.getMaxReceiveLimit(cubeType);

    int sendCount = 0;
    int receiveCount = 0;
    int sendOnCount = 0;
    int sendOffCount = 0;

    for (final c in connects) {
      if (c.isSend) {
        sendCount++;
        if (c.type == ConnectDefinitions.sendOn) sendOnCount++;
        if (c.type == ConnectDefinitions.sendOff) sendOffCount++;
      } else if (!ConnectDefinitions.isBasicStateReceiveType(c.type)) {
        receiveCount++;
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
        errors.add('「送信: オンになる」は最大 1 個まで設定可能です。');
      }
      if (sendOffCount > 1) {
        errors.add('「送信: オフになる」は最大 1 個まで設定可能です。');
      }
    }

    if (receiveCount > maxReceive) {
      if (cubeType == CubeType.logicAnd) {
        errors.add('混合キューブの受信設定は最大 2 個までです。（現在: $receiveCount 個）');
      } else {
        errors.add('「$cubeType」の受信設定は最大 $maxReceive 個までです。（現在: $receiveCount 個）');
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
