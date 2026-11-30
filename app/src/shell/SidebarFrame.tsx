import type { ComponentProps } from 'react';
import { SHELL } from '@/theme/dimensions';

export function SidebarFrame({ className, open, ...props }: Omit<ComponentProps<'aside'>, 'style' | 'aria-hidden' | 'inert'> & {
  open: boolean;
}) {
  return (
    <aside
      {...props}
      aria-hidden={!open}
      inert={!open}
      data-state={open ? 'open' : 'closed'}
      className={`app-sidebar flex max-w-full shrink-0 flex-col gap-4 overflow-y-auto overscroll-contain border-r bg-surface-chrome p-3.5 ${className ?? ''}`}
      style={{ width: SHELL.sidebarWidth }}
    />
  );
}
