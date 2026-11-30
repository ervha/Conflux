// コネクト行の編集セクション（P07）。
// 行の追加（送信上限未満→送信、上限到達後→未使用受信）、並び替え、推奨空きチャンネル、
// 同じパーツの直近チャンネル候補を提供する。
import { ArrowDown, ArrowUp, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Controller, useFieldArray, useWatch, type Control, type UseFormGetValues } from 'react-hook-form';
import { channelBadgeBackgroundColor, channelBadgeTextColor, channelColor } from '@/board/channelColors';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { randomId, type MemoMap } from '@/data';
import {
  CHANNEL_RANGE,
  CUBE_TYPES,
  formatChannel,
  getConnectMenuLabel,
  isSendType,
  type CubeTypeId,
  type Part,
  type PartIssue,
} from '@/domain';
import {
  appendConnectRowOrder,
  formatConnectOptionDisplayLabel,
  getRecentPartChannels,
  getRecommendedAvailableChannel,
  getSelectableReceiveOptions,
  getSelectableSendOptions,
  moveConnectRowWithOrders,
  parseNumberInput,
  suggestNextConnectType,
  type ConnectRowFormValue,
  type PartFormValues,
} from './partFormModel';

export interface ConnectRowsSectionProps {
  readonly cubeType: CubeTypeId;
  readonly control: Control<PartFormValues>;
  readonly getValues: UseFormGetValues<PartFormValues>;
  readonly disabled: boolean;
  readonly spaceParts: readonly Part[];
  readonly memos: MemoMap;
  readonly rowIssues: ReadonlyMap<string, readonly PartIssue[]>;
  readonly connectListIssues: readonly PartIssue[];
}

export function ConnectRowsSection({
  cubeType,
  control,
  getValues,
  disabled,
  spaceParts,
  memos,
  rowIssues,
  connectListIssues,
}: ConnectRowsSectionProps) {
  const { fields, append, remove, replace } = useFieldArray({
    control,
    name: 'connects',
    keyName: 'fieldKey',
  });

  const watchedConnects = useWatch({ control, name: 'connects' });
  const rows: readonly ConnectRowFormValue[] = watchedConnects ?? fields;

  const [activeRowIndex, setActiveRowIndex] = useState<number | null>(null);

  const sendOptions = useMemo(() => getSelectableSendOptions(cubeType), [cubeType]);
  const receiveOptions = useMemo(() => getSelectableReceiveOptions(cubeType), [cubeType]);
  const maxSend = CUBE_TYPES[cubeType].maxSend;
  const sendCount = rows.filter((r) => isSendType(r.type)).length;

  const recommendedChannel = useMemo(
    () => getRecommendedAvailableChannel(spaceParts),
    [spaceParts],
  );
  const recentChannels = useMemo(() => getRecentPartChannels(rows), [rows]);

  const targetRowIndex =
    rows.length === 0
      ? null
      : activeRowIndex !== null && activeRowIndex >= 0 && activeRowIndex < rows.length
        ? activeRowIndex
        : rows.length - 1;

  const handleAddRow = (channelOverride?: number) => {
    if (disabled) return;
    const currentRows = getValues('connects');
    const suggestedType = suggestNextConnectType(cubeType, currentRows);
    if (suggestedType === null) return;
    const { updatedOrders, newOrder } = appendConnectRowOrder(currentRows);
    const ch = channelOverride ?? recommendedChannel;
    const newRow: ConnectRowFormValue = {
      rowId: randomId(),
      type: suggestedType,
      channel: ch === null ? '' : String(ch),
      label: '',
      order: newOrder,
    };

    if (updatedOrders) {
      const normalized = currentRows.map((row, i) => ({
        ...row,
        order: updatedOrders[i] ?? row.order,
      }));
      replace([...normalized, newRow]);
    } else {
      append(newRow);
    }
    setActiveRowIndex(currentRows.length);
  };

  const handleApplyChannelSuggestion = (channel: number) => {
    if (disabled) return;
    const currentRows = getValues('connects');
    if (currentRows.length === 0) {
      handleAddRow(channel);
      return;
    }
    const idx =
      activeRowIndex !== null && activeRowIndex >= 0 && activeRowIndex < currentRows.length
        ? activeRowIndex
        : currentRows.length - 1;
    const nextRows = currentRows.map((row, i) =>
      i === idx ? { ...row, channel: String(channel) } : row,
    );
    replace(nextRows);
    setActiveRowIndex(idx);
  };

  const handleMoveRow = (fromIndex: number, toIndex: number) => {
    if (disabled) return;
    const currentRows = getValues('connects');
    const reordered = moveConnectRowWithOrders(currentRows, fromIndex, toIndex);
    replace(reordered);
    setActiveRowIndex(toIndex);
  };

  const handleRemoveRow = (index: number) => {
    if (disabled) return;
    remove(index);
    setActiveRowIndex(null);
  };

  return (
    <section className="space-y-2.5" aria-label="コネクト設定">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-semibold text-foreground">コネクト設定（送信・受信）</h3>
          {(maxSend > 0 || sendCount > 0) && (
            <Badge
              variant={sendCount > maxSend ? 'danger' : 'secondary'}
              className="rounded-sm py-0 font-mono text-xs tabular-nums"
            >
              送信 {sendCount}/{maxSend}
            </Badge>
          )}
        </div>
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={disabled || suggestNextConnectType(cubeType, rows) === null}
          onClick={() => handleAddRow()}
        >
          <Plus />
          行を追加
        </Button>
      </div>

      {/* 入力補助: 推奨空きチャンネル・このパーツの直近チャンネル */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-md border bg-surface-subtle/60 px-2.5 py-2 text-xs">
        <span className="text-muted-foreground">
          {targetRowIndex !== null ? `行 #${targetRowIndex + 1} へ適用:` : '行を追加:'}
        </span>
        {recommendedChannel === null ? (
          <span className="text-muted-foreground">空きチャンネルがありません</span>
        ) : (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={disabled}
            onClick={() => handleApplyChannelSuggestion(recommendedChannel)}
            className="h-6 font-mono tabular-nums"
          >
            <Sparkles aria-hidden="true" />
            推奨空き: CH {formatChannel(recommendedChannel)}
          </Button>
        )}
        {recentChannels.map((ch) => {
          const memo = memos[String(ch)]?.trim();
          return (
            <Button
              key={ch}
              type="button"
              size="xs"
              variant="outline"
              disabled={disabled}
              onClick={() => handleApplyChannelSuggestion(ch)}
              className="h-6 font-mono tabular-nums"
              title={memo ? `直近のチャンネル CH ${formatChannel(ch)}: ${memo}` : `直近のチャンネル CH ${formatChannel(ch)}`}
            >
              <span>CH {formatChannel(ch)}</span>
              {memo ? <span className="max-w-[90px] truncate font-sans text-muted-foreground">({memo})</span> : null}
            </Button>
          );
        })}
      </div>

      {connectListIssues.length > 0 && (
        <div
          role="alert"
          className="space-y-1 rounded-md border border-destructive/40 bg-board-danger-subtle px-3 py-2 text-xs text-board-danger-ink"
        >
          {connectListIssues.map((issue, idx) => (
            <p key={idx}>{issue.message}</p>
          ))}
        </div>
      )}

      {fields.length === 0 ? (
        <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
          コネクト行がありません。「行を追加」から設定を追加できます。
        </p>
      ) : (
        <div className="space-y-2">
          {fields.map((field, index) => {
            const liveRow = rows[index] ?? field;
            const parsedCh = parseNumberInput(liveRow.channel);
            const isValidCh =
              Number.isInteger(parsedCh) &&
              parsedCh >= CHANNEL_RANGE.min &&
              parsedCh <= CHANNEL_RANGE.max;
            const badgeColor = isValidCh ? channelColor(parsedCh) : '#dc2626';
            const chipBg = channelBadgeBackgroundColor(badgeColor);
            const chipFg = channelBadgeTextColor(chipBg);
            const issues = rowIssues.get(liveRow.rowId);
            const isActiveTarget = targetRowIndex === index;
            const availableReceives = receiveOptions.filter((type) =>
              type === liveRow.type || !rows.some((row) => row.type === type),
            );
            const fallbackLabel = formatConnectOptionDisplayLabel(cubeType, liveRow.type);

            return (
              <div
                key={field.fieldKey}
                onFocusCapture={() => setActiveRowIndex(index)}
                className={`space-y-2 rounded-md border p-2.5 transition-colors ${
                  isActiveTarget
                    ? 'border-ring/60 bg-surface-subtle/50'
                    : 'border-border bg-background'
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-6 shrink-0 font-mono text-xs font-semibold tabular-nums text-muted-foreground">
                    #{index + 1}
                  </span>
                  <div className="min-w-[180px] flex-1">
                    <Controller
                      name={`connects.${index}.type`}
                      control={control}
                      render={({ field: typeField }) => (
                        <Select
                          value={typeField.value}
                          onValueChange={(v) => typeField.onChange(v)}
                          disabled={disabled}
                        >
                          <SelectTrigger
                            className="w-full"
                            aria-label={`コネクト行 ${index + 1} の種別`}
                          >
                            <SelectValue>{fallbackLabel}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {sendOptions.length > 0 && (
                              <>
                                <SelectGroup>
                                  <SelectLabel>送信設定</SelectLabel>
                                  {sendOptions.map((opt) => (
                                    <SelectItem key={opt} value={opt}>
                                      {getConnectMenuLabel(opt)}
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                                <SelectSeparator />
                              </>
                            )}
                            <SelectGroup>
                              <SelectLabel>受信動作</SelectLabel>
                              {availableReceives.map((opt) => (
                                <SelectItem key={opt} value={opt}>
                                  {getConnectMenuLabel(opt)}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="outline"
                      aria-label={`コネクト行 ${index + 1} を上へ移動`}
                      disabled={disabled || index === 0}
                      onClick={() => handleMoveRow(index, index - 1)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="outline"
                      aria-label={`コネクト行 ${index + 1} を下へ移動`}
                      disabled={disabled || index === fields.length - 1}
                      onClick={() => handleMoveRow(index, index + 1)}
                    >
                      <ArrowDown />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`コネクト行 ${index + 1} を削除`}
                      disabled={disabled}
                      onClick={() => handleRemoveRow(index)}
                      className="text-destructive hover:bg-board-danger-subtle hover:text-board-danger-ink"
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Controller
                    name={`connects.${index}.channel`}
                    control={control}
                    render={({ field: chField }) => {
                      const currentNum = parseNumberInput(chField.value);
                      const validNum =
                        Number.isInteger(currentNum) &&
                        currentNum >= CHANNEL_RANGE.min &&
                        currentNum <= CHANNEL_RANGE.max
                          ? currentNum
                          : null;
                      const stepChannel = (delta: number) => {
                        const base = validNum ?? CHANNEL_RANGE.min;
                        const next = Math.min(
                          CHANNEL_RANGE.max,
                          Math.max(CHANNEL_RANGE.min, base + delta),
                        );
                        chField.onChange(String(next));
                      };

                      return (
                        <div className="flex items-center gap-1">
                          <span
                            className="inline-flex h-7 shrink-0 items-center rounded-sm px-1.5 font-mono text-xs font-semibold tabular-nums"
                            style={{ backgroundColor: chipBg, color: chipFg }}
                          >
                            CH {isValidCh ? formatChannel(parsedCh) : '---'}
                          </span>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="outline"
                            aria-label={`コネクト行 ${index + 1} のチャンネルを減らす`}
                            disabled={disabled || (validNum !== null && validNum <= CHANNEL_RANGE.min)}
                            onClick={() => stepChannel(-1)}
                          >
                            -
                          </Button>
                          <Input
                            type="number"
                            step={1}
                            value={chField.value}
                            onChange={(e) => chField.onChange(e.target.value)}
                            onBlur={chField.onBlur}
                            disabled={disabled}
                            aria-label={`コネクト行 ${index + 1} のチャンネル`}
                            aria-invalid={Boolean(issues && issues.length > 0)}
                            className="w-20 text-center"
                          />
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="outline"
                            aria-label={`コネクト行 ${index + 1} のチャンネルを増やす`}
                            disabled={disabled || (validNum !== null && validNum >= CHANNEL_RANGE.max)}
                            onClick={() => stepChannel(1)}
                          >
                            +
                          </Button>
                        </div>
                      );
                    }}
                  />

                  <Controller
                    name={`connects.${index}.label`}
                    control={control}
                    render={({ field: labelField }) => (
                      <Input
                        value={labelField.value}
                        onChange={(e) => labelField.onChange(e.target.value)}
                        onBlur={labelField.onBlur}
                        disabled={disabled}
                        aria-label={`コネクト行 ${index + 1} のラベル`}
                        placeholder="ラベル・用途メモ（任意）"
                        className="min-w-[140px] flex-1"
                      />
                    )}
                  />
                </div>

                {issues && issues.length > 0 && (
                  <div className="space-y-0.5 text-xs text-board-danger-ink">
                    {issues.map((issue, iIdx) => (
                      <p key={iIdx} role="alert">
                        {issue.message}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
