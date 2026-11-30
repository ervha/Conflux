// Issue #93（P07 パーツ管理 UI）の受け入れ条件 1〜6 を画面操作で検証する統合テスト。
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { BoardWorkspace } from '@/board';
import {
  GuestStore,
  LocalDiffHistoryStore,
  MemoryStore,
  createGuestCheckStorage,
  openGuestSpace,
  partKey,
  type Role,
  type SpaceHandle,
} from '@/data';
import {
  CONNECT_TYPES,
  ConnectType,
  CubeType,
  getReceiveOptions,
  getSendOptions,
  sortConnectRows,
} from '@/domain';
import { nodeHeight } from '@/layout';
import { NODE } from '@/theme/dimensions';
import { buildPresetSeed, type PresetId } from '@/preview/presets';
import { wrapHandleWithRole } from '@/preview/roleOverrideHandle';
import { useBoardStore } from '@/stores/useBoardStore';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useShellStore } from '@/stores/useShellStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { REMOVED_CONNECT_TYPES } from '../removedConnectTypes';

async function openPreviewSession(preset: PresetId, role: Role): Promise<{
  kv: MemoryStore;
  rawHandle: SpaceHandle;
}> {
  const kv = new MemoryStore();
  const store = new GuestStore(kv);
  await store.load();
  const seed = buildPresetSeed(preset);
  await store.saveAll({
    id: seed.spaceId,
    name: seed.name,
    parts: new Map(seed.parts.map((p) => [p.id, p])),
    memos: seed.memos,
    trash: [],
    checks: seed.checks,
  });
  const rawHandle = openGuestSpace(store, seed.spaceId);
  const handle = wrapHandleWithRole(rawHandle, role);
  const historyStorage = new LocalDiffHistoryStore(kv);
  await useSpaceStore.getState().openSession(handle, {
    queuePolicy: { delayMs: 0 },
    historyStorage,
  });
  await useChecklistStore.getState().openChecklist(seed.spaceId, createGuestCheckStorage(store, seed.spaceId), {
    canEdit: () => useSpaceStore.getState().canEdit,
    policy: { delayMs: 0 },
  });
  return { kv, rawHandle };
}

describe('パーツ管理 UI（P07 / Issue #93 受け入れ条件）', () => {
  let restoreClientRects: (() => void) | undefined;

  beforeEach(() => {
    const origOffsetW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    const origOffsetH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() {
        if (this instanceof HTMLElement && this.classList.contains('react-flow')) return 1280;
        return origOffsetW?.get ? origOffsetW.get.call(this) : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get() {
        if (this instanceof HTMLElement && this.classList.contains('react-flow')) return 800;
        return origOffsetH?.get ? origOffsetH.get.call(this) : 0;
      },
    });
    restoreClientRects = () => {
      if (origOffsetW) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', origOffsetW);
      if (origOffsetH) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', origOffsetH);
    };

    useShellStore.setState({ sidebarOpen: true, activeDialog: 'none', themePreference: 'light' });
    useBoardStore.setState({
      focusedChannel: null,
      activeDrawer: 'none',
      highlighted: new Set(),
    });
  });

  afterEach(() => {
    restoreClientRects?.();
    restoreClientRects = undefined;
    useChecklistStore.getState().closeChecklist();
    useSpaceStore.getState().closeSession();
  });

  it.each([
    [CubeType.footSwitch, 'フットスイッチ'],
    [CubeType.footSwitchB, 'フットスイッチB'],
    [CubeType.accessSwitch, 'アクセススイッチ'],
    [CubeType.arksDecoy, 'アークスデコイ'],
    [CubeType.messagePack, 'メッセージパック'],
  ])('%s を盤面に追加し、編集して保存できる', async (cubeType, label) => {
    const { kv, rawHandle } = await openPreviewSession('empty', 'owner');
    render(<BoardWorkspace />);

    fireEvent.click(screen.getByRole('button', { name: 'パーツを追加' }));
    const picker = await screen.findByRole('dialog', { name: 'パーツを追加: キューブ種別を選択' });
    fireEvent.click(within(picker).getByText(label, { exact: true }));
    const add = await screen.findByRole('dialog', { name: 'パーツを追加' });
    const basics = within(add).getByRole('region', { name: '基本状態設定' });
    if (cubeType === CubeType.messagePack) {
      expect(within(basics).getAllByRole('switch').map((control) => control.getAttribute('aria-label')))
        .toEqual(['表示', 'アクセス機能', '送受信']);
      expect(within(basics).getByRole('switch', { name: '送受信' })).toBeChecked();
    }
    if (cubeType === CubeType.arksDecoy) {
      expect(within(basics).getByRole('switch', { name: '接触判定を有効' })).toBeInTheDocument();
      expect(within(basics).getByRole('switch', { name: 'アクセス機能を有効' })).toBeInTheDocument();
    }
    fireEvent.change(within(add).getByLabelText(/パーツ名/), { target: { value: label } });
    fireEvent.click(within(add).getByRole('button', { name: '保存' }));

    fireEvent.click(await screen.findByRole('button', { name: `${label}を編集` }));
    const edit = await screen.findByRole('dialog', { name: 'パーツを編集' });
    fireEvent.change(within(edit).getByLabelText(/パーツ名/), { target: { value: '編集後' } });
    fireEvent.click(within(edit).getByRole('button', { name: '保存' }));

    await waitFor(async () => {
      const reloaded = await new GuestStore(kv).load();
      const saved = reloaded.spaces.find(({ id }) => id === rawHandle.spaceId);
      expect([...saved!.parts.values()]).toEqual([expect.objectContaining({ cubeType, name: '編集後' })]);
    });
  });

  it('メッセージパックの旧接触設定が残る保存データを開ける', async () => {
    const { kv, rawHandle } = await openPreviewSession('showcase', 'owner');
    const part = rawHandle.state().parts.get('p-btn')!;
    const key = partKey(rawHandle.spaceId, part.id);
    const raw = JSON.stringify({
      schema: 1,
      value: {
        part: {
          ...part,
          cubeType: CubeType.messagePack,
          isTouchable: true,
          connects: {
            contact: { type: ConnectType.disableTouchable, channel: 1, label: '', order: 'a' },
            message: { type: ConnectType.showMessage, channel: 2, label: '', order: 'b' },
          },
        },
        deletedAt: null,
      },
    });
    await kv.set(key, raw);
    await useSpaceStore.getState().openSession(openGuestSpace(new GuestStore(kv), rawHandle.spaceId));
    render(<App />);

    expect(screen.queryByText('検証エラー')).not.toBeInTheDocument();
    const loaded = useSpaceStore.getState().content.parts.get(part.id);
    expect(loaded?.isTouchable).toBe(false);
    expect(Object.keys(loaded?.connects ?? {})).toEqual(['message']);
    expect(await kv.get(key)).toBe(raw);
  });

  it.each([
    ['button_or_switch', { cubeType: 'button_or_switch' }, 'キューブ種別が不明です。'],
    ['decoy_message', { cubeType: 'decoy_message' }, 'キューブ種別が不明です。'],
    ...REMOVED_CONNECT_TYPES.map((type) => [
      type,
      { connects: { row: { type, channel: 1, label: '', order: 'a' } } },
      'コネクト種別が不明です。',
    ] as const),
  ] as const)('%s を含む保存データは検証エラーを表示して保持する', async (_, patch, message) => {
    const { kv, rawHandle } = await openPreviewSession('showcase', 'owner');
    const part = rawHandle.state().parts.get('p-btn')!;
    const key = partKey(rawHandle.spaceId, part.id);
    const raw = JSON.stringify({ schema: 1, value: { part: { ...part, ...patch }, deletedAt: null } });
    await kv.set(key, raw);
    await useSpaceStore.getState().openSession(openGuestSpace(new GuestStore(kv), rawHandle.spaceId));
    render(<App />);

    expect(screen.getByRole('alert')).toHaveTextContent('検証エラー');
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(useSpaceStore.getState().content.parts.has(part.id)).toBe(false);
    expect(await kv.get(key)).toBe(raw);
  });

  it('AC1: 操作バーから種別を選んで追加し、初期行・必須検証・partSchema エラー制御・非重複座標で盤面へ追加できる', async () => {
    await openPreviewSession('empty', 'owner');
    render(<BoardWorkspace />);

    await waitFor(() => {
      expect(useBoardStore.getState().nodes.length).toBe(0);
    });

    // 空スペースでも「パーツを追加」は有効
    fireEvent.click(screen.getByRole('button', { name: 'パーツを追加' }));
    const picker = await screen.findByRole('dialog', { name: 'パーツを追加: キューブ種別を選択' });
    fireEvent.click(within(picker).getByRole('button', { name: /ディレイキューブ/ }));

    const dialog = await screen.findByRole('dialog', { name: 'パーツを追加' });
    expect(within(dialog).getAllByText('CH 001').length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).getByRole('combobox', { name: 'コネクト行 1 の種別' })).toHaveTextContent(
      CONNECT_TYPES[getSendOptions(CubeType.delay)[0]!].menuLabel!,
    );
    expect(within(dialog).getByLabelText('コネクト行 1 のチャンネル')).toHaveValue(1);
    expect(within(dialog).getByText('パーツ名を入力してください。')).toBeInTheDocument();

    const saveBtn = within(dialog).getByRole('button', { name: '保存' });
    expect(saveBtn).toBeDisabled();

    // 名前を入れても送信上限超過（ディレイは maxSend=1）など partSchema エラーがあれば保存できない
    fireEvent.change(within(dialog).getByLabelText(/パーツ名/), { target: { value: '新規ディレイ1' } });
    expect(saveBtn).toBeEnabled();

    fireEvent.click(within(dialog).getByRole('button', { name: '行を追加' }));
    // 上限達成後なので 2 行目は受信種別になり有効だが、2 行目を送信種別に変えると上限超過で保存不可になる
    const row2TypeTrigger = within(dialog).getByRole('combobox', { name: 'コネクト行 2 の種別' });
    fireEvent.click(row2TypeTrigger);
    fireEvent.click(await screen.findByRole('option', { name: '送信: 指定時間経過後' }));

    expect(await within(dialog).findByText(/送信設定は最大 1 個までです/)).toBeInTheDocument();
    expect(saveBtn).toBeDisabled();

    // 2 行目を削除して保存する
    fireEvent.click(within(dialog).getByRole('button', { name: 'コネクト行 2 を削除' }));
    expect(saveBtn).toBeEnabled();
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.size).toBe(1);
    });

    const first = [...useSpaceStore.getState().content.parts.values()][0]!;
    expect(first.name).toBe('新規ディレイ1');
    expect(first.cubeType).toBe(CubeType.delay);
    expect(first.x).toBe(100);
    expect(first.y).toBe(100);
    const firstRows = sortConnectRows(first.connects);
    expect(firstRows).toHaveLength(1);
    expect(firstRows[0]!.type).toBe(getSendOptions(CubeType.delay)[0]);
    expect(firstRows[0]!.channel).toBe(1);

    // 2 つ目を追加すると既存パーツと重ならない座標へ置かれる
    fireEvent.click(screen.getByRole('button', { name: 'パーツを追加' }));
    const picker2 = await screen.findByRole('dialog', { name: 'パーツを追加: キューブ種別を選択' });
    fireEvent.click(within(picker2).getByRole('button', { name: /接触判定エリア/ }));

    const dialog2 = await screen.findByRole('dialog', { name: 'パーツを追加' });
    expect(within(dialog2).getByRole('switch', { name: 'パーツを表示' })).not.toBeChecked();
    expect(within(dialog2).getByRole('switch', { name: '初期「無効」状態にする' })).toBeChecked();
    fireEvent.change(within(dialog2).getByLabelText(/パーツ名/), { target: { value: '判定エリア2' } });
    fireEvent.click(within(dialog2).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.size).toBe(2);
    });
    const parts = [...useSpaceStore.getState().content.parts.values()];
    const second = parts.find((p) => p.name === '判定エリア2')!;
    expect(
      second.x + NODE.width <= first.x ||
      first.x + NODE.width <= second.x ||
      second.y + nodeHeight(second) <= first.y ||
      first.y + nodeHeight(first) <= second.y,
    ).toBe(true);
    expect(second.isVisible).toBe(false);
    expect(second.isConnectEnabled).toBe(false);
  });

  it('AC2: 既存パーツの名前だけを変えると editPart で変更項目だけが保存され、他項目は不変である', async () => {
    await openPreviewSession('showcase', 'owner');
    const dispatchSpy = vi.spyOn(useSpaceStore.getState(), 'dispatch');
    render(<BoardWorkspace />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '遅延ゲートを編集' })).toBeInTheDocument();
    });

    const beforePart = structuredClone(useSpaceStore.getState().content.parts.get('p-dly')!);
    fireEvent.click(screen.getByRole('button', { name: '遅延ゲートを編集' }));

    const dialog = await screen.findByRole('dialog', { name: 'パーツを編集' });
    fireEvent.change(within(dialog).getByLabelText(/パーツ名/), { target: { value: '遅延ゲート改' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'パーツを編集' })).not.toBeInTheDocument();
    });

    expect(dispatchSpy).toHaveBeenCalledWith({
      type: 'editPart',
      id: 'p-dly',
      edits: [{ path: ['name'], value: '遅延ゲート改' }],
    });

    const afterPart = useSpaceStore.getState().content.parts.get('p-dly')!;
    expect(afterPart.name).toBe('遅延ゲート改');
    expect(afterPart.description).toBe(beforePart.description);
    expect(afterPart.connects).toEqual(beforePart.connects);
    expect(afterPart.x).toBe(beforePart.x);
    expect(afterPart.y).toBe(beforePart.y);
    expect(afterPart.cubeType).toBe(beforePart.cubeType);

    // 別の1項目（説明）だけを変えて保存したときも、他の項目はすべて残る
    dispatchSpy.mockClear();
    fireEvent.click(screen.getByRole('button', { name: '遅延ゲート改を編集' }));
    const dialogDesc = await screen.findByRole('dialog', { name: 'パーツを編集' });
    fireEvent.change(within(dialogDesc).getByLabelText('使用目的 / 動作内容'), {
      target: { value: '説明だけ更新' },
    });
    fireEvent.click(within(dialogDesc).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'パーツを編集' })).not.toBeInTheDocument();
    });
    expect(dispatchSpy).toHaveBeenCalledWith({
      type: 'editPart',
      id: 'p-dly',
      edits: [{ path: ['description'], value: '説明だけ更新' }],
    });
    const afterDesc = useSpaceStore.getState().content.parts.get('p-dly')!;
    expect(afterDesc.name).toBe('遅延ゲート改');
    expect(afterDesc.description).toBe('説明だけ更新');
    expect(afterDesc.connects).toEqual(beforePart.connects);
    expect(afterDesc.x).toBe(beforePart.x);
    expect(afterDesc.y).toBe(beforePart.y);
    expect(afterDesc.cubeType).toBe(beforePart.cubeType);
  });

  it('AC3: 編集中に他クライアントが同じパーツを変えると知らせが出て、未変更項目は相手値が残り、同項目は後勝ちになる', async () => {
    const { rawHandle } = await openPreviewSession('showcase', 'owner');
    render(<BoardWorkspace />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '遅延ゲートを編集' })).toBeInTheDocument();
    });

    // 1. 別項目（description）を外部更新 → 通知が出て、競合ダイアログは出ず、名前変更保存後も相手の説明が残る
    fireEvent.click(screen.getByRole('button', { name: '遅延ゲートを編集' }));
    const dialog1 = await screen.findByRole('dialog', { name: 'パーツを編集' });

    await rawHandle.apply([
      {
        t: 'update',
        id: 'p-dly',
        edits: [{ path: ['description'], value: '他クライアントが更新した説明' }],
      },
    ]).done;

    const notice = await within(dialog1).findByRole('status');
    expect(notice).toHaveTextContent('編集開始後に他の操作で更新されました');
    expect(notice).toHaveTextContent('説明');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    fireEvent.change(within(dialog1).getByLabelText(/パーツ名/), { target: { value: '遅延ゲートL1' } });
    fireEvent.click(within(dialog1).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.get('p-dly')!.name).toBe('遅延ゲートL1');
    });
    expect(useSpaceStore.getState().content.parts.get('p-dly')!.description).toBe(
      '他クライアントが更新した説明',
    );

    // 2. 同じ項目（name）を双方が変えたときは後から保存した値が残る
    fireEvent.click(screen.getByRole('button', { name: '遅延ゲートL1を編集' }));
    const dialog2 = await screen.findByRole('dialog', { name: 'パーツを編集' });

    await rawHandle.apply([
      {
        t: 'update',
        id: 'p-dly',
        edits: [{ path: ['name'], value: '相手が先に入れた名前' }],
      },
    ]).done;

    expect(await within(dialog2).findByRole('status')).toHaveTextContent('パーツ名');
    fireEvent.change(within(dialog2).getByLabelText(/パーツ名/), { target: { value: '後から保存した名前' } });
    fireEvent.click(within(dialog2).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.get('p-dly')!.name).toBe('後から保存した名前');
    });

    // 3. 編集中に外部から削除された場合は警告が出て保存できない
    fireEvent.click(screen.getByRole('button', { name: '後から保存した名前を編集' }));
    const dialog3 = await screen.findByRole('dialog', { name: 'パーツを編集' });

    await rawHandle.apply([{ t: 'trash', id: 'p-dly' }]).done;
    expect(await within(dialog3).findByRole('alert')).toHaveTextContent('削除（ごみ箱へ移動）');
    expect(within(dialog3).getByRole('button', { name: '保存' })).toBeDisabled();
  });

  it('AC4: 種別変更で旧固有パラメータを消し、タイマー間のみ秒数を残し、不可コネクト種別を行数維持で置き換える', async () => {
    await openPreviewSession('showcase', 'owner');
    render(<BoardWorkspace />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '遅延ゲートを編集' })).toBeInTheDocument();
    });

    // 1. ディレイ -> カウンター: delaySeconds を消し、sendDelayElapsed -> sendCountReached に置換
    fireEvent.click(screen.getByRole('button', { name: '遅延ゲートを編集' }));
    const delayDialog = await screen.findByRole('dialog', { name: 'パーツを編集' });
    fireEvent.click(within(delayDialog).getByRole('combobox', { name: 'キューブ種別' }));
    fireEvent.click(await screen.findByRole('option', { name: 'カウントアップキューブ' }));
    fireEvent.click(within(delayDialog).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.get('p-dly')!.cubeType).toBe(CubeType.counter);
    });
    const convertedCounter = useSpaceStore.getState().content.parts.get('p-dly')!;
    expect('delaySeconds' in convertedCounter).toBe(false);
    const counterRows = sortConnectRows(convertedCounter.connects);
    expect(counterRows).toHaveLength(2);
    expect(counterRows.map((r) => r.type)).toEqual([ConnectType.incrementCount, ConnectType.sendCountReached]);

    // 2. 制限タイマーB (8s) -> タイマーA: 秒数を引き継ぐ
    fireEvent.click(screen.getByRole('button', { name: '制限タイマーBを編集' }));
    const timerDialog = await screen.findByRole('dialog', { name: 'パーツを編集' });
    expect(within(timerDialog).getByRole('spinbutton', { name: /タイマーの初期秒数/ })).toHaveValue(8);
    expect(within(timerDialog).queryByRole('spinbutton', { name: /コネクトを送信する秒数/ })).toBeNull();
    fireEvent.click(within(timerDialog).getByRole('combobox', { name: 'キューブ種別' }));
    fireEvent.click(await screen.findByRole('option', { name: 'タイマーキューブ' }));
    fireEvent.click(within(timerDialog).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.get('p-timerb')!.cubeType).toBe(CubeType.timerA);
    });
    const convertedTimerA = useSpaceStore.getState().content.parts.get('p-timerb')!;
    if (convertedTimerA.cubeType === CubeType.timerA) {
      expect(convertedTimerA.timerSendSeconds).toBe(8);
      expect(convertedTimerA).not.toHaveProperty('timerInitialSeconds');
    }

    // 3. 経過タイマーA -> ディレイ: 不可コネクト種別が新種別の先頭（受信・送信）に置き換わり行数が維持される。
    //    受信重複エラーが出る場合は 1 行を別受信種別へ変えることで保存でき、タイマー秒数は残らない。
    fireEvent.click(screen.getByRole('button', { name: '経過タイマーAを編集' }));
    const timerADialog = await screen.findByRole('dialog', { name: 'パーツを編集' });
    fireEvent.click(within(timerADialog).getByRole('combobox', { name: 'キューブ種別' }));
    fireEvent.click(await screen.findByRole('option', { name: 'ディレイキューブ' }));

    expect(within(timerADialog).getByRole('combobox', { name: 'コネクト行 1 の種別' })).toHaveTextContent(
      CONNECT_TYPES[getReceiveOptions(CubeType.delay)[0]!].menuLabel!,
    );
    expect(within(timerADialog).getByRole('combobox', { name: 'コネクト行 2 の種別' })).toHaveTextContent(
      CONNECT_TYPES[getSendOptions(CubeType.delay)[0]!].menuLabel!,
    );
    expect(within(timerADialog).getByRole('combobox', { name: 'コネクト行 3 の種別' })).toHaveTextContent(
      CONNECT_TYPES[getReceiveOptions(CubeType.delay)[0]!].menuLabel!,
    );
    expect(
      within(timerADialog).getByText(/「動作: 指定した時間の経過後に送信する」は 1 パーツにつき最大 1 個までしか設定できません/),
    ).toBeInTheDocument();
    expect(within(timerADialog).getByRole('button', { name: '保存' })).toBeDisabled();

    fireEvent.click(within(timerADialog).getByRole('combobox', { name: 'コネクト行 3 の種別' }));
    fireEvent.click(
      await screen.findByRole('option', {
        name: CONNECT_TYPES[ConnectType.enable].menuLabel!,
      }),
    );
    fireEvent.click(within(timerADialog).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.get('p-timera')!.cubeType).toBe(CubeType.delay);
    });
    const timerToDelay = useSpaceStore.getState().content.parts.get('p-timera')!;
    expect(timerToDelay).not.toHaveProperty('timerAddSeconds');
    expect(timerToDelay).not.toHaveProperty('timerSubSeconds');
    expect('timerSendSeconds' in timerToDelay).toBe(false);
    const delayRows = sortConnectRows(timerToDelay.connects);
    expect(delayRows).toHaveLength(3);
    expect(delayRows.map((r) => r.type)).toEqual([
      getReceiveOptions(CubeType.delay)[0],
      getSendOptions(CubeType.delay)[0],
      ConnectType.enable,
    ]);
  });

  it('AC5: コネクト追加の提案・空き/直近チャンネル補助・行並び替え・基本状態変更ができ、menuLabel===null を出さない', async () => {
    await openPreviewSession('showcase', 'owner');
    render(<BoardWorkspace />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '全体リセット盤を編集' })).toBeInTheDocument();
    });

    // 全体リセット盤 (buttonOrSwitch, maxSend=2, 既存行1=sendOn CH20) を編集
    fireEvent.click(screen.getByRole('button', { name: '全体リセット盤を編集' }));
    const dialog = await screen.findByRole('dialog', { name: 'パーツを編集' });

    // 廃止した切替種別は選択肢に出ない
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'コネクト行 1 の種別' }));
    expect(screen.queryByRole('option', { name: '動作: 有効/無効切替' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: '動作: オン/オフ切替' })).not.toBeInTheDocument();
    // 選択肢を閉じるため現在の値を選択
    fireEvent.click(screen.getByRole('option', { name: CONNECT_TYPES[ConnectType.sendOn].menuLabel! }));

    // 1) 行追加: 送信数 1 < 2 なので sendOff が提案され、推奨空きチャンネル（showcase の未使用最小 CH 008）が入る
    fireEvent.click(within(dialog).getByRole('button', { name: '行を追加' }));
    expect(within(dialog).getByRole('combobox', { name: 'コネクト行 2 の種別' })).toHaveTextContent(
      CONNECT_TYPES[ConnectType.sendOff].menuLabel!,
    );
    expect(within(dialog).getByLabelText('コネクト行 2 のチャンネル')).toHaveValue(8);

    // 2) 直近のチャンネル（同パーツ既存行の CH 020）をクリックで選べる
    fireEvent.click(within(dialog).getByRole('button', { name: /CH 020/ }));
    expect(within(dialog).getByLabelText('コネクト行 2 のチャンネル')).toHaveValue(20);

    // 推奨空きチャンネルボタンで CH 008 に戻す
    fireEvent.click(within(dialog).getByRole('button', { name: /推奨空き: CH 008/ }));
    expect(within(dialog).getByLabelText('コネクト行 2 のチャンネル')).toHaveValue(8);

    // 3) 上限到達後の行追加は未使用受信（turnOn）が提案される
    fireEvent.click(within(dialog).getByRole('button', { name: '行を追加' }));
    expect(within(dialog).getByRole('combobox', { name: 'コネクト行 3 の種別' })).toHaveTextContent(
      CONNECT_TYPES[ConnectType.turnOn].menuLabel!,
    );

    // 4) 行の順序を変える（行 3 を上へ移動 → 行 2 の位置へ）
    fireEvent.click(within(dialog).getByRole('button', { name: 'コネクト行 3 を上へ移動' }));

    // 5) 基本状態（表示・接触・アクセス・初期無効）を変える
    fireEvent.click(within(dialog).getByRole('switch', { name: 'パーツを表示' }));
    fireEvent.click(within(dialog).getByRole('switch', { name: '接触判定を有効' }));
    fireEvent.click(within(dialog).getByRole('switch', { name: 'アクセス機能を有効' }));
    fireEvent.click(within(dialog).getByRole('switch', { name: '初期「無効」状態にする' }));

    fireEvent.click(within(dialog).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      const updated = useSpaceStore.getState().content.parts.get('p-reset')!;
      expect(Object.keys(updated.connects)).toHaveLength(3);
    });

    const updated = useSpaceStore.getState().content.parts.get('p-reset')!;
    expect(updated.isVisible).toBe(false);
    expect(updated.isTouchable).toBe(false);
    expect(updated.isAccessible).toBe(false);
    expect(updated.isConnectEnabled).toBe(false);
    expect(sortConnectRows(updated.connects).map((r) => [r.type, r.channel])).toEqual([
      [ConnectType.sendOn, 20],
      [ConnectType.turnOn, 8],
      [ConnectType.sendOff, 8],
    ]);
  });

  it('共通/その他は空で始まり、受信動作を使い切ると行を追加できない', async () => {
    await openPreviewSession('showcase', 'owner');
    render(<BoardWorkspace />);

    fireEvent.click(await screen.findByRole('button', { name: '表示切替パーツを編集' }));
    const dialog = await screen.findByRole('dialog', { name: 'パーツを編集' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'コネクト行 1 を削除' }));
    const add = within(dialog).getByRole('button', { name: '行を追加' });
    expect(within(dialog).queryByRole('combobox', { name: /コネクト行/ })).not.toBeInTheDocument();

    for (const type of getReceiveOptions(CubeType.commonOther)) {
      fireEvent.click(add);
      const rows = within(dialog).getAllByRole('combobox', { name: /コネクト行/ });
      expect(rows.at(-1)).toHaveTextContent(CONNECT_TYPES[type].menuLabel!);
    }
    expect(add).toBeDisabled();

    const firstRow = within(dialog).getByRole('combobox', { name: 'コネクト行 1 の種別' });
    fireEvent.click(firstRow);
    expect(screen.queryByText('送信設定')).not.toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option')).toHaveTextContent(CONNECT_TYPES[ConnectType.enable].menuLabel!);
  });

  it('AC6: 編集可で複製・ごみ箱削除・Undo 復元ができ、閲覧専用では追加・編集・複製・削除をすべて止める', async () => {
    await openPreviewSession('showcase', 'owner');
    const { rerender, unmount } = render(<BoardWorkspace />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '全体リセット盤の操作メニュー' })).toBeInTheDocument();
    });

    // 複製
    fireEvent.click(screen.getByRole('button', { name: '全体リセット盤の操作メニュー' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '複製' }));
    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.size).toBe(21);
    });

    // 複製と同名のため、複製元のノードに絞って削除する。
    const originalNode = document.querySelector<HTMLElement>('.react-flow__node[data-id="p-reset"]')!;
    fireEvent.click(within(originalNode).getByRole('button', { name: '全体リセット盤の操作メニュー' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '削除' }));
    expect(await screen.findByText(/ごみ箱へ移動します/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ごみ箱へ移動' }));

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.has('p-reset')).toBe(false);
    });

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.has('p-reset')).toBe(true);
    });

    // 閲覧専用では追加・編集・複製・削除ができない
    await openPreviewSession('showcase', 'viewer');
    rerender(<BoardWorkspace />);

    expect(screen.getByRole('button', { name: 'パーツを追加' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: '全体リセット盤を編集' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '全体リセット盤の操作メニュー' }));
    expect(await screen.findByText('閲覧専用のため編集できません')).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'パーツを編集' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: '複製' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: '削除' })).not.toBeInTheDocument();
    expect(() =>
      useSpaceStore.getState().dispatch({ type: 'deletePart', id: 'p-reset' }),
    ).toThrow('閲覧専用のため編集できません');
    unmount();
  });

  it('App 統合で仮文言ではなく編集ダイアログが開き、?preset=empty の導線も維持される', async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '開始スイッチを編集' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '開始スイッチを編集' }));
    expect(await screen.findByRole('dialog', { name: 'パーツを編集' })).toBeInTheDocument();
    expect(screen.queryByText(/段階5別タスクで実装予定/)).not.toBeInTheDocument();

    // 編集をキャンセルして ?preset=empty 導線と同じ空プリセットへの切替を確認
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));
    fireEvent.click(screen.getByRole('combobox', { name: '確認用回路' }));
    fireEvent.click(await screen.findByRole('option', { name: '空のスペース (0パーツ)' }));
    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.size).toBe(0);
    });
    expect(screen.getByRole('button', { name: 'パーツを追加' })).toBeEnabled();
  });
});
