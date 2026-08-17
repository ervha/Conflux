import 'dart:async';
import 'dart:math';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';
import '../models/live_room.dart';
import '../models/part_item.dart';

class LiveRoomSyncPayload {
  final LiveRoom room;
  final List<PartItem> parts;
  final Map<int, String> channelMemos;

  LiveRoomSyncPayload({
    required this.room,
    required this.parts,
    required this.channelMemos,
  });
}

class LiveRoomService {
  FirebaseFirestore? get _firestore {
    if (Firebase.apps.isEmpty) return null;
    try {
      return FirebaseFirestore.instance;
    } catch (_) {
      return null;
    }
  }

  bool get isAvailable => Firebase.apps.isNotEmpty && _firestore != null;

  StreamSubscription<DocumentSnapshot>? _roomSubscription;

  static String generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    final rand = Random();
    return List.generate(6, (index) => chars[rand.nextInt(chars.length)]).join();
  }

  static String generatePasscode() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    final rand = Random();
    return List.generate(6, (index) => chars[rand.nextInt(chars.length)]).join();
  }

  static String buildShareUrl({
    required String roomId,
    required String code,
    required bool isEdit,
    String baseUrl = 'https://ngs.reiun.com/',
  }) {
    final param = isEdit ? 'edit' : 'view';
    return '$baseUrl?room=$roomId&$param=$code';
  }

  Future<LiveRoom> createRoom({
    required String spaceName,
    required String ownerId,
    required List<PartItem> initialParts,
    required Map<int, String> initialMemos,
  }) async {
    final firestore = _firestore;
    if (firestore == null) {
      throw Exception('Firebaseが初期化されていないため、ルームを作成できません。');
    }

    final roomId = generateRoomCode();
    final editCode = generatePasscode();
    final viewCode = generatePasscode();

    final room = LiveRoom(
      roomId: roomId,
      roomName: spaceName,
      ownerId: ownerId,
      editCode: editCode,
      viewCode: viewCode,
      currentRole: RoomRole.owner,
      updatedAt: DateTime.now(),
      lastUpdatedBy: ownerId,
    );

    final partsJson = initialParts.map((p) => p.toJson()).toList();
    final memosJson = <String, String>{};
    initialMemos.forEach((ch, memo) {
      memosJson[ch.toString()] = memo;
    });

    try {
      final now = DateTime.now();
      final expiresAt = now.add(const Duration(days: 7));
      final docRef = firestore.collection('rooms').doc(roomId);

      await docRef.set({
        'roomId': roomId,
        'roomName': spaceName,
        'ownerId': ownerId,
        'editCode': editCode,
        'viewCode': viewCode,
        'parts': partsJson,
        'memos': memosJson,
        'updatedAt': FieldValue.serverTimestamp(),
        'expiresAt': Timestamp.fromDate(expiresAt),
        'lastUpdatedBy': ownerId,
      });

      return room;
    } catch (e) {
      final errStr = e.toString().toLowerCase();
      if (errStr.contains('permission') ||
          errStr.contains('denied') ||
          errStr.contains('権限')) {
        throw Exception(
            'Firestoreの書き込み権限がありません。\nFirebase Console の Firestore「ルール」で\nmatch /rooms/{roomId} { allow read, write: if true; }\nを設定してください。');
      } else if (errStr.contains('network') || errStr.contains('unavailable')) {
        throw Exception('ネットワーク接続エラーが発生しました。インターネット接続をご確認ください。');
      }
      throw Exception('ルーム作成に失敗しました: $e');
    }
  }

  Future<LiveRoomSyncPayload> joinRoom({
    required String roomId,
    String? enteredPasscode,
    String? currentUserId,
    bool isKnownOwner = false,
  }) async {
    final firestore = _firestore;
    if (firestore == null) {
      throw Exception('Firebaseが初期化されていないため、ルームに参加できません。');
    }

    final cleanRoomId = roomId.trim().toUpperCase();
    final docRef = firestore.collection('rooms').doc(cleanRoomId);
    DocumentSnapshot<Map<String, dynamic>> snapshot;
    try {
      snapshot = await docRef.get();
    } catch (e) {
      final errStr = e.toString().toLowerCase();
      if (errStr.contains('permission') ||
          errStr.contains('denied') ||
          errStr.contains('権限')) {
        throw Exception(
            'Firestoreの読み取り権限がありません。\nFirebase Console の Firestore「ルール」をご確認ください。');
      } else if (errStr.contains('network') || errStr.contains('unavailable')) {
        throw Exception('ネットワーク接続エラーが発生しました。インターネット接続をご確認ください。');
      }
      throw Exception('ルームへのアクセスに失敗しました: $e');
    }

    if (!snapshot.exists || snapshot.data() == null) {
      throw Exception('ルームID「$cleanRoomId」が見つかりませんでした。');
    }

    final data = snapshot.data()!;

    final dynamic rawExpiresAt = data['expiresAt'];
    final dynamic rawUpdatedAt = data['updatedAt'];
    DateTime? expireTime;
    if (rawExpiresAt is Timestamp) {
      expireTime = rawExpiresAt.toDate();
    } else if (rawUpdatedAt is Timestamp) {
      expireTime = rawUpdatedAt.toDate().add(const Duration(days: 7));
    }

    if (expireTime != null && DateTime.now().isAfter(expireTime)) {
      try {
        await docRef.delete();
      } catch (_) {}
      throw Exception('このルームは有効期限（7日間）が経過したため自動削除されました。');
    }

    final ownerId = data['ownerId']?.toString() ?? '';
    final editCode = data['editCode']?.toString() ?? '';
    final viewCode = data['viewCode']?.toString() ?? '';

    RoomRole role = RoomRole.viewer;
    final code = enteredPasscode?.trim() ?? '';

    if (isKnownOwner ||
        (currentUserId != null &&
            currentUserId.isNotEmpty &&
            currentUserId == ownerId)) {
      role = RoomRole.owner;
    } else if (code.isNotEmpty && code == editCode) {
      role = RoomRole.editor;
    } else if (code.isNotEmpty && code == viewCode) {
      role = RoomRole.viewer;
    } else if (code.isEmpty) {
      role = RoomRole.viewer;
    } else {
      throw Exception('パスコードが正しくありません。');
    }

    final room = LiveRoom.fromMap(data, role: role);

    final parts = (data['parts'] as List<dynamic>?)
            ?.map((e) => PartItem.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList() ??
        [];

    final rawMemos = data['memos'] as Map<String, dynamic>? ?? {};
    final memos = <int, String>{};
    rawMemos.forEach((k, v) {
      final ch = int.tryParse(k.toString());
      if (ch != null) {
        memos[ch] = v.toString();
      }
    });

    return LiveRoomSyncPayload(
      room: room,
      parts: parts,
      channelMemos: memos,
    );
  }

  void subscribeToRoom({
    required String roomId,
    required RoomRole currentRole,
    required Function(LiveRoomSyncPayload) onUpdate,
    required Function(dynamic error) onError,
  }) {
    final firestore = _firestore;
    if (firestore == null) return;

    _roomSubscription?.cancel();
    final docRef = firestore.collection('rooms').doc(roomId);

    _roomSubscription = docRef.snapshots().listen(
      (snapshot) {
        if (!snapshot.exists || snapshot.data() == null) return;
        final data = snapshot.data()!;

        final room = LiveRoom.fromMap(data, role: currentRole);
        final parts = (data['parts'] as List<dynamic>?)
                ?.map((e) =>
                    PartItem.fromJson(Map<String, dynamic>.from(e as Map)))
                .toList() ??
            [];

        final rawMemos = data['memos'] as Map<String, dynamic>? ?? {};
        final memos = <int, String>{};
        rawMemos.forEach((k, v) {
          final ch = int.tryParse(k.toString());
          if (ch != null) {
            memos[ch] = v.toString();
          }
        });

        onUpdate(LiveRoomSyncPayload(
          room: room,
          parts: parts,
          channelMemos: memos,
        ));
      },
      onError: onError,
    );
  }

  Future<void> syncChangesToRoom({
    required String roomId,
    required List<PartItem> parts,
    required Map<int, String> channelMemos,
    required String updatedBy,
  }) async {
    final firestore = _firestore;
    if (firestore == null) return;

    final partsJson = parts.map((p) => p.toJson()).toList();
    final memosJson = <String, String>{};
    channelMemos.forEach((ch, memo) {
      memosJson[ch.toString()] = memo;
    });

    final docRef = firestore.collection('rooms').doc(roomId);
    await docRef.set({
      'parts': partsJson,
      'memos': memosJson,
      'updatedAt': FieldValue.serverTimestamp(),
      'expiresAt': Timestamp.fromDate(DateTime.now().add(const Duration(days: 7))),
      'lastUpdatedBy': updatedBy,
    }, SetOptions(merge: true));
  }

  Future<List<LiveRoom>> fetchMyRooms({
    required String ownerId,
    List<String> knownRoomIds = const [],
  }) async {
    final firestore = _firestore;
    if (firestore == null) return [];

    final resultRooms = <LiveRoom>[];
    final roomIdsToFetch = <String>{...knownRoomIds};

    try {
      if (ownerId.isNotEmpty) {
        final querySnapshot = await firestore
            .collection('rooms')
            .where('ownerId', isEqualTo: ownerId)
            .get();
        for (final doc in querySnapshot.docs) {
          roomIdsToFetch.add(doc.id);
        }
      }
    } catch (_) {}

    for (final rId in roomIdsToFetch) {
      try {
        final docRef = firestore.collection('rooms').doc(rId);
        final snap = await docRef.get();
        if (!snap.exists || snap.data() == null) continue;

        final data = snap.data()!;
        final dynamic rawExpiresAt = data['expiresAt'];
        final dynamic rawUpdatedAt = data['updatedAt'];
        DateTime? expireTime;
        if (rawExpiresAt is Timestamp) {
          expireTime = rawExpiresAt.toDate();
        } else if (rawUpdatedAt is Timestamp) {
          expireTime = rawUpdatedAt.toDate().add(const Duration(days: 7));
        }

        if (expireTime != null && DateTime.now().isAfter(expireTime)) {
          try {
            await docRef.delete();
          } catch (_) {}
          continue;
        }

        final room = LiveRoom.fromMap(data, role: RoomRole.owner);
        resultRooms.add(room);
      } catch (_) {}
    }

    resultRooms.sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
    return resultRooms;
  }

  Future<void> deleteRoom(String roomId) async {
    final firestore = _firestore;
    if (firestore == null) return;
    try {
      final docRef = firestore.collection('rooms').doc(roomId.trim().toUpperCase());
      await docRef.delete();
    } catch (e) {
      debugPrint('Error deleting room: $e');
      rethrow;
    }
  }

  Future<void> leaveRoom() async {
    await _roomSubscription?.cancel();
    _roomSubscription = null;
  }
}
