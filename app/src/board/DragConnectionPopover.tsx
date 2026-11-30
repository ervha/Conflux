import { Popover } from 'radix-ui';
import { useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Command } from '@/data';
import type { DragConnectionRequest } from '@/analysis/dragConnection';
import { formatChannel, getConnectLabel, isSendType, type ConnectTypeId, type Part } from '@/domain';
import { dragConnectionOptions } from './dragConnectionOptions';

export interface ConnectionDrop {
  readonly request: DragConnectionRequest;
  readonly x: number;
  readonly y: number;
}

type ConnectCommand = Extract<Command, { type: 'connectParts' }>;

const selectClass = 'h-8 min-w-0 rounded-md border border-input bg-background px-2 text-foreground';

function TypeField({ label, types, onChange }: {
  readonly label: string;
  readonly types: readonly ConnectTypeId[];
  readonly onChange: (type: ConnectTypeId) => void;
}) {
  return (
    <label className="grid gap-1">
      {label}
      <select className={selectClass} onChange={(event) => {
        const type = types.find((candidate) => String(candidate) === event.target.value);
        if (type !== undefined) onChange(type);
      }}>
        {types.map((type) => <option key={type} value={type}>{getConnectLabel(type)}</option>)}
      </select>
    </label>
  );
}

export function DragConnectionPopover({ drop, parts, onClose, onConnect }: {
  readonly drop: ConnectionDrop;
  readonly parts: ReadonlyMap<string, Part>;
  readonly onClose: () => void;
  readonly onConnect: (command: ConnectCommand) => boolean;
}) {
  const titleId = useId();
  const [reversed, setReversed] = useState(false);
  const [optionIndex, setOptionIndex] = useState(0);
  const [sourceChoice, setSourceChoice] = useState<ConnectTypeId>();
  const [targetChoice, setTargetChoice] = useState<ConnectTypeId>();
  const [label, setLabel] = useState('');
  const [submitError, setSubmitError] = useState(false);
  const submitted = useRef(false);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const { request, options, error } = useMemo(() => {
    const request = reversed ? {
      sourcePartId: drop.request.targetPartId,
      sourceRowId: null,
      targetPartId: drop.request.sourcePartId,
    } : drop.request;
    return { request, ...dragConnectionOptions(parts, request) };
  }, [drop.request, parts, reversed]);
  const option = options[optionIndex] ?? options[0];
  const source = option?.plan.source;
  const sourceTypes = source?.kind === 'new' ? source.types : [];
  const sourceType = source?.kind === 'existing' ? source.type : sourceChoice ?? sourceTypes[0];
  const targetType = targetChoice ?? option?.plan.targetTypes[0];
  const sourceName = parts.get(request.sourcePartId)?.name;
  const targetName = parts.get(request.targetPartId)?.name;
  const fromSends = sourceType === undefined || isSendType(sourceType);
  const canSwap = drop.request.sourceRowId === null && request.sourcePartId !== request.targetPartId;

  function resetChoices(index: number) {
    setOptionIndex(index);
    setSourceChoice(undefined);
    setTargetChoice(undefined);
    setSubmitError(false);
  }

  function confirm() {
    if (submitted.current || !option || sourceType === undefined || targetType === undefined) return;
    submitted.current = true;
    if (onConnect({ type: 'connectParts', request: option.request, channel: option.plan.channel, sourceType, targetType, label })) {
      onClose();
    } else {
      submitted.current = false;
      setSubmitError(true);
    }
  }

  return (
    <Popover.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Popover.Anchor asChild>
        <span aria-hidden="true" className="pointer-events-none fixed" style={{ left: drop.x, top: drop.y }} />
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          aria-labelledby={titleId}
          align="start"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-24px)] overflow-y-auto rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-md"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (confirmButton.current ?? closeButton.current)?.focus();
          }}
        >
          <form className="grid gap-2.5" onSubmit={(event) => { event.preventDefault(); confirm(); }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && !(event.target instanceof HTMLButtonElement)) {
                event.preventDefault();
                confirm();
              }
            }}
          >
            <h2 id={titleId} className="text-sm font-semibold">接続の確認</h2>
            <p className="break-words">{fromSends ? sourceName : targetName} → {fromSends ? targetName : sourceName}</p>
            {canSwap && (
              <Button type="button" variant="outline" size="xs" className="justify-self-start"
                onClick={() => { setReversed(!reversed); resetChoices(0); }}>
                送受信を入れ替え
              </Button>
            )}
            {error && <p role="alert" className="text-destructive">{error}</p>}
            {option && (
              <>
                {options.length > 1 ? (
                  <label className="grid gap-1">
                    共有するチャンネル
                    <select className={selectClass} value={optionIndex} onChange={(event) => resetChoices(Number(event.target.value))}>
                      {options.map(({ request, plan, rowLabel }, index) => (
                        <option key={request.sourceRowId} value={index}>
                          CH {formatChannel(plan.channel)}
                          {plan.source.kind === 'existing' && ` · ${getConnectLabel(plan.source.type)}`}
                          {rowLabel && ` · ${rowLabel}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p>CH {formatChannel(option.plan.channel)}（{source?.kind === 'new' ? '空きチャンネルを割り当て' : '既存チャンネルを共有'}）</p>
                )}
                {sourceTypes.length > 1 ? (
                  <TypeField key={`${reversed}:${optionIndex}:source`} label="送信種別" types={sourceTypes} onChange={setSourceChoice} />
                ) : sourceType !== undefined && (
                  <p>{fromSends ? '送信種別' : '受信種別'}{' '}{getConnectLabel(sourceType)}</p>
                )}
                <TypeField key={`${reversed}:${optionIndex}:target`} label={fromSends ? '受信種別' : '送信種別'}
                  types={option.plan.targetTypes} onChange={setTargetChoice} />
                <label className="grid gap-1">
                  ラベル（任意）
                  <Input value={label} onChange={(event) => setLabel(event.target.value)} />
                </label>
              </>
            )}
            {submitError && <p role="alert" className="text-destructive">盤面が変わりました。もう一度ドラッグしてください。</p>}
            <div className="flex justify-end gap-2">
              <Button ref={closeButton} type="button" size="xs" variant="ghost" onClick={onClose}>
                {option ? 'キャンセル' : '閉じる'}
              </Button>
              {option && <Button ref={confirmButton} type="submit" size="xs" disabled={submitError}>接続</Button>}
            </div>
          </form>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
