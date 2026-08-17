import '../../core/constants/cube_constants.dart';
import '../../models/part_item.dart';

enum StressTestStatus {
  passed,  // 合格
  warning, // 軽微な懸念
  failed,  // 重大な不具合・詰み発生
}

class StressTestResult {
  final String testName;
  final String description;
  final StressTestStatus status;
  final String details;
  final List<String> affectedPartNames;

  StressTestResult({
    required this.testName,
    required this.description,
    required this.status,
    required this.details,
    this.affectedPartNames = const [],
  });
}

class CircuitStressTestUtils {
  static List<StressTestResult> runAllStressTests(List<PartItem> parts) {
    final results = <StressTestResult>[];
    if (parts.isEmpty) {
      results.add(StressTestResult(
        testName: 'パーツ存在確認',
        description: '回路にパーツが存在するか確認',
        status: StressTestStatus.warning,
        details: '検証対象のパーツがありません。パーツを追加してください。',
      ));
      return results;
    }

    results.add(_testResetCompleteness(parts));
    results.add(_testRapidTriggerResistance(parts));
    results.add(_testInfiniteLoopDetection(parts));
    results.add(_testLogicAndIntegrity(parts));

    return results;
  }

  static StressTestResult _testResetCompleteness(List<PartItem> parts) {
    final unresetParts = <String>[];

    for (final p in parts) {
      final recvs = p.receiveConnects;

      final isStateful = p.cubeType == CubeType.counter ||
          p.cubeType.startsWith('タイマー') ||
          p.cubeType == CubeType.logicAnd ||
          p.initialDisabled ||
          !p.isVisible;

      if (isStateful) {
        final hasResetConnect = recvs.any((c) =>
            c.type == ConnectDefinitions.resetCount ||
            c.type == ConnectDefinitions.timerReset ||
            c.type == ConnectDefinitions.resetReceived ||
            c.type == ConnectDefinitions.show ||
            c.type == ConnectDefinitions.hide ||
            c.type == ConnectDefinitions.enable ||
            c.type == ConnectDefinitions.disable);

        if (!hasResetConnect && recvs.isNotEmpty) {
          unresetParts.add('${p.partName} (${p.cubeType})');
        }
      }
    }

    if (unresetParts.isEmpty) {
      return StressTestResult(
        testName: 'リセット網羅性テスト (再挑戦・周回耐性)',
        description: 'プレイヤーのクリア後やリタイア時に全パーツが正常に初期化されるかを検証',
        status: StressTestStatus.passed,
        details: '状態を持つすべてのパーツにリセットまたは初期化コネクトが設定されており、周回プレイに耐えられます。',
      );
    } else {
      return StressTestResult(
        testName: 'リセット網羅性テスト (再挑戦・周回耐性)',
        description: 'プレイヤーのクリア後やリタイア時に全パーツが正常に初期化されるかを検証',
        status: StressTestStatus.warning,
        details: '以下の状態保持パーツにリセット信号が設定されていません。一度起動した後に元に戻らない（詰み）可能性があります。\n• ${unresetParts.join("\n• ")}',
        affectedPartNames: unresetParts,
      );
    }
  }

  static StressTestResult _testRapidTriggerResistance(List<PartItem> parts) {
    final spamVulnerableParts = <String>[];

    for (final p in parts) {
      if (p.cubeType == CubeType.counter) {
        if (p.targetCount <= 1) {
          spamVulnerableParts.add('${p.partName}: カウンタ目標値が低く、連打時に誤検知する可能性があります');
        }
      }

      if (p.cubeType == CubeType.buttonOrSwitch) {
        final hasSelfDisable = p.sendConnects.any((c) => c.type == ConnectDefinitions.disable);
        if (!hasSelfDisable && p.sendConnects.length >= 3) {
          spamVulnerableParts.add('${p.partName}: 送信コネクトが多く、連打時にシグナルが混雑する可能性があります');
        }
      }
    }

    if (spamVulnerableParts.isEmpty) {
      return StressTestResult(
        testName: '高速連打・同時押し耐性テスト',
        description: 'プレイヤーによるボタン連打・マルチプレイでの同時押し時の耐性を検証',
        status: StressTestStatus.passed,
        details: '連打によるシグナルの破綻リスクは検出されませんでした。',
      );
    } else {
      return StressTestResult(
        testName: '高速連打・同時押し耐性テスト',
        description: 'プレイヤーによるボタン連打・マルチプレイでの同時押し時の耐性を検証',
        status: StressTestStatus.warning,
        details: '以下のパーツで連打時に多重送信やシグナルの渋滞が発生する可能性があります：\n• ${spamVulnerableParts.join("\n• ")}',
        affectedPartNames: spamVulnerableParts,
      );
    }
  }

  static StressTestResult _testInfiniteLoopDetection(List<PartItem> parts) {
    final partMap = {for (var p in parts) p.id: p};
    final graph = <String, List<String>>{};

    for (final p in parts) {
      for (final s in p.sendConnects) {
        final ch = s.channelInt;
        for (final r in parts) {
          if (r.receiveConnects.any((rc) => rc.channelInt == ch)) {
            graph.putIfAbsent(p.id, () => []).add(r.id);
          }
        }
      }
    }

    final visited = <String, int>{};
    final loopNodes = <String>[];
    bool hasZeroDelayLoop = false;

    void dfs(String u, List<String> path) {
      visited[u] = 1;

      for (final v in graph[u] ?? []) {
        if (visited[v] == 1) {
          final loopPath = [...path, v];
          bool hasDelayInLoop = false;
          for (final id in loopPath) {
            final part = partMap[id];
            if (part != null) {
              if (part.cubeType == CubeType.delay && part.delaySeconds > 0) {
                hasDelayInLoop = true;
                break;
              }
              if (part.cubeType.startsWith('タイマー') && part.timerSeconds > 0) {
                hasDelayInLoop = true;
                break;
              }
            }
          }
          if (!hasDelayInLoop) {
            hasZeroDelayLoop = true;
            loopNodes.add(partMap[u]?.partName ?? u);
          }
        } else if (visited[v] == null || visited[v] == 0) {
          dfs(v, [...path, v]);
        }
      }
      visited[u] = 2;
    }

    for (final p in parts) {
      if (visited[p.id] == null || visited[p.id] == 0) {
        dfs(p.id, [p.id]);
      }
    }

    if (!hasZeroDelayLoop) {
      return StressTestResult(
        testName: '無限ループ・同一フレーム暴走テスト',
        description: 'ディレイのない即時無限シグナルループによるフリーズ・クラッシュを検証',
        status: StressTestStatus.passed,
        details: 'ディレイのない危険な無限再帰ループは存在しません。安全です。',
      );
    } else {
      return StressTestResult(
        testName: '無限ループ・同一フレーム暴走テスト',
        description: 'ディレイのない即時無限シグナルループによるフリーズ・クラッシュを検証',
        status: StressTestStatus.failed,
        details: '【重大な警告】ディレイ（遅延）を含まない即時無限ループが検出されました！ゲーム内でフリーズやシグナル消失を引き起こす危険があります。\n関連パーツ: ${loopNodes.toSet().join(", ")}\n対策: ループ内にディレイキューブまたはタイマーキューブ（0.5秒以上）を挟んでください。',
        affectedPartNames: loopNodes.toSet().toList(),
      );
    }
  }

  static StressTestResult _testLogicAndIntegrity(List<PartItem> parts) {
    final logicParts = parts.where((p) => p.cubeType == CubeType.logicAnd).toList();
    if (logicParts.isEmpty) {
      return StressTestResult(
        testName: '混合キューブ（AND条件）整合性テスト',
        description: '条件1・2の独立保持とリセット配線の正確性を検証',
        status: StressTestStatus.passed,
        details: '混合キューブは使用されていません。',
      );
    }

    final issues = <String>[];
    for (final lp in logicParts) {
      final recvs = lp.receiveConnects;
      final hasCond1 = recvs.any((c) => c.type == ConnectDefinitions.receiveCond1);
      final hasCond2 = recvs.any((c) => c.type == ConnectDefinitions.receiveCond2);
      final hasReset = recvs.any((c) => c.type == ConnectDefinitions.resetReceived);

      if (!hasCond1 || !hasCond2) {
        issues.add('${lp.partName}: 条件1または条件2の受信コネクトが不足しています');
      }
      if (!hasReset) {
        issues.add('${lp.partName}: 条件1・2のリセットコネクトがありません（2回目の判定ができません）');
      }
    }

    if (issues.isEmpty) {
      return StressTestResult(
        testName: '混合キューブ（AND条件）整合性テスト',
        description: '条件1・2の独立保持とリセット配線の正確性を検証',
        status: StressTestStatus.passed,
        details: 'すべての混合キューブに条件1・条件2およびリセットコネクトが正しく備わっています。',
      );
    } else {
      return StressTestResult(
        testName: '混合キューブ（AND条件）整合性テスト',
        description: '条件1・2の独立保持とリセット配線の正確性を検証',
        status: StressTestStatus.warning,
        details: '混合キューブの設定に不備が見つかりました：\n• ${issues.join("\n• ")}',
        affectedPartNames: logicParts.map((p) => p.partName).toList(),
      );
    }
  }
}
