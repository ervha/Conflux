import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';
import '../../models/blueprint_template.dart';
import '../../models/part_item.dart';

class ConnectRepository {
  static const String _keyConnectData = 'ngs_connect_data';
  static const String _keySpaces = 'ngs_connect_spaces';
  static const String _keyTemplates = 'ngs_templates_unified';
  static const String _keyOldCustomPresets = 'ngs_custom_presets';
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

  List<BlueprintTemplate> loadTemplates() {
    final raw = _prefs.getString(_keyTemplates);
    if (raw != null) {
      try {
        final list = (json.decode(raw) as List<dynamic>)
            .map((e) => BlueprintTemplate.fromJson(e as Map<String, dynamic>))
            .toList();
        return list;
      } catch (_) {}
    }

    final oldPresetsRaw = _prefs.getString(_keyOldCustomPresets);
    if (oldPresetsRaw != null) {
      try {
        final oldList = (json.decode(oldPresetsRaw) as List<dynamic>)
            .map((e) => BlueprintTemplate.fromJson(e as Map<String, dynamic>))
            .toList();
        if (oldList.isNotEmpty) {
          saveTemplates(oldList);
          return oldList;
        }
      } catch (_) {}
    }

    return [];
  }

  Future<void> saveTemplates(List<BlueprintTemplate> templates) async {
    final list = templates.map((t) => t.toJson()).toList();
    await _prefs.setString(_keyTemplates, json.encode(list));
  }

  Future<void> deleteTemplate(String id) async {
    final templates = loadTemplates();
    templates.removeWhere((t) => t.id == id);
    await saveTemplates(templates);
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
}
