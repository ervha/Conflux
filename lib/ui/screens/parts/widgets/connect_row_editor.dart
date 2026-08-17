import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../../core/constants/channel_colors.dart';
import '../../../../core/constants/cube_constants.dart';
import '../../../../models/connect_item.dart';

class ConnectRowEditor extends StatefulWidget {
  final ConnectItem connect;
  final String cubeType;
  final ValueChanged<ConnectItem> onChanged;
  final VoidCallback onRemove;
  final Widget? dragHandle;
  final VoidCallback? onMoveUp;
  final VoidCallback? onMoveDown;

  const ConnectRowEditor({
    super.key,
    required this.connect,
    required this.cubeType,
    required this.onChanged,
    required this.onRemove,
    this.dragHandle,
    this.onMoveUp,
    this.onMoveDown,
  });

  @override
  State<ConnectRowEditor> createState() => _ConnectRowEditorState();
}

class _ConnectRowEditorState extends State<ConnectRowEditor> {
  late TextEditingController _channelController;
  late FocusNode _channelFocusNode;

  @override
  void initState() {
    super.initState();
    _channelController =
        TextEditingController(text: widget.connect.channelInt.toString());
    _channelFocusNode = FocusNode();
    _channelFocusNode.addListener(_handleChannelFocusChange);
  }

  @override
  void didUpdateWidget(covariant ConnectRowEditor oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.connect.channelNumber != widget.connect.channelNumber) {
      if (!_channelFocusNode.hasFocus) {
        _channelController.text = widget.connect.channelInt.toString();
      }
    }
  }

  @override
  void dispose() {
    _channelFocusNode.removeListener(_handleChannelFocusChange);
    _channelFocusNode.dispose();
    _channelController.dispose();
    super.dispose();
  }

  void _handleChannelFocusChange() {
    if (!_channelFocusNode.hasFocus) {
      _normalizeAndApplyChannel(_channelController.text);
    }
  }

  void _normalizeAndApplyChannel(String text) {
    int val = int.tryParse(text) ?? widget.connect.channelInt;
    if (val < 1) val = 1;
    if (val > 999) val = 999;
    _channelController.text = val.toString();
    final newCh = val.toString().padLeft(3, '0');
    if (newCh != widget.connect.channelNumber) {
      widget.onChanged(widget.connect.copyWith(channelNumber: newCh));
    }
  }

  void _stepChannel(int delta) {
    int current = widget.connect.channelInt;
    int next = current + delta;
    if (next < 1) next = 1;
    if (next > 999) next = 999;
    _channelController.text = next.toString();
    widget.onChanged(
        widget.connect.copyWith(channelNumber: next.toString().padLeft(3, '0')));
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;
    final chInt = widget.connect.channelInt;
    final chColor = ChannelColors.getColor(chInt);

    final sendOptions = ConnectDefinitions.getSendOptions(widget.cubeType);
    final receiveOptions = ConnectDefinitions.getReceiveOptions(widget.cubeType);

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
              if (widget.dragHandle != null) ...[
                widget.dragHandle!,
                const SizedBox(width: 4),
              ],
              Expanded(
                child: DropdownButtonFormField<String>(
                  initialValue: _isValidType(
                          widget.connect.type, sendOptions, receiveOptions)
                      ? widget.connect.type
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
                      widget.onChanged(widget.connect.copyWith(type: val));
                    }
                  },
                ),
              ),
              if (widget.onMoveUp != null || widget.onMoveDown != null) ...[
                const SizedBox(width: 4),
                Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (widget.onMoveUp != null)
                      InkWell(
                        onTap: widget.onMoveUp,
                        borderRadius: BorderRadius.circular(4),
                        child: Icon(Icons.arrow_drop_up, size: 18, color: colorScheme.onSurfaceVariant),
                      ),
                    if (widget.onMoveDown != null)
                      InkWell(
                        onTap: widget.onMoveDown,
                        borderRadius: BorderRadius.circular(4),
                        child: Icon(Icons.arrow_drop_down, size: 18, color: colorScheme.onSurfaceVariant),
                      ),
                  ],
                ),
              ],
              const SizedBox(width: 4),
              IconButton.filledTonal(
                icon: const Icon(Icons.close, size: 18),
                style: IconButton.styleFrom(
                  foregroundColor: colorScheme.error,
                  backgroundColor: colorScheme.errorContainer,
                ),
                onPressed: widget.onRemove,
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
                decoration: BoxDecoration(
                  color: colorScheme.surfaceContainerHigh,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(
                    color: chColor.withValues(alpha: 0.3),
                  ),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    IconButton(
                      icon: const Icon(Icons.remove, size: 16),
                      visualDensity: VisualDensity.compact,
                      onPressed: chInt > 1 ? () => _stepChannel(-1) : null,
                    ),
                    Container(
                      width: 76,
                      alignment: Alignment.center,
                      child: TextFormField(
                        controller: _channelController,
                        focusNode: _channelFocusNode,
                        keyboardType: TextInputType.number,
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          color: chColor,
                          fontSize: 13.5,
                        ),
                        inputFormatters: [
                          FilteringTextInputFormatter.digitsOnly,
                          LengthLimitingTextInputFormatter(3),
                        ],
                        decoration: InputDecoration(
                          isDense: true,
                          prefixText: 'CH ',
                          prefixStyle: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color: chColor.withValues(alpha: 0.8),
                          ),
                          contentPadding: const EdgeInsets.symmetric(
                              horizontal: 2, vertical: 6),
                          border: InputBorder.none,
                        ),
                        onChanged: (val) {
                          final parsed = int.tryParse(val);
                          if (parsed != null && parsed >= 1 && parsed <= 999) {
                            final newCh = parsed.toString().padLeft(3, '0');
                            widget.onChanged(widget.connect
                                .copyWith(channelNumber: newCh));
                          }
                        },
                        onFieldSubmitted: (val) =>
                            _normalizeAndApplyChannel(val),
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.add, size: 16),
                      visualDensity: VisualDensity.compact,
                      onPressed: chInt < 999 ? () => _stepChannel(1) : null,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextFormField(
                  initialValue: widget.connect.label,
                  decoration: const InputDecoration(
                    labelText: 'ラベル (例: ON時, クリア)',
                    hintText: '用途や条件',
                    contentPadding:
                        EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  ),
                  onChanged: (val) {
                    widget.onChanged(widget.connect.copyWith(label: val));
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
