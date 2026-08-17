import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../core/constants/cube_constants.dart';
import '../../../models/part_item.dart';
import '../../../providers/connect_provider.dart';
import 'part_edit_sheet.dart';
import 'widgets/ngs_ingame_view_sheet.dart';
import 'widgets/part_card.dart';
import 'widgets/space_selector_bar.dart';
import '../simulator/widgets/circuit_optimizer_dialog.dart';
import '../simulator/widgets/wiring_checklist_dialog.dart';

class PartsListScreen extends StatefulWidget {
  const PartsListScreen({super.key});

  @override
  State<PartsListScreen> createState() => _PartsListScreenState();
}

class _PartsListScreenState extends State<PartsListScreen> {
  bool _isSelectionMode = false;
  final Set<String> _selectedPartIds = {};

  void _toggleSelection(String id) {
    setState(() {
      if (_selectedPartIds.contains(id)) {
        _selectedPartIds.remove(id);
        if (_selectedPartIds.isEmpty) {
          _isSelectionMode = false;
        }
      } else {
        _selectedPartIds.add(id);
      }
    });
  }

  void _selectAll(List<PartItem> parts) {
    setState(() {
      _selectedPartIds.addAll(parts.map((p) => p.id));
    });
  }

  void _clearSelection() {
    setState(() {
      _isSelectionMode = false;
      _selectedPartIds.clear();
    });
  }

  void _showBatchDeleteDialog(BuildContext context) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('一括削除'),
        content: Text('選択した ${_selectedPartIds.length} 個のパーツを削除しますか？'),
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
              context
                  .read<ConnectProvider>()
                  .batchDeleteParts(_selectedPartIds.toList());
              Navigator.pop(ctx);
              _clearSelection();
            },
            child: const Text('削除'),
          ),
        ],
      ),
    );
  }

  void _showBatchAddTagDialog(BuildContext context) {
    final controller = TextEditingController();

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('一括タグ追加'),
        content: TextField(
          controller: controller,
          autofocus: true,
          decoration: const InputDecoration(
            labelText: 'タグ名',
            hintText: '例: 1F, 照明, トラップなど',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('キャンセル'),
          ),
          FilledButton(
            onPressed: () {
              final tag = controller.text.trim();
              if (tag.isNotEmpty) {
                context
                    .read<ConnectProvider>()
                    .batchAddTagToParts(_selectedPartIds.toList(), tag);
                Navigator.pop(ctx);
                _clearSelection();
              }
            },
            child: const Text('追加'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();
    final parts = provider.filteredParts;
    final allCount = provider.allParts.length;
    final tags = provider.tags;
    final selectedTag = provider.selectedTagFilter;
    final selectedCube = provider.selectedCubeTypeFilter;

    return Scaffold(
      appBar: AppBar(
        title: _isSelectionMode
            ? Text('${_selectedPartIds.length} 個選択中')
            : const Text('パーツ管理'),
        leading: _isSelectionMode
            ? IconButton(
                icon: const Icon(Icons.close),
                onPressed: _clearSelection,
              )
            : null,
        actions: [
          if (_isSelectionMode) ...[
            IconButton(
              icon: const Icon(Icons.select_all_rounded),
              tooltip: 'すべて選択',
              onPressed: () => _selectAll(parts),
            ),
            IconButton(
              icon: const Icon(Icons.label_outline_rounded),
              tooltip: '一括タグ追加',
              onPressed: () => _showBatchAddTagDialog(context),
            ),
            IconButton(
              icon: Icon(Icons.delete_outline_rounded,
                  color: colorScheme.error),
              tooltip: '一括削除',
              onPressed: () => _showBatchDeleteDialog(context),
            ),
          ] else ...[
            PopupMenuButton<String>(
              icon: const Icon(Icons.sort_rounded),
              tooltip: '並び替え',
              onSelected: (val) => provider.setSortBy(val),
              itemBuilder: (ctx) => [
                CheckedPopupMenuItem(
                  checked: provider.sortBy == 'default',
                  value: 'default',
                  child: const Text('作成順'),
                ),
                CheckedPopupMenuItem(
                  checked: provider.sortBy == 'name',
                  value: 'name',
                  child: const Text('パーツ名順'),
                ),
                CheckedPopupMenuItem(
                  checked: provider.sortBy == 'channel',
                  value: 'channel',
                  child: const Text('使用チャンネル順'),
                ),
              ],
            ),
            PopupMenuButton<String?>(
              icon: Icon(
                selectedCube != null
                    ? Icons.filter_alt
                    : Icons.filter_alt_outlined,
                color: selectedCube != null ? colorScheme.primary : null,
              ),
              tooltip: 'キューブ種別で絞り込み',
              onSelected: (val) => provider.setSelectedCubeTypeFilter(val),
              itemBuilder: (ctx) => [
                CheckedPopupMenuItem(
                  checked: selectedCube == null,
                  value: null,
                  child: const Text('すべての種別'),
                ),
                ...CubeType.all.map((type) {
                  return CheckedPopupMenuItem(
                    checked: selectedCube == type,
                    value: type,
                    child: Text(type),
                  );
                }),
              ],
            ),
            IconButton(
              icon: const Icon(Icons.gamepad_rounded),
              tooltip: 'ゲーム内設定UI完全一致ビュー (実機入力モード)',
              onPressed: () => NgsInGameViewSheet.show(context),
            ),
            IconButton(
              icon: const Icon(Icons.auto_fix_high_rounded),
              tooltip: '回路最適化アナライザー (パーツ削減・CH節約)',
              onPressed: () => CircuitOptimizerDialog.show(context),
            ),
            IconButton(
              icon: const Icon(Icons.checklist_rtl_rounded),
              tooltip: 'ゲーム内配線チェックリスト (施工モード)',
              onPressed: () => WiringChecklistDialog.show(context),
            ),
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
          if (tags.isNotEmpty || selectedCube != null)
            SizedBox(
              height: 38,
              child: ListView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                children: [
                  if (selectedCube != null)
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: Chip(
                        label: Text('種別: $selectedCube'),
                        onDeleted: () =>
                            provider.setSelectedCubeTypeFilter(null),
                        deleteIcon: const Icon(Icons.close, size: 16),
                        backgroundColor: colorScheme.primaryContainer,
                        labelStyle: TextStyle(
                          color: colorScheme.onPrimaryContainer,
                          fontSize: 12,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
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
                if (!_isSelectionMode && parts.isNotEmpty)
                  TextButton.icon(
                    icon: const Icon(Icons.checklist_rounded, size: 16),
                    label: const Text('一括選択', style: TextStyle(fontSize: 12)),
                    onPressed: () {
                      setState(() {
                        _isSelectionMode = true;
                      });
                    },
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
                      final isSelected = _selectedPartIds.contains(part.id);

                      if (_isSelectionMode) {
                        return Card(
                          margin: const EdgeInsets.symmetric(
                              horizontal: 16, vertical: 6),
                          color: isSelected
                              ? colorScheme.primaryContainer.withValues(alpha: 0.4)
                              : null,
                          child: CheckboxListTile(
                            value: isSelected,
                            onChanged: (_) => _toggleSelection(part.id),
                            title: Text(
                              part.partName,
                              style:
                                  const TextStyle(fontWeight: FontWeight.bold),
                            ),
                            subtitle: Text(
                              '${part.cubeType} | コネクト ${part.connects.length} 本',
                              style: TextStyle(
                                  color: colorScheme.onSurfaceVariant,
                                  fontSize: 12),
                            ),
                          ),
                        );
                      }

                      return GestureDetector(
                        onLongPress: () {
                          setState(() {
                            _isSelectionMode = true;
                            _selectedPartIds.add(part.id);
                          });
                        },
                        child: PartCard(
                          part: part,
                          index: index,
                          onEdit: () =>
                              PartEditSheet.show(context, part: part),
                          onDuplicate: () => provider.duplicatePart(part),
                          onDelete: () => _confirmDeletePart(context, part),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
      floatingActionButton: _isSelectionMode
          ? null
          : FloatingActionButton.extended(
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
