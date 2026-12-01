import type { ReactNode } from 'react';
import { Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

export interface PageSettingsDialogProps {
  readonly title: string;
  readonly description?: string;
  readonly triggerLabel: string;
  readonly icon?: ReactNode;
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly children: ReactNode;
}

/** ページ固有の設定や管理操作を歯車ボタンから開く共有ダイアログ。 */
export function PageSettingsDialog({
  title,
  description,
  triggerLabel,
  icon,
  open,
  onOpenChange,
  children,
}: PageSettingsDialogProps) {
  return (
    <Dialog {...(open !== undefined ? { open } : {})} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" size="icon-lg" variant="outline" aria-label={triggerLabel} title={triggerLabel}>
          {icon ?? <Settings aria-hidden="true" />}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md" {...(!description ? { 'aria-describedby': undefined } : {})}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogBody className="text-sm">{children}</DialogBody>
      </DialogContent>
    </Dialog>
  );
}
