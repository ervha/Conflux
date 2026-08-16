import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';
import '../../../models/part_template.dart';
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
        title: const Text('テンプレート & 設定'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _buildSectionHeader(context, 'パーツテンプレート (${templates.length})'),
          Card(
            child: templates.isEmpty
                ? const Padding(
                    padding: EdgeInsets.all(16),
                    child: Text('保存されているテンプレートはありません'),
                  )
                : ListView.separated(
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    itemCount: templates.length,
                    separatorBuilder: (_, _) => const Divider(height: 1),
                    itemBuilder: (ctx, index) {
                      final tpl = templates[index];
                      return ListTile(
                        title: Text(tpl.name,
                            style: const TextStyle(fontWeight: FontWeight.bold)),
                        subtitle: Text(
                          '${tpl.cubeType} / コネクト: ${tpl.connects.length}個',
                          style: TextStyle(color: colorScheme.onSurfaceVariant),
                        ),
                        trailing: IconButton(
                          icon: Icon(Icons.delete_outline,
                              color: colorScheme.error),
                          onPressed: () => _confirmDeleteTemplate(context, tpl),
                        ),
                      );
                    },
                  ),
          ),
          const SizedBox(height: 20),
          _buildSectionHeader(context, 'タグ管理 (${tags.length})'),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      ...tags.map((tag) => InputChip(
                            label: Text('#$tag'),
                            onDeleted: () => provider.deleteTag(tag),
                          )),
                      ActionChip(
                        avatar: const Icon(Icons.add, size: 16),
                        label: const Text('タグ追加'),
                        onPressed: () => _showAddTagDialog(context),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 20),
          _buildSectionHeader(context, 'データ入出力 & バックアップ'),
          Card(
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.code_rounded),
                  title: const Text('JSON データをエクスポート'),
                  subtitle: const Text('全スペース・パーツ情報をクリップボードや共有に保存'),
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
          const Card(
            child: ListTile(
              leading: Icon(Icons.info_outline_rounded),
              title: Text('Connect App for PSO2NGS'),
              subtitle: Text('バージョン: v0.1.0 (ビルド 1)\nローカル保存対応'),
            ),
          ),
          const SizedBox(height: 40),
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

  void _showAddTagDialog(BuildContext context) {
    final ctrl = TextEditingController();
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('タグを追加'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(
            labelText: 'タグ名',
            hintText: '例: エレベーター',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('キャンセル'),
          ),
          FilledButton(
            onPressed: () {
              final tag = ctrl.text.trim();
              if (tag.isNotEmpty) {
                context.read<ConnectProvider>().addTag(tag);
                Navigator.pop(ctx);
              }
            },
            child: const Text('追加'),
          ),
        ],
      ),
    );
  }

  void _confirmDeleteTemplate(BuildContext context, PartTemplate tpl) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('テンプレートを削除'),
        content: Text('「${tpl.name}」を削除しますか？'),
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
              context.read<ConnectProvider>().deleteTemplate(tpl.name);
              Navigator.pop(ctx);
            },
            child: const Text('削除'),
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
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('JSONまたはCSV文字列を貼り付けてください:'),
            const SizedBox(height: 10),
            TextField(
              controller: textCtrl,
              maxLines: 6,
              decoration: const InputDecoration(
                hintText: '{"spaces": [...], "parts": [...]} または CSVデータ',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () async {
              final data = await Clipboard.getData(Clipboard.kTextPlain);
              if (data?.text != null) {
                textCtrl.text = data!.text!;
              }
            },
            child: const Text('貼付'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('キャンセル'),
          ),
          FilledButton(
            onPressed: () async {
              final input = textCtrl.text.trim();
              if (input.isEmpty) return;

              final provider = context.read<ConnectProvider>();
              final scaffoldMessenger = ScaffoldMessenger.of(context);
              final nav = Navigator.of(ctx);

              bool success = false;
              if (input.startsWith('{') || input.startsWith('[')) {
                success = await provider.importJsonData(input);
              } else {
                success = await provider.importCsvData(input);
              }

              nav.pop();
              scaffoldMessenger.showSnackBar(
                SnackBar(
                  content: Text(success ? 'データをインポートしました' : 'インポートに失敗しました'),
                ),
              );
            },
            child: const Text('読み込み'),
          ),
        ],
      ),
    );
  }
}
