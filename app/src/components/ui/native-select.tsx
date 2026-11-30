import type { ComponentProps } from 'react';
import { cn } from 'cn';
import { ChevronDown } from 'lucide-react';

export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return (
    <span className="relative flex max-w-full min-w-0">
      <select
        data-slot="native-select"
        className={cn(
          'h-8 w-full min-w-0 appearance-none rounded-md border border-input bg-background ps-2.5 pe-8 text-sm text-foreground shadow-xs outline-none transition-[color,box-shadow,border-color] hover:bg-accent focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50',
          className,
        )}
        {...props}
      />
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
    </span>
  );
}
