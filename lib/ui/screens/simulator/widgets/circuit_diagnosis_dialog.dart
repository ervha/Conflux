import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../providers/connect_provider.dart';

class CircuitDiagnosisDialog extends StatelessWidget {
  const CircuitDiagnosisDialog({super.key});

  static void show(BuildContext context) {
    showDialog(
      context: context,
      builder: (ctx) => const CircuitDiagnosisDialog(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();
    final report = provider.getCircuitDiagnosis();

    final score = report.healthScore;
    final scoreColor = score >= 80
        ? Colors.green
        : score >= 50
            ? Colors.orange
            : colorScheme.error;

    return AlertDialog(
      title: Row(
        children: [
          Icon(Icons.health_and_safety_rounded, color: scoreColor),
          const SizedBox(width: 8),
          const Text('回路診断レポート'),
        ],
      ),
      content: SizedBox(
        width: double.maxFinite,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: scoreColor.withValues(alpha: 0.1),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: scoreColor.withValues(alpha: 0.3)),
                ),
                child: Row(
                  children: [
                    Stack(
                      alignment: Alignment.center,
                      children: [
                        CircularProgressIndicator(
                          value: score / 100,
                          backgroundColor: scoreColor.withValues(alpha: 0.2),
                          color: scoreColor,
                          strokeWidth: 6,
                        ),
                        Text(
                          '$score%',
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 12,
                            color: scoreColor,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            score == 100
                                ? '回路健全性: 極めて良好'
                                : score >= 80
                                    ? '回路健全性: 良好'
                                    : score >= 50
                                        ? '回路健全性: 要確認'
                                        : '回路健全性: 重大警告あり',
                            style: TextStyle(
                              fontWeight: FontWeight.bold,
                              color: scoreColor,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            report.items.isEmpty
                                ? '無限ループやシグナル競合は見つかりませんでした。'
                                : '${report.items.length}件の診断項目が検出されました。',
                            style: TextStyle(
                              fontSize: 12,
                              color: colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              if (report.items.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 20),
                  child: Column(
                    children: [
                      const Icon(Icons.check_circle_outline_rounded,
                          size: 48, color: Colors.green),
                      const SizedBox(height: 8),
                      Text(
                        '問題は検出されませんでした',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          color: colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                )
              else
                ListView.separated(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  itemCount: report.items.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (ctx, idx) {
                    final item = report.items[idx];
                    final itemColor =
                        item.isError ? colorScheme.error : Colors.orange;

                    return Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: itemColor.withValues(alpha: 0.08),
                        borderRadius: BorderRadius.circular(8),
                        border:
                            Border.all(color: itemColor.withValues(alpha: 0.2)),
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(
                            item.isError
                                ? Icons.error_outline_rounded
                                : Icons.warning_amber_rounded,
                            color: itemColor,
                            size: 20,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  item.title,
                                  style: TextStyle(
                                    fontWeight: FontWeight.bold,
                                    fontSize: 13,
                                    color: itemColor,
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  item.description,
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: colorScheme.onSurfaceVariant,
                                  ),
                                ),
                                if (item.relatedChannel != null) ...[
                                  const SizedBox(height: 6),
                                  InkWell(
                                    onTap: () {
                                      provider.setFocusedChannel(
                                          item.relatedChannel);
                                      Navigator.pop(context);
                                    },
                                    child: Text(
                                      'CH ${item.relatedChannel.toString().padLeft(3, "0")} をシミュレーターでフォーカス >',
                                      style: TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.bold,
                                        color: colorScheme.primary,
                                      ),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
            ],
          ),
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
}
