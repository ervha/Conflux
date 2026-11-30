// P09 配線チェックリスト画面。spaces/{sid}/data/checks を表示・更新する（J7・案A）。
// オーナー・編集者のみ変更でき、閲覧者は読み取り専用（確認・テキストコピーのみ可能）。
import { useMemo, useState } from 'react';
import { Check, CheckSquare, Copy, Lock, Square, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Toggle } from '@/components/ui/toggle';
import { channelBadgeTextColor, channelColor } from '@/board/channelColors';
import { checkKey, orderedParts } from '@/data';
import {
  formatChannel,
  getConnectLabel,
  getCubeLabel,
  isSendType,
  sortConnectRows,
  type OrderedConnectRow,
  type Part,
} from '@/domain';
import { ChannelMemoEditor } from './ChannelMemoEditor';
import { formatWiringSummary } from './formatSummary';
import type { ChecklistViewMode, CheckRowEntry, WiringChecklistPanelProps } from './types';

interface RowItem {
  readonly part: Part;
  readonly row: OrderedConnectRow;
  readonly key: string;
}

export function WiringChecklistPanel({
  spaceName,
  parts,
  memos,
  checked,
  canEdit,
  loading = false,
  error = null,
  onToggle,
  onSetMany,
  onSaveMemo,
  onFocusChannel,
  onClose,
}: WiringChecklistPanelProps) {
  const [viewMode, setViewMode] = useState<ChecklistViewMode>('channel');
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const [copied, setCopied] = useState(false);

  const sortedParts = useMemo(
    () => orderedParts({ name: spaceName, parts: new Map(parts.map((p) => [p.id, p])), memos }),
    [spaceName, parts, memos],
  );

  const allItems = useMemo<RowItem[]>(() => {
    const list: RowItem[] = [];
    for (const part of sortedParts) {
      for (const row of sortConnectRows(part.connects)) {
        list.push({ part, row, key: checkKey(part.id, row.id) });
      }
    }
    return list;
  }, [sortedParts]);

  const totalCount = allItems.length;
  const completedCount = useMemo(
    () => allItems.reduce((acc, item) => (checked[item.key] === true ? acc + 1 : acc), 0),
    [allItems, checked],
  );
  const percent = totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);
  const isAllDone = totalCount > 0 && completedCount === totalCount;

  const channelGroups = useMemo(() => {
    const byChannel = new Map<number, RowItem[]>();
    for (const item of allItems) {
      let group = byChannel.get(item.row.channel);
      if (!group) byChannel.set(item.row.channel, (group = []));
      group.push(item);
    }
    return [...byChannel.entries()]
      .sort(([a], [b]) => a - b)
      .map(([channel, items]) => {
        const done = items.filter((i) => checked[i.key] === true).length;
        const visible = onlyIncomplete ? items.filter((i) => checked[i.key] !== true) : items;
        return { channel, items, visible, done, total: items.length };
      })
      .filter((g) => g.visible.length > 0);
  }, [allItems, checked, onlyIncomplete]);

  const partGroups = useMemo(
    () =>
      sortedParts
        .map((part) => {
          const rows = sortConnectRows(part.connects).map((row) => ({
            part,
            row,
            key: checkKey(part.id, row.id),
          }));
          const done = rows.filter((i) => checked[i.key] === true).length;
          const visible = onlyIncomplete ? rows.filter((i) => checked[i.key] !== true) : rows;
          return { part, items: rows, visible, done, total: rows.length };
        })
        .filter((g) => g.visible.length > 0),
    [sortedParts, checked, onlyIncomplete],
  );

  const handleSetAll = (nextChecked: boolean) => {
    if (!canEdit) return;
    const entries: CheckRowEntry[] = allItems.map((item) => ({
      partId: item.part.id,
      rowId: item.row.id,
      checked: nextChecked,
    }));
    onSetMany(entries);
  };

  const handleCopy = async () => {
    const text = formatWiringSummary(spaceName, sortedParts, memos, checked);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      aria-label="配線チェックリスト"
      className="flex h-full flex-col bg-card text-card-foreground"
    >
      <div className="flex items-start justify-between gap-2 border-b bg-board-chrome/70 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold">配線チェック</h2>
            {spaceName && (
              <Badge variant="secondary" className="max-w-[140px] truncate rounded-[4px] py-0 text-[11px]">
                {spaceName}
              </Badge>
            )}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-mono tabular-nums font-medium text-foreground">
              {completedCount} / {totalCount} ({percent}%)
            </span>
            {isAllDone && (
              <span className="inline-flex items-center gap-1 font-medium text-board-success">
                <Check className="size-3.5" aria-hidden="true" />
                すべて完了
              </span>
            )}
          </div>
          <Progress
            value={percent}
            aria-label="配線チェック完了率"
            className="mt-1.5"
            indicatorClassName={isAllDone ? 'bg-board-success' : 'bg-board-info'}
          />
        </div>
        <Button variant="ghost" size="icon-xs" aria-label="配線チェックを閉じる" onClick={onClose}>
          <X />
        </Button>
      </div>

      {!canEdit && (
        <div className="flex items-center gap-2 border-b bg-muted/60 px-4 py-2 text-xs text-muted-foreground">
          <Lock className="size-3.5 shrink-0" aria-hidden="true" />
          <span>閲覧専用のためチェック状態は変更できません</span>
        </div>
      )}

      {error !== null && (
        <div
          role="alert"
          className="border-b bg-board-danger-subtle px-4 py-2 text-xs text-board-danger-ink"
        >
          配線チェックの同期に失敗しました: {error instanceof Error ? error.message : String(error)}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
        <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as ChecklistViewMode)}>
          <TabsList aria-label="表示順序">
            <TabsTrigger value="channel">チャンネル順</TabsTrigger>
            <TabsTrigger value="part">パーツ順</TabsTrigger>
          </TabsList>
        </Tabs>

        <Toggle
          variant="outline"
          size="xs"
          pressed={onlyIncomplete}
          onPressedChange={setOnlyIncomplete}
        >
          未完了のみ
        </Toggle>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b px-4 py-2">
        <div className="flex items-center gap-1.5">
          {canEdit && (
            <>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={totalCount === 0 || isAllDone}
                onClick={() => handleSetAll(true)}
              >
                <CheckSquare />
                すべて完了
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={totalCount === 0 || completedCount === 0}
                onClick={() => handleSetAll(false)}
              >
                <Square />
                すべて解除
              </Button>
            </>
          )}
        </div>
        <Button type="button" variant="ghost" size="xs" disabled={totalCount === 0} onClick={handleCopy}>
          <Copy />
          {copied ? 'コピー済み' : '一覧をコピー'}
        </Button>
      </div>

      <div className="sr-only" role="status" aria-live="polite">
        {copied ? '配線リストをクリップボードにコピーしました' : ''}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {loading ? (
          <p className="py-8 text-center text-xs text-muted-foreground">読み込み中...</p>
        ) : totalCount === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">
            このスペースにはコネクト行がありません。
          </p>
        ) : viewMode === 'channel' ? (
          channelGroups.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">未完了の配線はありません。</p>
          ) : (
            <div className="flex flex-col gap-3">
              {channelGroups.map((group) => {
                const bg = channelColor(group.channel);
                const fg = channelBadgeTextColor(bg);
                const memo = memos[String(group.channel)] ?? '';
                const displayMemo = memo.trim();
                const doneAll = group.done === group.total;
                return (
                  <div
                    key={group.channel}
                    className={`rounded-lg border p-3 ${
                      doneAll ? 'border-board-success/40 bg-board-success-subtle/40' : 'bg-background'
                    }`}
                  >
                    <div className="flex items-center gap-2 border-b pb-2">
                      <button
                        type="button"
                        className="rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                        style={{ backgroundColor: bg, color: fg }}
                        title={onFocusChannel ? `CH ${formatChannel(group.channel)} を盤面で強調` : undefined}
                        onClick={() => onFocusChannel?.(group.channel)}
                      >
                        CH {formatChannel(group.channel)}
                      </button>
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                        {displayMemo !== '' ? displayMemo : <span className="text-muted-foreground">用途メモなし</span>}
                      </span>
                      {canEdit && (
                        <ChannelMemoEditor
                          channel={group.channel}
                          memo={memo}
                          onSave={onSaveMemo}
                        />
                      )}
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          doneAll ? 'font-semibold text-board-success' : 'text-muted-foreground'
                        }`}
                      >
                        {group.done}/{group.total}
                      </span>
                    </div>
                    <ul className="mt-2 flex flex-col gap-1">
                      {group.visible.map(({ part, row, key }) => {
                        const isChecked = checked[key] === true;
                        const send = isSendType(row.type);
                        const inputId = `chk-ch-${key}`;
                        return (
                          <li key={key}>
                            <div
                              className={`flex items-start gap-2 rounded px-1.5 py-1 text-xs ${
                                canEdit ? 'hover:bg-muted/60' : ''
                              }`}
                            >
                              <Checkbox
                                id={inputId}
                                checked={isChecked}
                                disabled={!canEdit}
                                onCheckedChange={() => onToggle(part.id, row.id)}
                                className="mt-0.5"
                              />
                              <label
                                htmlFor={inputId}
                                className={`mobile-touch-target flex min-w-0 flex-1 items-center gap-2 md:items-start ${
                                  canEdit ? 'cursor-pointer' : 'cursor-default'
                                }`}
                              >
                                <Badge
                                  variant={send ? 'danger' : 'info'}
                                  className="mt-0.5 rounded-[4px] px-1 py-0 text-[10px]"
                                >
                                  {send ? '送信' : '受信'}
                                </Badge>
                                <span className="min-w-0 flex-1">
                                  <span
                                    className={`block truncate font-medium ${
                                      isChecked ? 'text-muted-foreground line-through' : 'text-foreground'
                                    }`}
                                  >
                                    {part.name}
                                  </span>
                                  <span
                                    className={`block truncate text-[11px] text-muted-foreground ${
                                      isChecked ? 'line-through' : ''
                                    }`}
                                  >
                                    {getConnectLabel(row.type)}
                                    {row.label.trim() ? ` / ${row.label.trim()}` : ''}
                                  </span>
                                </span>
                                <span className="shrink-0 text-[10px] text-muted-foreground">
                                  {getCubeLabel(part.cubeType)}
                                </span>
                              </label>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          )
        ) : partGroups.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">未完了の配線はありません。</p>
        ) : (
          <div className="flex flex-col gap-3">
            {partGroups.map(({ part, visible, done, total }) => {
              const doneAll = done === total;
              return (
                <div
                  key={part.id}
                  className={`rounded-lg border p-3 ${
                    doneAll ? 'border-board-success/40 bg-board-success-subtle/40' : 'bg-background'
                  }`}
                >
                  <div className="flex items-center gap-2 border-b pb-2">
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                      {part.name}
                    </span>
                    <Badge variant="secondary" className="rounded-[4px] py-0 text-[10px]">
                      {getCubeLabel(part.cubeType)}
                    </Badge>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        doneAll ? 'font-semibold text-board-success' : 'text-muted-foreground'
                      }`}
                    >
                      {done}/{total}
                    </span>
                  </div>
                  <ul className="mt-2 flex flex-col gap-1">
                    {visible.map(({ row, key }) => {
                      const isChecked = checked[key] === true;
                      const send = isSendType(row.type);
                      const bg = channelColor(row.channel);
                      const fg = channelBadgeTextColor(bg);
                      const inputId = `chk-pt-${key}`;
                      return (
                        <li key={key}>
                          <div
                            className={`flex items-center gap-2 rounded px-1.5 py-1 text-xs ${
                              canEdit ? 'hover:bg-muted/60' : ''
                            }`}
                          >
                            <Checkbox
                              id={inputId}
                              checked={isChecked}
                              disabled={!canEdit}
                              onCheckedChange={() => onToggle(part.id, row.id)}
                            />
                            <label
                              htmlFor={inputId}
                              className={`mobile-touch-target flex min-w-0 flex-1 items-center gap-2 ${
                                canEdit ? 'cursor-pointer' : 'cursor-default'
                              }`}
                            >
                              <Badge
                                variant={send ? 'danger' : 'info'}
                                className="rounded-[4px] px-1 py-0 text-[10px]"
                              >
                                {send ? '送信' : '受信'}
                              </Badge>
                              <span
                                className={`min-w-0 flex-1 truncate ${
                                  isChecked ? 'text-muted-foreground line-through' : 'text-foreground'
                                }`}
                              >
                                {getConnectLabel(row.type)}
                                {row.label.trim() ? ` (${row.label.trim()})` : ''}
                              </span>
                              <span
                                className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums"
                                style={{ backgroundColor: bg, color: fg }}
                              >
                                CH {formatChannel(row.channel)}
                              </span>
                            </label>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
