import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../models/part_item.dart';
import '../../../../providers/connect_provider.dart';
import '../../../../providers/simulation_controller.dart';
import '../widgets/sim_node_widget.dart';

class SimCanvas extends StatefulWidget {
  final List<PartItem> parts;
  final Function(PartItem) onEditPart;

  const SimCanvas({
    super.key,
    required this.parts,
    required this.onEditPart,
  });

  @override
  State<SimCanvas> createState() => _SimCanvasState();
}

class _SimCanvasState extends State<SimCanvas>
    with SingleTickerProviderStateMixin {
  final TransformationController _transformController =
      TransformationController();
  late AnimationController _pulseAnimController;
  bool _snapToGrid = false;

  @override
  void initState() {
    super.initState();
    _pulseAnimController = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 2),
    )..repeat();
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
    if (widget.parts.isEmpty) return;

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

    final centerX = (minX + maxX + 170) / 2;
    final centerY = (minY + maxY + 70) / 2;

    final mediaSize = MediaQuery.of(context).size;
    final contentWidth = (maxX - minX + 250).clamp(300.0, 10000.0);
    final contentHeight = (maxY - minY + 200).clamp(300.0, 10000.0);

    final scaleX = mediaSize.width / contentWidth;
    final scaleY = mediaSize.height / contentHeight;
    final scale = math.min(scaleX, scaleY).clamp(0.15, 1.2);

    final tx = (mediaSize.width / 2) - (centerX * scale);
    final ty = (mediaSize.height / 3) - (centerY * scale);

    final matrix = Matrix4.identity()
      ..translateByDouble(tx, ty, 0, 1)
      ..scaleByDouble(scale, scale, 1.0, 1.0);

    _transformController.value = matrix;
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

    final canvasWidth = math.max(6000.0, maxPartX + 2000.0);
    final canvasHeight = math.max(6000.0, maxPartY + 2000.0);

    return Container(
      color: isDark ? const Color(0xFF14171A) : const Color(0xFFF0F4F8),
      child: Stack(
        children: [
          InteractiveViewer(
            transformationController: _transformController,
            boundaryMargin: EdgeInsets.all(math.max(canvasWidth, canvasHeight) * 0.4),
            minScale: 0.1,
            maxScale: 4.0,
            child: SizedBox(
              width: canvasWidth,
              height: canvasHeight,
              child: Stack(
                children: [
                  AnimatedBuilder(
                    animation: _pulseAnimController,
                    builder: (context, _) {
                      return CustomPaint(
                        size: Size(canvasWidth, canvasHeight),
                        painter: _GridAndConnectPainter(
                          parts: parts,
                          isDark: isDark,
                          pulseProgress: _pulseAnimController.value,
                          isSimMode: simController.isSimulationMode,
                          focusedChannel: focusedChannel,
                          gridColor: colorScheme.outlineVariant
                              .withValues(alpha: isDark ? 0.15 : 0.25),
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
                        opacity: isNodeFocused ? 1.0 : 0.4,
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
                              final matrix = _transformController.value;
                              final scale = matrix.getMaxScaleOnAxis();
                              final tx = matrix.storage[12];
                              final ty = matrix.storage[13];

                              final rawX = (localOffset.dx - tx) / scale;
                              final rawY = (localOffset.dy - ty) / scale;

                              final canvasX = _applyGridSnap(rawX.clamp(50.0, canvasWidth - 250.0));
                              final canvasY = _applyGridSnap(rawY.clamp(50.0, canvasHeight - 250.0));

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
                              if (simController.isSimulationMode) {
                                simController.userTriggerPart(part);
                              } else {
                                widget.onEditPart(part);
                              }
                            },
                            onDoubleTap: () {
                              widget.onEditPart(part);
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
          if (connectProvider.getCircuitDiagnosis().hasIssues)
            Positioned(
              top: 12,
              left: 16,
              right: 16,
              child: Material(
                elevation: 4,
                borderRadius: BorderRadius.circular(12),
                color: connectProvider.getCircuitDiagnosis().hasErrors
                    ? colorScheme.errorContainer
                    : colorScheme.tertiaryContainer,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  child: Row(
                    children: [
                      Icon(
                        connectProvider.getCircuitDiagnosis().hasErrors
                            ? Icons.warning_amber_rounded
                            : Icons.info_outline_rounded,
                        color: connectProvider.getCircuitDiagnosis().hasErrors
                            ? colorScheme.onErrorContainer
                            : colorScheme.onTertiaryContainer,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          connectProvider.getCircuitDiagnosis().items.first.title,
                          style: TextStyle(
                            fontSize: 12,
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
                  heroTag: 'fit_nodes',
                  tooltip: '全体を表示',
                  onPressed: _fitAllNodes,
                  child: const Icon(Icons.fit_screen_rounded),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'zoom_in',
                  tooltip: '拡大',
                  onPressed: () {
                    final current = _transformController.value.clone();
                    current.scaleByDouble(1.2, 1.2, 1.0, 1.0);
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
                    current.scaleByDouble(0.833, 0.833, 1.0, 1.0);
                    _transformController.value = current;
                  },
                  child: const Icon(Icons.remove),
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'reset_view',
                  tooltip: '位置リセット',
                  onPressed: () {
                    _transformController.value = Matrix4.identity();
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

class _GridAndConnectPainter extends CustomPainter {
  final List<PartItem> parts;
  final bool isDark;
  final double pulseProgress;
  final bool isSimMode;
  final int? focusedChannel;
  final Color gridColor;

  _GridAndConnectPainter({
    required this.parts,
    required this.isDark,
    required this.pulseProgress,
    required this.isSimMode,
    this.focusedChannel,
    required this.gridColor,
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

    const nodeWidth = 170.0;
    const nodeHeight = 70.0;

    for (final sender in parts) {
      for (final sendConn in sender.sendConnects) {
        final ch = sendConn.channelInt;
        final isChFocused = focusedChannel == null || focusedChannel == ch;
        final chColor = ChannelColors.getColor(ch);

        final senderCenter = Offset(
          sender.x + nodeWidth,
          sender.y + nodeHeight / 2,
        );

        for (final receiver in parts) {
          if (receiver.id == sender.id) continue;

          final hasMatch = receiver.receiveConnects
              .any((rc) => rc.channelInt == ch);

          if (hasMatch) {
            final receiverCenter = Offset(
              receiver.x,
              receiver.y + nodeHeight / 2,
            );

            final alpha = isChFocused ? 0.85 : 0.12;
            final strokeW = isChFocused ? (focusedChannel == ch ? 3.5 : 2.5) : 1.2;

            final linePaint = Paint()
              ..color = chColor.withValues(alpha: alpha)
              ..strokeWidth = strokeW
              ..style = PaintingStyle.stroke;

            final path = Path();
            path.moveTo(senderCenter.dx, senderCenter.dy);

            final dx = (receiverCenter.dx - senderCenter.dx).abs() * 0.5;
            final control1 = Offset(senderCenter.dx + dx, senderCenter.dy);
            final control2 = Offset(receiverCenter.dx - dx, receiverCenter.dy);

            path.cubicTo(
              control1.dx,
              control1.dy,
              control2.dx,
              control2.dy,
              receiverCenter.dx,
              receiverCenter.dy,
            );

            canvas.drawPath(path, linePaint);

            final dotPaint = Paint()
              ..color = chColor.withValues(alpha: alpha)
              ..style = PaintingStyle.fill;
            canvas.drawCircle(senderCenter, isChFocused ? 4 : 2, dotPaint);
            canvas.drawCircle(receiverCenter, isChFocused ? 4 : 2, dotPaint);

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
