import type { ComponentProps } from 'react';
import { SidebarLinkList } from './SidebarLinkList';

export function ReferenceSidebarNav({ label, ...props }: ComponentProps<typeof SidebarLinkList> & { label: string }) {
  return (
    <nav aria-label={label} className="text-sm">
      <SidebarLinkList {...props} />
    </nav>
  );
}
