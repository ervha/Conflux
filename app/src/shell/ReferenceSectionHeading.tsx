import type { ReactNode } from 'react';

export function ReferenceSectionHeading({ id, children, detail, level = 2 }: {
  id?: string;
  children: ReactNode;
  detail?: ReactNode;
  level?: 2 | 3;
}) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className="reference-heading">
      <Heading id={id}>{children}</Heading>
      {detail}
    </div>
  );
}
