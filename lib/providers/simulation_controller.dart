import 'dart:async';
import 'dart:math';
import 'package:flutter/material.dart';
import '../core/constants/cube_constants.dart';
import '../models/connect_item.dart';
import '../models/part_item.dart';
import '../models/simulation_state.dart';

class SimulationController extends ChangeNotifier {
  bool _isSimulationMode = false;
  bool _isPaused = false;
  double _speedMultiplier = 1.0;
  final Map<String, NodeSimulationState> _nodeStates = {};
  final List<SimulationSignalEvent> _eventLogs = [];
  Timer? _tickerTimer;
  List<PartItem> _currentParts = [];

  bool get isSimulationMode => _isSimulationMode;
  bool get isPaused => _isPaused;
  double get speedMultiplier => _speedMultiplier;
  Map<String, NodeSimulationState> get nodeStates => _nodeStates;
  List<SimulationSignalEvent> get eventLogs => _eventLogs;

  void updateParts(List<PartItem> parts) {
    _currentParts = parts;
    _initMissingNodeStates(parts);
  }

  void _initMissingNodeStates(List<PartItem> parts) {
    for (final p in parts) {
      if (!_nodeStates.containsKey(p.id)) {
        _nodeStates[p.id] = NodeSimulationState(
          partId: p.id,
          isEnabled: !p.initialDisabled,
          isVisible: p.isVisible,
          isTouchable: p.isTouchable,
          isAccessible: p.isAccessible,
          currentTimerSeconds: p.timerSeconds,
        );
      }
    }
  }

  void toggleSimulationMode() {
    _isSimulationMode = !_isSimulationMode;
    _isPaused = false;
    if (_isSimulationMode) {
      _startTicker();
    } else {
      _stopTicker();
    }
    notifyListeners();
  }

  void togglePause() {
    if (!_isSimulationMode) return;
    _isPaused = !_isPaused;
    if (_isPaused) {
      _stopTicker();
    } else {
      _startTicker();
    }
    notifyListeners();
  }

  void stepTick() {
    if (!_isSimulationMode) return;
    _onTick(0.1);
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
          _triggerPartSendConnects(part, specificType: ConnectDefinitions.sendDelayElapsed);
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
              _triggerPartSendConnects(part, specificType: ConnectDefinitions.sendTimerExpire);
            }
            hasChanges = true;
          }
        } else if (part.cubeType == CubeType.timerA) {
          if (state.currentTimerSeconds < part.timerSeconds) {
            state.currentTimerSeconds++;
            if (state.currentTimerSeconds >= part.timerSeconds) {
              state.isTimerRunning = false;
              _triggerPartSendConnects(part, specificType: ConnectDefinitions.sendTimerExpire);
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
      _triggerPartSendConnects(part, specificType: sendType);
    } else if (part.cubeType == CubeType.touchArea ||
        part.cubeType == CubeType.actionArea ||
        part.cubeType == CubeType.decoyMessage ||
        part.cubeType == CubeType.teleporter ||
        part.cubeType == CubeType.floatingMine) {
      _triggerPartSendConnects(part, specificType: ConnectDefinitions.sendActionInteract);
    } else {
      _triggerPartSendConnects(part);
    }

    state.isHighlighted = true;
    state.lastTriggeredTime = DateTime.now();
    notifyListeners();

    Future.delayed(const Duration(milliseconds: 300), () {
      state.isHighlighted = false;
      notifyListeners();
    });
  }

  void triggerPartChannelSend(PartItem part, ConnectItem sendConn) {
    if (!_isSimulationMode) return;
    final state = _nodeStates[part.id];
    if (state == null || !state.isEnabled) return;

    _dispatchSignal(part, sendConn);

    state.isHighlighted = true;
    state.lastTriggeredTime = DateTime.now();
    notifyListeners();

    Future.delayed(const Duration(milliseconds: 300), () {
      state.isHighlighted = false;
      notifyListeners();
    });
  }

  void triggerPartChannelReceive(PartItem part, ConnectItem recvConn) {
    if (!_isSimulationMode) return;
    final state = _nodeStates[part.id];
    if (state == null || !state.isEnabled) return;

    _handleReceiveSignal(part, recvConn, part);
  }

  void _triggerPartSendConnects(PartItem senderPart, {String? specificType}) {
    final sends = senderPart.sendConnects;
    if (sends.isEmpty) return;

    if (senderPart.cubeType == CubeType.random && sends.isNotEmpty) {
      final randIndex = Random().nextInt(sends.length);
      final targetConn = sends[randIndex];
      _dispatchSignal(senderPart, targetConn);
      return;
    }

    for (final sendConn in sends) {
      if (specificType != null &&
          sendConn.type != specificType &&
          sendConn.type != ConnectDefinitions.send) {
        continue;
      }
      _dispatchSignal(senderPart, sendConn);
    }
  }

  void _dispatchSignal(PartItem senderPart, ConnectItem sendConn) {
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
        _handleReceiveSignal(receiverPart, recvConn, senderPart);
      }
    }
  }

  void _handleReceiveSignal(
    PartItem receiverPart,
    ConnectItem recvConn,
    PartItem senderPart,
  ) {
    final state = _nodeStates[receiverPart.id];
    if (state == null) return;

    if (recvConn.type == ConnectDefinitions.enable) {
      state.isEnabled = true;
      _addLog(SimulationSignalEvent(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        channelNumber: recvConn.channelInt,
        fromPartId: senderPart.id,
        toPartId: receiverPart.id,
        signalType: recvConn.type,
        actionLabel: '${receiverPart.partName}: 有効化',
      ));
    } else if (recvConn.type == ConnectDefinitions.disable) {
      state.isEnabled = false;
      _addLog(SimulationSignalEvent(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        channelNumber: recvConn.channelInt,
        fromPartId: senderPart.id,
        toPartId: receiverPart.id,
        signalType: recvConn.type,
        actionLabel: '${receiverPart.partName}: 無効化',
      ));
    } else if (recvConn.type == ConnectDefinitions.toggleVisible) {
      state.isVisible = !state.isVisible;
    } else if (recvConn.type == ConnectDefinitions.toggleTouchable) {
      state.isTouchable = !state.isTouchable;
    } else if (recvConn.type == ConnectDefinitions.toggleAccessible) {
      state.isAccessible = !state.isAccessible;
    } else if (!state.isEnabled) {
      return;
    }

    state.isHighlighted = true;
    Future.delayed(const Duration(milliseconds: 350), () {
      state.isHighlighted = false;
      notifyListeners();
    });

    if (receiverPart.cubeType == CubeType.delay) {
      state.isDelayPending = true;
      state.delayProgress = 0.0;
      _addLog(SimulationSignalEvent(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        channelNumber: recvConn.channelInt,
        fromPartId: senderPart.id,
        toPartId: receiverPart.id,
        signalType: recvConn.type,
        actionLabel: '${receiverPart.partName}: 遅延開始 (${receiverPart.delaySeconds}秒)',
      ));
    } else if (receiverPart.cubeType == CubeType.counter) {
      if (recvConn.type == ConnectDefinitions.resetCount) {
        state.currentCount = 0;
        state.hasSentOnce = false;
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
            _triggerPartSendConnects(receiverPart,
                specificType: ConnectDefinitions.sendCountReached);
          }
        }
      }
    } else if (receiverPart.cubeType == CubeType.logicAnd) {
      if (recvConn.type == ConnectDefinitions.resetReceived) {
        state.receivedChannels.clear();
        state.hasSentOnce = false;
      } else {
        state.receivedChannels.add(recvConn.channelInt);

        final requiredChannels = receiverPart.receiveConnects
            .map((c) => c.channelInt)
            .where((ch) => ch > 0)
            .toSet();

        final allSatisfied = requiredChannels.isNotEmpty &&
            requiredChannels.every((ch) => state.receivedChannels.contains(ch));

        if (allSatisfied && !state.hasSentOnce) {
          state.hasSentOnce = true;
          _addLog(SimulationSignalEvent(
            id: DateTime.now().microsecondsSinceEpoch.toString(),
            channelNumber: recvConn.channelInt,
            fromPartId: senderPart.id,
            toPartId: receiverPart.id,
            signalType: recvConn.type,
            actionLabel: '${receiverPart.partName}: AND全受信条件達成 送信',
          ));
          _triggerPartSendConnects(receiverPart,
              specificType: ConnectDefinitions.sendLogicSatisfied);
        }
      }
    } else if (receiverPart.cubeType == CubeType.timerA ||
        receiverPart.cubeType == CubeType.timerB) {
      if (recvConn.type == ConnectDefinitions.timerReset) {
        state.currentTimerSeconds = receiverPart.timerSeconds;
        state.isTimerRunning = false;
      } else if (recvConn.type == ConnectDefinitions.timerStartStop) {
        state.isTimerRunning = !state.isTimerRunning;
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
        actionLabel: '${receiverPart.partName}: [${receiverPart.textEffect}] 演出再生',
      ));
      _triggerPartSendConnects(receiverPart,
          specificType: ConnectDefinitions.sendEffectEnd);
    } else if (receiverPart.cubeType.startsWith(CubeType.soundA) ||
        receiverPart.cubeType.startsWith(CubeType.soundB)) {
      state.currentDisplayMessage = 'SE: ${receiverPart.soundEffect}';
      _addLog(SimulationSignalEvent(
        id: DateTime.now().microsecondsSinceEpoch.toString(),
        channelNumber: recvConn.channelInt,
        fromPartId: senderPart.id,
        toPartId: receiverPart.id,
        signalType: recvConn.type,
        actionLabel: '${receiverPart.partName}: SE [${receiverPart.soundEffect}] 再生',
      ));
      _triggerPartSendConnects(receiverPart,
          specificType: ConnectDefinitions.sendEffectEnd);
    } else if (receiverPart.cubeType == CubeType.buttonOrSwitch) {
      if (recvConn.type == ConnectDefinitions.toggleOnOff) {
        state.isPoweredOn = !state.isPoweredOn;
      }
    } else {
      // 汎用パーツで受信時に送信コネクトがあればリレー送信
      if (receiverPart.sendConnects.isNotEmpty) {
        _triggerPartSendConnects(receiverPart);
      }
    }

    notifyListeners();
  }

  void _addLog(SimulationSignalEvent event) {
    if (_eventLogs.length >= 50) {
      _eventLogs.removeAt(0);
    }
    _eventLogs.add(event);
  }

  @override
  void dispose() {
    _stopTicker();
    super.dispose();
  }
}
