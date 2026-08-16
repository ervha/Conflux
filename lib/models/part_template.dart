import '../core/constants/cube_constants.dart';
import 'connect_item.dart';

class PartTemplate {
  final String name;
  final String partName;
  final String cubeType;
  final String tag;
  final String description;
  final List<ConnectItem> connects;

  PartTemplate({
    required this.name,
    this.partName = '',
    this.cubeType = CubeType.commonOther,
    this.tag = '',
    this.description = '',
    List<ConnectItem>? connects,
  }) : connects = connects ?? [];

  Map<String, dynamic> toJson() {
    return {
      'name': name,
      'partName': partName,
      'cube': cubeType,
      'tag': tag,
      'description': description,
      'connects': connects.map((c) => c.toJson()).toList(),
    };
  }

  factory PartTemplate.fromJson(String templateName, Map<String, dynamic> json) {
    final rawConnects = json['connects'] as List<dynamic>? ?? [];
    final parsedConnects = rawConnects
        .map((e) => ConnectItem.fromJson(e as Map<String, dynamic>))
        .toList();

    return PartTemplate(
      name: templateName,
      partName: json['partName']?.toString() ??
          json['part_name']?.toString() ??
          '',
      cubeType: json['cube']?.toString() ??
          json['cubeType']?.toString() ??
          CubeType.commonOther,
      tag: json['tag']?.toString() ?? '',
      description: json['description']?.toString() ?? '',
      connects: parsedConnects,
    );
  }
}
