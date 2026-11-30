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
    <header className="reference-item-heading">
      <ReferenceSectionHeading id={id} level={level}>{heading}</ReferenceSectionHeading>
      <p className="reference-description">{description}</p>
    </header>
  );
}
