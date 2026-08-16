import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';
import '../../../models/blueprint_preset.dart';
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
    final presets = provider.allPresets;
    final tags = provider.tags;

    return Scaffold(
      appBar: AppBar(
        title: const Text('プリセット & 設定'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _buildSectionHeader(context, 'ブループリント・プリセット (${presets.length})'),
          Card(
            child: Column(
              children: [
                ...presets.map((preset) {
                  final isCustom = provider.customPresets.any((p) => p.id == preset.id);

                  return ListTile(
                    leading: Icon(
                      isCustom ? Icons.bookmark_added_rounded : Icons.extension_rounded,
                      color: colorScheme.primary,
                    ),
                    title: Text(
                      preset.title,
                      style: const TextStyle(fontWeight: FontWeight.bold),
                    ),
                    subtitle: Text(
                      '${preset.category} | パーツ ${preset.parts.length} 個\n${preset.description}',
                      style: TextStyle(
                        color: colorScheme.onSurfaceVariant,
                        fontSize: 12,
                      ),
                    ),
                    isThreeLine: preset.description.isNotEmpty,
                    trailing: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        FilledButton.tonal(
                          child: const Text('展開'),
                          onPressed: () => _showApplyPresetDialog(context, preset),
                        ),
                        if (isCustom)
                          IconButton(
                            icon: Icon(Icons.delete_outline, color: colorScheme.error),
                            onPressed: () => provider.deleteCustomPreset(preset.id),
                          ),
                      ],
                    ),
                  );
                }),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.save_as_rounded),
                  title: const Text('現在のスペースをプリセット保存'),
                  subtitle: Text('「${provider.currentSpace}」の構成をマイプリセットとして登録'),
                  trailing: const Icon(Icons.chevron_right_rounded),
                  onTap: () => _showSavePresetDialog(context),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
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
          _buildSectionHeader(context, 'クイック共有 & バックアップ'),
          Card(
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.qr_code_2_rounded),
                  title: const Text('Base64 クイック文字列で共有'),
                  subtitle: const Text('短縮テキストで現在スペースをクリップボードにコピー'),
                  onTap: () {
                    final b64 = provider.exportCurrentSpaceAsBase64();
                    Clipboard.setData(ClipboardData(text: b64));
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Base64コードをクリップボードにコピーしました')),
                    );
                  },
                  trailing: const Icon(Icons.copy_rounded),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.input_rounded),
                  title: const Text('Base64 文字列からインポート'),
                  subtitle: const Text('共有されたコードからスペースを復元'),
                  onTap: () => _showBase64ImportDialog(context),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.code_rounded),
                  title: const Text('JSON データをエクスポート'),
                  subtitle: const Text('全スペース・パーツ情報を保存'),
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
              subtitle: Text('バージョン: v0.3.0 (ビルド 3)\nローカル保存 & プリセット対応'),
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

  void _showApplyPresetDialog(BuildContext context, BlueprintPreset preset) {
    final provider = context.read<ConnectProvider>();
    bool createNew = false;
    final spaceNameCtrl = TextEditingController(text: preset.title);

    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) {
          return AlertDialog(
            title: Text('「${preset.title}」を展開'),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('含まれるパーツ: ${preset.parts.length} 個'),
                if (preset.channelMemos.isNotEmpty)
                  Text('チャンネル用途設定: ${preset.channelMemos.length} 件'),
                const SizedBox(height: 12),
                SizedBox(
                  width: double.infinity,
                  child: SegmentedButton<bool>(
                    segments: [
                      ButtonSegment(
                        value: false,
                        label: Text('現在スペース (${provider.currentSpace})'),
                      ),
                      const ButtonSegment(
                        value: true,
                        label: Text('新規スペース'),
                      ),
                    ],
                    selected: {createNew},
                    onSelectionChanged: (val) {
                      setState(() => createNew = val.first);
                    },
                  ),
                ),
                if (createNew)
                  Padding(
                    padding: const EdgeInsets.only(top: 12),
                    child: TextField(
                      controller: spaceNameCtrl,
                      decoration: const InputDecoration(labelText: '新規スペース名'),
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
                  await provider.applyPreset(
                    preset,
                    createNewSpace: createNew,
                    newSpaceName: spaceNameCtrl.text,
                  );
                  if (ctx.mounted) {
                    Navigator.pop(ctx);
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text('「${preset.title}」を展開しました')),
                    );
                  }
                },
                child: const Text('展開する'),
              ),
            ],
          );
        },
      ),
    );
  }

  void _showSavePresetDialog(BuildContext context) {
    final titleCtrl = TextEditingController();
    final catCtrl = TextEditingController(text: 'マイギミック');
    final descCtrl = TextEditingController();

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('プリセットとして保存'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: titleCtrl,
                autofocus: true,
                decoration: const InputDecoration(
                  labelText: 'プリセット名',
                  hintText: '例: ボス部屋キー開閉ギミック',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: catCtrl,
                decoration: const InputDecoration(
                  labelText: 'カテゴリ',
                  hintText: '例: 脱出ゲーム, 演出など',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: descCtrl,
                maxLines: 2,
                decoration: const InputDecoration(
                  labelText: '説明メモ',
                ),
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
              if (titleCtrl.text.trim().isNotEmpty) {
                await context.read<ConnectProvider>().saveSpaceAsPreset(
                      titleCtrl.text,
                      catCtrl.text,
                      descCtrl.text,
                    );
                if (ctx.mounted) {
                  Navigator.pop(ctx);
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('プリセットを保存しました')),
                  );
                }
              }
            },
            child: const Text('保存'),
          ),
        ],
      ),
    );
  }

  void _showBase64ImportDialog(BuildContext context) {
    final ctrl = TextEditingController();

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Base64 コードからインポート'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text('共有されたBase64文字列を入力してください:'),
            const SizedBox(height: 10),
            TextField(
              controller: ctrl,
              maxLines: 4,
              decoration: const InputDecoration(
                hintText: 'ey... などのBase64文字列',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () async {
              final data = await Clipboard.getData(Clipboard.kTextPlain);
              if (data?.text != null) {
                ctrl.text = data!.text!;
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
              final input = ctrl.text.trim();
              if (input.isNotEmpty) {
                final success = await context
                    .read<ConnectProvider>()
                    .importSpaceFromBase64(input);
                if (ctx.mounted) {
                  Navigator.pop(ctx);
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(success ? 'スペースをインポートしました' : 'コードの読み込みに失敗しました'),
                    ),
                  );
                }
              }
            },
            child: const Text('インポート'),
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
