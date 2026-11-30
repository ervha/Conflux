import type { ReactNode } from 'react';

export function ReferenceSectionHeading({ id, children, detail }: {
  id?: string;
  children: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-border pb-2">
      <h2 id={id} className="text-xl font-semibold text-foreground">{children}</h2>
      {detail}
    </div>
  );
}
