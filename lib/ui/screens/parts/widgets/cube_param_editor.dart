import 'package:flutter/material.dart';
import '../../../../core/constants/cube_constants.dart';

class CubeParamEditor extends StatelessWidget {
  final String cubeType;
  final int delaySeconds;
  final int targetCount;
  final int timerSeconds;
  final int timerSendSeconds;
  final String textEffect;
  final String soundEffect;
  final int teleportNum;
  final String mineDirection;
  final int mineReturnTime;
  final int mineDistance;
  final String actionType;

  final ValueChanged<int> onDelayChanged;
  final ValueChanged<int> onTargetCountChanged;
  final ValueChanged<int> onTimerSecondsChanged;
  final ValueChanged<int> onTimerSendSecondsChanged;
  final ValueChanged<String> onTextEffectChanged;
  final ValueChanged<String> onSoundEffectChanged;
  final ValueChanged<int> onTeleportNumChanged;
  final ValueChanged<String> onMineDirectionChanged;
  final ValueChanged<int> onMineReturnTimeChanged;
  final ValueChanged<int> onMineDistanceChanged;
  final ValueChanged<String> onActionTypeChanged;

  const CubeParamEditor({
    super.key,
    required this.cubeType,
    required this.delaySeconds,
    required this.targetCount,
    required this.timerSeconds,
    required this.timerSendSeconds,
    required this.textEffect,
    required this.soundEffect,
    required this.teleportNum,
    required this.mineDirection,
    required this.mineReturnTime,
    required this.mineDistance,
    required this.actionType,
    required this.onDelayChanged,
    required this.onTargetCountChanged,
    required this.onTimerSecondsChanged,
    required this.onTimerSendSecondsChanged,
    required this.onTextEffectChanged,
    required this.onSoundEffectChanged,
    required this.onTeleportNumChanged,
    required this.onMineDirectionChanged,
    required this.onMineReturnTimeChanged,
    required this.onMineDistanceChanged,
    required this.onActionTypeChanged,
  });

  @override
  Widget build(BuildContext context) {
    if (cubeType == CubeType.delay) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: TextFormField(
          initialValue: delaySeconds.toString(),
          decoration: const InputDecoration(
            labelText: '遅延時間 (1〜300秒)',
            suffixText: '秒',
          ),
          keyboardType: TextInputType.number,
          onChanged: (val) {
            final parsed = int.tryParse(val) ?? 1;
            onDelayChanged(parsed.clamp(1, 300));
          },
        ),
      );
    }

    if (cubeType == CubeType.counter) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: TextFormField(
          initialValue: targetCount.toString(),
          decoration: const InputDecoration(
            labelText: '目標カウント数 (1〜30回)',
            suffixText: '回',
          ),
          keyboardType: TextInputType.number,
          onChanged: (val) {
            final parsed = int.tryParse(val) ?? 2;
            onTargetCountChanged(parsed.clamp(1, 30));
          },
        ),
      );
    }

    if (cubeType == CubeType.timerA || cubeType == CubeType.timerB) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(
          children: [
            Expanded(
              child: TextFormField(
                initialValue: timerSeconds.toString(),
                decoration: const InputDecoration(
                  labelText: 'タイマー秒数変化',
                  suffixText: '秒',
                ),
                keyboardType: TextInputType.number,
                onChanged: (val) {
                  final parsed = int.tryParse(val) ?? 10;
                  onTimerSecondsChanged(parsed.clamp(1, 600));
                },
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: TextFormField(
                initialValue: timerSendSeconds.toString(),
                decoration: const InputDecoration(
                  labelText: '送信までの秒数',
                  suffixText: '秒',
                ),
                keyboardType: TextInputType.number,
                onChanged: (val) {
                  final parsed = int.tryParse(val) ?? 0;
                  onTimerSendSecondsChanged(parsed.clamp(0, 600));
                },
              ),
            ),
          ],
        ),
      );
    }

    if (cubeType == CubeType.textEffect) {
      const options = [
        'GOAL',
        'CLEAR',
        'GAME OVER',
        'SUCCESS',
        'FAILURE',
        'START',
        'TIME UP'
      ];
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: DropdownButtonFormField<String>(
          initialValue: options.contains(textEffect) ? textEffect : 'GOAL',
          decoration: const InputDecoration(
            labelText: 'テキスト演出種類',
          ),
          items: options
              .map((e) => DropdownMenuItem(value: e, child: Text(e)))
              .toList(),
          onChanged: (val) {
            if (val != null) onTextEffectChanged(val);
          },
        ),
      );
    }

    if (cubeType.startsWith(CubeType.soundA) ||
        cubeType.startsWith(CubeType.soundB)) {
      final options = cubeType.startsWith(CubeType.soundA)
          ? ['正解', 'ハズレ', 'クエストクリア']
          : ['歓声', '拍手', 'ブーイング'];
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: DropdownButtonFormField<String>(
          initialValue:
              options.contains(soundEffect) ? soundEffect : options.first,
          decoration: const InputDecoration(
            labelText: 'サウンド演出 (SE)',
          ),
          items: options
              .map((e) => DropdownMenuItem(value: e, child: Text(e)))
              .toList(),
          onChanged: (val) {
            if (val != null) onSoundEffectChanged(val);
          },
        ),
      );
    }

    if (cubeType == CubeType.teleporter) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: TextFormField(
          initialValue: teleportNum.toString(),
          decoration: const InputDecoration(
            labelText: '連動テレポーター番号 (1〜10)',
            suffixText: '番',
          ),
          keyboardType: TextInputType.number,
          onChanged: (val) {
            final parsed = int.tryParse(val) ?? 1;
            onTeleportNumChanged(parsed.clamp(1, 10));
          },
        ),
      );
    }

    if (cubeType == CubeType.floatingMine) {
      const directions = ['移動しない', '左から右', '右から左', '下から上', '上から下'];
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Column(
          children: [
            DropdownButtonFormField<String>(
              initialValue: directions.contains(mineDirection)
                  ? mineDirection
                  : '移動しない',
              decoration: const InputDecoration(
                labelText: '移動方向',
              ),
              items: directions
                  .map((e) => DropdownMenuItem(value: e, child: Text(e)))
                  .toList(),
              onChanged: (val) {
                if (val != null) onMineDirectionChanged(val);
              },
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    initialValue: mineReturnTime.toString(),
                    decoration: const InputDecoration(
                      labelText: '復帰時間',
                      suffixText: '秒',
                    ),
                    keyboardType: TextInputType.number,
                    onChanged: (val) {
                      final parsed = int.tryParse(val) ?? 3;
                      onMineReturnTimeChanged(parsed.clamp(0, 10));
                    },
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextFormField(
                    initialValue: mineDistance.toString(),
                    decoration: const InputDecoration(
                      labelText: '移動距離',
                    ),
                    keyboardType: TextInputType.number,
                    onChanged: (val) {
                      final parsed = int.tryParse(val) ?? 5;
                      onMineDistanceChanged(parsed.clamp(1, 30));
                    },
                  ),
                ),
              ],
            ),
          ],
        ),
      );
    }

    if (cubeType == CubeType.actionArea) {
      const actions = ['設定しない', 'ジャンプ', '攻撃', 'ステップ'];
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: DropdownButtonFormField<String>(
          initialValue: actions.contains(actionType) ? actionType : '設定しない',
          decoration: const InputDecoration(
            labelText: '送信条件になるアクション',
          ),
          items: actions
              .map((e) => DropdownMenuItem(value: e, child: Text(e)))
              .toList(),
          onChanged: (val) {
            if (val != null) onActionTypeChanged(val);
          },
        ),
      );
    }

    return const SizedBox.shrink();
  }
}
