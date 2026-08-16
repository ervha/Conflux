import 'package:flutter/material.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../core/constants/cube_constants.dart';
import '../../../../models/part_item.dart';
import '../../../../models/simulation_state.dart';

class SimNodeWidget extends StatelessWidget {
  final PartItem part;
  final NodeSimulationState? simState;
  final bool isSimMode;
  final VoidCallback onTap;
  final VoidCallback onDoubleTap;

  const SimNodeWidget({
    super.key,
    required this.part,
    this.simState,
    required this.isSimMode,
    required this.onTap,
    required this.onDoubleTap,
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
    final msg = simState?.currentDisplayMessage ?? '';

    Color borderColor = colorScheme.outlineVariant;
    if (isHighlighted) {
      borderColor = Colors.amber;
    } else if (isPoweredOn) {
      borderColor = colorScheme.primary;
    }

    return GestureDetector(
      onTap: onTap,
      onDoubleTap: onDoubleTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 200),
        width: 170,
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: !isEnabled
              ? (isDark ? Colors.grey[900] : Colors.grey[200])
              : isPoweredOn
                  ? colorScheme.primaryContainer.withValues(alpha: 0.7)
                  : colorScheme.surfaceContainerHigh,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: borderColor,
            width: isHighlighted ? 2.5 : (isPoweredOn ? 2 : 1),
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
                    color: Colors.black.withValues(alpha: 0.08),
                    blurRadius: 4,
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
                      fontSize: 10,
                      fontWeight: FontWeight.bold,
                      color: isEnabled
                          ? colorScheme.primary
                          : colorScheme.onSurfaceVariant.withValues(alpha: 0.5),
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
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
            Wrap(
              spacing: 3,
              runSpacing: 3,
              children: part.connects.map((conn) {
                final chInt = conn.channelInt;
                final chColor = ChannelColors.getColor(chInt);
                return Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
                  decoration: BoxDecoration(
                    color: ChannelColors.getLightBackground(chInt, isDark),
                    borderRadius: BorderRadius.circular(4),
                    border: Border.all(
                      color: ChannelColors.getBorderColor(chInt, isDark),
                    ),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        conn.isSend
                            ? Icons.arrow_upward_rounded
                            : Icons.arrow_downward_rounded,
                        size: 10,
                        color: chColor,
                      ),
                      const SizedBox(width: 2),
                      Text(
                        'CH${conn.formattedChannel}',
                        style: TextStyle(
                          fontSize: 9,
                          fontWeight: FontWeight.bold,
                          color: chColor,
                        ),
                      ),
                    ],
                  ),
                );
              }).toList(),
            ),
          ],
        ),
      ),
    );
  }
}
