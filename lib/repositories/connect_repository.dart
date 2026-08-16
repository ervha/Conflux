import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';
import '../../models/blueprint_preset.dart';
import '../../models/connect_item.dart';
import '../../models/part_item.dart';
import '../../models/part_template.dart';
import '../core/constants/cube_constants.dart';

class ConnectRepository {
  static const String _keyConnectData = 'ngs_connect_data';
  static const String _keySpaces = 'ngs_connect_spaces';
  static const String _keyTemplates = 'ngs_templates';
  static const String _keyTags = 'ngs_tags';
  static const String _keyThemeMode = 'ngs_theme_mode';
  static const String _keyChannelMemos = 'ngs_channel_memos';
  static const String _keyCustomPresets = 'ngs_custom_presets';

  final SharedPreferences _prefs;

  ConnectRepository(this._prefs);

  static Future<ConnectRepository> init() async {
    final prefs = await SharedPreferences.getInstance();
    return ConnectRepository(prefs);
  }

  List<String> loadSpaces() {
    final raw = _prefs.getString(_keySpaces);
    if (raw != null) {
      try {
        final list = (json.decode(raw) as List<dynamic>)
            .map((e) => e.toString())
            .toList();
        if (list.isNotEmpty) return list;
      } catch (_) {}
    }
    return ['スペース1'];
  }

  Future<void> saveSpaces(List<String> spaces) async {
    await _prefs.setString(_keySpaces, json.encode(spaces));
  }

  List<PartItem> loadParts() {
    final raw = _prefs.getString(_keyConnectData);
    if (raw != null) {
      try {
        final list = (json.decode(raw) as List<dynamic>)
            .map((e) => PartItem.fromJson(e as Map<String, dynamic>))
            .toList();
        return list;
      } catch (_) {}
    }
    return _generateInitialSampleData();
  }

  Future<void> saveParts(List<PartItem> parts) async {
    final list = parts.map((p) => p.toJson()).toList();
    await _prefs.setString(_keyConnectData, json.encode(list));
  }

  List<PartTemplate> loadTemplates() {
    final raw = _prefs.getString(_keyTemplates);
    if (raw != null) {
      try {
        final map = json.decode(raw) as Map<String, dynamic>;
        return map.entries
            .map((e) => PartTemplate.fromJson(e.key, e.value as Map<String, dynamic>))
            .toList();
      } catch (_) {}
    }
    return _generateInitialTemplates();
  }

  Future<void> saveTemplates(List<PartTemplate> templates) async {
    final map = <String, dynamic>{};
    for (final t in templates) {
      map[t.name] = t.toJson();
    }
    await _prefs.setString(_keyTemplates, json.encode(map));
  }

  List<String> loadTags() {
    final raw = _prefs.getString(_keyTags);
    if (raw != null) {
      try {
        final list = (json.decode(raw) as List<dynamic>)
            .map((e) => e.toString())
            .toList();
        if (list.isNotEmpty) return list;
      } catch (_) {}
    }
    return ['ギミック', '照明', 'ドア', 'スイッチ', '共通', 'トラップ'];
  }

  Future<void> saveTags(List<String> tags) async {
    await _prefs.setString(_keyTags, json.encode(tags));
  }

  String loadThemeMode() {
    return _prefs.getString(_keyThemeMode) ?? 'system';
  }

  Future<void> saveThemeMode(String mode) async {
    await _prefs.setString(_keyThemeMode, mode);
  }

  Map<String, Map<int, String>> loadAllChannelMemos() {
    final raw = _prefs.getString(_keyChannelMemos);
    if (raw != null) {
      try {
        final decoded = json.decode(raw) as Map<String, dynamic>;
        final result = <String, Map<int, String>>{};
        for (final spaceEntry in decoded.entries) {
          final spaceMap = spaceEntry.value as Map<String, dynamic>;
          final inner = <int, String>{};
          for (final memoEntry in spaceMap.entries) {
            final ch = int.tryParse(memoEntry.key);
            if (ch != null) {
              inner[ch] = memoEntry.value.toString();
            }
          }
          result[spaceEntry.key] = inner;
        }
        return result;
      } catch (_) {}
    }
    return {};
  }

  Future<void> saveAllChannelMemos(Map<String, Map<int, String>> allMemos) async {
    final map = <String, Map<String, String>>{};
    for (final spaceEntry in allMemos.entries) {
      final inner = <String, String>{};
      for (final memoEntry in spaceEntry.value.entries) {
        inner[memoEntry.key.toString()] = memoEntry.value;
      }
      map[spaceEntry.key] = inner;
    }
    await _prefs.setString(_keyChannelMemos, json.encode(map));
  }

  List<BlueprintPreset> loadCustomPresets() {
    final raw = _prefs.getString(_keyCustomPresets);
    if (raw != null) {
      try {
        final list = (json.decode(raw) as List<dynamic>)
            .map((e) => BlueprintPreset.fromJson(e as Map<String, dynamic>))
            .toList();
        return list;
      } catch (_) {}
    }
    return [];
  }

  Future<void> saveCustomPresets(List<BlueprintPreset> presets) async {
    final list = presets.map((p) => p.toJson()).toList();
    await _prefs.setString(_keyCustomPresets, json.encode(list));
  }

  List<PartItem> _generateInitialSampleData() {
    return [
      PartItem(
        id: 'sample_button_1',
        space: 'スペース1',
        partName: 'スタートスイッチ',
        cubeType: CubeType.buttonOrSwitch,
        tag: 'スイッチ, ギミック',
        description: 'プレイヤーが押すとカウントダウンを開始するスイッチ',
        x: 80.0,
        y: 120.0,
        connects: [
          ConnectItem(
            id: 'conn_btn_1',
            type: ConnectDefinitions.sendOn,
            label: '開始シグナル',
            channelNumber: '001',
          ),
        ],
      ),
      PartItem(
        id: 'sample_delay_1',
        space: 'スペース1',
        partName: '開始ディレイ',
        cubeType: CubeType.delay,
        tag: 'ギミック',
        description: 'シグナルを受信してから2秒後に次のギミックへ送る',
        delaySeconds: 2,
        x: 280.0,
        y: 120.0,
        connects: [
          ConnectItem(
            id: 'conn_delay_recv',
            type: ConnectDefinitions.receive,
            label: 'スイッチ入力',
            channelNumber: '001',
          ),
          ConnectItem(
            id: 'conn_delay_send',
            type: ConnectDefinitions.sendDelayElapsed,
            label: '遅延送信',
            channelNumber: '002',
          ),
        ],
      ),
      PartItem(
        id: 'sample_counter_1',
        space: 'スペース1',
        partName: 'ステップカウンター',
        cubeType: CubeType.counter,
        tag: 'ギミック',
        description: '2回受信でクリアシグナルを送信する',
        targetCount: 2,
        x: 480.0,
        y: 120.0,
        connects: [
          ConnectItem(
            id: 'conn_cnt_recv',
            type: ConnectDefinitions.incrementCount,
            label: 'カウント+1',
            channelNumber: '002',
          ),
          ConnectItem(
            id: 'conn_cnt_send',
            type: ConnectDefinitions.sendCountReached,
            label: '目標達成',
            channelNumber: '003',
          ),
        ],
      ),
      PartItem(
        id: 'sample_sound_1',
        space: 'スペース1',
        partName: 'クリアファンファーレ',
        cubeType: CubeType.soundA,
        tag: '演出',
        description: 'クエストクリアSEを鳴らす',
        soundEffect: 'クエストクリア',
        x: 680.0,
        y: 120.0,
        connects: [
          ConnectItem(
            id: 'conn_snd_recv',
            type: ConnectDefinitions.playSoundEffect,
            label: 'クリア音再生',
            channelNumber: '003',
          ),
        ],
      ),
      PartItem(
        id: 'sample_touch_1',
        space: 'スペース1',
        partName: 'ゴール判定エリア',
        cubeType: CubeType.touchArea,
        tag: '判定, ギミック',
        description: 'プレイヤー接触時に追加カウントを送る',
        isVisible: false,
        initialDisabled: false,
        x: 280.0,
        y: 280.0,
        connects: [
          ConnectItem(
            id: 'conn_touch_send',
            type: ConnectDefinitions.sendActionInteract,
            label: '接触判定',
            channelNumber: '002',
          ),
        ],
      ),
    ];
  }

  List<PartTemplate> _generateInitialTemplates() {
    return [
      PartTemplate(
        name: '起動スイッチ (1出力)',
        partName: 'メインスイッチ',
        cubeType: CubeType.buttonOrSwitch,
        tag: 'スイッチ',
        description: 'ON時に指定チャンネルへシグナルを送信する基本スイッチ',
        connects: [
          ConnectItem(
            id: 'tpl_conn_1',
            type: ConnectDefinitions.sendOn,
            label: 'ON時',
            channelNumber: '001',
          ),
        ],
      ),
      PartTemplate(
        name: '3秒ディレイタイマー',
        partName: '3秒遅延キューブ',
        cubeType: CubeType.delay,
        tag: '制御',
        description: '受信後3秒待ってから次へシグナルを流す',
        connects: [
          ConnectItem(
            id: 'tpl_conn_d1',
            type: ConnectDefinitions.receive,
            label: '入力',
            channelNumber: '001',
          ),
          ConnectItem(
            id: 'tpl_conn_d2',
            type: ConnectDefinitions.sendDelayElapsed,
            label: '3秒後送信',
            channelNumber: '002',
          ),
        ],
      ),
      PartTemplate(
        name: '正解サウンド演出',
        partName: '正解音SE',
        cubeType: CubeType.soundA,
        tag: '演出',
        description: 'シグナル受信時に正解SEを再生する',
        connects: [
          ConnectItem(
            id: 'tpl_conn_s1',
            type: ConnectDefinitions.playSoundEffect,
            label: 'SE再生',
            channelNumber: '001',
          ),
        ],
      ),
    ];
  }
}
