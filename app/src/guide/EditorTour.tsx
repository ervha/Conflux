import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { recordTelemetryEvent } from '@/telemetry/browser';
import { editorTourSteps, practiceBoardUrl, recordEditorTourSeen } from './editorTour';

export function EditorTour({ theme, onClose }: {
  readonly theme: 'light' | 'dark';
  readonly onClose: () => void;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [src] = useState(() => practiceBoardUrl(theme));
  const frame = useRef<HTMLIFrameElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const started = useRef(false);
  const finished = useRef(false);
  const step = editorTourSteps[stepIndex] ?? editorTourSteps[0];

  function finish(event: 'tour_complete' | 'tour_skip') {
    if (!finished.current) {
      finished.current = true;
      recordTelemetryEvent(event);
    }
    onClose();
  }

  function highlightTarget() {
    const root = frame.current?.contentDocument?.documentElement;
    if (root) root.dataset.guideTarget = step.target;
  }

  useEffect(() => {
    recordEditorTourSeen();
    if (!started.current) {
      started.current = true;
      recordTelemetryEvent('tour_start');
    }
  }, []);

  useEffect(() => {
    const root = frame.current?.contentDocument?.documentElement;
    if (root) root.dataset.guideTarget = step.target;
    heading.current?.focus();
  }, [step.target]);

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-label="ガイドツアー"
      className="fixed inset-0 z-[60] flex h-dvh flex-col bg-background text-foreground"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') finish('tour_skip');
      }}
    >
      <iframe
        ref={frame}
        title="ガイドツアーの練習盤面"
        src={src}
        onLoad={highlightTarget}
        className="min-h-0 w-full flex-1 border-0"
      />
      <div className="shrink-0 border-t bg-card px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
        <div className="mx-auto flex max-w-4xl flex-wrap items-end justify-between gap-2">
          <div className="min-w-0 flex-1 basis-72">
            <h2 ref={heading} tabIndex={-1} className="text-sm font-semibold focus:outline-none">
              {stepIndex + 1}/{editorTourSteps.length} {step.title}
            </h2>
            <p className="mt-1 text-sm">{step.instructions}</p>
            {stepIndex === 0 && <p className="mt-1 text-xs text-muted-foreground">練習内容はツアーを終了すると破棄されます。</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => finish('tour_skip')}>スキップ</Button>
            <Button size="sm" variant="outline" disabled={stepIndex === 0} onClick={() => setStepIndex(stepIndex - 1)}>
              戻る
            </Button>
            <Button
              size="sm"
              onClick={stepIndex === editorTourSteps.length - 1 ? () => finish('tour_complete') : () => setStepIndex(stepIndex + 1)}
            >
              {stepIndex === editorTourSteps.length - 1 ? '完了' : '次へ'}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
