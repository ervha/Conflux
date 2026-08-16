import 'connect_item.dart';
import 'part_item.dart';

class ChannelConnection {
  final PartItem part;
  final ConnectItem connect;

  ChannelConnection({
    required this.part,
    required this.connect,
  });
}

class ChannelInfo {
  final int channelNumber;
  final String memo;
  final List<ChannelConnection> senders;
  final List<ChannelConnection> receivers;

  ChannelInfo({
    required this.channelNumber,
    this.memo = '',
    List<ChannelConnection>? senders,
    List<ChannelConnection>? receivers,
  })  : senders = senders ?? [],
        receivers = receivers ?? [];

  String get formattedChannel => channelNumber.toString().padLeft(3, '0');

  bool get hasSenders => senders.isNotEmpty;
  bool get hasReceivers => receivers.isNotEmpty;
  bool get isConnected => hasSenders && hasReceivers;
  bool get isSenderOnly => hasSenders && !hasReceivers;
  bool get isReceiverOnly => !hasSenders && hasReceivers;
  bool get isUnused => !hasSenders && !hasReceivers;
}

enum DiagnosticSeverity {
  error,
  warning,
  info,
}

class DiagnosticItem {
  final DiagnosticSeverity severity;
  final String title;
  final String message;
  final String? partId;
  final int? channelNumber;

  DiagnosticItem({
    required this.severity,
    required this.title,
    required this.message,
    this.partId,
    this.channelNumber,
  });
}
