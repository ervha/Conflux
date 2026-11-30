import type { ComponentProps } from 'react';
import { SHELL } from '@/theme/dimensions';

export function SidebarFrame({ className, ...props }: Omit<ComponentProps<'aside'>, 'style'>) {
  return (
    <aside
      {...props}
      className={`app-sidebar flex max-w-full shrink-0 flex-col gap-4 overflow-y-auto overscroll-contain border-r bg-surface-chrome p-3.5 ${className ?? ''}`}
      style={{ width: SHELL.sidebarWidth }}
    />
  );
}
