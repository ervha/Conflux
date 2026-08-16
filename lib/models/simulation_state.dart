class NodeSimulationState {
  final String partId;
  bool isEnabled;
  bool isVisible;
  bool isTouchable;
  bool isAccessible;
  bool isPoweredOn;
  int currentCount;
  int currentTimerSeconds;
  bool isTimerRunning;
  bool isDelayPending;
  double delayProgress;
  bool isLogicCondition1Met;
  bool isLogicCondition2Met;
  Set<int> receivedChannels;
  bool hasSentOnce;
  String currentDisplayMessage;
  DateTime? lastTriggeredTime;
  bool isHighlighted;

  NodeSimulationState({
    required this.partId,
    this.isEnabled = true,
    this.isVisible = true,
    this.isTouchable = true,
    this.isAccessible = true,
    this.isPoweredOn = false,
    this.currentCount = 0,
    this.currentTimerSeconds = 0,
    this.isTimerRunning = false,
    this.isDelayPending = false,
    this.delayProgress = 0.0,
    this.isLogicCondition1Met = false,
    this.isLogicCondition2Met = false,
    Set<int>? receivedChannels,
    this.hasSentOnce = false,
    this.currentDisplayMessage = '',
    this.lastTriggeredTime,
    this.isHighlighted = false,
  }) : receivedChannels = receivedChannels ?? {};

  void reset({
    required bool initialDisabled,
    required bool defaultVisible,
    required bool defaultTouchable,
    required bool defaultAccessible,
    required int defaultTimerSeconds,
  }) {
    isEnabled = !initialDisabled;
    isVisible = defaultVisible;
    isTouchable = defaultTouchable;
    isAccessible = defaultAccessible;
    isPoweredOn = false;
    currentCount = 0;
    currentTimerSeconds = defaultTimerSeconds;
    isTimerRunning = false;
    isDelayPending = false;
    delayProgress = 0.0;
    isLogicCondition1Met = false;
    isLogicCondition2Met = false;
    receivedChannels.clear();
    hasSentOnce = false;
    currentDisplayMessage = '';
    lastTriggeredTime = null;
    isHighlighted = false;
  }
}

class SimulationSignalEvent {
  final String id;
  final int channelNumber;
  final String fromPartId;
  final String? toPartId;
  final String signalType;
  final String actionLabel;
  final DateTime timestamp;

  SimulationSignalEvent({
    required this.id,
    required this.channelNumber,
    required this.fromPartId,
    this.toPartId,
    required this.signalType,
    required this.actionLabel,
    DateTime? timestamp,
  }) : timestamp = timestamp ?? DateTime.now();

  String get formattedChannel => channelNumber.toString().padLeft(3, '0');
}
