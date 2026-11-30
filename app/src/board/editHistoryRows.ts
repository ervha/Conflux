import type { DiffHistoryEntry, RewindTarget } from '@/data';

type HistoryRestore = { readonly target: RewindTarget; readonly label: string };

type HistoryRow = { readonly entry: DiffHistoryEntry } & (
  | { readonly kind: 'single'; readonly restore: HistoryRestore | null }
  | { readonly kind: 'moves'; readonly restore: HistoryRestore }
);

const DATE_FORMATTER = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

export function formatHistoryDate(timestamp: number): string {
  return DATE_FORMATTER.format(timestamp);
}

function movedPartId(entry: DiffHistoryEntry): string | undefined {
  const [change] = entry.changes;
  if (
    entry.origin === 'edit' &&
    entry.summary.startsWith('パーツを移動') &&
    entry.changes.length === 1 &&
    change?.t === 'update' &&
    change.edits.length > 0 &&
    change.edits.every(({ path }) => path.length === 1 && (path[0] === 'x' || path[0] === 'y'))
  ) {
    return change.id;
  }
}

export function groupEditHistory(history: readonly DiffHistoryEntry[]) {
  const rows: HistoryRow[] = [];

  for (const [index, entry] of history.entries()) {
    const previousRow = rows.at(-1);
    const partId = movedPartId(entry);

    if (previousRow && partId !== undefined && partId === movedPartId(previousRow.entry)) {
      const beforeRun = history[index - 2];
      rows[rows.length - 1] = {
        kind: 'moves',
        entry,
        restore: previousRow.kind === 'moves'
          ? previousRow.restore
          : {
              target: beforeRun ? { kind: 'after', entryId: beforeRun.id } : { kind: 'before-oldest' },
              label: `#${previousRow.entry.seq} の移動前`,
            },
      };
    } else {
      rows.push({
        kind: 'single',
        entry,
        restore: index === history.length - 1
          ? null
          : {
              target: { kind: 'after', entryId: entry.id },
              label: `#${entry.seq} ${entry.summary}`,
            },
      });
    }
  }

  const days = new Map<string, HistoryRow[]>();
  rows.reverse().sort((a, b) => b.entry.timestamp - a.entry.timestamp);
  for (const row of rows) {
    const date = formatHistoryDate(row.entry.timestamp);
    const day = days.get(date);
    if (day) day.push(row);
    else days.set(date, [row]);
  }
  return days;
}
