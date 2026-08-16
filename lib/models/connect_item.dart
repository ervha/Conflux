import '../core/constants/cube_constants.dart';

class ConnectItem {
  final String id;
  final String type;
  final String label;
  final String channelNumber;

  ConnectItem({
    required this.id,
    required this.type,
    this.label = '',
    required this.channelNumber,
  });

  bool get isSend => ConnectDefinitions.isSendType(type);
  bool get isReceive => !isSend;

  int get channelInt {
    final parsed = int.tryParse(channelNumber);
    if (parsed == null || parsed < 1) return 1;
    if (parsed > 999) return 999;
    return parsed;
  }

  String get formattedChannel => channelInt.toString().padLeft(3, '0');

  String get typeLabel => ConnectDefinitions.getLabel(type);

  String get shortTypeLabel => ConnectDefinitions.getShortLabel(type);

  String get displayText {
    if (label.trim().isNotEmpty) {
      return '[$shortTypeLabel] $label';
    }
    return '[$shortTypeLabel]';
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'type': type,
      'label': label,
      'channelNumber': formattedChannel,
    };
  }

  factory ConnectItem.fromJson(Map<String, dynamic> json) {
    final rawType = json['type'] ?? json['connect_type'] ?? 'send';
    final rawCh = json['channelNumber'] ??
        json['channel_number'] ??
        json['number'] ??
        '001';
    final parsedCh = int.tryParse(rawCh.toString()) ?? 1;
    final formatted = parsedCh.toString().padLeft(3, '0');

    return ConnectItem(
      id: json['id']?.toString() ?? DateTime.now().microsecondsSinceEpoch.toString(),
      type: rawType.toString(),
      label: json['label']?.toString() ?? '',
      channelNumber: formatted,
    );
  }

  ConnectItem copyWith({
    String? id,
    String? type,
    String? label,
    String? channelNumber,
  }) {
    return ConnectItem(
      id: id ?? this.id,
      type: type ?? this.type,
      label: label ?? this.label,
      channelNumber: channelNumber ?? this.channelNumber,
    );
  }
}
