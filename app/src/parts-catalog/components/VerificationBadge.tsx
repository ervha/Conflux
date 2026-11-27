import { cn } from 'cn';
import { CheckCircle2, FileText, HelpCircle } from 'lucide-react';
import { VERIFICATION_STATUS_META } from '../supplements';
import type { VerificationStatus } from '../types';

interface VerificationBadgeProps {
  readonly status: VerificationStatus;
  readonly size?: 'sm' | 'md';
}

const STATUS_STYLE: Readonly<Record<VerificationStatus, string>> = {
  verified:
    'border-cat-status-verified-border bg-cat-status-verified-bg text-cat-status-verified-fg',
  documented:
    'border-cat-status-documented-border bg-cat-status-documented-bg text-cat-status-documented-fg',
  unverified:
    'border-cat-status-unverified-border bg-cat-status-unverified-bg text-cat-status-unverified-fg',
};

function StatusIcon({ status }: { readonly status: VerificationStatus }) {
  switch (status) {
    case 'verified':
      return <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />;
    case 'documented':
      return <FileText className="size-3.5 shrink-0" aria-hidden="true" />;
    case 'unverified':
      return <HelpCircle className="size-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function VerificationBadge({ status, size = 'md' }: VerificationBadgeProps) {
  const label = VERIFICATION_STATUS_META[status].label;
  return (
    <span
      data-verification-status={status}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-md border font-medium whitespace-nowrap',
        size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs',
        STATUS_STYLE[status],
      )}
    >
      <StatusIcon status={status} />
      <span>{label}</span>
    </span>
  );
}
