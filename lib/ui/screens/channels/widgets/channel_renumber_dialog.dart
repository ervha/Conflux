import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../providers/connect_provider.dart';

class ChannelRenumberDialog extends StatefulWidget {
  const ChannelRenumberDialog({super.key});

  static void show(BuildContext context) {
    showDialog(
      context: context,
      builder: (ctx) => const ChannelRenumberDialog(),
    );
  }

  @override
  State<ChannelRenumberDialog> createState() => _ChannelRenumberDialogState();
}

class _ChannelRenumberDialogState extends State<ChannelRenumberDialog> {
  int _offsetValue = 10;
  final TextEditingController _offsetController = TextEditingController(text: '10');
  final TextEditingController _fromChController = TextEditingController(text: '1');
  final TextEditingController _toChController = TextEditingController(text: '11');
  int _mode = 0; // 0: 全体オフセットシフト, 1: 範囲リナンバー

  @override
  void dispose() {
    _offsetController.dispose();
    _fromChController.dispose();
    _toChController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();
    final spaceName = provider.currentSpace;
    final matrix = provider.getChannelMatrix();
    final usedChannels = matrix.keys.toList()..sort();

    return AlertDialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      title: Row(
        children: [
          Icon(Icons.auto_mode_rounded, color: colorScheme.primary),
          const SizedBox(width: 8),
          const Text('チャンネル一括リナンバー'),
        ],
      ),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '「$spaceName」で使用中の全 ${usedChannels.length} 個のチャンネルを一括でシフトまたは再割り当てします。',
              style: TextStyle(fontSize: 12.5, color: colorScheme.onSurfaceVariant),
            ),
            const SizedBox(height: 14),

            // 現在の使用中チャンネルプレビュー
            if (usedChannels.isNotEmpty) ...[
              const Text(
                '現在使用中のチャンネル:',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 6),
              Wrap(
                spacing: 4,
                runSpacing: 4,
                children: usedChannels.take(12).map((ch) {
                  final chColor = ChannelColors.getColor(ch);
                  return Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(
                      color: chColor.withValues(alpha: 0.15),
                      borderRadius: BorderRadius.circular(4),
                      border: Border.all(color: chColor.withValues(alpha: 0.4)),
                    ),
                    child: Text(
                      'CH ${ch.toString().padLeft(3, "0")}',
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.bold,
                        color: chColor,
                      ),
                    ),
                  );
                }).toList(),
              ),
              if (usedChannels.length > 12) ...[
                const SizedBox(height: 4),
                Text(
                  '他 ${usedChannels.length - 12} 個のチャンネル',
                  style: TextStyle(fontSize: 10.5, color: colorScheme.onSurfaceVariant),
                ),
              ],
              const SizedBox(height: 14),
            ],

            // モード切替
            SegmentedButton<int>(
              segments: const [
                ButtonSegment(value: 0, label: Text('一括シフト (+/-)')),
                ButtonSegment(value: 1, label: Text('単一置換')),
              ],
              selected: {_mode},
              onSelectionChanged: (val) {
                setState(() {
                  _mode = val.first;
                });
              },
            ),
            const SizedBox(height: 16),

            if (_mode == 0) ...[
              TextField(
                controller: _offsetController,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: 'シフトするオフセット値 (例: +10 または -5)',
                  hintText: '10',
                  border: OutlineInputBorder(),
                ),
                onChanged: (val) {
                  final parsed = int.tryParse(val);
                  if (parsed != null) {
                    setState(() {
                      _offsetValue = parsed;
                    });
                  }
                },
              ),
              const SizedBox(height: 8),
              if (usedChannels.isNotEmpty) ...[
                Text(
                  'シフト後プレビュー: CH ${usedChannels.first.toString().padLeft(3, "0")} → CH ${(usedChannels.first + _offsetValue).clamp(1, 999).toString().padLeft(3, "0")}',
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.bold,
                    color: colorScheme.primary,
                  ),
                ),
              ],
            ] else ...[
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _fromChController,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: '置換前 CH',
                        hintText: '1',
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                  const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 8),
                    child: Icon(Icons.arrow_forward_rounded),
                  ),
                  Expanded(
                    child: TextField(
                      controller: _toChController,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: '置換後 CH',
                        hintText: '11',
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          child: const Text('キャンセル'),
          onPressed: () => Navigator.pop(context),
        ),
        FilledButton(
          child: const Text('リナンバー実行'),
          onPressed: () async {
            if (_mode == 0) {
              final offset = int.tryParse(_offsetController.text.trim()) ?? _offsetValue;
              if (offset != 0) {
                await provider.shiftChannels(offset: offset);
                if (context.mounted) {
                  Navigator.pop(context);
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text('全チャンネルを $offset シフトしました')),
                  );
                }
              }
            } else {
              final fromCh = int.tryParse(_fromChController.text.trim());
              final toCh = int.tryParse(_toChController.text.trim());
              if (fromCh != null && toCh != null && fromCh != toCh) {
                await provider.replaceChannel(fromCh, toCh);
                if (context.mounted) {
                  Navigator.pop(context);
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text('CH $fromCh を CH $toCh に置換しました')),
                  );
                }
              }
            }
          },
        ),
      ],
    );
  }
}
