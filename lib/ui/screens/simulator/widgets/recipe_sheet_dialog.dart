import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import '../../../../core/utils/recipe_sheet_exporter.dart';
import '../../../../providers/connect_provider.dart';

class RecipeSheetDialog extends StatefulWidget {
  const RecipeSheetDialog({super.key});

  static void show(BuildContext context) {
    showDialog(
      context: context,
      builder: (ctx) => const RecipeSheetDialog(),
    );
  }

  @override
  State<RecipeSheetDialog> createState() => _RecipeSheetDialogState();
}

class _RecipeSheetDialogState extends State<RecipeSheetDialog> {
  final Set<String> _checkedParts = {};

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;
    final provider = context.watch<ConnectProvider>();
    final spaceName = provider.currentSpace;
    final parts = provider.currentSpaceParts;

    final progress = parts.isEmpty ? 0.0 : _checkedParts.length / parts.length;

    return Dialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: Container(
        width: 600,
        height: MediaQuery.of(context).size.height * 0.8,
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(Icons.assignment_outlined, color: colorScheme.primary, size: 24),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '配線設計図 & レシピシート',
                        style: theme.textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      Text(
                        '「$spaceName」の設定手順チェックリスト (${_checkedParts.length}/${parts.length} 完了)',
                        style: TextStyle(
                          fontSize: 11.5,
                          color: colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.close_rounded),
                  onPressed: () => Navigator.pop(context),
                ),
              ],
            ),
            const SizedBox(height: 8),
            LinearProgressIndicator(
              value: progress,
              backgroundColor: colorScheme.surfaceContainerHighest,
              borderRadius: BorderRadius.circular(4),
            ),
            const SizedBox(height: 12),
            const Divider(height: 1),
            Expanded(
              child: parts.isEmpty
                  ? Center(
                      child: Text(
                        'このスペースにはパーツが登録されていません',
                        style: TextStyle(color: colorScheme.onSurfaceVariant),
                      ),
                    )
                  : ListView.builder(
                      itemCount: parts.length,
                      itemBuilder: (ctx, idx) {
                        final p = parts[idx];
                        final isDone = _checkedParts.contains(p.id);

                        return Card(
                          margin: const EdgeInsets.symmetric(vertical: 6),
                          elevation: 0,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(10),
                            side: BorderSide(
                              color: isDone
                                  ? colorScheme.primary.withValues(alpha: 0.5)
                                  : colorScheme.outlineVariant.withValues(alpha: 0.5),
                            ),
                          ),
                          color: isDone
                              ? colorScheme.primaryContainer.withValues(alpha: isDark ? 0.2 : 0.4)
                              : isDark
                                  ? const Color(0xFF22252A)
                                  : colorScheme.surfaceContainerLowest,
                          child: CheckboxListTile(
                            value: isDone,
                            onChanged: (val) {
                              setState(() {
                                if (val == true) {
                                  _checkedParts.add(p.id);
                                } else {
                                  _checkedParts.remove(p.id);
                                }
                              });
                            },
                            title: Row(
                              children: [
                                Text(
                                  '${idx + 1}. ${p.partName}',
                                  style: TextStyle(
                                    fontWeight: FontWeight.bold,
                                    decoration: isDone ? TextDecoration.lineThrough : null,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 6, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: colorScheme.secondaryContainer,
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                  child: Text(
                                    p.cubeType,
                                    style: TextStyle(
                                      fontSize: 10,
                                      color: colorScheme.onSecondaryContainer,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            subtitle: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const SizedBox(height: 4),
                                Text(
                                  '初期: 表示[${p.isVisible ? "ON" : "OFF"}] 接触[${p.isTouchable ? "ON" : "OFF"}] アクセス[${p.isAccessible ? "ON" : "OFF"}] 送受信[${p.initialDisabled ? "OFF" : "ON"}]',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: colorScheme.onSurfaceVariant,
                                  ),
                                ),
                                if (p.connects.isNotEmpty) ...[
                                  const SizedBox(height: 4),
                                  Wrap(
                                    spacing: 4,
                                    runSpacing: 4,
                                    children: p.connects.map((c) {
                                      final dir = c.isSend ? '↑' : '↓';
                                      return Container(
                                        padding: const EdgeInsets.symmetric(
                                            horizontal: 5, vertical: 2),
                                        decoration: BoxDecoration(
                                          color: colorScheme.surfaceContainerHighest,
                                          borderRadius: BorderRadius.circular(4),
                                        ),
                                        child: Text(
                                          'CH ${c.formattedChannel} $dir ${c.typeLabel}',
                                          style: const TextStyle(fontSize: 10.5),
                                        ),
                                      );
                                    }).toList(),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        );
                      },
                    ),
            ),
            const Divider(height: 1),
            const SizedBox(height: 10),
            Row(
              children: [
                OutlinedButton.icon(
                  icon: const Icon(Icons.copy_rounded, size: 16),
                  label: const Text('Markdownコピー'),
                  onPressed: () {
                    final md = RecipeSheetExporter.generateMarkdown(
                      spaceName: spaceName,
                      parts: parts,
                    );
                    Clipboard.setData(ClipboardData(text: md));
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('レシピMarkdownをクリップボードにコピーしました')),
                    );
                  },
                ),
                const Spacer(),
                FilledButton.icon(
                  icon: const Icon(Icons.share_rounded, size: 16),
                  label: const Text('HTML共有/印刷'),
                  onPressed: () async {
                    await RecipeSheetExporter.exportAndShareRecipeHtml(
                      spaceName: spaceName,
                      parts: parts,
                    );
                  },
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
