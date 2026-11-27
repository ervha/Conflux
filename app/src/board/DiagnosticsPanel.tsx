// 回路診断パネル（P04 の統合診断結果を盤面と結び付けて表示する）。
import { AlertCircle, AlertTriangle, Crosshair, Focus, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatChannel } from '@/domain';
import { useBoardStore } from '@/stores/useBoardStore';

export function DiagnosticsPanel({
  onJumpToPart,
  onClose,
}: {
  readonly onJumpToPart: (partId: string) => void;
  readonly onClose: () => void;
}) {
  const diagnostics = useBoardStore((s) => s.diagnostics);
  const circuit = useBoardStore((s) => s.circuit);
  const setFocus = useBoardStore((s) => s.setFocus);

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.length - errorCount;

  return (
    <section aria-label="回路診断" className="flex h-full flex-col bg-card text-card-foreground">
      <div className="flex items-center justify-between gap-2 border-b bg-board-chrome/70 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">回路診断</h2>
          <div className="mt-1 flex items-center gap-1.5">
            <Badge variant={errorCount > 0 ? 'danger' : 'secondary'} className="font-mono text-[10px] tabular-nums">
              エラー {errorCount}件
            </Badge>
            <Badge variant={warningCount > 0 ? 'warning' : 'secondary'} className="font-mono text-[10px] tabular-nums">
              警告 {warningCount}件
            </Badge>
          </div>
        </div>
        <Button type="button" variant="ghost" size="icon-xs" aria-label="回路診断を閉じる" onClick={onClose}>
          <X />
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        {diagnostics.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">問題は見つかりませんでした。</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {diagnostics.map((d, idx) => {
              const isError = d.severity === 'error';
              const firstPartId = d.partIds[0];
              const firstPart = firstPartId ? circuit.partById.get(firstPartId) : undefined;
              return (
                <li
                  key={`${d.rule}-${idx}`}
                  className={`rounded-lg border p-3 text-xs ${
                    isError
                      ? 'border-destructive/40 bg-board-danger-subtle/50'
                      : 'border-board-warning/40 bg-board-warning-subtle/50'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {isError ? (
                      <AlertCircle className="mt-0.5 size-4 shrink-0 text-board-danger-ink" aria-label="エラー" />
                    ) : (
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-board-warning" aria-label="警告" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-foreground">{d.title}</p>
                      <p className="mt-1 leading-relaxed text-muted-foreground">{d.message}</p>
                      {(d.channel !== undefined || firstPart) && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {d.channel !== undefined && (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => setFocus(d.channel!)}
                            >
                              <Focus />
                              CH {formatChannel(d.channel)} を強調
                            </Button>
                          )}
                          {firstPart && (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => onJumpToPart(firstPart.id)}
                            >
                              <Crosshair />
                              {firstPart.name} へ移動
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
