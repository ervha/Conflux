import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';
import { ReferenceSectionHeading } from './ReferenceSectionHeading';

export function ReferenceSection({ heading, headingId, detail, children, className, ...props }: ComponentProps<'section'> & {
  heading: ReactNode;
  headingId?: string;
  detail?: ReactNode;
}) {
  return (
    <section {...props} aria-labelledby={headingId ?? props['aria-labelledby']} className={cn('scroll-mt-20 space-y-4', className)}>
      <ReferenceSectionHeading id={headingId} detail={detail}>{heading}</ReferenceSectionHeading>
      {children}
    </section>
  );
}
