import type { ComponentProps, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { ReferenceItemHeading } from './ReferenceItemHeading';

export function ReferenceLinkItem({ href, current, heading, description }: {
  href: string;
  current?: ComponentProps<'a'>['aria-current'];
  heading: ReactNode;
  description: ReactNode;
}) {
  return (
    <li>
      <ReferenceItemHeading level={2} description={description} heading={
        <a href={href} aria-current={current} className="reference-item-link">
          {heading}
          <ChevronRight aria-hidden="true" />
        </a>
      } />
    </li>
  );
}
