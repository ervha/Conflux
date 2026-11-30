import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from 'cn';

type SidebarSectionProps = ComponentProps<'section'> & { headingId?: string } & (
  | { collapsible: true; heading: ReactNode; action?: never }
  | { collapsible?: false; heading?: ReactNode; action?: ReactNode }
);

export function SidebarSection({ heading, headingId, action, children, className, collapsible, ...props }: SidebarSectionProps) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);

  if (collapsible) {
    const titleId = headingId ?? `${id}-heading`;
    const panelId = `${id}-panel`;

    return (
      <section {...props} aria-labelledby={titleId} className={className}>
        <h2 id={titleId}>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={panelId}
            className="flex w-full items-center justify-between gap-2 border-b border-border pb-2 text-left text-xs font-semibold tracking-wide text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => setExpanded((open) => !open)}
          >
            {heading}
            <ChevronRight aria-hidden="true" className={cn('sidebar-chevron-motion size-4 shrink-0', expanded && 'rotate-90')} />
          </button>
        </h2>
        <div id={panelId} className="sidebar-section-panel" inert={!expanded} aria-hidden={!expanded}>
          <div className="min-h-0 overflow-hidden">
            <div className="pt-2">{children}</div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section {...props} aria-labelledby={headingId ?? props['aria-labelledby']} className={cn('space-y-2', className)}>
      {heading && (
        <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
          <h2 id={headingId} className="text-xs font-semibold tracking-wide text-muted-foreground">{heading}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
