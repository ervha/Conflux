import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';
import '../../../core/constants/app_constants.dart';
import '../../../models/blueprint_template.dart';
import '../../../providers/auth_provider.dart';
import '../../../providers/connect_provider.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();
    final templates = provider.templates;
    final tags = provider.tags;

    return Scaffold(
      appBar: AppBar(
        title: const Text('アカウント & 設定'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _buildSectionHeader(context, 'Google アカウント & クラウド同期 (Firebase)'),
          _buildAccountSection(context),
          const SizedBox(height: 20),
          _buildSectionHeader(context, 'ブループリント & テンプレート (${templates.length})'),
          Card(
            child: Column(
              children: [
                if (templates.isEmpty)
                  const Padding(
                    padding: EdgeInsets.all(24),
                    child: Center(
                      child: Text('登録されているブループリント/テンプレートはありません'),
                    ),
                  )
                else
                  ...templates.map((template) {
                    return ListTile(
                      leading: Icon(
                        template.isSinglePart ? Icons.dashboard_customize_rounded : Icons.account_tree_rounded,
                        color: colorScheme.primary,
                      ),
                      title: Text(
                        template.name,
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
                      subtitle: Text(
                        '${template.category} | パーツ ${template.parts.length} 個\n${template.description}',
                        style: TextStyle(
                          color: colorScheme.onSurfaceVariant,
                          fontSize: 12,
                        ),
                      ),
                      isThreeLine: template.description.isNotEmpty,
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          FilledButton.tonal(
                            child: const Text('展開'),
                            onPressed: () => _showApplyTemplateDialog(context, template),
                          ),
                          IconButton(
                            icon: Icon(Icons.delete_outline, color: colorScheme.error),
                            onPressed: () => _confirmDeleteTemplate(context, template),
                          ),
                        ],
                      ),
                    );
                  }),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.save_as_rounded),
                  title: const Text('現在のスペースをテンプレート保存'),
                  subtitle: Text('「${provider.currentSpace}」の構成を回路ブループリントとして登録'),
                  trailing: const Icon(Icons.chevron_right_rounded),
                  onTap: () => _showSaveTemplateDialog(context),
                ),
              ],
            ),
          ),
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
                  leading: const Icon(Icons.file_upload_outlined),
                  title: const Text('全データを JSON エクスポート'),
                  subtitle: const Text('全スペース・パーツ・プリセットを一括保存'),
                  onTap: () {
                    final jsonStr = provider.exportJsonData();
                    Share.share(jsonStr, subject: 'ConnectApp_Backup.json');
                  },
                  trailing: IconButton(
                    icon: const Icon(Icons.copy_rounded),
                    tooltip: 'クリップボードにコピー',
                    onPressed: () {
                      final jsonStr = provider.exportJsonData();
                      Clipboard.setData(ClipboardData(text: jsonStr));
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('JSONをクリップボードにコピーしました')),
                      );
                    },
                  ),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.table_chart_rounded),
                  title: const Text('CSV データをエクスポート'),
                  subtitle: const Text('選択中スペースのパーツ一覧をCSV形式で保存'),
                  onTap: () {
                    final csvStr = provider.exportCsvData();
                    Share.share(csvStr, subject: 'ConnectApp_Space.csv');
                  },
                  trailing: IconButton(
                    icon: const Icon(Icons.copy_rounded),
                    tooltip: 'クリップボードにコピー',
                    onPressed: () {
                      final csvStr = provider.exportCsvData();
                      Clipboard.setData(ClipboardData(text: csvStr));
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('CSVをクリップボードにコピーしました')),
                      );
                    },
                  ),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.file_download_outlined),
                  title: const Text('JSON / CSV からインポート'),
                  subtitle: const Text('クリップボードまたはファイルから読み込み'),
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
                    label: const Text('クラウドへ保存'),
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

  void _showApplyTemplateDialog(BuildContext context, BlueprintTemplate template) {
    final provider = context.read<ConnectProvider>();
    bool createNew = false;
    final spaceNameCtrl = TextEditingController(text: template.name);

    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text('テンプレート「${template.name}」を展開'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '収録パーツ: ${template.parts.length} 個\nカテゴリ: ${template.category}',
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              if (template.description.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(template.description),
              ],
              const SizedBox(height: 16),
              SegmentedButton<bool>(
                segments: const [
                  ButtonSegment(
                    value: false,
                    label: Text('現在スペースに追加'),
                    icon: Icon(Icons.add_to_photos_rounded),
                  ),
                  ButtonSegment(
                    value: true,
                    label: Text('新規スペース作成'),
                    icon: Icon(Icons.create_new_folder_rounded),
                  ),
                ],
                selected: {createNew},
                onSelectionChanged: (val) {
                  setDialogState(() => createNew = val.first);
                },
              ),
              const SizedBox(height: 12),
              if (createNew)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: TextField(
                    controller: spaceNameCtrl,
                    decoration: const InputDecoration(
                      labelText: '新しいスペース名',
                      border: OutlineInputBorder(),
                    ),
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
              child: const Text('展開する'),
              onPressed: () {
                provider.applyTemplate(
                  template,
                  createNewSpace: createNew,
                  newSpaceName: spaceNameCtrl.text.trim(),
                );
                Navigator.pop(ctx);
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text('テンプレート「${template.name}」を展開しました')),
                );
              },
            ),
          ],
        ),
      ),
    );
  }

  void _confirmDeleteTemplate(BuildContext context, BlueprintTemplate template) {
    final provider = context.read<ConnectProvider>();
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('テンプレートの削除'),
        content: Text('「${template.name}」を削除してもよろしいですか？'),
        actions: [
          TextButton(
            child: const Text('キャンセル'),
            onPressed: () => Navigator.pop(ctx),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(context).colorScheme.error,
              foregroundColor: Theme.of(context).colorScheme.onError,
            ),
            child: const Text('削除'),
            onPressed: () {
              provider.deleteTemplate(template.id);
              Navigator.pop(ctx);
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(content: Text('「${template.name}」を削除しました')),
              );
            },
          ),
        ],
      ),
    );
  }

  void _showSaveTemplateDialog(BuildContext context) {
    final provider = context.read<ConnectProvider>();
    final titleCtrl = TextEditingController(text: '${provider.currentSpace} テンプレート');
    final descCtrl = TextEditingController();
    String category = '回路設計図';

    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('現在のスペースをテンプレート保存'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: titleCtrl,
                decoration: const InputDecoration(labelText: 'テンプレート名'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: descCtrl,
                decoration: const InputDecoration(labelText: '説明（任意）'),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: category,
                decoration: const InputDecoration(labelText: 'カテゴリ'),
                items: const [
                  DropdownMenuItem(value: '回路設計図', child: Text('回路設計図')),
                  DropdownMenuItem(value: '論理回路', child: Text('論理回路')),
                  DropdownMenuItem(value: 'ギミック', child: Text('ギミック')),
                  DropdownMenuItem(value: 'アトラクション', child: Text('アトラクション')),
                  DropdownMenuItem(value: 'パーツ単体', child: Text('パーツ単体')),
                ],
                onChanged: (val) => setDialogState(() => category = val!),
              ),
            ],
          ),
          actions: [
            TextButton(
              child: const Text('キャンセル'),
              onPressed: () => Navigator.pop(ctx),
            ),
            FilledButton(
              child: const Text('保存'),
              onPressed: () {
                if (titleCtrl.text.trim().isEmpty) return;
                provider.saveSpaceAsTemplate(
                  titleCtrl.text.trim(),
                  category,
                  descCtrl.text.trim(),
                );
                Navigator.pop(ctx);
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('テンプレートを保存しました')),
                );
              },
            ),
          ],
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
