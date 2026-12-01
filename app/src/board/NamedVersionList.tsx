import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useSpaceStore } from '@/stores/useSpaceStore';
import type { VersionMetadata, VersionStorage } from '@/versions/storage';
import type { VersionControls } from './namedVersionActions';

const dateFormat = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });

function saverLabel(uid: string): string {
  return uid.length <= 16 ? uid : `${uid.slice(0, 8)}…${uid.slice(-4)}`;
}

export function NamedVersionList({ storage, controls }: {
  readonly storage: VersionStorage;
  readonly controls: VersionControls;
}) {
  const auth = useSpaceStore((s) => s.auth);
  const previewing = useSpaceStore((s) => s.versionPreview !== null);
  const [versions, setVersions] = useState<readonly VersionMetadata[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => storage.subscribe(
    (items) => {
      setVersions([...items].sort((left, right) => right.createdAt - left.createdAt));
      setError(null);
    },
    (failure) => setError(failure.message),
  ), [storage]);

  return (
    <div className="space-y-3 p-3 text-xs">
      {controls.canWrite && !previewing && (
        <Button size="sm" disabled={controls.busy} onClick={() => controls.save()}>現在の盤面を版として保存</Button>
      )}
      {error ? <p role="alert">{error}</p> : versions === null ? <p role="status">読み込み中…</p> :
        versions.length === 0 ? <p className="text-muted-foreground">保存された版はありません。</p> : (
          <ul className="space-y-2">
            {versions.map((version) => (
              <li key={version.id} className="space-y-2 rounded-lg border bg-background p-3">
                <h3 className="wrap-anywhere font-semibold">{version.name}</h3>
                {version.note && <p className="wrap-anywhere whitespace-pre-wrap">{version.note}</p>}
                <div className="space-y-0.5 text-muted-foreground">
                  <p><time dateTime={new Date(version.createdAt).toISOString()}>{dateFormat.format(version.createdAt)}</time> · パーツ {version.partCount} 件</p>
                  <p className="wrap-anywhere">保存者 {auth.kind !== 'guest' && version.createdBy === auth.uid ? '自分' : saverLabel(version.createdBy)}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="xs" variant="outline" disabled={controls.busy} onClick={() => controls.preview(version)}>プレビュー</Button>
                  {controls.canWrite && (
                    <Button size="xs" variant="outline" disabled={controls.busy} onClick={() => controls.restore(version)}>復元</Button>
                  )}
                  <Button size="xs" variant="outline" disabled={controls.busy} onClick={() => controls.download(version)}>書き出し</Button>
                  {controls.canDuplicate && (
                    <Button size="xs" variant="outline" disabled={controls.busy} onClick={() => controls.duplicate(version)}>別スペースで開く</Button>
                  )}
                  {controls.canManage(version) && (
                    <>
                      <Button size="xs" variant="outline" disabled={controls.busy} onClick={() => controls.edit(version)}>名前・メモを変更</Button>
                      <Button size="xs" variant="outline" disabled={controls.busy} onClick={() => controls.remove(version)}>削除</Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
