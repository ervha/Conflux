import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';

export function ReferencePageMain({ heading, description, actions, className, children, ...props }: ComponentProps<'main'> & {
  heading: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <main className={cn('reference-main mx-auto max-w-7xl', className)} {...props}>
      <header className="reference-page-heading">
        {actions ? (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="reference-title min-w-0">{heading}</h1>
            <div className="flex shrink-0 items-center gap-2">{actions}</div>
          </div>
        ) : (
          <h1 className="reference-title">{heading}</h1>
        )}
        {description && <p className="reference-description">{description}</p>}
      </header>
      {children}
    </main>
  );
}
