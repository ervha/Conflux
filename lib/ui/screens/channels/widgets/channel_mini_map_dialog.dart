import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../providers/connect_provider.dart';

class ChannelMiniMapDialog extends StatefulWidget {
  const ChannelMiniMapDialog({super.key});

  static void show(BuildContext context) {
    showDialog(
      context: context,
      builder: (ctx) => const ChannelMiniMapDialog(),
    );
  }

  @override
  State<ChannelMiniMapDialog> createState() => _ChannelMiniMapDialogState();
}

class _ChannelMiniMapDialogState extends State<ChannelMiniMapDialog> {
  int _rangeStart = 1;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();
    final matrix = provider.getChannelMatrix();

    final totalUsed = matrix.length;

    return AlertDialog(
      title: Row(
        children: [
          const Icon(Icons.grid_view_rounded),
          const SizedBox(width: 8),
          const Text('チャンネルマップ (CH 1-999)'),
          const Spacer(),
          Text(
            '使用: $totalUsed / 999',
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.normal,
              color: colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
      content: SizedBox(
        width: double.maxFinite,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (int start = 1; start <= 901; start += 100) ...[
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        label: Text(
                          '$start-${(start + 99).clamp(1, 999)}',
                          style: const TextStyle(fontSize: 11),
                        ),
                        selected: _rangeStart == start,
                        onSelected: (selected) {
                          if (selected) {
                            setState(() => _rangeStart = start);
                          }
                        },
                      ),
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 12),
            Container(
              height: 280,
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: colorScheme.surfaceContainerHighest.withValues(alpha: 0.3),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: colorScheme.outlineVariant),
              ),
              child: GridView.builder(
                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 10,
                  mainAxisSpacing: 4,
                  crossAxisSpacing: 4,
                  childAspectRatio: 1.0,
                ),
                itemCount: 100,
                itemBuilder: (ctx, index) {
                  final ch = _rangeStart + index;
                  if (ch > 999) return const SizedBox.shrink();

                  final isUsed = matrix.containsKey(ch);
                  final isFocused = provider.focusedChannel == ch;
                  final info = matrix[ch];
                  final memo = provider.getChannelMemo(ch);
                  final color = isUsed ? ChannelColors.getColor(ch) : null;

                  return Tooltip(
                    message: isUsed
                        ? 'CH ${ch.toString().padLeft(3, "0")}: ${memo.isNotEmpty ? memo : "使用中"}'
                        : 'CH ${ch.toString().padLeft(3, "0")}: 空き',
                    child: InkWell(
                      borderRadius: BorderRadius.circular(4),
                      onTap: () {
                        provider.setFocusedChannel(isFocused ? null : ch);
                      },
                      child: Container(
                        decoration: BoxDecoration(
                          color: isUsed
                              ? color!.withValues(alpha: isFocused ? 1.0 : 0.7)
                              : colorScheme.surfaceContainerHighest,
                          borderRadius: BorderRadius.circular(4),
                          border: Border.all(
                            color: isFocused
                                ? colorScheme.primary
                                : isUsed
                                    ? (info?.isConnected ?? false
                                        ? Colors.green
                                        : colorScheme.error)
                                    : Colors.transparent,
                            width: isFocused ? 2.0 : 1.0,
                          ),
                        ),
                        alignment: Alignment.center,
                        child: Text(
                          ch.toString(),
                          style: TextStyle(
                            fontSize: 9,
                            fontWeight: isUsed ? FontWeight.bold : FontWeight.normal,
                            color: isUsed
                                ? Colors.white
                                : colorScheme.onSurfaceVariant.withValues(alpha: 0.6),
                          ),
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
              children: [
                _buildLegendItem(Colors.green, '接続良好'),
                _buildLegendItem(colorScheme.error, '警告・未接続'),
                _buildLegendItem(colorScheme.surfaceContainerHighest, '空き'),
              ],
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

  Widget _buildLegendItem(Color color, String label) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 10,
          height: 10,
          decoration: BoxDecoration(
            color: color,
            borderRadius: BorderRadius.circular(2),
          ),
        ),
        const SizedBox(width: 4),
        Text(label, style: const TextStyle(fontSize: 11)),
      ],
    );
  }
}
