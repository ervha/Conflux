import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../providers/connect_provider.dart';

class SpaceSelectorBar extends StatelessWidget {
  const SpaceSelectorBar({super.key});

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<ConnectProvider>();
    final spaces = provider.spaces;
    final currentSpace = provider.currentSpace;
    final colorScheme = Theme.of(context).colorScheme;

    return Container(
      height: 48,
      margin: const EdgeInsets.symmetric(vertical: 4),
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        itemCount: spaces.length + 1,
        separatorBuilder: (_, _) => const SizedBox(width: 8),
        itemBuilder: (context, index) {
          if (index == spaces.length) {
            return ActionChip(
              avatar: Icon(Icons.add, size: 18, color: colorScheme.primary),
              label: const Text('スペース追加'),
              onPressed: () => _showAddSpaceDialog(context),
            );
          }

          final spaceName = spaces[index];
          final isSelected = spaceName == currentSpace;

          return InputChip(
            selected: isSelected,
            showCheckmark: false,
            label: Text(
              spaceName,
              style: TextStyle(
                fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
                color: isSelected
                    ? colorScheme.onSecondaryContainer
                    : colorScheme.onSurfaceVariant,
              ),
            ),
            backgroundColor: colorScheme.surfaceContainerHigh,
            selectedColor: colorScheme.secondaryContainer,
            onPressed: () => provider.selectSpace(spaceName),
            onDeleted: spaces.length > 1
                ? () => _showDeleteSpaceDialog(context, spaceName)
                : null,
            deleteIcon: Icon(Icons.close, size: 16, color: colorScheme.error),
            avatar: isSelected
                ? Icon(Icons.layers_rounded,
                    size: 16, color: colorScheme.primary)
                : null,
          );
        },
      ),
    );
  }

  void _showAddSpaceDialog(BuildContext context) {
    final controller = TextEditingController(
      text: 'スペース${context.read<ConnectProvider>().spaces.length + 1}',
    );

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('新しいスペースを追加'),
        content: TextField(
          controller: controller,
          autofocus: true,
          decoration: const InputDecoration(
            labelText: 'スペース名',
            hintText: '例: クリエイティブスペース1',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('キャンセル'),
          ),
          FilledButton(
            onPressed: () {
              final name = controller.text.trim();
              if (name.isNotEmpty) {
                context.read<ConnectProvider>().addSpace(name);
                Navigator.pop(ctx);
              }
            },
            child: const Text('追加'),
          ),
        ],
      ),
    );
  }

  void _showDeleteSpaceDialog(BuildContext context, String spaceName) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('スペースを削除'),
        content: Text('「$spaceName」とこれに含まれるすべてのパーツを削除しますか？'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('キャンセル'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(context).colorScheme.error,
              foregroundColor: Theme.of(context).colorScheme.onError,
            ),
            onPressed: () {
              context.read<ConnectProvider>().deleteSpace(spaceName);
              Navigator.pop(ctx);
            },
            child: const Text('削除'),
          ),
        ],
      ),
    );
  }
}
