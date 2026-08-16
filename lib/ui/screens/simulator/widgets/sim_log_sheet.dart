import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../models/simulation_state.dart';

class SimLogSheet extends StatelessWidget {
  final List<SimulationSignalEvent> logs;
  final VoidCallback onClear;

  const SimLogSheet({
    super.key,
    required this.logs,
    required this.onClear,
  });

  static void show(BuildContext context,
      {required List<SimulationSignalEvent> logs,
      required VoidCallback onClear}) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => SimLogSheet(logs: logs, onClear: onClear),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final timeFormat = DateFormat('HH:mm:ss.S');

    return DraggableScrollableSheet(
      initialChildSize: 0.6,
      minChildSize: 0.3,
      maxChildSize: 0.9,
      expand: false,
      builder: (ctx, scrollController) => Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(
          title: const Text('シミュレーションログ'),
          automaticallyImplyLeading: false,
          actions: [
            TextButton(
              onPressed: onClear,
              child: const Text('ログ消去'),
            ),
            IconButton(
              icon: const Icon(Icons.close),
              onPressed: () => Navigator.pop(context),
            ),
          ],
        ),
        body: logs.isEmpty
            ? Center(
                child: Text(
                  'ログはまだありません',
                  style: TextStyle(color: colorScheme.onSurfaceVariant),
                ),
              )
            : ListView.separated(
                controller: scrollController,
                padding: const EdgeInsets.all(16),
                itemCount: logs.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (ctx, index) {
                  final log = logs[logs.length - 1 - index];
                  final chColor = ChannelColors.getColor(log.channelNumber);

                  return Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: chColor.withValues(alpha: 0.2),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            'CH ${log.formattedChannel}',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.bold,
                              color: chColor,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                log.actionLabel,
                                style: theme.textTheme.bodyMedium?.copyWith(
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              Text(
                                timeFormat.format(log.timestamp),
                                style: theme.textTheme.labelSmall?.copyWith(
                                  color: colorScheme.onSurfaceVariant,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
      ),
    );
  }
}
