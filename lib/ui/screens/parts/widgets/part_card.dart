import 'package:flutter/material.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../core/constants/cube_constants.dart';
import '../../../../models/part_item.dart';
import 'ngs_ingame_view_sheet.dart';

class PartCard extends StatefulWidget {
  final PartItem part;
  final int index;
  final VoidCallback onEdit;
  final VoidCallback onDuplicate;
  final VoidCallback onDelete;

  const PartCard({
    super.key,
    required this.part,
    this.index = 0,
    required this.onEdit,
    required this.onDuplicate,
    required this.onDelete,
  });

  @override
  State<PartCard> createState() => _PartCardState();
}

class _PartCardState extends State<PartCard> {
  bool _isExpanded = false;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;
    final part = widget.part;

    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      clipBehavior: Clip.antiAlias,
      elevation: _isExpanded ? 3 : 1,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(
          color: _isExpanded
              ? colorScheme.primary.withValues(alpha: 0.5)
              : colorScheme.outlineVariant.withValues(alpha: 0.4),
          width: _isExpanded ? 1.5 : 1.0,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // ヘッダー行（常に表示・タップで展開/折りたたみ）
          InkWell(
            onTap: () {
              setState(() {
                _isExpanded = !_isExpanded;
              });
            },
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 8, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 8, vertical: 4),
                        decoration: BoxDecoration(
                          color: _getCubeBadgeColor(part.cubeType, colorScheme),
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(
                          part.cubeType,
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color: _getCubeBadgeTextColor(
                                part.cubeType, colorScheme),
                          ),
                        ),
                      ),
                      if (part.initialDisabled) ...[
                        const SizedBox(width: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: colorScheme.errorContainer,
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: Text(
                            '初期無効',
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.bold,
                              color: colorScheme.onErrorContainer,
                            ),
                          ),
                        ),
                      ],
                      const Spacer(),
                      IconButton(
                        icon: Icon(
                          _isExpanded
                              ? Icons.keyboard_arrow_up_rounded
                              : Icons.keyboard_arrow_down_rounded,
                          color: colorScheme.onSurfaceVariant,
                        ),
                        tooltip: _isExpanded ? '折りたたむ' : '詳細を展開',
                        onPressed: () {
                          setState(() {
                            _isExpanded = !_isExpanded;
                          });
                        },
                      ),
                      PopupMenuButton<String>(
                        icon: Icon(Icons.more_vert,
                            size: 20, color: colorScheme.onSurfaceVariant),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                        onSelected: (val) {
                          if (val == 'ingame') NgsInGameViewSheet.show(context, initialIndex: widget.index);
                          if (val == 'edit') widget.onEdit();
                          if (val == 'duplicate') widget.onDuplicate();
                          if (val == 'delete') widget.onDelete();
                        },
                        itemBuilder: (ctx) => [
                          const PopupMenuItem(
                            value: 'ingame',
                            child: Row(
                              children: [
                                Icon(Icons.gamepad_outlined, size: 18, color: Color(0xFF58A6FF)),
                                SizedBox(width: 8),
                                Text('ゲーム内設定UIで表示'),
                              ],
                            ),
                          ),
                          const PopupMenuItem(
                            value: 'edit',
                            child: Row(
                              children: [
                                Icon(Icons.edit_outlined, size: 18),
                                SizedBox(width: 8),
                                Text('編集'),
                              ],
                            ),
                          ),
                          const PopupMenuItem(
                            value: 'duplicate',
                            child: Row(
                              children: [
                                Icon(Icons.copy_outlined, size: 18),
                                SizedBox(width: 8),
                                Text('複製'),
                              ],
                            ),
                          ),
                          PopupMenuItem(
                            value: 'delete',
                            child: Row(
                              children: [
                                Icon(Icons.delete_outline,
                                    size: 18, color: colorScheme.error),
                                const SizedBox(width: 8),
                                Text('削除',
                                    style: TextStyle(color: colorScheme.error)),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    part.partName,
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w800,
                      fontSize: 16,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  if (part.tag.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      'タグ: ${part.tag}',
                      style: TextStyle(
                        fontSize: 11.5,
                        color: colorScheme.onSurfaceVariant,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ],
                  // 折りたたみ時のサマリーチップ一覧
                  if (!_isExpanded && part.connects.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: part.connects.map((conn) {
                        final chNum = conn.channelInt;
                        final chColor = ChannelColors.getColor(chNum);

                        return Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 3),
                          decoration: BoxDecoration(
                            color: chColor.withValues(alpha: isDark ? 0.25 : 0.12),
                            borderRadius: BorderRadius.circular(6),
                            border: Border.all(
                              color: chColor.withValues(alpha: 0.5),
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                conn.isSend
                                    ? Icons.arrow_upward_rounded
                                    : Icons.arrow_downward_rounded,
                                size: 12,
                                color: chColor,
                              ),
                              const SizedBox(width: 3),
                              Text(
                                'CH ${conn.formattedChannel}',
                                style: TextStyle(
                                  fontSize: 11,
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
                ],
              ),
            ),
          ),

          // 展開時の詳細リスト
          if (_isExpanded) ...[
            const Divider(height: 1),
            Container(
              color: isDark
                  ? Colors.black.withValues(alpha: 0.15)
                  : colorScheme.surfaceContainerLowest,
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // コネクト詳細一覧
                  Text(
                    '接続チャンネル & 動作設定 (${part.connects.length}件)',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.bold,
                      color: colorScheme.primary,
                    ),
                  ),
                  const SizedBox(height: 8),
                  if (part.connects.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: Text(
                        '設定されたコネクトはありません',
                        style: TextStyle(
                          fontSize: 12,
                          color: colorScheme.onSurfaceVariant,
                        ),
                      ),
                    )
                  else
                    ...part.connects.map((conn) {
                      final chNum = conn.channelInt;
                      final chColor = ChannelColors.getColor(chNum);
                      final fullLabel = ConnectDefinitions.getLabel(conn.type);

                      return Container(
                        margin: const EdgeInsets.only(bottom: 6),
                        padding: const EdgeInsets.symmetric(
                            horizontal: 10, vertical: 8),
                        decoration: BoxDecoration(
                          color: isDark
                              ? const Color(0xFF22252A)
                              : Colors.white,
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(
                            color: colorScheme.outlineVariant
                                .withValues(alpha: 0.5),
                          ),
                        ),
                        child: Row(
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 6, vertical: 2),
                              decoration: BoxDecoration(
                                color: chColor,
                                borderRadius: BorderRadius.circular(4),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    conn.isSend
                                        ? Icons.arrow_upward_rounded
                                        : Icons.arrow_downward_rounded,
                                    size: 13,
                                    color: Colors.white,
                                  ),
                                  const SizedBox(width: 3),
                                  Text(
                                    'CH ${conn.formattedChannel}',
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontSize: 11,
                                      fontWeight: FontWeight.w900,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    fullLabel,
                                    style: const TextStyle(
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                  if (conn.label.trim().isNotEmpty) ...[
                                    const SizedBox(height: 2),
                                    Text(
                                      'メモ: ${conn.label.trim()}',
                                      style: TextStyle(
                                        fontSize: 11,
                                        color: colorScheme.onSurfaceVariant,
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ],
                        ),
                      );
                    }),

                  const SizedBox(height: 10),

                  // パラメータ概要
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      _buildParamChip('表示', part.isVisible ? 'ON' : 'OFF',
                          part.isVisible ? null : colorScheme.error),
                      _buildParamChip('接触', part.isTouchable ? 'ON' : 'OFF',
                          part.isTouchable ? null : colorScheme.error),
                      _buildParamChip('アクセス', part.isAccessible ? 'ON' : 'OFF',
                          part.isAccessible ? null : colorScheme.error),
                      if (part.cubeType == CubeType.delay)
                        _buildParamChip('遅延', '${part.delaySeconds}秒', null),
                      if (part.cubeType == CubeType.counter)
                        _buildParamChip('目標', '${part.targetCount}回', null),
                      if (part.cubeType.startsWith('タイマー'))
                        _buildParamChip('タイマー', '${part.timerSeconds}秒', null),
                    ],
                  ),

                  // 説明文
                  if (part.description.trim().isNotEmpty) ...[
                    const SizedBox(height: 10),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: colorScheme.surfaceContainerHigh,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        part.description.trim(),
                        style: TextStyle(
                          fontSize: 11.5,
                          fontStyle: FontStyle.italic,
                          color: colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ),
                  ],

                  const SizedBox(height: 10),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.end,
                    children: [
                      TextButton.icon(
                        icon: const Icon(Icons.edit_outlined, size: 16),
                        label: const Text('パーツを編集'),
                        onPressed: widget.onEdit,
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildParamChip(String label, String value, Color? customCol) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: customCol?.withValues(alpha: 0.15) ??
            Theme.of(context).colorScheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(
        '$label: $value',
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.bold,
          color: customCol ??
              Theme.of(context).colorScheme.onSurfaceVariant,
        ),
      ),
    );
  }

  Color _getCubeBadgeColor(String cubeType, ColorScheme colorScheme) {
    if (cubeType == CubeType.buttonOrSwitch) {
      return colorScheme.primaryContainer;
    }
    if (cubeType == CubeType.logicAnd || cubeType == CubeType.counter) {
      return colorScheme.secondaryContainer;
    }
    if (cubeType.startsWith('タイマー') || cubeType == CubeType.delay) {
      return colorScheme.tertiaryContainer;
    }
    return colorScheme.surfaceContainerHighest;
  }

  Color _getCubeBadgeTextColor(String cubeType, ColorScheme colorScheme) {
    if (cubeType == CubeType.buttonOrSwitch) {
      return colorScheme.onPrimaryContainer;
    }
    if (cubeType == CubeType.logicAnd || cubeType == CubeType.counter) {
      return colorScheme.onSecondaryContainer;
    }
    if (cubeType.startsWith('タイマー') || cubeType == CubeType.delay) {
      return colorScheme.onTertiaryContainer;
    }
    return colorScheme.onSurfaceVariant;
  }
}
