import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import '../../../../models/live_room.dart';
import '../../../../providers/connect_provider.dart';
import '../../../../services/auth_service.dart';
import '../../../../services/live_room_service.dart';

class LiveRoomDialog extends StatefulWidget {
  const LiveRoomDialog({super.key});

  @override
  State<LiveRoomDialog> createState() => _LiveRoomDialogState();
}

class _LiveRoomDialogState extends State<LiveRoomDialog> {
  final TextEditingController _roomIdController = TextEditingController();
  final TextEditingController _passcodeController = TextEditingController();
  bool _isLoading = false;
  String? _errorMessage;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final authService = context.read<AuthService>();
      final user = await authService.ensureAuthenticated();
      if (user != null && mounted) {
        context.read<ConnectProvider>().loadMyCreatedRooms(ownerId: user.uid);
      }
    });
  }

  @override
  void dispose() {
    _roomIdController.dispose();
    _passcodeController.dispose();
    super.dispose();
  }

  Future<void> _handleRejoinCreatedRoom(
      BuildContext context, LiveRoom room) async {
    final connectProvider = context.read<ConnectProvider>();
    final authService = context.read<AuthService>();

    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    try {
      final user = await authService.ensureAuthenticated();
      await connectProvider.joinLiveRoom(
        roomId: room.roomId,
        passcode: room.editCode,
        currentUserId: user?.uid,
      );
      if (mounted) {
        setState(() {
          _isLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _isLoading = false;
          _errorMessage = e.toString().replaceAll('Exception: ', '');
        });
      }
    }
  }

  Future<void> _handleDeleteRoom(String roomId) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('ルームの削除'),
        content: Text('ルーム $roomId を削除しますか？\n参加中のメンバーの接続も解除されます。'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('キャンセル'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(ctx).colorScheme.error,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('削除する'),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted) return;

    final connectProvider = context.read<ConnectProvider>();
    setState(() {
      _isLoading = true;
    });

    try {
      await connectProvider.deleteCreatedRoom(roomId);
      if (mounted) {
        setState(() {
          _isLoading = false;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('ルーム $roomId を削除しました')),
        );
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _isLoading = false;
          _errorMessage = e.toString().replaceAll('Exception: ', '');
        });
      }
    }
  }

  Future<void> _handleCreateRoom(BuildContext context) async {
    final connectProvider = context.read<ConnectProvider>();
    final authService = context.read<AuthService>();

    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    try {
      final user = await authService.ensureAuthenticated();
      final ownerId = user?.uid ?? 'guest_${DateTime.now().millisecondsSinceEpoch}';

      await connectProvider.createLiveRoom(ownerId: ownerId);
      if (mounted) {
        setState(() {
          _isLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _isLoading = false;
          _errorMessage = e.toString().replaceAll('Exception: ', '');
        });
      }
    }
  }

  Future<void> _handleJoinRoom(BuildContext context) async {
    final roomId = _roomIdController.text.trim();
    if (roomId.isEmpty) {
      setState(() {
        _errorMessage = 'ルームコードを入力してください。';
      });
      return;
    }

    final connectProvider = context.read<ConnectProvider>();
    final authService = context.read<AuthService>();

    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    try {
      final user = await authService.ensureAuthenticated();
      final userId = user?.uid;

      await connectProvider.joinLiveRoom(
        roomId: roomId,
        passcode: _passcodeController.text.trim().isEmpty
            ? null
            : _passcodeController.text.trim(),
        currentUserId: userId,
      );

      if (mounted) {
        setState(() {
          _isLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _isLoading = false;
          _errorMessage = e.toString().replaceAll('Exception: ', '');
        });
      }
    }
  }

  Future<void> _handleLeaveRoom(BuildContext context) async {
    final connectProvider = context.read<ConnectProvider>();
    setState(() {
      _isLoading = true;
    });

    await connectProvider.leaveLiveRoom();

    if (mounted) {
      setState(() {
        _isLoading = false;
      });
      Navigator.of(this.context).pop();
    }
  }

  void _copyToClipboard(BuildContext context, String text, String label) {
    Clipboard.setData(ClipboardData(text: text));
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        duration: const Duration(seconds: 2),
        content: Text('$labelをクリップボードにコピーしました'),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final connectProvider = context.watch<ConnectProvider>();
    final activeRoom = connectProvider.activeLiveRoom;

    return Dialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: Container(
        width: 520,
        padding: const EdgeInsets.all(24),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: colorScheme.primaryContainer,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Icon(
                      Icons.hub_rounded,
                      color: colorScheme.onPrimaryContainer,
                      size: 24,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'リアルタイム共同編集ルーム',
                          style: theme.textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        Text(
                          'URLや招待コードで編集/閲覧権限を共有',
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close),
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
              const Divider(height: 24),
              if (_errorMessage != null) ...[
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: colorScheme.errorContainer,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    _errorMessage!,
                    style: TextStyle(
                      color: colorScheme.onErrorContainer,
                      fontSize: 13,
                    ),
                  ),
                ),
                const SizedBox(height: 16),
              ],
              if (_isLoading)
                const Center(
                  child: Padding(
                    padding: EdgeInsets.all(32),
                    child: CircularProgressIndicator(),
                  ),
                )
              else if (activeRoom != null)
                _buildConnectedView(context, activeRoom, colorScheme, theme)
              else
                _buildJoinOrCreateView(
                    context, connectProvider, colorScheme, theme),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildConnectedView(
    BuildContext context,
    LiveRoom room,
    ColorScheme colorScheme,
    ThemeData theme,
  ) {
    final editUrl = LiveRoomService.buildShareUrl(
      roomId: room.roomId,
      code: room.editCode,
      isEdit: true,
    );
    final viewUrl = LiveRoomService.buildShareUrl(
      roomId: room.roomId,
      code: room.viewCode,
      isEdit: false,
    );

    String roleLabel;
    Color roleColor;
    if (room.currentRole == RoomRole.owner) {
      roleLabel = 'オーナー (全権限)';
      roleColor = const Color(0xFFE11D48);
    } else if (room.currentRole == RoomRole.editor) {
      roleLabel = '編集者 (共同編集可能)';
      roleColor = const Color(0xFF2563EB);
    } else {
      roleLabel = '閲覧専用 (シミュレーション・確認)';
      roleColor = const Color(0xFF059669);
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: colorScheme.surfaceContainerHighest,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: colorScheme.outlineVariant),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    '接続中ルーム',
                    style: theme.textTheme.labelMedium?.copyWith(
                      color: colorScheme.onSurfaceVariant,
                    ),
                  ),
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: roleColor.withValues(alpha: 0.15),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Text(
                      roleLabel,
                      style: TextStyle(
                        color: roleColor,
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Row(
                children: [
                  Text(
                    room.roomId,
                    style: theme.textTheme.headlineSmall?.copyWith(
                      fontWeight: FontWeight.bold,
                      letterSpacing: 2.0,
                    ),
                  ),
                  const Spacer(),
                  IconButton(
                    icon: const Icon(Icons.copy_rounded, size: 20),
                    tooltip: 'ルームコードをコピー',
                    onPressed: () =>
                        _copyToClipboard(context, room.roomId, 'ルームコード'),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        if (room.isOwner) ...[
          Text(
            '共有リンクの作成 (オーナー専用)',
            style: theme.textTheme.titleSmall?.copyWith(
              fontWeight: FontWeight.bold,
            ),
          ),
          const SizedBox(height: 8),
          ListTile(
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(8),
              side: BorderSide(color: colorScheme.outlineVariant),
            ),
            leading: const Icon(Icons.edit_rounded, color: Color(0xFF2563EB)),
            title: const Text('編集用リンク (共同編集)'),
            subtitle: Text(
              'パスコード: ${room.editCode}',
              style: const TextStyle(fontSize: 11),
            ),
            trailing: OutlinedButton.icon(
              icon: const Icon(Icons.link_rounded, size: 16),
              label: const Text('コピー'),
              onPressed: () =>
                  _copyToClipboard(context, editUrl, '編集用リンク'),
            ),
          ),
          const SizedBox(height: 8),
          ListTile(
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(8),
              side: BorderSide(color: colorScheme.outlineVariant),
            ),
            leading:
                const Icon(Icons.visibility_rounded, color: Color(0xFF059669)),
            title: const Text('閲覧専用リンク (参照・テストのみ)'),
            subtitle: Text(
              'パスコード: ${room.viewCode}',
              style: const TextStyle(fontSize: 11),
            ),
            trailing: OutlinedButton.icon(
              icon: const Icon(Icons.link_rounded, size: 16),
              label: const Text('コピー'),
              onPressed: () =>
                  _copyToClipboard(context, viewUrl, '閲覧専用リンク'),
            ),
          ),
        ] else ...[
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: colorScheme.surfaceContainerHighest,
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: colorScheme.outlineVariant.withValues(alpha: 0.5)),
            ),
            child: Row(
              children: [
                Icon(
                  Icons.info_outline_rounded,
                  size: 20,
                  color: colorScheme.onSurfaceVariant,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    '共有リンクおよび招待パスコードの発行・管理はルーム作成者（オーナー）のみが行えます。',
                    style: TextStyle(
                      fontSize: 12,
                      color: colorScheme.onSurfaceVariant,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 20),
        FilledButton.tonalIcon(
          icon: const Icon(Icons.exit_to_app_rounded),
          label: const Text('ルームから退出'),
          style: FilledButton.styleFrom(
            foregroundColor: colorScheme.error,
          ),
          onPressed: () => _handleLeaveRoom(context),
        ),
      ],
    );
  }

  Widget _buildJoinOrCreateView(
    BuildContext context,
    ConnectProvider connectProvider,
    ColorScheme colorScheme,
    ThemeData theme,
  ) {
    final myRooms = connectProvider.myCreatedRooms;

    return DefaultTabController(
      length: 3,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TabBar(
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            tabs: [
              const Tab(text: '招待コードで参加'),
              const Tab(text: '新しく作成'),
              Tab(text: '作成したルーム (${myRooms.length})'),
            ],
            labelColor: colorScheme.primary,
            indicatorColor: colorScheme.primary,
          ),
          const SizedBox(height: 16),
          SizedBox(
            height: 290,
            child: TabBarView(
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    TextField(
                      controller: _roomIdController,
                      textCapitalization: TextCapitalization.characters,
                      decoration: const InputDecoration(
                        labelText: 'ルームコード (6桁英数)',
                        hintText: '例: ABC123',
                        prefixIcon: Icon(Icons.meeting_room_outlined),
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _passcodeController,
                      decoration: const InputDecoration(
                        labelText: 'パスコード (編集権限用・任意)',
                        hintText: '未入力の場合は閲覧専用で参加',
                        prefixIcon: Icon(Icons.lock_outline_rounded),
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const Spacer(),
                    FilledButton.icon(
                      icon: const Icon(Icons.login_rounded),
                      label: const Text('ルームに参加'),
                      onPressed: () => _handleJoinRoom(context),
                    ),
                  ],
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      '現在のスペースの回路をクラウドに同期し、他のプレイヤーとリアルタイムで共同編集できるルームを作成します。',
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: colorScheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: colorScheme.surfaceContainerHighest,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        '作成されたルームはFirestore上に7日間保持され、有効期限内であればいつでも再接続・共有リンクの再確認が可能です。',
                        style: TextStyle(
                          fontSize: 12,
                          color: colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ),
                    const Spacer(),
                    FilledButton.icon(
                      icon: const Icon(Icons.add_to_photos_rounded),
                      label: const Text('現在の回路でルームを作成'),
                      onPressed: () => _handleCreateRoom(context),
                    ),
                  ],
                ),
                myRooms.isEmpty
                    ? Center(
                        child: Text(
                          '作成済みのルームはありません。\n（ルーム作成から7日経過すると自動削除されます）',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: colorScheme.onSurfaceVariant,
                            fontSize: 13,
                          ),
                        ),
                      )
                    : ListView.separated(
                        itemCount: myRooms.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 8),
                        itemBuilder: (ctx, index) {
                          final room = myRooms[index];
                          return Card(
                            margin: EdgeInsets.zero,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(8),
                              side:
                                  BorderSide(color: colorScheme.outlineVariant),
                            ),
                            child: ListTile(
                              dense: true,
                              title: Row(
                                children: [
                                  Text(
                                    room.roomName,
                                    style: const TextStyle(
                                        fontWeight: FontWeight.bold),
                                  ),
                                  const SizedBox(width: 8),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 6, vertical: 2),
                                    decoration: BoxDecoration(
                                      color: colorScheme.primaryContainer,
                                      borderRadius: BorderRadius.circular(4),
                                    ),
                                    child: Text(
                                      room.roomId,
                                      style: TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.bold,
                                        color: colorScheme.onPrimaryContainer,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              subtitle: Text(
                                '残り有効期間: 約${room.remainingDays}日',
                                style: TextStyle(
                                  fontSize: 11,
                                  color: colorScheme.onSurfaceVariant,
                                ),
                              ),
                              trailing: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  FilledButton.tonal(
                                    child: const Text('開く'),
                                    onPressed: () =>
                                        _handleRejoinCreatedRoom(context, room),
                                  ),
                                  IconButton(
                                    icon: Icon(Icons.delete_outline_rounded,
                                        size: 20, color: colorScheme.error),
                                    tooltip: 'ルームを削除',
                                    onPressed: () =>
                                        _handleDeleteRoom(room.roomId),
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
