import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../providers/connect_provider.dart';
import '../../../../providers/simulation_controller.dart';
import 'circuit_optimizer_dialog.dart';
import 'circuit_stress_test_dialog.dart';
import 'sim_log_sheet.dart';
import 'sim_timeline_sheet.dart';

class SimControlBar extends StatelessWidget {
  const SimControlBar({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final simController = context.watch<SimulationController>();
    final connectProvider = context.watch<ConnectProvider>();

    final isSimMode = simController.isSimulationMode;
    final isPaused = simController.isPaused;
    final speed = simController.speedMultiplier;
    final focusedChannel = connectProvider.focusedChannel;

    final matrix = connectProvider.getChannelMatrix();
    final channels = matrix.keys.toList()..sort();

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      decoration: BoxDecoration(
        color: colorScheme.surface,
        border: Border(
          bottom: BorderSide(color: colorScheme.outlineVariant),
        ),
      ),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          children: [
            FilledButton.tonalIcon(
              icon: Icon(
                isSimMode ? Icons.stop_rounded : Icons.play_arrow_rounded,
                color: isSimMode ? colorScheme.error : colorScheme.primary,
              ),
              label: Text(
                isSimMode ? 'シミュレーション: ON' : 'シミュレーション: OFF',
                style: TextStyle(
                  fontWeight: FontWeight.bold,
                  color: isSimMode ? colorScheme.error : colorScheme.primary,
                ),
              ),
              style: FilledButton.styleFrom(
                backgroundColor: isSimMode
                    ? colorScheme.errorContainer
                    : colorScheme.primaryContainer,
              ),
              onPressed: () => simController.toggleSimulationMode(),
            ),
            if (isSimMode) ...[
              const SizedBox(width: 8),
              IconButton.filledTonal(
                icon: Icon(
                  isPaused ? Icons.play_arrow_rounded : Icons.pause_rounded,
                  size: 20,
                ),
                tooltip: isPaused ? 'シミュレーション再開' : '一時停止',
                onPressed: () => simController.togglePause(),
              ),
              const SizedBox(width: 8),
              IconButton.filledTonal(
                icon: const Icon(
                  Icons.skip_next_rounded,
                  size: 20,
                ),
                tooltip: '1シグナル / 1ステップ進める (デバッグ実行)',
                onPressed: () => simController.stepSignal(),
              ),
            ],
            const SizedBox(width: 8),
            PopupMenuButton<double>(
              initialValue: speed,
              tooltip: 'シミュレーション速度',
              onSelected: (val) => simController.setSpeedMultiplier(val),
              itemBuilder: (ctx) => [
                const PopupMenuItem(value: 0.5, child: Text('0.5x (低速)')),
                const PopupMenuItem(value: 1.0, child: Text('1.0x (標準)')),
                const PopupMenuItem(value: 2.0, child: Text('2.0x (倍速)')),
                const PopupMenuItem(value: 5.0, child: Text('5.0x (高速)')),
              ],
              child: Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                decoration: BoxDecoration(
                  color: colorScheme.surfaceContainerHigh,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.speed_rounded, size: 16),
                    const SizedBox(width: 4),
                    Text(
                      '${speed}x',
                      style: const TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 13,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(width: 8),
            PopupMenuButton<int>(
              tooltip: 'チャンネルフォーカス',
              onSelected: (val) {
                if (val == -1) {
                  connectProvider.setFocusedChannel(null);
                } else {
                  connectProvider.setFocusedChannel(val);
                }
              },
              itemBuilder: (ctx) => [
                CheckedPopupMenuItem<int>(
                  checked: focusedChannel == null,
                  value: -1,
                  child: const Text('全チャンネル表示'),
                ),
                ...channels.map((ch) {
                  final formatted = ch.toString().padLeft(3, '0');
                  final memo = connectProvider.getChannelMemo(ch);
                  return CheckedPopupMenuItem<int>(
                    checked: focusedChannel == ch,
                    value: ch,
                    child: Text(memo.isNotEmpty
                        ? 'CH $formatted: $memo'
                        : 'CH $formatted'),
                  );
                }),
              ],
              child: Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                decoration: BoxDecoration(
                  color: focusedChannel != null
                      ? colorScheme.primaryContainer
                      : colorScheme.surfaceContainerHigh,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      Icons.filter_center_focus_rounded,
                      size: 16,
                      color: focusedChannel != null
                          ? colorScheme.onPrimaryContainer
                          : null,
                    ),
                    const SizedBox(width: 4),
                    Text(
                      focusedChannel != null
                          ? 'CH ${focusedChannel.toString().padLeft(3, "0")}'
                          : 'フォーカス',
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 13,
                        color: focusedChannel != null
                            ? colorScheme.onPrimaryContainer
                            : null,
                      ),
                    ),
                    if (focusedChannel != null) ...[
                      const SizedBox(width: 4),
                      GestureDetector(
                        onTap: () {
                          connectProvider.setFocusedChannel(null);
                        },
                        child: Icon(
                          Icons.close_rounded,
                          size: 16,
                          color: colorScheme.onPrimaryContainer,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            const SizedBox(width: 8),
            OutlinedButton.icon(
              icon: const Icon(Icons.refresh_rounded, size: 18),
              label: const Text('リセット'),
              onPressed: () => simController.resetAllStates(),
            ),
            const SizedBox(width: 8),
            IconButton.filledTonal(
              icon: const Icon(Icons.auto_fix_high_rounded, size: 18),
              tooltip: '回路最適化アナライザー (パーツ削減・CH節約)',
              onPressed: () => CircuitOptimizerDialog.show(context),
            ),
            const SizedBox(width: 8),
            IconButton.filledTonal(
              icon: const Icon(Icons.biotech_rounded, size: 18),
              tooltip: '回路ストレステスト・バグ診断 (連打・ループ・リセット検証)',
              onPressed: () => CircuitStressTestDialog.show(context),
            ),
            const SizedBox(width: 8),
            Badge(
              label: Text(simController.historySnapshots.length.toString()),
              isLabelVisible: simController.historySnapshots.length > 1,
              child: IconButton.filledTonal(
                icon: const Icon(Icons.history_rounded, size: 18),
                tooltip: 'タイムライン / リプレイ',
                onPressed: () => SimTimelineSheet.show(context),
              ),
            ),
            const SizedBox(width: 8),
            Badge(
              label: Text(simController.eventLogs.length.toString()),
              isLabelVisible: simController.eventLogs.isNotEmpty,
              child: IconButton.filledTonal(
                icon: const Icon(Icons.receipt_long_rounded, size: 18),
                tooltip: 'シミュレーションログ',
                onPressed: () {
                  SimLogSheet.show(
                    context,
                    logs: simController.eventLogs,
                    onClear: () {
                      simController.resetAllStates();
                      Navigator.pop(context);
                    },
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}
