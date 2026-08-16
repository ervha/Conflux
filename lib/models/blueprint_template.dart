import 'part_item.dart';

class BlueprintTemplate {
  final String id;
  final String name;
  final String description;
  final String category;
  final List<PartItem> parts;
  final DateTime createdAt;

  BlueprintTemplate({
    required this.id,
    required this.name,
    required this.description,
    required this.category,
    required this.parts,
    DateTime? createdAt,
  }) : createdAt = createdAt ?? DateTime.now();

  bool get isSinglePart => parts.length == 1;

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'name': name,
      'description': description,
      'category': category,
      'parts': parts.map((p) => p.toJson()).toList(),
      'createdAt': createdAt.toIso8601String(),
    };
  }

  factory BlueprintTemplate.fromJson(Map<String, dynamic> json) {
    final rawParts = json['parts'] as List<dynamic>? ?? [];
    return BlueprintTemplate(
      id: json['id'] as String? ?? DateTime.now().millisecondsSinceEpoch.toString(),
      name: json['name'] as String? ?? json['title'] as String? ?? '無題のテンプレート',
      description: json['description'] as String? ?? '',
      category: json['category'] as String? ?? '一般',
      parts: rawParts
          .map((e) => PartItem.fromJson(e as Map<String, dynamic>))
          .toList(),
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'] as String) ?? DateTime.now()
          : DateTime.now(),
    );
  }

  BlueprintTemplate copyWith({
    String? id,
    String? name,
    String? description,
    String? category,
    List<PartItem>? parts,
    DateTime? createdAt,
  }) {
    return BlueprintTemplate(
      id: id ?? this.id,
      name: name ?? this.name,
      description: description ?? this.description,
      category: category ?? this.category,
      parts: parts ?? this.parts,
      createdAt: createdAt ?? this.createdAt,
    );
  }
}
