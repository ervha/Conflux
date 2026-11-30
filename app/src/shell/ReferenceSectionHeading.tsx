import type { ReactNode } from 'react';

export function ReferenceSectionHeading({ id, children, detail, level = 2 }: {
  id?: string;
  children: ReactNode;
  detail?: ReactNode;
  level?: 2 | 3;
}) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-2">
      <Heading id={id} className={level === 2 ? 'text-xl font-semibold text-foreground' : 'text-lg font-semibold text-foreground'}>{children}</Heading>
      {detail}
    </div>
  );
}
