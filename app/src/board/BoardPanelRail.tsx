import { ArrowLeftRight, Clock, History, ListChecks, MoreHorizontal, PanelsTopLeft, Stethoscope } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { checkKey } from '@/data';
import type { Part } from '@/domain';
import { useBoardStore } from '@/stores/useBoardStore';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import type { BoardDrawer } from './types';

interface PanelAction {
  readonly drawer: Exclude<BoardDrawer, 'none'>;
  readonly label: string;
  readonly Icon: typeof History;
  readonly badge?: number | string;
}

interface PanelControlsProps {
  readonly parts: readonly Part[];
  readonly hasTemplates: boolean;
}

function usePanelActions({ parts, hasTemplates }: PanelControlsProps) {
  const activeDrawer = useBoardStore((s) => s.activeDrawer);
  const toggleDrawer = useBoardStore((s) => s.toggleDrawer);
  const diagnosticsCount = useBoardStore((s) => s.diagnostics.length);
  const timelineCount = useBoardStore((s) => s.sim.history.entries.length);
  const historyCount = useSpaceStore((s) => s.history.length);
  const checked = useChecklistStore((s) => s.checked);

  const progress = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const part of parts) {
      for (const rowId of Object.keys(part.connects)) {
        total += 1;
        if (checked[checkKey(part.id, rowId)] === true) done += 1;
      }
    }
    return `${done}/${total}`;
  }, [parts, checked]);

  const diagnostics = { drawer: 'diagnostics', label: '診断', Icon: Stethoscope, badge: diagnosticsCount } satisfies PanelAction;
  const checklist = { drawer: 'checklist', label: '配線チェック', Icon: ListChecks, badge: progress } satisfies PanelAction;
  const secondaryActions = [
    ...(hasTemplates ? [{ drawer: 'templates', label: 'テンプレート', Icon: PanelsTopLeft } satisfies PanelAction] : []),
    { drawer: 'timeline', label: 'タイムライン', Icon: History, badge: timelineCount > 1 ? timelineCount : 0 },
    { drawer: 'history', label: '編集履歴', Icon: Clock, badge: historyCount },
    { drawer: 'channels', label: 'CH 一括変更', Icon: ArrowLeftRight },
  ] satisfies readonly PanelAction[];

  return { activeDrawer, toggleDrawer, diagnostics, checklist, secondaryActions };
}

function PanelActionContent({ action, iconOnly }: { readonly action: PanelAction; readonly iconOnly?: boolean }) {
  const { Icon, label, badge, drawer } = action;
  return (
    <>
      <Icon aria-hidden="true" />
      <span className={iconOnly ? 'sr-only' : undefined}>{label}</span>
      {Boolean(badge) && (
        <Badge variant={drawer === 'diagnostics' ? 'warning' : 'secondary'} className={iconOnly
          ? 'absolute end-0 top-0 rounded-sm px-0.5 py-0 font-mono text-[9px] font-semibold leading-none tabular-nums'
          : 'rounded-sm py-0 font-mono text-xs font-semibold tabular-nums'}>
          {badge}
        </Badge>
      )}
    </>
  );
}

export function BoardPanelRail(props: PanelControlsProps) {
  const { activeDrawer, toggleDrawer, diagnostics, checklist, secondaryActions } = usePanelActions(props);
  return (
    <div
      role="group"
      aria-label="パネル切替"
      className="hidden w-20 shrink-0 flex-col gap-1 overflow-y-auto border-s bg-board-chrome p-1 md:flex"
    >
      {[diagnostics, ...secondaryActions, checklist].map((action) => (
        <Button
          key={action.drawer}
          type="button"
          size="sm"
          variant={activeDrawer === action.drawer ? 'secondary' : 'ghost'}
          className="h-auto min-h-14 w-full flex-col gap-1 border-s-2 border-transparent px-1 py-2 text-[10px] leading-tight has-[>svg]:px-1 aria-pressed:border-ring aria-pressed:font-semibold"
          data-tour={action.drawer === 'checklist' ? 'wiring-checklist' : undefined}
          aria-pressed={activeDrawer === action.drawer}
          onClick={() => toggleDrawer(action.drawer)}
        >
          <PanelActionContent action={action} />
        </Button>
      ))}
    </div>
  );
}

export function MobileBoardPanelControls({ menuActions, channelActions, ...props }: PanelControlsProps & {
  readonly menuActions: ReactNode;
  readonly channelActions: ReactNode;
}) {
  const { activeDrawer, toggleDrawer, diagnostics, checklist, secondaryActions } = usePanelActions(props);
  return (
    <div
      role="group"
      aria-label="パネル切替"
      className="flex shrink-0 items-center rounded-lg border bg-surface-subtle"
    >
      {[diagnostics, checklist].map((action) => (
        <Button
          key={action.drawer}
          type="button"
          size="icon-sm"
          className="relative"
          variant={activeDrawer === action.drawer ? 'secondary' : 'ghost'}
          title={action.label}
          data-tour={action.drawer === 'checklist' ? 'wiring-checklist' : undefined}
          aria-pressed={activeDrawer === action.drawer}
          onClick={() => toggleDrawer(action.drawer)}
        >
          <PanelActionContent action={action} iconOnly />
        </Button>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" size="icon-sm" variant="ghost" aria-label="その他の盤面操作">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-[var(--radix-dropdown-menu-content-available-height)]">
          {menuActions}
          <DropdownMenuSeparator />
          {secondaryActions.map((action) => (
            <DropdownMenuItem key={action.drawer} onSelect={() => toggleDrawer(action.drawer)}>
              <PanelActionContent action={action} />
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          {channelActions}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
