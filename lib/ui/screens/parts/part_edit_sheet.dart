import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:uuid/uuid.dart';
import '../../../core/constants/cube_constants.dart';
import '../../../core/utils/validation_utils.dart';
import '../../../models/connect_item.dart';
import '../../../models/part_item.dart';
import '../../../models/blueprint_template.dart';
import '../../../providers/connect_provider.dart';
import 'widgets/connect_row_editor.dart';
import 'widgets/cube_param_editor.dart';

class PartEditSheet extends StatefulWidget {
  final PartItem? initialPart;

  const PartEditSheet({
    super.key,
    this.initialPart,
  });

  static Future<void> show(BuildContext context, {PartItem? part}) {
    return showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => PartEditSheet(initialPart: part),
    );
  }

  @override
  State<PartEditSheet> createState() => _PartEditSheetState();
}

class _PartEditSheetState extends State<PartEditSheet> {
  final _formKey = GlobalKey<FormState>();
  final _uuid = const Uuid();

  late TextEditingController _nameController;
  late TextEditingController _tagController;
  late TextEditingController _descController;

  late String _selectedCube;
  late int _delaySeconds;
  late int _targetCount;
  late int _timerSeconds;
  late int _timerSendSeconds;
  late String _textEffect;
  late String _soundEffect;
  late int _teleportNum;
  late String _mineDirection;
  late int _mineReturnTime;
  late int _mineDistance;
  late String _actionType;

  late bool _isVisible;
  late bool _isTouchable;
  late bool _isAccessible;
  late bool _initialDisabled;

  late List<ConnectItem> _connects;
  List<String> _validationErrors = [];

  bool get isEditing => widget.initialPart != null;

  @override
  void initState() {
    super.initState();
    final p = widget.initialPart;

    _nameController = TextEditingController(text: p?.partName ?? '');
    _tagController = TextEditingController(text: p?.tag ?? '');
    _descController = TextEditingController(text: p?.description ?? '');

    _selectedCube = p?.cubeType ?? CubeType.commonOther;
    _delaySeconds = p?.delaySeconds ?? 1;
    _targetCount = p?.targetCount ?? 2;
    _timerSeconds = p?.timerSeconds ?? 10;
    _timerSendSeconds = p?.timerSendSeconds ?? 0;
    _textEffect = p?.textEffect ?? 'GOAL';
    _soundEffect = p?.soundEffect ?? '正解';
    _teleportNum = p?.teleportNum ?? 1;
    _mineDirection = p?.mineDirection ?? '移動しない';
    _mineReturnTime = p?.mineReturnTime ?? 3;
    _mineDistance = p?.mineDistance ?? 5;
    _actionType = p?.actionType ?? '設定しない';

    if (p != null) {
      _isVisible = p.isVisible;
      _isTouchable = p.isTouchable;
      _isAccessible = p.isAccessible;
      _initialDisabled = p.initialDisabled;
      _connects = p.connects.map((c) => c.copyWith()).toList();
    } else {
      final isArea = CubeType.isArea(_selectedCube);
      _isVisible = !isArea;
      _isTouchable = true;
      _isAccessible = true;
      _initialDisabled = isArea;
      _connects = [
        ConnectItem(
          id: 'conn_${_uuid.v4()}',
          type: ConnectDefinitions.send,
          label: '',
          channelNumber: '001',
        )
      ];
    }

    _validate();
  }

  @override
  void dispose() {
    _nameController.dispose();
    _tagController.dispose();
    _descController.dispose();
    super.dispose();
  }

  void _validate() {
    setState(() {
      _validationErrors = ValidationUtils.validatePart(
        partName: _nameController.text,
        cubeType: _selectedCube,
        connects: _connects,
      );
    });
  }

  void _onCubeChanged(String newCube) {
    setState(() {
      _selectedCube = newCube;
      final isArea = CubeType.isArea(newCube);
      if (!isEditing) {
        _isVisible = !isArea;
        _initialDisabled = isArea;
        if (newCube.startsWith(CubeType.soundA)) {
          _soundEffect = '正解';
        } else if (newCube.startsWith(CubeType.soundB)) {
          _soundEffect = '歓声';
        }
      }

      final maxSend = CubeType.getMaxSendLimit(newCube);
      final maxReceive = CubeType.getMaxReceiveLimit(newCube);

      int sendCount = 0;
      int receiveCount = 0;
      for (int i = 0; i < _connects.length; i++) {
        final c = _connects[i];
        if (c.isSend) {
          sendCount++;
          if (sendCount > maxSend) {
            _connects[i] = c.copyWith(type: ConnectDefinitions.receive);
          }
        } else if (!ConnectDefinitions.isBasicStateReceiveType(c.type)) {
          receiveCount++;
          if (receiveCount > maxReceive) {
            _connects[i] = c.copyWith(type: ConnectDefinitions.send);
          }
        }
      }
    });
    _validate();
  }

  void _addConnectRow() {
    final nextCh = context.read<ConnectProvider>().getNextAvailableChannel();
    _addConnectRowWithChannel(nextCh.toString().padLeft(3, '0'));
  }

  void _addConnectRowWithChannel(String chStr) {
    final maxSend = CubeType.getMaxSendLimit(_selectedCube);
    final currentSendCount = _connects.where((c) => c.isSend).length;

    final type = (currentSendCount >= maxSend)
        ? ConnectDefinitions.receive
        : ConnectDefinitions.send;

    setState(() {
      _connects.add(ConnectItem(
        id: 'conn_${_uuid.v4()}',
        type: type,
        label: '',
        channelNumber: chStr,
      ));
    });
    _validate();
  }

  void _applyTemplate(BlueprintTemplate tpl) {
    if (tpl.parts.isEmpty) return;
    final firstPart = tpl.parts.first;

    setState(() {
      _nameController.text = firstPart.partName.isNotEmpty ? firstPart.partName : tpl.name;
      _selectedCube = firstPart.cubeType;
      _tagController.text = firstPart.tag;
      _descController.text = firstPart.description.isNotEmpty ? firstPart.description : tpl.description;
      _delaySeconds = firstPart.delaySeconds;
      _targetCount = firstPart.targetCount;
      _timerSeconds = firstPart.timerSeconds;
      _timerSendSeconds = firstPart.timerSendSeconds;
      _textEffect = firstPart.textEffect;
      _soundEffect = firstPart.soundEffect;
      _teleportNum = firstPart.teleportNum;
      _mineDirection = firstPart.mineDirection;
      _mineReturnTime = firstPart.mineReturnTime;
      _mineDistance = firstPart.mineDistance;
      _actionType = firstPart.actionType;
      _isVisible = firstPart.isVisible;
      _isTouchable = firstPart.isTouchable;
      _isAccessible = firstPart.isAccessible;
      _initialDisabled = firstPart.initialDisabled;
      _connects = firstPart.connects
          .map((c) => c.copyWith(id: 'conn_${_uuid.v4()}'))
          .toList();
    });
    _validate();
  }

  void _savePart() {
    if (!_formKey.currentState!.validate()) return;
    _validate();
    if (_validationErrors.isNotEmpty) return;

    final provider = context.read<ConnectProvider>();
    final partName = _nameController.text.trim();
    final tag = _tagController.text.trim();
    final description = _descController.text.trim();
    final space = widget.initialPart?.space ?? provider.currentSpace;
    final id = widget.initialPart?.id ?? 'part_${_uuid.v4()}';
    final nonOverlap = widget.initialPart == null
        ? provider.findNonOverlappingPosition(space: space)
        : Offset(widget.initialPart!.x, widget.initialPart!.y);
    final x = nonOverlap.dx;
    final y = nonOverlap.dy;

    final part = PartItem(
      id: id,
      space: space,
      partName: partName,
      cubeType: _selectedCube,
      tag: tag,
      description: description,
      delaySeconds: _delaySeconds,
      targetCount: _targetCount,
      timerSeconds: _timerSeconds,
      timerSendSeconds: _timerSendSeconds,
      textEffect: _textEffect,
      soundEffect: _soundEffect,
      teleportNum: _teleportNum,
      mineDirection: _mineDirection,
      mineReturnTime: _mineReturnTime,
      mineDistance: _mineDistance,
      actionType: _actionType,
      isVisible: _isVisible,
      isTouchable: _isTouchable,
      isAccessible: _isAccessible,
      initialDisabled: _initialDisabled,
      x: x,
      y: y,
      connects: _connects,
    );

    if (isEditing) {
      provider.updatePart(part);
    } else {
      provider.addPart(part);
    }
    Navigator.pop(context);
  }

  void _showSaveTemplateDialog() {
    final nameCtrl = TextEditingController(text: _nameController.text.trim());
    final descCtrl = TextEditingController(text: _descController.text.trim());

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('テンプレートとして保存'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              decoration: const InputDecoration(
                labelText: 'テンプレート名',
                hintText: '例: 起動スイッチ (1出力)',
              ),
              autofocus: true,
            ),
            const SizedBox(height: 12),
            TextField(
              controller: descCtrl,
              decoration: const InputDecoration(
                labelText: '説明（任意）',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('キャンセル'),
          ),
          FilledButton(
            onPressed: () {
              final tplName = nameCtrl.text.trim();
              if (tplName.isNotEmpty) {
                final part = PartItem(
                  id: 'tpl_part_1',
                  space: '',
                  partName: _nameController.text.trim(),
                  cubeType: _selectedCube,
                  tag: _tagController.text.trim(),
                  description: descCtrl.text.trim(),
                  delaySeconds: _delaySeconds,
                  targetCount: _targetCount,
                  timerSeconds: _timerSeconds,
                  timerSendSeconds: _timerSendSeconds,
                  textEffect: _textEffect,
                  soundEffect: _soundEffect,
                  teleportNum: _teleportNum,
                  mineDirection: _mineDirection,
                  mineReturnTime: _mineReturnTime,
                  mineDistance: _mineDistance,
                  actionType: _actionType,
                  isVisible: _isVisible,
                  isTouchable: _isTouchable,
                  isAccessible: _isAccessible,
                  initialDisabled: _initialDisabled,
                  x: 0,
                  y: 0,
                  connects: _connects,
                );
                final tpl = BlueprintTemplate(
                  id: 'tpl_${_uuid.v4()}',
                  name: tplName,
                  description: descCtrl.text.trim(),
                  category: _tagController.text.trim().isNotEmpty ? _tagController.text.trim() : 'パーツ',
                  parts: [part],
                );
                context.read<ConnectProvider>().saveTemplate(tpl);
                Navigator.pop(ctx);
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text('テンプレート「$tplName」を保存しました')),
                );
              }
            },
            child: const Text('保存'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final provider = context.watch<ConnectProvider>();
    final templates = provider.templates;
    final tags = provider.tags;

    return DraggableScrollableSheet(
      initialChildSize: 0.9,
      minChildSize: 0.5,
      maxChildSize: 0.95,
      expand: false,
      builder: (ctx, scrollController) => Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(
          title: Text(isEditing ? 'パーツ編集' : 'パーツ追加'),
          automaticallyImplyLeading: false,
          actions: [
            if (templates.isNotEmpty)
              PopupMenuButton<BlueprintTemplate>(
                icon: const Icon(Icons.bookmark_border_rounded),
                tooltip: 'テンプレートを適用',
                onSelected: _applyTemplate,
                itemBuilder: (ctx) => templates
                    .map((t) => PopupMenuItem(
                          value: t,
                          child: Text(t.name),
                        ))
                    .toList(),
              ),
            IconButton(
              icon: const Icon(Icons.bookmark_add_outlined),
              tooltip: 'テンプレートとして保存',
              onPressed: _showSaveTemplateDialog,
            ),
            IconButton(
              icon: const Icon(Icons.close),
              onPressed: () => Navigator.pop(context),
            ),
          ],
        ),
        body: Form(
          key: _formKey,
          child: ListView(
            controller: scrollController,
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 80),
            children: [
              TextFormField(
                controller: _nameController,
                decoration: const InputDecoration(
                  labelText: 'パーツ名 / ディレイ名',
                  hintText: '例: スタートスイッチ',
                ),
                validator: (val) {
                  if (val == null || val.trim().isEmpty) {
                    return 'パーツ名を入力してください';
                  }
                  return null;
                },
                onChanged: (_) => _validate(),
              ),
              const SizedBox(height: 14),
              DropdownButtonFormField<String>(
                initialValue: _selectedCube,
                decoration: const InputDecoration(
                  labelText: 'キューブ・パーツ種別',
                ),
                isExpanded: true,
                items: CubeCategory.all.expand((cat) {
                  final cubes = CubeType.categorizedCubes[cat] ?? [];
                  return [
                    DropdownMenuItem(
                      enabled: false,
                      value: '__cat_${cat}__',
                      child: Text(
                        '■ $cat',
                        style: TextStyle(
                          color: colorScheme.primary,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                    ...cubes.map((c) => DropdownMenuItem(
                          value: c,
                          child: Padding(
                            padding: const EdgeInsets.only(left: 8),
                            child: Text(c),
                          ),
                        )),
                  ];
                }).toList(),
                onChanged: (val) {
                  if (val != null && !val.startsWith('__cat_')) {
                    _onCubeChanged(val);
                  }
                },
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: TextFormField(
                      controller: _tagController,
                      decoration: const InputDecoration(
                        labelText: 'タグ (カンマ区切り)',
                        hintText: '例: ギミック, 照明',
                      ),
                    ),
                  ),
                ],
              ),
              if (tags.isNotEmpty) ...[
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  children: tags.map((tag) {
                    return ActionChip(
                      label: Text('#$tag', style: const TextStyle(fontSize: 11)),
                      visualDensity: VisualDensity.compact,
                      onPressed: () {
                        final current = _tagController.text.trim();
                        if (current.isEmpty) {
                          _tagController.text = tag;
                        } else {
                          final list = current
                              .split(',')
                              .map((e) => e.trim())
                              .where((e) => e.isNotEmpty)
                              .toList();
                          if (!list.contains(tag)) {
                            list.add(tag);
                            _tagController.text = list.join(', ');
                          }
                        }
                      },
                    );
                  }).toList(),
                ),
              ],
              CubeParamEditor(
                cubeType: _selectedCube,
                delaySeconds: _delaySeconds,
                targetCount: _targetCount,
                timerSeconds: _timerSeconds,
                timerSendSeconds: _timerSendSeconds,
                textEffect: _textEffect,
                soundEffect: _soundEffect,
                teleportNum: _teleportNum,
                mineDirection: _mineDirection,
                mineReturnTime: _mineReturnTime,
                mineDistance: _mineDistance,
                actionType: _actionType,
                onDelayChanged: (v) => setState(() => _delaySeconds = v),
                onTargetCountChanged: (v) => setState(() => _targetCount = v),
                onTimerSecondsChanged: (v) => setState(() => _timerSeconds = v),
                onTimerSendSecondsChanged: (v) =>
                    setState(() => _timerSendSeconds = v),
                onTextEffectChanged: (v) => setState(() => _textEffect = v),
                onSoundEffectChanged: (v) => setState(() => _soundEffect = v),
                onTeleportNumChanged: (v) => setState(() => _teleportNum = v),
                onMineDirectionChanged: (v) =>
                    setState(() => _mineDirection = v),
                onMineReturnTimeChanged: (v) =>
                    setState(() => _mineReturnTime = v),
                onMineDistanceChanged: (v) => setState(() => _mineDistance = v),
                onActionTypeChanged: (v) => setState(() => _actionType = v),
              ),
              const SizedBox(height: 16),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'コネクト設定 (送信・受信)',
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  TextButton.icon(
                    icon: const Icon(Icons.add, size: 18),
                    label: const Text('設定を追加'),
                    onPressed: _addConnectRow,
                  ),
                ],
              ),
              Consumer<ConnectProvider>(
                builder: (context, provider, _) {
                  final recent = provider.getRecentUsedChannels();
                  final nextAvailable = provider.getNextAvailableChannel();

                  return Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        children: [
                          ActionChip(
                            avatar: const Icon(Icons.auto_awesome, size: 14),
                            label: Text('推奨空き: CH ${nextAvailable.toString().padLeft(3, "0")}'),
                            backgroundColor: colorScheme.primaryContainer.withValues(alpha: 0.6),
                            onPressed: () {
                              final chStr = nextAvailable.toString().padLeft(3, '0');
                              if (_connects.isNotEmpty) {
                                setState(() {
                                  _connects.last = _connects.last.copyWith(channelNumber: chStr);
                                });
                              } else {
                                _addConnectRowWithChannel(chStr);
                              }
                              _validate();
                            },
                          ),
                          const SizedBox(width: 6),
                          ...recent.map((ch) {
                            final chStr = ch.toString().padLeft(3, '0');
                            final memo = provider.getChannelMemo(ch);
                            return Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: ActionChip(
                                label: Text(memo.isNotEmpty ? 'CH $chStr ($memo)' : 'CH $chStr'),
                                onPressed: () {
                                  if (_connects.isNotEmpty) {
                                    setState(() {
                                      _connects.last = _connects.last.copyWith(channelNumber: chStr);
                                    });
                                  } else {
                                    _addConnectRowWithChannel(chStr);
                                  }
                                  _validate();
                                },
                              ),
                            );
                          }),
                        ],
                      ),
                    ),
                  );
                },
              ),
              ..._connects.asMap().entries.map((entry) {
                final idx = entry.key;
                final conn = entry.value;
                return ConnectRowEditor(
                  connect: conn,
                  cubeType: _selectedCube,
                  onChanged: (updated) {
                    setState(() {
                      _connects[idx] = updated;
                    });
                    _validate();
                  },
                  onRemove: () {
                    setState(() {
                      _connects.removeAt(idx);
                    });
                    _validate();
                  },
                );
              }),
              const SizedBox(height: 16),
              Card(
                color: colorScheme.surfaceContainer,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '基本状態設定',
                        style: theme.textTheme.labelLarge?.copyWith(
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 8),
                      SwitchListTile(
                        title: const Text('パーツを表示'),
                        value: _isVisible,
                        dense: true,
                        onChanged: (val) => setState(() => _isVisible = val),
                      ),
                      if (CubeType.isTouchableSupported(_selectedCube))
                        SwitchListTile(
                          title: const Text('接触判定を有効'),
                          value: _isTouchable,
                          dense: true,
                          onChanged: (val) =>
                              setState(() => _isTouchable = val),
                        ),
                      if (CubeType.isAccessibleSupported(_selectedCube))
                        SwitchListTile(
                          title: const Text('アクセス機能を有効'),
                          value: _isAccessible,
                          dense: true,
                          onChanged: (val) =>
                              setState(() => _isAccessible = val),
                        ),
                      SwitchListTile(
                        title: Text(
                          '初期「無効」状態にする',
                          style: TextStyle(
                            color: _initialDisabled ? colorScheme.error : null,
                          ),
                        ),
                        subtitle: const Text('有効化シグナルを受信するまで動作しません'),
                        value: _initialDisabled,
                        dense: true,
                        onChanged: (val) =>
                            setState(() => _initialDisabled = val),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: _descController,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: '使用目的 / 動作内容',
                  hintText: '例: レバーを引くとゲートが開くギミック',
                ),
              ),
              if (_validationErrors.isNotEmpty) ...[
                const SizedBox(height: 14),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: colorScheme.errorContainer,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Icon(Icons.warning_amber_rounded,
                              color: colorScheme.error, size: 20),
                          const SizedBox(width: 6),
                          Text(
                            '設定エラーを修正してください',
                            style: TextStyle(
                              color: colorScheme.error,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      ..._validationErrors.map((err) => Padding(
                            padding: const EdgeInsets.only(left: 26, top: 2),
                            child: Text(
                              '• $err',
                              style: TextStyle(
                                color: colorScheme.onErrorContainer,
                                fontSize: 12,
                              ),
                            ),
                          )),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
        bottomSheet: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: colorScheme.surface,
            border: Border(
              top: BorderSide(color: colorScheme.outlineVariant),
            ),
          ),
          child: Row(
            children: [
              if (isEditing)
                IconButton.filledTonal(
                  icon: const Icon(Icons.delete_outline),
                  style: IconButton.styleFrom(
                    foregroundColor: colorScheme.error,
                    backgroundColor: colorScheme.errorContainer,
                  ),
                  onPressed: () {
                    provider.deletePart(widget.initialPart!.id);
                    Navigator.pop(context);
                  },
                ),
              if (isEditing) const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton(
                  onPressed: () => Navigator.pop(context),
                  child: const Text('キャンセル'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                flex: 2,
                child: FilledButton(
                  onPressed: _savePart,
                  child: const Text('保存'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
