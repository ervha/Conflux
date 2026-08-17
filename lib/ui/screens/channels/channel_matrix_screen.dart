import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../core/constants/channel_colors.dart';
import '../../../core/utils/circuit_analyzer_utils.dart';
import '../../../models/channel_info.dart';
import '../../../providers/connect_provider.dart';
import '../parts/part_edit_sheet.dart';
import '../parts/widgets/space_selector_bar.dart';
import '../simulator/widgets/wiring_checklist_dialog.dart';
import 'widgets/channel_mini_map_dialog.dart';
import 'widgets/channel_renumber_dialog.dart';

class ChannelMatrixScreen extends StatefulWidget {
  const ChannelMatrixScreen({super.key});

  @override
  State<ChannelMatrixScreen> createState() => _ChannelMatrixScreenState();
}

class _ChannelMatrixScreenState extends State<ChannelMatrixScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabController;
  String _filter = 'all';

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

  void _showChannelMemoDialog(BuildContext context, int channelNumber, String currentMemo) {
    final controller = TextEditingController(text: currentMemo);
    showDialog(
      context: context,
      builder: (ctx) {
        return AlertDialog(
          title: Text('CH ${channelNumber.toString().padLeft(3, '0')} 用途メモ'),
          content: TextField(
            controller: controller,
            decoration: const InputDecoration(
              hintText: '例: 1Fドア開閉フラグ、ボス部屋ゲートなど',
              labelText: '用途・説明',
            ),
            autofocus: true,
            maxLines: 2,
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('キャンセル'),
            ),
            FilledButton(
              onPressed: () {
                context.read<ConnectProvider>().setChannelMemo(channelNumber, controller.text);
                Navigator.pop(ctx);
              },
              child: const Text('保存'),
            ),
          ],
        );
      },
    );
  }

  void _showShiftChannelsDialog(BuildContext context) {
    final offsetController = TextEditingController(text: '10');
    final fromController = TextEditingController();
    final toController = TextEditingController();

    showDialog(
      context: context,
      builder: (ctx) {
        return AlertDialog(
          title: const Text('チャンネル一括シフト'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  '指定したチャンネル番号を一括で加算・減算して移動します。',
                  style: TextStyle(fontSize: 13),
                ),
                const SizedBox(height: 16),
                TextField(
                  controller: offsetController,
                  keyboardType: const TextInputType.numberWithOptions(signed: true),
                  decoration: const InputDecoration(
                    labelText: 'シフト量 (+10, -5 など)',
                    suffixText: 'ch',
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: fromController,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: '開始 (省略可)',
                          hintText: '1',
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    const Text('〜'),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: toController,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: '終了 (省略可)',
                          hintText: '999',
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('キャンセル'),
            ),
            FilledButton(
              onPressed: () async {
                final offset = int.tryParse(offsetController.text) ?? 0;
                final from = int.tryParse(fromController.text);
                final to = int.tryParse(toController.text);

                if (offset != 0) {
                  final count = await context.read<ConnectProvider>().shiftChannels(
                        offset: offset,
                        fromChannel: from,
                        toChannel: to,
                      );
                  if (ctx.mounted) {
                    Navigator.pop(ctx);
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text('$count件のコネクトチャンネルをシフトしました')),
                    );
                  }
                }
              },
              child: const Text('実行'),
            ),
          ],
        );
      },
    );
  }

  void _showReplaceChannelDialog(BuildContext context) {
    final oldController = TextEditingController();
    final newController = TextEditingController();

    showDialog(
      context: context,
      builder: (ctx) {
        return AlertDialog(
          title: const Text('チャンネル番号の置換'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: oldController,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: '置換前のチャンネル (例: 1)',
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: newController,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: '置換後のチャンネル (例: 20)',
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
              onPressed: () async {
                final oldCh = int.tryParse(oldController.text);
                final newCh = int.tryParse(newController.text);

                if (oldCh != null && newCh != null) {
                  final count = await context
                      .read<ConnectProvider>()
                      .replaceChannel(oldCh, newCh);
                  if (ctx.mounted) {
                    Navigator.pop(ctx);
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text('$count件のコネクトをCH $oldChからCH $newChへ置換しました')),
                    );
                  }
                }
              },
              child: const Text('置換'),
            ),
          ],
        );
      },
    );
  }

  void _showStatsDialog(BuildContext context) {
    final stats = context.read<ConnectProvider>().getSpaceStats();
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final cubeCounts = stats['cubeCounts'] as Map<String, int>;

    showDialog(
      context: context,
      builder: (ctx) {
        return AlertDialog(
          title: const Text('スペース統計情報'),
          content: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('パーツ総数', style: TextStyle(color: colorScheme.onSurfaceVariant)),
                    Text('${stats['totalParts']} 個', style: const TextStyle(fontWeight: FontWeight.bold)),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('コネクト総数', style: TextStyle(color: colorScheme.onSurfaceVariant)),
                    Text('${stats['totalConnects']} 本', style: const TextStyle(fontWeight: FontWeight.bold)),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('使用チャンネル数', style: TextStyle(color: colorScheme.onSurfaceVariant)),
                    Text('${stats['usedChannelsCount']} ch', style: const TextStyle(fontWeight: FontWeight.bold)),
                  ],
                ),
                const Divider(height: 24),
                const Text('キューブ内訳', style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                ...cubeCounts.entries.map((e) => Padding(
                      padding: const EdgeInsets.symmetric(vertical: 2),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(e.key, style: const TextStyle(fontSize: 13)),
                          Text('${e.value} 個', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                        ],
                      ),
                    )),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('閉じる'),
            ),
          ],
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();

    final matrix = provider.getChannelMatrix();
    final diagnostics = provider.getDiagnostics();
    final circuitReport = provider.getCircuitDiagnosis();
    final nextAvailableCh = provider.getNextAvailableChannel();
    final totalIssuesCount = diagnostics.length + circuitReport.items.length;

    final channels = matrix.keys.toList()..sort();
    final filteredChannels = channels.where((ch) {
      final info = matrix[ch]!;
      if (_filter == 'connected') return info.isConnected;
      if (_filter == 'unconnected') return !info.isConnected;
      return true;
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('チャンネルマップ & 回路診断'),
        actions: [
          IconButton(
            icon: const Icon(Icons.grid_view_rounded),
            tooltip: 'チャンネルマップ (CH 1-999)',
            onPressed: () => ChannelMiniMapDialog.show(context),
          ),
          IconButton(
            icon: const Icon(Icons.checklist_rtl_rounded),
            tooltip: 'ゲーム内配線チェックリスト (施工モード)',
            onPressed: () => WiringChecklistDialog.show(context),
          ),
          IconButton(
            icon: const Icon(Icons.analytics_outlined),
            tooltip: 'スペース統計情報',
            onPressed: () => _showStatsDialog(context),
          ),
          PopupMenuButton<String>(
            icon: const Icon(Icons.more_vert),
            onSelected: (val) {
              if (val == 'renumber') {
                ChannelRenumberDialog.show(context);
              } else if (val == 'shift') {
                _showShiftChannelsDialog(context);
              } else if (val == 'replace') {
                _showReplaceChannelDialog(context);
              }
            },
            itemBuilder: (ctx) => [
              const PopupMenuItem(
                value: 'renumber',
                child: Row(
                  children: [
                    Icon(Icons.auto_mode_rounded, size: 18),
                    SizedBox(width: 8),
                    Text('一括リナンバーウィザード'),
                  ],
                ),
              ),
              const PopupMenuItem(
                value: 'shift',
                child: Row(
                  children: [
                    Icon(Icons.swap_horiz_rounded, size: 18),
                    SizedBox(width: 8),
                    Text('チャンネル一括シフト'),
                  ],
                ),
              ),
              const PopupMenuItem(
                value: 'replace',
                child: Row(
                  children: [
                    Icon(Icons.find_replace_rounded, size: 18),
                    SizedBox(width: 8),
                    Text('チャンネル番号置換'),
                  ],
                ),
              ),
            ],
          ),
        ],
        bottom: TabBar(
          controller: _tabController,
          tabs: [
            Tab(
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const Icon(Icons.hub_rounded, size: 18),
                  const SizedBox(width: 6),
                  Text('チャンネル一覧 (${channels.length})'),
                ],
              ),
            ),
            Tab(
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Badge(
                    label: Text(totalIssuesCount.toString()),
                    isLabelVisible: totalIssuesCount > 0,
                    child: const Icon(Icons.health_and_safety_rounded, size: 18),
                  ),
                  const SizedBox(width: 6),
                  const Text('回路・チャンネル診断'),
                ],
              ),
            ),
          ],
        ),
      ),
      body: Column(
        children: [
          const SpaceSelectorBar(),
          Expanded(
            child: TabBarView(
              controller: _tabController,
              children: [
                Column(
                  children: [
                    Padding(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 16, vertical: 8),
                      child: Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 10, vertical: 6),
                            decoration: BoxDecoration(
                              color: colorScheme.primaryContainer,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              '推奨空きチャンネル: CH ${nextAvailableCh.toString().padLeft(3, "0")}',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.bold,
                                color: colorScheme.onPrimaryContainer,
                              ),
                            ),
                          ),
                          const Spacer(),
                          SegmentedButton<String>(
                            segments: const [
                              ButtonSegment(value: 'all', label: Text('全')),
                              ButtonSegment(
                                  value: 'connected', label: Text('接続済')),
                              ButtonSegment(
                                  value: 'unconnected', label: Text('未接続')),
                            ],
                            selected: {_filter},
                            showSelectedIcon: false,
                            onSelectionChanged: (val) {
                              setState(() => _filter = val.first);
                            },
                          ),
                        ],
                      ),
                    ),
                    Expanded(
                      child: filteredChannels.isEmpty
                          ? Center(
                              child: Text(
                                'チャンネル設定がありません',
                                style: TextStyle(
                                    color: colorScheme.onSurfaceVariant),
                              ),
                            )
                          : ListView.builder(
                              padding: const EdgeInsets.only(bottom: 24),
                              itemCount: filteredChannels.length,
                              itemBuilder: (ctx, index) {
                                final ch = filteredChannels[index];
                                final info = matrix[ch]!;
                                final chColor = ChannelColors.getColor(ch);

                                return Card(
                                  margin: const EdgeInsets.symmetric(
                                      horizontal: 16, vertical: 6),
                                  child: Padding(
                                    padding: const EdgeInsets.all(12),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            Container(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                      horizontal: 10,
                                                      vertical: 4),
                                              decoration: BoxDecoration(
                                                color: chColor.withValues(
                                                    alpha: 0.2),
                                                borderRadius:
                                                    BorderRadius.circular(8),
                                                border: Border.all(
                                                    color: chColor),
                                              ),
                                              child: Text(
                                                'CH ${info.formattedChannel}',
                                                style: TextStyle(
                                                  fontWeight: FontWeight.bold,
                                                  color: chColor,
                                                ),
                                              ),
                                            ),
                                            const SizedBox(width: 8),
                                            if (info.isConnected)
                                              Container(
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                        horizontal: 6,
                                                        vertical: 2),
                                                decoration: BoxDecoration(
                                                  color: Colors.green
                                                      .withValues(alpha: 0.2),
                                                  borderRadius:
                                                      BorderRadius.circular(6),
                                                ),
                                                child: const Text(
                                                  '接続良好',
                                                  style: TextStyle(
                                                    fontSize: 11,
                                                    fontWeight: FontWeight.bold,
                                                    color: Colors.green,
                                                  ),
                                                ),
                                              )
                                            else
                                              Container(
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                        horizontal: 6,
                                                        vertical: 2),
                                                decoration: BoxDecoration(
                                                  color: colorScheme
                                                      .errorContainer,
                                                  borderRadius:
                                                      BorderRadius.circular(6),
                                                ),
                                                child: Text(
                                                  info.isSenderOnly
                                                      ? '受信なし'
                                                      : '送信元なし',
                                                  style: TextStyle(
                                                    fontSize: 11,
                                                    fontWeight: FontWeight.bold,
                                                    color: colorScheme
                                                      .onErrorContainer,
                                                  ),
                                                ),
                                              ),
                                            const Spacer(),
                                            IconButton(
                                              icon: Icon(
                                                provider.focusedChannel == ch
                                                    ? Icons.filter_center_focus
                                                    : Icons.filter_center_focus_outlined,
                                                size: 20,
                                                color: provider.focusedChannel == ch
                                                    ? colorScheme.primary
                                                    : colorScheme.onSurfaceVariant,
                                              ),
                                              tooltip: provider.focusedChannel == ch
                                                  ? 'フォーカス解除'
                                                  : 'シミュレーターでフォーカス',
                                              onPressed: () {
                                                provider.setFocusedChannel(
                                                  provider.focusedChannel == ch ? null : ch,
                                                );
                                                ScaffoldMessenger.of(context).showSnackBar(
                                                  SnackBar(
                                                    duration: const Duration(seconds: 1),
                                                    content: Text(
                                                      provider.focusedChannel == ch
                                                          ? 'CH ${ch.toString().padLeft(3, "0")} をフォーカスしました'
                                                          : 'チャンネルフォーカスを解除しました',
                                                    ),
                                                  ),
                                                );
                                              },
                                            ),
                                            IconButton(
                                              icon: Icon(
                                                info.memo.isNotEmpty
                                                    ? Icons.note_alt_rounded
                                                    : Icons.note_add_outlined,
                                                size: 20,
                                                color: info.memo.isNotEmpty
                                                    ? colorScheme.primary
                                                    : colorScheme.onSurfaceVariant,
                                              ),
                                              tooltip: '用途メモを編集',
                                              onPressed: () =>
                                                  _showChannelMemoDialog(context, ch, info.memo),
                                            ),
                                          ],
                                        ),
                                        if (info.memo.isNotEmpty) ...[
                                          const SizedBox(height: 6),
                                          Container(
                                            width: double.infinity,
                                            padding: const EdgeInsets.symmetric(
                                                horizontal: 10, vertical: 6),
                                            decoration: BoxDecoration(
                                              color: colorScheme.surfaceContainerHighest,
                                              borderRadius: BorderRadius.circular(6),
                                            ),
                                            child: Text(
                                              info.memo,
                                              style: TextStyle(
                                                fontSize: 12,
                                                color: colorScheme.onSurfaceVariant,
                                              ),
                                            ),
                                          ),
                                        ],
                                        const Divider(height: 16),
                                        Row(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Expanded(
                                              child: Column(
                                                crossAxisAlignment:
                                                    CrossAxisAlignment.start,
                                                children: [
                                                  Row(
                                                    children: [
                                                      Icon(
                                                          Icons
                                                              .arrow_upward_rounded,
                                                          size: 14,
                                                          color: colorScheme
                                                              .primary),
                                                      const SizedBox(width: 4),
                                                      Text(
                                                        '送信元 (${info.senders.length})',
                                                        style: TextStyle(
                                                          fontSize: 12,
                                                          fontWeight:
                                                              FontWeight.bold,
                                                          color: colorScheme
                                                              .primary,
                                                        ),
                                                      ),
                                                    ],
                                                  ),
                                                  const SizedBox(height: 4),
                                                  if (info.senders.isEmpty)
                                                    Text(
                                                      '未設定',
                                                      style: TextStyle(
                                                        fontSize: 12,
                                                        color: colorScheme
                                                            .onSurfaceVariant
                                                            .withValues(
                                                                alpha: 0.5),
                                                      ),
                                                    )
                                                  else
                                                    ...info.senders.map((s) =>
                                                        InkWell(
                                                          onTap: () =>
                                                              PartEditSheet
                                                                  .show(context,
                                                                      part: s
                                                                          .part),
                                                          child: Padding(
                                                            padding:
                                                                const EdgeInsets
                                                                    .symmetric(
                                                                    vertical:
                                                                        2),
                                                            child: Text(
                                                              '• ${s.part.partName} (${s.connect.typeLabel})',
                                                              style:
                                                                  const TextStyle(
                                                                      fontSize:
                                                                          12),
                                                            ),
                                                          ),
                                                        )),
                                                ],
                                              ),
                                            ),
                                            const SizedBox(width: 12),
                                            Expanded(
                                              child: Column(
                                                crossAxisAlignment:
                                                    CrossAxisAlignment.start,
                                                children: [
                                                  Row(
                                                    children: [
                                                      Icon(
                                                          Icons
                                                              .arrow_downward_rounded,
                                                          size: 14,
                                                          color: colorScheme
                                                              .tertiary),
                                                      const SizedBox(width: 4),
                                                      Text(
                                                        '受信先 (${info.receivers.length})',
                                                        style: TextStyle(
                                                          fontSize: 12,
                                                          fontWeight:
                                                              FontWeight.bold,
                                                          color: colorScheme
                                                              .tertiary,
                                                        ),
                                                      ),
                                                    ],
                                                  ),
                                                  const SizedBox(height: 4),
                                                  if (info.receivers.isEmpty)
                                                    Text(
                                                      '未設定',
                                                      style: TextStyle(
                                                        fontSize: 12,
                                                        color: colorScheme
                                                            .onSurfaceVariant
                                                            .withValues(
                                                                alpha: 0.5),
                                                      ),
                                                    )
                                                  else
                                                    ...info.receivers.map((r) =>
                                                        InkWell(
                                                          onTap: () =>
                                                              PartEditSheet
                                                                  .show(context,
                                                                      part: r
                                                                          .part),
                                                          child: Padding(
                                                            padding:
                                                                const EdgeInsets
                                                                    .symmetric(
                                                                    vertical:
                                                                        2),
                                                            child: Text(
                                                              '• ${r.part.partName} (${r.connect.typeLabel})',
                                                              style:
                                                                  const TextStyle(
                                                                      fontSize:
                                                                          12),
                                                            ),
                                                          ),
                                                        )),
                                                ],
                                              ),
                                            ),
                                          ],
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
                SingleChildScrollView(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _buildHealthScoreCard(context, circuitReport, diagnostics.length),
                      const SizedBox(height: 16),
                      if (circuitReport.items.isNotEmpty) ...[
                        Row(
                          children: [
                            const Icon(Icons.alt_route_rounded, size: 18),
                            const SizedBox(width: 6),
                            Text(
                              '回路構造・動作フロー診断 (${circuitReport.items.length}件)',
                              style: theme.textTheme.titleSmall?.copyWith(
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        ...circuitReport.items.map((item) {
                          final isErr = item.isError;
                          return Card(
                            margin: const EdgeInsets.only(bottom: 10),
                            color: isErr
                                ? colorScheme.errorContainer.withValues(alpha: 0.8)
                                : colorScheme.surfaceContainerHigh,
                            child: Padding(
                              padding: const EdgeInsets.all(12),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Icon(
                                        isErr
                                            ? Icons.error_outline_rounded
                                            : Icons.warning_amber_rounded,
                                        color: isErr
                                            ? colorScheme.error
                                            : Colors.orange,
                                        size: 20,
                                      ),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Text(
                                          item.title,
                                          style: TextStyle(
                                            fontWeight: FontWeight.bold,
                                            color: isErr
                                                ? colorScheme.onErrorContainer
                                                : colorScheme.onSurface,
                                          ),
                                        ),
                                      ),
                                      if (item.relatedChannel != null)
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                              horizontal: 8, vertical: 2),
                                          decoration: BoxDecoration(
                                            color: ChannelColors.getColor(item.relatedChannel!)
                                                .withValues(alpha: 0.15),
                                            borderRadius: BorderRadius.circular(6),
                                            border: Border.all(
                                              color: ChannelColors.getColor(item.relatedChannel!)
                                                  .withValues(alpha: 0.4),
                                            ),
                                          ),
                                          child: Text(
                                            'CH ${item.relatedChannel.toString().padLeft(3, "0")}',
                                            style: TextStyle(
                                              fontSize: 11,
                                              fontWeight: FontWeight.bold,
                                              color: ChannelColors.getColor(item.relatedChannel!),
                                            ),
                                          ),
                                        ),
                                    ],
                                  ),
                                  const SizedBox(height: 6),
                                  Text(
                                    item.description,
                                    style: TextStyle(
                                      fontSize: 13,
                                      color: isErr
                                          ? colorScheme.onErrorContainer
                                          : colorScheme.onSurfaceVariant,
                                    ),
                                  ),
                                  if (item.relatedPartIds.isNotEmpty) ...[
                                    const SizedBox(height: 8),
                                    Wrap(
                                      spacing: 6,
                                      runSpacing: 4,
                                      children: item.relatedPartIds.map((pId) {
                                        final p = provider.allParts
                                            .where((part) => part.id == pId)
                                            .firstOrNull;
                                        final name = p?.partName ?? pId;
                                        return ActionChip(
                                          avatar: const Icon(Icons.edit_outlined, size: 14),
                                          label: Text(
                                            name,
                                            style: const TextStyle(fontSize: 11),
                                          ),
                                          onPressed: p != null
                                              ? () => PartEditSheet.show(context, part: p)
                                              : null,
                                        );
                                      }).toList(),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          );
                        }),
                        const SizedBox(height: 16),
                      ],
                      Row(
                        children: [
                          const Icon(Icons.cable_rounded, size: 18),
                          const SizedBox(width: 6),
                          Text(
                            'チャンネル接続状態診断 (${diagnostics.length}件)',
                            style: theme.textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      if (diagnostics.isEmpty)
                        Card(
                          color: colorScheme.surfaceContainerLow,
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 16, vertical: 12),
                            child: Row(
                              children: [
                                const Icon(Icons.check_circle_rounded,
                                    color: Colors.green, size: 20),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    '未接続の送信専用・受信専用チャンネルはありません',
                                    style: TextStyle(
                                      fontSize: 13,
                                      color: colorScheme.onSurfaceVariant,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        )
                      else
                        ...diagnostics.map((item) {
                          final isError =
                              item.severity == DiagnosticSeverity.error;

                          return Card(
                            margin: const EdgeInsets.only(bottom: 10),
                            color: isError
                                ? colorScheme.errorContainer
                                : colorScheme.surfaceContainerHigh,
                            child: ListTile(
                              leading: Icon(
                                isError
                                    ? Icons.error_outline_rounded
                                    : Icons.warning_amber_rounded,
                                color: isError
                                    ? colorScheme.error
                                    : Colors.orange,
                              ),
                              title: Text(
                                item.title,
                                style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  color: isError
                                      ? colorScheme.onErrorContainer
                                      : colorScheme.onSurface,
                                ),
                              ),
                              subtitle: Text(
                                item.message,
                                style: TextStyle(
                                  color: isError
                                      ? colorScheme.onErrorContainer
                                      : colorScheme.onSurfaceVariant,
                                ),
                              ),
                              trailing: item.partId != null
                                  ? IconButton(
                                      icon: const Icon(Icons.edit_outlined),
                                      onPressed: () {
                                        final target = provider.allParts
                                            .where((p) => p.id == item.partId)
                                            .firstOrNull;
                                        if (target != null) {
                                          PartEditSheet.show(context,
                                              part: target);
                                        }
                                      },
                                    )
                                  : null,
                            ),
                          );
                        }),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildHealthScoreCard(
    BuildContext context,
    CircuitDiagnosisReport circuitReport,
    int channelDiagnosticsCount,
  ) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final score = circuitReport.healthScore;
    final totalIssues = circuitReport.items.length + channelDiagnosticsCount;

    final scoreColor = score >= 80
        ? Colors.green
        : score >= 50
            ? Colors.orange
            : colorScheme.error;

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: scoreColor.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: scoreColor.withValues(alpha: 0.3)),
      ),
      child: Row(
        children: [
          Stack(
            alignment: Alignment.center,
            children: [
              SizedBox(
                width: 54,
                height: 54,
                child: CircularProgressIndicator(
                  value: score / 100,
                  backgroundColor: scoreColor.withValues(alpha: 0.2),
                  color: scoreColor,
                  strokeWidth: 6,
                ),
              ),
              Text(
                '$score%',
                style: TextStyle(
                  fontWeight: FontWeight.bold,
                  fontSize: 14,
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
                    fontSize: 15,
                    color: scoreColor,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  totalIssues == 0
                      ? '無限ループや競合、未接続チャンネル等の問題は検出されていません。'
                      : '合計 $totalIssues 件の診断項目（回路: ${circuitReport.items.length}件、チャンネル: $channelDiagnosticsCount件）が検出されました。',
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
    );
  }
}
