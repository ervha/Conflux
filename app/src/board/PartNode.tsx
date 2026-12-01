// 盤面のパーツ 1 つ分のノード（P06）。
// 寸法は src/theme/dimensions.ts（NODE）の固定値に合わせ、配線の端点と一致させる。
// 低倍率（LOD_ZOOM_THRESHOLD 未満）ではコネクト行を描かず簡略表示に切り替え、300 パーツ全体表示を軽くする。
import { Handle, Position, useUpdateNodeInternals, useViewportStore, type NodeProps, type ViewportStore } from '@xyflow/react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  MoreHorizontal,
  Pencil,
  Plug,
  Play,
  Radio,
} from 'lucide-react';
import { memo, useContext, useEffect, useEffectEvent, type CSSProperties } from 'react';
import { cn } from 'cn';
import { Badge } from '@/components/ui/badge';
import {
  CUBE_TYPES,
  CubeType,
  formatChannel,
  getConnectShortLabel,
  getCubeLabel,
  isSendType,
  isSwitchCube,
  sortConnectRows,
  type OrderedConnectRow,
  type Part,
  type PartIssue,
} from '@/domain';
import { canUserTrigger, displayTimerSeconds, isTimerPart, type NodeState } from '@/engine';
import { WIRE_HANDLE_ID, nodeHeight, rowHandleId } from '@/layout';
import { useBoardStore } from '@/stores/useBoardStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { partStateOffLabels } from '@/parts/partStatePresentation';
import { NODE } from '@/theme/dimensions';
import { BoardEmphasisContext } from './boardEmphasis';
import { channelBadgeBackgroundColor, channelBadgeTextColor, channelColor } from './channelColors';
import { CUBE_ICONS, formatCubeParamBadges } from './cubeMeta';
import { NEW_CONNECTION_HANDLE_ID } from './dragConnectionOptions';
import { useNodeActions } from './nodeActionsContext';
import { LOD_ZOOM_THRESHOLD, type PartFlowNode } from './types';

const selectSimplified = (s: ViewportStore) => s.transform[2] < LOD_ZOOM_THRESHOLD;

type BadgeTone = 'secondary' | 'success' | 'warning' | 'info' | 'danger';

interface BadgeSpec {
  readonly text: string;
  readonly tone: BadgeTone;
  readonly mono?: boolean;
  readonly title?: string;
}

function buildStateBadges(part: Part, state: NodeState, issues?: readonly PartIssue[]): BadgeSpec[] {
  const list: BadgeSpec[] = partStateOffLabels(state).map((text) => ({ text, tone: 'secondary' }));
  if (issues && issues.length > 0) {
    list.push({
      text: '要修正',
      tone: 'danger',
      title: issues.map((i) => i.message).join(' / '),
    });
  }
  if (isSwitchCube(part.cubeType)) {
    list.push({ text: state.isPoweredOn ? 'ON' : 'OFF', tone: state.isPoweredOn ? 'success' : 'secondary' });
  }
  if (part.cubeType === CubeType.counter) {
    list.push({
      text: `${state.currentCount}/${part.targetCount}`,
      tone: state.currentCount >= part.targetCount ? 'success' : 'secondary',
      mono: true,
    });
  }
  if (isTimerPart(part)) {
    const sec = displayTimerSeconds(part, state.timerMs);
    list.push({
      text: `${sec}s${state.isTimerRunning ? ' 動作中' : ''}`,
      tone: state.isTimerRunning ? 'info' : 'secondary',
      mono: true,
    });
  }
  if (part.cubeType === CubeType.delay) {
    list.push({
      text: state.isDelayPending ? `遅延中 ${part.delaySeconds}s` : `遅延 ${part.delaySeconds}s`,
      tone: state.isDelayPending ? 'warning' : 'secondary',
      mono: true,
    });
  }
  if (part.cubeType === CubeType.logicAnd) {
    list.push(
      {
        text: `条件1 ${state.isLogicCondition1Met ? '済' : '未'}`,
        tone: state.isLogicCondition1Met ? 'success' : 'secondary',
      },
      {
        text: `条件2 ${state.isLogicCondition2Met ? '済' : '未'}`,
        tone: state.isLogicCondition2Met ? 'success' : 'secondary',
      },
    );
    if (state.isLogicCondition1Met && state.isLogicCondition2Met) {
      list.push({ text: '達成', tone: 'info' });
    }
  }
  for (const param of formatCubeParamBadges(part)) {
    list.push({
      text: param.text,
      tone: 'secondary',
      title: param.affectsSimulation ? undefined : 'シミュレーションには影響しない設定項目です',
    });
  }

  if (state.currentDisplayMessage !== '') {
    list.push({ text: state.currentDisplayMessage, tone: 'info' });
  }
  return list;
}

const LEFT_ROW_HANDLE_STYLE: CSSProperties = {
  left: NODE.rowPaddingX + NODE.anchorDiameter / 2,
  top: '50%',
  transform: 'translate(-50%, -50%)',
};

const RIGHT_ROW_HANDLE_STYLE: CSSProperties = {
  left: 'auto',
  right: NODE.rowPaddingX + NODE.anchorDiameter / 2,
  top: '50%',
  transform: 'translate(50%, -50%)',
};

function ConnectRowView({
  partId,
  row,
  isLast,
  received,
  isSimMode,
  connectable,
}: {
  readonly partId: string;
  readonly row: OrderedConnectRow;
  readonly isLast: boolean;
  readonly received: boolean;
  readonly isSimMode: boolean;
  readonly connectable: boolean;
}) {
  const send = isSendType(row.type);
  const unconnected = useBoardStore((s) => !(send ? s.usage.received : s.usage.sent).has(row.channel));
  const wireless = useBoardStore((s) => s.wireless.has(row.channel));
  const focused = useBoardStore((s) => s.focusedChannel === row.channel);

  const color = unconnected ? 'var(--destructive)' : channelColor(row.channel);
  const rowColor = unconnected ? '#dc2626' : channelColor(row.channel);
  const chipBg = channelBadgeBackgroundColor(rowColor);
  const chipFg = channelBadgeTextColor(chipBg);
  const shortLabel = getConnectShortLabel(row.type);
  const userLabel = row.label.trim();
  const fullAction = userLabel !== '' ? `[${shortLabel}] ${userLabel}` : `[${shortLabel}]`;

  const rowStyle: CSSProperties = {
    height: NODE.rowHeight,
    marginBottom: isLast ? 0 : NODE.rowMargin,
    paddingLeft: NODE.rowPaddingX - 1,
    paddingRight: NODE.rowPaddingX - 1,
    ...(focused
      ? {
          borderColor: rowColor,
          backgroundColor: `color-mix(in oklch, ${rowColor} 12%, var(--board-row))`,
        }
      : undefined),
  };

  return (
    <button
      type="button"
      className="nodrag board-motion relative flex w-full items-center gap-1.5 rounded-md border border-board-row-border bg-board-row text-left transition-[border-color,background-color] duration-150 ease-out hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring"
      style={rowStyle}
      title={`${send ? '送信' : '受信'} CH ${formatChannel(row.channel)} ${fullAction}${
        unconnected ? '（未接続）' : ''
      }${wireless ? '（ワイヤレス）' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        useBoardStore.getState().tapRow(partId, row.id, send, row.channel);
      }}
    >
      {connectable && (
        <>
          <Handle
            type="source"
            id={rowHandleId('left', row.id)}
            position={Position.Left}
            className="part-row-handle nopan"
            title="ドラッグして接続"
            style={LEFT_ROW_HANDLE_STYLE}
          />
          <Handle
            type="source"
            id={rowHandleId('right', row.id)}
            position={Position.Right}
            className="part-row-handle nopan"
            title="ドラッグして接続"
            style={RIGHT_ROW_HANDLE_STYLE}
          />
        </>
      )}
      {/* 左側アンカー点（中心 x = LEFT_ANCHOR_X = 24px） */}
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: !send ? color : 'var(--border)' }}
      />
      <span
        className="inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums leading-none"
        style={{ backgroundColor: chipBg, color: chipFg }}
      >
        {send ? (
          <ArrowUp className="size-2.5 shrink-0" aria-hidden="true" />
        ) : (
          <ArrowDown className="size-2.5 shrink-0" aria-hidden="true" />
        )}
        <span>CH {formatChannel(row.channel)}</span>
        {wireless && <Radio className="size-2.5 shrink-0" aria-label="ワイヤレス" />}
        {unconnected && <AlertCircle className="size-2.5 shrink-0" aria-label="未接続" />}
      </span>
      <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-foreground">{fullAction}</span>
      {isSimMode && !send && received && (
        <Badge variant="success" className="rounded-sm px-1 py-0 text-[9.5px] font-semibold">
          受信済
        </Badge>
      )}
      {/* 右側アンカー点（中心 x = RIGHT_ANCHOR_X = 266px） */}
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: send ? color : 'var(--border)' }}
      />
    </button>
  );
}

function PartNodeComponent({ id, selected }: NodeProps<PartFlowNode>) {
  const simplified = useViewportStore(selectSimplified);
  const part = useBoardStore((s) => s.circuit.partById.get(id));
  const nodeState = useBoardStore((s) => s.sim.nodes.get(id));
  const isSimMode = useBoardStore((s) => s.sim.isSimulationMode);
  const highlighted = useBoardStore((s) => s.highlighted.has(id));
  const partEmphasis = useContext(BoardEmphasisContext);
  const emphasis = useBoardStore((s) => {
    if (s.focusedChannel !== null) {
      return s.circuit.rowsByPart.get(id)?.some((row) => row.channel === s.focusedChannel)
        ? 'focused' : 'dimmed';
    }
    if (!partEmphasis) return 'normal';
    return partEmphasis.partIds.has(id) ? 'focused' : 'dimmed';
  });
  const canEdit = useSpaceStore((s) => s.canEdit);
  const issues = useSpaceStore((s) => (s.versionPreview?.partIssues ?? s.partIssues).get(id));
  const { onOpenMenu, onEditPart, connectable } = useNodeActions();

  const updateNodeInternals = useUpdateNodeInternals();
  const updateHandles = useEffectEvent(() => updateNodeInternals(id));
  const interactiveRows = connectable ? part?.connects : undefined;
  useEffect(() => {
    updateHandles();
  }, [connectable, interactiveRows]);

  if (!part || !nodeState) return null;

  const height = nodeHeight(part);
  const rows = sortConnectRows(part.connects);
  const CubeIcon = CUBE_ICONS[part.cubeType];
  const tags = Object.keys(part.tags).sort();

  const frameClass = cn(
    'board-motion box-border overflow-hidden rounded-lg border transition-[border-color,opacity,outline-color] duration-150 ease-out select-none',
    'bg-board-node',
    nodeState.isPoweredOn ? 'border-board-success' : 'border-board-node-border',
    highlighted && 'outline-2 outline-board-active -outline-offset-1',
    !highlighted && selected && 'outline-2 outline-ring -outline-offset-1',
    !highlighted && !selected && emphasis === 'focused' && 'outline-1 outline-ring -outline-offset-1',
    emphasis === 'dimmed' && 'opacity-75',
  );

  if (simplified) {
    const sendCount = rows.filter((r) => isSendType(r.type)).length;
    const recvCount = rows.length - sendCount;
    return (
      <div
        className={cn(frameClass, 'flex flex-col justify-between p-3')}
        style={{ width: NODE.width, height, boxShadow: 'var(--board-node-shadow)' }}
        data-lod="simplified"
      >
        <div className="flex items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-secondary text-muted-foreground">
            <CubeIcon className="size-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">{part.name}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="truncate">{getCubeLabel(part.cubeType)}</span>
          <span className="shrink-0 font-mono tabular-nums">
            送{sendCount} / 受{recvCount}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {partStateOffLabels(nodeState).map((label) => (
            <Badge key={label} variant="secondary" className="rounded-sm py-0 text-[11px]">
              {label}
            </Badge>
          ))}
          {nodeState.isPoweredOn && (
            <Badge variant="success" className="rounded-sm py-0 text-[11px]">
              ON
            </Badge>
          )}
          {issues && issues.length > 0 && (
            <Badge variant="danger" className="rounded-sm py-0 text-[11px]">
              要修正
            </Badge>
          )}
        </div>
        <Handle type="source" id={WIRE_HANDLE_ID} position={Position.Right} className="part-wire-handle" isConnectable={false} />
      </div>
    );
  }

  const badges = buildStateBadges(part, nodeState, issues);
  const hasInteractiveSend = rows.some((r) => isSendType(r.type));
  const triggerKind = CUBE_TYPES[part.cubeType].userTriggerKind;
  const triggerAxis = triggerKind === 'touch' ? '接触' : triggerKind === 'access' ? 'アクセス' : triggerKind === 'action' ? 'アクション' : null;
  const triggerEnabled = canUserTrigger(part.cubeType, nodeState);
  const triggerLabel = isSwitchCube(part.cubeType)
    ? `${triggerAxis}で${nodeState.isPoweredOn ? 'OFF' : 'ON'}にする`
    : triggerAxis;

  return (
    <div
      className={frameClass}
      style={{
        width: NODE.width,
        height,
        padding: NODE.cardPadding - 1,
        boxShadow: 'var(--board-node-shadow)',
      }}
      data-lod="full"
      data-connection-part={connectable ? id : undefined}
    >
      {/* 1. 状態・パラメータバッジ帯（実状態がある場合のみ中身を表示） */}
      <div
        className="flex items-center gap-1 overflow-hidden whitespace-nowrap"
        style={{ height: NODE.badgesHeight, marginBottom: NODE.badgesMargin }}
      >
        {badges.map((b, idx) => (
          <Badge
            key={idx}
            variant={b.tone}
            title={b.title}
            className={cn(
              'h-[18px] rounded-sm px-1.5 py-0 text-[10px] font-semibold leading-tight',
              b.mono && 'font-mono tabular-nums',
            )}
          >
            {b.text}
          </Badge>
        ))}
      </div>

      {/* 2. タイトル行 */}
      <div className="flex items-center justify-between gap-1.5" style={{ height: NODE.titleHeight }}>
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-secondary text-muted-foreground">
            <CubeIcon className="size-3.5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-foreground" title={part.name}>
            {part.name}
          </span>
        </div>
        <div className="nodrag nopan flex shrink-0 items-center gap-1">
          {connectable && (
            <div className="relative size-6">
              <Handle
                type="source"
                id={NEW_CONNECTION_HANDLE_ID}
                data-tour="connect-parts"
                position={Position.Right}
                className="part-new-connection-handle"
                title="新規接続ポート（ドラッグして接続）"
              >
                <Plug className="pointer-events-none size-3.5" aria-hidden="true" />
              </Handle>
            </div>
          )}
          {isSimMode ? (
            triggerAxis && (
              <button
                type="button"
                disabled={!triggerEnabled}
                title={triggerEnabled ? undefined : `${triggerAxis}OFFのため操作できません`}
                className="inline-flex h-6 items-center gap-1 rounded-sm border border-board-row-border bg-secondary px-1.5 text-[10.5px] font-medium text-foreground transition-colors duration-150 hover:bg-accent disabled:opacity-40"
                onClick={(e) => {
                  e.stopPropagation();
                  useBoardStore.getState().userTrigger(id);
                }}
              >
                {hasInteractiveSend && <Play className="size-2.5" aria-hidden="true" />}
                <span>{triggerLabel}</span>
              </button>
            )
          ) : (
            canEdit &&
            onEditPart && (
              <button
                type="button"
                aria-label={`${part.name}を編集`}
                className="inline-flex h-6 items-center gap-1 rounded-sm border border-board-row-border bg-secondary px-1.5 text-[10.5px] font-medium text-foreground transition-colors duration-150 hover:bg-accent"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditPart(id);
                }}
              >
                <Pencil className="size-2.5" aria-hidden="true" />
                <span>編集</span>
              </button>
            )
          )}
          <button
            type="button"
            aria-label={`${part.name}の操作メニュー`}
            className="node-menu-trigger inline-flex size-6 items-center justify-center rounded-sm border border-transparent text-muted-foreground transition-colors duration-150 hover:border-board-row-border hover:bg-secondary hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              onOpenMenu(id, { x: rect.right, y: rect.bottom });
            }}
          >
            <MoreHorizontal className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 3. 1px 中性区切り線（NODE.barMarginTop + barHeight + barMarginBottom と同じ 12.5px 帯に配置） */}
      <div
        className="flex items-center"
        style={{ marginTop: NODE.barMarginTop, height: NODE.barHeight, marginBottom: NODE.barMarginBottom }}
      >
        <div className="h-px w-full bg-border" />
      </div>

      {/* 4. サブ情報行（キューブ種別・タグ） */}
      <div
        className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground"
        style={{ height: NODE.subInfoHeight, marginBottom: NODE.subInfoMargin }}
      >
        <span className="truncate font-medium">{getCubeLabel(part.cubeType)}</span>
        {tags.length > 0 && (
          <Badge
            variant="secondary"
            className="max-w-[110px] truncate rounded-sm px-1.5 py-0 text-[10px]"
          >
            {tags.join(', ')}
          </Badge>
        )}
      </div>

      {/* 5. コネクト行リスト */}
      {rows.length === 0 ? (
        <div
          className="flex items-center justify-center rounded-md border border-dashed border-board-row-border bg-board-row text-[11px] text-muted-foreground"
          style={{ height: NODE.rowHeight }}
        >
          コネクト未設定
        </div>
      ) : (
        <div>
          {rows.map((row, idx) => (
            <ConnectRowView
              key={row.id}
              partId={id}
              row={row}
              isLast={idx === rows.length - 1}
              isSimMode={isSimMode}
              received={nodeState.receivedChannels.includes(row.channel)}
              connectable={connectable}
            />
          ))}
        </div>
      )}

      {/* 6. 説明文 */}
      {part.description.trim() !== '' && (
        <p
          className="line-clamp-2 overflow-hidden text-[10.5px] leading-[1.35] text-muted-foreground"
          style={{ marginTop: NODE.descMargin, height: NODE.descHeight }}
          title={part.description.trim()}
        >
          {part.description.trim()}
        </p>
      )}

      {/* 固定ハンドル: 実際の左右端点は WireEdge が wireGeometry で計算する */}
      <Handle type="source" id={WIRE_HANDLE_ID} position={Position.Right} className="part-wire-handle" isConnectable={false} />
    </div>
  );
}

export const PartNode = memo(PartNodeComponent, (a, b) => a.id === b.id && a.selected === b.selected);
