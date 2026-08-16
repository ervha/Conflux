import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:uuid/uuid.dart';
import '../core/utils/auto_layout_utils.dart';
import '../core/utils/circuit_analyzer_utils.dart';
import '../core/utils/circuit_group_utils.dart';
import '../core/utils/file_io_utils.dart';
import '../core/utils/validation_utils.dart';
import '../models/blueprint_template.dart';
import '../models/channel_info.dart';
import '../models/part_item.dart';
import '../repositories/connect_repository.dart';

class ConnectProvider extends ChangeNotifier {
  final ConnectRepository _repository;
  final Uuid _uuid = const Uuid();

  List<String> _spaces = ['スペース1'];
  String _currentSpace = 'スペース1';
  List<PartItem> _parts = [];
  List<BlueprintTemplate> _templates = [];
  List<String> _tags = [];
  Map<String, Map<int, String>> _allChannelMemos = {};
  ThemeMode _themeMode = ThemeMode.system;

  String _searchQuery = '';
  String? _selectedTagFilter;
  String? _selectedCubeTypeFilter;
  String _sortBy = 'default';
  int? _focusedChannel;

  final List<List<PartItem>> _undoStack = [];
  final List<List<PartItem>> _redoStack = [];

  ConnectProvider(this._repository) {
    _loadAll();
  }

  List<String> get spaces => _spaces;
  String get currentSpace => _currentSpace;
  List<PartItem> get allParts => _parts;
  List<BlueprintTemplate> get templates => _templates;
  List<BlueprintTemplate> get allTemplates => _templates;
  List<String> get tags => _tags;
  Map<String, Map<int, String>> get allChannelMemos => _allChannelMemos;
  ThemeMode get themeMode => _themeMode;
  String get searchQuery => _searchQuery;
  String? get selectedTagFilter => _selectedTagFilter;
  String? get selectedCubeTypeFilter => _selectedCubeTypeFilter;
  String get sortBy => _sortBy;
  int? get focusedChannel => _focusedChannel;
  bool get canUndo => _undoStack.isNotEmpty;
  bool get canRedo => _redoStack.isNotEmpty;

  List<PartItem> get currentSpaceParts {
    return _parts.where((p) => p.space == _currentSpace).toList();
  }

  List<PartItem> get filteredParts {
    var list = currentSpaceParts.where((p) {
      if (_selectedTagFilter != null && _selectedTagFilter!.isNotEmpty) {
        if (!p.tagList.contains(_selectedTagFilter)) {
          return false;
        }
      }

      if (_selectedCubeTypeFilter != null && _selectedCubeTypeFilter!.isNotEmpty) {
        if (p.cubeType != _selectedCubeTypeFilter) {
          return false;
        }
      }

      if (_searchQuery.trim().isEmpty) return true;
      final q = _searchQuery.toLowerCase().trim();

      final inName = p.partName.toLowerCase().contains(q);
      final inCube = p.cubeType.toLowerCase().contains(q);
      final inTag = p.tag.toLowerCase().contains(q);
      final inDesc = p.description.toLowerCase().contains(q);
      final inConnects = p.connects.any((c) =>
          c.formattedChannel.contains(q) ||
          c.label.toLowerCase().contains(q) ||
          c.typeLabel.toLowerCase().contains(q));

      return inName || inCube || inTag || inDesc || inConnects;
    }).toList();

    if (_sortBy == 'name') {
      list.sort((a, b) => a.partName.compareTo(b.partName));
    } else if (_sortBy == 'channel') {
      list.sort((a, b) {
        final aCh = a.connects.isNotEmpty ? a.connects.first.channelInt : 9999;
        final bCh = b.connects.isNotEmpty ? b.connects.first.channelInt : 9999;
        return aCh.compareTo(bCh);
      });
    }

    return list;
  }

  void _loadAll() {
    _spaces = _repository.loadSpaces();
    if (_spaces.isNotEmpty) {
      _currentSpace = _spaces.first;
    }
    _parts = _repository.loadParts();
    _templates = _repository.loadTemplates();
    _tags = _repository.loadTags();
    _allChannelMemos = _repository.loadAllChannelMemos();

    final themeStr = _repository.loadThemeMode();
    if (themeStr == 'light') {
      _themeMode = ThemeMode.light;
    } else if (themeStr == 'dark') {
      _themeMode = ThemeMode.dark;
    } else {
      _themeMode = ThemeMode.system;
    }

    notifyListeners();
  }

  void setFocusedChannel(int? channel) {
    _focusedChannel = channel;
    notifyListeners();
  }

  void _pushHistory() {
    if (_undoStack.length >= 20) {
      _undoStack.removeAt(0);
    }
    _undoStack.add(_parts.map((p) => p.copyWith()).toList());
    _redoStack.clear();
  }

  void undo() {
    if (!canUndo) return;
    _redoStack.add(_parts.map((p) => p.copyWith()).toList());
    _parts = _undoStack.removeLast();
    _repository.saveParts(_parts);
    notifyListeners();
  }

  void redo() {
    if (!canRedo) return;
    _undoStack.add(_parts.map((p) => p.copyWith()).toList());
    _parts = _redoStack.removeLast();
    _repository.saveParts(_parts);
    notifyListeners();
  }

  void setThemeMode(ThemeMode mode) {
    _themeMode = mode;
    final str = mode == ThemeMode.light
        ? 'light'
        : mode == ThemeMode.dark
            ? 'dark'
            : 'system';
    _repository.saveThemeMode(str);
    notifyListeners();
  }

  void setSearchQuery(String query) {
    _searchQuery = query;
    notifyListeners();
  }

  void setSelectedTagFilter(String? tag) {
    if (_selectedTagFilter == tag) {
      _selectedTagFilter = null;
    } else {
      _selectedTagFilter = tag;
    }
    notifyListeners();
  }

  void setSelectedCubeTypeFilter(String? cubeType) {
    if (_selectedCubeTypeFilter == cubeType) {
      _selectedCubeTypeFilter = null;
    } else {
      _selectedCubeTypeFilter = cubeType;
    }
    notifyListeners();
  }

  void setSortBy(String sortBy) {
    _sortBy = sortBy;
    notifyListeners();
  }

  void selectSpace(String spaceName) {
    if (_spaces.contains(spaceName)) {
      _currentSpace = spaceName;
      _searchQuery = '';
      _selectedTagFilter = null;
      _selectedCubeTypeFilter = null;
      notifyListeners();
    }
  }

  Future<void> addSpace(String newSpaceName) async {
    final trimmed = newSpaceName.trim();
    if (trimmed.isEmpty || _spaces.contains(trimmed)) return;
    _spaces.add(trimmed);
    _currentSpace = trimmed;
    await _repository.saveSpaces(_spaces);
    notifyListeners();
  }

  Future<void> cloneSpace(String sourceSpace, String newSpaceName) async {
    final trimmed = newSpaceName.trim();
    if (trimmed.isEmpty || _spaces.contains(trimmed)) return;

    _pushHistory();
    _spaces.add(trimmed);

    final sourceParts = _parts.where((p) => p.space == sourceSpace).toList();
    for (final p in sourceParts) {
      final newPartId = 'part_${_uuid.v4()}';
      final clonedConnects = p.connects.map((c) {
        return c.copyWith(id: 'conn_${_uuid.v4()}');
      }).toList();

      _parts.add(p.copyWith(
        id: newPartId,
        space: trimmed,
        connects: clonedConnects,
      ));
    }

    if (_allChannelMemos.containsKey(sourceSpace)) {
      _allChannelMemos[trimmed] = Map.from(_allChannelMemos[sourceSpace]!);
      await _repository.saveAllChannelMemos(_allChannelMemos);
    }

    _currentSpace = trimmed;
    await _repository.saveSpaces(_spaces);
    await _repository.saveParts(_parts);
    notifyListeners();
  }

  Future<void> renameSpace(String oldName, String newName) async {
    final trimmed = newName.trim();
    if (trimmed.isEmpty || _spaces.contains(trimmed) && trimmed != oldName) {
      return;
    }

    final index = _spaces.indexOf(oldName);
    if (index != -1) {
      _spaces[index] = trimmed;
    }

    _pushHistory();
    _parts = _parts.map((p) {
      if (p.space == oldName) {
        return p.copyWith(space: trimmed);
      }
      return p;
    }).toList();

    if (_currentSpace == oldName) {
      _currentSpace = trimmed;
    }

    await _repository.saveSpaces(_spaces);
    await _repository.saveParts(_parts);
    notifyListeners();
  }

  Future<void> deleteSpace(String spaceName) async {
    if (_spaces.length <= 1) return;
    _spaces.remove(spaceName);

    _pushHistory();
    _parts.removeWhere((p) => p.space == spaceName);

    if (_currentSpace == spaceName) {
      _currentSpace = _spaces.first;
    }

    await _repository.saveSpaces(_spaces);
    await _repository.saveParts(_parts);
    notifyListeners();
  }

  Offset findNonOverlappingPosition({String? space}) {
    final targetSpace = space ?? _currentSpace;
    final existing = _parts.where((p) => p.space == targetSpace).toList();
    if (existing.isEmpty) {
      return const Offset(120.0, 120.0);
    }

    const double nodeWidth = SimNodeMetrics.nodeWidth;
    const double colSpacing = nodeWidth + 60.0;
    const double rowSpacing = 240.0;
    const double startX = 120.0;
    const double startY = 120.0;

    final existingRects = existing.map((p) {
      final h = SimNodeMetrics.getNodeHeight(p);
      return Rect.fromLTWH(p.x - 20, p.y - 20, nodeWidth + 40, h + 40);
    }).toList();

    for (int row = 0; row < 100; row++) {
      for (int col = 0; col < 4; col++) {
        final candX = startX + (col * colSpacing);
        final candY = startY + (row * rowSpacing);
        final candRect = Rect.fromLTWH(candX, candY, nodeWidth, 140.0);

        final overlaps = existingRects.any((r) => r.overlaps(candRect));
        if (!overlaps) {
          return Offset(candX, candY);
        }
      }
    }

    double maxY = 0.0;
    for (final p in existing) {
      if (p.y > maxY) maxY = p.y;
    }
    return Offset(startX, maxY + rowSpacing);
  }

  Future<void> addPart(PartItem part) async {
    _pushHistory();
    PartItem partToAdd = part;
    if (part.x == 0 && part.y == 0) {
      final nonOverlap = findNonOverlappingPosition(space: part.space);
      partToAdd = part.copyWith(x: nonOverlap.dx, y: nonOverlap.dy);
    }
    _parts.add(partToAdd);
    _autoAddTags(partToAdd.tagList);
    await _repository.saveParts(_parts);
    notifyListeners();
  }

  Future<void> updatePart(PartItem updated) async {
    _pushHistory();
    final index = _parts.indexWhere((p) => p.id == updated.id);
    if (index != -1) {
      _parts[index] = updated;
      _autoAddTags(updated.tagList);
      await _repository.saveParts(_parts);
      notifyListeners();
    }
  }

  Future<void> updatePartPosition(String partId, double x, double y) async {
    final index = _parts.indexWhere((p) => p.id == partId);
    if (index != -1) {
      _parts[index] = _parts[index].copyWith(x: x, y: y);
      await _repository.saveParts(_parts);
      notifyListeners();
    }
  }

  Future<void> duplicatePart(PartItem source) async {
    _pushHistory();
    final newId = 'part_${_uuid.v4()}';
    final clonedConnects = source.connects.map((c) {
      return c.copyWith(id: 'conn_${_uuid.v4()}');
    }).toList();

    final nonOverlap = findNonOverlappingPosition(space: source.space);

    final duplicated = source.copyWith(
      id: newId,
      partName: '${source.partName} (複製)',
      x: nonOverlap.dx,
      y: nonOverlap.dy,
      connects: clonedConnects,
    );

    _parts.add(duplicated);
    await _repository.saveParts(_parts);
    notifyListeners();
  }

  Future<void> deletePart(String partId) async {
    _pushHistory();
    _parts.removeWhere((p) => p.id == partId);
    await _repository.saveParts(_parts);
    notifyListeners();
  }

  void _autoAddTags(List<String> newTags) {
    bool changed = false;
    for (final t in newTags) {
      if (!_tags.contains(t)) {
        _tags.add(t);
        changed = true;
      }
    }
    if (changed) {
      _repository.saveTags(_tags);
    }
  }

  Future<void> addTag(String tag) async {
    final trimmed = tag.trim();
    if (trimmed.isEmpty || _tags.contains(trimmed)) return;
    _tags.add(trimmed);
    await _repository.saveTags(_tags);
    notifyListeners();
  }

  Future<void> deleteTag(String tag) async {
    _tags.remove(tag);
    await _repository.saveTags(_tags);
    notifyListeners();
  }

  Future<void> clearAllTags() async {
    _tags.clear();
    await _repository.saveTags(_tags);
    notifyListeners();
  }

  Future<void> saveTemplate(BlueprintTemplate template) async {
    final existingIndex = _templates.indexWhere((t) => t.id == template.id || t.name == template.name);
    if (existingIndex != -1) {
      _templates[existingIndex] = template;
    } else {
      _templates.add(template);
    }
    await _repository.saveTemplates(_templates);
    notifyListeners();
  }

  Future<void> deleteTemplate(String id) async {
    _templates.removeWhere((t) => t.id == id || t.name == id);
    await _repository.saveTemplates(_templates);
    notifyListeners();
  }

  Future<void> savePartAsTemplate(PartItem part, {String? category, String? description}) async {
    final newId = 'tpl_${_uuid.v4()}';
    final template = BlueprintTemplate(
      id: newId,
      name: part.partName,
      description: description ?? part.description,
      category: category ?? (part.tagList.isNotEmpty ? part.tagList.first : 'パーツ'),
      parts: [part.copyWith(id: 'tpl_part_1', space: '')],
    );
    await saveTemplate(template);
  }

  Future<void> saveSpaceAsTemplate(String name, String category, String description) async {
    final newId = 'tpl_${_uuid.v4()}';
    final partsCopy = currentSpaceParts.map((p) => p.copyWith()).toList();

    final template = BlueprintTemplate(
      id: newId,
      name: name.trim().isEmpty ? 'マイテンプレート' : name.trim(),
      category: category.trim().isEmpty ? '回路設計図' : category.trim(),
      description: description.trim(),
      parts: partsCopy,
    );

    _templates.add(template);
    await _repository.saveTemplates(_templates);
    notifyListeners();
  }

  Future<void> applyTemplate(
    BlueprintTemplate template, {
    bool createNewSpace = false,
    String? newSpaceName,
  }) async {
    _pushHistory();
    String targetSpace = _currentSpace;

    if (createNewSpace && newSpaceName != null && newSpaceName.trim().isNotEmpty) {
      targetSpace = newSpaceName.trim();
      if (!_spaces.contains(targetSpace)) {
        _spaces.add(targetSpace);
      }
    }

    if (!createNewSpace && template.parts.isNotEmpty) {
      final basePos = findNonOverlappingPosition(space: targetSpace);
      double minX = template.parts.first.x;
      double minY = template.parts.first.y;
      for (final p in template.parts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
      }
      final offsetX = basePos.dx - minX;
      final offsetY = basePos.dy - minY;

      for (final p in template.parts) {
        final newPartId = 'part_${_uuid.v4()}';
        final clonedConnects = p.connects.map((c) {
          return c.copyWith(id: 'conn_${_uuid.v4()}');
        }).toList();

        _parts.add(p.copyWith(
          id: newPartId,
          space: targetSpace,
          x: p.x + offsetX,
          y: p.y + offsetY,
          connects: clonedConnects,
        ));
        _autoAddTags(p.tagList);
      }
    } else {
      for (final p in template.parts) {
        final newPartId = 'part_${_uuid.v4()}';
        final clonedConnects = p.connects.map((c) {
          return c.copyWith(id: 'conn_${_uuid.v4()}');
        }).toList();

        _parts.add(p.copyWith(
          id: newPartId,
          space: targetSpace,
          connects: clonedConnects,
        ));
        _autoAddTags(p.tagList);
      }
    }

    _currentSpace = targetSpace;
    await _repository.saveSpaces(_spaces);
    await _repository.saveParts(_parts);
    notifyListeners();
  }

  String exportCurrentSpaceAsBase64() {
    final payload = {
      'space': _currentSpace,
      'parts': currentSpaceParts.map((p) => p.toJson()).toList(),
      'channelMemos': _allChannelMemos[_currentSpace]?.map((k, v) => MapEntry(k.toString(), v)) ?? {},
    };
    final jsonStr = json.encode(payload);
    return base64Url.encode(utf8.encode(jsonStr));
  }

  Future<bool> importSpaceFromBase64(String base64Str, {String? spaceName}) async {
    try {
      final jsonStr = utf8.decode(base64Url.decode(base64Str.trim()));
      final payload = json.decode(jsonStr) as Map<String, dynamic>;

      _pushHistory();
      final targetSpace = spaceName ?? payload['space'] as String? ?? 'インポートスペース';
      if (!_spaces.contains(targetSpace)) {
        _spaces.add(targetSpace);
      }

      final rawParts = (payload['parts'] as List<dynamic>?) ?? [];
      for (final raw in rawParts) {
        final p = PartItem.fromJson(raw as Map<String, dynamic>);
        final newPartId = 'part_${_uuid.v4()}';
        final clonedConnects = p.connects.map((c) {
          return c.copyWith(id: 'conn_${_uuid.v4()}');
        }).toList();

        _parts.add(p.copyWith(
          id: newPartId,
          space: targetSpace,
          connects: clonedConnects,
        ));
        _autoAddTags(p.tagList);
      }

      final rawMemos = (payload['channelMemos'] as Map<String, dynamic>?) ?? {};
      if (rawMemos.isNotEmpty) {
        _allChannelMemos.putIfAbsent(targetSpace, () => {});
        for (final entry in rawMemos.entries) {
          final ch = int.tryParse(entry.key);
          if (ch != null) {
            _allChannelMemos[targetSpace]![ch] = entry.value.toString();
          }
        }
        await _repository.saveAllChannelMemos(_allChannelMemos);
      }

      _currentSpace = targetSpace;
      await _repository.saveSpaces(_spaces);
      await _repository.saveParts(_parts);
      notifyListeners();
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<bool> importJsonData(String jsonString) async {
    final result = FileIOUtils.parseJson(jsonString);
    if (result == null) return false;

    _pushHistory();
    final newSpaces = result['spaces'] as List<String>;
    final newParts = result['parts'] as List<PartItem>;

    for (final s in newSpaces) {
      if (!_spaces.contains(s)) {
        _spaces.add(s);
      }
    }
    _parts = newParts;
    if (!_spaces.contains(_currentSpace)) {
      _currentSpace = _spaces.first;
    }

    for (final p in _parts) {
      _autoAddTags(p.tagList);
    }

    await _repository.saveSpaces(_spaces);
    await _repository.saveParts(_parts);
    notifyListeners();
    return true;
  }

  Future<bool> importCsvData(String csvString) async {
    final imported = FileIOUtils.parseCsv(csvString);
    if (imported.isEmpty) return false;

    _pushHistory();
    for (final p in imported) {
      if (!_spaces.contains(p.space)) {
        _spaces.add(p.space);
      }
      _parts.add(p);
      _autoAddTags(p.tagList);
    }

    await _repository.saveSpaces(_spaces);
    await _repository.saveParts(_parts);
    notifyListeners();
    return true;
  }

  String exportJsonData() {
    return FileIOUtils.exportToJson(
      spaces: _spaces,
      parts: _parts,
    );
  }

  String exportCsvData() {
    return FileIOUtils.exportToCsv(currentSpaceParts);
  }

  String getChannelMemo(int channelNumber) {
    return _allChannelMemos[_currentSpace]?[channelNumber] ?? '';
  }

  Future<void> setChannelMemo(int channelNumber, String memo) async {
    _allChannelMemos.putIfAbsent(_currentSpace, () => {});
    final trimmed = memo.trim();
    if (trimmed.isEmpty) {
      _allChannelMemos[_currentSpace]!.remove(channelNumber);
    } else {
      _allChannelMemos[_currentSpace]![channelNumber] = trimmed;
    }
    await _repository.saveAllChannelMemos(_allChannelMemos);
    notifyListeners();
  }

  Future<int> shiftChannels({
    required int offset,
    int? fromChannel,
    int? toChannel,
  }) async {
    if (offset == 0) return 0;
    _pushHistory();

    int modifiedCount = 0;
    _parts = _parts.map((p) {
      if (p.space != _currentSpace) return p;

      bool partModified = false;
      final updatedConnects = p.connects.map((c) {
        final currentCh = c.channelInt;
        if (fromChannel != null && currentCh < fromChannel) return c;
        if (toChannel != null && currentCh > toChannel) return c;

        final newCh = (currentCh + offset).clamp(1, 999);
        if (newCh != currentCh) {
          partModified = true;
          modifiedCount++;
          return c.copyWith(channelNumber: newCh.toString().padLeft(3, '0'));
        }
        return c;
      }).toList();

      if (partModified) {
        return p.copyWith(connects: updatedConnects);
      }
      return p;
    }).toList();

    if (_allChannelMemos.containsKey(_currentSpace)) {
      final oldMemos = _allChannelMemos[_currentSpace]!;
      final newMemos = <int, String>{};
      for (final entry in oldMemos.entries) {
        final currentCh = entry.key;
        if ((fromChannel == null || currentCh >= fromChannel) &&
            (toChannel == null || currentCh <= toChannel)) {
          final newCh = (currentCh + offset).clamp(1, 999);
          newMemos[newCh] = entry.value;
        } else {
          newMemos[currentCh] = entry.value;
        }
      }
      _allChannelMemos[_currentSpace] = newMemos;
      await _repository.saveAllChannelMemos(_allChannelMemos);
    }

    await _repository.saveParts(_parts);
    notifyListeners();
    return modifiedCount;
  }

  Future<int> replaceChannel(int oldChannel, int newChannel) async {
    if (oldChannel == newChannel || newChannel < 1 || newChannel > 999) return 0;
    _pushHistory();

    int modifiedCount = 0;
    final newChStr = newChannel.toString().padLeft(3, '0');

    _parts = _parts.map((p) {
      if (p.space != _currentSpace) return p;

      bool partModified = false;
      final updatedConnects = p.connects.map((c) {
        if (c.channelInt == oldChannel) {
          partModified = true;
          modifiedCount++;
          return c.copyWith(channelNumber: newChStr);
        }
        return c;
      }).toList();

      if (partModified) {
        return p.copyWith(connects: updatedConnects);
      }
      return p;
    }).toList();

    if (_allChannelMemos.containsKey(_currentSpace)) {
      final memo = _allChannelMemos[_currentSpace]!.remove(oldChannel);
      if (memo != null && memo.isNotEmpty) {
        _allChannelMemos[_currentSpace]![newChannel] = memo;
      }
      await _repository.saveAllChannelMemos(_allChannelMemos);
    }

    await _repository.saveParts(_parts);
    notifyListeners();
    return modifiedCount;
  }

  Future<void> batchDeleteParts(List<String> partIds) async {
    if (partIds.isEmpty) return;
    _pushHistory();
    _parts.removeWhere((p) => p.space == _currentSpace && partIds.contains(p.id));
    await _repository.saveParts(_parts);
    notifyListeners();
  }

  Future<void> batchAddTagToParts(List<String> partIds, String tag) async {
    final trimmed = tag.trim();
    if (trimmed.isEmpty || partIds.isEmpty) return;

    _pushHistory();
    _parts = _parts.map((p) {
      if (p.space == _currentSpace && partIds.contains(p.id)) {
        final currentTags = p.tagList;
        if (!currentTags.contains(trimmed)) {
          final newTagStr = p.tag.isEmpty ? trimmed : '${p.tag}, $trimmed';
          return p.copyWith(tag: newTagStr);
        }
      }
      return p;
    }).toList();

    _autoAddTags([trimmed]);
    await _repository.saveParts(_parts);
    notifyListeners();
  }

  Map<String, dynamic> getSpaceStats() {
    final parts = currentSpaceParts;
    final matrix = getChannelMatrix();
    final diags = getDiagnostics();

    final cubeCounts = <String, int>{};
    int totalConnects = 0;

    for (final p in parts) {
      cubeCounts[p.cubeType] = (cubeCounts[p.cubeType] ?? 0) + 1;
      totalConnects += p.connects.length;
    }

    return {
      'totalParts': parts.length,
      'totalConnects': totalConnects,
      'usedChannelsCount': matrix.length,
      'errorCount': diags.where((d) => d.severity == DiagnosticSeverity.error).length,
      'warningCount': diags.where((d) => d.severity == DiagnosticSeverity.warning).length,
      'cubeCounts': cubeCounts,
    };
  }

  Map<int, ChannelInfo> getChannelMatrix() {
    final matrix = <int, ChannelInfo>{};
    final parts = currentSpaceParts;
    final memos = _allChannelMemos[_currentSpace] ?? {};

    for (final part in parts) {
      for (final connect in part.connects) {
        final ch = connect.channelInt;
        matrix.putIfAbsent(
          ch,
          () => ChannelInfo(
            channelNumber: ch,
            memo: memos[ch] ?? '',
          ),
        );

        final connObj = ChannelConnection(part: part, connect: connect);
        if (connect.isSend) {
          matrix[ch]!.senders.add(connObj);
        } else {
          matrix[ch]!.receivers.add(connObj);
        }
      }
    }

    return matrix;
  }

  List<DiagnosticItem> getDiagnostics() {
    final items = <DiagnosticItem>[];
    final matrix = getChannelMatrix();
    final parts = currentSpaceParts;

    for (final part in parts) {
      final errors = ValidationUtils.validatePart(
        partName: part.partName,
        cubeType: part.cubeType,
        connects: part.connects,
      );
      for (final err in errors) {
        items.add(DiagnosticItem(
          severity: DiagnosticSeverity.error,
          title: 'パーツ制限エラー: ${part.partName}',
          message: err,
          partId: part.id,
        ));
      }
    }

    final sortedChannels = matrix.keys.toList()..sort();
    for (final ch in sortedChannels) {
      final info = matrix[ch]!;
      final chFormatted = ch.toString().padLeft(3, '0');

      if (info.isSenderOnly) {
        items.add(DiagnosticItem(
          severity: DiagnosticSeverity.warning,
          title: 'CH $chFormatted: 受信パーツが未接続',
          message:
              '送信パーツ (${info.senders.map((s) => s.part.partName).join(", ")}) が設定されていますが、受信パーツがありません。',
          channelNumber: ch,
        ));
      } else if (info.isReceiverOnly) {
        items.add(DiagnosticItem(
          severity: DiagnosticSeverity.warning,
          title: 'CH $chFormatted: 送信元パーツが未接続',
          message:
              '受信パーツ (${info.receivers.map((r) => r.part.partName).join(", ")}) が設定されていますが、シグナルを送信するパーツがありません。',
          channelNumber: ch,
        ));
      }
    }

    return items;
  }

  int getNextAvailableChannel() {
    final matrix = getChannelMatrix();
    for (int ch = 1; ch <= 999; ch++) {
      if (!matrix.containsKey(ch)) {
        return ch;
      }
    }
    return 1;
  }

  void autoArrangeCurrentSpaceParts() {
    final current = currentSpaceParts;
    if (current.isEmpty) return;

    _pushHistory();
    final arranged = AutoLayoutUtils.arrangeNodes(current);

    final otherParts = _parts.where((p) => p.space != _currentSpace).toList();
    _parts = [...otherParts, ...arranged];
    _repository.saveParts(_parts);
    notifyListeners();
  }

  CircuitDiagnosisReport getCircuitDiagnosis() {
    return CircuitAnalyzerUtils.analyzeCircuit(currentSpaceParts);
  }

  List<int> getRecentUsedChannels() {
    final list = <int>{};
    for (final p in currentSpaceParts.reversed) {
      for (final c in p.connects) {
        if (c.channelInt > 0) {
          list.add(c.channelInt);
          if (list.length >= 8) break;
        }
      }
      if (list.length >= 8) break;
    }
    return list.toList();
  }

  void restoreAllData({
    required List<String> spaces,
    required List<PartItem> parts,
    required Map<String, Map<int, String>> allMemos,
    required List<BlueprintTemplate> templates,
  }) {
    _pushHistory();
    _spaces = spaces.isNotEmpty ? spaces : ['スペース1'];
    if (!_spaces.contains(_currentSpace)) {
      _currentSpace = _spaces.first;
    }
    _parts = parts;
    _allChannelMemos = allMemos;
    _templates = templates;

    _repository.saveSpaces(_spaces);
    _repository.saveParts(_parts);
    _repository.saveTemplates(_templates);
    _repository.saveAllChannelMemos(_allChannelMemos);

    notifyListeners();
  }
}
