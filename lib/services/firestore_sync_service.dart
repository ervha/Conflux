import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';
import '../models/part_item.dart';

class CloudBackupData {
  final List<String> spaces;
  final List<PartItem> parts;
  final Map<String, Map<int, String>> allMemos;
  final DateTime updatedAt;

  CloudBackupData({
    required this.spaces,
    required this.parts,
    required this.allMemos,
    required this.updatedAt,
  });
}

class FirestoreSyncService {
  FirebaseFirestore? get _firestore {
    if (Firebase.apps.isEmpty) return null;
    try {
      return FirebaseFirestore.instance;
    } catch (_) {
      return null;
    }
  }

  bool get isFirestoreAvailable => Firebase.apps.isNotEmpty && _firestore != null;

  Future<void> saveToCloud({
    required String userId,
    required List<String> spaces,
    required List<PartItem> parts,
    required Map<String, Map<int, String>> allMemos,
  }) async {
    final firestore = _firestore;
    if (firestore == null) {
      throw Exception('Firebaseが初期化されていないため、クラウド保存は現在利用できません。');
    }

    try {
      final docRef = firestore.collection('users').doc(userId);

      final partsJson = parts.map((p) => p.toJson()).toList();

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
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
    } catch (e) {
      debugPrint('Firestore Save Error: $e');
      final errStr = e.toString().toLowerCase();
      if (errStr.contains('permission') ||
          errStr.contains('denied') ||
          errStr.contains('権限')) {
        throw Exception(
            'Firebase Console の Firestore「ルール」で書き込み権限が許可されていません。\nFirestoreの「ルール」タブでアクセス許可を設定してください。');
      }
      rethrow;
    }
  }

  Future<CloudBackupData?> loadFromCloud(String userId) async {
    final firestore = _firestore;
    if (firestore == null) {
      return null;
    }

    try {
      final docRef = firestore.collection('users').doc(userId);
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

      DateTime updatedAt = DateTime.now();
      if (data['updatedAt'] is Timestamp) {
        updatedAt = (data['updatedAt'] as Timestamp).toDate();
      }

      return CloudBackupData(
        spaces: spaces,
        parts: parts,
        allMemos: allMemos,
        updatedAt: updatedAt,
      );
    } catch (e) {
      debugPrint('Firestore Load Error: $e');
      rethrow;
    }
  }
}
