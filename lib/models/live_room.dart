enum RoomRole {
  owner,
  editor,
  viewer,
}

class LiveRoom {
  final String roomId;
  final String roomName;
  final String ownerId;
  final String editCode;
  final String viewCode;
  final RoomRole currentRole;
  final DateTime updatedAt;
  final String lastUpdatedBy;

  final DateTime? expiresAt;

  LiveRoom({
    required this.roomId,
    required this.roomName,
    required this.ownerId,
    required this.editCode,
    required this.viewCode,
    required this.currentRole,
    required this.updatedAt,
    this.expiresAt,
    this.lastUpdatedBy = '',
  });

  bool get isOwner => currentRole == RoomRole.owner;

  bool get canEdit =>
      currentRole == RoomRole.owner || currentRole == RoomRole.editor;

  int get remainingDays {
    if (expiresAt == null) return 7;
    final diff = expiresAt!.difference(DateTime.now()).inDays;
    return diff < 0 ? 0 : diff;
  }

  Map<String, dynamic> toJson() {
    return {
      'roomId': roomId,
      'roomName': roomName,
      'ownerId': ownerId,
      'editCode': editCode,
      'viewCode': viewCode,
      'updatedAt': updatedAt.toIso8601String(),
      'expiresAt': expiresAt?.toIso8601String(),
      'lastUpdatedBy': lastUpdatedBy,
    };
  }

  factory LiveRoom.fromMap(Map<String, dynamic> map, {required RoomRole role}) {
    DateTime? exp;
    final rawExp = map['expiresAt'];
    if (rawExp != null) {
      if (rawExp is DateTime) {
        exp = rawExp;
      } else {
        exp = DateTime.tryParse(rawExp.toString());
      }
    }

    DateTime upTime = DateTime.now();
    final rawUp = map['updatedAt'];
    if (rawUp != null) {
      if (rawUp is DateTime) {
        upTime = rawUp;
      } else {
        upTime = DateTime.tryParse(rawUp.toString()) ?? DateTime.now();
      }
    }

    return LiveRoom(
      roomId: map['roomId']?.toString() ?? '',
      roomName: map['roomName']?.toString() ?? '共有スペース',
      ownerId: map['ownerId']?.toString() ?? '',
      editCode: map['editCode']?.toString() ?? '',
      viewCode: map['viewCode']?.toString() ?? '',
      currentRole: role,
      updatedAt: upTime,
      expiresAt: exp ?? upTime.add(const Duration(days: 7)),
      lastUpdatedBy: map['lastUpdatedBy']?.toString() ?? '',
    );
  }
}
