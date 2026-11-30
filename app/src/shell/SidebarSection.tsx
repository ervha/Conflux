import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';

export function SidebarSection({ heading, headingId, action, children, className, ...props }: ComponentProps<'section'> & {
  heading?: ReactNode;
  headingId?: string;
  action?: ReactNode;
}) {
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
