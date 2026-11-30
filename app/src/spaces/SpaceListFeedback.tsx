export type SpaceListStatus = 'idle' | 'loading' | 'ready' | 'failed';

export function SpaceListFeedback({ status }: { status: Exclude<SpaceListStatus, 'ready'> }) {
  if (status === 'failed') {
    return <p role="alert" className="text-xs text-board-danger-ink">スペース一覧を読み込めませんでした</p>;
  }

  return <p role="status" className="text-xs text-muted-foreground">スペース一覧を読み込み中…</p>;
}
