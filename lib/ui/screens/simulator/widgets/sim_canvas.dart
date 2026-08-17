import 'dart:math' as math;
import 'dart:ui' as ui;
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../core/constants/cube_constants.dart';
import '../../../../core/utils/sim_node_metrics.dart';
import '../../../../models/part_item.dart';
import '../../../../providers/connect_provider.dart';
import '../../../../providers/simulation_controller.dart';
import 'sim_node_widget.dart';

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
  late TransformationController _transformController;
  late AnimationController _pulseAnimController;
  final GlobalKey _canvasRepaintKey = GlobalKey();
  final FocusNode _focusNode = FocusNode();

  bool _showRadar = false;
  bool _snapToGrid = false;
  bool _useOrthogonalLines = false;

  final Map<String, Offset> _draggingOffsets = {};

  @override
  void initState() {
    super.initState();
    _transformController = TransformationController();
    _transformController.addListener(_onTransformChanged);
    _pulseAnimController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1400),
    )..repeat();

    WidgetsBinding.instance.addPostFrameCallback((_) {
      _fitAllNodes();
      _focusNode.requestFocus();
    });
  }

  void _onTransformChanged() {
    if (mounted && _showRadar) {
      setState(() {});
    }
  }

  @override
  void didUpdateWidget(covariant SimCanvas oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.parts != widget.parts) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          context.read<SimulationController>().syncWithParts(widget.parts);
        }
      });
    }
  }

  @override
  void dispose() {
    _transformController.removeListener(_onTransformChanged);
    _transformController.dispose();
    _pulseAnimController.dispose();
    _focusNode.dispose();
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
      ..scaleByDouble(scale, scale, 1, 1);

    _transformController.value = matrix;
  }

  void _jumpToWorldPos(Offset worldPos) {
    final renderBox = context.findRenderObject() as RenderBox?;
    final viewportSize = renderBox?.size ?? MediaQuery.of(context).size;
    final matrix = _transformController.value.clone();
    final scale = matrix.getMaxScaleOnAxis();

    final tx = (viewportSize.width / 2) - (worldPos.dx * scale);
    final ty = (viewportSize.height / 2) - (worldPos.dy * scale);

    matrix.storage[12] = tx;
    matrix.storage[13] = ty;
    _transformController.value = matrix;
  }

  Future<void> _exportCanvasAsPng() async {
    final parts = widget.parts;
    if (parts.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('エクスポートするパーツがありません')),
      );
      return;
    }

    try {
      double minX = double.infinity;
      double minY = double.infinity;
      double maxX = -double.infinity;
      double maxY = -double.infinity;

      const nodeWidth = SimNodeMetrics.nodeWidth;

      for (final p in parts) {
        final h = SimNodeMetrics.getNodeHeight(p);
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x + nodeWidth > maxX) maxX = p.x + nodeWidth;
        if (p.y + h > maxY) maxY = p.y + h;
      }

      const padding = 120.0;
      final exportWidth = (maxX - minX + padding * 2).clamp(800.0, 16000.0);
      final exportHeight = (maxY - minY + padding * 2).clamp(600.0, 16000.0);

      final recorder = ui.PictureRecorder();
      final canvas =
          Canvas(recorder, Rect.fromLTWH(0, 0, exportWidth, exportHeight));

      final isDark = Theme.of(context).brightness == Brightness.dark;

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
        final nodeH = SimNodeMetrics.getNodeHeight(p);
        final rect = RRect.fromRectAndRadius(
          Rect.fromLTWH(p.x, p.y, nodeWidth, nodeH),
          const Radius.circular(14),
        );

        final cardBgPaint = Paint()
          ..color = isDark ? const Color(0xFF22252A) : Colors.white
          ..style = PaintingStyle.fill;
        canvas.drawRRect(rect, cardBgPaint);

        final cardBorderPaint = Paint()
          ..color = isDark ? const Color(0xFF3F4248) : const Color(0xFFCBD5E1)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.5;
        canvas.drawRRect(rect, cardBorderPaint);

        double curY = p.y + SimNodeMetrics.cardPadding;

        curY += SimNodeMetrics.topBadgesHeight + SimNodeMetrics.topBadgesBottomMargin;

        final nameSpan = TextSpan(
          text: p.partName,
          style: TextStyle(
            color: isDark ? Colors.white : const Color(0xFF0F172A),
            fontSize: 15,
            fontWeight: FontWeight.bold,
          ),
        );
        final namePainter = TextPainter(
          text: nameSpan,
          textDirection: TextDirection.ltr,
          maxLines: 1,
          ellipsis: '...',
        )..layout(maxWidth: nodeWidth - 24);
        namePainter.paint(canvas, Offset(p.x + 12, curY));
        curY += SimNodeMetrics.titleHeight;

        curY += SimNodeMetrics.barTopMargin;
        final barPaint = Paint()
          ..color = const Color(0xFF3B82F6)
          ..style = PaintingStyle.fill;
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromLTWH(p.x + 12, curY, nodeWidth - 24, SimNodeMetrics.barHeight),
            const Radius.circular(2),
          ),
          barPaint,
        );
        curY += SimNodeMetrics.barHeight + SimNodeMetrics.barBottomMargin;

        final tagText = p.tag.isNotEmpty ? p.tag : 'なし';
        final subSpan = TextSpan(
          text: 'タグ: $tagText   ${p.cubeType}',
          style: TextStyle(
            color: isDark ? const Color(0xFF94A3B8) : const Color(0xFF64748B),
            fontSize: 10.5,
            fontWeight: FontWeight.w500,
          ),
        );
        final subPainter = TextPainter(
          text: subSpan,
          textDirection: TextDirection.ltr,
          maxLines: 1,
          ellipsis: '...',
        )..layout(maxWidth: nodeWidth - 24);
        subPainter.paint(canvas, Offset(p.x + 12, curY));
        curY += SimNodeMetrics.subInfoHeight + SimNodeMetrics.subInfoBottomMargin;

        for (final conn in p.connects) {
          final chInt = conn.channelInt;
          final chColor = ChannelColors.getColor(chInt);

          final rowRect = RRect.fromRectAndRadius(
            Rect.fromLTWH(p.x + 12, curY, nodeWidth - 24,
                SimNodeMetrics.connectRowHeight),
            const Radius.circular(8),
          );

          final rowBg = Paint()
            ..color = isDark ? const Color(0xFF1E2024) : const Color(0xFFF1F5F9)
            ..style = PaintingStyle.fill;
          canvas.drawRRect(rowRect, rowBg);

          final rowStroke = Paint()
            ..color = isDark ? const Color(0xFF33363D) : const Color(0xFFE2E8F0)
            ..strokeWidth = 1.0
            ..style = PaintingStyle.stroke;
          canvas.drawRRect(rowRect, rowStroke);

          final chBadgeRect = RRect.fromRectAndRadius(
            Rect.fromLTWH(p.x + 18, curY + 6, 68, 28),
            const Radius.circular(6),
          );
          final chBadgePaint = Paint()
            ..color = chColor
            ..style = PaintingStyle.fill;
          canvas.drawRRect(chBadgeRect, chBadgePaint);

          final chSpan = TextSpan(
            text: '${conn.isSend ? "↑" : "↓"} ${conn.formattedChannel}',
            style: const TextStyle(
              color: Colors.white,
              fontSize: 11,
              fontWeight: FontWeight.w900,
            ),
          );
          final chPainter = TextPainter(
            text: chSpan,
            textDirection: TextDirection.ltr,
          )..layout();
          chPainter.paint(canvas, Offset(p.x + 24, curY + 12));

          final actionLabel = ConnectDefinitions.getLabel(conn.type);
          final actSpan = TextSpan(
            text: actionLabel,
            style: TextStyle(
              color: isDark ? Colors.white : const Color(0xFF1E293B),
              fontSize: 11.5,
              fontWeight: FontWeight.bold,
            ),
          );
          final actPainter = TextPainter(
            text: actSpan,
            textDirection: TextDirection.ltr,
            maxLines: 1,
            ellipsis: '...',
          )..layout(maxWidth: nodeWidth - 110);
          actPainter.paint(canvas, Offset(p.x + 92, curY + 12));

          curY += SimNodeMetrics.connectRowHeight + SimNodeMetrics.connectRowMargin;
        }

        if (p.description.trim().isNotEmpty) {
          curY += SimNodeMetrics.descTopMargin;
          final descSpan = TextSpan(
            text: p.description.trim(),
            style: TextStyle(
              color: isDark ? const Color(0xFF94A3B8) : const Color(0xFF64748B),
              fontSize: 10.5,
              fontStyle: FontStyle.italic,
            ),
          );
          final descPainter = TextPainter(
            text: descSpan,
            textDirection: TextDirection.ltr,
            maxLines: 2,
            ellipsis: '...',
          )..layout(maxWidth: nodeWidth - 24);
          descPainter.paint(canvas, Offset(p.x + 12, curY));
        }
      }

      for (final sender in parts) {
        for (int sIdx = 0; sIdx < sender.connects.length; sIdx++) {
          final sendConn = sender.connects[sIdx];
          if (!sendConn.isSend) continue;
          final ch = sendConn.channelInt;
          if (ch <= 0) continue;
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

                if (recvCenterX >=
                    sendCenterX + SimNodeMetrics.nodeWidth * 0.8) {
                  p1 = SimNodeMetrics.getSendAnchorPos(sender, sIdx);
                  p2 = SimNodeMetrics.getRecvAnchorPos(receiver, rIdx);
                } else if (recvCenterX <=
                    sendCenterX - SimNodeMetrics.nodeWidth * 0.8) {
                  p1 = SimNodeMetrics.getRecvAnchorPos(sender, sIdx);
                  p2 = SimNodeMetrics.getSendAnchorPos(receiver, rIdx);
                } else {
                  if (recvCenterY >= sendCenterY) {
                    p1 = SimNodeMetrics.getSendAnchorPos(sender, sIdx);
                    p2 = SimNodeMetrics.getSendAnchorPos(receiver, rIdx);
                    isSameSide = true;
                  } else {
                    p1 = SimNodeMetrics.getRecvAnchorPos(sender, sIdx);
                    p2 = SimNodeMetrics.getRecvAnchorPos(receiver, rIdx);
                    isSameSide = true;
                  }
                }
              }

              final linePaint = Paint()
                ..color = chColor.withValues(alpha: 0.85)
                ..strokeWidth = 2.5
                ..style = PaintingStyle.stroke
                ..strokeCap = StrokeCap.round;

              final path = Path();
              path.moveTo(p1.dx, p1.dy);

              if (isSelfLoop) {
                const double loopWidth = 45.0;
                final double cp1x = p1.dx + loopWidth;
                final double cp1y = p1.dy - 25.0;
                final double cp2x = p2.dx + loopWidth;
                final double cp2y = p2.dy + 25.0;
                path.cubicTo(cp1x, cp1y, cp2x, cp2y, p2.dx, p2.dy);
              } else if (isSameSide) {
                final double offsetDir = (p1.dx >= sender.x + SimNodeMetrics.nodeWidth * 0.5) ? 60.0 : -60.0;
                path.cubicTo(p1.dx + offsetDir, p1.dy, p2.dx + offsetDir, p2.dy, p2.dx, p2.dy);
              } else {
                double dx = (p2.dx - p1.dx).abs() * 0.5;
                dx = math.max(dx, 40.0);
                final double cp1x = (p1.dx <= p2.dx) ? p1.dx + dx : p1.dx - dx;
                final double cp2x = (p1.dx <= p2.dx) ? p2.dx - dx : p2.dx + dx;
                path.cubicTo(cp1x, p1.dy, cp2x, p2.dy, p2.dx, p2.dy);
              }

              canvas.drawPath(path, linePaint);
            }
          }
        }
      }

      canvas.restore();

      final picture = recorder.endRecording();
      final img = await picture.toImage(exportWidth.round(), exportHeight.round());
      final pngBytes = await img.toByteData(format: ui.ImageByteFormat.png);

      if (pngBytes != null) {
        final buffer = pngBytes.buffer.asUint8List();
        final dateStr = DateTime.now().toIso8601String().substring(0, 10);
        final filename = 'Connect_Diagram_$dateStr.png';

        await Share.shareXFiles(
          [
            XFile.fromData(
              buffer,
              name: filename,
              mimeType: 'image/png',
            ),
          ],
          subject: 'Connect 回路設計図 - $filename',
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('画像エクスポートに失敗しました: $e')),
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
      builder: (ctx) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  part.partName,
                  style: const TextStyle(
                      fontSize: 18, fontWeight: FontWeight.bold),
                ),
                Text(
                  '${part.cubeType} | タグ: ${part.tag.isNotEmpty ? part.tag : "なし"}',
                  style: TextStyle(color: colorScheme.onSurfaceVariant),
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
                  title: const Text('複製'),
                  contentPadding: EdgeInsets.zero,
                  onTap: () {
                    Navigator.pop(ctx);
                    provider.duplicatePart(part);
                  },
                ),
                ListTile(
                  leading: Icon(Icons.delete_outline, color: colorScheme.error),
                  title: Text('削除', style: TextStyle(color: colorScheme.error)),
                  contentPadding: EdgeInsets.zero,
                  onTap: () async {
                    Navigator.pop(ctx);
                    final confirm = await showDialog<bool>(
                      context: context,
                      builder: (dCtx) => AlertDialog(
                        title: const Text('パーツ削除'),
                        content: Text('「${part.partName}」を削除しますか？'),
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
      final posX = _draggingOffsets[p.id]?.dx ?? p.x;
      final posY = _draggingOffsets[p.id]?.dy ?? p.y;
      if (posX > maxPartX) maxPartX = posX;
      if (posY > maxPartY) maxPartY = posY;
    }

    final canvasWidth = math.max(12000.0, maxPartX + 5000.0);
    final canvasHeight = math.max(12000.0, maxPartY + 5000.0);

    final matrix = _transformController.value;
    final currentScale = matrix.getMaxScaleOnAxis().clamp(0.01, 10.0);
    final currentTx = matrix.storage[12];
    final currentTy = matrix.storage[13];

    return CallbackShortcuts(
      bindings: {
        const SingleActivator(LogicalKeyboardKey.keyZ, control: true): () {
          simController.stepBack();
        },
        const SingleActivator(LogicalKeyboardKey.keyY, control: true): () {
          simController.stepForward();
        },
        const SingleActivator(LogicalKeyboardKey.digit0, control: true): () {
          _fitAllNodes();
        },
        const SingleActivator(LogicalKeyboardKey.equal, control: true): () {
          _zoom(1.2);
        },
        const SingleActivator(LogicalKeyboardKey.minus, control: true): () {
          _zoom(0.8);
        },
      },
      child: Focus(
        focusNode: _focusNode,
        child: Listener(
          onPointerSignal: (pointerSignal) {
            if (pointerSignal is PointerScrollEvent) {
              if (pointerSignal.scrollDelta.dy < 0) {
                _zoom(1.12);
              } else if (pointerSignal.scrollDelta.dy > 0) {
                _zoom(0.88);
              }
            }
          },
          child: LayoutBuilder(
            builder: (context, constraints) {
              final vpWidth = constraints.maxWidth;
              final vpHeight = constraints.maxHeight;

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
                          CustomPaint(
                            size: Size(canvasWidth, canvasHeight),
                            painter: _GridPainter(
                              gridColor: colorScheme.outlineVariant
                                  .withValues(alpha: isDark ? 0.15 : 0.25),
                            ),
                          ),
                          IgnorePointer(
                            child: CustomPaint(
                              size: Size(canvasWidth, canvasHeight),
                              painter: _GroupZonesPainter(
                                parts: parts.map((p) {
                                  final curPos = _draggingOffsets[p.id];
                                  if (curPos != null) {
                                    return p.copyWith(x: curPos.dx, y: curPos.dy);
                                  }
                                  return p;
                                }).toList(),
                                isDark: isDark,
                                colorScheme: colorScheme,
                              ),
                            ),
                          ),
                          IgnorePointer(
                            child: CustomPaint(
                              size: Size(canvasWidth, canvasHeight),
                              painter: _ConnectLinesPainter(
                                parts: parts.map((p) {
                                  final curPos = _draggingOffsets[p.id];
                                  if (curPos != null) {
                                    return p.copyWith(x: curPos.dx, y: curPos.dy);
                                  }
                                  return p;
                                }).toList(),
                                isDark: isDark,
                                focusedChannel: focusedChannel,
                                useOrthogonal: _useOrthogonalLines,
                              ),
                            ),
                          ),
                          ...parts.map((part) {
                            final simState = nodeStates[part.id];
                            final isNodeFocused = focusedChannel == null ||
                                part.connects
                                    .any((c) => c.channelInt == focusedChannel);

                            final currentPosX =
                                _draggingOffsets[part.id]?.dx ?? part.x;
                            final currentPosY =
                                _draggingOffsets[part.id]?.dy ?? part.y;

                            return Positioned(
                              left: currentPosX,
                              top: currentPosY,
                              child: Opacity(
                                opacity: isNodeFocused ? 1.0 : 0.35,
                                child: GestureDetector(
                                  onPanStart: (details) {
                                    setState(() {
                                      _draggingOffsets[part.id] =
                                          Offset(part.x, part.y);
                                    });
                                  },
                                  onPanUpdate: (details) {
                                    final matrix = _transformController.value;
                                    final scale =
                                        matrix.getMaxScaleOnAxis().clamp(0.01, 10.0);
                                    final cur = _draggingOffsets[part.id] ??
                                        Offset(part.x, part.y);
                                    setState(() {
                                      _draggingOffsets[part.id] = Offset(
                                        cur.dx + (details.delta.dx / scale),
                                        cur.dy + (details.delta.dy / scale),
                                      );
                                    });
                                  },
                                  onPanEnd: (details) {
                                    final finalPos = _draggingOffsets[part.id] ??
                                        Offset(part.x, part.y);
                                    final snappedX = _applyGridSnap(finalPos.dx);
                                    final snappedY = _applyGridSnap(finalPos.dy);
                                    setState(() {
                                      _draggingOffsets.remove(part.id);
                                    });
                                    connectProvider.updatePartPosition(
                                      part.id,
                                      snappedX,
                                      snappedY,
                                    );
                                  },
                                  onPanCancel: () {
                                    setState(() {
                                      _draggingOffsets.remove(part.id);
                                    });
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
                // 2-① インタラクティブ ミニマップ
                if (_showRadar && parts.isNotEmpty)
                  Positioned(
                    top: 12,
                    right: 12,
                    child: Material(
                      elevation: 6,
                      borderRadius: BorderRadius.circular(12),
                      color: Colors.transparent,
                      child: Container(
                        width: 150,
                        height: 150,
                        decoration: BoxDecoration(
                          color: isDark
                              ? const Color(0xFF1E2228).withValues(alpha: 0.9)
                              : Colors.white.withValues(alpha: 0.9),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: colorScheme.outlineVariant.withValues(alpha: 0.6),
                            width: 1.5,
                          ),
                        ),
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(11),
                          child: GestureDetector(
                            onTapDown: (details) {
                              final worldPos = SimMinimapPainter.localToWorld(
                                localPos: details.localPosition,
                                size: const Size(150, 150),
                                parts: parts,
                              );
                              if (worldPos != null) {
                                _jumpToWorldPos(worldPos);
                              }
                            },
                            onPanUpdate: (details) {
                              final worldPos = SimMinimapPainter.localToWorld(
                                localPos: details.localPosition,
                                size: const Size(150, 150),
                                parts: parts,
                              );
                              if (worldPos != null) {
                                _jumpToWorldPos(worldPos);
                              }
                            },
                            child: CustomPaint(
                              painter: SimMinimapPainter(
                                parts: parts.map((p) {
                                  final curPos = _draggingOffsets[p.id];
                                  if (curPos != null) {
                                    return p.copyWith(x: curPos.dx, y: curPos.dy);
                                  }
                                  return p;
                                }).toList(),
                                canvasWidth: canvasWidth,
                                canvasHeight: canvasHeight,
                                viewportTx: currentTx,
                                viewportTy: currentTy,
                                viewportWidth: vpWidth,
                                viewportHeight: vpHeight,
                                scale: currentScale,
                                colorScheme: colorScheme,
                                isDark: isDark,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                if (connectProvider.getCircuitDiagnosis().hasIssues)
                  Positioned(
                    top: 12,
                    left: 12,
                    child: Card(
                      color: colorScheme.errorContainer.withValues(alpha: 0.92),
                      child: Padding(
                        padding:
                            const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.warning_amber_rounded,
                                color: colorScheme.onErrorContainer, size: 18),
                            const SizedBox(width: 6),
                            Text(
                              '未接続/孤立のチャンネルがあります',
                              style: TextStyle(
                                color: colorScheme.onErrorContainer,
                                fontSize: 12,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                // フローティングツールバー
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
                        heroTag: 'toggle_orthogonal',
                        backgroundColor: _useOrthogonalLines
                            ? colorScheme.primaryContainer
                            : colorScheme.surfaceContainerHigh,
                        foregroundColor: _useOrthogonalLines
                            ? colorScheme.onPrimaryContainer
                            : colorScheme.onSurfaceVariant,
                        tooltip: _useOrthogonalLines
                            ? '配線: 直角マンハッタン配線中'
                            : '配線: スムーズベジェ曲線中',
                        onPressed: () {
                          setState(() {
                            _useOrthogonalLines = !_useOrthogonalLines;
                          });
                        },
                        child: Icon(_useOrthogonalLines
                            ? Icons.polyline_rounded
                            : Icons.gesture_rounded),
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
                        child: const Icon(Icons.map_outlined),
                      ),
                      const SizedBox(height: 8),
                      FloatingActionButton.small(
                        heroTag: 'snap_grid',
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
                                  'グリッド吸着を ${_snapToGrid ? "有効" : "無効"} にしました'),
                            ),
                          );
                        },
                        child: const Icon(Icons.grid_on_rounded),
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
                        backgroundColor: colorScheme.secondaryContainer,
                        foregroundColor: colorScheme.onSecondaryContainer,
                        tooltip: '高精細PNGエクスポート & 共有',
                        onPressed: _exportCanvasAsPng,
                        child: const Icon(Icons.image_outlined),
                      ),
                      const SizedBox(height: 8),
                      FloatingActionButton.small(
                        heroTag: 'fit_all',
                        tooltip: '全体を表示 (全体フィット)',
                        onPressed: _fitAllNodes,
                        child: const Icon(Icons.fit_screen_rounded),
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
        },
      ),
    ),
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
  final int? focusedChannel;
  final bool useOrthogonal;

  _ConnectLinesPainter({
    required this.parts,
    required this.isDark,
    this.focusedChannel,
    this.useOrthogonal = false,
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

              if (recvCenterX >=
                  sendCenterX + SimNodeMetrics.nodeWidth * 0.8) {
                p1 = SimNodeMetrics.getSendAnchorPos(sender, sIdx);
                p2 = SimNodeMetrics.getRecvAnchorPos(receiver, rIdx);
              } else if (recvCenterX <=
                  sendCenterX - SimNodeMetrics.nodeWidth * 0.8) {
                p1 = SimNodeMetrics.getRecvAnchorPos(sender, sIdx);
                p2 = SimNodeMetrics.getSendAnchorPos(receiver, rIdx);
              } else {
                if (recvCenterY >= sendCenterY) {
                  p1 = SimNodeMetrics.getSendAnchorPos(sender, sIdx);
                  p2 = SimNodeMetrics.getSendAnchorPos(receiver, rIdx);
                  isSameSide = true;
                } else {
                  p1 = SimNodeMetrics.getRecvAnchorPos(sender, sIdx);
                  p2 = SimNodeMetrics.getRecvAnchorPos(receiver, rIdx);
                  isSameSide = true;
                }
              }
            }

            final double alpha = isChFocused ? 0.95 : 0.15;
            final double strokeWidth = isChFocused ? 2.5 : 1.2;

            final linePaint = Paint()
              ..color = chColor.withValues(alpha: alpha)
              ..strokeWidth = strokeWidth
              ..style = PaintingStyle.stroke
              ..strokeCap = StrokeCap.round
              ..strokeJoin = StrokeJoin.round;

            final path = Path();
            path.moveTo(p1.dx, p1.dy);

            if (isSelfLoop) {
              const double loopWidth = 45.0;
              final double cp1x = p1.dx + loopWidth;
              final double cp1y = p1.dy - 25.0;
              final double cp2x = p2.dx + loopWidth;
              final double cp2y = p2.dy + 25.0;
              path.cubicTo(cp1x, cp1y, cp2x, cp2y, p2.dx, p2.dy);
            } else if (useOrthogonal) {
              // 2-② 直角マンハッタン配線
              final midX = (p1.dx + p2.dx) / 2;
              path.lineTo(midX, p1.dy);
              path.lineTo(midX, p2.dy);
              path.lineTo(p2.dx, p2.dy);
            } else if (isSameSide) {
              final double offsetDir = (p1.dx >= sender.x + SimNodeMetrics.nodeWidth * 0.5) ? 60.0 : -60.0;
              path.cubicTo(p1.dx + offsetDir, p1.dy, p2.dx + offsetDir, p2.dy, p2.dx, p2.dy);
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
  final double viewportWidth;
  final double viewportHeight;
  final double scale;
  final ColorScheme colorScheme;
  final bool isDark;

  SimMinimapPainter({
    required this.parts,
    required this.canvasWidth,
    required this.canvasHeight,
    required this.viewportTx,
    required this.viewportTy,
    required this.viewportWidth,
    required this.viewportHeight,
    required this.scale,
    required this.colorScheme,
    required this.isDark,
  });

  static Offset? localToWorld({
    required Offset localPos,
    required Size size,
    required List<PartItem> parts,
  }) {
    if (parts.isEmpty) return null;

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

    const padding = 200.0;
    final worldW = math.max(600.0, maxX - minX + padding * 2);
    final worldH = math.max(400.0, maxY - minY + padding * 2);

    final scaleX = size.width / worldW;
    final scaleY = size.height / worldH;
    final mapScale = math.min(scaleX, scaleY);

    final worldX = (localPos.dx / mapScale) - padding + minX;
    final worldY = (localPos.dy / mapScale) - padding + minY;

    return Offset(worldX, worldY);
  }

  @override
  void paint(Canvas canvas, Size size) {
    if (parts.isEmpty) return;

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

    const padding = 200.0;
    final worldW = math.max(600.0, maxX - minX + padding * 2);
    final worldH = math.max(400.0, maxY - minY + padding * 2);

    final scaleX = size.width / worldW;
    final scaleY = size.height / worldH;
    final mapScale = math.min(scaleX, scaleY);

    canvas.save();
    canvas.scale(mapScale);
    canvas.translate(padding - minX, padding - minY);

    for (final p in parts) {
      final h = SimNodeMetrics.getNodeHeight(p);
      final nodePaint = Paint()
        ..color = _getPartColor(p.cubeType)
        ..style = PaintingStyle.fill;

      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromLTWH(p.x, p.y, nodeWidth, h),
          const Radius.circular(8),
        ),
        nodePaint,
      );
    }

    final viewportPaint = Paint()
      ..color = const Color(0xFF3B82F6).withValues(alpha: 0.25)
      ..style = PaintingStyle.fill;
    final viewportStroke = Paint()
      ..color = const Color(0xFF3B82F6)
      ..strokeWidth = 2.5 / mapScale
      ..style = PaintingStyle.stroke;

    final vpX = -viewportTx / scale;
    final vpY = -viewportTy / scale;
    final vpW = viewportWidth / scale;
    final vpH = viewportHeight / scale;

    final vpRect = Rect.fromLTWH(vpX, vpY, vpW, vpH);
    canvas.drawRect(vpRect, viewportPaint);
    canvas.drawRect(vpRect, viewportStroke);

    canvas.restore();
  }

  Color _getPartColor(String cubeType) {
    if (cubeType == CubeType.buttonOrSwitch) {
      return const Color(0xFF10B981);
    }
    if (cubeType == CubeType.logicAnd || cubeType == CubeType.counter) {
      return const Color(0xFF8B5CF6);
    }
    if (cubeType.startsWith('タイマー') || cubeType == CubeType.delay) {
      return const Color(0xFFF59E0B);
    }
    return isDark ? const Color(0xFF64748B) : const Color(0xFF94A3B8);
  }

  @override
  bool shouldRepaint(covariant SimMinimapPainter oldDelegate) => true;
}

class _GroupZonesPainter extends CustomPainter {
  final List<PartItem> parts;
  final bool isDark;
  final ColorScheme colorScheme;

  _GroupZonesPainter({
    required this.parts,
    required this.isDark,
    required this.colorScheme,
  });

  String _extractBaseName(String name) {
    final trimmed = name.trim();
    if (trimmed.isEmpty) return '';
    final separatorMatch = RegExp(r'[_・\-\s]').firstMatch(trimmed);
    if (separatorMatch != null && separatorMatch.start > 0) {
      return trimmed.substring(0, separatorMatch.start);
    }
    final numSuffixMatch = RegExp(r'^(.+?)(\d+)$').firstMatch(trimmed);
    if (numSuffixMatch != null) {
      return numSuffixMatch.group(1) ?? trimmed;
    }
    return '';
  }

  @override
  void paint(Canvas canvas, Size size) {
    final groups = <String, List<PartItem>>{};
    for (final p in parts) {
      final base = _extractBaseName(p.partName);
      if (base.isNotEmpty) {
        groups.putIfAbsent(base, () => []).add(p);
      }
    }

    const nodeWidth = SimNodeMetrics.nodeWidth;
    const paddingX = 18.0;
    const paddingTop = 26.0;
    const paddingBottom = 16.0;

    for (final entry in groups.entries) {
      final groupParts = entry.value;
      if (groupParts.length < 2) continue;

      double minX = double.infinity;
      double minY = double.infinity;
      double maxX = -double.infinity;
      double maxY = -double.infinity;

      for (final p in groupParts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        final h = SimNodeMetrics.getNodeHeight(p);
        if (p.x + nodeWidth > maxX) maxX = p.x + nodeWidth;
        if (p.y + h > maxY) maxY = p.y + h;
      }

      final rect = Rect.fromLTRB(
        minX - paddingX,
        minY - paddingTop,
        maxX + paddingX,
        maxY + paddingBottom,
      );

      final rrect = RRect.fromRectAndRadius(rect, const Radius.circular(16));

      // 背景の薄い塗り
      final bgPaint = Paint()
        ..color = isDark
            ? colorScheme.primaryContainer.withValues(alpha: 0.12)
            : colorScheme.primaryContainer.withValues(alpha: 0.18)
        ..style = PaintingStyle.fill;
      canvas.drawRRect(rrect, bgPaint);

      // 外枠線（破線風または半透明ボーダー）
      final borderPaint = Paint()
        ..color = isDark
            ? colorScheme.primary.withValues(alpha: 0.28)
            : colorScheme.primary.withValues(alpha: 0.35)
        ..strokeWidth = 1.5
        ..style = PaintingStyle.stroke;
      canvas.drawRRect(rrect, borderPaint);

      // セクション名ラベルの描画
      final textSpan = TextSpan(
        text: '[${entry.key}] グループ (${groupParts.length}パーツ)',
        style: TextStyle(
          color: isDark
              ? colorScheme.primary.withValues(alpha: 0.85)
              : colorScheme.primary,
          fontSize: 11,
          fontWeight: FontWeight.bold,
          letterSpacing: 0.3,
        ),
      );

      final textPainter = TextPainter(
        text: textSpan,
        textDirection: TextDirection.ltr,
      )..layout();

      textPainter.paint(
        canvas,
        Offset(rect.left + 12, rect.top + 7),
      );
    }
  }

  @override
  bool shouldRepaint(covariant _GroupZonesPainter oldDelegate) => true;
}
