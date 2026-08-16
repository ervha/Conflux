import 'part_item.dart';

class BlueprintPreset {
  final String id;
  final String title;
  final String category;
  final String description;
  final List<PartItem> parts;
  final Map<int, String> channelMemos;

  BlueprintPreset({
    required this.id,
    required this.title,
    required this.category,
    required this.description,
    required this.parts,
    this.channelMemos = const {},
  });

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'title': title,
      'category': category,
      'description': description,
      'parts': parts.map((p) => p.toJson()).toList(),
      'channelMemos': channelMemos.map((k, v) => MapEntry(k.toString(), v)),
    };
  }

  factory BlueprintPreset.fromJson(Map<String, dynamic> json) {
    final rawParts = (json['parts'] as List<dynamic>?) ?? [];
    final rawMemos = (json['channelMemos'] as Map<String, dynamic>?) ?? {};

    final memos = <int, String>{};
    for (final entry in rawMemos.entries) {
      final ch = int.tryParse(entry.key);
      if (ch != null) {
        memos[ch] = entry.value.toString();
      }
    }

    return BlueprintPreset(
      id: json['id'] as String? ?? '',
      title: json['title'] as String? ?? '名称未設定',
      category: json['category'] as String? ?? '一般',
      description: json['description'] as String? ?? '',
      parts: rawParts
          .map((p) => PartItem.fromJson(p as Map<String, dynamic>))
          .toList(),
      channelMemos: memos,
    );
  }
}
