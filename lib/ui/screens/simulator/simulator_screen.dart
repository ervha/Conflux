import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../providers/connect_provider.dart';
import '../../../providers/simulation_controller.dart';
import '../channels/widgets/channel_mini_map_dialog.dart';
import '../parts/part_edit_sheet.dart';
import '../parts/widgets/space_selector_bar.dart';
import 'widgets/circuit_diagnosis_dialog.dart';
import 'widgets/recipe_sheet_dialog.dart';
import 'widgets/sim_canvas.dart';
import 'widgets/sim_control_bar.dart';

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
    final connectProvider = context.watch<ConnectProvider>();
    final parts = connectProvider.currentSpaceParts;
    final diag = connectProvider.getCircuitDiagnosis();

    return Scaffold(
      appBar: AppBar(
        title: const Text('コネクトシミュレーター'),
        actions: [
          IconButton(
            icon: const Icon(Icons.add_rounded),
            tooltip: 'パーツ追加',
            onPressed: () => PartEditSheet.show(context),
          ),
          IconButton(
            icon: const Icon(Icons.grid_view_rounded),
            tooltip: 'チャンネルマップ',
            onPressed: () => ChannelMiniMapDialog.show(context),
          ),
          Badge(
            label: Text('${diag.healthScore}%'),
            backgroundColor: diag.hasErrors
                ? Theme.of(context).colorScheme.error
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
          const SpaceSelectorBar(),
          const SimControlBar(),
          Expanded(
            child: SimCanvas(
              parts: parts,
              onEditPart: (part) => PartEditSheet.show(context, part: part),
            ),
          ),
        ],
      ),
    );
  }
}
