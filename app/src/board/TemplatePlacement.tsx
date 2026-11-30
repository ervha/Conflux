import { useReactFlow } from '@xyflow/react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Part } from '@/domain';
import { nodeHeight, type Point } from '@/layout';
import { centeredTemplateOrigin, nearestTemplateOffset } from '@/templates/placement';
import type { PartTemplate } from '@/templates/schema';
import { NODE } from '@/theme/dimensions';

export function TemplatePlacement({ template, parts, onConfirm, onCancel }: {
  readonly template: PartTemplate;
  readonly parts: readonly Part[];
  readonly onConfirm: (origin: Point) => void;
  readonly onCancel: () => void;
}) {
  const { screenToFlowPosition, flowToScreenPosition, getZoom } = useReactFlow();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [pointer, setPointer] = useState<{ origin: Point; layer: Point } | null>(null);

  useEffect(() => {
    buttonRef.current?.focus();
  }, []);

  const zoom = getZoom();
  const offset = pointer ? nearestTemplateOffset(template.parts, parts, pointer.origin) : null;

  return (
    <div className="absolute inset-0 z-20 overflow-hidden">
      <button
        ref={buttonRef}
        type="button"
        className="absolute inset-0 cursor-crosshair touch-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        aria-label="テンプレートの配置先を確定"
        aria-describedby="template-placement-help"
        onPointerMove={(event) => {
          const { left, top } = event.currentTarget.getBoundingClientRect();
          setPointer({
            origin: screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false }),
            layer: { x: left, y: top },
          });
        }}
        onPointerLeave={() => setPointer(null)}
        onClick={(event) => {
          if (event.detail > 0) {
            onConfirm(screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false }));
          } else {
            const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
            onConfirm(centeredTemplateOrigin(template.parts, screenToFlowPosition({ x: left + width / 2, y: top + height / 2 }, { snapToGrid: false })));
          }
        }}
      />
      {pointer && offset && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {template.parts.map((part, index) => {
            const screen = flowToScreenPosition({
              x: pointer.origin.x + offset.x + part.x,
              y: pointer.origin.y + offset.y + part.y,
            });
            return (
              <div
                key={index}
                className="absolute rounded-md border-2 border-dashed border-ring bg-primary/15"
                style={{
                  left: screen.x - pointer.layer.x,
                  top: screen.y - pointer.layer.y,
                  width: NODE.width * zoom,
                  height: nodeHeight(part) * zoom,
                }}
              />
            );
          })}
        </div>
      )}
      <div className="absolute top-3 left-1/2 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-md border bg-card p-2 text-xs shadow-sm">
        <p id="template-placement-help">盤面を押して配置。Esc で中止できます。</p>
        <Button size="sm" variant="outline" onClick={onCancel}>中止</Button>
      </div>
    </div>
  );
}
