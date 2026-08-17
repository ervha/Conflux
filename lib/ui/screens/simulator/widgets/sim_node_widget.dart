import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../core/constants/cube_constants.dart';
import '../../../../core/utils/sim_node_metrics.dart';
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
    final isDark = theme.brightness == Brightness.dark;

    final isEnabled = simState?.isEnabled ?? !part.initialDisabled;
    final isVisible = simState?.isVisible ?? part.isVisible;
    final isTouchable = simState?.isTouchable ?? part.isTouchable;
    final isAccessible = simState?.isAccessible ?? part.isAccessible;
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

    final channelMatrix = context.watch<ConnectProvider>().getChannelMatrix();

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
            // 1. 上部パラメータバッジ & 無効化状態行
            if (SimNodeMetrics.hasTopBadges(part)) ...[
              SizedBox(
                height: SimNodeMetrics.topBadgesHeight,
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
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
                              color:
                                  isTimerRunning ? Colors.white : textMainColor,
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
                              color:
                                  isDelayPending ? Colors.white : textMainColor,
                            ),
                          ),
                        ),
                      ],
                      if (part.cubeType == CubeType.logicAnd) ...[
                        const SizedBox(width: 4),
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: (simState?.isLogicCondition1Met ?? false)
                                ? const Color(0xFF10B981)
                                : (isDark
                                    ? const Color(0xFF3B4048)
                                    : const Color(0xFFE2E8F0)),
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: Text(
                            (simState?.isLogicCondition1Met ?? false)
                                ? '[条件1: 受信済]'
                                : '[条件1: 未受信]',
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.bold,
                              color: (simState?.isLogicCondition1Met ?? false)
                                  ? Colors.white
                                  : textMainColor,
                            ),
                          ),
                        ),
                        const SizedBox(width: 4),
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: (simState?.isLogicCondition2Met ?? false)
                                ? const Color(0xFF10B981)
                                : (isDark
                                    ? const Color(0xFF3B4048)
                                    : const Color(0xFFE2E8F0)),
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: Text(
                            (simState?.isLogicCondition2Met ?? false)
                                ? '[条件2: 受信済]'
                                : '[条件2: 未受信]',
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.bold,
                              color: (simState?.isLogicCondition2Met ?? false)
                                  ? Colors.white
                                  : textMainColor,
                            ),
                          ),
                        ),
                        if ((simState?.isLogicCondition1Met ?? false) &&
                            (simState?.isLogicCondition2Met ?? false)) ...[
                          const SizedBox(width: 4),
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 6, vertical: 2),
                            decoration: BoxDecoration(
                              color: const Color(0xFF3B82F6),
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: const Text(
                              '[達成]',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.bold,
                                color: Colors.white,
                              ),
                            ),
                          ),
                        ],
                      ],
                      if (!isEnabled) ...[
                        const SizedBox(width: 4),
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: const Color(0xFFEF4444),
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: const Text(
                            '[送受信: 無効]',
                            style: TextStyle(
                              fontSize: 10,
                              color: Colors.white,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      ],
                      if (!isVisible) ...[
                        const SizedBox(width: 4),
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: const Color(0xFFF59E0B),
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: const Text(
                            '[表示: OFF]',
                            style: TextStyle(
                              fontSize: 10,
                              color: Colors.white,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      ],
                      if (!isTouchable) ...[
                        const SizedBox(width: 4),
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: const Color(0xFF8B5CF6),
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: const Text(
                            '[接触: OFF]',
                            style: TextStyle(
                              fontSize: 10,
                              color: Colors.white,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      ],
                      if (!isAccessible) ...[
                        const SizedBox(width: 4),
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: const Color(0xFF06B6D4),
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: const Text(
                            '[アクセス: OFF]',
                            style: TextStyle(
                              fontSize: 10,
                              color: Colors.white,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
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
              height: SimNodeMetrics.barHeight,
              decoration: BoxDecoration(
                color: const Color(0xFF3B82F6),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            const SizedBox(height: SimNodeMetrics.barBottomMargin),

            // 4. サブ情報行（タグ | タイプ）
            SizedBox(
              height: SimNodeMetrics.subInfoHeight,
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      'タグ: $tagText',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w500,
                        color: textSubColor,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  Text(
                    part.cubeType,
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w500,
                      color: isDark
                          ? const Color(0xFF94A3B8)
                          : const Color(0xFF64748B),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: SimNodeMetrics.subInfoBottomMargin),

            // 5. コネクト行リスト（高さ 42px ピル型行）
            ...part.connects.map((conn) {
              final chInt = conn.channelInt;
              final chColor = ChannelColors.getColor(chInt);
              final isFocused =
                  context.watch<ConnectProvider>().focusedChannel == chInt;
              final isRxSatisfied =
                  !conn.isSend && receivedChannels.contains(chInt);

              Color bg = isDark
                  ? const Color(0xFF1E2024)
                  : const Color(0xFFF1F5F9);
              Color borderCol = isDark
                  ? const Color(0xFF33363D)
                  : const Color(0xFFE2E8F0);

              if (isFocused) {
                borderCol = chColor;
                bg = chColor.withValues(alpha: isDark ? 0.25 : 0.12);
              }

              VoidCallback? onConnectTap;
              if (isSimMode) {
                onConnectTap = () {
                  if (conn.isSend) {
                    context
                        .read<SimulationController>()
                        .triggerPartChannelSend(part, conn);
                  } else {
                    context
                        .read<SimulationController>()
                        .triggerPartChannelReceive(part, conn);
                  }
                };
              } else {
                onConnectTap = () {
                  context.read<ConnectProvider>().setFocusedChannel(chInt);
                };
              }

              final chInfo = channelMatrix[chInt];
              final bool isSendUnconnected = conn.isSend && (chInt <= 0 || chInfo == null || chInfo.receivers.isEmpty);
              final bool isRecvUnconnected = !conn.isSend && (chInt <= 0 || chInfo == null || chInfo.senders.isEmpty);

              final leftDotColor = conn.isSend
                  ? (isDark ? const Color(0xFF4B5563) : const Color(0xFFD1D5DB))
                  : (isRecvUnconnected ? const Color(0xFFEF4444) : chColor);

              final rightDotColor = !conn.isSend
                  ? (isDark ? const Color(0xFF4B5563) : const Color(0xFFD1D5DB))
                  : (isSendUnconnected ? const Color(0xFFEF4444) : chColor);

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
                  color: bg,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: borderCol, width: 1.0),
                ),
                child: GestureDetector(
                  onTap: onConnectTap,
                  behavior: HitTestBehavior.opaque,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                        horizontal: SimNodeMetrics.connectRowPaddingH),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.center,
                      children: [
                        // 左端アンカー点（● 直径 8.0px - 受信端子）
                        Tooltip(
                          message: isRecvUnconnected
                              ? '未接続: 送信元パーツがありません'
                              : (!conn.isSend ? '受信端子 (接続済み)' : ''),
                          child: Container(
                            width: SimNodeMetrics.anchorDiameter,
                            height: SimNodeMetrics.anchorDiameter,
                            decoration: BoxDecoration(
                              color: leftDotColor,
                              shape: BoxShape.circle,
                              border: isRecvUnconnected
                                  ? Border.all(color: const Color(0xFFFF8A80), width: 1.5)
                                  : null,
                              boxShadow: isRecvUnconnected
                                  ? [
                                      BoxShadow(
                                        color: const Color(0xFFEF4444).withValues(alpha: 0.6),
                                        blurRadius: 4,
                                        spreadRadius: 1,
                                      ),
                                    ]
                                  : null,
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),

                        // 送信・受信アイコン
                        Icon(
                          conn.isSend
                              ? Icons.arrow_upward_rounded
                              : Icons.arrow_downward_rounded,
                          size: 14,
                          color: (conn.isSend ? isSendUnconnected : isRecvUnconnected)
                              ? const Color(0xFFEF4444)
                              : chColor,
                        ),
                        const SizedBox(width: 4),

                        // CH 001 バッジ（鮮明な塗りつぶしバッジ）
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 5, vertical: 2),
                          decoration: BoxDecoration(
                            color: (conn.isSend ? isSendUnconnected : isRecvUnconnected)
                                ? const Color(0xFFEF4444)
                                : chColor,
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              if (conn.type == ConnectDefinitions.resetReceived ||
                                  conn.type == ConnectDefinitions.timerReset ||
                                  conn.type == ConnectDefinitions.resetCount ||
                                  conn.type.contains('reset') ||
                                  conn.label.contains('リセット')) ...[
                                const Icon(
                                  Icons.sensors_rounded,
                                  size: 10,
                                  color: Colors.white,
                                ),
                                const SizedBox(width: 2),
                              ],
                              Text(
                                'CH ${conn.formattedChannel}',
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w900,
                                  letterSpacing: 0.2,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 6),

                        // 動作詳細・ラベルテキスト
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
                                fontSize: 9.0,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                        ],
                        const SizedBox(width: 6),

                        // 右端アンカー点（● 直径 8.0px - 送信端子）
                        Tooltip(
                          message: isSendUnconnected
                              ? '未接続: 受信パーツがありません'
                              : (conn.isSend ? '送信端子 (接続済み)' : ''),
                          child: Container(
                            width: SimNodeMetrics.anchorDiameter,
                            height: SimNodeMetrics.anchorDiameter,
                            decoration: BoxDecoration(
                              color: rightDotColor,
                              shape: BoxShape.circle,
                              border: isSendUnconnected
                                  ? Border.all(color: const Color(0xFFFF8A80), width: 1.5)
                                  : null,
                              boxShadow: isSendUnconnected
                                  ? [
                                      BoxShadow(
                                        color: const Color(0xFFEF4444).withValues(alpha: 0.6),
                                        blurRadius: 4,
                                        spreadRadius: 1,
                                      ),
                                    ]
                                  : null,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            }),

            // 6. 説明文
            if (part.description.trim().isNotEmpty) ...[
              const SizedBox(height: SimNodeMetrics.descTopMargin),
              SizedBox(
                height: SimNodeMetrics.descHeight,
                child: Text(
                  part.description.trim(),
                  style: TextStyle(
                    fontSize: 10.5,
                    fontStyle: FontStyle.italic,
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
