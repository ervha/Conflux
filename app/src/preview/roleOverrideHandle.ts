// ローカルプレビューでオーナー・編集者・閲覧者の権限切り替えを試すための SpaceHandle ラッパー。
import type { Role, SpaceHandle } from '@/data';

export function wrapHandleWithRole(inner: SpaceHandle, role: Role): SpaceHandle {
  return {
    spaceId: inner.spaceId,
    source: inner.source,
    ready: inner.ready,
    localReady: inner.localReady,
    state: () => inner.state(),
    role: () => role,
    meta: () => inner.meta(),
    partMeta: (partId) => inner.partMeta(partId),
    partIssues: () => inner.partIssues(),
    malformedParts: () => inner.malformedParts(),
    apply: (changes) => inner.apply(changes),
    listTrash: (now) => inner.listTrash(now),
    purgeExpiredTrash: (now) => inner.purgeExpiredTrash(now),
    toggleNetwork: inner.toggleNetwork ? () => inner.toggleNetwork!() : undefined,
    subscribe: (listener) => inner.subscribe(listener),
    close: () => inner.close(),
  };
}
