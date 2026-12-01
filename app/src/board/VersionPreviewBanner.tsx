import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { VersionRestoreSummary } from '@/versions/restore';

interface VersionPreviewBannerProps {
  readonly name: string;
  readonly summary: VersionRestoreSummary;
  readonly onClose: () => void;
  readonly children?: ReactNode;
}

export function VersionPreviewBanner({ name, summary, onClose, children }: VersionPreviewBannerProps) {
  const { added, changed, trashed, memosChanged } = summary;

  return (
    <section
      aria-label="版のプレビュー"
      className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-board-info-subtle px-3 py-2 text-board-info"
    >
      <div className="min-w-0 space-y-0.5 text-sm">
        <p className="wrap-anywhere">
          <strong>{name}</strong>
          <span className="ms-2">読み取り専用</span>
        </p>
        <p className="text-xs">
          現在の盤面からの差分（パーツ追加 {added}件、変更 {changed}件、削除 {trashed}件、メモ変更 {memosChanged}件）
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <Button type="button" size="sm" variant="outline" onClick={onClose}>現在の盤面に戻る</Button>
      </div>
    </section>
  );
}
