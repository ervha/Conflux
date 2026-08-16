import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../models/part_item.dart';
import '../../../providers/connect_provider.dart';
import 'part_edit_sheet.dart';
import 'widgets/part_card.dart';
import 'widgets/space_selector_bar.dart';

class PartsListScreen extends StatelessWidget {
  const PartsListScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();
    final parts = provider.filteredParts;
    final allCount = provider.allParts.length;
    final tags = provider.tags;
    final selectedTag = provider.selectedTagFilter;

    return Scaffold(
      appBar: AppBar(
        title: const Text('パーツ管理'),
        actions: [
          IconButton(
            icon: const Icon(Icons.undo_rounded),
            tooltip: '元に戻す',
            onPressed: provider.canUndo ? () => provider.undo() : null,
          ),
          IconButton(
            icon: const Icon(Icons.redo_rounded),
            tooltip: 'やり直す',
            onPressed: provider.canRedo ? () => provider.redo() : null,
          ),
        ],
      ),
      body: Column(
        children: [
          const SpaceSelectorBar(),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
            child: SearchBar(
              hintText: 'パーツ名、キューブ、タグ、チャンネル、動作...',
              leading: const Icon(Icons.search),
              trailing: [
                if (provider.searchQuery.isNotEmpty)
                  IconButton(
                    icon: const Icon(Icons.clear),
                    onPressed: () => provider.setSearchQuery(''),
                  ),
              ],
              onChanged: (val) => provider.setSearchQuery(val),
              elevation: const WidgetStatePropertyAll(0),
              backgroundColor: WidgetStatePropertyAll(
                colorScheme.surfaceContainerHigh.withValues(alpha: 0.6),
              ),
            ),
          ),
          if (tags.isNotEmpty)
            SizedBox(
              height: 38,
              child: ListView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                children: [
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: FilterChip(
                      label: const Text('すべて'),
                      selected: selectedTag == null,
                      visualDensity: VisualDensity.compact,
                      onSelected: (_) => provider.setSelectedTagFilter(null),
                    ),
                  ),
                  ...tags.map((tag) {
                    final isSel = selectedTag == tag;
                    return Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: FilterChip(
                        label: Text('#$tag'),
                        selected: isSel,
                        visualDensity: VisualDensity.compact,
                        onSelected: (_) =>
                            provider.setSelectedTagFilter(isSel ? null : tag),
                      ),
                    );
                  }),
                ],
              ),
            ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '${provider.currentSpace} (${parts.length} 件 / 全 $allCount 件)',
                  style: theme.textTheme.labelMedium?.copyWith(
                    color: colorScheme.onSurfaceVariant,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: parts.isEmpty
                ? Center(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(
                          Icons.inbox_outlined,
                          size: 64,
                          color: colorScheme.outlineVariant,
                        ),
                        const SizedBox(height: 12),
                        Text(
                          'パーツが登録されていません',
                          style: theme.textTheme.titleMedium?.copyWith(
                            color: colorScheme.onSurfaceVariant,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '右下の「＋」ボタンからパーツを追加してください',
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: colorScheme.outline,
                          ),
                        ),
                      ],
                    ),
                  )
                : ListView.builder(
                    padding: const EdgeInsets.only(bottom: 80),
                    itemCount: parts.length,
                    itemBuilder: (ctx, index) {
                      final part = parts[index];
                      return PartCard(
                        part: part,
                        onEdit: () => PartEditSheet.show(context, part: part),
                        onDuplicate: () => provider.duplicatePart(part),
                        onDelete: () => _confirmDeletePart(context, part),
                      );
                    },
                  ),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        icon: const Icon(Icons.add),
        label: const Text('パーツ追加'),
        onPressed: () => PartEditSheet.show(context),
      ),
    );
  }

  void _confirmDeletePart(BuildContext context, PartItem part) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('パーツを削除'),
        content: Text('「${part.partName}」を削除しますか？'),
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
              context.read<ConnectProvider>().deletePart(part.id);
              Navigator.pop(ctx);
            },
            child: const Text('削除'),
          ),
        ],
      ),
    );
  }
}
