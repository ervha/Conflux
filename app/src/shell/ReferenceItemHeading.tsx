import type { ReactNode } from 'react';
import { ReferenceSectionHeading } from './ReferenceSectionHeading';

type ReferenceItemHeadingProps = {
  id?: string;
  heading: ReactNode;
  description: ReactNode;
  level: 2 | 3;
};

export function ReferenceItemHeading({ id, heading, description, level }: ReferenceItemHeadingProps) {
  return (
    <header className="space-y-2">
      <ReferenceSectionHeading id={id} level={level}>{heading}</ReferenceSectionHeading>
      <p className="max-w-[68ch] text-sm leading-relaxed text-pretty text-muted-foreground">{description}</p>
    </header>
  );
}
