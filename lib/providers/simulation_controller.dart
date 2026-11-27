import 'dart:async';
import 'dart:math';
import 'package:flutter/material.dart';
import '../../core/constants/cube_constants.dart';
import '../../models/connect_item.dart';
import '../../models/part_item.dart';
import '../../models/simulation_state.dart';

/// 1回の起点（操作・ディレイ明け・タイマー満了）から、遅延なしで連鎖する信号の伝播。
class _Propagation {
  _Propagation(this.id);

  final int id;

  /// いま処理中の経路上にある受信設定。ここへ戻ってきたら循環とみなす。
  final Set<(String, ConnectItem)> activeReceives = {};

  int receiveCount = 0;
  bool isTruncated = false;
}

class SimulationController extends ChangeNotifier {
  /// 1回の伝播で処理する受信の上限。
  /// 循環がなくても、分岐と合流が多い回路では経路の数が急増するため打ち切る。
  static const int maxEventsPerPropagation = 1000;

  int _lastPropagationId = 0;

  bool _isSimulationMode = false;
  bool get isSimulationMode => _isSimulationMode;

  bool _isPaused = false;
  bool get isPaused => _isPaused;

  double _speedMultiplier = 1.0;
  double get speedMultiplier => _speedMultiplier;

  final Map<String, NodeSimulationState> _nodeStates = {};
  Map<String, NodeSimulationState> get nodeStates => _nodeStates;

  final List<SimulationSignalEvent> _eventLogs = [];
  List<SimulationSignalEvent> get eventLogs => List.unmodifiable(_eventLogs);

  final List<SimulationSnapshot> _historySnapshots = [];
  List<SimulationSnapshot> get historySnapshots => List.unmodifiable(_historySnapshots);

  int _currentHistoryIndex = -1;
  int get currentHistoryIndex => _currentHistoryIndex;

  bool _isTimelineOpen = false;
  bool get isTimelineOpen => _isTimelineOpen;

  Timer? _tickerTimer;
  List<PartItem> _currentParts = [];

  _Propagation _newPropagation() => _Propagation(++_lastPropagationId);

  void toggleTimeline() {
    _isTimelineOpen = !_isTimelineOpen;
    notifyListeners();
  }

  void _recordSnapshot({SimulationSignalEvent? event}) {
    final Map<String, NodeSimulationState> snapshotMap = {};
    for (final entry in _nodeStates.entries) {
      snapshotMap[entry.key] = entry.value.clone();
    }
    if (_historySnapshots.length >= 100) {
      _historySnapshots.removeAt(0);
    }
    final snapshot = SimulationSnapshot(
      stepIndex: _historySnapshots.length,
      triggerEvent: event,
      nodeStates: snapshotMap,
    );
    _historySnapshots.add(snapshot);
    _currentHistoryIndex = _historySnapshots.length - 1;
  }

  void seekHistory(int index) {
    if (index < 0 || index >= _historySnapshots.length) return;
    _currentHistoryIndex = index;
    final targetSnapshot = _historySnapshots[index];
    for (final entry in targetSnapshot.nodeStates.entries) {
      _nodeStates[entry.key] = entry.value.clone();
    }
    notifyListeners();
  }

  void stepBack() {
    if (_currentHistoryIndex > 0) {
      seekHistory(_currentHistoryIndex - 1);
    }
  }

  void stepForward() {
    if (_currentHistoryIndex < _historySnapshots.length - 1) {
      seekHistory(_currentHistoryIndex + 1);
    }
  }

  void togglePause() {
    _isPaused = !_isPaused;
    if (_isPaused) {
      _stopTicker();
    } else {
      if (_isSimulationMode) {
        _startTicker();
      }
    }
    notifyListeners();
  }

  SimulationSignalEvent? get lastSignalEvent =>
      _eventLogs.isNotEmpty ? _eventLogs.last : null;

  void updateParts(List<PartItem> parts) => syncWithParts(parts);

  void stepSignal() {
    if (!_isSimulationMode) {
      toggleSimulationMode();
    }
    if (!_isPaused) {
      _isPaused = true;
      _stopTicker();
    }

    bool progressed = false;
    for (final part in _currentParts) {
      final state = _nodeStates[part.id];
      if (state == null || !state.isEnabled) continue;

      if (state.isDelayPending) {
        state.isDelayPending = false;
        state.delayProgress = 0.0;
        _triggerPartSendConnects(part, _newPropagation(),
            specificType: ConnectDefinitions.sendDelayElapsed);
        progressed = true;
        break;
      }
    }

    if (!progressed) {
      _onTick(0.1);
    }

    notifyListeners();
  }

  void stepTick() => stepSignal();

  void syncWithParts(List<PartItem> parts) {
    _currentParts = parts;
    final validIds = parts.map((p) => p.id).toSet();

    _nodeStates.removeWhere((id, _) => !validIds.contains(id));

    for (final part in parts) {
      final state = _nodeStates[part.id];
      if (state == null) {
        _nodeStates[part.id] = NodeSimulationState(
          partId: part.id,
          isEnabled: !part.initialDisabled,
          isVisible: part.isVisible,
          isTouchable: part.isTouchable,
          isAccessible: part.isAccessible,
          currentTimerSeconds: part.timerSeconds,
        );
      } else if (!_isSimulationMode) {
        state.isEnabled = !part.initialDisabled;
        state.isVisible = part.isVisible;
        state.isTouchable = part.isTouchable;
        state.isAccessible = part.isAccessible;
        state.currentTimerSeconds = part.timerSeconds;
      }
    }
    notifyListeners();
  }

  void toggleSimulationMode() {
    _isSimulationMode = !_isSimulationMode;
    if (_isSimulationMode) {
      resetAllStates();
      _startTicker();
    } else {
      _stopTicker();
      resetAllStates();
    }
    notifyListeners();
  }

  void setSpeedMultiplier(double speed) {
    _speedMultiplier = speed;
    if (_isSimulationMode) {
      _startTicker();
    }
    notifyListeners();
  }

  void resetAllStates() {
    for (final p in _currentParts) {
      final st = _nodeStates[p.id];
      if (st != null) {
        st.reset(
          initialDisabled: p.initialDisabled,
          defaultVisible: p.isVisible,
          defaultTouchable: p.isTouchable,
          defaultAccessible: p.isAccessible,
          defaultTimerSeconds: p.timerSeconds,
        );
      }
    }
    _eventLogs.clear();
    _historySnapshots.clear();
    _recordSnapshot();
    notifyListeners();
  }

  void _startTicker() {
    _tickerTimer?.cancel();
    final intervalMs = (100 / _speedMultiplier).round().clamp(20, 1000);
    _tickerTimer = Timer.periodic(Duration(milliseconds: intervalMs), (timer) {
      _onTick(0.1);
    });
  }

  void _stopTicker() {
    _tickerTimer?.cancel();
    _tickerTimer = null;
  }

  void _onTick(double dt) {
    bool hasChanges = false;

    for (final part in _currentParts) {
      final state = _nodeStates[part.id];
      if (state == null || !state.isEnabled) continue;

      if (state.isDelayPending) {
        state.delayProgress += dt;
        if (state.delayProgress >= part.delaySeconds) {
          state.isDelayPending = false;
          state.delayProgress = 0.0;
          _triggerPartSendConnects(part, _newPropagation(),
              specificType: ConnectDefinitions.sendDelayElapsed);
          hasChanges = true;
        } else {
          hasChanges = true;
        }
      }

      if (state.isTimerRunning) {
        if (part.cubeType == CubeType.timerB) {
          if (state.currentTimerSeconds > 0) {
            state.currentTimerSeconds--;
            if (state.currentTimerSeconds <= 0) {
              state.isTimerRunning = false;
              _triggerPartSendConnects(part, _newPropagation(),
                  specificType: ConnectDefinitions.sendTimerExpire);
            }
            hasChanges = true;
          }
        } else if (part.cubeType == CubeType.timerA) {
          if (state.currentTimerSeconds < part.timerSeconds) {
            state.currentTimerSeconds++;
            if (state.currentTimerSeconds >= part.timerSeconds) {
              state.isTimerRunning = false;
              _triggerPartSendConnects(part, _newPropagation(),
                  specificType: ConnectDefinitions.sendTimerExpire);
            }
            hasChanges = true;
          }
        }
      }
    }

    if (hasChanges) {
      notifyListeners();
    }
  }

  void userTriggerPart(PartItem part) {
    if (!_isSimulationMode) return;
    final state = _nodeStates[part.id];
    if (state == null || !state.isEnabled) return;

    if (part.cubeType == CubeType.buttonOrSwitch) {
      state.isPoweredOn = !state.isPoweredOn;
      final sendType = state.isPoweredOn
          ? ConnectDefinitions.sendOn
          : ConnectDefinitions.sendOff;
      _triggerPartSendConnects(part, _newPropagation(), specificType: sendType);
    } else if (part.cubeType == CubeType.touchArea ||
        part.cubeType == CubeType.actionArea ||
        part.cubeType == CubeType.decoyMessage ||
        part.cubeType == CubeType.teleporter ||
        part.cubeType == CubeType.floatingMine) {
      _triggerPartSendConnects(part, _newPropagation(),
          specificType: ConnectDefinitions.sendActionInteract);
    } else {
      _triggerPartSendConnects(part, _newPropagation());
    }

    state.isHighlighted = true;
    state.lastTriggeredTime = DateTime.now();
    notifyListeners();

    final highlightDuration = (300 / _speedMultiplier).round().clamp(100, 600);
    Future.delayed(Duration(milliseconds: highlightDuration), () {
      state.isHighlighted = false;
      notifyListeners();
    });
  }

  void triggerPartChannelSend(PartItem part, ConnectItem sendConn) {
    if (!_isSimulationMode) return;
    final state = _nodeStates[part.id];
    if (state == null || !state.isEnabled) return;

    _dispatchSignal(part, sendConn, _newPropagation());

    state.isHighlighted = true;
    state.lastTriggeredTime = DateTime.now();
    notifyListeners();

    final highlightDuration = (300 / _speedMultiplier).round().clamp(100, 600);
    Future.delayed(Duration(milliseconds: highlightDuration), () {
      state.isHighlighted = false;
      notifyListeners();
    });
  }

  void triggerPartChannelReceive(PartItem part, ConnectItem recvConn) {
    if (!_isSimulationMode) return;
    final state = _nodeStates[part.id];
    if (state == null) return;

    if (!state.isEnabled &&
        !ConnectDefinitions.isEnableAction(recvConn.type, recvConn.label)) {
      return;
    }

    _handleReceiveSignal(part, recvConn, part, _newPropagation());
  }

  void _triggerPartSendConnects(
    PartItem senderPart,
    _Propagation propagation, {
    String? specificType,
  }) {
    final state = _nodeStates[senderPart.id];
    if (state != null && !state.isEnabled) return;

    final sends = senderPart.sendConnects;
    if (sends.isEmpty) return;

    if (senderPart.cubeType == CubeType.random && sends.isNotEmpty) {
      final randIndex = Random().nextInt(sends.length);
      final targetConn = sends[randIndex];
      _dispatchSignal(senderPart, targetConn, propagation);
      return;
    }

    if (specificType != null) {
      final matching = sends.where((s) => s.type == specificType).toList();
      if (matching.isNotEmpty) {
        for (final conn in matching) {
          _dispatchSignal(senderPart, conn, propagation);
        }
        return;
      }
      final basicSends =
          sends.where((s) => s.type == ConnectDefinitions.send).toList();
      if (basicSends.isNotEmpty) {
        for (final conn in basicSends) {
          _dispatchSignal(senderPart, conn, propagation);
        }
        return;
      }
      return;
    }

    for (final sendConn in sends) {
      _dispatchSignal(senderPart, sendConn, propagation);
    }
  }

  void _dispatchSignal(
    PartItem senderPart,
    ConnectItem sendConn,
    _Propagation propagation,
  ) {
    // 打ち切り後は送信ログも残さない（打ち切りログが流れないようにする）
    if (propagation.isTruncated) return;

    final senderState = _nodeStates[senderPart.id];
    if (senderState != null && !senderState.isEnabled) return;

    final ch = sendConn.channelInt;

    _addLog(SimulationSignalEvent(
      id: DateTime.now().microsecondsSinceEpoch.toString(),
      channelNumber: ch,
      fromPartId: senderPart.id,
      signalType: sendConn.type,
      actionLabel: '${senderPart.partName} から送信 (${sendConn.typeLabel})',
    ));

    for (final receiverPart in _currentParts) {
      if (receiverPart.id == senderPart.id &&
          senderPart.cubeType != CubeType.commonOther) {
        continue;
      }

      final matchingReceives = receiverPart.receiveConnects
          .where((rc) => rc.channelInt == ch)
          .toList();

      for (final recvConn in matchingReceives) {
        _handleReceiveSignal(receiverPart, recvConn, senderPart, propagation);
      }
    }
  }

  void _handleReceiveSignal(
    PartItem receiverPart,
    ConnectItem recvConn,
    PartItem senderPart,
    _Propagation propagation,
  ) {
    if (propagation.isTruncated) return;

    final state = _nodeStates[receiverPart.id];
    if (state == null) return;

    if (!state.isEnabled &&
        !ConnectDefinitions.isEnableAction(recvConn.type, recvConn.label)) {
      return;
    }

    // 合流（別の経路から同じ受信設定に届く）は通し、経路を一周した再訪だけを止める
    final visitKey = (receiverPart.id, recvConn);
    if (propagation.activeReceives.contains(visitKey)) return;

    if (propagation.receiveCount >= maxEventsPerPropagation) {
      propagation.isTruncated = true;
      _addLog(SimulationSignalEvent(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        channelNumber: recvConn.channelInt,
        fromPartId: senderPart.id,
        signalType: recvConn.type,
        actionLabel:
            '伝播#${propagation.id} を打ち切り: 1回の伝播の受信数が上限 ($maxEventsPerPropagation件) に達しました',
      ));
      return;
    }

    propagation.receiveCount++;
    propagation.activeReceives.add(visitKey);
    try {
      _applyReceiveSignal(
          state, receiverPart, recvConn, senderPart, propagation);
    } finally {
      propagation.activeReceives.remove(visitKey);
    }
  }

  void _applyReceiveSignal(
    NodeSimulationState state,
    PartItem receiverPart,
    ConnectItem recvConn,
    PartItem senderPart,
    _Propagation propagation,
  ) {
    bool isStateChangeOnly = false;

    switch (recvConn.type) {
      case ConnectDefinitions.enable:
        state.isEnabled = true;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: 有効化 (送受信有効)',
        ));
        break;

      case ConnectDefinitions.disable:
        state.isEnabled = false;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: 無効化 (送受信無効)',
        ));
        break;

      case ConnectDefinitions.toggleEnable:
        state.isEnabled = !state.isEnabled;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: 有効/無効切替 (現在: ${state.isEnabled ? '有効' : '無効'})',
        ));
        break;

      case ConnectDefinitions.show:
        state.isVisible = true;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: 表示 (ON)',
        ));
        break;

      case ConnectDefinitions.hide:
        state.isVisible = false;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: 非表示 (OFF)',
        ));
        break;

      case ConnectDefinitions.toggleVisible:
        state.isVisible = !state.isVisible;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: 表示切替 (現在: ${state.isVisible ? '表示' : '非表示'})',
        ));
        break;

      case ConnectDefinitions.enableTouchable:
        state.isTouchable = true;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: 接触有効 (ON)',
        ));
        break;

      case ConnectDefinitions.disableTouchable:
        state.isTouchable = false;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: 接触無効 (OFF)',
        ));
        break;

      case ConnectDefinitions.toggleTouchable:
        state.isTouchable = !state.isTouchable;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: 接触切替 (現在: ${state.isTouchable ? '有効' : '無効'})',
        ));
        break;

      case ConnectDefinitions.enableAccessible:
        state.isAccessible = true;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: アクセス有効 (ON)',
        ));
        break;

      case ConnectDefinitions.disableAccessible:
        state.isAccessible = false;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: アクセス無効 (OFF)',
        ));
        break;

      case ConnectDefinitions.toggleAccessible:
        state.isAccessible = !state.isAccessible;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: アクセス切替 (現在: ${state.isAccessible ? '有効' : '無効'})',
        ));
        break;

      case ConnectDefinitions.turnOn:
        state.isPoweredOn = true;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: スイッチON',
        ));
        break;

      case ConnectDefinitions.turnOff:
        state.isPoweredOn = false;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: スイッチOFF',
        ));
        break;

      case ConnectDefinitions.toggleOnOff:
        state.isPoweredOn = !state.isPoweredOn;
        isStateChangeOnly = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: スイッチ切替 (現在: ${state.isPoweredOn ? 'ON' : 'OFF'})',
        ));
        break;

      default:
        break;
    }

    state.isHighlighted = true;
    notifyListeners();

    final highlightDuration = (350 / _speedMultiplier).round().clamp(100, 600);
    Future.delayed(Duration(milliseconds: highlightDuration), () {
      state.isHighlighted = false;
      notifyListeners();
    });

    if (isStateChangeOnly) {
      return;
    }

    final isLabelReset = recvConn.label.contains('リセット') ||
        recvConn.label.toLowerCase().contains('reset');

    if (receiverPart.cubeType == CubeType.delay) {
      state.isDelayPending = true;
      state.delayProgress = 0.0;
      _addLog(SimulationSignalEvent(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        channelNumber: recvConn.channelInt,
        fromPartId: senderPart.id,
        toPartId: receiverPart.id,
        signalType: recvConn.type,
        actionLabel:
            '${receiverPart.partName}: 遅延開始 (${receiverPart.delaySeconds}秒)',
      ));
    } else if (receiverPart.cubeType == CubeType.counter) {
      if (recvConn.type == ConnectDefinitions.resetCount || isLabelReset) {
        state.currentCount = 0;
        state.hasSentOnce = false;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel:
              '${receiverPart.partName}: カウントリセット (0/${receiverPart.targetCount})',
        ));
      } else {
        state.currentCount++;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel:
              '${receiverPart.partName}: カウント+1 (${state.currentCount}/${receiverPart.targetCount})',
        ));
        if (state.currentCount >= receiverPart.targetCount) {
          if (!state.hasSentOnce) {
            state.hasSentOnce = true;
            _triggerPartSendConnects(receiverPart, propagation,
                specificType: ConnectDefinitions.sendCountReached);
          }
        }
      }
    } else if (receiverPart.cubeType == CubeType.logicAnd) {
      if (recvConn.type == ConnectDefinitions.resetReceived || isLabelReset) {
        state.isLogicCondition1Met = false;
        state.isLogicCondition2Met = false;
        state.receivedChannels.clear();
        state.hasSentOnce = false;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: 受信条件リセット (条件1・2)',
        ));
      } else if (recvConn.type == ConnectDefinitions.receiveCond1) {
        state.isLogicCondition1Met = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: 条件1 受信済み',
        ));

        if (state.isLogicCondition1Met && state.isLogicCondition2Met && !state.hasSentOnce) {
          state.hasSentOnce = true;
          _addLog(SimulationSignalEvent(
            id: DateTime.now().microsecondsSinceEpoch.toString(),
            channelNumber: recvConn.channelInt,
            fromPartId: senderPart.id,
            toPartId: receiverPart.id,
            signalType: ConnectDefinitions.sendLogicSatisfied,
            actionLabel: '${receiverPart.partName}: 条件1・2達成 送信',
          ));
          _triggerPartSendConnects(receiverPart, propagation,
              specificType: ConnectDefinitions.sendLogicSatisfied);
        }
      } else if (recvConn.type == ConnectDefinitions.receiveCond2) {
        state.isLogicCondition2Met = true;
        _addLog(SimulationSignalEvent(
          id: DateTime.now().microsecondsSinceEpoch.toString(),
          channelNumber: recvConn.channelInt,
          fromPartId: senderPart.id,
          toPartId: receiverPart.id,
          signalType: recvConn.type,
          actionLabel: '${receiverPart.partName}: 条件2 受信済み',
        ));

        if (state.isLogicCondition1Met && state.isLogicCondition2Met && !state.hasSentOnce) {
          state.hasSentOnce = true;
          _addLog(SimulationSignalEvent(
            id: DateTime.now().microsecondsSinceEpoch.toString(),
            channelNumber: recvConn.channelInt,
            fromPartId: senderPart.id,
            toPartId: receiverPart.id,
            signalType: ConnectDefinitions.sendLogicSatisfied,
            actionLabel: '${receiverPart.partName}: 条件1・2達成 送信',
          ));
          _triggerPartSendConnects(receiverPart, propagation,
              specificType: ConnectDefinitions.sendLogicSatisfied);
        }
      }
    } else if (receiverPart.cubeType == CubeType.timerA ||
        receiverPart.cubeType == CubeType.timerB) {
      if (recvConn.type == ConnectDefinitions.timerReset || isLabelReset) {
        state.currentTimerSeconds = receiverPart.timerSeconds;
        state.isTimerRunning = false;
      } else if (recvConn.type == ConnectDefinitions.timerStart) {
        state.isTimerRunning = true;
      } else if (recvConn.type == ConnectDefinitions.timerStop) {
        state.isTimerRunning = false;
      } else if (recvConn.type == ConnectDefinitions.timerStartStop) {
        state.isTimerRunning = !state.isTimerRunning;
      } else if (recvConn.type == ConnectDefinitions.timerAdd) {
        state.currentTimerSeconds += 5;
      } else if (recvConn.type == ConnectDefinitions.timerSub) {
        state.currentTimerSeconds = max(0, state.currentTimerSeconds - 5);
      } else {
        state.isTimerRunning = true;
      }
    } else if (receiverPart.cubeType == CubeType.textEffect) {
      state.currentDisplayMessage = receiverPart.textEffect;
      _addLog(SimulationSignalEvent(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        channelNumber: recvConn.channelInt,
        fromPartId: senderPart.id,
        toPartId: receiverPart.id,
        signalType: recvConn.type,
        actionLabel:
            '${receiverPart.partName}: [${receiverPart.textEffect}] 演出再生',
      ));
      _triggerPartSendConnects(receiverPart, propagation,
          specificType: ConnectDefinitions.sendEffectEnd);
      Future.delayed(const Duration(milliseconds: 2500), () {
        if (state.currentDisplayMessage == receiverPart.textEffect) {
          state.currentDisplayMessage = '';
          notifyListeners();
        }
      });
    } else if (receiverPart.cubeType.startsWith(CubeType.soundA) ||
        receiverPart.cubeType.startsWith(CubeType.soundB)) {
      final msg = 'SE: ${receiverPart.soundEffect}';
      state.currentDisplayMessage = msg;
      _addLog(SimulationSignalEvent(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        channelNumber: recvConn.channelInt,
        fromPartId: senderPart.id,
        toPartId: receiverPart.id,
        signalType: recvConn.type,
        actionLabel:
            '${receiverPart.partName}: SE [${receiverPart.soundEffect}] 再生',
      ));
      _triggerPartSendConnects(receiverPart, propagation,
          specificType: ConnectDefinitions.sendEffectEnd);
      Future.delayed(const Duration(milliseconds: 2500), () {
        if (state.currentDisplayMessage == msg) {
          state.currentDisplayMessage = '';
          notifyListeners();
        }
      });
    } else if (receiverPart.cubeType == CubeType.decoyMessage) {
      final msg = receiverPart.description.isNotEmpty
          ? receiverPart.description
          : receiverPart.partName;
      state.currentDisplayMessage = msg;
      _addLog(SimulationSignalEvent(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        channelNumber: recvConn.channelInt,
        fromPartId: senderPart.id,
        toPartId: receiverPart.id,
        signalType: recvConn.type,
        actionLabel: '${receiverPart.partName}: メッセージ表示',
      ));
      Future.delayed(const Duration(milliseconds: 2500), () {
        if (state.currentDisplayMessage == msg) {
          state.currentDisplayMessage = '';
          notifyListeners();
        }
      });
    } else {
      _addLog(SimulationSignalEvent(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        channelNumber: recvConn.channelInt,
        fromPartId: senderPart.id,
        toPartId: receiverPart.id,
        signalType: recvConn.type,
        actionLabel: '${receiverPart.partName}: ${ConnectDefinitions.getLabel(recvConn.type)}',
      ));
      if (receiverPart.sendConnects.isNotEmpty) {
        _triggerPartSendConnects(receiverPart, propagation);
      }
    }

    notifyListeners();
  }

  void _addLog(SimulationSignalEvent event) {
    if (_eventLogs.length >= 50) {
      _eventLogs.removeAt(0);
    }
    _eventLogs.add(event);
    _recordSnapshot(event: event);
  }

  @override
  void dispose() {
    _stopTicker();
    super.dispose();
  }
}
