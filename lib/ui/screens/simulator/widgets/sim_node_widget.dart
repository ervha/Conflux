import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../core/constants/cube_constants.dart';
import '../../../../models/part_item.dart';
import '../../../../models/simulation_state.dart';
import '../../../../providers/connect_provider.dart';
import '../../../../providers/simulation_controller.dart';

class SimNodeWidget extends StatelessWidget {
  final PartItem part;
  final NodeSimulationState? simState;
  final bool isSimMode;
  final VoidCallback onTap;
  final VoidCallback onDoubleTap;
  final VoidCallback? onLongPress;

  const SimNodeWidget({
    super.key,
    required this.part,
    this.simState,
    required this.isSimMode,
    required this.onTap,
    required this.onDoubleTap,
    this.onLongPress,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;

    final isEnabled = simState?.isEnabled ?? !part.initialDisabled;
    final isVisible = simState?.isVisible ?? part.isVisible;
    final isPoweredOn = simState?.isPoweredOn ?? false;
    final isHighlighted = simState?.isHighlighted ?? false;
    final count = simState?.currentCount ?? 0;
    final timerSec = simState?.currentTimerSeconds ?? part.timerSeconds;
    final isTimerRunning = simState?.isTimerRunning ?? false;
    final isDelayPending = simState?.isDelayPending ?? false;
    final receivedChannels = simState?.receivedChannels ?? {};
    final msg = simState?.currentDisplayMessage ?? '';

    Color borderColor = colorScheme.outlineVariant.withValues(alpha: 0.7);
    if (isHighlighted) {
      borderColor = Colors.amber;
    } else if (isPoweredOn) {
      borderColor = colorScheme.primary;
    }

    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        onDoubleTap: onDoubleTap,
        onLongPress: onLongPress,
        borderRadius: BorderRadius.circular(14),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 200),
          width: 260,
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: !isEnabled
                ? (isDark ? Colors.grey[900] : Colors.grey[200])
                : isPoweredOn
                    ? colorScheme.primaryContainer.withValues(alpha: 0.6)
                    : colorScheme.surfaceContainerHigh,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: borderColor,
              width: isHighlighted ? 2.5 : (isPoweredOn ? 2 : 1.2),
            ),
            boxShadow: isHighlighted
                ? [
                    BoxShadow(
                      color: Colors.amber.withValues(alpha: 0.5),
                      blurRadius: 10,
                      spreadRadius: 2,
                    )
                  ]
                : [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.1),
                      blurRadius: 6,
                      offset: const Offset(0, 2),
                    ),
                  ],
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      part.cubeType,
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.bold,
                        color: isEnabled
                            ? colorScheme.primary
                            : colorScheme.onSurfaceVariant.withValues(alpha: 0.5),
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  if (part.cubeType == CubeType.buttonOrSwitch)
                    Container(
                      margin: const EdgeInsets.only(right: 4),
                      padding:
                          const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                      decoration: BoxDecoration(
                        color: isPoweredOn ? Colors.green : Colors.grey,
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        isPoweredOn ? 'ON' : 'OFF',
                        style: const TextStyle(
                          fontSize: 9,
                          color: Colors.white,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                  if (!isEnabled)
                    Container(
                      padding:
                          const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                      decoration: BoxDecoration(
                        color: colorScheme.errorContainer,
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        '無効',
                        style: TextStyle(
                          fontSize: 9,
                          color: colorScheme.onErrorContainer,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                  if (!isVisible)
                    const Padding(
                      padding: EdgeInsets.only(left: 2),
                      child: Icon(Icons.visibility_off, size: 12),
                    ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                part.partName,
                style: theme.textTheme.labelLarge?.copyWith(
                  fontWeight: FontWeight.bold,
                  fontSize: 13,
                  color: isEnabled
                      ? colorScheme.onSurface
                      : colorScheme.onSurface.withValues(alpha: 0.5),
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              if (part.cubeType == CubeType.counter) ...[
                const SizedBox(height: 4),
                Text(
                  'カウント: $count / ${part.targetCount}',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.bold,
                    color: count >= part.targetCount
                        ? Colors.green
                        : colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
              if (part.cubeType.startsWith('タイマー')) ...[
                const SizedBox(height: 4),
                Row(
                  children: [
                    Icon(
                      isTimerRunning
                          ? Icons.timer_outlined
                          : Icons.timer_off_outlined,
                      size: 13,
                      color: isTimerRunning
                          ? colorScheme.primary
                          : colorScheme.onSurfaceVariant,
                    ),
                    const SizedBox(width: 4),
                    Text(
                      'タイマー: $timerSec秒',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                        color: isTimerRunning
                            ? colorScheme.primary
                            : colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
              ],
              if (part.cubeType == CubeType.delay && isDelayPending) ...[
                const SizedBox(height: 4),
                Row(
                  children: [
                    const SizedBox(
                      width: 10,
                      height: 10,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                    const SizedBox(width: 6),
                    Text(
                      '遅延中 (${part.delaySeconds}秒)',
                      style: TextStyle(
                        fontSize: 10,
                        color: colorScheme.primary,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ],
                ),
              ],
              if (msg.isNotEmpty) ...[
                const SizedBox(height: 4),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
                  decoration: BoxDecoration(
                    color: Colors.amber.withValues(alpha: 0.2),
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: Text(
                    msg,
                    style: const TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.bold,
                      color: Colors.amber,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
              const SizedBox(height: 6),
              Column(
                children: part.connects.map((conn) {
                  final chInt = conn.channelInt;
                  final chColor = ChannelColors.getColor(chInt);
                  final isRxSatisfied =
                      !conn.isSend && receivedChannels.contains(chInt);

                  final VoidCallback? onConnectTap;
                  if (isSimMode) {
                    if (conn.isSend) {
                      onConnectTap = () {
                        context
                            .read<SimulationController>()
                            .triggerPartChannelSend(part, conn);
                      };
                    } else {
                      onConnectTap = null;
                    }
                  } else {
                    onConnectTap = () {
                      context.read<ConnectProvider>().setFocusedChannel(chInt);
                    };
                  }

                  final rowBg = isDark
                      ? const Color(0xFF2C3038)
                      : const Color(0xFFF1F3F5);
                  final rowBorderColor = isDark
                      ? const Color(0xFF454B54)
                      : const Color(0xFFD0D7DE);
                  final textColor =
                      isDark ? Colors.white : const Color(0xFF212529);

                  final shortLabel = conn.shortTypeLabel.isNotEmpty
                      ? conn.shortTypeLabel
                      : (conn.isSend ? '送信' : '受信');
                  final fullText = conn.label.trim().isNotEmpty
                      ? '[$shortLabel] ${conn.label.trim()}'
                      : '[$shortLabel]';

                  return Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: Material(
                      color: Colors.transparent,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(6),
                        onTap: onConnectTap,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 8, vertical: 5),
                          decoration: BoxDecoration(
                            color: rowBg,
                            borderRadius: BorderRadius.circular(6),
                            border: Border(
                              left: BorderSide(color: chColor, width: 4.5),
                              top: BorderSide(color: rowBorderColor, width: 1.0),
                              right:
                                  BorderSide(color: rowBorderColor, width: 1.0),
                              bottom:
                                  BorderSide(color: rowBorderColor, width: 1.0),
                            ),
                          ),
                          child: Row(
                            children: [
                              Icon(
                                conn.isSend
                                    ? Icons.arrow_upward_rounded
                                    : Icons.arrow_downward_rounded,
                                size: 14,
                                color: chColor,
                              ),
                              const SizedBox(width: 6),
                              Expanded(
                                child: Text(
                                  fullText,
                                  style: TextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.bold,
                                    color: textColor,
                                  ),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              const SizedBox(width: 6),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 6, vertical: 2.5),
                                decoration: BoxDecoration(
                                  color: chColor,
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: Text(
                                  'ID: ${conn.formattedChannel}',
                                  style: const TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.bold,
                                    color: Colors.white,
                                  ),
                                ),
                              ),
                              if (isRxSatisfied) ...[
                                const SizedBox(width: 4),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 4, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: Colors.green,
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                  child: const Text(
                                    '受信済',
                                    style: TextStyle(
                                      fontSize: 8.5,
                                      fontWeight: FontWeight.bold,
                                      color: Colors.white,
                                    ),
                                  ),
                                ),
                              ],
                              if (isSimMode && conn.isSend) ...[
                                const SizedBox(width: 6),
                                Icon(
                                  Icons.play_circle_fill_rounded,
                                  size: 18,
                                  color: chColor,
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                    ),
                  );
                }).toList(),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
