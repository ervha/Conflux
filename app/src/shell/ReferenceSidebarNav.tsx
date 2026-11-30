import type { ReactNode } from 'react';

export function ReferenceSidebarNav({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className="text-sm">
      <ul className="space-y-2">{children}</ul>
    </nav>
  );
}
