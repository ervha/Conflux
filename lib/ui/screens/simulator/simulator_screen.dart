import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../models/part_item.dart';
import '../../../providers/connect_provider.dart';
import '../../../providers/simulation_controller.dart';
import '../parts/part_edit_sheet.dart';
import '../parts/widgets/space_selector_bar.dart';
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
    final simController = context.watch<SimulationController>();
    final parts = connectProvider.currentSpaceParts;

    simController.updateParts(parts);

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
            icon: const Icon(Icons.auto_awesome_mosaic_rounded),
            tooltip: 'パーツ自動整列',
            onPressed: () => _autoArrangeNodes(context, parts),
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

  void _autoArrangeNodes(BuildContext context, List<PartItem> parts) {
    final provider = context.read<ConnectProvider>();
    double currentX = 80.0;
    double currentY = 100.0;
    const double colWidth = 240.0;
    const double rowHeight = 160.0;
    const int maxRows = 4;

    int row = 0;
    for (final p in parts) {
      provider.updatePartPosition(p.id, currentX, currentY);
      row++;
      currentY += rowHeight;
      if (row >= maxRows) {
        row = 0;
        currentY = 100.0;
        currentX += colWidth;
      }
    }

    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('パーツを自動整列しました')),
    );
  }
}
