// P09 配線チェックリストのテキストコピー用整形（絵文字なし）。
import { checkKey, orderedParts, type CheckMap, type MemoMap, type SpaceContent } from '@/data';
import { formatChannel, getConnectLabel, getCubeLabel, isSendType, sortConnectRows, type Part } from '@/domain';

export function formatWiringSummary(
  spaceName: string,
  parts: readonly Part[],
  memos: MemoMap,
  checked: CheckMap = {},
): string {
  const dummy: SpaceContent = { name: spaceName, parts: new Map(parts.map((p) => [p.id, p])), memos };
  const sorted = orderedParts(dummy);
  const lines: string[] = [`=== 配線チェックリスト (${spaceName || '名称未設定'}) ===`];

  for (const part of sorted) {
    const rows = sortConnectRows(part.connects);
    if (rows.length === 0) continue;
    lines.push(`[${part.name}] (${getCubeLabel(part.cubeType)})`);
    for (const row of rows) {
      const done = checked[checkKey(part.id, row.id)] === true ? '済' : '未';
      const dir = isSendType(row.type) ? '送信' : '受信';
      const memo = memos[String(row.channel)]?.trim();
      const memoPart = memo ? ` [${memo}]` : '';
      const rowLabel = row.label.trim() ? ` (${row.label.trim()})` : '';
      lines.push(`  - [${done}] [${dir}] ${getConnectLabel(row.type)}${rowLabel} -> CH ${formatChannel(row.channel)}${memoPart}`);
    }
  }

  if (lines.length === 1) {
    lines.push('配線が登録されていません。');
  }

  return lines.join('\n');
}
