import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../core/constants/channel_colors.dart';
import '../../../models/channel_info.dart';
import '../../../providers/connect_provider.dart';
import '../parts/part_edit_sheet.dart';
import '../parts/widgets/space_selector_bar.dart';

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

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();

    final matrix = provider.getChannelMatrix();
    final diagnostics = provider.getDiagnostics();
    final nextAvailableCh = provider.getNextAvailableChannel();

    final channels = matrix.keys.toList()..sort();
    final filteredChannels = channels.where((ch) {
      final info = matrix[ch]!;
      if (_filter == 'connected') return info.isConnected;
      if (_filter == 'unconnected') return !info.isConnected;
      return true;
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('チャンネルマップ & 診断'),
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
                    label: Text(diagnostics.length.toString()),
                    isLabelVisible: diagnostics.isNotEmpty,
                    child: const Icon(Icons.health_and_safety_rounded, size: 18),
                  ),
                  const SizedBox(width: 6),
                  const Text('設計診断'),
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
                                          ],
                                        ),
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
                diagnostics.isEmpty
                    ? Center(
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            const Icon(Icons.check_circle_outline_rounded,
                                size: 64, color: Colors.green),
                            const SizedBox(height: 12),
                            Text(
                              '設計エラーは見つかりませんでした',
                              style: theme.textTheme.titleMedium?.copyWith(
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'すべてのパーツとチャンネルが正しく接続されています',
                              style: TextStyle(
                                  color: colorScheme.onSurfaceVariant),
                            ),
                          ],
                        ),
                      )
                    : ListView.builder(
                        padding: const EdgeInsets.all(16),
                        itemCount: diagnostics.length,
                        itemBuilder: (ctx, index) {
                          final item = diagnostics[index];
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
                        },
                      ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
