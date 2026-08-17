import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../models/connect_item.dart';
import '../../../../models/part_item.dart';
import '../../../../providers/connect_provider.dart';
import 'recipe_sheet_dialog.dart';

class WiringChecklistDialog extends StatefulWidget {
  const WiringChecklistDialog({super.key});

  static void show(BuildContext context) {
    showDialog(
      context: context,
      builder: (ctx) => const WiringChecklistDialog(),
    );
  }

  @override
  State<WiringChecklistDialog> createState() => _WiringChecklistDialogState();
}

class _WiringChecklistDialogState extends State<WiringChecklistDialog>
    with SingleTickerProviderStateMixin {
  late TabController _tabController;
  bool _onlyIncomplete = false;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();
    final spaceName = provider.currentSpace;
    final parts = provider.currentSpaceParts;
    final channelMemos = provider.allChannelMemos[spaceName] ?? {};
    final checkedIds = provider.checkedConnectIds;

    final allConnects = <_ConnectCheckItem>[];
    for (final p in parts) {
      for (final c in p.connects) {
        allConnects.add(_ConnectCheckItem(part: p, connect: c));
      }
    }

    final totalCount = allConnects.length;
    final completedCount =
        allConnects.where((i) => checkedIds.contains(i.connect.id)).length;
    final progress = totalCount == 0 ? 0.0 : completedCount / totalCount;
    final isAllDone = totalCount > 0 && completedCount == totalCount;

    return Dialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: Container(
        width: 640,
        height: MediaQuery.of(context).size.height * 0.85,
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: isAllDone
                        ? Colors.green.withValues(alpha: 0.15)
                        : colorScheme.primaryContainer,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Icon(
                    isAllDone
                        ? Icons.check_circle_rounded
                        : Icons.checklist_rtl_rounded,
                    color: isAllDone ? Colors.green : colorScheme.primary,
                    size: 24,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Text(
                            'ゲーム内配線チェックリスト',
                            style: theme.textTheme.titleMedium?.copyWith(
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 8, vertical: 2),
                            decoration: BoxDecoration(
                              color: colorScheme.surfaceContainerHighest,
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: Text(
                              spaceName,
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.bold,
                                color: colorScheme.onSurfaceVariant,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 2),
                      Text(
                        '完了: $completedCount / $totalCount 本 (${(progress * 100).toInt()}%)',
                        style: TextStyle(
                          fontSize: 12,
                          color: isAllDone ? Colors.green : colorScheme.primary,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.description_outlined),
                  tooltip: 'レシピシート / 設計図出力',
                  onPressed: () {
                    Navigator.pop(context);
                    RecipeSheetDialog.show(context);
                  },
                ),
                IconButton(
                  icon: const Icon(Icons.close_rounded),
                  onPressed: () => Navigator.pop(context),
                ),
              ],
            ),
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: progress,
                minHeight: 6,
                backgroundColor: colorScheme.surfaceContainerHighest,
                valueColor: AlwaysStoppedAnimation<Color>(
                  isAllDone ? Colors.green : colorScheme.primary,
                ),
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TabBar(
                    controller: _tabController,
                    isScrollable: true,
                    tabAlignment: TabAlignment.start,
                    labelColor: colorScheme.primary,
                    indicatorColor: colorScheme.primary,
                    tabs: const [
                      Tab(text: 'チャンネル順'),
                      Tab(text: 'パーツ順'),
                    ],
                  ),
                ),
                FilterChip(
                  label: const Text('未完了のみ', style: TextStyle(fontSize: 11)),
                  selected: _onlyIncomplete,
                  onSelected: (val) {
                    setState(() {
                      _onlyIncomplete = val;
                    });
                  },
                ),
                const SizedBox(width: 6),
                PopupMenuButton<String>(
                  icon: const Icon(Icons.more_vert_rounded, size: 20),
                  tooltip: '一括操作',
                  onSelected: (val) {
                    if (val == 'check_all') {
                      provider.setAllConnectsChecked(true);
                    } else if (val == 'uncheck_all') {
                      provider.setAllConnectsChecked(false);
                    } else if (val == 'copy_summary') {
                      _copyWiringSummary(context, parts, channelMemos);
                    }
                  },
                  itemBuilder: (ctx) => [
                    const PopupMenuItem(
                      value: 'check_all',
                      child: Text('すべて完了にする'),
                    ),
                    const PopupMenuItem(
                      value: 'uncheck_all',
                      child: Text('チェックをすべてリセット'),
                    ),
                    const PopupMenuItem(
                      value: 'copy_summary',
                      child: Text('配線リストをテキストコピー'),
                    ),
                  ],
                ),
              ],
            ),
            const Divider(height: 1),
            Expanded(
              child: totalCount == 0
                  ? Center(
                      child: Text(
                        'このスペースにはコネクト配線が登録されていません',
                        style: TextStyle(color: colorScheme.onSurfaceVariant),
                      ),
                    )
                  : TabBarView(
                      controller: _tabController,
                      children: [
                        _buildChannelView(
                          context,
                          parts,
                          channelMemos,
                          checkedIds,
                          colorScheme,
                          theme,
                        ),
                        _buildPartView(
                          context,
                          parts,
                          checkedIds,
                          colorScheme,
                          theme,
                        ),
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildChannelView(
    BuildContext context,
    List<PartItem> parts,
    Map<int, String> channelMemos,
    Set<String> checkedIds,
    ColorScheme colorScheme,
    ThemeData theme,
  ) {
    final provider = context.read<ConnectProvider>();
    final channelMap = <int, List<_ConnectCheckItem>>{};

    for (final p in parts) {
      for (final c in p.connects) {
        final ch = int.tryParse(c.channelNumber);
        if (ch != null) {
          channelMap.putIfAbsent(ch, () => []).add(
                _ConnectCheckItem(part: p, connect: c),
              );
        }
      }
    }

    final sortedChannels = channelMap.keys.toList()..sort();

    final filteredChannels = sortedChannels.where((ch) {
      if (!_onlyIncomplete) return true;
      final items = channelMap[ch]!;
      return items.any((item) => !checkedIds.contains(item.connect.id));
    }).toList();

    if (filteredChannels.isEmpty) {
      return Center(
        child: Text(
          _onlyIncomplete ? 'すべての配線が完了しています' : '該当するコネクトがありません',
          style: TextStyle(color: colorScheme.onSurfaceVariant),
        ),
      );
    }

    return ListView.separated(
      padding: const EdgeInsets.symmetric(vertical: 12),
      itemCount: filteredChannels.length,
      separatorBuilder: (_, _) => const SizedBox(height: 10),
      itemBuilder: (ctx, index) {
        final ch = filteredChannels[index];
        final items = channelMap[ch]!;
        final memo = channelMemos[ch];
        final chColor = ChannelColors.getColor(ch);

        final visibleItems = _onlyIncomplete
            ? items.where((i) => !checkedIds.contains(i.connect.id)).toList()
            : items;

        final chCompleted =
            items.where((i) => checkedIds.contains(i.connect.id)).length;
        final chTotal = items.length;
        final chAllDone = chCompleted == chTotal;

        return Card(
          margin: EdgeInsets.zero,
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
            side: BorderSide(
              color: chAllDone
                  ? Colors.green.withValues(alpha: 0.4)
                  : colorScheme.outlineVariant,
            ),
          ),
          color: chAllDone
              ? Colors.green.withValues(alpha: 0.05)
              : colorScheme.surfaceContainerLow,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: chColor.withValues(alpha: 0.15),
                        borderRadius: BorderRadius.circular(6),
                        border:
                            Border.all(color: chColor.withValues(alpha: 0.5)),
                      ),
                      child: Text(
                        'CH ${ch.toString().padLeft(3, '0')}',
                        style: TextStyle(
                          color: chColor,
                          fontWeight: FontWeight.bold,
                          fontSize: 12,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    if (memo != null && memo.isNotEmpty)
                      Expanded(
                        child: Text(
                          memo,
                          style: const TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 13,
                          ),
                          overflow: TextOverflow.ellipsis,
                        ),
                      )
                    else
                      Expanded(
                        child: Text(
                          '用途未設定',
                          style: TextStyle(
                            fontSize: 12,
                            color: colorScheme.onSurfaceVariant,
                            fontStyle: FontStyle.italic,
                          ),
                        ),
                      ),
                    Text(
                      '$chCompleted/$chTotal 完了',
                      style: TextStyle(
                        fontSize: 11,
                        color: chAllDone
                            ? Colors.green
                            : colorScheme.onSurfaceVariant,
                        fontWeight:
                            chAllDone ? FontWeight.bold : FontWeight.normal,
                      ),
                    ),
                  ],
                ),
                const Divider(height: 16),
                ...visibleItems.map((item) {
                  final isChecked = checkedIds.contains(item.connect.id);
                  final isSend = item.connect.isSend;

                  return InkWell(
                    onTap: () =>
                        provider.toggleCheckedConnectId(item.connect.id),
                    borderRadius: BorderRadius.circular(6),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                          vertical: 6, horizontal: 4),
                      child: Row(
                        children: [
                          Icon(
                            isChecked
                                ? Icons.check_box_rounded
                                : Icons.check_box_outline_blank_rounded,
                            color: isChecked
                                ? Colors.green
                                : colorScheme.onSurfaceVariant,
                            size: 20,
                          ),
                          const SizedBox(width: 8),
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 6, vertical: 2),
                            decoration: BoxDecoration(
                              color: isSend
                                  ? const Color(0xFFEF4444)
                                      .withValues(alpha: 0.12)
                                  : const Color(0xFF3B82F6)
                                      .withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: Text(
                              isSend ? '送信' : '受信',
                              style: TextStyle(
                                color: isSend
                                    ? const Color(0xFFEF4444)
                                    : const Color(0xFF3B82F6),
                                fontSize: 10,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  item.part.partName,
                                  style: TextStyle(
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w600,
                                    decoration: isChecked
                                        ? TextDecoration.lineThrough
                                        : null,
                                    color: isChecked
                                        ? colorScheme.onSurfaceVariant
                                        : colorScheme.onSurface,
                                  ),
                                ),
                                Text(
                                  item.connect.typeLabel,
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: colorScheme.onSurfaceVariant,
                                    decoration: isChecked
                                        ? TextDecoration.lineThrough
                                        : null,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          Text(
                            item.part.cubeType,
                            style: TextStyle(
                              fontSize: 10.5,
                              color: colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                }),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildPartView(
    BuildContext context,
    List<PartItem> parts,
    Set<String> checkedIds,
    ColorScheme colorScheme,
    ThemeData theme,
  ) {
    final provider = context.read<ConnectProvider>();

    final filteredParts = parts.where((p) {
      if (p.connects.isEmpty) return false;
      if (!_onlyIncomplete) return true;
      return p.connects.any((c) => !checkedIds.contains(c.id));
    }).toList();

    if (filteredParts.isEmpty) {
      return Center(
        child: Text(
          _onlyIncomplete ? 'すべての配線が完了しています' : '登録パーツがありません',
          style: TextStyle(color: colorScheme.onSurfaceVariant),
        ),
      );
    }

    return ListView.separated(
      padding: const EdgeInsets.symmetric(vertical: 12),
      itemCount: filteredParts.length,
      separatorBuilder: (_, _) => const SizedBox(height: 10),
      itemBuilder: (ctx, index) {
        final p = filteredParts[index];
        final visibleConnects = _onlyIncomplete
            ? p.connects.where((c) => !checkedIds.contains(c.id)).toList()
            : p.connects;

        final completed =
            p.connects.where((c) => checkedIds.contains(c.id)).length;
        final total = p.connects.length;
        final isPartAllDone = total > 0 && completed == total;

        return Card(
          margin: EdgeInsets.zero,
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
            side: BorderSide(
              color: isPartAllDone
                  ? Colors.green.withValues(alpha: 0.4)
                  : colorScheme.outlineVariant,
            ),
          ),
          color: isPartAllDone
              ? Colors.green.withValues(alpha: 0.05)
              : colorScheme.surfaceContainerLow,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: colorScheme.primaryContainer,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        p.cubeType,
                        style: TextStyle(
                          color: colorScheme.onPrimaryContainer,
                          fontWeight: FontWeight.bold,
                          fontSize: 11,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        p.partName,
                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 13,
                        ),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    Text(
                      '$completed/$total 完了',
                      style: TextStyle(
                        fontSize: 11,
                        color: isPartAllDone
                            ? Colors.green
                            : colorScheme.onSurfaceVariant,
                        fontWeight:
                            isPartAllDone ? FontWeight.bold : FontWeight.normal,
                      ),
                    ),
                  ],
                ),
                const Divider(height: 16),
                ...visibleConnects.map((c) {
                  final isChecked = checkedIds.contains(c.id);
                  final isSend = c.isSend;
                  final ch = int.tryParse(c.channelNumber) ?? 1;
                  final chColor = ChannelColors.getColor(ch);

                  return InkWell(
                    onTap: () => provider.toggleCheckedConnectId(c.id),
                    borderRadius: BorderRadius.circular(6),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                          vertical: 6, horizontal: 4),
                      child: Row(
                        children: [
                          Icon(
                            isChecked
                                ? Icons.check_box_rounded
                                : Icons.check_box_outline_blank_rounded,
                            color: isChecked
                                ? Colors.green
                                : colorScheme.onSurfaceVariant,
                            size: 20,
                          ),
                          const SizedBox(width: 8),
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 6, vertical: 2),
                            decoration: BoxDecoration(
                              color: isSend
                                  ? const Color(0xFFEF4444)
                                      .withValues(alpha: 0.12)
                                  : const Color(0xFF3B82F6)
                                      .withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: Text(
                              isSend ? '送信' : '受信',
                              style: TextStyle(
                                color: isSend
                                    ? const Color(0xFFEF4444)
                                    : const Color(0xFF3B82F6),
                                fontSize: 10,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              c.typeLabel,
                              style: TextStyle(
                                fontSize: 12,
                                decoration: isChecked
                                    ? TextDecoration.lineThrough
                                    : null,
                                color: isChecked
                                    ? colorScheme.onSurfaceVariant
                                    : colorScheme.onSurface,
                              ),
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 6, vertical: 2),
                            decoration: BoxDecoration(
                              color: chColor.withValues(alpha: 0.15),
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: Text(
                              'CH ${c.formattedChannel}',
                              style: TextStyle(
                                color: chColor,
                                fontSize: 11,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                }),
              ],
            ),
          ),
        );
      },
    );
  }

  void _copyWiringSummary(
    BuildContext context,
    List<PartItem> parts,
    Map<int, String> channelMemos,
  ) {
    final buffer = StringBuffer();
    buffer.writeln('=== ゲーム内配線チェックリスト ===');
    for (final p in parts) {
      if (p.connects.isEmpty) continue;
      buffer.writeln('【${p.partName}】(${p.cubeType})');
      for (final c in p.connects) {
        final ch = int.tryParse(c.channelNumber);
        final memo = ch != null ? channelMemos[ch] : null;
        final memoStr = memo != null && memo.isNotEmpty ? ' [$memo]' : '';
        final dir = c.isSend ? '送信' : '受信';
        buffer.writeln('  - [$dir] ${c.typeLabel} -> CH ${c.formattedChannel}$memoStr');
      }
    }

    Clipboard.setData(ClipboardData(text: buffer.toString()));
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('配線リストをクリップボードにコピーしました')),
    );
  }
}

class _ConnectCheckItem {
  final PartItem part;
  final ConnectItem connect;

  _ConnectCheckItem({required this.part, required this.connect});
}
