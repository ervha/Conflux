import 'dart:io';
import 'dart:math' as math;
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../core/utils/circuit_group_utils.dart';
import '../../../../models/connect_item.dart';
import '../../../../models/part_item.dart';
import '../../../../providers/connect_provider.dart';
import '../../../../providers/simulation_controller.dart';
import '../../parts/part_edit_sheet.dart';
import '../widgets/sim_node_widget.dart';

class SimCanvas extends StatefulWidget {
  final List<PartItem> parts;
  final Function(PartItem) onEditPart;
  final bool isFullScreen;

  const SimCanvas({
    super.key,
    required this.parts,
    required this.onEditPart,
    this.isFullScreen = false,
  });

  @override
  State<SimCanvas> createState() => _SimCanvasState();
}

class _SimCanvasState extends State<SimCanvas>
    with SingleTickerProviderStateMixin {
  final TransformationController _transformController =
      TransformationController();
  final GlobalKey _canvasRepaintKey = GlobalKey();

  late AnimationController _pulseAnimController;
  bool _snapToGrid = false;
  bool _showGroupBounds = true;
  bool _showRadar = true;

  @override
  void initState() {
    super.initState();
    _pulseAnimController = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 2),
    )..repeat();

    _transformController.addListener(() {
      if (mounted) setState(() {});
    });

    WidgetsBinding.instance.addPostFrameCallback((_) {
      _fitAllNodes();
    });
  }

  @override
  void dispose() {
    _pulseAnimController.dispose();
    _transformController.dispose();
    super.dispose();
  }

  double _applyGridSnap(double val) {
    if (!_snapToGrid) return val;
    const gridSize = 40.0;
    return (val / gridSize).round() * gridSize;
  }

  void _fitAllNodes() {
    if (widget.parts.isEmpty) {
      _transformController.value = Matrix4.identity();
      return;
    }

    double minX = double.infinity;
    double minY = double.infinity;
    double maxX = -double.infinity;
    double maxY = -double.infinity;

    for (final p in widget.parts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    const nodeWidth = 260.0;
    const nodeHeight = 80.0;

    final boundWidth = (maxX - minX + nodeWidth).clamp(200.0, 10000.0);
    final boundHeight = (maxY - minY + nodeHeight).clamp(150.0, 10000.0);

    final centerX = minX + (boundWidth / 2);
    final centerY = minY + (boundHeight / 2);

    final renderBox = context.findRenderObject() as RenderBox?;
    final viewportSize = renderBox?.size ?? MediaQuery.of(context).size;

    final targetWidth = viewportSize.width * 0.85;
    final targetHeight = (viewportSize.height - 140) * 0.85;

    final scaleX = targetWidth / boundWidth;
    final scaleY = targetHeight / boundHeight;
    final scale = math.min(scaleX, scaleY).clamp(0.05, 1.2);

    final tx = (viewportSize.width / 2) - (centerX * scale);
    final ty = ((viewportSize.height - 80) / 2) - (centerY * scale);

    final matrix = Matrix4.identity()
      ..translateByDouble(tx, ty, 0, 1)
      ..scaleByDouble(scale, scale, 1.0, 1.0);

    _transformController.value = matrix;
  }

  Future<void> _exportCanvasAsPng() async {
    try {
      final connectProvider = context.read<ConnectProvider>();
      final spaceName = connectProvider.currentSpace;
      final parts = widget.parts;

      if (parts.isEmpty) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('エクスポートするパーツがありません')),
          );
        }
        return;
      }

      double minX = double.infinity;
      double minY = double.infinity;
      double maxX = -double.infinity;
      double maxY = -double.infinity;

      const nodeWidth = 260.0;
      const nodeHeight = 80.0;

      for (final p in parts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x + nodeWidth > maxX) maxX = p.x + nodeWidth;
        if (p.y + nodeHeight > maxY) maxY = p.y + nodeHeight;
      }

      const padding = 60.0;
      final exportWidth = (maxX - minX + padding * 2).clamp(400.0, 5000.0);
      final exportHeight = (maxY - minY + padding * 2).clamp(300.0, 5000.0);

      final recorder = ui.PictureRecorder();
      final canvas = Canvas(recorder, Rect.fromLTWH(0, 0, exportWidth, exportHeight));

      final isDark = Theme.of(context).brightness == Brightness.dark;
      final colorScheme = Theme.of(context).colorScheme;

      final bgPaint = Paint()
        ..color = isDark ? const Color(0xFF14171A) : const Color(0xFFF0F4F8);
      canvas.drawRect(Rect.fromLTWH(0, 0, exportWidth, exportHeight), bgPaint);

      final gridPaint = Paint()
        ..color = (isDark ? Colors.white : Colors.black).withValues(alpha: 0.05)
        ..strokeWidth = 0.8;
      const gridSize = 40.0;
      for (double x = 0; x < exportWidth; x += gridSize) {
        canvas.drawLine(Offset(x, 0), Offset(x, exportHeight), gridPaint);
      }
      for (double y = 0; y < exportHeight; y += gridSize) {
        canvas.drawLine(Offset(0, y), Offset(exportWidth, y), gridPaint);
      }

      canvas.save();
      canvas.translate(padding - minX, padding - minY);

      final groups = connectProvider.getCircuitGroups();
      if (_showGroupBounds) {
        for (final group in groups) {
          if (group.parts.length < 2) continue;
          final rect = group.getBoundingBox();
          final groupColor = group.channels.isNotEmpty
              ? ChannelColors.getColor(group.channels.first)
              : colorScheme.primary;

          final fillPaint = Paint()
            ..color = groupColor.withValues(alpha: isDark ? 0.06 : 0.08)
            ..style = PaintingStyle.fill;
          final rrect = RRect.fromRectAndRadius(rect, const Radius.circular(16));
          canvas.drawRRect(rrect, fillPaint);

          final strokePaint = Paint()
            ..color = groupColor.withValues(alpha: isDark ? 0.3 : 0.4)
            ..strokeWidth = 1.5
            ..style = PaintingStyle.stroke;
          canvas.drawRRect(rrect, strokePaint);

          final chListStr = group.channels.map((c) => 'CH ${c.toString().padLeft(3, "0")}').join(', ');
          final labelText = group.name.isNotEmpty
              ? (chListStr.isNotEmpty ? '${group.name} ($chListStr)' : group.name)
              : 'グループ ${group.groupId} ($chListStr)';
          final textSpan = TextSpan(
            text: labelText,
            style: TextStyle(
              color: isDark ? Colors.white70 : Colors.black87,
              fontSize: 11,
              fontWeight: FontWeight.bold,
            ),
          );
          final textPainter = TextPainter(
            text: textSpan,
            textDirection: TextDirection.ltr,
          )..layout();

          final labelBgPaint = Paint()
            ..color = groupColor.withValues(alpha: 0.25)
            ..style = PaintingStyle.fill;
          final labelRect = RRect.fromRectAndRadius(
            Rect.fromLTWH(rect.left + 8, rect.top + 6, textPainter.width + 12, textPainter.height + 4),
            const Radius.circular(6),
          );
          canvas.drawRRect(labelRect, labelBgPaint);
          textPainter.paint(canvas, Offset(rect.left + 14, rect.top + 8));
        }
      }

      for (final sender in parts) {
        for (int sIdx = 0; sIdx < sender.connects.length; sIdx++) {
          final sendConn = sender.connects[sIdx];
          if (!sendConn.isSend) continue;
          final ch = sendConn.channelInt;
          if (ch <= 0) continue;
          final chColor = ChannelColors.getColor(ch);
          final sendAnchorY = CircuitGroup.getConnectAnchorY(sender, sIdx);

          for (final receiver in parts) {
            if (receiver.id == sender.id) continue;

            for (int rIdx = 0; rIdx < receiver.connects.length; rIdx++) {
              final recvConn = receiver.connects[rIdx];
              if (recvConn.isSend) continue;
              if (recvConn.channelInt != ch) continue;

              final recvAnchorY = CircuitGroup.getConnectAnchorY(receiver, rIdx);

              final bool isRightSide = receiver.x >= sender.x + nodeWidth * 0.5;
              final bool isLeftSide = receiver.x + nodeWidth <= sender.x + nodeWidth * 0.5;

              final Offset p1;
              final Offset p2;

              if (isRightSide) {
                p1 = Offset(sender.x + nodeWidth, sendAnchorY);
                p2 = Offset(receiver.x, recvAnchorY);
              } else if (isLeftSide) {
                p1 = Offset(sender.x, sendAnchorY);
                p2 = Offset(receiver.x + nodeWidth, recvAnchorY);
              } else {
                p1 = Offset(sender.x + nodeWidth, sendAnchorY);
                p2 = Offset(receiver.x + nodeWidth, recvAnchorY);
              }

              final dx = (p2.dx - p1.dx).abs();
              final controlDist = math.max(50.0, dx * 0.45);

              final c1 = isRightSide
                  ? Offset(p1.dx + controlDist, p1.dy)
                  : (isLeftSide
                      ? Offset(p1.dx - controlDist, p1.dy)
                      : Offset(p1.dx + controlDist, p1.dy));
              final c2 = isRightSide
                  ? Offset(p2.dx - controlDist, p2.dy)
                  : (isLeftSide
                      ? Offset(p2.dx + controlDist, p2.dy)
                      : Offset(p2.dx + controlDist, p2.dy));

              final path = Path()
                ..moveTo(p1.dx, p1.dy)
                ..cubicTo(c1.dx, c1.dy, c2.dx, c2.dy, p2.dx, p2.dy);

              final glowPaint = Paint()
                ..color = chColor.withValues(alpha: 0.2)
                ..strokeWidth = 5.0
                ..style = PaintingStyle.stroke;
              canvas.drawPath(path, glowPaint);

              final linePaint = Paint()
                ..color = chColor
                ..strokeWidth = 2.2
                ..style = PaintingStyle.stroke;
              canvas.drawPath(path, linePaint);

              final dotPaint = Paint()
                ..color = chColor
                ..style = PaintingStyle.fill;
              canvas.drawCircle(p1, 3.5, dotPaint);
              canvas.drawCircle(p2, 3.5, dotPaint);
            }
          }
        }
      }

      for (final p in parts) {
        final nodeRect = RRect.fromRectAndRadius(
          Rect.fromLTWH(p.x, p.y, nodeWidth, nodeHeight),
          const Radius.circular(14),
        );

        final nodeBg = Paint()
          ..color = isDark ? const Color(0xFF23272A) : Colors.white
          ..style = PaintingStyle.fill;
        canvas.drawRRect(nodeRect, nodeBg);

        final nodeStroke = Paint()
          ..color = colorScheme.outlineVariant.withValues(alpha: 0.6)
          ..strokeWidth = 1.2
          ..style = PaintingStyle.stroke;
        canvas.drawRRect(nodeRect, nodeStroke);

        final typeSpan = TextSpan(
          text: p.cubeType,
          style: TextStyle(
            color: colorScheme.primary,
            fontSize: 9,
            fontWeight: FontWeight.bold,
          ),
        );
        final typePainter = TextPainter(text: typeSpan, textDirection: TextDirection.ltr)..layout();
        typePainter.paint(canvas, Offset(p.x + 10, p.y + 8));

        final nameSpan = TextSpan(
          text: p.partName,
          style: TextStyle(
            color: isDark ? Colors.white : Colors.black87,
            fontSize: 12,
            fontWeight: FontWeight.w600,
          ),
        );
        final namePainter = TextPainter(
          text: nameSpan,
          textDirection: TextDirection.ltr,
          maxLines: 1,
          ellipsis: '...',
        )..layout(maxWidth: nodeWidth - 20);
        namePainter.paint(canvas, Offset(p.x + 10, p.y + 22));

        double badgeX = p.x + 10;
        double badgeY = p.y + 42;
        for (final c in p.connects.take(2)) {
          final chColor = ChannelColors.getColor(c.channelInt);
          final isSend = c.isSend;

          final badgeText = '${isSend ? "送" : "受"} ${c.formattedChannel}';
          final badgeSpan = TextSpan(
            text: badgeText,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 9,
              fontWeight: FontWeight.bold,
            ),
          );
          final bp = TextPainter(text: badgeSpan, textDirection: TextDirection.ltr)..layout();

          final bRect = RRect.fromRectAndRadius(
            Rect.fromLTWH(badgeX, badgeY, bp.width + 10, bp.height + 4),
            const Radius.circular(5),
          );
          final bPaint = Paint()..color = chColor;
          canvas.drawRRect(bRect, bPaint);
          bp.paint(canvas, Offset(badgeX + 5, badgeY + 2));

          badgeX += bp.width + 16;
        }
      }

      canvas.restore();

      final picture = recorder.endRecording();
      const scaleFactor = 2.0;
      final image = await picture.toImage(
        (exportWidth * scaleFactor).toInt(),
        (exportHeight * scaleFactor).toInt(),
      );
      final byteData = await image.toByteData(format: ui.ImageByteFormat.png);
      if (byteData == null) return;

      final pngBytes = byteData.buffer.asUint8List();
      final tempDir = await getTemporaryDirectory();
      final filePath =
          '${tempDir.path}/connect_blueprint_${spaceName}_${DateTime.now().millisecondsSinceEpoch}.png';
      final file = File(filePath);
      await file.writeAsBytes(pngBytes);

      await Share.shareXFiles(
        [XFile(filePath)],
        subject: 'PSO2NGS コネクト設計図 ($spaceName)',
        text: 'PSO2NGS クリエイティブスペース コネクト設計図: $spaceName',
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('画像エクスポートに失敗しました: $e')),
        );
      }
    }
  }

  void _showPartQuickMenu(PartItem part) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.read<ConnectProvider>();

    showModalBottomSheet(
      context: context,
      backgroundColor: colorScheme.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding:
                          const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(
                        color: colorScheme.primaryContainer,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        part.cubeType,
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.bold,
                          color: colorScheme.onPrimaryContainer,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        part.partName,
                        style: theme.textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.bold,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                ListTile(
                  leading: const Icon(Icons.edit_rounded),
                  title: const Text('パーツを編集'),
                  contentPadding: EdgeInsets.zero,
                  onTap: () {
                    Navigator.pop(ctx);
                    widget.onEditPart(part);
                  },
                ),
                ListTile(
                  leading: const Icon(Icons.copy_rounded),
                  title: const Text('パーツを複製 (Duplicate)'),
                  contentPadding: EdgeInsets.zero,
                  onTap: () async {
                    Navigator.pop(ctx);
                    final newId = 'part_${DateTime.now().microsecondsSinceEpoch}';
                    final clonedConnects = part.connects.map((c) {
                      return ConnectItem(
                        id: 'c_${DateTime.now().microsecondsSinceEpoch}_${c.id}',
                        type: c.type,
                        channelNumber: c.channelNumber,
                        label: c.label,
                      );
                    }).toList();

                    final clonedPart = part.copyWith(
                      id: newId,
                      partName: '${part.partName} (コピー)',
                      x: part.x + 40,
                      y: part.y + 40,
                      connects: clonedConnects,
                    );
                    await provider.addPart(clonedPart);
                    if (mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          duration: const Duration(seconds: 2),
                          content: Text('「${part.partName}」を複製しました'),
                        ),
                      );
                    }
                  },
                ),
                if (part.connects.isNotEmpty)
                  ListTile(
                    leading: const Icon(Icons.filter_center_focus_rounded),
                    title: const Text('関連チャンネルをフォーカス'),
                    contentPadding: EdgeInsets.zero,
                    onTap: () {
                      Navigator.pop(ctx);
                      final firstCh = part.connects.first.channelInt;
                      provider.setFocusedChannel(firstCh);
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          duration: const Duration(seconds: 1),
                          content: Text('CH ${firstCh.toString().padLeft(3, "0")} をフォーカスしました'),
                        ),
                      );
                    },
                  ),
                ListTile(
                  leading: const Icon(Icons.folder_open_rounded),
                  title: Text(part.tag.isNotEmpty ? 'グループ: ${part.tag}' : 'グループを設定 (タグ)'),
                  subtitle: const Text('同じグループ(タグ)のパーツを枠で囲みます'),
                  contentPadding: EdgeInsets.zero,
                  onTap: () {
                    Navigator.pop(ctx);
                    _showTagEditDialog(part);
                  },
                ),
                ListTile(
                  leading: Icon(Icons.delete_outline_rounded,
                      color: colorScheme.error),
                  title: Text('パーツを削除',
                      style: TextStyle(color: colorScheme.error)),
                  contentPadding: EdgeInsets.zero,
                  onTap: () async {
                    Navigator.pop(ctx);
                    final confirm = await showDialog<bool>(
                      context: context,
                      builder: (dCtx) => AlertDialog(
                        title: const Text('パーツの削除'),
                        content: Text('「${part.partName}」を削除してもよろしいですか？'),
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
                            child: const Text('削除'),
                          ),
                        ],
                      ),
                    );
                    if (confirm == true) {
                      await provider.deletePart(part.id);
                    }
                  },
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  void _showTagEditDialog(PartItem part) {
    final provider = context.read<ConnectProvider>();
    final controller = TextEditingController(text: part.tag);
    final existingTags = provider.tags;

    showDialog(
      context: context,
      builder: (dCtx) {
        final theme = Theme.of(dCtx);
        return AlertDialog(
          title: const Text('グループ (タグ) の設定'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '同じグループ(タグ)を設定したパーツ同士がシミュレーター上で1つの回路枠として囲まれます。',
                  style: theme.textTheme.bodySmall?.copyWith(color: Colors.grey),
                ),
                const SizedBox(height: 16),
                TextField(
                  controller: controller,
                  decoration: const InputDecoration(
                    labelText: 'グループ名 / タグ',
                    hintText: '例: ボス部屋, 第1回路, トラップ',
                    border: OutlineInputBorder(),
                    prefixIcon: Icon(Icons.label_outline_rounded),
                  ),
                  autofocus: true,
                ),
                if (existingTags.isNotEmpty) ...[
                  const SizedBox(height: 16),
                  Text('既存のグループから選択:', style: theme.textTheme.labelMedium),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: existingTags.map((t) {
                      return ActionChip(
                        label: Text(t),
                        onPressed: () {
                          controller.text = t;
                        },
                      );
                    }).toList(),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            if (part.tag.isNotEmpty)
              TextButton(
                onPressed: () async {
                  Navigator.pop(dCtx);
                  final updated = part.copyWith(tag: '');
                  await provider.updatePart(updated);
                  if (mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('グループ設定を解除しました')),
                    );
                  }
                },
                child: const Text('グループ解除'),
              ),
            TextButton(
              onPressed: () => Navigator.pop(dCtx),
              child: const Text('キャンセル'),
            ),
            FilledButton(
              onPressed: () async {
                Navigator.pop(dCtx);
                final updated = part.copyWith(tag: controller.text.trim());
                await provider.updatePart(updated);
                if (mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(controller.text.trim().isNotEmpty
                          ? '「${controller.text.trim()}」グループに設定しました'
                          : 'グループ設定を解除しました'),
                    ),
                  );
                }
              },
              child: const Text('保存'),
            ),
          ],
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final simController = context.watch<SimulationController>();
    final connectProvider = context.watch<ConnectProvider>();
    final focusedChannel = connectProvider.focusedChannel;

    final parts = widget.parts;
    final nodeStates = simController.nodeStates;
    final groups = connectProvider.getCircuitGroups();

    double maxPartX = 0.0;
    double maxPartY = 0.0;
    for (final p in parts) {
      if (p.x > maxPartX) maxPartX = p.x;
      if (p.y > maxPartY) maxPartY = p.y;
    }

    final canvasWidth = math.max(12000.0, maxPartX + 5000.0);
    final canvasHeight = math.max(12000.0, maxPartY + 5000.0);

    final matrix = _transformController.value;
    final currentScale = matrix.getMaxScaleOnAxis().clamp(0.01, 10.0);
    final currentTx = matrix.storage[12];
    final currentTy = matrix.storage[13];

    return Container(
      color: isDark ? const Color(0xFF14171A) : const Color(0xFFF0F4F8),
      child: Stack(
        children: [
          InteractiveViewer(
            transformationController: _transformController,
            boundaryMargin: const EdgeInsets.all(6000),
            constrained: false,
            minScale: 0.05,
            maxScale: 4.0,
            child: RepaintBoundary(
              key: _canvasRepaintKey,
              child: SizedBox(
                width: canvasWidth,
                height: canvasHeight,
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    AnimatedBuilder(
                      animation: _pulseAnimController,
                      builder: (context, _) {
                        return CustomPaint(
                          size: Size(canvasWidth, canvasHeight),
                          painter: _GridAndConnectPainter(
                            parts: parts,
                            groups: groups,
                            showGroupBounds: _showGroupBounds,
                            isDark: isDark,
                            pulseProgress: _pulseAnimController.value,
                            isSimMode: simController.isSimulationMode,
                            focusedChannel: focusedChannel,
                            gridColor: colorScheme.outlineVariant
                                .withValues(alpha: isDark ? 0.15 : 0.25),
                            primaryColor: colorScheme.primary,
                          ),
                        );
                      },
                    ),
                    ...parts.map((part) {
                      final simState = nodeStates[part.id];
                      final isNodeFocused = focusedChannel == null ||
                          part.connects.any((c) => c.channelInt == focusedChannel);

                      return Positioned(
                        left: part.x,
                        top: part.y,
                        child: Opacity(
                          opacity: isNodeFocused ? 1.0 : 0.35,
                          child: Draggable(
                            feedback: Material(
                              color: Colors.transparent,
                              child: Opacity(
                                opacity: 0.8,
                                child: SimNodeWidget(
                                  part: part,
                                  simState: simState,
                                  isSimMode: simController.isSimulationMode,
                                  onTap: () {},
                                  onDoubleTap: () {},
                                ),
                              ),
                            ),
                            childWhenDragging: Opacity(
                              opacity: 0.3,
                              child: SimNodeWidget(
                                part: part,
                                simState: simState,
                                isSimMode: simController.isSimulationMode,
                                onTap: () {},
                                onDoubleTap: () {},
                              ),
                            ),
                            onDragEnd: (details) {
                              final renderBox =
                                  context.findRenderObject() as RenderBox?;
                              if (renderBox != null) {
                                final localOffset = renderBox
                                    .globalToLocal(details.offset);
                                final sceneOffset =
                                    _transformController.toScene(localOffset);

                                final canvasX = _applyGridSnap(
                                    sceneOffset.dx.clamp(20.0, canvasWidth - 190.0));
                                final canvasY = _applyGridSnap(
                                    sceneOffset.dy.clamp(20.0, canvasHeight - 90.0));

                                context.read<ConnectProvider>().updatePartPosition(
                                      part.id,
                                      canvasX,
                                      canvasY,
                                    );
                              }
                            },
                            child: SimNodeWidget(
                              part: part,
                              simState: simState,
                              isSimMode: simController.isSimulationMode,
                              onTap: () {
                                if (!simController.isSimulationMode) {
                                  widget.onEditPart(part);
                                }
                              },
                              onDoubleTap: () {
                                widget.onEditPart(part);
                              },
                              onLongPress: () {
                                _showPartQuickMenu(part);
                              },
                            ),
                          ),
                        ),
                      );
                    }),
                  ],
                ),
              ),
            ),
          ),
          if (_showRadar && parts.isNotEmpty)
            Positioned(
              top: 14,
              right: 16,
              child: GestureDetector(
                onTap: _fitAllNodes,
                child: Container(
                  width: 120,
                  height: 90,
                  decoration: BoxDecoration(
                    color: (isDark ? Colors.black : Colors.white).withValues(alpha: 0.85),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: colorScheme.outline.withValues(alpha: 0.3),
                      width: 1.2,
                    ),
                    boxShadow: [
                      BoxShadow(
                        color: Colors.black.withValues(alpha: 0.15),
                        blurRadius: 6,
                        offset: const Offset(0, 2),
                      ),
                    ],
                  ),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(9),
                    child: CustomPaint(
                      painter: _RadarPainter(
                        parts: parts,
                        canvasWidth: canvasWidth,
                        canvasHeight: canvasHeight,
                        viewportTx: currentTx,
                        viewportTy: currentTy,
                        scale: currentScale,
                        colorScheme: colorScheme,
                        isDark: isDark,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          if (connectProvider.getCircuitDiagnosis().hasIssues)
            Positioned(
              top: 12,
              left: 16,
              right: _showRadar && parts.isNotEmpty ? 148 : 16,
              child: Material(
                elevation: 4,
                borderRadius: BorderRadius.circular(12),
                color: connectProvider.getCircuitDiagnosis().hasErrors
                    ? colorScheme.errorContainer
                    : colorScheme.tertiaryContainer,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  child: Row(
                    children: [
                      Icon(
                        connectProvider.getCircuitDiagnosis().hasErrors
                            ? Icons.warning_amber_rounded
                            : Icons.info_outline_rounded,
                        size: 18,
                        color: connectProvider.getCircuitDiagnosis().hasErrors
                            ? colorScheme.onErrorContainer
                            : colorScheme.onTertiaryContainer,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          connectProvider.getCircuitDiagnosis().items.first.title,
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color: connectProvider.getCircuitDiagnosis().hasErrors
                                ? colorScheme.onErrorContainer
                                : colorScheme.onTertiaryContainer,
                          ),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          Positioned(
            left: 16,
            bottom: 16,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                FloatingActionButton.small(
                  heroTag: 'group_layout',
                  backgroundColor: colorScheme.primaryContainer,
                  foregroundColor: colorScheme.onPrimaryContainer,
                  tooltip: '回路グループ横一列整列',
                  onPressed: () {
                    context.read<ConnectProvider>().arrangeByCircuitGroups();
                    _fitAllNodes();
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        duration: Duration(seconds: 1),
                        content: Text('接続回路グループごとに横一列に整列しました'),
                      ),
                    );
                  },
                  child: const Icon(Icons.view_column_rounded),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'auto_layout',
                  backgroundColor: colorScheme.surfaceContainerHigh,
                  foregroundColor: colorScheme.onSurfaceVariant,
                  tooltip: 'シグナルフロー自動整列',
                  onPressed: () {
                    context.read<ConnectProvider>().autoArrangeCurrentSpaceParts();
                    _fitAllNodes();
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        duration: Duration(seconds: 1),
                        content: Text('ノードをシグナルフロー順に自動整列しました'),
                      ),
                    );
                  },
                  child: const Icon(Icons.account_tree_rounded),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'toggle_radar',
                  backgroundColor: _showRadar
                      ? colorScheme.tertiaryContainer
                      : colorScheme.surfaceContainerHigh,
                  foregroundColor: _showRadar
                      ? colorScheme.onTertiaryContainer
                      : colorScheme.onSurfaceVariant,
                  tooltip: _showRadar ? 'レーダーミニマップ: 表示中' : 'レーダーミニマップ: 非表示',
                  onPressed: () {
                    setState(() {
                      _showRadar = !_showRadar;
                    });
                  },
                  child: const Icon(Icons.radar_rounded),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'toggle_group_bounds',
                  backgroundColor: _showGroupBounds
                      ? colorScheme.secondaryContainer
                      : colorScheme.surfaceContainerHigh,
                  foregroundColor: _showGroupBounds
                      ? colorScheme.onSecondaryContainer
                      : colorScheme.onSurfaceVariant,
                  tooltip: _showGroupBounds ? 'グループ枠: 表示中' : 'グループ枠: 非表示',
                  onPressed: () {
                    setState(() {
                      _showGroupBounds = !_showGroupBounds;
                    });
                  },
                  child: const Icon(Icons.crop_free_rounded),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'toggle_grid_snap',
                  backgroundColor: _snapToGrid
                      ? colorScheme.primaryContainer
                      : colorScheme.surfaceContainerHigh,
                  foregroundColor: _snapToGrid
                      ? colorScheme.onPrimaryContainer
                      : colorScheme.onSurfaceVariant,
                  tooltip: _snapToGrid ? 'グリッド吸着: ON' : 'グリッド吸着: OFF',
                  onPressed: () {
                    setState(() {
                      _snapToGrid = !_snapToGrid;
                    });
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(
                        duration: const Duration(seconds: 1),
                        content: Text(
                          _snapToGrid ? 'グリッド吸着をONにしました' : 'グリッド吸着をOFFにしました',
                        ),
                      ),
                    );
                  },
                  child: const Icon(Icons.grid_4x4_rounded),
                ),
              ],
            ),
          ),
          Positioned(
            right: 16,
            bottom: 16,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                FloatingActionButton.small(
                  heroTag: 'export_png',
                  backgroundColor: colorScheme.tertiaryContainer,
                  foregroundColor: colorScheme.onTertiaryContainer,
                  tooltip: 'PNG画像として保存・共有',
                  onPressed: _exportCanvasAsPng,
                  child: const Icon(Icons.photo_camera_rounded),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'fit_nodes',
                  tooltip: 'パーツを画面中央にフィット',
                  onPressed: _fitAllNodes,
                  child: const Icon(Icons.fit_screen_rounded),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: widget.isFullScreen ? 'exit_fullscreen' : 'enter_fullscreen',
                  tooltip: widget.isFullScreen ? '全画面表示を終了' : '全画面表示',
                  onPressed: () {
                    if (widget.isFullScreen) {
                      Navigator.of(context).pop();
                    } else {
                      Navigator.of(context, rootNavigator: true).push(
                        MaterialPageRoute(
                          builder: (fullScreenContext) {
                            final parts = fullScreenContext.watch<ConnectProvider>().currentSpaceParts;
                            return Scaffold(
                              body: SafeArea(
                                child: SimCanvas(
                                  parts: parts,
                                  onEditPart: (part) => PartEditSheet.show(fullScreenContext, part: part),
                                  isFullScreen: true,
                                ),
                              ),
                            );
                          },
                        ),
                      );
                    }
                  },
                  child: Icon(widget.isFullScreen ? Icons.fullscreen_exit_rounded : Icons.fullscreen_rounded),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'zoom_in',
                  tooltip: '拡大',
                  onPressed: () {
                    final current = _transformController.value.clone();
                    current.scaleByDouble(1.25, 1.25, 1.0, 1.0);
                    _transformController.value = current;
                  },
                  child: const Icon(Icons.add),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'zoom_out',
                  tooltip: '縮小',
                  onPressed: () {
                    final current = _transformController.value.clone();
                    current.scaleByDouble(0.8, 0.8, 1.0, 1.0);
                    _transformController.value = current;
                  },
                  child: const Icon(Icons.remove),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'reset_view',
                  tooltip: '位置リセット',
                  onPressed: () {
                    _fitAllNodes();
                  },
                  child: const Icon(Icons.center_focus_strong_rounded),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _RadarPainter extends CustomPainter {
  final List<PartItem> parts;
  final double canvasWidth;
  final double canvasHeight;
  final double viewportTx;
  final double viewportTy;
  final double scale;
  final ColorScheme colorScheme;
  final bool isDark;

  _RadarPainter({
    required this.parts,
    required this.canvasWidth,
    required this.canvasHeight,
    required this.viewportTx,
    required this.viewportTy,
    required this.scale,
    required this.colorScheme,
    required this.isDark,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final radarScaleX = size.width / canvasWidth;
    final radarScaleY = size.height / canvasHeight;

    final dotPaint = Paint()
      ..color = colorScheme.primary
      ..style = PaintingStyle.fill;

    for (final p in parts) {
      final dx = p.x * radarScaleX;
      final dy = p.y * radarScaleY;
      canvas.drawCircle(Offset(dx, dy), 2.5, dotPaint);
    }

    final vpX = (-viewportTx / scale) * radarScaleX;
    final vpY = (-viewportTy / scale) * radarScaleY;
    final vpW = (380.0 / scale) * radarScaleX;
    final vpH = (700.0 / scale) * radarScaleY;

    final viewPaint = Paint()
      ..color = Colors.amber.withValues(alpha: 0.4)
      ..style = PaintingStyle.fill;
    final viewStroke = Paint()
      ..color = Colors.amber
      ..strokeWidth = 1.2
      ..style = PaintingStyle.stroke;

    final viewRect = Rect.fromLTWH(vpX, vpY, vpW, vpH);
    canvas.drawRect(viewRect, viewPaint);
    canvas.drawRect(viewRect, viewStroke);
  }

  @override
  bool shouldRepaint(covariant _RadarPainter oldDelegate) {
    return true;
  }
}

class _GridAndConnectPainter extends CustomPainter {
  final List<PartItem> parts;
  final List<CircuitGroup> groups;
  final bool showGroupBounds;
  final bool isDark;
  final double pulseProgress;
  final bool isSimMode;
  final int? focusedChannel;
  final Color gridColor;
  final Color primaryColor;

  _GridAndConnectPainter({
    required this.parts,
    required this.groups,
    required this.showGroupBounds,
    required this.isDark,
    required this.pulseProgress,
    required this.isSimMode,
    this.focusedChannel,
    required this.gridColor,
    required this.primaryColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final gridPaint = Paint()
      ..color = gridColor
      ..strokeWidth = 0.8;

    const gridSize = 40.0;
    for (double x = 0; x < size.width; x += gridSize) {
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), gridPaint);
    }
    for (double y = 0; y < size.height; y += gridSize) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), gridPaint);
    }

    if (showGroupBounds) {
      for (final group in groups) {
        if (group.parts.length < 2) continue;

        final rect = group.getBoundingBox();
        final groupColor = group.channels.isNotEmpty
            ? ChannelColors.getColor(group.channels.first)
            : primaryColor;

        final fillPaint = Paint()
          ..color = groupColor.withValues(alpha: isDark ? 0.06 : 0.08)
          ..style = PaintingStyle.fill;
        final rrect = RRect.fromRectAndRadius(rect, const Radius.circular(16));
        canvas.drawRRect(rrect, fillPaint);

        final strokePaint = Paint()
          ..color = groupColor.withValues(alpha: isDark ? 0.3 : 0.4)
          ..strokeWidth = 1.5
          ..style = PaintingStyle.stroke;
        canvas.drawRRect(rrect, strokePaint);

        final chListStr = group.channels.map((c) => 'CH ${c.toString().padLeft(3, "0")}').join(', ');
        final labelText = group.name.isNotEmpty
            ? (chListStr.isNotEmpty ? '${group.name} ($chListStr)' : group.name)
            : 'グループ ${group.groupId} ($chListStr)';
        final textSpan = TextSpan(
          text: labelText,
          style: TextStyle(
            color: isDark ? Colors.white70 : Colors.black87,
            fontSize: 11,
            fontWeight: FontWeight.bold,
          ),
        );
        final textPainter = TextPainter(
          text: textSpan,
          textDirection: TextDirection.ltr,
        )..layout();

        final labelBgPaint = Paint()
          ..color = groupColor.withValues(alpha: 0.25)
          ..style = PaintingStyle.fill;
        final labelRect = RRect.fromRectAndRadius(
          Rect.fromLTWH(rect.left + 8, rect.top + 6, textPainter.width + 12, textPainter.height + 4),
          const Radius.circular(6),
        );
        canvas.drawRRect(labelRect, labelBgPaint);
        textPainter.paint(canvas, Offset(rect.left + 14, rect.top + 8));
      }
    }

    const nodeWidth = 260.0;

    for (final sender in parts) {
      for (int sIdx = 0; sIdx < sender.connects.length; sIdx++) {
        final sendConn = sender.connects[sIdx];
        if (!sendConn.isSend) continue;
        final ch = sendConn.channelInt;
        if (ch <= 0) continue;

        final isChFocused = focusedChannel == null || focusedChannel == ch;
        final chColor = ChannelColors.getColor(ch);
        final sendAnchorY = CircuitGroup.getConnectAnchorY(sender, sIdx);

        for (final receiver in parts) {
          if (receiver.id == sender.id) continue;

          for (int rIdx = 0; rIdx < receiver.connects.length; rIdx++) {
            final recvConn = receiver.connects[rIdx];
            if (recvConn.isSend) continue;
            if (recvConn.channelInt != ch) continue;

            final recvAnchorY = CircuitGroup.getConnectAnchorY(receiver, rIdx);

            final bool isRightSide = receiver.x >= sender.x + nodeWidth * 0.5;
            final bool isLeftSide = receiver.x + nodeWidth <= sender.x + nodeWidth * 0.5;

            final Offset p1;
            final Offset p2;

            if (isRightSide) {
              p1 = Offset(sender.x + nodeWidth, sendAnchorY);
              p2 = Offset(receiver.x, recvAnchorY);
            } else if (isLeftSide) {
              p1 = Offset(sender.x, sendAnchorY);
              p2 = Offset(receiver.x + nodeWidth, recvAnchorY);
            } else {
              p1 = Offset(sender.x + nodeWidth, sendAnchorY);
              p2 = Offset(receiver.x + nodeWidth, recvAnchorY);
            }

            final alpha = isChFocused ? (isDark ? 0.9 : 0.8) : 0.12;
            final strokeW = isChFocused ? (focusedChannel == ch ? 3.5 : 2.5) : 1.2;

            final linePaint = Paint()
              ..color = chColor.withValues(alpha: alpha)
              ..strokeWidth = strokeW
              ..style = PaintingStyle.stroke;

            final path = Path();
            path.moveTo(p1.dx, p1.dy);

            final dx = (p2.dx - p1.dx).abs();
            final controlDist = math.max(50.0, dx * 0.45);

            final c1 = isRightSide
                ? Offset(p1.dx + controlDist, p1.dy)
                : (isLeftSide
                    ? Offset(p1.dx - controlDist, p1.dy)
                    : Offset(p1.dx + controlDist, p1.dy));
            final c2 = isRightSide
                ? Offset(p2.dx - controlDist, p2.dy)
                : (isLeftSide
                    ? Offset(p2.dx + controlDist, p2.dy)
                    : Offset(p2.dx + controlDist, p2.dy));

            path.cubicTo(
              c1.dx, c1.dy,
              c2.dx, c2.dy,
              p2.dx, p2.dy,
            );

            canvas.drawPath(path, linePaint);

            final dotPaint = Paint()
              ..color = chColor.withValues(alpha: alpha)
              ..style = PaintingStyle.fill;
            canvas.drawCircle(p1, isChFocused ? 4.0 : 2.5, dotPaint);
            canvas.drawCircle(p2, isChFocused ? 4.0 : 2.5, dotPaint);

            if (isChFocused) {
              final pathMetrics = path.computeMetrics().toList();
              if (pathMetrics.isNotEmpty) {
                final metric = pathMetrics.first;
                final length = metric.length;
                final distance = (length * pulseProgress) % length;
                final tangent = metric.getTangentForOffset(distance);

                if (tangent != null) {
                  final pulsePaint = Paint()
                    ..color = isDark ? Colors.white : chColor
                    ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 3)
                    ..style = PaintingStyle.fill;
                  canvas.drawCircle(tangent.position, 5, pulsePaint);

                  final corePaint = Paint()
                    ..color = Colors.white
                    ..style = PaintingStyle.fill;
                  canvas.drawCircle(tangent.position, 2.5, corePaint);
                }
              }
            }
          }
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _GridAndConnectPainter oldDelegate) {
    return true;
  }
}
