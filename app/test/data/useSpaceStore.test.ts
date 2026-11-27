import { afterEach, describe, expect, it } from 'vitest';
import { GuestStore, MemoryStore, openGuestSpace, orderedParts } from '@/data';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { makeTestPart } from './helpers';

describe('useSpaceStore', () => {
  afterEach(() => {
    useSpaceStore.getState().closeSession();
    useSpaceStore.getState().setAuth({ kind: 'guest' });
  });

  it('canCreateCloudSpace が Google ログイン時のみ true になる（J3）', () => {
    expect(useSpaceStore.getState().canCreateCloudSpace).toBe(false);

    useSpaceStore.getState().setAuth({ kind: 'anonymous', uid: 'anon-1' });
    expect(useSpaceStore.getState().canCreateCloudSpace).toBe(false);

    useSpaceStore.getState().setAuth({
      kind: 'google',
      uid: 'google-1',
      email: 'user@example.test',
      displayName: 'Test User',
    });
    expect(useSpaceStore.getState().canCreateCloudSpace).toBe(true);

    useSpaceStore.getState().setAuth({ kind: 'guest' });
    expect(useSpaceStore.getState().canCreateCloudSpace).toBe(false);
  });

  it('ゲストの SpaceHandle を開いて編集・Undo・Redo・スペース切り替えができる', async () => {
    const kv = new MemoryStore();
    const store = new GuestStore(kv);
    const h1 = openGuestSpace(store, 'space-a', { createIfMissing: true, defaultName: 'スペースA' });

    await useSpaceStore.getState().openSession(h1, { queuePolicy: { delayMs: 0 } });
    expect(useSpaceStore.getState().spaceId).toBe('space-a');
    expect(useSpaceStore.getState().canEdit).toBe(true);
    expect(useSpaceStore.getState().saveStatus).toBe('saved');

    const part = makeTestPart(0, { spaceId: 'space-a' });
    await useSpaceStore.getState().dispatch({ type: 'addPart', part }).done;
    expect(useSpaceStore.getState().content.parts.size).toBe(1);
    expect(useSpaceStore.getState().canUndo).toBe(true);

    await useSpaceStore.getState().undo()!.done;
    expect(useSpaceStore.getState().content.parts.size).toBe(0);
    expect(useSpaceStore.getState().canRedo).toBe(true);

    await useSpaceStore.getState().redo()!.done;
    expect(useSpaceStore.getState().content.parts.size).toBe(1);

    // 別のスペースへ切り替えると前のセッションは閉じられ、内容が混ざらない
    const h2 = openGuestSpace(store, 'space-b', { createIfMissing: true, defaultName: 'スペースB' });
    await useSpaceStore.getState().openSession(h2, { queuePolicy: { delayMs: 0 } });
    expect(useSpaceStore.getState().spaceId).toBe('space-b');
    expect(useSpaceStore.getState().content.parts.size).toBe(0);

    await useSpaceStore.getState().dispatch({ type: 'addPart', part: makeTestPart(1, { spaceId: 'space-b' }) }).done;
    const loaded = await new GuestStore(kv).load();
    const spaceA = loaded.spaces.find((s) => s.id === 'space-a')!;
    const spaceB = loaded.spaces.find((s) => s.id === 'space-b')!;
    expect(orderedParts(spaceA)).toHaveLength(1);
    expect(orderedParts(spaceB)).toHaveLength(1);
    expect(orderedParts(spaceB)[0]!.spaceId).toBe('space-b');
  });
});
