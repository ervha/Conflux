import { describe, expect, it, vi } from 'vitest';
import {
  CONFLUX_FILE_EXTENSION,
  GuestStore,
  MemoryStore,
  SPACE_EXPORT_FORMAT,
  SPACE_EXPORT_VERSION,
  canonical,
  decodeSpaceFile,
  defaultSpaceExportFilename,
  downloadSpaceFile,
  encodeConfluxFile,
  exportSpaceJson,
  importSpaceToGuest,
  openGuestSpace,
  orderedParts,
  parseSpaceExport,
  readFileBytes,
  serializeSpaceExport,
  type SpaceContent,
} from '@/data';
import { ConnectType, CubeType, checkPart, sortConnectRows } from '@/domain';
import { buildPresetSeed } from '@/preview/presets';

function toSpaceContent(preset: 'showcase' | 'dense-300'): { spaceId: string; content: SpaceContent } {
  const seed = buildPresetSeed(preset);
  return {
    spaceId: seed.spaceId,
    content: {
      name: seed.name,
      parts: new Map(seed.parts.map((p) => [p.id, p])),
      memos: seed.memos,
    },
  };
}

function normalizeForSemanticCompare(content: SpaceContent) {
  return {
    name: content.name,
    memos: content.memos,
    parts: orderedParts(content).map((p) => {
      const rest = { ...(p as unknown as Record<string, unknown>) };
      delete rest.id;
      delete rest.spaceId;
      rest.connects = sortConnectRows(p.connects).map((r) => ({
        type: r.type,
        channel: r.channel,
        label: r.label,
        order: r.order,
      }));
      return rest;
    }),
  };
}

describe('io (P15 入出力)', () => {
  it('旧項目だけの JSON を拒否する', async () => {
    const { content } = toSpaceContent('showcase');
    const { space, ...header } = serializeSpaceExport(content);
    const part = { ...space.parts[0], initialDisabled: true };
    Reflect.deleteProperty(part, 'isConnectEnabled');
    const input = JSON.stringify({ ...header, space: { ...space, parts: [part] } });
    const result = await decodeSpaceFile(new TextEncoder().encode(input));
    expect(result.ok).toBe(false);
  });

  it.each([
    ['新項目のみ', { isConnectEnabled: true }, true],
    ['両方あるときは新項目の false を優先', { isConnectEnabled: false, initialDisabled: false }, false],
    ['両方あるときは新項目の true を優先', { isConnectEnabled: true, initialDisabled: true }, true],
  ] as const)('%s の JSON を読み込み、新項目のみを書き出す', async (_, flags, expected) => {
    const { content } = toSpaceContent('showcase');
    const { space, ...header } = serializeSpaceExport(content);
    const [source] = space.parts;
    const legacyCompatible = { ...source, ...flags };
    if (!('isConnectEnabled' in flags)) Reflect.deleteProperty(legacyCompatible, 'isConnectEnabled');

    const input = JSON.stringify({ ...header, space: { ...space, parts: [legacyCompatible] } });
    const result = await decodeSpaceFile(new TextEncoder().encode(input));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const part = result.space.parts[0]!;
    expect(part.isConnectEnabled).toBe(expected);
    const json = exportSpaceJson({ ...content, parts: new Map([[part.id, part]]) });
    expect(json).toContain(`"isConnectEnabled":${expected}`);
    expect(json).not.toContain('initialDisabled');
  });

  it('.conflux で1スペースを書き出して読み込むと、スペース・パーツ・メモ・タグ・固有パラメータが往復し ID が振り直される', async () => {
    const { spaceId: origSpaceId, content } = toSpaceContent('showcase');
    const fixedDate = new Date('2026-11-28T03:00:00.000Z');
    expect(defaultSpaceExportFilename(content.name, CONFLUX_FILE_EXTENSION, fixedDate)).toBe(
      `サンプル回路 (全20種)_2026-11-28${CONFLUX_FILE_EXTENSION}`,
    );

    const payload = serializeSpaceExport(content, fixedDate);
    expect(payload.format).toBe(SPACE_EXPORT_FORMAT);
    expect(payload.version).toBe(SPACE_EXPORT_VERSION);
    expect(payload.space.parts.every((p) => !('id' in p) && !('spaceId' in p))).toBe(true);

    const bytes = await encodeConfluxFile(content, { exportedAt: fixedDate });
    // gzip マジックバイト
    expect(bytes[0]).toBe(0x1f);
    expect(bytes[1]).toBe(0x8b);

    const decoded = await decodeSpaceFile(bytes);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.space.id).not.toBe(origSpaceId);
    expect(decoded.space.id.length).toBeGreaterThanOrEqual(32);

    const origParts = orderedParts(content);
    const origPartIds = new Set(origParts.map((p) => p.id));
    const origRowIds = new Set(origParts.flatMap((p) => Object.keys(p.connects)));

    for (const part of decoded.space.parts) {
      expect(part.spaceId).toBe(decoded.space.id);
      expect(origPartIds.has(part.id)).toBe(false);
      expect(checkPart(part).ok).toBe(true);
      for (const rowId of Object.keys(part.connects)) {
        expect(origRowIds.has(rowId)).toBe(false);
      }
    }

    const restored: SpaceContent = {
      name: decoded.space.name,
      parts: new Map(decoded.space.parts.map((p) => [p.id, p])),
      memos: decoded.space.memos,
    };
    expect(canonical(normalizeForSemanticCompare(restored))).toBe(
      canonical(normalizeForSemanticCompare(content)),
    );
  });

  it('同じ形の素の JSON（UTF-8 BOM 付き含む）を読み込める', async () => {
    const { content } = toSpaceContent('showcase');
    const plainJson = exportSpaceJson(content, { pretty: true });
    expect(plainJson).not.toContain('"preview-showcase"');

    const res1 = await decodeSpaceFile(plainJson);
    expect(res1.ok).toBe(true);

    const bomBytes = new TextEncoder().encode(`\uFEFF${plainJson}`);
    const res2 = await decodeSpaceFile(bomBytes);
    expect(res2.ok).toBe(true);
    if (res1.ok && res2.ok) {
      expect(res1.space.parts).toHaveLength(20);
      expect(res2.space.parts).toHaveLength(20);
      expect(res1.space.memos).toEqual(content.memos);
    }
  });

  it('300パーツ規模でも .conflux 圧縮・展開往復ができる', async () => {
    const { content } = toSpaceContent('dense-300');
    const bytes = await encodeConfluxFile(content);
    const rawJsonBytes = new TextEncoder().encode(exportSpaceJson(content)).byteLength;
    expect(bytes.byteLength).toBeLessThan(rawJsonBytes);

    const decoded = await decodeSpaceFile(bytes);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.space.parts).toHaveLength(300);
    }
  });

  it('末尾欠けや CRC 不一致の .conflux を日本語のエラーで拒否する', async () => {
    const { content } = toSpaceContent('showcase');
    const bytes = await encodeConfluxFile(content);
    const truncated = bytes.slice(0, -8);
    const invalidCrc = bytes.slice();
    invalidCrc[invalidCrc.length - 8] = invalidCrc[invalidCrc.length - 8]! ^ 0xff;

    for (const corrupted of [truncated, invalidCrc]) {
      expect(await decodeSpaceFile(corrupted)).toEqual({
        ok: false,
        errors: ['圧縮ファイルの展開に失敗しました。ファイルが破損している可能性があります。'],
      });
    }
  });

  it('形式や版数、項目の型が不正な場合も日本語で理由を返す', () => {
    const { content } = toSpaceContent('showcase');
    const base = serializeSpaceExport(content);
    expect(parseSpaceExport({ ...base, version: 2 })).toEqual({
      ok: false,
      errors: ['サポートされていないファイル形式またはバージョンです (format=conflux-space, version=2)。'],
    });
    const result = parseSpaceExport({
      ...base,
      space: { ...base.space, name: 123, parts: [{ ...base.space.parts[0], description: 123 }] },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContain('スペース名の形式が不正です。');
      expect(result.errors.some((error) => error.includes('description の形式が不正です。'))).toBe(true);
    }
  });

  it('ファイルの読み込み失敗時にブラウザの例外を表示しない', async () => {
    const file = new File(['data'], 'test.conflux');
    Object.defineProperty(file, 'arrayBuffer', { value: () => Promise.reject(new Error('read failed')) });
    await expect(readFileBytes(file)).rejects.toThrow('ファイルの読み込みに失敗しました。');
  });

  it('読み込みは開いている既存スペースを置き換えず、常に新しいスペースとして追加する', async () => {
    const kv = new MemoryStore();
    const store = new GuestStore(kv);
    await store.load();

    const { spaceId: existingId, content } = toSpaceContent('showcase');
    await store.saveAll({
      id: existingId,
      name: '元のスペース',
      parts: new Map(content.parts),
      memos: { ...content.memos },
      trash: [],
      checks: {},
    });

    const handle = openGuestSpace(store, existingId);
    await handle.ready;

    const bytes = await encodeConfluxFile(content);
    const decoded = await decodeSpaceFile(bytes);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    const newId = await importSpaceToGuest(store, decoded.space);
    expect(newId).not.toBe(existingId);

    // 開いている既存スペースは一切置き換わらない
    expect(handle.state().name).toBe('元のスペース');
    expect(handle.state().parts.size).toBe(20);

    const allSpaces = (await store.load()).spaces;
    expect(allSpaces).toHaveLength(2);
    expect(allSpaces.find((s) => s.id === existingId)?.name).toBe('元のスペース');
    expect(allSpaces.find((s) => s.id === newId)?.parts.size).toBe(20);
    handle.close();
  });

  it('P02 の検証に合わないデータ・不明形式・破損データは取り込まない', async () => {
    const { content } = toSpaceContent('showcase');
    const base = serializeSpaceExport(content);

    // 1. 空スペース名
    const emptyName = parseSpaceExport({ ...base, space: { ...base.space, name: '   ' } });
    expect(emptyName.ok).toBe(false);

    // 2. パーツ名空 (name_required)
    const emptyPartName = parseSpaceExport({
      ...base,
      space: {
        ...base.space,
        parts: [{ ...base.space.parts[0]!, name: ' ' }],
      },
    });
    expect(emptyPartName.ok).toBe(false);

    // 3. 送信上限超過 (send_limit)
    const buttonPart = base.space.parts.find((p) => p.cubeType === CubeType.footSwitch)!;
    const tooManySends = parseSpaceExport({
      ...base,
      space: {
        ...base.space,
        parts: [
          {
            ...buttonPart,
            connects: {
              a: { type: ConnectType.sendOn, channel: 1, label: '', order: 'a' },
              b: { type: ConnectType.sendOff, channel: 2, label: '', order: 'b' },
              c: { type: ConnectType.sendActionInteract, channel: 3, label: '', order: 'c' },
            },
          },
        ],
      },
    });
    expect(tooManySends.ok).toBe(false);

    // 4. 受信種別重複 (receive_duplicate)
    const dupReceive = parseSpaceExport({
      ...base,
      space: {
        ...base.space,
        parts: [
          {
            ...buttonPart,
            connects: {
              a: { type: ConnectType.show, channel: 1, label: '', order: 'a' },
              b: { type: ConnectType.show, channel: 2, label: '', order: 'b' },
            },
          },
        ],
      },
    });
    expect(dupReceive.ok).toBe(false);

    // 5. 範囲外チャンネル・パラメータ・不正タグ・未知キューブ種別
    const invalidChannel = parseSpaceExport({
      ...base,
      space: {
        ...base.space,
        parts: [
          {
            ...buttonPart,
            connects: {
              a: { type: ConnectType.sendOn, channel: 1000, label: '', order: 'a' },
            },
          },
        ],
      },
    });
    expect(invalidChannel.ok).toBe(false);

    const delayPart = base.space.parts.find((p) => p.cubeType === CubeType.delay)!;
    const invalidDelay = parseSpaceExport({
      ...base,
      space: {
        ...base.space,
        parts: [{ ...delayPart, delaySeconds: 999 }],
      },
    });
    expect(invalidDelay.ok).toBe(false);

    const invalidTag = parseSpaceExport({
      ...base,
      space: {
        ...base.space,
        parts: [{ ...buttonPart, tags: { ' 前後空白 ': true } }],
      },
    });
    expect(invalidTag.ok).toBe(false);

    const unknownCube = parseSpaceExport({
      ...base,
      space: {
        ...base.space,
        parts: [{ ...buttonPart, cubeType: 'unknown_cube' }],
      },
    });
    expect(unknownCube.ok).toBe(false);

    // 6. 未知バージョン・未知形式・Flutter 形式・壊れた gzip・壊れた JSON
    expect(parseSpaceExport({ ...base, version: 2 }).ok).toBe(false);
    expect(parseSpaceExport({ ...base, format: 'legacy-connect' }).ok).toBe(false);
    expect(parseSpaceExport({ parts: [], spaceName: 'old' }).ok).toBe(false);
    expect((await decodeSpaceFile('eyJwbGFpbiI6dHJ1ZX0=')).ok).toBe(false);
    expect((await decodeSpaceFile('{invalid')).ok).toBe(false);
    expect((await decodeSpaceFile(new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xff]))).ok).toBe(false);
  });

  it('downloadSpaceFile が .conflux 拡張子でダウンロードリンクをクリックしてクリーンアップする', async () => {
    const { content } = toSpaceContent('showcase');
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:conflux-test');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    let capturedDownload = '';
    const origAppend = document.body.appendChild.bind(document.body);
    const appendSpy = vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
      if (node instanceof HTMLAnchorElement) {
        capturedDownload = node.download;
      }
      return origAppend(node);
    });

    try {
      await downloadSpaceFile(content, CONFLUX_FILE_EXTENSION, { exportedAt: new Date('2026-11-28T03:00:00.000Z') });
      expect(createUrlSpy).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeUrlSpy).toHaveBeenCalledWith('blob:conflux-test');
      expect(capturedDownload).toBe('サンプル回路 (全20種)_2026-11-28.conflux');
    } finally {
      appendSpy.mockRestore();
      clickSpy.mockRestore();
      revokeUrlSpy.mockRestore();
      createUrlSpy.mockRestore();
    }
  });
});
