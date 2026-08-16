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
    final isDark = Theme.of(context).brightness == Brightness.dark;

    final isEnabled = simState?.isEnabled ?? !part.initialDisabled;
    final isVisible = simState?.isVisible ?? part.isVisible;
    final isPoweredOn = simState?.isPoweredOn ?? false;
    final isHighlighted = simState?.isHighlighted ?? false;
    final count = simState?.currentCount ?? 0;
    final timerSec = simState?.currentTimerSeconds ?? part.timerSeconds;
    final isTimerRunning = simState?.isTimerRunning ?? false;
    final isDelayPending = simState?.isDelayPending ?? false;
    final receivedChannels = simState?.receivedChannels ?? {};

    Color borderColor = isDark
        ? const Color(0xFF3F4248)
        : const Color(0xFFCBD5E1);
    if (isHighlighted) {
      borderColor = const Color(0xFFF59E0B);
    } else if (isPoweredOn) {
      borderColor = const Color(0xFF3B82F6);
    }

    final cardBg = !isEnabled
        ? (isDark ? const Color(0xFF1E2024) : const Color(0xFFE2E8F0))
        : (isDark ? const Color(0xFF2B2D31) : Colors.white);

    final tagText = part.tag.trim().isNotEmpty ? part.tag.trim() : 'なし';

    final textMainColor = isDark ? Colors.white : const Color(0xFF0F172A);
    final textSubColor =
        isDark ? const Color(0xFF94A3B8) : const Color(0xFF64748B);
    final anchorColor =
        isDark ? const Color(0xFF9CA3AF) : const Color(0xFF6B7280);

    return GestureDetector(
      onTap: onTap,
      onDoubleTap: onDoubleTap,
      onLongPress: onLongPress,
      child: Container(
        width: SimNodeMetrics.nodeWidth,
        padding: const EdgeInsets.all(SimNodeMetrics.cardPadding),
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
            // 1. 上部パラメータバッジ行（定義されている場合）
            if (SimNodeMetrics.hasTopBadges(part)) ...[
              SizedBox(
                height: SimNodeMetrics.topBadgesHeight,
                child: Row(
                  children: [
                    if (part.cubeType == CubeType.buttonOrSwitch)
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: isPoweredOn
                              ? const Color(0xFF10B981)
                              : (isDark
                                  ? const Color(0xFF3B4048)
                                  : const Color(0xFFE2E8F0)),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          isPoweredOn ? '[状態: ON]' : '[状態: OFF]',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.bold,
                            color: isPoweredOn
                                ? Colors.white
                                : (isDark
                                    ? const Color(0xFFE2E8F0)
                                    : const Color(0xFF475569)),
                          ),
                        ),
                      ),
                    if (part.cubeType == CubeType.counter) ...[
                      const SizedBox(width: 4),
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: count >= part.targetCount
                              ? const Color(0xFF10B981)
                              : (isDark
                                  ? const Color(0xFF3B4048)
                                  : const Color(0xFFE2E8F0)),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          '[$count/${part.targetCount}]',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.bold,
                            color: count >= part.targetCount
                                ? Colors.white
                                : textMainColor,
                          ),
                        ),
                      ),
                    ],
                    if (part.cubeType.startsWith('タイマー')) ...[
                      const SizedBox(width: 4),
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: isTimerRunning
                              ? const Color(0xFF3B82F6)
                              : (isDark
                                  ? const Color(0xFF3B4048)
                                  : const Color(0xFFE2E8F0)),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          '[タイマー: ${timerSec}s]',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.bold,
                            color: isTimerRunning ? Colors.white : textMainColor,
                          ),
                        ),
                      ),
                    ],
                    if (part.cubeType == CubeType.delay) ...[
                      const SizedBox(width: 4),
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: isDelayPending
                              ? const Color(0xFFF59E0B)
                              : (isDark
                                  ? const Color(0xFF3B4048)
                                  : const Color(0xFFE2E8F0)),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          isDelayPending
                              ? '[遅延中: ${part.delaySeconds}s]'
                              : '[遅延: ${part.delaySeconds}s]',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.bold,
                            color: isDelayPending ? Colors.white : textMainColor,
                          ),
                        ),
                      ),
                    ],
                    const Spacer(),
                    if (!isEnabled)
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: const Color(0xFFEF4444),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: const Text(
                          '無効',
                          style: TextStyle(
                            fontSize: 10,
                            color: Colors.white,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    if (!isVisible)
                      const Padding(
                        padding: EdgeInsets.only(left: 4),
                        child: Icon(Icons.visibility_off,
                            size: 14, color: Colors.grey),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: SimNodeMetrics.topBadgesBottomMargin),
            ],

            // 2. タイトル行（パーツ名 + 編集/複製ボタン）
            SizedBox(
              height: SimNodeMetrics.titleHeight,
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  Expanded(
                    child: Text(
                      part.partName,
                      style: TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 15,
                        color: isEnabled
                            ? textMainColor
                            : textSubColor.withValues(alpha: 0.6),
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  GestureDetector(
                    onTap: () => PartEditSheet.show(context, part: part),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: isDark
                            ? const Color(0xFF3B4048)
                            : const Color(0xFFE2E8F0),
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        '編集',
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                          color: isDark
                              ? const Color(0xFF93C5FD)
                              : const Color(0xFF2563EB),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 4),
                  GestureDetector(
                    onTap: () {
                      context.read<ConnectProvider>().duplicatePart(part);
                    },
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: isDark
                            ? const Color(0xFF3B4048)
                            : const Color(0xFFE2E8F0),
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        '複製',
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                          color: isDark
                              ? const Color(0xFF93C5FD)
                              : const Color(0xFF2563EB),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),

            // 3. 青色アクセントバー
            const SizedBox(height: SimNodeMetrics.barTopMargin),
            Container(
              width: 44,
              height: SimNodeMetrics.barHeight,
              decoration: BoxDecoration(
                color: const Color(0xFF3B82F6),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            const SizedBox(height: SimNodeMetrics.barBottomMargin),

            // 4. サブ情報行
            SizedBox(
              height: SimNodeMetrics.subInfoHeight,
              child: Text(
                'キューブ: ${part.cubeType} / タグ: $tagText',
                style: TextStyle(
                  fontSize: 10.5,
                  fontWeight: FontWeight.w500,
                  color: textSubColor,
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
            const SizedBox(height: SimNodeMetrics.subInfoBottomMargin),

            // 5. コネクト行リスト
            ...part.connects.asMap().entries.map((entry) {
              final conn = entry.value;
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
                child: GestureDetector(
                  onTap: onConnectTap,
                  behavior: HitTestBehavior.opaque,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                        horizontal: SimNodeMetrics.connectRowPaddingH),
                    child: Row(
                      children: [
                        // 左端アンカー点（● 直径 8.0px）
                        Container(
                          width: SimNodeMetrics.anchorDiameter,
                          height: SimNodeMetrics.anchorDiameter,
                          decoration: BoxDecoration(
                            color: anchorColor,
                            shape: BoxShape.circle,
                          ),
                        ),
                        const SizedBox(width: 6),
                        // コネクトラベル名
                        Expanded(
                          child: Text(
                            labelText,
                            style: TextStyle(
                              color: textMainColor,
                              fontSize: 11.5,
                              fontWeight: FontWeight.bold,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(width: 4),
                        // ID: 〇〇〇 バッジ
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: chColor,
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: Text(
                            'ID: ${conn.formattedChannel}',
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 10.0,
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
                                color: Colors.white,
                                fontSize: 9.5,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                        ],
                        const SizedBox(width: 6),
                        // 右端アンカー点（● 直径 8.0px）
                        Container(
                          width: SimNodeMetrics.anchorDiameter,
                          height: SimNodeMetrics.anchorDiameter,
                          decoration: BoxDecoration(
                            color: anchorColor,
                            shape: BoxShape.circle,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            }),

            // 6. 説明文（存在する場合）
            if (part.description.trim().isNotEmpty) ...[
              const SizedBox(height: SimNodeMetrics.descTopMargin),
              Container(
                height: SimNodeMetrics.descHeight,
                padding:
                    const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: isDark
                      ? const Color(0xFF1E2024)
                      : const Color(0xFFF1F5F9),
                  borderRadius: BorderRadius.circular(4),
                ),
                child: Text(
                  part.description.trim(),
                  style: TextStyle(
                    fontSize: 10.0,
                    color: textSubColor,
                  ),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
