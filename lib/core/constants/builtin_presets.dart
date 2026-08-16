import '../../models/blueprint_preset.dart';
import '../../models/connect_item.dart';
import '../../models/part_item.dart';
import 'cube_constants.dart';

class BuiltinPresets {
  static List<BlueprintPreset> getPresets() {
    return [
      BlueprintPreset(
        id: 'preset_and_door',
        title: '2重キー解除ゲート (AND論理)',
        category: '脱出ゲーム・謎解き',
        description: 'スイッチAとスイッチBの両方をONにするとゲートが開く基本AND回路ギミック。',
        channelMemos: {
          1: 'キースイッチA (ON)',
          2: 'キースイッチB (ON)',
          3: '扉開放シグナル',
        },
        parts: [
          PartItem(
            id: 'p_and_sw1',
            space: 'スペース1',
            partName: 'キースイッチA',
            cubeType: CubeType.buttonOrSwitch,
            tag: 'スイッチ, 鍵',
            description: '1つ目の鍵スイッチ',
            x: 80.0,
            y: 100.0,
            connects: [
              ConnectItem(
                id: 'c_and_s1',
                type: ConnectDefinitions.sendOn,
                label: 'ON送信',
                channelNumber: '001',
              ),
            ],
          ),
          PartItem(
            id: 'p_and_sw2',
            space: 'スペース1',
            partName: 'キースイッチB',
            cubeType: CubeType.buttonOrSwitch,
            tag: 'スイッチ, 鍵',
            description: '2つ目の鍵スイッチ',
            x: 80.0,
            y: 240.0,
            connects: [
              ConnectItem(
                id: 'c_and_s2',
                type: ConnectDefinitions.sendOn,
                label: 'ON送信',
                channelNumber: '002',
              ),
            ],
          ),
          PartItem(
            id: 'p_and_logic',
            space: 'スペース1',
            partName: '扉開錠判定 (AND)',
            cubeType: CubeType.logicAnd,
            tag: '論理, 判定',
            description: 'CH001とCH002の両方を受信した時のみCH003を送信',
            x: 320.0,
            y: 170.0,
            connects: [
              ConnectItem(
                id: 'c_and_r1',
                type: ConnectDefinitions.receive,
                label: '条件1入力',
                channelNumber: '001',
              ),
              ConnectItem(
                id: 'c_and_r2',
                type: ConnectDefinitions.receive,
                label: '条件2入力',
                channelNumber: '002',
              ),
              ConnectItem(
                id: 'c_and_send',
                type: ConnectDefinitions.sendLogicSatisfied,
                label: '条件達成送信',
                channelNumber: '003',
              ),
            ],
          ),
          PartItem(
            id: 'p_and_door',
            space: 'スペース1',
            partName: '脱出ゲート',
            cubeType: CubeType.commonOther,
            tag: 'ドア, ゴール',
            description: 'CH003を受信すると表示・接触可能になり通過できる',
            isVisible: false,
            isTouchable: false,
            x: 560.0,
            y: 170.0,
            connects: [
              ConnectItem(
                id: 'c_and_d_open',
                type: ConnectDefinitions.toggleVisible,
                label: 'ゲート開放',
                channelNumber: '003',
              ),
            ],
          ),
        ],
      ),
      BlueprintPreset(
        id: 'preset_time_attack',
        title: 'アスレチック・タイムアタックコース',
        category: 'ミニゲーム',
        description: 'スタートスイッチでタイマー開始、ゴール判定エリア到達でクリアSEが鳴るコースギミック。',
        channelMemos: {
          10: 'レース開始フラグ',
          11: 'ゴール到達シグナル',
          12: 'タイムアップ警告',
        },
        parts: [
          PartItem(
            id: 'p_ta_start',
            space: 'スペース1',
            partName: 'スタートスイッチ',
            cubeType: CubeType.buttonOrSwitch,
            tag: 'スイッチ, レース',
            description: 'コース開始スイッチ',
            x: 80.0,
            y: 120.0,
            connects: [
              ConnectItem(
                id: 'c_ta_s1',
                type: ConnectDefinitions.sendOn,
                label: '開始送信',
                channelNumber: '010',
              ),
            ],
          ),
          PartItem(
            id: 'p_ta_timer',
            space: 'スペース1',
            partName: '制限時間タイマー (60秒)',
            cubeType: CubeType.timerB,
            tag: 'タイマー',
            description: '60秒からカウントダウン、0秒でタイムアップ送信',
            timerSeconds: 60,
            x: 320.0,
            y: 80.0,
            connects: [
              ConnectItem(
                id: 'c_ta_t_start',
                type: ConnectDefinitions.timerStartStop,
                label: 'カウント開始',
                channelNumber: '010',
              ),
              ConnectItem(
                id: 'c_ta_t_exp',
                type: ConnectDefinitions.sendTimerExpire,
                label: '時間切れ送信',
                channelNumber: '012',
              ),
            ],
          ),
          PartItem(
            id: 'p_ta_goal',
            space: 'スペース1',
            partName: 'ゴール接触判定',
            cubeType: CubeType.touchArea,
            tag: '判定, ゴール',
            description: 'プレイヤーがゴール地点に到達すると発火',
            isVisible: false,
            x: 320.0,
            y: 260.0,
            connects: [
              ConnectItem(
                id: 'c_ta_g_send',
                type: ConnectDefinitions.sendActionInteract,
                label: 'ゴール到達',
                channelNumber: '011',
              ),
            ],
          ),
          PartItem(
            id: 'p_ta_sound_clear',
            space: 'スペース1',
            partName: 'クリアファンファーレ',
            cubeType: CubeType.soundA,
            tag: '演出',
            description: 'ゴール到達時にクリアSEを再生',
            soundEffect: 'クエストクリア',
            x: 560.0,
            y: 260.0,
            connects: [
              ConnectItem(
                id: 'c_ta_s_recv',
                type: ConnectDefinitions.playSoundEffect,
                label: 'SE再生',
                channelNumber: '011',
              ),
            ],
          ),
        ],
      ),
      BlueprintPreset(
        id: 'preset_delay_sequence',
        title: '3段遅延イルミネーション演出',
        category: '演出・ステージ',
        description: 'スイッチを押すとディレイキューブが連鎖し、1秒ずつ順番に照明が点灯するギミック。',
        channelMemos: {
          21: '開始',
          22: '1秒後 (ライト1点灯)',
          23: '2秒後 (ライト2点灯)',
          24: '3秒後 (ライト3点灯)',
        },
        parts: [
          PartItem(
            id: 'p_ds_sw',
            space: 'スペース1',
            partName: '点灯スイッチ',
            cubeType: CubeType.buttonOrSwitch,
            tag: 'スイッチ, 照明',
            x: 80.0,
            y: 150.0,
            connects: [
              ConnectItem(
                id: 'c_ds_s',
                type: ConnectDefinitions.sendOn,
                label: '点灯開始',
                channelNumber: '021',
              ),
            ],
          ),
          PartItem(
            id: 'p_ds_d1',
            space: 'スペース1',
            partName: 'ディレイ1 (1秒)',
            cubeType: CubeType.delay,
            tag: 'ディレイ',
            delaySeconds: 1,
            x: 280.0,
            y: 80.0,
            connects: [
              ConnectItem(
                id: 'c_ds_d1_r',
                type: ConnectDefinitions.receive,
                label: '入力',
                channelNumber: '021',
              ),
              ConnectItem(
                id: 'c_ds_d1_s',
                type: ConnectDefinitions.sendDelayElapsed,
                label: '1秒後',
                channelNumber: '022',
              ),
            ],
          ),
          PartItem(
            id: 'p_ds_d2',
            space: 'スペース1',
            partName: 'ディレイ2 (1秒)',
            cubeType: CubeType.delay,
            tag: 'ディレイ',
            delaySeconds: 1,
            x: 480.0,
            y: 80.0,
            connects: [
              ConnectItem(
                id: 'c_ds_d2_r',
                type: ConnectDefinitions.receive,
                label: '入力',
                channelNumber: '022',
              ),
              ConnectItem(
                id: 'c_ds_d2_s',
                type: ConnectDefinitions.sendDelayElapsed,
                label: '2秒後',
                channelNumber: '023',
              ),
            ],
          ),
          PartItem(
            id: 'p_ds_d3',
            space: 'スペース1',
            partName: 'ディレイ3 (1秒)',
            cubeType: CubeType.delay,
            tag: 'ディレイ',
            delaySeconds: 1,
            x: 680.0,
            y: 80.0,
            connects: [
              ConnectItem(
                id: 'c_ds_d3_r',
                type: ConnectDefinitions.receive,
                label: '入力',
                channelNumber: '023',
              ),
              ConnectItem(
                id: 'c_ds_d3_s',
                type: ConnectDefinitions.sendDelayElapsed,
                label: '3秒後',
                channelNumber: '024',
              ),
            ],
          ),
        ],
      ),
    ];
  }
}
