import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../../../../models/connect_backup_snapshot.dart';
import '../../../../providers/connect_provider.dart';

class BackupRestoreSheet extends StatelessWidget {
  const BackupRestoreSheet({super.key});

  static void show(BuildContext context) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => const BackupRestoreSheet(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final connectProvider = context.watch<ConnectProvider>();
    final snapshots = connectProvider.backupSnapshots;

    final dateFormat = DateFormat('yyyy/MM/dd HH:mm:ss');

    return DraggableScrollableSheet(
      initialChildSize: 0.85,
      minChildSize: 0.5,
      maxChildSize: 0.95,
      expand: false,
      builder: (context, scrollController) {
        return Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 16, 8),
              child: Row(
                children: [
                  Icon(Icons.history_toggle_off_rounded,
                      color: colorScheme.primary, size: 28),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'タイムマシン自動バックアップ',
                          style: theme.textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        Text(
                          '編集やLiveRoom参加時に自動保存された過去の世代 (${snapshots.length}件)',
                          style: theme.textTheme.bodySmall?.copyWith(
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
            ),
            const Divider(height: 1),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              child: Row(
                children: [
                  Expanded(
                    child: FilledButton.tonalIcon(
                      icon: const Icon(Icons.save_rounded, size: 18),
                      label: const Text('現在の状態を手動バックアップ'),
                      onPressed: () async {
                        await connectProvider.createBackupSnapshot('手動バックアップ');
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text('現在の状態をバックアップしました'),
                            ),
                          );
                        }
                      },
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: snapshots.isEmpty
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.archive_outlined,
                              size: 48,
                              color: colorScheme.outline.withValues(alpha: 0.5)),
                          const SizedBox(height: 12),
                          Text(
                            'バックアップ履歴はまだありません',
                            style: TextStyle(color: colorScheme.onSurfaceVariant),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'LiveRoom参加時や編集時に自動的に作成されます',
                            style: TextStyle(
                              fontSize: 12,
                              color: colorScheme.outline,
                            ),
                          ),
                        ],
                      ),
                    )
                  : ListView.separated(
                      controller: scrollController,
                      padding: const EdgeInsets.symmetric(
                          horizontal: 16, vertical: 8),
                      itemCount: snapshots.length,
                      separatorBuilder: (context, index) => const SizedBox(height: 8),
                      itemBuilder: (ctx, idx) {
                        final s = snapshots[idx];
                        final timeStr = dateFormat.format(s.timestamp);

                        return Card(
                          elevation: 0,
                          color: colorScheme.surfaceContainerHigh,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                            side: BorderSide(
                              color: colorScheme.outlineVariant
                                  .withValues(alpha: 0.5),
                            ),
                          ),
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: Row(
                              children: [
                                CircleAvatar(
                                  radius: 20,
                                  backgroundColor: colorScheme.primaryContainer,
                                  child: Text(
                                    '${s.totalPartsCount}',
                                    style: TextStyle(
                                      color: colorScheme.onPrimaryContainer,
                                      fontWeight: FontWeight.bold,
                                      fontSize: 13,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        s.reason,
                                        style: const TextStyle(
                                          fontWeight: FontWeight.bold,
                                          fontSize: 14,
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        '$timeStr • スペース ${s.spaces.length}個 • パーツ計 ${s.totalPartsCount}個',
                                        style: TextStyle(
                                          fontSize: 12,
                                          color: colorScheme.onSurfaceVariant,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                FilledButton.icon(
                                  icon: const Icon(Icons.restore_rounded,
                                      size: 16),
                                  label: const Text('復元'),
                                  style: FilledButton.styleFrom(
                                    visualDensity: VisualDensity.compact,
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 12, vertical: 6),
                                  ),
                                  onPressed: () => _confirmRestore(
                                      context, connectProvider, s),
                                ),
                                IconButton(
                                  icon: Icon(Icons.delete_outline_rounded,
                                      size: 20, color: colorScheme.error),
                                  tooltip: '削除',
                                  onPressed: () => connectProvider
                                      .deleteBackupSnapshot(s.id),
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
            ),
          ],
        );
      },
    );
  }

  void _confirmRestore(
    BuildContext context,
    ConnectProvider provider,
    ConnectBackupSnapshot snapshot,
  ) {
    final dateFormat = DateFormat('yyyy/MM/dd HH:mm:ss');
    final timeStr = dateFormat.format(snapshot.timestamp);

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('このバックアップへ復元'),
        content: Text(
          '【${snapshot.reason}】\n日時: $timeStr\nパーツ数: ${snapshot.totalPartsCount}個\n\n現在の状態を自動バックアップした上で、この時点の状態へ完全に復元します。\nよろしいですか？',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('キャンセル'),
          ),
          FilledButton(
            onPressed: () async {
              Navigator.pop(ctx);
              await provider.restoreBackupSnapshot(snapshot);
              if (context.mounted) {
                Navigator.pop(context);
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text('$timeStr の状態へ正常に復元しました'),
                    backgroundColor: Colors.green.shade700,
                  ),
                );
              }
            },
            child: const Text('復元する'),
          ),
        ],
      ),
    );
  }
}
