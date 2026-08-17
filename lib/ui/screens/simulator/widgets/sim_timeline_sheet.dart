import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../providers/simulation_controller.dart';

class SimTimelineSheet extends StatelessWidget {
  const SimTimelineSheet({super.key});

  static void show(BuildContext context) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => const SimTimelineSheet(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;
    final simController = context.watch<SimulationController>();

    final snapshots = simController.historySnapshots;
    final currentIndex = simController.currentHistoryIndex;
    final totalSteps = snapshots.length;

    return Container(
      height: MediaQuery.of(context).size.height * 0.55,
      decoration: BoxDecoration(
        color: isDark ? const Color(0xFF1E2024) : Colors.white,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.3),
            blurRadius: 16,
            offset: const Offset(0, -4),
          ),
        ],
      ),
      child: Column(
        children: [
          // ハンドルバー & ヘッダー
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Column(
              children: [
                Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: colorScheme.outlineVariant,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Icon(Icons.history_rounded, color: colorScheme.primary, size: 22),
                    const SizedBox(width: 8),
                    Text(
                      '実行履歴 & タイムライン リプレイ',
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const Spacer(),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: colorScheme.secondaryContainer,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        totalSteps > 0 ? '${currentIndex + 1} / $totalSteps ステップ' : '履歴なし',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.bold,
                          color: colorScheme.onSecondaryContainer,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),

          const Divider(height: 1),

          // シークバー & コントロールボタン
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            child: Column(
              children: [
                if (totalSteps > 1) ...[
                  Slider(
                    value: currentIndex.clamp(0, totalSteps - 1).toDouble(),
                    min: 0,
                    max: (totalSteps - 1).toDouble(),
                    divisions: totalSteps - 1,
                    label: 'ステップ ${currentIndex + 1}',
                    onChanged: (val) {
                      simController.seekHistory(val.round());
                    },
                  ),
                ],
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    IconButton.filledTonal(
                      icon: const Icon(Icons.first_page_rounded),
                      tooltip: '最初へ巻き戻し',
                      onPressed: totalSteps > 0 && currentIndex > 0
                          ? () => simController.seekHistory(0)
                          : null,
                    ),
                    const SizedBox(width: 8),
                    IconButton.filledTonal(
                      icon: const Icon(Icons.fast_rewind_rounded),
                      tooltip: '1ステップ戻す',
                      onPressed: totalSteps > 0 && currentIndex > 0
                          ? () => simController.stepBack()
                          : null,
                    ),
                    const SizedBox(width: 12),
                    IconButton.filled(
                      icon: const Icon(Icons.fast_forward_rounded),
                      tooltip: '1ステップ進める',
                      onPressed: totalSteps > 0 && currentIndex < totalSteps - 1
                          ? () => simController.stepForward()
                          : null,
                    ),
                    const SizedBox(width: 8),
                    IconButton.filledTonal(
                      icon: const Icon(Icons.last_page_rounded),
                      tooltip: '最新状態へジャンプ',
                      onPressed: totalSteps > 0 && currentIndex < totalSteps - 1
                          ? () => simController.seekHistory(totalSteps - 1)
                          : null,
                    ),
                  ],
                ),
              ],
            ),
          ),

          const Divider(height: 1),

          // 時系列イベント一覧リスト
          Expanded(
            child: snapshots.isEmpty
                ? Center(
                    child: Text(
                      'シミュレーションを開始すると、ここに時系列の実行ログが記録されます',
                      style: TextStyle(color: colorScheme.onSurfaceVariant, fontSize: 13),
                    ),
                  )
                : ListView.builder(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                    itemCount: snapshots.length,
                    itemBuilder: (ctx, idx) {
                      final snapshot = snapshots[idx];
                      final isSelected = idx == currentIndex;
                      final event = snapshot.triggerEvent;
                      final timeStr = DateFormat('HH:mm:ss.S').format(snapshot.timestamp);

                      final chColor = event != null
                          ? ChannelColors.getColor(event.channelNumber)
                          : colorScheme.outline;

                      return InkWell(
                        onTap: () => simController.seekHistory(idx),
                        borderRadius: BorderRadius.circular(8),
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 6),
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          decoration: BoxDecoration(
                            color: isSelected
                                ? colorScheme.primaryContainer.withValues(alpha: isDark ? 0.35 : 0.6)
                                : isDark
                                    ? const Color(0xFF26292E)
                                    : const Color(0xFFF8FAFC),
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(
                              color: isSelected
                                  ? colorScheme.primary
                                  : colorScheme.outlineVariant.withValues(alpha: 0.4),
                              width: isSelected ? 1.5 : 1.0,
                            ),
                          ),
                          child: Row(
                            children: [
                              Container(
                                width: 24,
                                height: 24,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: isSelected
                                      ? colorScheme.primary
                                      : colorScheme.surfaceContainerHighest,
                                  shape: BoxShape.circle,
                                ),
                                child: Text(
                                  '${idx + 1}',
                                  style: TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.bold,
                                    color: isSelected
                                        ? colorScheme.onPrimary
                                        : colorScheme.onSurfaceVariant,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              if (event != null) ...[
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 6, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: chColor,
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                  child: Text(
                                    'CH ${event.formattedChannel}',
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontSize: 10,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    event.actionLabel,
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
                                    ),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                              ] else ...[
                                const Expanded(
                                  child: Text(
                                    '初期状態スナップショット',
                                    style: TextStyle(fontSize: 12, fontStyle: FontStyle.italic),
                                  ),
                                ),
                              ],
                              const SizedBox(width: 6),
                              Text(
                                timeStr,
                                style: TextStyle(
                                  fontSize: 10,
                                  color: colorScheme.onSurfaceVariant,
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}
