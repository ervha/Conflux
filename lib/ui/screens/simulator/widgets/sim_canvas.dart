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

class _SimCanvasState extends State<SimCanvas> {
  final TransformationController _transformController =
      TransformationController();

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final simController = context.watch<SimulationController>();

    final parts = widget.parts;
    final nodeStates = simController.nodeStates;

    return Container(
      color: isDark ? const Color(0xFF14171A) : const Color(0xFFF0F4F8),
      child: Stack(
        children: [
          InteractiveViewer(
            transformationController: _transformController,
            boundaryMargin: const EdgeInsets.all(1500),
            minScale: 0.2,
            maxScale: 3.0,
            child: SizedBox(
              width: 3000,
              height: 3000,
              child: Stack(
                children: [
                  CustomPaint(
                    size: const Size(3000, 3000),
                    painter: _GridAndConnectPainter(
                      parts: parts,
                      isDark: isDark,
                      gridColor: colorScheme.outlineVariant
                          .withValues(alpha: isDark ? 0.15 : 0.25),
                    ),
                  ),
                  ...parts.map((part) {
                    final simState = nodeStates[part.id];
                    return Positioned(
                      left: part.x,
                      top: part.y,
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

                            final canvasX = (localOffset.dx - tx) / scale;
                            final canvasY = (localOffset.dy - ty) / scale;

                            context.read<ConnectProvider>().updatePartPosition(
                                  part.id,
                                  canvasX.clamp(50, 2800),
                                  canvasY.clamp(50, 2800),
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
                    );
                  }),
                ],
              ),
            ),
          ),
          Positioned(
            right: 16,
            bottom: 16,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                FloatingActionButton.small(
                  heroTag: 'zoom_in',
                  child: const Icon(Icons.add),
                  onPressed: () {
                    final current = _transformController.value.clone();
                    current.scaleByDouble(1.2, 1.2, 1.0, 1.0);
                    _transformController.value = current;
                  },
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'zoom_out',
                  child: const Icon(Icons.remove),
                  onPressed: () {
                    final current = _transformController.value.clone();
                    current.scaleByDouble(0.833, 0.833, 1.0, 1.0);
                    _transformController.value = current;
                  },
                ),
                const SizedBox(height: 8),
                FloatingActionButton.small(
                  heroTag: 'reset_view',
                  child: const Icon(Icons.center_focus_strong_rounded),
                  onPressed: () {
                    _transformController.value = Matrix4.identity();
                  },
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
  final Color gridColor;

  _GridAndConnectPainter({
    required this.parts,
    required this.isDark,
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

            final linePaint = Paint()
              ..color = chColor.withValues(alpha: 0.75)
              ..strokeWidth = 2.5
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
              ..color = chColor
              ..style = PaintingStyle.fill;
            canvas.drawCircle(senderCenter, 4, dotPaint);
            canvas.drawCircle(receiverCenter, 4, dotPaint);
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
