import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../../core/constants/cube_constants.dart';
import '../../../../models/part_item.dart';
import '../../../../providers/connect_provider.dart';

class NgsInGameViewSheet extends StatefulWidget {
  final int initialIndex;

  const NgsInGameViewSheet({
    super.key,
    required this.initialIndex,
  });

  static void show(BuildContext context, {int initialIndex = 0}) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: const Color(0xFF0F141C),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (ctx) => NgsInGameViewSheet(initialIndex: initialIndex),
    );
  }

  @override
  State<NgsInGameViewSheet> createState() => _NgsInGameViewSheetState();
}

class _NgsInGameViewSheetState extends State<NgsInGameViewSheet>
    with SingleTickerProviderStateMixin {
  late int _currentIndex;
  late TabController _tabController;

  @override
  void initState() {
    super.initState();
    _currentIndex = widget.initialIndex;
    _tabController = TabController(length: 3, vsync: this);
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<ConnectProvider>();
    final parts = provider.currentSpaceParts;

    if (parts.isEmpty) {
      return const SizedBox(
        height: 300,
        child: Center(
          child: Text(
            'パーツがありません',
            style: TextStyle(color: Colors.white70),
          ),
        ),
      );
    }

    if (_currentIndex >= parts.length) {
      _currentIndex = parts.length - 1;
    }
    if (_currentIndex < 0) {
      _currentIndex = 0;
    }

    final currentPart = parts[_currentIndex];

    return Container(
      height: MediaQuery.of(context).size.height * 0.9,
      decoration: const BoxDecoration(
        color: Color(0xFF0D1117),
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      child: Column(
        children: [
          // NGSヘッダーバー
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            decoration: const BoxDecoration(
              color: Color(0xFF161B22),
              border: Border(
                bottom: BorderSide(color: Color(0xFF30363D)),
              ),
            ),
            child: Row(
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: const Color(0xFF1F6FEB),
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: const Text(
                    'NGS コネクト設定',
                    style: TextStyle(
                      color: Colors.white,
                      fontWeight: FontWeight.bold,
                      fontSize: 12,
                      letterSpacing: 0.5,
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        currentPart.partName,
                        style: const TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.bold,
                          fontSize: 16,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      Text(
                        '${currentPart.cubeType} • ${_currentIndex + 1}/${parts.length}',
                        style: const TextStyle(
                          color: Color(0xFF8B949E),
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.close, color: Colors.white70),
                  onPressed: () => Navigator.pop(context),
                ),
              ],
            ),
          ),

          // ナビゲーションバー (前へ・次へ)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
            color: const Color(0xFF0B0E14),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                OutlinedButton.icon(
                  icon: const Icon(Icons.chevron_left_rounded, size: 18),
                  label: const Text('前のパーツ'),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: Colors.white70,
                    side: const BorderSide(color: Color(0xFF30363D)),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  ),
                  onPressed: _currentIndex > 0
                      ? () => setState(() => _currentIndex--)
                      : null,
                ),
                Text(
                  '${_currentIndex + 1} / ${parts.length}',
                  style: const TextStyle(
                    color: Color(0xFF58A6FF),
                    fontWeight: FontWeight.bold,
                  ),
                ),
                FilledButton.icon(
                  icon: const Icon(Icons.chevron_right_rounded, size: 18),
                  label: const Text('次のパーツ'),
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xFF238636),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  ),
                  onPressed: _currentIndex < parts.length - 1
                      ? () => setState(() => _currentIndex++)
                      : null,
                ),
              ],
            ),
          ),

          // NGSタブ
          Container(
            color: const Color(0xFF161B22),
            child: TabBar(
              controller: _tabController,
              indicatorColor: const Color(0xFF58A6FF),
              labelColor: const Color(0xFF58A6FF),
              unselectedLabelColor: const Color(0xFF8B949E),
              tabs: [
                Tab(
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Icon(Icons.call_made_rounded, size: 16),
                      const SizedBox(width: 6),
                      Text('送信設定 (${currentPart.sendConnects.length}/4)'),
                    ],
                  ),
                ),
                Tab(
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Icon(Icons.call_received_rounded, size: 16),
                      const SizedBox(width: 6),
                      Text('受信設定 (${currentPart.receiveConnects.length}/4)'),
                    ],
                  ),
                ),
                const Tab(
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(Icons.tune_rounded, size: 16),
                      SizedBox(width: 6),
                      Text('基本動作設定'),
                    ],
                  ),
                ),
              ],
            ),
          ),

          // タブビュー
          Expanded(
            child: TabBarView(
              controller: _tabController,
              children: [
                _buildSendSettingsTab(currentPart),
                _buildReceiveSettingsTab(currentPart),
                _buildBaseSettingsTab(currentPart),
              ],
            ),
          ),
        ],
      ),
    );
  }

  // 送信設定タブ
  Widget _buildSendSettingsTab(PartItem part) {
    if (part.sendConnects.isEmpty) {
      return const Center(
        child: Text(
          '送信コネクトの設定はありません\n(ゲーム内の送信設定は空でOKです)',
          textAlign: TextAlign.center,
          style: TextStyle(color: Color(0xFF8B949E)),
        ),
      );
    }

    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: 4,
      separatorBuilder: (context, index) => const SizedBox(height: 12),
      itemBuilder: (context, index) {
        final hasConnect = index < part.sendConnects.length;
        final c = hasConnect ? part.sendConnects[index] : null;

        return Container(
          decoration: BoxDecoration(
            color: hasConnect ? const Color(0xFF161B22) : const Color(0xFF0D1117),
            borderRadius: BorderRadius.circular(8),
            border: Border.all(
              color: hasConnect ? const Color(0xFF30363D) : const Color(0xFF21262D),
            ),
          ),
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(
                      color: hasConnect ? const Color(0xFF1F6FEB) : const Color(0xFF30363D),
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: Text(
                      '送信スロット ${index + 1}',
                      style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.bold,
                        fontSize: 11,
                      ),
                    ),
                  ),
                  const Spacer(),
                  if (hasConnect)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                      decoration: BoxDecoration(
                        color: const Color(0xFF238636),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        'CH ${c!.formattedChannel}',
                        style: const TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.bold,
                          fontSize: 12,
                        ),
                      ),
                    )
                  else
                    const Text(
                      '未設定 (なし)',
                      style: TextStyle(color: Color(0xFF8B949E), fontSize: 12),
                    ),
                ],
              ),
              if (hasConnect) ...[
                const SizedBox(height: 8),
                _buildFieldRow('送信条件 (トリガー)', c!.typeLabel),
                const SizedBox(height: 4),
                _buildFieldRow('送信チャンネル', '${c.channelInt} (CH ${c.formattedChannel})'),
                if (part.cubeType == CubeType.delay) ...[
                  const SizedBox(height: 4),
                  _buildFieldRow('遅延時間 (ディレイ)', '${part.delaySeconds} 秒'),
                ],
              ],
            ],
          ),
        );
      },
    );
  }

  // 受信設定タブ
  Widget _buildReceiveSettingsTab(PartItem part) {
    if (part.receiveConnects.isEmpty) {
      return const Center(
        child: Text(
          '受信コネクトの設定はありません\n(ゲーム内の受信設定は空でOKです)',
          textAlign: TextAlign.center,
          style: TextStyle(color: Color(0xFF8B949E)),
        ),
      );
    }

    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: 4,
      separatorBuilder: (context, index) => const SizedBox(height: 12),
      itemBuilder: (context, index) {
        final hasConnect = index < part.receiveConnects.length;
        final c = hasConnect ? part.receiveConnects[index] : null;

        return Container(
          decoration: BoxDecoration(
            color: hasConnect ? const Color(0xFF161B22) : const Color(0xFF0D1117),
            borderRadius: BorderRadius.circular(8),
            border: Border.all(
              color: hasConnect ? const Color(0xFF30363D) : const Color(0xFF21262D),
            ),
          ),
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(
                      color: hasConnect ? const Color(0xFF8957E5) : const Color(0xFF30363D),
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: Text(
                      '受信スロット ${index + 1}',
                      style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.bold,
                        fontSize: 11,
                      ),
                    ),
                  ),
                  const Spacer(),
                  if (hasConnect)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                      decoration: BoxDecoration(
                        color: const Color(0xFF238636),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        'CH ${c!.formattedChannel}',
                        style: const TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.bold,
                          fontSize: 12,
                        ),
                      ),
                    )
                  else
                    const Text(
                      '未設定 (なし)',
                      style: TextStyle(color: Color(0xFF8B949E), fontSize: 12),
                    ),
                ],
              ),
              if (hasConnect) ...[
                const SizedBox(height: 8),
                _buildFieldRow('受信チャンネル', '${c!.channelInt} (CH ${c.formattedChannel})'),
                const SizedBox(height: 4),
                _buildFieldRow('動作内容 (アクション)', c.typeLabel),
              ],
            ],
          ),
        );
      },
    );
  }

  // 基本動作設定タブ
  Widget _buildBaseSettingsTab(PartItem part) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Container(
          decoration: BoxDecoration(
            color: const Color(0xFF161B22),
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: const Color(0xFF30363D)),
          ),
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                '基本ステータス設定',
                style: TextStyle(
                  color: Color(0xFF58A6FF),
                  fontWeight: FontWeight.bold,
                  fontSize: 13,
                ),
              ),
              const SizedBox(height: 10),
              _buildSwitchStatusRow('初期表示状態', part.isVisible ? '表示 (ON)' : '非表示 (OFF)'),
              const Divider(color: Color(0xFF30363D), height: 16),
              _buildSwitchStatusRow('初期接触判定', part.isTouchable ? 'あり (ON)' : 'なし (OFF)'),
              const Divider(color: Color(0xFF30363D), height: 16),
              _buildSwitchStatusRow('初期アクセス設定', part.isAccessible ? '許可 (ON)' : '禁止 (OFF)'),
              const Divider(color: Color(0xFF30363D), height: 16),
              _buildSwitchStatusRow('初期機能無効化', part.initialDisabled ? '無効 (ON)' : '有効 (OFF)'),
            ],
          ),
        ),
        if (part.cubeType == CubeType.counter ||
            part.cubeType.startsWith('タイマー') ||
            part.cubeType == CubeType.delay) ...[
          const SizedBox(height: 12),
          Container(
            decoration: BoxDecoration(
              color: const Color(0xFF161B22),
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: const Color(0xFF30363D)),
            ),
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'キューブ固有パラメータ',
                  style: TextStyle(
                    color: Color(0xFF58A6FF),
                    fontWeight: FontWeight.bold,
                    fontSize: 13,
                  ),
                ),
                const SizedBox(height: 10),
                if (part.cubeType == CubeType.counter)
                  _buildFieldRow('カウント目標値', '${part.targetCount}'),
                if (part.cubeType.startsWith('タイマー'))
                  _buildFieldRow('タイマー時間', '${part.timerSeconds} 秒'),
                if (part.cubeType == CubeType.delay)
                  _buildFieldRow('ディレイ時間', '${part.delaySeconds} 秒'),
              ],
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildFieldRow(String label, String value) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: const TextStyle(color: Color(0xFF8B949E), fontSize: 13),
        ),
        Text(
          value,
          style: const TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.bold,
            fontSize: 13,
          ),
        ),
      ],
    );
  }

  Widget _buildSwitchStatusRow(String label, String status) {
    final isOn = status.contains('ON') || status.contains('表示') || status.contains('許可') || status.contains('あり');
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: const TextStyle(color: Color(0xFFC9D1D9), fontSize: 13),
        ),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
          decoration: BoxDecoration(
            color: isOn ? const Color(0xFF238636).withValues(alpha: 0.3) : const Color(0xFFDA3633).withValues(alpha: 0.3),
            borderRadius: BorderRadius.circular(4),
            border: Border.all(
              color: isOn ? const Color(0xFF238636) : const Color(0xFFDA3633),
            ),
          ),
          child: Text(
            status,
            style: TextStyle(
              color: isOn ? const Color(0xFF3FB950) : const Color(0xFFF85149),
              fontWeight: FontWeight.bold,
              fontSize: 12,
            ),
          ),
        ),
      ],
    );
  }
}
