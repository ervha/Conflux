import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';
import '../../models/connect_backup_snapshot.dart';
import '../../models/part_item.dart';

class ConnectRepository {
  static const String _keyConnectData = 'ngs_connect_data';
  static const String _keySpaces = 'ngs_connect_spaces';
  static const String _keyTags = 'ngs_tags';
  static const String _keyThemeMode = 'ngs_theme_mode';
  static const String _keyChannelMemos = 'ngs_channel_memos';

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
    return [];
  }

  Future<void> saveParts(List<PartItem> parts) async {
    final list = parts.map((p) => p.toJson()).toList();
    await _prefs.setString(_keyConnectData, json.encode(list));
  }

  List<String> loadTags() {
    final raw = _prefs.getString(_keyTags);
    if (raw != null) {
      try {
        final list = (json.decode(raw) as List<dynamic>)
            .map((e) => e.toString())
            .toList();
        return list;
      } catch (_) {}
    }
    return [];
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
          final spaceName = spaceEntry.key;
          final channelMapRaw = spaceEntry.value as Map<String, dynamic>;
          final channelMap = <int, String>{};
          for (final chEntry in channelMapRaw.entries) {
            final ch = int.tryParse(chEntry.key);
            if (ch != null) {
              channelMap[ch] = chEntry.value.toString();
            }
          }
          result[spaceName] = channelMap;
        }
        return result;
      } catch (_) {}
    }
    return {};
  }

  Future<void> saveAllChannelMemos(
      Map<String, Map<int, String>> allMemos) async {
    final Map<String, Map<String, String>> exportMap = {};
    for (final spaceEntry in allMemos.entries) {
      final chMap = <String, String>{};
      for (final chEntry in spaceEntry.value.entries) {
        chMap[chEntry.key.toString()] = chEntry.value;
      }
      exportMap[spaceEntry.key] = chMap;
    }
    await _prefs.setString(_keyChannelMemos, json.encode(exportMap));
  }

  static const String _keyActiveRoomSession = 'ngs_active_room_session';
  static const String _keyMyCreatedRooms = 'ngs_my_created_rooms';

  Map<String, dynamic>? loadActiveLiveRoomSession() {
    final raw = _prefs.getString(_keyActiveRoomSession);
    if (raw != null) {
      try {
        return json.decode(raw) as Map<String, dynamic>;
      } catch (_) {}
    }
    return null;
  }

  Future<void> saveActiveLiveRoomSession(Map<String, dynamic>? session) async {
    if (session == null) {
      await _prefs.remove(_keyActiveRoomSession);
    } else {
      await _prefs.setString(_keyActiveRoomSession, json.encode(session));
    }
  }

  List<String> loadMyCreatedRoomIds() {
    final raw = _prefs.getString(_keyMyCreatedRooms);
    if (raw != null) {
      try {
        final list = (json.decode(raw) as List<dynamic>)
            .map((e) => e.toString())
            .toList();
        return list;
      } catch (_) {}
    }
    return [];
  }

  Future<void> saveMyCreatedRoomIds(List<String> roomIds) async {
    await _prefs.setString(_keyMyCreatedRooms, json.encode(roomIds));
  }

  static const String _keyWiringCheckPrefix = 'ngs_wiring_checks_';

  Set<String> loadCheckedConnectIds(String spaceName) {
    final raw = _prefs.getString('$_keyWiringCheckPrefix$spaceName');
    if (raw != null) {
      try {
        final list = (json.decode(raw) as List<dynamic>)
            .map((e) => e.toString())
            .toSet();
        return list;
      } catch (_) {}
    }
    return {};
  }

  Future<void> saveCheckedConnectIds(
      String spaceName, Set<String> checkedIds) async {
    await _prefs.setString(
      '$_keyWiringCheckPrefix$spaceName',
      json.encode(checkedIds.toList()),
    );
  }

  Future<void> clearCheckedConnectIds(String spaceName) async {
    await _prefs.remove('$_keyWiringCheckPrefix$spaceName');
  }

  static const String _keyBackupSnapshots = 'ngs_backup_snapshots_v1';

  List<ConnectBackupSnapshot> loadBackupSnapshots() {
    final raw = _prefs.getString(_keyBackupSnapshots);
    if (raw != null) {
      try {
        final list = (json.decode(raw) as List<dynamic>)
            .map((e) => ConnectBackupSnapshot.fromJson(
                Map<String, dynamic>.from(e as Map)))
            .toList();
        list.sort((a, b) => b.timestamp.compareTo(a.timestamp));
        return list;
      } catch (_) {}
    }
    return [];
  }

  Future<void> saveBackupSnapshot(ConnectBackupSnapshot snapshot) async {
    final list = loadBackupSnapshots();
    list.insert(0, snapshot);
    if (list.length > 50) {
      list.removeRange(50, list.length);
    }
    final encoded = json.encode(list.map((s) => s.toJson()).toList());
    await _prefs.setString(_keyBackupSnapshots, encoded);
  }

  Future<void> deleteBackupSnapshot(String id) async {
    final list = loadBackupSnapshots();
    list.removeWhere((s) => s.id == id);
    final encoded = json.encode(list.map((s) => s.toJson()).toList());
    await _prefs.setString(_keyBackupSnapshots, encoded);
  }
}
