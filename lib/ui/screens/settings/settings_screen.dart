import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../../../core/constants/app_constants.dart';
import '../../../core/utils/file_io_utils.dart';
import '../../../models/part_item.dart';
import '../../../providers/auth_provider.dart';
import '../../../providers/connect_provider.dart';
import '../simulator/widgets/live_room_dialog.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();
    final tags = provider.tags;
    final activeRoom = provider.activeLiveRoom;

    return Scaffold(
      appBar: AppBar(
        title: const Text('アカウント & 設定'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _buildSectionHeader(context, 'リアルタイム共同編集 (Live Room)'),
          Card(
            color: activeRoom != null
                ? colorScheme.primaryContainer.withValues(alpha: 0.4)
                : null,
            child: ListTile(
              leading: Icon(
                activeRoom != null ? Icons.hub_rounded : Icons.hub_outlined,
                color: activeRoom != null ? colorScheme.primary : null,
              ),
              title: Text(
                activeRoom != null
                    ? '接続中: ルーム [${activeRoom.roomId}]'
                    : 'リアルタイム共同編集ルーム',
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              subtitle: Text(
                activeRoom != null
                    ? '権限: ${activeRoom.canEdit ? "編集者 (共同編集可能)" : "閲覧専用"}'
                    : 'URLや招待コードで編集/閲覧権限を共有しリアルタイムで共同編集',
              ),
              trailing: FilledButton.tonal(
                child: Text(activeRoom != null ? '共有・管理' : 'ルーム開く'),
                onPressed: () => showDialog(
                  context: context,
                  builder: (ctx) => const LiveRoomDialog(),
                ),
              ),
              onTap: () => showDialog(
                context: context,
                builder: (ctx) => const LiveRoomDialog(),
              ),
            ),
          ),
          const SizedBox(height: 20),
          _buildSectionHeader(context, 'Google アカウント & クラウド同期 (Firebase)'),
          _buildAccountSection(context),
          const SizedBox(height: 20),
          _buildSectionHeader(context, 'カスタムタグ (${tags.length})'),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: tags.map((t) {
                      return Chip(
                        label: Text(t),
                        onDeleted: () => provider.deleteTag(t),
                      );
                    }).toList(),
                  ),
                  if (tags.isEmpty)
                    Text('登録されたタグはありません',
                        style: TextStyle(color: colorScheme.onSurfaceVariant)),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      OutlinedButton.icon(
                        icon: const Icon(Icons.add),
                        label: const Text('新しいタグを追加'),
                        onPressed: () => _showAddTagDialog(context),
                      ),
                      if (tags.isNotEmpty) ...[
                        const SizedBox(width: 8),
                        TextButton.icon(
                          icon: Icon(Icons.delete_sweep_rounded,
                              color: colorScheme.error),
                          label: Text('すべて削除',
                              style: TextStyle(color: colorScheme.error)),
                          onPressed: () async {
                            final confirm = await showDialog<bool>(
                              context: context,
                              builder: (dCtx) => AlertDialog(
                                title: const Text('カスタムタグの全削除'),
                                content: const Text('登録されているすべてのタグを削除しますか？'),
                                actions: [
                                  TextButton(
                                    onPressed: () => Navigator.pop(dCtx, false),
                                    child: const Text('キャンセル'),
                                  ),
                                  FilledButton(
                                    style: FilledButton.styleFrom(
                                      backgroundColor: colorScheme.error,
                                    ),
                                    onPressed: () => Navigator.pop(dCtx, true),
                                    child: const Text('全削除'),
                                  ),
                                ],
                              ),
                            );
                            if (confirm == true) {
                              await provider.clearAllTags();
                            }
                          },
                        ),
                      ],
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 20),
          _buildSectionHeader(context, 'データ共有 & バックアップ'),
          Card(
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.file_download_outlined),
                  title: const Text('Base64 スペースファイル保存 (.connect)'),
                  subtitle: Text('「${provider.currentSpace}」を暗号化ファイル形式で保存・共有'),
                  trailing: const Icon(Icons.share_rounded),
                  onTap: () async {
                    final code = provider.exportCurrentSpaceAsBase64();
                    await FileIOUtils.exportAndShareBase64File(
                      spaceName: provider.currentSpace,
                      base64Code: code,
                    );
                  },
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.qr_code_2_rounded),
                  title: const Text('Base64 クイック共有コード生成'),
                  subtitle: const Text('現在のスペースを1行のテキストコードとして出力'),
                  onTap: () {
                    final code = provider.exportCurrentSpaceAsBase64();
                    Clipboard.setData(ClipboardData(text: code));
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('共有コードをクリップボードにコピーしました')),
                    );
                  },
                  trailing: FilledButton.tonal(
                    child: const Text('コピー'),
                    onPressed: () {
                      final code = provider.exportCurrentSpaceAsBase64();
                      Clipboard.setData(ClipboardData(text: code));
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('共有コードをクリップボードにコピーしました')),
                      );
                    },
                  ),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.input_rounded),
                  title: const Text('Base64 共有コードから復元'),
                  subtitle: const Text('テキストコードを貼り付けてスペースを復元'),
                  onTap: () => _showBase64ImportDialog(context),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.table_chart_rounded),
                  title: const Text('CSV ファイルをエクスポート・共有'),
                  subtitle: Text('「${provider.currentSpace}」のパーツ一覧を.csvファイルで出力'),
                  trailing: const Icon(Icons.share_rounded),
                  onTap: () async {
                    await FileIOUtils.exportAndShareCsvFile(
                      spaceName: provider.currentSpace,
                      parts: provider.currentSpaceParts,
                    );
                  },
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.file_upload_outlined),
                  title: const Text('全データ JSON バックアップファイル保存'),
                  subtitle: const Text('全スペース・パーツを一括で.jsonファイル出力'),
                  trailing: const Icon(Icons.share_rounded),
                  onTap: () async {
                    await FileIOUtils.exportAndShareJsonFile(
                      spaces: provider.spaces,
                      parts: provider.allParts,
                    );
                  },
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.folder_open_rounded),
                  title: const Text('ファイルからインポート (.connect / .json / .csv)'),
                  subtitle: const Text('端末内の Base64 / JSON / CSV ファイルを選択して自動読み込み'),
                  trailing: const Icon(Icons.chevron_right_rounded),
                  onTap: () async {
                    final payload = await FileIOUtils.pickAndImportFile();
                    if (payload == null) return;

                    if (payload.type == FileImportType.base64 && payload.base64Code != null) {
                      final success = await provider.importSpaceFromBase64(
                        payload.base64Code!,
                        spaceName: '${provider.currentSpace} (復元)',
                      );
                      if (context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(success
                                ? 'Base64ファイルからスペースを復元しました'
                                : 'Base64ファイルの形式が不正です'),
                          ),
                        );
                      }
                    } else if (payload.type == FileImportType.csv && payload.csvParts != null) {
                      final parts = payload.csvParts!;
                      for (final p in parts) {
                        await provider.addPart(p);
                      }
                      if (context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(content: Text('CSVファイルから ${parts.length} 件のパーツを取り込みました')),
                        );
                      }
                    } else if (payload.type == FileImportType.json && payload.jsonData != null) {
                      final jsonData = payload.jsonData!;
                      final jsonStr = FileIOUtils.exportToJson(
                        spaces: (jsonData['spaces'] as List<dynamic>).map((e) => e.toString()).toList(),
                        parts: jsonData['parts'] as List<PartItem>,
                      );
                      await provider.importJsonData(jsonStr);
                      if (context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('JSONバックアップから全スペースを復元しました')),
                        );
                      }
                    }
                  },
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.paste_rounded),
                  title: const Text('テキスト貼り付けからインポート'),
                  subtitle: const Text('クリップボードの CSV / JSON テキストから読み込み'),
                  onTap: () => _showImportDialog(context),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          _buildSectionHeader(context, '外観 & テーマ'),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: SizedBox(
                width: double.infinity,
                child: SegmentedButton<ThemeMode>(
                  segments: const [
                    ButtonSegment(
                      value: ThemeMode.system,
                      icon: Icon(Icons.brightness_auto_rounded),
                      label: Text('システム'),
                    ),
                    ButtonSegment(
                      value: ThemeMode.light,
                      icon: Icon(Icons.light_mode_rounded),
                      label: Text('ライト'),
                    ),
                    ButtonSegment(
                      value: ThemeMode.dark,
                      icon: Icon(Icons.dark_mode_rounded),
                      label: Text('ダーク'),
                    ),
                  ],
                  selected: {provider.themeMode},
                  onSelectionChanged: (val) {
                    provider.setThemeMode(val.first);
                  },
                ),
              ),
            ),
          ),
          const SizedBox(height: 20),
          _buildSectionHeader(context, 'アプリ情報'),
          Card(
            child: ListTile(
              leading: const Icon(Icons.info_outline_rounded),
              title: const Text(AppConstants.appDescription),
              subtitle: Text('バージョン: ${AppConstants.fullVersionString}\nFirebase & Google ログイン & Firestore クラウド同期対応'),
            ),
          ),
          const SizedBox(height: 40),
        ],
      ),
    );
  }

  Widget _buildAccountSection(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final connectProvider = context.read<ConnectProvider>();
    final colorScheme = Theme.of(context).colorScheme;

    if (!auth.isAuthenticated) {
      return Card(
        color: colorScheme.surfaceContainerHighest,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(Icons.cloud_sync_rounded, color: colorScheme.primary, size: 28),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      'Google アカウントでクラウド保存',
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.bold,
                          ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                'Googleでログインすると、設計したスペース回路、チャンネルメモ、プリセットがFirestoreクラウドへ安全にバックアップされ、複数端末で同期できます。',
                style: TextStyle(fontSize: 12, color: colorScheme.onSurfaceVariant),
              ),
              const SizedBox(height: 16),
              if (auth.errorMessage != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Text(
                    auth.errorMessage!,
                    style: TextStyle(color: colorScheme.error, fontSize: 12),
                  ),
                ),
              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  icon: auth.isLoading
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                        )
                      : const Icon(Icons.login_rounded),
                  label: const Text('Google アカウントでログイン'),
                  onPressed: auth.isLoading
                      ? null
                      : () async {
                          final ok = await context.read<AuthProvider>().signInWithGoogle();
                          if (ok && context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(content: Text('Googleアカウントでログインしました')),
                            );
                          }
                        },
                ),
              ),
            ],
          ),
        ),
      );
    }

    final user = auth.user!;
    final timeStr = auth.lastSyncTime != null
        ? DateFormat('yyyy/MM/dd HH:mm').format(auth.lastSyncTime!)
        : '未同期';

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                CircleAvatar(
                  radius: 24,
                  backgroundColor: colorScheme.primaryContainer,
                  backgroundImage:
                      user.photoURL != null ? NetworkImage(user.photoURL!) : null,
                  child: user.photoURL == null
                      ? Text(
                          user.displayName?.isNotEmpty == true
                              ? user.displayName![0].toUpperCase()
                              : 'U',
                          style: TextStyle(
                            fontSize: 20,
                            fontWeight: FontWeight.bold,
                            color: colorScheme.onPrimaryContainer,
                          ),
                        )
                      : null,
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        user.displayName ?? 'Google ユーザー',
                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                      ),
                      Text(
                        user.email ?? '',
                        style: TextStyle(fontSize: 12, color: colorScheme.onSurfaceVariant),
                      ),
                      const SizedBox(height: 4),
                      Row(
                        children: [
                          Icon(Icons.cloud_done_rounded,
                              size: 14, color: colorScheme.primary),
                          const SizedBox(width: 4),
                          Text(
                            '最終同期: $timeStr',
                            style: TextStyle(
                              fontSize: 11,
                              color: colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Container(
              decoration: BoxDecoration(
                color: colorScheme.surfaceContainerHighest,
                borderRadius: BorderRadius.circular(8),
              ),
              child: SwitchListTile(
                dense: true,
                value: auth.autoSyncEnabled,
                title: const Text(
                  '自動クラウドバックアップ',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold),
                ),
                subtitle: const Text(
                  '回路の変更時および2分ごとにバックグラウンドで自動保存',
                  style: TextStyle(fontSize: 11),
                ),
                onChanged: (val) {
                  context.read<AuthProvider>().setAutoSyncEnabled(val);
                },
              ),
            ),
            const SizedBox(height: 16),
            if (auth.errorMessage != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text(
                  auth.errorMessage!,
                  style: TextStyle(color: colorScheme.error, fontSize: 12),
                ),
              ),
            Row(
              children: [
                Expanded(
                  child: FilledButton.tonalIcon(
                    icon: auth.isSyncing
                        ? const SizedBox(
                            width: 14,
                            height: 14,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.cloud_upload_rounded),
                    label: const Text('今すぐ保存'),
                    onPressed: auth.isSyncing
                        ? null
                        : () async {
                            final success =
                                await context.read<AuthProvider>().syncToCloud(connectProvider);
                            if (success && context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(content: Text('クラウドへ全データを保存しました')),
                              );
                            }
                          },
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton.icon(
                    icon: auth.isSyncing
                        ? const SizedBox(
                            width: 14,
                            height: 14,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.cloud_download_rounded),
                    label: const Text('クラウドから復元'),
                    onPressed: auth.isSyncing
                        ? null
                        : () => _confirmRestoreFromCloud(context),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton.icon(
                icon: Icon(Icons.logout_rounded, size: 16, color: colorScheme.error),
                label: Text('ログアウト', style: TextStyle(color: colorScheme.error)),
                onPressed: () async {
                  await context.read<AuthProvider>().signOut();
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('ログアウトしました')),
                    );
                  }
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _confirmRestoreFromCloud(BuildContext context) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('クラウドから復元'),
        content: const Text(
          'クラウド上のバックアップデータで現在の端末内データを上書き復元しますか？\n（現在の変更は置き換えられます）',
        ),
        actions: [
          TextButton(
            child: const Text('キャンセル'),
            onPressed: () => Navigator.pop(ctx),
          ),
          FilledButton(
            child: const Text('復元を実行'),
            onPressed: () async {
              Navigator.pop(ctx);
              final connectProvider = context.read<ConnectProvider>();
              final success = await context
                  .read<AuthProvider>()
                  .restoreFromCloud(connectProvider);
              if (success && context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('クラウドから全データを復元しました')),
                );
              }
            },
          ),
        ],
      ),
    );
  }

  Widget _buildSectionHeader(BuildContext context, String title) {
    return Padding(
      padding: const EdgeInsets.only(left: 4, bottom: 8),
      child: Text(
        title,
        style: Theme.of(context).textTheme.titleSmall?.copyWith(
              fontWeight: FontWeight.bold,
              color: Theme.of(context).colorScheme.primary,
            ),
      ),
    );
  }

  void _showBase64ImportDialog(BuildContext context) {
    final codeCtrl = TextEditingController();
    final nameCtrl = TextEditingController(text: '共有スペース');

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Base64 共有コードから復元'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              decoration: const InputDecoration(
                labelText: '復元先スペース名',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: codeCtrl,
              maxLines: 4,
              decoration: const InputDecoration(
                labelText: '共有コード（Base64）',
                hintText: 'コードをここに貼り付け',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            child: const Text('キャンセル'),
            onPressed: () => Navigator.pop(ctx),
          ),
          FilledButton(
            child: const Text('復元'),
            onPressed: () async {
              final ok = await context.read<ConnectProvider>().importSpaceFromBase64(
                    codeCtrl.text.trim(),
                    spaceName: nameCtrl.text.trim(),
                  );
              if (context.mounted) {
                Navigator.pop(ctx);
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(
                      ok ? 'スペースを正常に復元しました' : 'コードの解析に失敗しました',
                    ),
                  ),
                );
              }
            },
          ),
        ],
      ),
    );
  }

  void _showAddTagDialog(BuildContext context) {
    final ctrl = TextEditingController();
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('新規タグ作成'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(hintText: 'タグ名（例: 扉, スイッチ, タイマー）'),
        ),
        actions: [
          TextButton(
            child: const Text('キャンセル'),
            onPressed: () => Navigator.pop(ctx),
          ),
          FilledButton(
            child: const Text('追加'),
            onPressed: () {
              final tag = ctrl.text.trim();
              if (tag.isNotEmpty) {
                context.read<ConnectProvider>().addTag(tag);
              }
              Navigator.pop(ctx);
            },
          ),
        ],
      ),
    );
  }

  void _showImportDialog(BuildContext context) {
    final textCtrl = TextEditingController();

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('データインポート'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: textCtrl,
              maxLines: 5,
              decoration: const InputDecoration(
                hintText: 'JSON または CSV テキストを貼り付け',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            child: const Text('キャンセル'),
            onPressed: () => Navigator.pop(ctx),
          ),
          FilledButton(
            child: const Text('テキストから読込'),
            onPressed: () async {
              final text = textCtrl.text.trim();
              if (text.isNotEmpty) {
                final isJson = text.startsWith('{') || text.startsWith('[');
                final success = isJson
                    ? await context.read<ConnectProvider>().importJsonData(text)
                    : await context.read<ConnectProvider>().importCsvData(text);
                if (context.mounted) {
                  Navigator.pop(ctx);
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                        success
                            ? 'データを正常にインポートしました'
                            : 'データの形式を認識できませんでした',
                      ),
                    ),
                  );
                }
              }
            },
          ),
        ],
      ),
    );
  }
}
