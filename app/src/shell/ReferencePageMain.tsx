import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';

export function ReferencePageMain({ heading, description, className, children, ...props }: ComponentProps<'main'> & {
  heading: ReactNode;
  description?: ReactNode;
}) {
  return (
    <main className={cn('reference-main mx-auto max-w-7xl', className)} {...props}>
      <header className="reference-page-heading">
        <h1 className="reference-title">{heading}</h1>
        {description && <p className="reference-description">{description}</p>}
      </header>
      {children}
    </main>
  );
}
