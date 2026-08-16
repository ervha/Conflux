import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/foundation.dart';
import '../models/blueprint_template.dart';
import '../models/part_item.dart';

class CloudBackupData {
  final List<String> spaces;
  final List<PartItem> parts;
  final Map<String, Map<int, String>> allMemos;
  final List<BlueprintTemplate> templates;
  final DateTime updatedAt;

  CloudBackupData({
    required this.spaces,
    required this.parts,
    required this.allMemos,
    required this.templates,
    required this.updatedAt,
  });
}

class FirestoreSyncService {
  final FirebaseFirestore _firestore = FirebaseFirestore.instance;

  Future<void> saveToCloud({
    required String userId,
    required List<String> spaces,
    required List<PartItem> parts,
    required Map<String, Map<int, String>> allMemos,
    required List<BlueprintTemplate> templates,
  }) async {
    try {
      final docRef = _firestore.collection('users').doc(userId);

      final partsJson = parts.map((p) => p.toJson()).toList();
      final templatesJson = templates.map((t) => t.toJson()).toList();

      final memosJson = <String, dynamic>{};
      allMemos.forEach((space, memoMap) {
        final spaceMap = <String, String>{};
        memoMap.forEach((ch, memo) {
          spaceMap[ch.toString()] = memo;
        });
        memosJson[space] = spaceMap;
      });

      await docRef.set({
        'spaces': spaces,
        'parts': partsJson,
        'memos': memosJson,
        'templates': templatesJson,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
    } catch (e) {
      debugPrint('Firestore Save Error: $e');
      final errStr = e.toString().toLowerCase();
      if (errStr.contains('permission') || errStr.contains('denied') || errStr.contains('権限')) {
        throw Exception('Firebase Console の Firestore「ルール」で書き込み権限が許可されていません。\nFirestoreの「ルール」タブでアクセス許可を設定してください。');
      }
      rethrow;
    }
  }

  Future<CloudBackupData?> loadFromCloud(String userId) async {
    try {
      final docRef = _firestore.collection('users').doc(userId);
      final snapshot = await docRef.get();

      if (!snapshot.exists || snapshot.data() == null) {
        return null;
      }

      final data = snapshot.data()!;
      final spaces = (data['spaces'] as List<dynamic>?)
              ?.map((e) => e.toString())
              .toList() ??
          ['スペース1'];

      final parts = (data['parts'] as List<dynamic>?)
              ?.map((e) => PartItem.fromJson(Map<String, dynamic>.from(e as Map)))
              .toList() ??
          [];

      final rawTemplates = data['templates'] as List<dynamic>? ??
          data['presets'] as List<dynamic>? ??
          [];
      final templates = rawTemplates
          .map((e) => BlueprintTemplate.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();

      final rawMemos = data['memos'] as Map<String, dynamic>? ?? {};
      final allMemos = <String, Map<int, String>>{};
      rawMemos.forEach((space, inner) {
        if (inner is Map) {
          final memoMap = <int, String>{};
          inner.forEach((k, v) {
            final ch = int.tryParse(k.toString());
            if (ch != null) {
              memoMap[ch] = v.toString();
            }
          });
          allMemos[space] = memoMap;
        }
      });

      final timestamp = data['updatedAt'] as Timestamp?;
      final updatedAt = timestamp?.toDate() ?? DateTime.now();

      return CloudBackupData(
        spaces: spaces,
        parts: parts,
        allMemos: allMemos,
        templates: templates,
        updatedAt: updatedAt,
      );
    } catch (e) {
      debugPrint('Firestore Load Error: $e');
      final errStr = e.toString().toLowerCase();
      if (errStr.contains('permission') || errStr.contains('denied') || errStr.contains('権限')) {
        throw Exception('Firebase Console の Firestore「ルール」で読み取り権限が許可されていません。\nFirestoreの「ルール」タブでアクセス許可を設定してください。');
      }
      rethrow;
    }
  }
}
