// 盤面の操作バーから開くキューブ種別の一覧ダイアログ（P07 新規パーツ追加の入口）。
import { CUBE_ICONS } from '@/board/cubeMeta';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  CUBE_CATEGORIES,
  CUBE_TYPES,
  getCubesByCategory,
  type CubeTypeId,
} from '@/domain';

export interface CubeTypePickerDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSelectCubeType: (cubeType: CubeTypeId) => void;
}

export function CubeTypePickerDialog({
  open,
  onOpenChange,
  onSelectCubeType,
}: CubeTypePickerDialogProps) {
  const categories = getCubesByCategory();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl" aria-label="パーツを追加: キューブ種別を選択">
        <DialogHeader>
          <DialogTitle>パーツを追加: キューブ種別を選択</DialogTitle>
          <DialogDescription>
            盤面に追加するキューブ・パーツの種別を選びます。選択後に詳細設定フォームが開きます。
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[70dvh] space-y-4 overflow-y-auto overscroll-contain p-5">
          {categories.map(({ category, cubes }) => (
            <section key={category} className="space-y-2" aria-label={CUBE_CATEGORIES[category].label}>
              <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground">
                {CUBE_CATEGORIES[category].label}
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {cubes.map((cube) => {
                  const def = CUBE_TYPES[cube];
                  const Icon = CUBE_ICONS[cube];
                  return (
                    <button
                      key={cube}
                      type="button"
                      onClick={() => onSelectCubeType(cube)}
                      className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2 text-left text-xs transition-colors hover:border-ring hover:bg-accent focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-[5px] bg-secondary text-muted-foreground">
                          <Icon className="size-3.5" aria-hidden="true" />
                        </span>
                        <span className="truncate font-medium text-foreground">{def.label}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {def.area && (
                          <Badge variant="outline" className="rounded-[4px] py-0 text-[10px]">
                            初期非表示
                          </Badge>
                        )}
                        {def.maxSend > 1 && (
                          <Badge
                            variant="secondary"
                            className="rounded-[4px] py-0 font-mono text-[10px] tabular-nums"
                          >
                            送信上限 {def.maxSend}
                          </Badge>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
