import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../core/utils/circuit_stress_test_utils.dart';
import '../../../../providers/connect_provider.dart';

class CircuitStressTestDialog extends StatelessWidget {
  const CircuitStressTestDialog({super.key});

  static void show(BuildContext context) {
    showDialog(
      context: context,
      builder: (ctx) => const CircuitStressTestDialog(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();
    final parts = provider.currentSpaceParts;
    final results = CircuitStressTestUtils.runAllStressTests(parts);

    final failedCount = results.where((r) => r.status == StressTestStatus.failed).length;
    final warnCount = results.where((r) => r.status == StressTestStatus.warning).length;
    final passCount = results.where((r) => r.status == StressTestStatus.passed).length;

    return AlertDialog(
      title: Row(
        children: [
          Icon(Icons.biotech_rounded, color: colorScheme.primary),
          const SizedBox(width: 10),
          const Expanded(
            child: Text(
              '回路ストレステスト・バグ診断',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18),
            ),
          ),
        ],
      ),
      content: SizedBox(
        width: 580,
        height: 500,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // サマリーステータス
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: colorScheme.surfaceContainerHighest,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Row(
                children: [
                  _buildResultBadge('合格', passCount, Colors.green.shade700),
                  const SizedBox(width: 8),
                  _buildResultBadge('注意・懸念', warnCount, Colors.amber.shade800),
                  const SizedBox(width: 8),
                  _buildResultBadge('重大な不具合', failedCount, Colors.red.shade700),
                  const Spacer(),
                  Text(
                    '検証項目: ${results.length}項目',
                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 12),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Expanded(
              child: ListView.separated(
                itemCount: results.length,
                separatorBuilder: (context, index) => const SizedBox(height: 10),
                itemBuilder: (ctx, idx) {
                  final r = results[idx];

                  IconData statusIcon = Icons.check_circle_rounded;
                  Color statusColor = Colors.green.shade600;
                  String statusLabel = '合格 (PASS)';

                  if (r.status == StressTestStatus.failed) {
                    statusIcon = Icons.cancel_rounded;
                    statusColor = Colors.red.shade700;
                    statusLabel = '不具合検出 (FAIL)';
                  } else if (r.status == StressTestStatus.warning) {
                    statusIcon = Icons.warning_amber_rounded;
                    statusColor = Colors.amber.shade800;
                    statusLabel = '注意・警告 (WARN)';
                  }

                  return Card(
                    elevation: 0,
                    color: colorScheme.surfaceContainerHigh,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                      side: BorderSide(
                        color: statusColor.withValues(alpha: 0.4),
                      ),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Icon(statusIcon, color: statusColor, size: 20),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  r.testName,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.bold,
                                    fontSize: 14,
                                  ),
                                ),
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 6, vertical: 2),
                                decoration: BoxDecoration(
                                  color: statusColor.withValues(alpha: 0.15),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: Text(
                                  statusLabel,
                                  style: TextStyle(
                                    color: statusColor,
                                    fontSize: 10,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            r.description,
                            style: TextStyle(
                              fontSize: 11,
                              color: colorScheme.onSurfaceVariant,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(8),
                            decoration: BoxDecoration(
                              color: colorScheme.surface,
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              r.details,
                              style: TextStyle(
                                fontSize: 12,
                                color: colorScheme.onSurface,
                              ),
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

  Widget _buildResultBadge(String label, int count, Color color) {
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
