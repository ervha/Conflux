import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../providers/simulation_controller.dart';
import 'sim_log_sheet.dart';

class SimControlBar extends StatelessWidget {
  const SimControlBar({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final simController = context.watch<SimulationController>();
    final isSimMode = simController.isSimulationMode;
    final speed = simController.speedMultiplier;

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
            const SizedBox(width: 8),
            PopupMenuButton<double>(
              initialValue: speed,
              tooltip: 'シミュレーション速度',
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
              onSelected: (val) => simController.setSpeedMultiplier(val),
              itemBuilder: (ctx) => [
                const PopupMenuItem(value: 0.5, child: Text('0.5x (低速)')),
                const PopupMenuItem(value: 1.0, child: Text('1.0x (標準)')),
                const PopupMenuItem(value: 2.0, child: Text('2.0x (倍速)')),
                const PopupMenuItem(value: 5.0, child: Text('5.0x (高速)')),
              ],
            ),
            const SizedBox(width: 8),
            OutlinedButton.icon(
              icon: const Icon(Icons.refresh_rounded, size: 18),
              label: const Text('状態リセット'),
              onPressed: () => simController.resetAllStates(),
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
                      simController.eventLogs.clear();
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
