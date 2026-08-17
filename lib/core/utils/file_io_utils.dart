import 'dart:convert';
import 'package:csv/csv.dart';
import 'package:file_picker/file_picker.dart';
import 'package:share_plus/share_plus.dart';
import '../../models/connect_item.dart';
import '../../models/part_item.dart';

enum FileImportType { csv, json, base64 }

class FileImportPayload {
  final FileImportType type;
  final List<PartItem>? csvParts;
  final Map<String, dynamic>? jsonData;
  final String? base64Code;

  FileImportPayload.csv(this.csvParts)
      : type = FileImportType.csv,
        jsonData = null,
        base64Code = null;

  FileImportPayload.json(this.jsonData)
      : type = FileImportType.json,
        csvParts = null,
        base64Code = null;

  FileImportPayload.base64(this.base64Code)
      : type = FileImportType.base64,
        csvParts = null,
        jsonData = null;
}

class FileIOUtils {
  static String exportToJson({
    required List<String> spaces,
    required List<PartItem> parts,
  }) {
    final exportData = {
      'version': '1.0',
      'exportedAt': DateTime.now().toIso8601String(),
      'spaces': spaces,
      'parts': parts.map((p) => p.toJson()).toList(),
    };
    return const JsonEncoder.withIndent('  ').convert(exportData);
  }

  static Map<String, dynamic>? parseJson(String jsonString) {
    try {
      final decoded = json.decode(jsonString);
      if (decoded is Map<String, dynamic>) {
        final spacesList = (decoded['spaces'] as List<dynamic>?)
                ?.map((e) => e.toString())
                .toList() ??
            ['スペース1'];

        List<dynamic> rawParts = [];
        if (decoded['parts'] is List) {
          rawParts = decoded['parts'] as List;
        } else if (decoded['data'] is List) {
          rawParts = decoded['data'] as List;
        }

        final partsList = rawParts
            .map((e) => PartItem.fromJson(e as Map<String, dynamic>))
            .toList();

        return {
          'spaces': spacesList,
          'parts': partsList,
        };
      } else if (decoded is List) {
        final partsList = decoded
            .map((e) => PartItem.fromJson(e as Map<String, dynamic>))
            .toList();
        final detectedSpaces = partsList.map((p) => p.space).toSet().toList();
        return {
          'spaces': detectedSpaces.isEmpty ? ['スペース1'] : detectedSpaces,
          'parts': partsList,
        };
      }
    } catch (_) {}
    return null;
  }

  static String exportToCsv(List<PartItem> parts) {
    final rows = <List<dynamic>>[];
    rows.add([
      'スペース',
      'パーツ名',
      'キューブ種別',
      'タグ',
      'コネクト設定',
      '基本状態(表示/接触/アクセス/初期無効)',
      '動作内容・説明',
      '詳細設定',
    ]);

    for (final part in parts) {
      final connStrings = part.connects.map((c) {
        final dir = c.isSend ? '送信' : '受信';
        return '[$dir:${c.formattedChannel}:${c.type}:${c.label}]';
      }).join('; ');

      final basicState =
          '表示:${part.isVisible ? 1 : 0}, 接触:${part.isTouchable ? 1 : 0}, アクセス:${part.isAccessible ? 1 : 0}, 初期無効:${part.initialDisabled ? 1 : 0}';

      final details =
          '遅延:${part.delaySeconds}s, カウント:${part.targetCount}, タイマー:${part.timerSeconds}s/${part.timerSendSeconds}s, テキスト:${part.textEffect}, SE:${part.soundEffect}, 転移:${part.teleportNum}, マイン:${part.mineDirection}/${part.mineReturnTime}s/${part.mineDistance}, アクション:${part.actionType}';

      rows.add([
        part.space,
        part.partName,
        part.cubeType,
        part.tag,
        connStrings,
        basicState,
        part.description,
        details,
      ]);
    }

    return const ListToCsvConverter().convert(rows);
  }

  static List<PartItem> parseCsv(String csvString) {
    try {
      final rows = const CsvToListConverter().convert(csvString);
      if (rows.length <= 1) return [];

      final parts = <PartItem>[];
      for (int i = 1; i < rows.length; i++) {
        final row = rows[i];
        if (row.length < 3) continue;

        final space = row[0].toString().trim();
        final partName = row[1].toString().trim();
        final cubeType = row[2].toString().trim();
        final tag = row.length > 3 ? row[3].toString().trim() : '';
        final connStr = row.length > 4 ? row[4].toString().trim() : '';
        final desc = row.length > 6 ? row[6].toString().trim() : '';

        final connects = <ConnectItem>[];
        if (connStr.isNotEmpty) {
          final items = connStr.split(';');
          for (final item in items) {
            final trimmed = item.replaceAll('[', '').replaceAll(']', '').trim();
            final partsArr = trimmed.split(':');
            if (partsArr.length >= 3) {
              final ch = partsArr[1];
              final type = partsArr[2];
              final label = partsArr.length > 3 ? partsArr[3] : '';
              connects.add(ConnectItem(
                id: DateTime.now().microsecondsSinceEpoch.toString(),
                type: type,
                label: label,
                channelNumber: ch,
              ));
            }
          }
        }

        parts.add(PartItem(
          id: DateTime.now().microsecondsSinceEpoch.toString() + i.toString(),
          space: space.isEmpty ? 'スペース1' : space,
          partName: partName,
          cubeType: cubeType,
          tag: tag,
          description: desc,
          connects: connects,
        ));
      }
      return parts;
    } catch (_) {
      return [];
    }
  }

  static Future<FileImportPayload?> pickAndImportFile() async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['csv', 'json', 'connect', 'b64', 'txt'],
      withData: true,
    );

    if (result == null || result.files.isEmpty) return null;
    final file = result.files.first;
    if (file.bytes == null) return null;

    final content = utf8.decode(file.bytes!);
    final ext = file.extension?.toLowerCase() ?? '';

    if (ext == 'json' || content.trim().startsWith('{') || content.trim().startsWith('[')) {
      final parsedJson = parseJson(content);
      if (parsedJson != null) {
        return FileImportPayload.json(parsedJson);
      }
    }

    if (ext == 'connect' || ext == 'b64') {
      return FileImportPayload.base64(content.trim());
    }

    final parsedCsv = parseCsv(content);
    if (parsedCsv.isNotEmpty) {
      return FileImportPayload.csv(parsedCsv);
    }

    try {
      final decoded = utf8.decode(base64Decode(content.trim()));
      if (decoded.contains('parts') || decoded.contains('spaces')) {
        return FileImportPayload.base64(content.trim());
      }
    } catch (_) {}

    return null;
  }

  static Future<void> exportAndShareBase64File({
    required String spaceName,
    required String base64Code,
  }) async {
    final bytes = utf8.encode(base64Code);
    final dateStr = DateTime.now().toIso8601String().substring(0, 10);
    final filename = 'Connect_${spaceName}_$dateStr.connect';

    await Share.shareXFiles(
      [
        XFile.fromData(
          bytes,
          name: filename,
          mimeType: 'text/plain',
        ),
      ],
      subject: 'Connect スペースファイル - $spaceName',
    );
  }

  static Future<void> exportAndShareCsvFile({
    required String spaceName,
    required List<PartItem> parts,
  }) async {
    final csvString = exportToCsv(parts);
    final bytes = utf8.encode(csvString);
    final dateStr = DateTime.now().toIso8601String().substring(0, 10);
    final filename = 'Connect_${spaceName}_$dateStr.csv';

    await Share.shareXFiles(
      [
        XFile.fromData(
          bytes,
          name: filename,
          mimeType: 'text/csv',
        ),
      ],
      subject: 'Connect CSV - $spaceName',
    );
  }

  static Future<void> exportAndShareJsonFile({
    required List<String> spaces,
    required List<PartItem> parts,
  }) async {
    final jsonString = exportToJson(spaces: spaces, parts: parts);
    final bytes = utf8.encode(jsonString);
    final dateStr = DateTime.now().toIso8601String().substring(0, 10);
    final filename = 'Connect_Backup_$dateStr.json';

    await Share.shareXFiles(
      [
        XFile.fromData(
          bytes,
          name: filename,
          mimeType: 'application/json',
        ),
      ],
      subject: 'Connect JSON バックアップ',
    );
  }
}
