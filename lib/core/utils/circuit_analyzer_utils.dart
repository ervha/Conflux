import '../../models/part_item.dart';
import '../constants/cube_constants.dart';

class CircuitDiagnosisItem {
  final String title;
  final String description;
  final bool isError;
  final List<String> relatedPartIds;
  final int? relatedChannel;

  CircuitDiagnosisItem({
    required this.title,
    required this.description,
    this.isError = false,
    this.relatedPartIds = const [],
    this.relatedChannel,
  });
}

class CircuitDiagnosisReport {
  final List<CircuitDiagnosisItem> items;
  final int healthScore;

  CircuitDiagnosisReport({
    required this.items,
    required this.healthScore,
  });

  bool get hasIssues => items.isNotEmpty;
  bool get hasErrors => items.any((i) => i.isError);
}

class CircuitAnalyzerUtils {
  static CircuitDiagnosisReport analyzeCircuit(List<PartItem> parts) {
    final issues = <CircuitDiagnosisItem>[];

    if (parts.isEmpty) {
      return CircuitDiagnosisReport(items: [], healthScore: 100);
    }

    final channelSendTypes = <int, Set<String>>{};
    for (final p in parts) {
      for (final c in p.sendConnects) {
        channelSendTypes.putIfAbsent(c.channelInt, () => {}).add(c.type);
      }
    }

    for (final entry in channelSendTypes.entries) {
      final ch = entry.key;
      final types = entry.value;
      if (types.contains(ConnectDefinitions.sendOn) &&
          types.contains(ConnectDefinitions.sendOff)) {
        issues.add(
          CircuitDiagnosisItem(
            title: 'チャンネル CH ${ch.toString().padLeft(3, "0")} で ON/OFF 送信が混在',
            description: '同一チャンネルに ON送信 と OFF送信 の両方が存在します。同時発火時に競合する可能性があります。',
            isError: false,
            relatedChannel: ch,
          ),
        );
      }
    }

    final adj = <String, List<String>>{};
    final isDelayNode = <String, bool>{};

    for (final p in parts) {
      adj[p.id] = [];
      isDelayNode[p.id] = p.cubeType == CubeType.delay;
    }

    for (final sender in parts) {
      for (final sendConn in sender.sendConnects) {
        final ch = sendConn.channelInt;
        for (final receiver in parts) {
          if (sender.id != receiver.id) {
            if (receiver.receiveConnects.any((rc) => rc.channelInt == ch)) {
              adj[sender.id]?.add(receiver.id);
            }
          }
        }
      }
    }

    final visited = <String, bool>{};
    final recStack = <String, bool>{};

    void checkCycle(String node, List<String> path) {
      visited[node] = true;
      recStack[node] = true;
      path.add(node);

      for (final neighbor in adj[node] ?? []) {
        if (!(visited[neighbor] ?? false)) {
          checkCycle(neighbor, List.from(path));
        } else if (recStack[neighbor] ?? false) {
          final cyclePath = path.sublist(path.indexOf(neighbor));
          final hasDelay = cyclePath.any((nId) => isDelayNode[nId] ?? false);

          if (!hasDelay) {
            final partNames = cyclePath.map((id) {
              final found = parts.where((p) => p.id == id);
              return found.isNotEmpty ? found.first.partName : id;
            }).join(' -> ');

            issues.add(
              CircuitDiagnosisItem(
                title: 'ディレイなしのシグナル無限ループを検知',
                description: '「$partNames」間でディレイキューブを挟まない循環配線があります。ゲーム内でスタック・負荷の原因になります。',
                isError: true,
                relatedPartIds: cyclePath,
              ),
            );
          }
        }
      }

      recStack[node] = false;
    }

    for (final p in parts) {
      if (!(visited[p.id] ?? false)) {
        checkCycle(p.id, []);
      }
    }

    int score = 100;
    for (final issue in issues) {
      if (issue.isError) {
        score -= 25;
      } else {
        score -= 10;
      }
    }
    score = score.clamp(0, 100);

    return CircuitDiagnosisReport(items: issues, healthScore: score);
  }
}
