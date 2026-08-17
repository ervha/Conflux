import 'part_item.dart';

class ConnectBackupSnapshot {
  final String id;
  final DateTime timestamp;
  final String reason;
  final List<String> spaces;
  final List<PartItem> parts;
  final Map<String, Map<int, String>> allChannelMemos;

  ConnectBackupSnapshot({
    required this.id,
    required this.timestamp,
    required this.reason,
    required this.spaces,
    required this.parts,
    required this.allChannelMemos,
  });

  int get totalPartsCount => parts.length;

  Map<String, dynamic> toJson() {
    final memosJson = <String, Map<String, String>>{};
    allChannelMemos.forEach((space, map) {
      final chMap = <String, String>{};
      map.forEach((ch, memo) {
        chMap[ch.toString()] = memo;
      });
      memosJson[space] = chMap;
    });

    return {
      'id': id,
      'timestamp': timestamp.toIso8601String(),
      'reason': reason,
      'spaces': spaces,
      'parts': parts.map((p) => p.toJson()).toList(),
      'allChannelMemos': memosJson,
    };
  }

  factory ConnectBackupSnapshot.fromJson(Map<String, dynamic> jsonMap) {
    final rawParts = (jsonMap['parts'] as List<dynamic>?) ?? [];
    final partsList = rawParts
        .map((p) => PartItem.fromJson(Map<String, dynamic>.from(p as Map)))
        .toList();

    final rawSpaces = (jsonMap['spaces'] as List<dynamic>?) ?? ['スペース1'];
    final spacesList = rawSpaces.map((e) => e.toString()).toList();

    final rawMemos = (jsonMap['allChannelMemos'] as Map<String, dynamic>?) ?? {};
    final memosMap = <String, Map<int, String>>{};
    rawMemos.forEach((space, chMapRaw) {
      if (chMapRaw is Map) {
        final innerMap = <int, String>{};
        chMapRaw.forEach((k, v) {
          final ch = int.tryParse(k.toString());
          if (ch != null) {
            innerMap[ch] = v.toString();
          }
        });
        memosMap[space] = innerMap;
      }
    });

    return ConnectBackupSnapshot(
      id: jsonMap['id']?.toString() ?? DateTime.now().millisecondsSinceEpoch.toString(),
      timestamp: DateTime.tryParse(jsonMap['timestamp']?.toString() ?? '') ?? DateTime.now(),
      reason: jsonMap['reason']?.toString() ?? '自動バックアップ',
      spaces: spacesList,
      parts: partsList,
      allChannelMemos: memosMap,
    );
  }
}
