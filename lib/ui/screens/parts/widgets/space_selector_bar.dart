import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../providers/connect_provider.dart';
import '../../simulator/widgets/live_room_dialog.dart';

class SpaceSelectorBar extends StatelessWidget {
  const SpaceSelectorBar({super.key});

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<ConnectProvider>();
    final spaces = provider.spaces;
    final currentSpace = provider.currentSpace;
    final activeRoom = provider.activeLiveRoom;
    final colorScheme = Theme.of(context).colorScheme;

    return Container(
      height: 48,
      margin: const EdgeInsets.symmetric(vertical: 4),
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        itemCount: spaces.length + 2,
        separatorBuilder: (_, _) => const SizedBox(width: 8),
        itemBuilder: (context, index) {
          if (index == spaces.length) {
            return ActionChip(
              avatar: Icon(Icons.add, size: 18, color: colorScheme.primary),
              label: const Text('スペース追加'),
              onPressed: () => _showAddOrCloneSpaceDialog(context),
            );
          }

          if (index == spaces.length + 1) {
            return ActionChip(
              avatar: Icon(
                activeRoom != null ? Icons.hub_rounded : Icons.hub_outlined,
                size: 18,
                color: activeRoom != null ? colorScheme.primary : colorScheme.onSurfaceVariant,
              ),
              label: Text(
                activeRoom != null ? 'Live: ${activeRoom.roomId}' : 'Live共有',
                style: TextStyle(
                  color: activeRoom != null ? colorScheme.primary : null,
                  fontWeight: activeRoom != null ? FontWeight.bold : FontWeight.normal,
                ),
              ),
              backgroundColor: activeRoom != null
                  ? colorScheme.primaryContainer.withValues(alpha: 0.5)
                  : null,
              onPressed: () => showDialog(
                context: context,
                builder: (ctx) => const LiveRoomDialog(),
              ),
            );
          }

          final spaceName = spaces[index];
          final isSelected = spaceName == currentSpace;

          return GestureDetector(
            onLongPress: () => _showSpaceOptionsSheet(context, spaceName),
            child: InputChip(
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
              avatar: isSelected
                  ? Icon(Icons.layers_rounded,
                      size: 16, color: colorScheme.primary)
                  : null,
            ),
          );
        },
      ),
    );
  }

  void _showSpaceOptionsSheet(BuildContext context, String spaceName) {
    final provider = context.read<ConnectProvider>();

    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.edit_outlined),
              title: const Text('スペース名を変更'),
              onTap: () {
                Navigator.pop(ctx);
                _showRenameSpaceDialog(context, spaceName);
              },
            ),
            ListTile(
              leading: const Icon(Icons.copy_rounded),
              title: const Text('スペースを複製 (クローン)'),
              onTap: () {
                Navigator.pop(ctx);
                _showCloneSpaceDialog(context, spaceName);
              },
            ),
            if (provider.spaces.length > 1)
              ListTile(
                leading: Icon(Icons.delete_outline,
                    color: Theme.of(context).colorScheme.error),
                title: Text(
                  'スペースを削除',
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
                onTap: () {
                  Navigator.pop(ctx);
                  _showDeleteSpaceDialog(context, spaceName);
                },
              ),
          ],
        ),
      ),
    );
  }

  void _showRenameSpaceDialog(BuildContext context, String currentName) {
    final controller = TextEditingController(text: currentName);

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('スペース名を変更'),
        content: TextField(
          controller: controller,
          autofocus: true,
          decoration: const InputDecoration(
            labelText: '新しいスペース名',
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
              if (name.isNotEmpty && name != currentName) {
                context.read<ConnectProvider>().renameSpace(currentName, name);
                Navigator.pop(ctx);
              }
            },
            child: const Text('変更'),
          ),
        ],
      ),
    );
  }

  void _showCloneSpaceDialog(BuildContext context, String sourceSpace) {
    final controller = TextEditingController(text: '$sourceSpace (コピー)');

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('スペースを複製'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('「$sourceSpace」内のすべてのパーツと設定を複製します。'),
            const SizedBox(height: 12),
            TextField(
              controller: controller,
              autofocus: true,
              decoration: const InputDecoration(
                labelText: '新しいスペース名',
              ),
            ),
          ],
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
                context.read<ConnectProvider>().cloneSpace(sourceSpace, name);
                Navigator.pop(ctx);
              }
            },
            child: const Text('複製'),
          ),
        ],
      ),
    );
  }

  void _showAddOrCloneSpaceDialog(BuildContext context) {
    final provider = context.read<ConnectProvider>();
    final controller = TextEditingController(
      text: 'スペース${provider.spaces.length + 1}',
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
                provider.addSpace(name);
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
