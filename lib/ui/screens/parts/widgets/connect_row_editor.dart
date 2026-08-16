import 'package:flutter/material.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../core/constants/cube_constants.dart';
import '../../../../models/connect_item.dart';

class ConnectRowEditor extends StatelessWidget {
  final ConnectItem connect;
  final String cubeType;
  final ValueChanged<ConnectItem> onChanged;
  final VoidCallback onRemove;

  const ConnectRowEditor({
    super.key,
    required this.connect,
    required this.cubeType,
    required this.onChanged,
    required this.onRemove,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;
    final chInt = connect.channelInt;
    final chColor = ChannelColors.getColor(chInt);

    final sendOptions = ConnectDefinitions.getSendOptions(cubeType);
    final receiveOptions = ConnectDefinitions.getReceiveOptions(cubeType);

    return Container(
      margin: const EdgeInsets.symmetric(vertical: 4),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: ChannelColors.getLightBackground(chInt, isDark),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: ChannelColors.getBorderColor(chInt, isDark),
        ),
      ),
      child: Column(
        children: [
          Row(
            children: [
              Expanded(
                child: DropdownButtonFormField<String>(
                  initialValue: _isValidType(connect.type, sendOptions, receiveOptions)
                      ? connect.type
                      : sendOptions.first.value,
                  decoration: const InputDecoration(
                    labelText: 'コネクト種別 / 動作',
                    contentPadding:
                        EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  ),
                  isExpanded: true,
                  items: [
                    DropdownMenuItem(
                      enabled: false,
                      value: '__header_send__',
                      child: Text(
                        '■ 送信設定 (Send)',
                        style: TextStyle(
                          color: colorScheme.primary,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                    ...sendOptions.map((opt) => DropdownMenuItem(
                          value: opt.value,
                          child: Text(opt.label),
                        )),
                    DropdownMenuItem(
                      enabled: false,
                      value: '__header_recv__',
                      child: Text(
                        '■ 受信動作 (Receive)',
                        style: TextStyle(
                          color: colorScheme.tertiary,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                    ...receiveOptions.map((opt) => DropdownMenuItem(
                          value: opt.value,
                          child: Text(opt.label),
                        )),
                  ],
                  onChanged: (val) {
                    if (val != null && !val.startsWith('__header')) {
                      onChanged(connect.copyWith(type: val));
                    }
                  },
                ),
              ),
              const SizedBox(width: 8),
              IconButton.filledTonal(
                icon: const Icon(Icons.close, size: 18),
                style: IconButton.styleFrom(
                  foregroundColor: colorScheme.error,
                  backgroundColor: colorScheme.errorContainer,
                ),
                onPressed: onRemove,
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6),
                decoration: BoxDecoration(
                  color: colorScheme.surfaceContainerHigh,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    IconButton(
                      icon: const Icon(Icons.remove, size: 16),
                      visualDensity: VisualDensity.compact,
                      onPressed: chInt > 1
                          ? () {
                              final newCh = (chInt - 1).toString().padLeft(3, '0');
                              onChanged(connect.copyWith(channelNumber: newCh));
                            }
                          : null,
                    ),
                    Container(
                      width: 50,
                      alignment: Alignment.center,
                      child: Text(
                        'CH ${connect.formattedChannel}',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          color: chColor,
                          fontSize: 13,
                        ),
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.add, size: 16),
                      visualDensity: VisualDensity.compact,
                      onPressed: chInt < 999
                          ? () {
                              final newCh = (chInt + 1).toString().padLeft(3, '0');
                              onChanged(connect.copyWith(channelNumber: newCh));
                            }
                          : null,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextFormField(
                  initialValue: connect.label,
                  decoration: const InputDecoration(
                    labelText: 'ラベル (例: ON時, クリア)',
                    hintText: '用途や条件',
                    contentPadding:
                        EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  ),
                  onChanged: (val) {
                    onChanged(connect.copyWith(label: val));
                  },
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  bool _isValidType(
    String type,
    List<ConnectTypeOption> sends,
    List<ConnectTypeOption> recvs,
  ) {
    return sends.any((s) => s.value == type) ||
        recvs.any((r) => r.value == type);
  }
}
