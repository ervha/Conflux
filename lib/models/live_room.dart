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

  LiveRoom({
    required this.roomId,
    required this.roomName,
    required this.ownerId,
    required this.editCode,
    required this.viewCode,
    required this.currentRole,
    required this.updatedAt,
    this.lastUpdatedBy = '',
  });

  bool get isOwner => currentRole == RoomRole.owner;

  bool get canEdit =>
      currentRole == RoomRole.owner || currentRole == RoomRole.editor;

  Map<String, dynamic> toJson() {
    return {
      'roomId': roomId,
      'roomName': roomName,
      'ownerId': ownerId,
      'editCode': editCode,
      'viewCode': viewCode,
      'updatedAt': updatedAt.toIso8601String(),
      'lastUpdatedBy': lastUpdatedBy,
    };
  }

  factory LiveRoom.fromMap(Map<String, dynamic> map, {required RoomRole role}) {
    return LiveRoom(
      roomId: map['roomId']?.toString() ?? '',
      roomName: map['roomName']?.toString() ?? '共有スペース',
      ownerId: map['ownerId']?.toString() ?? '',
      editCode: map['editCode']?.toString() ?? '',
      viewCode: map['viewCode']?.toString() ?? '',
      currentRole: role,
      updatedAt: map['updatedAt'] != null
          ? DateTime.tryParse(map['updatedAt'].toString()) ?? DateTime.now()
          : DateTime.now(),
      lastUpdatedBy: map['lastUpdatedBy']?.toString() ?? '',
    );
  }
}
