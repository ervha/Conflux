class CubeCategory {
  static const String basic = '基本・一般パーツ';
  static const String logic = '論理・制御キューブ';
  static const String timerSound = 'タイマー・演出キューブ';
  static const String gimmick = 'ギミック・特殊パーツ';
  static const String area = '判定エリア';

  static const List<String> all = [
    basic,
    logic,
    timerSound,
    gimmick,
    area,
  ];
}

class CubeType {
  static const String buttonOrSwitch = 'ボタンやスイッチ';
  static const String commonOther = '共通/その他';
  static const String logicAnd = '混合キューブ';
  static const String counter = 'カウントアップキューブ';
  static const String delay = 'ディレイキューブ';
  static const String random = 'ランダムキューブ';
  static const String timerA = 'タイマーキューブA (増加)';
  static const String timerB = 'タイマーキューブB (減少)';
  static const String textEffect = 'テキスト演出キューブ';
  static const String soundA = 'サウンドキューブA (正解・ハズレ・クリア)';
  static const String soundB = 'サウンドキューブB (歓声・拍手・ブーイング)';
  static const String decoyMessage = 'アークスデコイ・メッセージパック';
  static const String teleporter = 'スペース内テレポーター・転移門';
  static const String floatingMine = 'フローティングマイン';
  static const String touchArea = '接触判定エリア';
  static const String actionArea = 'アクション判定エリア';

  static const Map<String, List<String>> categorizedCubes = {
    CubeCategory.basic: [
      buttonOrSwitch,
      commonOther,
    ],
    CubeCategory.logic: [
      logicAnd,
      counter,
      delay,
      random,
    ],
    CubeCategory.timerSound: [
      timerA,
      timerB,
      textEffect,
      soundA,
      soundB,
    ],
    CubeCategory.gimmick: [
      decoyMessage,
      teleporter,
      floatingMine,
    ],
    CubeCategory.area: [
      touchArea,
      actionArea,
    ],
  };

  static const List<String> all = [
    buttonOrSwitch,
    commonOther,
    logicAnd,
    counter,
    delay,
    random,
    timerA,
    timerB,
    textEffect,
    soundA,
    soundB,
    decoyMessage,
    teleporter,
    floatingMine,
    touchArea,
    actionArea,
  ];

  static int getMaxSendLimit(String cube) {
    if (cube == random) return 5;
    if (cube == buttonOrSwitch) return 2;
    return 1;
  }

  static int getMaxReceiveLimit(String cube) {
    if (cube == logicAnd) return 2;
    if (cube == counter) return 2;
    if (cube == timerA || cube == timerB) return 3;
    return 8;
  }

  static bool isTouchableSupported(String cube) {
    return cube != teleporter && cube != actionArea;
  }

  static bool isAccessibleSupported(String cube) {
    return cube == buttonOrSwitch ||
        cube == commonOther ||
        cube == decoyMessage ||
        cube == teleporter;
  }

  static bool isArea(String cube) {
    return cube == touchArea || cube == actionArea;
  }
}

class ConnectTypeOption {
  final String value;
  final String label;
  final bool isSend;

  const ConnectTypeOption({
    required this.value,
    required this.label,
    required this.isSend,
  });
}

class ConnectDefinitions {
  // 送信タイプ
  static const String send = 'send';
  static const String sendOn = 'send_on';
  static const String sendOff = 'send_off';
  static const String sendTimerExpire = 'send_timer_expire';
  static const String sendEffectEnd = 'send_effect_end';
  static const String sendLogicSatisfied = 'send_logic_satisfied';
  static const String sendCountReached = 'send_count_reached';
  static const String sendDelayElapsed = 'send_delay_elapsed';
  static const String sendRandom = 'send_random';
  static const String sendActionInteract = 'send_action_interact';

  // 受信タイプ - 基本・論理条件
  static const String receive = 'receive';
  static const String receiveCond1 = 'receive_cond1';
  static const String receiveCond2 = 'receive_cond2';

  // 受信タイプ - 送受信（動作）制御
  static const String enable = 'enable';
  static const String disable = 'disable';
  static const String toggleEnable = 'toggle_enable';

  // 受信タイプ - 表示制御
  static const String show = 'show';
  static const String hide = 'hide';
  static const String toggleVisible = 'toggle_visible';

  // 受信タイプ - 接触制御
  static const String enableTouchable = 'enable_touchable';
  static const String disableTouchable = 'disable_touchable';
  static const String toggleTouchable = 'toggle_touchable';

  // 受信タイプ - アクセス制御
  static const String enableAccessible = 'enable_accessible';
  static const String disableAccessible = 'disable_accessible';
  static const String toggleAccessible = 'toggle_accessible';

  // 受信タイプ - ボタン/スイッチ状態制御
  static const String turnOn = 'turn_on';
  static const String turnOff = 'turn_off';
  static const String toggleOnOff = 'toggle_on_off';

  // 受信タイプ - タイマー制御
  static const String timerStart = 'timer_start';
  static const String timerStop = 'timer_stop';
  static const String timerStartStop = 'timer_start_stop';
  static const String timerAdd = 'timer_add';
  static const String timerSub = 'timer_sub';
  static const String timerAddSub = 'timer_add_sub';
  static const String timerReset = 'timer_reset';

  // 受信タイプ - カウンター制御
  static const String incrementCount = 'increment_count';
  static const String resetCount = 'reset_count';

  // 受信タイプ - 演出/メッセージ/論理制御
  static const String playTextEffect = 'play_text_effect';
  static const String playSoundEffect = 'play_sound_effect';
  static const String showMessage = 'show_message';
  static const String resetReceived = 'reset_received';

  static bool isSendType(String type) {
    return type == send || type.startsWith('send_');
  }

  static bool isEnableType(String type) {
    return type == enable || type == toggleEnable;
  }

  static bool isEnableAction(String type, [String label = '']) {
    if (isEnableType(type)) return true;
    return label.contains('有効化') ||
        label.contains('送受信を有効') ||
        label.contains('有効/無効切替') ||
        label.contains('送受信の切り替え');
  }

  static bool isBasicStateReceiveType(String type) {
    return [
      enable,
      disable,
      toggleEnable,
      show,
      hide,
      toggleVisible,
      enableTouchable,
      disableTouchable,
      toggleTouchable,
      enableAccessible,
      disableAccessible,
      toggleAccessible,
      turnOn,
      turnOff,
      toggleOnOff,
    ].contains(type);
  }

  static List<ConnectTypeOption> getSendOptions(String cube) {
    final list = <ConnectTypeOption>[];

    if (cube == CubeType.buttonOrSwitch) {
      list.add(const ConnectTypeOption(
          value: sendOn, label: '送信: オンになる時', isSend: true));
      list.add(const ConnectTypeOption(
          value: sendOff, label: '送信: オフになる時', isSend: true));
    } else if (cube == CubeType.timerA || cube == CubeType.timerB) {
      list.add(const ConnectTypeOption(
          value: sendTimerExpire,
          label: '送信: タイマー秒数達成時',
          isSend: true));
    } else if (cube == CubeType.textEffect ||
        cube == CubeType.soundA ||
        cube == CubeType.soundB) {
      list.add(const ConnectTypeOption(
          value: sendEffectEnd, label: '送信: 演出再生完了後', isSend: true));
    } else if (cube == CubeType.logicAnd) {
      list.add(const ConnectTypeOption(
          value: sendLogicSatisfied,
          label: '送信: 条件1・2達成時',
          isSend: true));
    } else if (cube == CubeType.counter) {
      list.add(const ConnectTypeOption(
          value: sendCountReached,
          label: '送信: 指定回数以上受信時',
          isSend: true));
    } else if (cube == CubeType.delay) {
      list.add(const ConnectTypeOption(
          value: sendDelayElapsed,
          label: '送信: 指定時間経過後',
          isSend: true));
    } else if (cube == CubeType.random) {
      list.add(const ConnectTypeOption(
          value: sendRandom, label: '送信: ランダム送信', isSend: true));
    } else if (cube == CubeType.decoyMessage ||
        cube == CubeType.teleporter ||
        cube == CubeType.floatingMine ||
        cube == CubeType.touchArea ||
        cube == CubeType.actionArea) {
      list.add(const ConnectTypeOption(
          value: sendActionInteract,
          label: '送信: 動作・操作・接触時',
          isSend: true));
    } else {
      list.add(const ConnectTypeOption(
          value: send, label: '送信 (基本)', isSend: true));
    }

    return list;
  }

  static List<ConnectTypeOption> getReceiveOptions(String cube) {
    final list = <ConnectTypeOption>[];

    if (cube == CubeType.logicAnd) {
      list.add(const ConnectTypeOption(
          value: receiveCond1, label: '動作: 受信 (条件1)', isSend: false));
      list.add(const ConnectTypeOption(
          value: receiveCond2, label: '動作: 受信 (条件2)', isSend: false));
    } else {
      list.add(const ConnectTypeOption(
          value: receive, label: '受信 (基本)', isSend: false));
    }

    // 1. 送受信（動作）有効/無効
    list.add(const ConnectTypeOption(
        value: enable, label: '動作: 有効化 (送受信を有効にする)', isSend: false));
    list.add(const ConnectTypeOption(
        value: disable, label: '動作: 無効化 (送受信を無効にする)', isSend: false));

    // 2. 表示/非表示
    list.add(const ConnectTypeOption(
        value: show, label: '動作: 表示する (表示ON)', isSend: false));
    list.add(const ConnectTypeOption(
        value: hide, label: '動作: 非表示にする (表示OFF)', isSend: false));

    // 3. 接触制御
    if (cube != CubeType.decoyMessage &&
        cube != CubeType.teleporter &&
        cube != CubeType.actionArea) {
      list.add(const ConnectTypeOption(
          value: enableTouchable, label: '動作: 接触を有効にする (接触ON)', isSend: false));
      list.add(const ConnectTypeOption(
          value: disableTouchable, label: '動作: 接触を無効にする (接触OFF)', isSend: false));
    }

    // 4. アクセス制御
    if (cube == CubeType.buttonOrSwitch ||
        cube == CubeType.commonOther ||
        cube == CubeType.decoyMessage ||
        cube == CubeType.teleporter) {
      list.add(const ConnectTypeOption(
          value: enableAccessible,
          label: '動作: アクセスを有効にする (アクセスON)',
          isSend: false));
      list.add(const ConnectTypeOption(
          value: disableAccessible,
          label: '動作: アクセスを無効にする (アクセスOFF)',
          isSend: false));
    }

    // 5. ボタン/スイッチのON/OFF
    if (cube == CubeType.buttonOrSwitch) {
      list.add(const ConnectTypeOption(
          value: turnOn, label: '動作: オン(ON)にする', isSend: false));
      list.add(const ConnectTypeOption(
          value: turnOff, label: '動作: オフ(OFF)にする', isSend: false));
    }

    // 6. 各キューブ専用動作
    if (cube == CubeType.timerA || cube == CubeType.timerB) {
      list.add(const ConnectTypeOption(
          value: timerStart, label: '動作: カウント開始', isSend: false));
      list.add(const ConnectTypeOption(
          value: timerStop, label: '動作: カウント停止', isSend: false));
      list.add(const ConnectTypeOption(
          value: timerAdd, label: '動作: タイマー秒数加算', isSend: false));
      list.add(const ConnectTypeOption(
          value: timerSub, label: '動作: タイマー秒数減算', isSend: false));
      list.add(const ConnectTypeOption(
          value: timerReset, label: '動作: タイマーリセット', isSend: false));
    } else if (cube == CubeType.textEffect) {
      list.add(const ConnectTypeOption(
          value: playTextEffect, label: '動作: テキスト演出再生', isSend: false));
    } else if (cube == CubeType.soundA || cube == CubeType.soundB) {
      list.add(const ConnectTypeOption(
          value: playSoundEffect, label: '動作: SE再生', isSend: false));
    } else if (cube == CubeType.logicAnd) {
      list.add(const ConnectTypeOption(
          value: resetReceived, label: '動作: 受信条件リセット', isSend: false));
    } else if (cube == CubeType.counter) {
      list.add(const ConnectTypeOption(
          value: incrementCount, label: '動作: カウント数 +1', isSend: false));
      list.add(const ConnectTypeOption(
          value: resetCount, label: '動作: カウントリセット', isSend: false));
    } else if (cube == CubeType.decoyMessage) {
      list.add(const ConnectTypeOption(
          value: showMessage, label: '動作: メッセージ表示', isSend: false));
    }

    return list;
  }

  static String getLabel(String type) {
    switch (type) {
      case send:
        return '送信 (基本)';
      case sendOn:
        return '送信: オンになる時';
      case sendOff:
        return '送信: オフになる時';
      case sendTimerExpire:
        return '送信: タイマー達成時';
      case sendEffectEnd:
        return '送信: 演出再生完了後';
      case sendLogicSatisfied:
        return '送信: 条件1・2達成時';
      case sendCountReached:
        return '送信: 指定回数受信時';
      case sendDelayElapsed:
        return '送信: 指定時間経過後';
      case sendRandom:
        return '送信: ランダム送信';
      case sendActionInteract:
        return '送信: 動作・操作・接触時';
      case receive:
        return '受信 (基本)';
      case receiveCond1:
        return '動作: 受信 (条件1)';
      case receiveCond2:
        return '動作: 受信 (条件2)';
      case enable:
        return '動作: 有効化 (送受信有効)';
      case disable:
        return '動作: 無効化 (送受信無効)';
      case toggleEnable:
        return '動作: 有効/無効切替';
      case show:
        return '動作: 表示する (表示ON)';
      case hide:
        return '動作: 非表示にする (表示OFF)';
      case toggleVisible:
        return '動作: 表示/非表示切替';
      case enableTouchable:
        return '動作: 接触有効 (接触ON)';
      case disableTouchable:
        return '動作: 接触無効 (接触OFF)';
      case toggleTouchable:
        return '動作: 接触切替';
      case enableAccessible:
        return '動作: アクセス有効 (アクセスON)';
      case disableAccessible:
        return '動作: アクセス無効 (アクセスOFF)';
      case toggleAccessible:
        return '動作: アクセス切替';
      case turnOn:
        return '動作: オン(ON)にする';
      case turnOff:
        return '動作: オフ(OFF)にする';
      case toggleOnOff:
        return '動作: オン/オフ切替';
      case timerStart:
        return '動作: カウント開始';
      case timerStop:
        return '動作: カウント停止';
      case timerStartStop:
        return '動作: 開始/停止切替';
      case timerAdd:
        return '動作: 秒数加算';
      case timerSub:
        return '動作: 秒数減算';
      case timerAddSub:
        return '動作: 秒数加減';
      case timerReset:
        return '動作: タイマーリセット';
      case playTextEffect:
        return '動作: テキスト演出再生';
      case playSoundEffect:
        return '動作: SE再生';
      case resetReceived:
        return '動作: 条件リセット';
      case incrementCount:
        return '動作: カウント+1';
      case resetCount:
        return '動作: カウントリセット';
      case showMessage:
        return '動作: メッセージ表示';
      default:
        return type;
    }
  }

  static String getShortLabel(String type) {
    switch (type) {
      case send:
        return '送信';
      case sendOn:
        return '送信(ON時)';
      case sendOff:
        return '送信(OFF時)';
      case sendTimerExpire:
        return '送信(タイマー達成)';
      case sendEffectEnd:
        return '送信(演出終了後)';
      case sendLogicSatisfied:
        return '送信(論理達成)';
      case sendCountReached:
        return '送信(カウント達成)';
      case sendDelayElapsed:
        return '送信(遅延後)';
      case receiveCond1:
        return '受信(条件1)';
      case receiveCond2:
        return '受信(条件2)';
      case sendRandom:
        return '送信(ランダム)';
      case sendActionInteract:
        return '送信(操作/接触)';
      case receive:
        return '受信';
      case enable:
        return '動作(有効化)';
      case disable:
        return '動作(無効化)';
      case toggleEnable:
        return '動作(有効/無効切替)';
      case show:
        return '動作(表示ON)';
      case hide:
        return '動作(表示OFF)';
      case toggleVisible:
        return '動作(表示切替)';
      case enableTouchable:
        return '動作(接触ON)';
      case disableTouchable:
        return '動作(接触OFF)';
      case toggleTouchable:
        return '動作(接触切替)';
      case enableAccessible:
        return '動作(アクセスON)';
      case disableAccessible:
        return '動作(アクセスOFF)';
      case toggleAccessible:
        return '動作(アクセス切替)';
      case turnOn:
        return '動作(ON)';
      case turnOff:
        return '動作(OFF)';
      case toggleOnOff:
        return '動作(ON/OFF切替)';
      case timerStart:
        return '動作(タイマー開始)';
      case timerStop:
        return '動作(タイマー停止)';
      case timerStartStop:
        return '動作(開始/停止)';
      case timerAdd:
        return '動作(秒数加算)';
      case timerSub:
        return '動作(秒数減算)';
      case timerAddSub:
        return '動作(秒数加減)';
      case timerReset:
        return '動作(タイマーリセット)';
      case playTextEffect:
        return '動作(テキスト演出)';
      case playSoundEffect:
        return '動作(SE再生)';
      case resetReceived:
        return '動作(受信リセット)';
      case incrementCount:
        return '動作(カウント+1)';
      case resetCount:
        return '動作(カウントリセット)';
      case showMessage:
        return '動作(メッセージ表示)';
      default:
        return isSendType(type) ? '送信' : '受信';
    }
  }
}
