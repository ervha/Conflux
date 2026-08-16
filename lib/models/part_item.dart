import '../core/constants/cube_constants.dart';
import 'connect_item.dart';

class PartItem {
  final String id;
  final String space;
  final String partName;
  final String cubeType;
  final String tag;
  final String description;

  final int delaySeconds;
  final int targetCount;
  final int timerSeconds;
  final int timerSendSeconds;
  final String textEffect;
  final String soundEffect;
  final int teleportNum;
  final String mineDirection;
  final int mineReturnTime;
  final int mineDistance;
  final String actionType;

  final bool isVisible;
  final bool isTouchable;
  final bool isAccessible;
  final bool initialDisabled;

  final double x;
  final double y;

  final List<ConnectItem> connects;

  PartItem({
    required this.id,
    required this.space,
    required this.partName,
    required this.cubeType,
    this.tag = '',
    this.description = '',
    this.delaySeconds = 1,
    this.targetCount = 2,
    this.timerSeconds = 10,
    this.timerSendSeconds = 0,
    this.textEffect = 'GOAL',
    this.soundEffect = '正解',
    this.teleportNum = 1,
    this.mineDirection = '移動しない',
    this.mineReturnTime = 3,
    this.mineDistance = 5,
    this.actionType = '設定しない',
    this.isVisible = true,
    this.isTouchable = true,
    this.isAccessible = true,
    this.initialDisabled = false,
    this.x = 100.0,
    this.y = 100.0,
    List<ConnectItem>? connects,
  }) : connects = connects ?? [];

  List<String> get tagList {
    if (tag.trim().isEmpty) return [];
    return tag
        .split(RegExp(r'[,、\s]+'))
        .map((e) => e.trim())
        .where((e) => e.isNotEmpty)
        .toList();
  }

  List<ConnectItem> get sendConnects =>
      connects.where((c) => c.isSend).toList();

  List<ConnectItem> get receiveConnects =>
      connects.where((c) => c.isReceive).toList();

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'space': space,
      'partName': partName,
      'cubeType': cubeType,
      'tag': tag,
      'description': description,
      'delaySeconds': delaySeconds,
      'targetCount': targetCount,
      'timerSeconds': timerSeconds,
      'timerSendSeconds': timerSendSeconds,
      'textEffect': textEffect,
      'soundEffect': soundEffect,
      'teleportNum': teleportNum,
      'mineDirection': mineDirection,
      'mineReturnTime': mineReturnTime,
      'mineDistance': mineDistance,
      'actionType': actionType,
      'isVisible': isVisible,
      'isTouchable': isTouchable,
      'isAccessible': isAccessible,
      'initialDisabled': initialDisabled,
      'x': x,
      'y': y,
      'connects': connects.map((c) => c.toJson()).toList(),
    };
  }

  factory PartItem.fromJson(Map<String, dynamic> json) {
    final rawConnects = json['connects'] as List<dynamic>? ?? [];
    final parsedConnects = rawConnects
        .map((e) => ConnectItem.fromJson(e as Map<String, dynamic>))
        .toList();

    final cube = json['cubeType']?.toString() ??
        json['cube_type']?.toString() ??
        json['cube']?.toString() ??
        CubeType.commonOther;

    final name = json['partName']?.toString() ??
        json['part_name']?.toString() ??
        json['name']?.toString() ??
        '';

    return PartItem(
      id: json['id']?.toString() ?? DateTime.now().microsecondsSinceEpoch.toString(),
      space: json['space']?.toString() ?? 'スペース1',
      partName: name,
      cubeType: cube,
      tag: json['tag']?.toString() ?? '',
      description: json['description']?.toString() ??
          json['comment']?.toString() ??
          '',
      delaySeconds: int.tryParse(json['delaySeconds']?.toString() ??
              json['delay']?.toString() ??
              '1') ??
          1,
      targetCount: int.tryParse(json['targetCount']?.toString() ??
              json['target_count']?.toString() ??
              '2') ??
          2,
      timerSeconds: int.tryParse(json['timerSeconds']?.toString() ??
              json['timer_seconds']?.toString() ??
              '10') ??
          10,
      timerSendSeconds: int.tryParse(json['timerSendSeconds']?.toString() ??
              json['timer_send_seconds']?.toString() ??
              '0') ??
          0,
      textEffect: json['textEffect']?.toString() ??
          json['text_effect']?.toString() ??
          'GOAL',
      soundEffect: json['soundEffect']?.toString() ??
          json['sound_effect']?.toString() ??
          '正解',
      teleportNum: int.tryParse(json['teleportNum']?.toString() ??
              json['teleport_num']?.toString() ??
              '1') ??
          1,
      mineDirection: json['mineDirection']?.toString() ??
          json['mine_direction']?.toString() ??
          '移動しない',
      mineReturnTime: int.tryParse(json['mineReturnTime']?.toString() ??
              json['mine_return_time']?.toString() ??
              '3') ??
          3,
      mineDistance: int.tryParse(json['mineDistance']?.toString() ??
              json['mine_distance']?.toString() ??
              '5') ??
          5,
      actionType: json['actionType']?.toString() ??
          json['action_type']?.toString() ??
          '設定しない',
      isVisible: json['isVisible'] == true ||
          json['is_visible'] == 1 ||
          json['is_visible'] == true ||
          (json['isVisible'] == null && !CubeType.isArea(cube)),
      isTouchable: json['isTouchable'] == true ||
          json['is_touchable'] == 1 ||
          json['is_touchable'] == true ||
          json['isTouchable'] == null,
      isAccessible: json['isAccessible'] == true ||
          json['is_accessible'] == 1 ||
          json['is_accessible'] == true ||
          json['isAccessible'] == null,
      initialDisabled: json['initialDisabled'] == true ||
          json['initial_disabled'] == 1 ||
          json['initial_disabled'] == true ||
          (json['initialDisabled'] == null && CubeType.isArea(cube)),
      x: double.tryParse(json['x']?.toString() ?? '100') ?? 100.0,
      y: double.tryParse(json['y']?.toString() ?? '100') ?? 100.0,
      connects: parsedConnects,
    );
  }

  PartItem copyWith({
    String? id,
    String? space,
    String? partName,
    String? cubeType,
    String? tag,
    String? description,
    int? delaySeconds,
    int? targetCount,
    int? timerSeconds,
    int? timerSendSeconds,
    String? textEffect,
    String? soundEffect,
    int? teleportNum,
    String? mineDirection,
    int? mineReturnTime,
    int? mineDistance,
    String? actionType,
    bool? isVisible,
    bool? isTouchable,
    bool? isAccessible,
    bool? initialDisabled,
    double? x,
    double? y,
    List<ConnectItem>? connects,
  }) {
    return PartItem(
      id: id ?? this.id,
      space: space ?? this.space,
      partName: partName ?? this.partName,
      cubeType: cubeType ?? this.cubeType,
      tag: tag ?? this.tag,
      description: description ?? this.description,
      delaySeconds: delaySeconds ?? this.delaySeconds,
      targetCount: targetCount ?? this.targetCount,
      timerSeconds: timerSeconds ?? this.timerSeconds,
      timerSendSeconds: timerSendSeconds ?? this.timerSendSeconds,
      textEffect: textEffect ?? this.textEffect,
      soundEffect: soundEffect ?? this.soundEffect,
      teleportNum: teleportNum ?? this.teleportNum,
      mineDirection: mineDirection ?? this.mineDirection,
      mineReturnTime: mineReturnTime ?? this.mineReturnTime,
      mineDistance: mineDistance ?? this.mineDistance,
      actionType: actionType ?? this.actionType,
      isVisible: isVisible ?? this.isVisible,
      isTouchable: isTouchable ?? this.isTouchable,
      isAccessible: isAccessible ?? this.isAccessible,
      initialDisabled: initialDisabled ?? this.initialDisabled,
      x: x ?? this.x,
      y: y ?? this.y,
      connects: connects ?? List.from(this.connects),
    );
  }
}
