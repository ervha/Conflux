import 'package:flutter/material.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../core/constants/cube_constants.dart';
import '../../../../models/part_item.dart';

class PartCard extends StatelessWidget {
  final PartItem part;
  final VoidCallback onEdit;
  final VoidCallback onDuplicate;
  final VoidCallback onDelete;

  const PartCard({
    super.key,
    required this.part,
    required this.onEdit,
    required this.onDuplicate,
    required this.onDelete,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;

    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onEdit,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: _getCubeBadgeColor(part.cubeType, colorScheme),
                      borderRadius: BorderRadius.circular(8),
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
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      part.partName,
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.bold,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  PopupMenuButton<String>(
                    icon: Icon(Icons.more_vert,
                        size: 20, color: colorScheme.onSurfaceVariant),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                    onSelected: (val) {
                      if (val == 'edit') onEdit();
                      if (val == 'duplicate') onDuplicate();
                      if (val == 'delete') onDelete();
                    },
                    itemBuilder: (ctx) => [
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
              if (part.connects.isNotEmpty) ...[
                const SizedBox(height: 10),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: part.connects.map((conn) {
                    final chNum = conn.channelInt;
                    final chColor = ChannelColors.getColor(chNum);
                    final bg = ChannelColors.getLightBackground(chNum, isDark);

                    return Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(
                        color: bg,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(
                          color: ChannelColors.getBorderColor(chNum, isDark),
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            conn.isSend
                                ? Icons.arrow_upward_rounded
                                : Icons.arrow_downward_rounded,
                            size: 14,
                            color: chColor,
                          ),
                          const SizedBox(width: 4),
                          Text(
                            'CH ${conn.formattedChannel}',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.bold,
                              color: chColor,
                            ),
                          ),
                          if (conn.label.isNotEmpty) ...[
                            const SizedBox(width: 4),
                            Text(
                              '(${conn.label})',
                              style: TextStyle(
                                fontSize: 11,
                                color: colorScheme.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ],
                      ),
                    );
                  }).toList(),
                ),
              ],
              if (part.tagList.isNotEmpty) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 4,
                  children: part.tagList.map((tag) {
                    return Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: colorScheme.surfaceContainerHighest,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        '#$tag',
                        style: TextStyle(
                          fontSize: 10,
                          color: colorScheme.onSurfaceVariant,
                        ),
                      ),
                    );
                  }).toList(),
                ),
              ],
              if (part.description.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(
                  part.description,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: colorScheme.onSurfaceVariant,
                  ),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Color _getCubeBadgeColor(String cubeType, ColorScheme colorScheme) {
    if (cubeType == CubeType.buttonOrSwitch) {
      return colorScheme.primaryContainer;
    } else if (cubeType == CubeType.logicAnd ||
        cubeType == CubeType.counter ||
        cubeType == CubeType.delay ||
        cubeType == CubeType.random) {
      return colorScheme.tertiaryContainer;
    } else if (cubeType.startsWith('タイマー') || cubeType.startsWith('サウンド')) {
      return colorScheme.secondaryContainer;
    }
    return colorScheme.surfaceContainerHighest;
  }

  Color _getCubeBadgeTextColor(String cubeType, ColorScheme colorScheme) {
    if (cubeType == CubeType.buttonOrSwitch) {
      return colorScheme.onPrimaryContainer;
    } else if (cubeType == CubeType.logicAnd ||
        cubeType == CubeType.counter ||
        cubeType == CubeType.delay ||
        cubeType == CubeType.random) {
      return colorScheme.onTertiaryContainer;
    } else if (cubeType.startsWith('タイマー') || cubeType.startsWith('サウンド')) {
      return colorScheme.onSecondaryContainer;
    }
    return colorScheme.onSurfaceVariant;
  }
}
