// チャンネル ID 一括変更（範囲シフト・番号置換）ドロワー（論点 2・P08 ロジック利用）。
// 入力補助として現在の使用中チャンネル一覧を表示し、全チャンネル表・一括メモ編集の独立画面（P08）とは境界を分ける。
import { AlertTriangle, Check, Lock, Repeat, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  channelMatrix,
  planReplace,
  planShift,
  rowsMissedByPlan,
  type ChannelMemos,
  type ChannelPlan,
} from '@/analysis';
import { channelBadgeBackgroundColor, channelBadgeTextColor, channelColor } from '@/board/channelColors';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { orderedParts } from '@/data';
import { CHANNEL_RANGE, formatChannel } from '@/domain';
import { useBoardStore } from '@/stores/useBoardStore';
import { selectBoardContent, useSpaceStore } from '@/stores/useSpaceStore';
import { recordTelemetryEvent } from '@/telemetry/browser';

type BulkMode = 'shift' | 'replace';

function parseChannelInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < CHANNEL_RANGE.min || num > CHANNEL_RANGE.max) return null;
  return num;
}

function parseOffsetInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[+-]?\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num === 0) return null;
  return num;
}

function toMemoMap(memos: Readonly<Record<string, string>>): ChannelMemos {
  const map = new Map<number, string>();
  for (const [k, v] of Object.entries(memos)) {
    const ch = Number(k);
    if (Number.isInteger(ch) && v !== '') map.set(ch, v);
  }
  return map;
}

export function ChannelBulkEditPanel({ onClose }: { readonly onClose: () => void }) {
  const content = useSpaceStore(selectBoardContent);
  const canEdit = useSpaceStore((s) => s.canEdit);
  const dispatch = useSpaceStore((s) => s.dispatch);
  const setFocus = useBoardStore((s) => s.setFocus);

  const [mode, setMode] = useState<BulkMode>('shift');
  const [shiftFrom, setShiftFrom] = useState('1');
  const [shiftTo, setShiftTo] = useState('999');
  const [shiftOffset, setShiftOffset] = useState('10');

  const [replaceFrom, setReplaceFrom] = useState('1');
  const [replaceTo, setReplaceTo] = useState('2');

  const [memoChoiceState, setMemoChoiceState] = useState<{
    readonly planKey: string;
    readonly choices: Readonly<Record<number, string>>;
  }>({ planKey: '', choices: {} });

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [warningNotice, setWarningNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const parts = useMemo(() => orderedParts(content), [content]);
  const currentMemos = useMemo(() => toMemoMap(content.memos), [content.memos]);
  const usedChannels = useMemo(() => channelMatrix(parts, currentMemos), [parts, currentMemos]);

  const { plan, validationError } = useMemo((): {
    readonly plan: ChannelPlan | null;
    readonly validationError: string | null;
  } => {
    if (mode === 'shift') {
      const from = parseChannelInput(shiftFrom);
      const to = parseChannelInput(shiftTo);
      const offset = parseOffsetInput(shiftOffset);
      if (from === null || to === null) {
        return { plan: null, validationError: '開始・終了チャンネルは 1〜999 の整数で指定してください。' };
      }
      if (from > to) {
        return { plan: null, validationError: '開始チャンネルは終了チャンネル以下にしてください。' };
      }
      if (offset === null) {
        return { plan: null, validationError: 'シフト量は 0 以外の整数で指定してください。' };
      }
      return { plan: planShift(parts, currentMemos, { from, to, offset }), validationError: null };
    }

    const from = parseChannelInput(replaceFrom);
    const to = parseChannelInput(replaceTo);
    if (from === null || to === null) {
      return { plan: null, validationError: '変更元・変更先チャンネルは 1〜999 の整数で指定してください。' };
    }
    return { plan: planReplace(parts, currentMemos, from, to), validationError: null };
  }, [mode, shiftFrom, shiftTo, shiftOffset, replaceFrom, replaceTo, parts, currentMemos]);

  const planKey = useMemo(() => {
    if (!plan) return '';
    return JSON.stringify({
      move: plan.move,
      conflicts: plan.memoConflicts.map((c) => [c.channel, c.memos]),
    });
  }, [plan]);

  const resolvedMemoChoices = useMemo<Readonly<Record<number, string>>>(() => {
    if (memoChoiceState.planKey !== planKey) return {};
    return memoChoiceState.choices;
  }, [memoChoiceState, planKey]);

  const setConflictChoice = (channel: number, value: string) => {
    setMemoChoiceState({
      planKey,
      choices: {
        ...resolvedMemoChoices,
        [channel]: value,
      },
    });
  };

  const affectedPartsCount = useMemo(() => {
    if (!plan) return 0;
    return new Set(plan.rowChanges.map((r) => r.partId)).size;
  }, [plan]);

  const unresolvedConflicts = useMemo(() => {
    if (!plan) return 0;
    return plan.memoConflicts.filter(
      (c) => !Object.prototype.hasOwnProperty.call(resolvedMemoChoices, c.channel),
    ).length;
  }, [plan, resolvedMemoChoices]);

  const hasEffect = Boolean(plan && (plan.rowChanges.length > 0 || plan.memoMoves.size > 0));

  const canApply =
    canEdit &&
    validationError === null &&
    plan !== null &&
    hasEffect &&
    unresolvedConflicts === 0;

  const handleConfirmApply = async () => {
    if (!plan || !canApply) return;
    setConfirmOpen(false);
    setNotice(null);
    setWarningNotice(null);
    setErrorMsg(null);
    try {
      const choiceMap = new Map<number, string>();
      for (const conflict of plan.memoConflicts) {
        choiceMap.set(conflict.channel, resolvedMemoChoices[conflict.channel] ?? '');
      }
      const res = dispatch({
        type: 'applyChannelPlan',
        plan,
        memoChoices: choiceMap,
      });
      await res.done;
      recordTelemetryEvent('channel_bulk_edit');

      const latestParts = orderedParts(useSpaceStore.getState().content);
      const missed = rowsMissedByPlan(latestParts, plan);
      if (missed.length > 0) {
        setWarningNotice(
          `適用中に範囲内の行（${missed.length} 行）が追加・更新されました。必要に応じて再度実行してください。`,
        );
      }
      setNotice(
        `チャンネル ID を一括変更しました（${plan.rowChanges.length} 行・メモ ${plan.memoMoves.size} 件）。Ctrl+Z で 1 回で元に戻せます。`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'チャンネル一括変更に失敗しました。');
    }
  };

  return (
    <section
      aria-label="チャンネル ID 一括変更"
      className="flex h-full flex-col bg-card text-card-foreground"
    >
      <div className="flex items-start justify-between gap-2 border-b bg-surface-chrome px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">CH 一括変更</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            チャンネル番号の範囲シフト・置換とメモ衝突の解決
          </p>
        </div>
        <Button type="button" variant="ghost" size="icon-xs" aria-label="CH 一括変更を閉じる" onClick={onClose}>
          <X />
        </Button>
      </div>

      {!canEdit && (
        <div className="flex items-center gap-2 border-b bg-muted/60 px-4 py-2 text-xs text-muted-foreground">
          <Lock className="size-3.5 shrink-0" aria-hidden="true" />
          <span>閲覧専用のためチャンネル ID は変更できません</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b bg-board-info-subtle px-4 py-2 text-xs text-board-info"
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="shrink-0 underline">
            閉じる
          </button>
        </div>
      )}

      {warningNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b bg-board-warning-subtle px-4 py-2 text-xs text-board-warning"
        >
          <span>{warningNotice}</span>
          <button type="button" onClick={() => setWarningNotice(null)} className="shrink-0 underline">
            閉じる
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b bg-board-danger-subtle px-4 py-2 text-xs text-board-danger-ink"
        >
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="shrink-0 underline">
            閉じる
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 space-y-4">
        <Tabs
          value={mode}
          onValueChange={(v) => {
            setMode(v as BulkMode);
            setNotice(null);
            setWarningNotice(null);
            setErrorMsg(null);
          }}
        >
          <TabsList className="w-full" aria-label="一括変更の種別">
            <TabsTrigger value="shift">範囲シフト</TabsTrigger>
            <TabsTrigger value="replace">番号置換</TabsTrigger>
          </TabsList>
        </Tabs>

        {mode === 'shift' ? (
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label htmlFor="ch-shift-from">開始 CH</Label>
              <Input
                id="ch-shift-from"
                type="number"
                min={1}
                max={999}
                value={shiftFrom}
                onChange={(e) => setShiftFrom(e.target.value)}
                disabled={!canEdit}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ch-shift-to">終了 CH</Label>
              <Input
                id="ch-shift-to"
                type="number"
                min={1}
                max={999}
                value={shiftTo}
                onChange={(e) => setShiftTo(e.target.value)}
                disabled={!canEdit}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ch-shift-offset">シフト量</Label>
              <Input
                id="ch-shift-offset"
                type="number"
                step={1}
                value={shiftOffset}
                onChange={(e) => setShiftOffset(e.target.value)}
                disabled={!canEdit}
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="ch-replace-from">変更元 CH</Label>
              <Input
                id="ch-replace-from"
                type="number"
                min={1}
                max={999}
                value={replaceFrom}
                onChange={(e) => setReplaceFrom(e.target.value)}
                disabled={!canEdit}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ch-replace-to">変更先 CH</Label>
              <Input
                id="ch-replace-to"
                type="number"
                min={1}
                max={999}
                value={replaceTo}
                onChange={(e) => setReplaceTo(e.target.value)}
                disabled={!canEdit}
              />
            </div>
          </div>
        )}

        {validationError && (
          <p role="alert" className="rounded-md border border-destructive/40 bg-board-danger-subtle/50 px-3 py-2 text-xs text-board-danger-ink">
            {validationError}
          </p>
        )}

        {plan && (
          <div className="space-y-3 rounded-lg border bg-surface-subtle/50 p-3 text-xs">
            <div className="flex items-center justify-between border-b pb-2">
              <span className="font-semibold text-foreground">変更計画の確認</span>
              <div className="flex items-center gap-2 font-mono text-xs tabular-nums text-muted-foreground">
                <span>{plan.rowChanges.length} 行</span>
                <span>/</span>
                <span>{affectedPartsCount} パーツ</span>
                <span>/</span>
                <span>メモ {plan.memoMoves.size} 件</span>
              </div>
            </div>

            {!hasEffect ? (
              <p className="text-muted-foreground">変更対象となるコネクト行とメモはありません。</p>
            ) : (
              <>
                {plan.merges.length > 0 && (
                  <div
                    role="region"
                    aria-label="チャンネル統合の警告"
                    className="space-y-1.5 rounded-md border border-board-warning/45 bg-board-warning-subtle/60 p-2.5"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-board-warning">
                      <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>チャンネルの統合が発生します ({plan.merges.length} 件)</span>
                    </div>
                    <ul className="space-y-1 text-xs text-foreground">
                      {plan.merges.map((merge) => (
                        <li key={merge.channel} className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-semibold tabular-nums">
                            CH {formatChannel(merge.channel)}
                          </span>
                          <span className="text-muted-foreground">←</span>
                          <span className="font-mono tabular-nums">
                            {merge.sources.map((s) => `CH ${formatChannel(s)}`).join(' + ')}
                          </span>
                          {merge.clamped && (
                            <Badge variant="warning" className="rounded-sm py-0 text-xs">
                              1〜999 丸め統合
                            </Badge>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {plan.memoConflicts.length > 0 && (
                  <div
                    role="region"
                    aria-label="メモの衝突解決"
                    className="space-y-2 rounded-md border border-board-info/40 bg-board-info-subtle/40 p-2.5"
                  >
                    <p className="font-semibold text-board-info">
                      メモが衝突するため残す内容を選択してください
                    </p>
                    {plan.memoConflicts.map((conflict) => {
                      const hasChoice = Object.prototype.hasOwnProperty.call(
                        resolvedMemoChoices,
                        conflict.channel,
                      );
                      const chosenValue = resolvedMemoChoices[conflict.channel] ?? '';
                      const combinedText = conflict.memos.map((m) => m.memo).join(' / ');
                      return (
                        <div
                          key={conflict.channel}
                          className="space-y-1.5 rounded border bg-card p-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold tabular-nums text-foreground">
                              統合先 CH {formatChannel(conflict.channel)}
                            </span>
                            <Badge variant={hasChoice ? 'success' : 'warning'} className="py-0 text-xs">
                              {hasChoice ? '選択済み' : '未選択'}
                            </Badge>
                          </div>
                          <div className="flex flex-col gap-1">
                            {conflict.memos.map((m) => (
                              <button
                                key={`${conflict.channel}-${m.from}`}
                                type="button"
                                disabled={!canEdit}
                                onClick={() => setConflictChoice(conflict.channel, m.memo)}
                                className={`flex items-center justify-between gap-2 rounded border px-2 py-1 text-left text-xs transition-colors ${
                                  hasChoice && chosenValue === m.memo
                                    ? 'border-board-info bg-board-info-subtle font-medium text-foreground'
                                    : 'border-border bg-background hover:bg-muted/60'
                                }`}
                              >
                                <span className="truncate">
                                  CH {formatChannel(m.from)}: {m.memo}
                                </span>
                                {hasChoice && chosenValue === m.memo && (
                                  <Check className="size-3 shrink-0 text-board-info" aria-hidden="true" />
                                )}
                              </button>
                            ))}
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              <Button
                                type="button"
                                size="xs"
                                variant={hasChoice && chosenValue === combinedText ? 'secondary' : 'outline'}
                                disabled={!canEdit}
                                onClick={() => setConflictChoice(conflict.channel, combinedText)}
                              >
                                両方つなげる
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                variant={hasChoice && chosenValue === '' ? 'secondary' : 'outline'}
                                disabled={!canEdit}
                                onClick={() => setConflictChoice(conflict.channel, '')}
                              >
                                メモを消す
                              </Button>
                            </div>
                          </div>
                          <Input
                            aria-label={`CH ${formatChannel(conflict.channel)} に残すメモ`}
                            placeholder="任意のメモを入力または上から選択"
                            value={hasChoice ? chosenValue : ''}
                            disabled={!canEdit}
                            onChange={(e) => setConflictChoice(conflict.channel, e.target.value)}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {plan.rowChanges.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">対象行プレビュー</p>
                    <ul className="space-y-1">
                      {plan.rowChanges.slice(0, 8).map((rc) => {
                        const partName = content.parts.get(rc.partId)?.name ?? rc.partId;
                        return (
                          <li
                            key={`${rc.partId}-${rc.rowId}`}
                            className="flex items-center justify-between gap-2 rounded border bg-card px-2 py-1 text-xs"
                          >
                            <span className="min-w-0 truncate text-foreground">{partName}</span>
                            <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                              CH {formatChannel(rc.from)} → CH {formatChannel(rc.to)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    {plan.rowChanges.length > 8 && (
                      <p className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                        ほか {plan.rowChanges.length - 8} 行
                      </p>
                    )}
                  </div>
                )}
              </>
            )}

            <Button
              type="button"
              size="sm"
              className="w-full"
              disabled={!canApply}
              onClick={() => setConfirmOpen(true)}
            >
              <Repeat />
              {unresolvedConflicts > 0
                ? `メモ衝突を解決してください (${unresolvedConflicts} 件)`
                : '変更を確認して適用'}
            </Button>
          </div>
        )}

        <div className="space-y-2 border-t pt-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-foreground">使用中チャンネル（簡易参照）</h3>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {usedChannels.length} CH
            </span>
          </div>
          {usedChannels.length === 0 ? (
            <p className="text-xs text-muted-foreground">使用中のチャンネルはありません。</p>
          ) : (
            <ul className="space-y-1.5">
              {usedChannels.map((info) => {
                const bg = channelBadgeBackgroundColor(channelColor(info.channel));
                const fg = channelBadgeTextColor(bg);
                return (
                  <li
                    key={info.channel}
                    className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs"
                  >
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      onClick={() => setFocus(info.channel)}
                      title={`CH ${formatChannel(info.channel)} を盤面で強調`}
                    >
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums"
                        style={{ backgroundColor: bg, color: fg }}
                      >
                        CH {formatChannel(info.channel)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                        {info.memo !== '' ? info.memo : <span className="text-muted-foreground">メモなし</span>}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        送{info.senders.length}/受{info.receivers.length}
                      </span>
                      {mode === 'replace' && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => setReplaceFrom(String(info.channel))}
                        >
                          変更元
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>チャンネル ID の一括変更を適用</AlertDialogTitle>
            <AlertDialogDescription>
              {plan
                ? `${plan.rowChanges.length} 行のチャンネル番号と ${plan.memoMoves.size} 件のメモを更新します。${
                    plan.merges.length > 0 ? `統合が ${plan.merges.length} 件含まれます。` : ''
                  }変更後は Ctrl+Z で 1 回で元に戻せます。`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction variant="default" onClick={() => void handleConfirmApply()}>
              変更を適用
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
