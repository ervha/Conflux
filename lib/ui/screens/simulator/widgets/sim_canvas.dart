import 'dart:math' as math;
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../core/utils/circuit_group_utils.dart';
import '../../../../models/part_item.dart';
import '../../../../providers/connect_provider.dart';
import '../../../../providers/simulation_controller.dart';
import '../../parts/part_edit_sheet.dart';
import 'sim_node_widget.dart';

class SimCanvas extends StatefulWidget {
  final List<PartItem> parts;
  final ValueChanged<PartItem> onEditPart;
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
  bool _showRadar = true;

  @override
  void initState() {
    super.initState();
    _pulseAnimController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1600),
    )..repeat();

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

    const nodeWidth = SimNodeMetrics.nodeWidth;

    for (final p in widget.parts) {
      final nodeHeight = SimNodeMetrics.getNodeHeight(p);
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x + nodeWidth > maxX) maxX = p.x + nodeWidth;
      if (p.y + nodeHeight > maxY) maxY = p.y + nodeHeight;
    }

    final boundWidth = (maxX - minX).clamp(200.0, 10000.0);
    final boundHeight = (maxY - minY).clamp(150.0, 10000.0);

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

      const nodeWidth = SimNodeMetrics.nodeWidth;

      for (final p in parts) {
        final nodeHeight = SimNodeMetrics.getNodeHeight(p);
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x + nodeWidth > maxX) maxX = p.x + nodeWidth;
        if (p.y + nodeHeight > maxY) maxY = p.y + nodeHeight;
      }

      const padding = 60.0;
      final exportWidth = (maxX - minX + padding * 2).clamp(400.0, 5000.0);
      final exportHeight = (maxY - minY + padding * 2).clamp(300.0, 5000.0);

      final recorder = ui.PictureRecorder();
      final canvas =
          Canvas(recorder, Rect.fromLTWH(0, 0, exportWidth, exportHeight));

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

      for (final p in parts) {
        final nodeHeight = SimNodeMetrics.getNodeHeight(p);
        final nodeRect = RRect.fromRectAndRadius(
          Rect.fromLTWH(p.x, p.y, nodeWidth, nodeHeight),
          const Radius.circular(14),
        );

        final nodeBg = Paint()
          ..color = isDark ? const Color(0xFF2B2D31) : Colors.white
          ..style = PaintingStyle.fill;
        canvas.drawRRect(nodeRect, nodeBg);

        final nodeStroke = Paint()
          ..color = colorScheme.outlineVariant.withValues(alpha: 0.6)
          ..strokeWidth = 1.5
          ..style = PaintingStyle.stroke;
        canvas.drawRRect(nodeRect, nodeStroke);

        final typeSpan = TextSpan(
          text: p.cubeType,
          style: TextStyle(
            color: colorScheme.primary,
            fontSize: 10,
            fontWeight: FontWeight.bold,
          ),
        );
        final typePainter =
            TextPainter(text: typeSpan, textDirection: TextDirection.ltr)
              ..layout();
        typePainter.paint(canvas, Offset(p.x + 12, p.y + 10));

        final nameSpan = TextSpan(
          text: p.partName,
          style: TextStyle(
            color: isDark ? Colors.white : Colors.black87,
            fontSize: 14,
            fontWeight: FontWeight.bold,
          ),
        );
        final namePainter = TextPainter(
          text: nameSpan,
          textDirection: TextDirection.ltr,
          maxLines: 1,
          ellipsis: '...',
        )..layout(maxWidth: nodeWidth - 24);
        namePainter.paint(canvas, Offset(p.x + 12, p.y + 26));
      }

      for (final sender in parts) {
        for (int sIdx = 0; sIdx < sender.connects.length; sIdx++) {
          final sendConn = sender.connects[sIdx];
          if (!sendConn.isSend) continue;
          final ch = sendConn.channelInt;
          if (ch <= 0) continue;
          final chColor = ChannelColors.getColor(ch);

          for (final receiver in parts) {
            if (receiver.id == sender.id) continue;

            for (int rIdx = 0; rIdx < receiver.connects.length; rIdx++) {
              final recvConn = receiver.connects[rIdx];
              if (recvConn.isSend) continue;
              if (recvConn.channelInt != ch) continue;

              final bool isRightSide =
                  receiver.x >= sender.x + SimNodeMetrics.nodeWidth * 0.5;

              final Offset p1 = isRightSide
                  ? SimNodeMetrics.getSendAnchorPos(sender, sIdx)
                  : SimNodeMetrics.getRecvAnchorPos(sender, sIdx);
              final Offset p2 = isRightSide
                  ? SimNodeMetrics.getRecvAnchorPos(receiver, rIdx)
                  : SimNodeMetrics.getSendAnchorPos(receiver, rIdx);

              final dx = (p2.dx - p1.dx).abs();
              final controlDist = math.max(60.0, dx * 0.5);

              final c1 = isRightSide
                  ? Offset(p1.dx + controlDist, p1.dy)
                  : Offset(p1.dx - controlDist, p1.dy);
              final c2 = isRightSide
                  ? Offset(p2.dx - controlDist, p2.dy)
                  : Offset(p2.dx + controlDist, p2.dy);

              final path = Path()
                ..moveTo(p1.dx, p1.dy)
                ..cubicTo(c1.dx, c1.dy, c2.dx, c2.dy, p2.dx, p2.dy);

              final glowPaint = Paint()
                ..color = chColor.withValues(alpha: 0.3)
                ..strokeWidth = 6.0
                ..style = PaintingStyle.stroke;
              canvas.drawPath(path, glowPaint);

              final linePaint = Paint()
                ..color = chColor
                ..strokeWidth = 2.4
                ..style = PaintingStyle.stroke;
              canvas.drawPath(path, linePaint);

              final dotPaint = Paint()
                ..color = chColor
                ..style = PaintingStyle.fill;
              canvas.drawCircle(p1, 4.5, dotPaint);
              canvas.drawCircle(p2, 4.5, dotPaint);
            }
          }
        }
      }

      canvas.restore();

      final picture = recorder.endRecording();
      final img =
          await picture.toImage(exportWidth.toInt(), exportHeight.toInt());
      final byteData = await img.toByteData(format: ui.ImageByteFormat.png);

      if (byteData == null) {
        throw Exception('画像データの生成に失敗しました');
      }

      final pngBytes = byteData.buffer.asUint8List();
      final dateStr = DateTime.now().toIso8601String().substring(0, 10);
      final filename = 'ConnectDiagram_${spaceName}_$dateStr.png';

      await Share.shareXFiles(
        [
          XFile.fromData(
            pngBytes,
            name: filename,
            mimeType: 'image/png',
          )
        ],
        subject: 'コネクト回路図 - $spaceName',
      );

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('PNG回路図画像をエクスポートしました')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('エクスポートエラー: $e')),
        );
      }
    }
  }

  void _zoom(double factor) {
    final matrix = _transformController.value.clone();
    final currentScale = matrix.getMaxScaleOnAxis();
    final newScale = (currentScale * factor).clamp(0.05, 4.0);
    final scaleChange = newScale / currentScale;

    final renderBox = context.findRenderObject() as RenderBox?;
    final viewportSize = renderBox?.size ?? MediaQuery.of(context).size;
    final focalPoint = Offset(viewportSize.width / 2, viewportSize.height / 2);

    final tx =
        focalPoint.dx - (focalPoint.dx - matrix.storage[12]) * scaleChange;
    final ty =
        focalPoint.dy - (focalPoint.dy - matrix.storage[13]) * scaleChange;

    matrix.storage[0] = newScale;
    matrix.storage[5] = newScale;
    matrix.storage[12] = tx;
    matrix.storage[13] = ty;

    _transformController.value = matrix;
  }

  void _showPartQuickMenu(PartItem part) {
    final provider = context.read<ConnectProvider>();
    final colorScheme = Theme.of(context).colorScheme;

    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (ctx) {
        final connects = part.connects;
        final firstCh = connects.isNotEmpty ? connects.first.channelInt : null;

        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  part.partName,
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.bold,
                      ),
                ),
                Text(
                  '種別: ${part.cubeType}',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: colorScheme.onSurfaceVariant,
                      ),
                ),
                const Divider(),
                ListTile(
                  leading: const Icon(Icons.edit_outlined),
                  title: const Text('パーツを編集'),
                  contentPadding: EdgeInsets.zero,
                  onTap: () {
                    Navigator.pop(ctx);
                    widget.onEditPart(part);
                  },
                ),
                ListTile(
                  leading: const Icon(Icons.copy_outlined),
                  title: const Text('パーツを複製'),
                  contentPadding: EdgeInsets.zero,
                  onTap: () {
                    Navigator.pop(ctx);
                    provider.duplicatePart(part);
                  },
                ),
                if (firstCh != null)
                  ListTile(
                    leading: const Icon(Icons.filter_center_focus_rounded),
                    title: Text('CH $firstCh をフォーカス表示'),
                    contentPadding: EdgeInsets.zero,
                    onTap: () {
                      Navigator.pop(ctx);
                      provider.setFocusedChannel(firstCh);
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          duration: const Duration(seconds: 1),
                          content: Text(
                              'CH ${firstCh.toString().padLeft(3, "0")} をフォーカスしました'),
                        ),
                      );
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

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final simController = context.watch<SimulationController>();
    final connectProvider = context.watch<ConnectProvider>();
    final focusedChannel = connectProvider.focusedChannel;

    final parts = widget.parts;
    final nodeStates = simController.nodeStates;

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
                    // レイヤー1: 背景グリッド線
                    CustomPaint(
                      size: Size(canvasWidth, canvasHeight),
                      painter: _GridPainter(
                        gridColor: colorScheme.outlineVariant
                            .withValues(alpha: isDark ? 0.15 : 0.25),
                      ),
                    ),
                    // レイヤー2: パーツノード本体
                    ...parts.map((part) {
                      final simState = nodeStates[part.id];
                      final isNodeFocused = focusedChannel == null ||
                          part.connects
                              .any((c) => c.channelInt == focusedChannel);

                      return Positioned(
                        left: part.x,
                        top: part.y,
                        child: Opacity(
                          opacity: isNodeFocused ? 1.0 : 0.35,
                          child: Draggable(
                            feedback: Opacity(
                              opacity: 0.8,
                              child: SimNodeWidget(
                                part: part,
                                simState: simState,
                                isSimMode: simController.isSimulationMode,
                                onTap: () {},
                                onDoubleTap: () {},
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
                                final localPos = renderBox
                                    .globalToLocal(details.offset);
                                final matrix =
                                    _transformController.value.clone();
                                final scale = matrix.getMaxScaleOnAxis();
                                final tx = matrix.storage[12];
                                final ty = matrix.storage[13];

                                double newX = (localPos.dx - tx) / scale;
                                double newY = (localPos.dy - ty) / scale;

                                newX = _applyGridSnap(newX);
                                newY = _applyGridSnap(newY);

                                context.read<ConnectProvider>().updatePartPosition(
                                      part.id,
                                      newX,
                                      newY,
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
                    // レイヤー3: 前面接続線（Web版完全互換の左右判定・上下回り込み・自己ループ・矢印マーカー）
                    IgnorePointer(
                      child: AnimatedBuilder(
                        animation: _pulseAnimController,
                        builder: (context, _) {
                          return CustomPaint(
                            size: Size(canvasWidth, canvasHeight),
                            painter: _ConnectLinesPainter(
                              parts: parts,
                              isDark: isDark,
                              pulseProgress: _pulseAnimController.value,
                              focusedChannel: focusedChannel,
                            ),
                          );
                        },
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          if (_showRadar && parts.isNotEmpty)
            Positioned(
              top: 12,
              right: 12,
              child: Material(
                elevation: 6,
                borderRadius: BorderRadius.circular(12),
                color: Colors.transparent,
                child: Container(
                  width: 140,
                  height: 140,
                  decoration: BoxDecoration(
                    color: isDark
                        ? const Color(0xFF1E2228).withValues(alpha: 0.85)
                        : Colors.white.withValues(alpha: 0.85),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(
                      color: colorScheme.outlineVariant.withValues(alpha: 0.6),
                      width: 1.5,
                    ),
                    boxShadow: [
                      BoxShadow(
                        color: Colors.black.withValues(alpha: 0.2),
                        blurRadius: 8,
                        offset: const Offset(0, 2),
                      ),
                    ],
                  ),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(11),
                    child: CustomPaint(
                      painter: SimMinimapPainter(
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
              right: _showRadar && parts.isNotEmpty ? 160 : 16,
              child: Material(
                elevation: 4,
                borderRadius: BorderRadius.circular(12),
                color: connectProvider.getCircuitDiagnosis().hasErrors
                    ? colorScheme.errorContainer
                    : colorScheme.tertiaryContainer,
                child: Padding(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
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
                          connectProvider
                              .getCircuitDiagnosis()
                              .items
                              .first
                              .title,
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color:
                                connectProvider.getCircuitDiagnosis().hasErrors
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
                  heroTag: 'auto_layout',
                  backgroundColor: colorScheme.primaryContainer,
                  foregroundColor: colorScheme.onPrimaryContainer,
                  tooltip: 'シグナルフロー自動整列',
                  onPressed: () {
                    context
                        .read<ConnectProvider>()
                        .autoArrangeCurrentSpaceParts();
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
                      ? colorScheme.primaryContainer
                      : colorScheme.surfaceContainerHigh,
                  foregroundColor: _showRadar
                      ? colorScheme.onPrimaryContainer
                      : colorScheme.onSurfaceVariant,
                  tooltip: _showRadar ? 'ミニマップ: 表示中' : 'ミニマップ: 非表示',
                  onPressed: () {
                    setState(() {
                      _showRadar = !_showRadar;
                    });
                  },
                  child: const Icon(Icons.radar_rounded),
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
                          _snapToGrid
                              ? 'グリッド吸着をONにしました'
                              : 'グリッド吸着をOFFにしました',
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
                  heroTag: widget.isFullScreen
                      ? 'exit_fullscreen'
                      : 'enter_fullscreen',
                  tooltip: widget.isFullScreen ? '全画面表示を終了' : '全画面表示',
                  onPressed: () {
                    if (widget.isFullScreen) {
                      Navigator.of(context).pop();
                    } else {
                      Navigator.of(context, rootNavigator: true).push(
                        MaterialPageRoute(
                          builder: (fullScreenContext) {
                            final parts = fullScreenContext
                                .watch<ConnectProvider>()
                                .currentSpaceParts;
                            return Scaffold(
                              body: SafeArea(
                                child: SimCanvas(
                                  parts: parts,
                                  onEditPart: (part) => PartEditSheet.show(
                                      fullScreenContext,
                                      part: part),
                                  isFullScreen: true,
                                ),
                              ),
                            );
                          },
                        ),
                      );
                    }
                  },
                  child: Icon(widget.isFullScreen
                      ? Icons.fullscreen_exit_rounded
                      : Icons.fullscreen_rounded),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'zoom_in',
                  tooltip: '拡大',
                  onPressed: () => _zoom(1.25),
                  child: const Icon(Icons.add),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'zoom_out',
                  tooltip: '縮小',
                  onPressed: () => _zoom(0.8),
                  child: const Icon(Icons.remove),
                ),
                if (focusedChannel != null) ...[
                  const SizedBox(height: 8),
                  FloatingActionButton.small(
                    heroTag: 'clear_focus',
                    backgroundColor: colorScheme.errorContainer,
                    foregroundColor: colorScheme.onErrorContainer,
                    tooltip: 'フォーカス解除 (全チャンネル表示)',
                    onPressed: () {
                      context.read<ConnectProvider>().setFocusedChannel(null);
                    },
                    child: const Icon(Icons.close_rounded),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _GridPainter extends CustomPainter {
  final Color gridColor;

  _GridPainter({required this.gridColor});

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
  }

  @override
  bool shouldRepaint(covariant _GridPainter oldDelegate) =>
      oldDelegate.gridColor != gridColor;
}

class _ConnectLinesPainter extends CustomPainter {
  final List<PartItem> parts;
  final bool isDark;
  final double pulseProgress;
  final int? focusedChannel;

  _ConnectLinesPainter({
    required this.parts,
    required this.isDark,
    required this.pulseProgress,
    this.focusedChannel,
  });

  @override
  void paint(Canvas canvas, Size size) {
    for (final sender in parts) {
      for (int sIdx = 0; sIdx < sender.connects.length; sIdx++) {
        final sendConn = sender.connects[sIdx];
        if (!sendConn.isSend) continue;
        final ch = sendConn.channelInt;
        if (ch <= 0) continue;

        final isChFocused = focusedChannel == null || focusedChannel == ch;
        final chColor = ChannelColors.getColor(ch);

        for (final receiver in parts) {
          for (int rIdx = 0; rIdx < receiver.connects.length; rIdx++) {
            final recvConn = receiver.connects[rIdx];
            if (recvConn.isSend) continue;
            if (recvConn.channelInt != ch) continue;

            final bool isSelfLoop = (sender.id == receiver.id);

            Offset p1;
            Offset p2;
            bool isSameSide = false;

            if (isSelfLoop) {
              p1 = SimNodeMetrics.getSendAnchorPos(sender, sIdx);
              p2 = SimNodeMetrics.getSendAnchorPos(receiver, rIdx);
            } else {
              final double sendCenterX =
                  sender.x + SimNodeMetrics.nodeWidth / 2;
              final double recvCenterX =
                  receiver.x + SimNodeMetrics.nodeWidth / 2;
              final double sendCenterY =
                  sender.y + SimNodeMetrics.getNodeHeight(sender) / 2;
              final double recvCenterY =
                  receiver.y + SimNodeMetrics.getNodeHeight(receiver) / 2;

              if (recvCenterX >= sendCenterX + SimNodeMetrics.nodeWidth * 0.8) {
                p1 = SimNodeMetrics.getSendAnchorPos(sender, sIdx);
                p2 = SimNodeMetrics.getRecvAnchorPos(receiver, rIdx);
              } else if (recvCenterX <=
                  sendCenterX - SimNodeMetrics.nodeWidth * 0.8) {
                p1 = SimNodeMetrics.getRecvAnchorPos(sender, sIdx);
                p2 = SimNodeMetrics.getSendAnchorPos(receiver, rIdx);
              } else {
                isSameSide = true;
                if (sendCenterY <= recvCenterY) {
                  p1 = SimNodeMetrics.getSendAnchorPos(sender, sIdx);
                  p2 = SimNodeMetrics.getSendAnchorPos(receiver, rIdx);
                } else {
                  p1 = SimNodeMetrics.getRecvAnchorPos(sender, sIdx);
                  p2 = SimNodeMetrics.getRecvAnchorPos(receiver, rIdx);
                }
              }
            }

            final alpha = isChFocused ? (isDark ? 0.95 : 0.85) : 0.12;
            final strokeW =
                isChFocused ? (focusedChannel == ch ? 3.5 : 2.5) : 1.2;

            final linePaint = Paint()
              ..color = chColor.withValues(alpha: alpha)
              ..strokeWidth = strokeW
              ..style = PaintingStyle.stroke;

            final path = Path();
            path.moveTo(p1.dx, p1.dy);

            if (isSelfLoop) {
              final double loopX =
                  sender.x + SimNodeMetrics.nodeWidth + 40.0;
              path.cubicTo(loopX, p1.dy, loopX, p2.dy, p2.dx, p2.dy);
            } else if (isSameSide) {
              final bool isRightSide =
                  (p1.dx > sender.x + SimNodeMetrics.nodeWidth / 2);
              final double outerX = isRightSide
                  ? math.max(sender.x + SimNodeMetrics.nodeWidth,
                          receiver.x + SimNodeMetrics.nodeWidth) +
                      36.0
                  : math.min(sender.x, receiver.x) - 36.0;
              path.cubicTo(outerX, p1.dy, outerX, p2.dy, p2.dx, p2.dy);
            } else {
              double dx = (p2.dx - p1.dx).abs() * 0.5;
              dx = math.max(dx, 40.0);
              final double cp1x = (p1.dx <= p2.dx) ? p1.dx + dx : p1.dx - dx;
              final double cp2x = (p1.dx <= p2.dx) ? p2.dx - dx : p2.dx + dx;
              path.cubicTo(cp1x, p1.dy, cp2x, p2.dy, p2.dx, p2.dy);
            }

            canvas.drawPath(path, linePaint);

            final dotPaint = Paint()
              ..color = chColor.withValues(alpha: alpha)
              ..style = PaintingStyle.fill;
            canvas.drawCircle(p1, isChFocused ? 4.5 : 3.0, dotPaint);
            canvas.drawCircle(p2, isChFocused ? 4.5 : 3.0, dotPaint);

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
  bool shouldRepaint(covariant _ConnectLinesPainter oldDelegate) {
    return true;
  }
}

class SimMinimapPainter extends CustomPainter {
  final List<PartItem> parts;
  final double canvasWidth;
  final double canvasHeight;
  final double viewportTx;
  final double viewportTy;
  final double scale;
  final ColorScheme colorScheme;
  final bool isDark;

  SimMinimapPainter({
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
    if (parts.isEmpty) return;

    double minX = double.infinity;
    double minY = double.infinity;
    double maxX = -double.infinity;
    double maxY = -double.infinity;

    for (final p in parts) {
      final h = SimNodeMetrics.getNodeHeight(p);
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x + SimNodeMetrics.nodeWidth > maxX) {
        maxX = p.x + SimNodeMetrics.nodeWidth;
      }
      if (p.y + h > maxY) maxY = p.y + h;
    }

    const padding = 200.0;
    final totalW = (maxX - minX + padding * 2).clamp(500.0, 20000.0);
    final totalH = (maxY - minY + padding * 2).clamp(500.0, 20000.0);

    final mapScaleX = size.width / totalW;
    final mapScaleY = size.height / totalH;
    final mapScale = math.min(mapScaleX, mapScaleY);

    final offsetX = (size.width - (totalW * mapScale)) / 2;
    final offsetY = (size.height - (totalH * mapScale)) / 2;

    canvas.save();
    canvas.translate(offsetX, offsetY);
    canvas.scale(mapScale);
    canvas.translate(padding - minX, padding - minY);

    final nodePaint = Paint()
      ..color = colorScheme.primary.withValues(alpha: 0.7)
      ..style = PaintingStyle.fill;

    for (final p in parts) {
      final h = SimNodeMetrics.getNodeHeight(p);
      final rect = Rect.fromLTWH(p.x, p.y, SimNodeMetrics.nodeWidth, h);
      canvas.drawRRect(
        RRect.fromRectAndRadius(rect, const Radius.circular(8)),
        nodePaint,
      );
    }

    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant SimMinimapPainter oldDelegate) => true;
}
