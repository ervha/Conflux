import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../core/utils/circuit_optimizer_utils.dart';
import '../../../../providers/connect_provider.dart';

class CircuitOptimizerDialog extends StatelessWidget {
  const CircuitOptimizerDialog({super.key});

  static void show(BuildContext context) {
    showDialog(
      context: context,
      builder: (ctx) => const CircuitOptimizerDialog(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();
    final parts = provider.currentSpaceParts;
    final suggestions = CircuitOptimizerUtils.analyzeCircuit(parts);

    final highCount = suggestions.where((s) => s.severity == OptimizationSeverity.high).length;
    final medCount = suggestions.where((s) => s.severity == OptimizationSeverity.medium).length;
    final lowCount = suggestions.where((s) => s.severity == OptimizationSeverity.low).length;

    return AlertDialog(
      title: Row(
        children: [
          Icon(Icons.auto_fix_high_rounded, color: colorScheme.primary),
          const SizedBox(width: 10),
          const Expanded(
            child: Text(
              '回路最適化アナライザー',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18),
            ),
          ),
        ],
      ),
      content: SizedBox(
        width: 550,
        height: 480,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // サマリーバー
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: colorScheme.surfaceContainerHighest,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Row(
                children: [
                  _buildBadge(context, '削減・重要', highCount, Colors.red.shade700),
                  const SizedBox(width: 8),
                  _buildBadge(context, 'CH節約', medCount, Colors.orange.shade800),
                  const SizedBox(width: 8),
                  _buildBadge(context, '設定改善', lowCount, Colors.blue.shade700),
                  const Spacer(),
                  Text(
                    '提案計 ${suggestions.length}件',
                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Expanded(
              child: suggestions.isEmpty
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.check_circle_outline_rounded,
                              size: 56, color: Colors.green.shade600),
                          const SizedBox(height: 12),
                          const Text(
                            '最適化の提案はありません！',
                            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'パーツ数・チャンネル利用ともに非常にスマートに最適化されています。',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 12,
                              color: colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    )
                  : ListView.separated(
                      itemCount: suggestions.length,
                      separatorBuilder: (context, index) => const SizedBox(height: 8),
                      itemBuilder: (ctx, idx) {
                        final s = suggestions[idx];
                        Color badgeColor = Colors.blue.shade700;
                        String badgeLabel = '設定改善';
                        if (s.severity == OptimizationSeverity.high) {
                          badgeColor = Colors.red.shade700;
                          badgeLabel = 'パーツ削減';
                        } else if (s.severity == OptimizationSeverity.medium) {
                          badgeColor = Colors.orange.shade800;
                          badgeLabel = 'CH節約';
                        }

                        return Card(
                          elevation: 0,
                          color: colorScheme.surfaceContainerHigh,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(10),
                            side: BorderSide(
                              color: badgeColor.withValues(alpha: 0.3),
                            ),
                          ),
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                          horizontal: 6, vertical: 2),
                                      decoration: BoxDecoration(
                                        color: badgeColor.withValues(alpha: 0.15),
                                        borderRadius: BorderRadius.circular(4),
                                        border: Border.all(color: badgeColor),
                                      ),
                                      child: Text(
                                        badgeLabel,
                                        style: TextStyle(
                                          color: badgeColor,
                                          fontSize: 11,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        s.title,
                                        style: const TextStyle(
                                          fontWeight: FontWeight.bold,
                                          fontSize: 14,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  s.description,
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: colorScheme.onSurfaceVariant,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                Container(
                                  padding: const EdgeInsets.all(8),
                                  decoration: BoxDecoration(
                                    color: colorScheme.surface,
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                  child: Row(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Icon(Icons.lightbulb_outline_rounded,
                                          size: 15, color: Colors.amber.shade700),
                                      const SizedBox(width: 6),
                                      Expanded(
                                        child: Text(
                                          s.suggestedAction,
                                          style: TextStyle(
                                            fontSize: 11,
                                            color: colorScheme.onSurface,
                                            fontWeight: FontWeight.w500,
                                          ),
                                        ),
                                      ),
                                    ],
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
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('閉じる'),
        ),
      ],
    );
  }

  Widget _buildBadge(BuildContext context, String label, int count, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.15),
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(
        '$label: $count',
        style: TextStyle(
          color: color,
          fontSize: 12,
          fontWeight: FontWeight.bold,
        ),
      ),
    );
  }
}
