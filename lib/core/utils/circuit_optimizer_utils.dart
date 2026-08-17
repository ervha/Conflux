import '../../models/part_item.dart';
import '../../core/constants/cube_constants.dart';

enum OptimizationSeverity {
  high,   // パーツ数やコストを確実に削減できる
  medium, // チャンネルの節約や配線の簡素化
  low,    // ベストプラクティス・設定の改善提案
}

class OptimizationSuggestion {
  final String id;
  final String title;
  final String description;
  final OptimizationSeverity severity;
  final List<String> targetPartIds;
  final List<int> targetChannels;
  final String suggestedAction;

  OptimizationSuggestion({
    required this.id,
    required this.title,
    required this.description,
    required this.severity,
    required this.targetPartIds,
    this.targetChannels = const [],
    required this.suggestedAction,
  });
}

class CircuitOptimizerUtils {
  static List<OptimizationSuggestion> analyzeCircuit(List<PartItem> parts) {
    final suggestions = <OptimizationSuggestion>[];
    if (parts.isEmpty) return suggestions;

    final partMap = {for (var p in parts) p.id: p};

    // チャンネル使用状況の集計
    final sendChannelMap = <int, List<PartItem>>{};
    final receiveChannelMap = <int, List<PartItem>>{};

    for (final p in parts) {
      for (final c in p.sendConnects) {
        final ch = c.channelInt;
        if (ch > 0) {
          sendChannelMap.putIfAbsent(ch, () => []).add(p);
        }
      }
      for (final c in p.receiveConnects) {
        final ch = c.channelInt;
        if (ch > 0) {
          receiveChannelMap.putIfAbsent(ch, () => []).add(p);
        }
      }
    }

    // 1. 孤立・未接続パーツの検出（コスト浪費パーツ）
    for (final p in parts) {
      final sends = p.sendConnects;
      final recvs = p.receiveConnects;
      if (sends.isEmpty && recvs.isEmpty) {
        suggestions.add(OptimizationSuggestion(
          id: 'isolated_${p.id}',
          title: '未接続パーツの削除または配線',
          description: '「${p.partName}」(${p.cubeType}) は送信・受信コネクトが1つも設定されていません。設置コストを浪費している可能性があります。',
          severity: OptimizationSeverity.high,
          targetPartIds: [p.id],
          suggestedAction: '不要であればパーツを削除してクリスペ容量を節約してください。',
        ));
      }
    }

    // 2. 単なる中継キューブの検出（中継を飛ばして1パーツ削減）
    for (final p in parts) {
      if (p.cubeType == CubeType.commonOther || p.cubeType == CubeType.delay) {
        // ディレイ0秒、または単純に受信して即座に別CHに送るだけのパーツ
        if (p.delaySeconds == 0 &&
            p.receiveConnects.length == 1 &&
            p.sendConnects.length == 1) {
          final inCh = p.receiveConnects.first.channelInt;
          final outCh = p.sendConnects.first.channelInt;
          if (inCh != outCh && inCh > 0 && outCh > 0) {
            suggestions.add(OptimizationSuggestion(
              id: 'relay_${p.id}',
              title: '中継キューブの省略 (パーツ1個削減可能)',
              description: '「${p.partName}」は CH $inCh を受信して即座に CH $outCh へ送出するだけの中継になっています。CH $inCh の送信元から直接 CH $outCh または同一CHに統合することで、パーツを1個削減できます。',
              severity: OptimizationSeverity.high,
              targetPartIds: [p.id],
              targetChannels: [inCh, outCh],
              suggestedAction: '送信元のチャンネルを受信先と直接合わせることで、この中継パーツを削除できます。',
            ));
          }
        }
      }
    }

    // 3. 重複チャンネル・同一役割チャンネルの統合提案
    final sendToReceiveSignature = <int, String>{};
    for (final entry in sendChannelMap.entries) {
      final ch = entry.key;
      final receivers = receiveChannelMap[ch] ?? [];
      if (receivers.isNotEmpty) {
        final sig = receivers.map((r) => r.id).toList()..sort();
        final sigStr = sig.join(',');
        for (final prevEntry in sendToReceiveSignature.entries) {
          if (prevEntry.value == sigStr && prevEntry.key != ch) {
            suggestions.add(OptimizationSuggestion(
              id: 'dup_ch_${ch}_${prevEntry.key}',
              title: '同一宛先チャンネルの統合 (CH節約)',
              description: 'CH $ch と CH ${prevEntry.key} は全く同じパーツ群に送信されています。2つのチャンネルを1つに統合してチャンネル枠を節約できます。',
              severity: OptimizationSeverity.medium,
              targetPartIds: [...entry.value.map((p) => p.id), ...receivers.map((p) => p.id)],
              targetChannels: [ch, prevEntry.key],
              suggestedAction: 'CH $ch を CH ${prevEntry.key} に統合してチャンネル管理をシンプルにしてください。',
            ));
            break;
          }
        }
        sendToReceiveSignature[ch] = sigStr;
      }
    }

    // 4. 初期状態（非表示/接触無効/初期無効）によるリセット配線の省略
    for (final p in parts) {
      final hasHide = p.receiveConnects.any((c) => c.type == ConnectDefinitions.hide);
      final hasDisable = p.receiveConnects.any((c) => c.type == ConnectDefinitions.disable);

      if (hasHide && p.isVisible) {
        suggestions.add(OptimizationSuggestion(
          id: 'init_hide_${p.id}',
          title: '初期状態の「非表示」活用',
          description: '「${p.partName}」は非表示を受信するコネクトがありますが、基本状態が「初期表示: ON」になっています。基本設定で初期状態を「OFF(非表示)」に設定すれば、起動時の非表示シグナル配線を省略できます。',
          severity: OptimizationSeverity.low,
          targetPartIds: [p.id],
          suggestedAction: 'パーツ編集シートで「初期状態: 非表示」に変更してください。',
        ));
      }

      if (hasDisable && !p.initialDisabled) {
        suggestions.add(OptimizationSuggestion(
          id: 'init_disable_${p.id}',
          title: '初期状態の「初期無効」活用',
          description: '「${p.partName}」は無効化を受信するコネクトがありますが、基本状態が「初期無効: OFF」です。基本設定で「初期無効: ON」にすると初期化用の無効化配線を省けます。',
          severity: OptimizationSeverity.low,
          targetPartIds: [p.id],
          suggestedAction: 'パーツ編集シートで「初期無効: ON」にチェックを入れてください。',
        ));
      }
    }

    // 5. 混合キューブへの統合可能性の検出
    final destinationPartCounts = <String, List<PartItem>>{};
    for (final p in parts) {
      for (final c in p.sendConnects) {
        final ch = c.channelInt;
        final receivers = receiveChannelMap[ch] ?? [];
        for (final r in receivers) {
          destinationPartCounts.putIfAbsent(r.id, () => []).add(p);
        }
      }
    }

    for (final entry in destinationPartCounts.entries) {
      final destPart = partMap[entry.key];
      final senders = entry.value.toSet().toList();
      if (destPart != null &&
          destPart.cubeType != CubeType.logicAnd &&
          senders.length == 2 &&
          destPart.receiveConnects.length >= 2) {
        suggestions.add(OptimizationSuggestion(
          id: 'logic_merge_${destPart.id}',
          title: '混合キューブによる条件判定の集約',
          description: '「${destPart.partName}」は 2つの異なるパーツから個別にシグナルを受信しています。混合キューブを挟むことで「条件1と条件2が両方揃った時だけ起動」といった安全で確実なAND回路へリファクタリングできます。',
          severity: OptimizationSeverity.low,
          targetPartIds: [destPart.id, ...senders.map((s) => s.id)],
          suggestedAction: '混合キューブを設置して2条件の論理積(AND)を一元管理することを推奨します。',
        ));
      }
    }

    return suggestions;
  }
}
