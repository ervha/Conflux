import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../providers/connect_provider.dart';
import '../../../providers/simulation_controller.dart';
import '../channels/widgets/channel_mini_map_dialog.dart';
import '../parts/part_edit_sheet.dart';
import '../parts/widgets/space_selector_bar.dart';
import 'widgets/circuit_diagnosis_dialog.dart';
import 'widgets/live_room_dialog.dart';
import 'widgets/recipe_sheet_dialog.dart';
import 'widgets/sim_canvas.dart';
import 'widgets/sim_control_bar.dart';
import 'widgets/wiring_checklist_dialog.dart';

class SimulatorScreen extends StatefulWidget {
  const SimulatorScreen({super.key});

  @override
  State<SimulatorScreen> createState() => _SimulatorScreenState();
}

class _SimulatorScreenState extends State<SimulatorScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final parts = context.read<ConnectProvider>().currentSpaceParts;
      context.read<SimulationController>().updateParts(parts);
    });
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final connectProvider = context.watch<ConnectProvider>();
    final parts = connectProvider.currentSpaceParts;
    final diag = connectProvider.getCircuitDiagnosis();
    final activeRoom = connectProvider.activeLiveRoom;

    return Scaffold(
      appBar: AppBar(
        title: const Text('コネクトシミュレーター'),
        actions: [
          IconButton(
            icon: Icon(
              activeRoom != null ? Icons.hub_rounded : Icons.hub_outlined,
              color: activeRoom != null ? colorScheme.primary : null,
            ),
            tooltip: activeRoom != null
                ? 'ライブ共同編集: ${activeRoom.roomId} に接続中'
                : 'ライブ共同編集ルーム / 共有',
            onPressed: () => showDialog(
              context: context,
              builder: (ctx) => const LiveRoomDialog(),
            ),
          ),
          IconButton(
            icon: const Icon(Icons.add_rounded),
            tooltip: connectProvider.canEditCurrentSpace ? 'パーツ追加' : '閲覧専用のため編集不可',
            onPressed: connectProvider.canEditCurrentSpace
                ? () => PartEditSheet.show(context)
                : () {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('閲覧専用ルームのため、パーツの追加・編集はできません'),
                      ),
                    );
                  },
          ),
          IconButton(
            icon: const Icon(Icons.grid_view_rounded),
            tooltip: 'チャンネルマップ',
            onPressed: () => ChannelMiniMapDialog.show(context),
          ),
          IconButton(
            icon: const Icon(Icons.checklist_rtl_rounded),
            tooltip: 'ゲーム内配線チェックリスト (施工モード)',
            onPressed: () => WiringChecklistDialog.show(context),
          ),
          Badge(
            label: Text('${diag.healthScore}%'),
            backgroundColor: diag.hasErrors
                ? colorScheme.error
                : diag.hasIssues
                    ? Colors.orange
                    : Colors.green,
            child: IconButton(
              icon: const Icon(Icons.health_and_safety_rounded),
              tooltip: '回路診断レポート',
              onPressed: () => CircuitDiagnosisDialog.show(context),
            ),
          ),
          IconButton(
            icon: const Icon(Icons.assignment_outlined),
            tooltip: '配線設計図 / レシピシート',
            onPressed: () => RecipeSheetDialog.show(context),
          ),
          IconButton(
            icon: const Icon(Icons.auto_awesome_mosaic_rounded),
            tooltip: 'シグナルフロー自動整列',
            onPressed: () {
              connectProvider.autoArrangeCurrentSpaceParts();
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content: Text('シグナルフロー順に自動整列しました')),
              );
            },
          ),
        ],
      ),
      body: Column(
        children: [
          if (activeRoom != null)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              color: activeRoom.canEdit
                  ? colorScheme.primaryContainer.withValues(alpha: 0.9)
                  : colorScheme.surfaceContainerHighest,
              child: Row(
                children: [
                  Icon(
                    activeRoom.canEdit ? Icons.sync_rounded : Icons.lock_rounded,
                    size: 16,
                    color: activeRoom.canEdit
                        ? colorScheme.onPrimaryContainer
                        : colorScheme.onSurfaceVariant,
                  ),
                  const SizedBox(width: 8),
                  Text(
                    'Live ルーム [${activeRoom.roomId}] - ${activeRoom.canEdit ? "共同編集モード" : "閲覧専用モード"}',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.bold,
                      color: activeRoom.canEdit
                          ? colorScheme.onPrimaryContainer
                          : colorScheme.onSurfaceVariant,
                    ),
                  ),
                  const Spacer(),
                  InkWell(
                    onTap: () => showDialog(
                      context: context,
                      builder: (ctx) => const LiveRoomDialog(),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      child: Text(
                        '共有・設定',
                        style: TextStyle(
                          fontSize: 12,
                          color: activeRoom.canEdit
                              ? colorScheme.onPrimaryContainer
                              : colorScheme.primary,
                          decoration: TextDecoration.underline,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          const SpaceSelectorBar(),
          const SimControlBar(),
          Expanded(
            child: SimCanvas(
              parts: parts,
              onEditPart: (part) {
                if (connectProvider.canEditCurrentSpace) {
                  PartEditSheet.show(context, part: part);
                } else {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('閲覧専用ルームのため、パーツの編集はできません'),
                    ),
                  );
                }
              },
            ),
          ),
        ],
      ),
    );
  }
}
