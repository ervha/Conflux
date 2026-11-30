import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';

export function ReferencePageMain({ heading, description, className, children, ...props }: ComponentProps<'main'> & {
  heading: ReactNode;
  description?: ReactNode;
}) {
  return (
    <main className={cn('reference-main mx-auto max-w-7xl space-y-6 py-6 sm:py-8', className)} {...props}>
      <header className="space-y-2 border-b border-border pb-4 sm:pb-5">
        <h1 className="text-2xl leading-tight font-bold tracking-tight text-balance sm:text-3xl">{heading}</h1>
        {description && <p className="max-w-[68ch] text-sm leading-relaxed text-pretty text-muted-foreground">{description}</p>}
      </header>
      {children}
    </main>
  );
}
