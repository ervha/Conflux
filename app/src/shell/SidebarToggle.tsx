import type { ComponentProps } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function SidebarToggle({ open, sidebarId, children, ...props }: Omit<ComponentProps<typeof Button>, 'aria-controls' | 'aria-expanded' | 'asChild' | 'type' | 'variant'> & {
  open: boolean;
  sidebarId: string;
}) {
  return (
    <Button type="button" variant="ghost" {...props} aria-controls={sidebarId} aria-expanded={open}>
      {children}
      <ChevronDown aria-hidden="true" className={`sidebar-chevron-motion size-4 md:hidden ${open ? 'rotate-180' : ''}`} />
    </Button>
  );
}
