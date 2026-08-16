import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../core/constants/cube_constants.dart';
import '../../../../core/utils/circuit_group_utils.dart';
import '../../../../models/part_item.dart';
import '../../../../models/simulation_state.dart';
import '../../../../providers/connect_provider.dart';
import '../../../../providers/simulation_controller.dart';
import '../../parts/part_edit_sheet.dart';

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

    Color borderColor = isDark
        ? const Color(0xFF3F4248)
        : const Color(0xFFCBD5E1);
    if (isHighlighted) {
      borderColor = Colors.amber;
    } else if (isPoweredOn) {
      borderColor = const Color(0xFF3B82F6);
    }

    final cardBg = !isEnabled
        ? (isDark ? const Color(0xFF1E2024) : const Color(0xFFE2E8F0))
        : (isDark ? const Color(0xFF2B2D31) : Colors.white);

    final tagText = part.tag.trim().isNotEmpty ? part.tag.trim() : 'なし';

    return Directionality(
      textDirection: TextDirection.ltr,
      child: Material(
        color: Colors.transparent,
        child: Container(
          width: SimNodeMetrics.nodeWidth,
          padding: const EdgeInsets.all(SimNodeMetrics.padding),
          decoration: BoxDecoration(
            color: cardBg,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: borderColor,
              width: isHighlighted ? 2.5 : 1.5,
            ),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: isDark ? 0.35 : 0.08),
                blurRadius: 8,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (part.cubeType == CubeType.buttonOrSwitch) ...[
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: isPoweredOn
                            ? const Color(0xFF10B981)
                            : (isDark ? const Color(0xFF3B4048) : const Color(0xFFE2E8F0)),
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        isPoweredOn ? '[状態: ON]' : '[状態: OFF]',
                        style: TextStyle(
                          inherit: false,
                          fontSize: 10,
                          fontWeight: FontWeight.bold,
                          color: isPoweredOn
                              ? Colors.white
                              : (isDark ? const Color(0xFFE2E8F0) : const Color(0xFF475569)),
                        ),
                      ),
                    ),
                    const Spacer(),
                    if (!isEnabled)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: const Color(0xFFEF4444),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: const Text(
                          '無効',
                          style: TextStyle(
                            inherit: false,
                            fontSize: 10,
                            color: Colors.white,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    if (!isVisible)
                      const Padding(
                        padding: EdgeInsets.only(left: 4),
                        child: Icon(Icons.visibility_off, size: 14, color: Colors.grey),
                      ),
                  ],
                ),
                const SizedBox(height: 4),
              ],
              Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  Expanded(
                    child: Container(
                      height: SimNodeMetrics.titleHeight,
                      alignment: Alignment.centerLeft,
                      child: Text(
                        part.partName,
                        style: TextStyle(
                          inherit: false,
                          fontWeight: FontWeight.w800,
                          fontSize: 15,
                          color: isEnabled
                              ? (isDark ? Colors.white : const Color(0xFF0F172A))
                              : (isDark ? const Color(0xFF64748B) : const Color(0xFF94A3B8)),
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ),
                  InkWell(
                    borderRadius: BorderRadius.circular(4),
                    onTap: () => PartEditSheet.show(context, part: part),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: isDark ? const Color(0xFF3B4048) : const Color(0xFFE2E8F0),
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        '編集',
                        style: TextStyle(
                          inherit: false,
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                          color: isDark ? const Color(0xFF93C5FD) : const Color(0xFF2563EB),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 4),
                  InkWell(
                    borderRadius: BorderRadius.circular(4),
                    onTap: () {
                      context.read<ConnectProvider>().duplicatePart(part);
                    },
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: isDark ? const Color(0xFF3B4048) : const Color(0xFFE2E8F0),
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        '複製',
                        style: TextStyle(
                          inherit: false,
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                          color: isDark ? const Color(0xFF93C5FD) : const Color(0xFF2563EB),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: SimNodeMetrics.barSpacing),
              Container(
                width: 44,
                height: SimNodeMetrics.barHeight,
                decoration: BoxDecoration(
                  color: const Color(0xFF3B82F6),
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              const SizedBox(height: SimNodeMetrics.subInfoSpacing),
              Container(
                height: SimNodeMetrics.subInfoHeight,
                alignment: Alignment.centerLeft,
                child: Text(
                  'キューブ: ${part.cubeType} / タグ: $tagText',
                  style: TextStyle(
                    inherit: false,
                    fontSize: 10.5,
                    fontWeight: FontWeight.w500,
                    color: isDark ? const Color(0xFF94A3B8) : const Color(0xFF64748B),
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              if (part.cubeType == CubeType.counter) ...[
                Container(
                  height: SimNodeMetrics.paramRowHeight,
                  alignment: Alignment.centerLeft,
                  child: Text(
                    'カウント: $count / ${part.targetCount}',
                    style: TextStyle(
                      inherit: false,
                      fontSize: 11,
                      fontWeight: FontWeight.bold,
                      color: count >= part.targetCount
                          ? const Color(0xFF10B981)
                          : (isDark ? const Color(0xFFCBD5E1) : const Color(0xFF475569)),
                    ),
                  ),
                ),
              ],
              if (part.cubeType.startsWith('タイマー')) ...[
                Container(
                  height: SimNodeMetrics.paramRowHeight,
                  alignment: Alignment.centerLeft,
                  child: Row(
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
                          inherit: false,
                          fontSize: 11,
                          fontWeight: FontWeight.bold,
                          color: isTimerRunning
                              ? const Color(0xFF3B82F6)
                              : (isDark ? const Color(0xFFCBD5E1) : const Color(0xFF475569)),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              if (part.cubeType == CubeType.delay && isDelayPending) ...[
                Container(
                  height: SimNodeMetrics.paramRowHeight,
                  alignment: Alignment.centerLeft,
                  child: Row(
                    children: [
                      const SizedBox(
                        width: 10,
                        height: 10,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      ),
                      const SizedBox(width: 6),
                      Text(
                        '遅延中 (${part.delaySeconds}秒)',
                        style: const TextStyle(
                          inherit: false,
                          fontSize: 10,
                          color: Color(0xFFF59E0B),
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              if (msg.isNotEmpty) ...[
                Container(
                  height: SimNodeMetrics.paramRowHeight,
                  alignment: Alignment.centerLeft,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                    decoration: BoxDecoration(
                      color: Colors.amber.withValues(alpha: 0.2),
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: Text(
                      msg,
                      style: const TextStyle(
                        inherit: false,
                        fontSize: 10,
                        fontWeight: FontWeight.bold,
                        color: Colors.amber,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              ],
              const SizedBox(height: SimNodeMetrics.connectsTopMargin),
              ...part.connects.map((conn) {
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

                final shortLabel = conn.shortTypeLabel.isNotEmpty
                    ? conn.shortTypeLabel
                    : (conn.isSend ? '送信' : '受信');
                final labelText = conn.label.trim().isNotEmpty
                    ? '[$shortLabel] ${conn.label.trim()}'
                    : '[$shortLabel]';

                return Container(
                  height: SimNodeMetrics.connectRowHeight,
                  margin: const EdgeInsets.only(
                      bottom: SimNodeMetrics.connectRowMargin),
                  decoration: BoxDecoration(
                    color: isDark
                        ? const Color(0xFF313338)
                        : const Color(0xFFF1F5F9),
                    borderRadius: BorderRadius.circular(6),
                    border: Border(
                      left: BorderSide(color: chColor, width: 4.5),
                      top: BorderSide(
                        color: isDark
                            ? const Color(0xFF3F4248)
                            : const Color(0xFFCBD5E1),
                        width: 1.0,
                      ),
                      right: BorderSide(
                        color: isDark
                            ? const Color(0xFF3F4248)
                            : const Color(0xFFCBD5E1),
                        width: 1.0,
                      ),
                      bottom: BorderSide(
                        color: isDark
                            ? const Color(0xFF3F4248)
                            : const Color(0xFFCBD5E1),
                        width: 1.0,
                      ),
                    ),
                  ),
                  child: Material(
                    color: Colors.transparent,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(6),
                      onTap: onConnectTap,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        child: Row(
                          children: [
                            Container(
                              margin: const EdgeInsets.only(left: 2, right: 6),
                              width: 7,
                              height: 7,
                              decoration: BoxDecoration(
                                color: isDark
                                    ? const Color(0xFF9CA3AF)
                                    : const Color(0xFF6B7280),
                                shape: BoxShape.circle,
                              ),
                            ),
                            Expanded(
                              child: Text(
                                labelText,
                                style: TextStyle(
                                  inherit: false,
                                  color: isDark
                                      ? Colors.white
                                      : const Color(0xFF0F172A),
                                  fontSize: 12.0,
                                  fontWeight: FontWeight.bold,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            const SizedBox(width: 4),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 6, vertical: 2),
                              decoration: BoxDecoration(
                                color: const Color(0xFF1E293B),
                                borderRadius: BorderRadius.circular(4),
                                border: Border.all(
                                  color: chColor.withValues(alpha: 0.6),
                                  width: 1.0,
                                ),
                              ),
                              child: Text(
                                'ID: ${conn.formattedChannel}',
                                style: const TextStyle(
                                  inherit: false,
                                  color: Colors.white,
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w900,
                                  letterSpacing: 0.3,
                                ),
                              ),
                            ),
                            if (isRxSatisfied) ...[
                              const SizedBox(width: 4),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 4, vertical: 2),
                                decoration: BoxDecoration(
                                  color: const Color(0xFF10B981),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: const Text(
                                  '受信済',
                                  style: TextStyle(
                                    inherit: false,
                                    color: Colors.white,
                                    fontSize: 8.5,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ),
                            ],
                            if (isSimMode && conn.isSend) ...[
                              const SizedBox(width: 4),
                              Icon(
                                Icons.play_circle_fill_rounded,
                                size: 16,
                                color: chColor,
                              ),
                            ],
                            Container(
                              margin: const EdgeInsets.only(left: 6, right: 2),
                              width: 7,
                              height: 7,
                              decoration: BoxDecoration(
                                color: isDark
                                    ? const Color(0xFF9CA3AF)
                                    : const Color(0xFF6B7280),
                                shape: BoxShape.circle,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                );
              }),
            ],
          ),
        ),
      ),
    );
  }
}
