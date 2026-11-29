import { describe, expect, it, vi } from 'vitest';
import { exportBoardPng } from '@/board/exportPng';
import { defaultDiagramFilename, exportBoardSvg, renderBoardSvg } from '@/board/exportSvg';
import { ConnectType, CubeType, createPart, type Part } from '@/domain';
import { buildPresetSeed } from '@/preview/presets';

function makeXmlSpecialPart(): Part {
  const base = createPart({
    id: 'xml-1',
    spaceId: 's',
    name: '<Test & "Quoted">',
    cubeType: CubeType.commonOther,
    order: 'a',
    x: 0,
    y: 0,
  });
  return {
    ...base,
    description: "line & <tag> 'quote'",
    connects: {
      r0: { type: ConnectType.send, channel: 9, label: 'A&B', order: 'a' },
      r1: { type: ConnectType.receive, channel: 9, label: 'C<D', order: 'b' },
    },
  };
}

describe('exportSvg', () => {
  it('全 19 種キューブの盤面から有効な SVG を生成し、自己ループは描画してワイヤレスは省略する', () => {
    const seed = buildPresetSeed('showcase');
    const svg = renderBoardSvg(seed.parts, { orthogonal: false, theme: 'light' });
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(svg).toContain('開始スイッチ');
    expect(svg).toContain('自己ループ中継');
    expect(svg).toContain('調査アクションエリア');
    expect(svg).toContain('CH 020 無線');
  });

  it('空配列でもプレースホルダー SVG を返し、絵文字を含まない', () => {
    const emptySvg = renderBoardSvg([], { theme: 'dark' });
    expect(emptySvg).toContain('パーツがありません');
    const seed = buildPresetSeed('showcase');
    const fullSvg = renderBoardSvg(seed.parts, { orthogonal: true, theme: 'dark' });
    expect(fullSvg).toContain(' L ');
    expect(/[\u{1F300}-\u{1FAFF}]/u.test(fullSvg)).toBe(false);
  });

  it('パーツ名・ラベル・説明文の XML 特殊文字をエスケープし、自己ループ線数を検証する', () => {
    const svg = renderBoardSvg([makeXmlSpecialPart()], { orthogonal: false, theme: 'light' });
    expect(svg).toContain('&lt;Test &amp; &quot;Quoted&quot;&gt;');
    expect(svg).toContain('&apos;quote&apos;');
    // 配線 <path> は class="svg-wires" 内の 1 本だけ（パターン <defs> の <path> を除く）
    const wiresBlock = svg.split('<g class="svg-wires">')[1]?.split('</g>')[0] ?? '';
    expect((wiresBlock.match(/<path /g) ?? [])).toHaveLength(1);
  });

  it('defaultDiagramFilename と exportBoardSvg / exportBoardPng が Conflux_Diagram_日付 で保存する', async () => {
    const fixed = new Date('2026-11-28T03:00:00.000Z');
    expect(defaultDiagramFilename('svg', fixed)).toBe('Conflux_Diagram_2026-11-28.svg');
    expect(defaultDiagramFilename('png', fixed)).toBe('Conflux_Diagram_2026-11-28.png');

    expect(() => exportBoardSvg([])).toThrow('エクスポートするパーツがありません');

    const seed = buildPresetSeed('showcase');
    let capturedBlob: Blob | null = null;
    let capturedDownload = '';
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      capturedBlob = obj as Blob;
      return 'blob:diagram-test';
    });
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const origAppend = document.body.appendChild.bind(document.body);
    const appendSpy = vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
      if (node instanceof HTMLAnchorElement) {
        capturedDownload = node.download;
      }
      return origAppend(node);
    });

    try {
      exportBoardSvg(seed.parts, { orthogonal: false, theme: 'light' });
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(capturedDownload).toMatch(/^Conflux_Diagram_\d{4}-\d{2}-\d{2}\.svg$/);
      expect(capturedBlob).not.toBeNull();
      const svgText = await capturedBlob!.text();
      expect(svgText).toBe(renderBoardSvg(seed.parts, { orthogonal: false, theme: 'light' }));

      // PNG 書き出しのファイル名も Conflux_Diagram_日付.png を用いる
      const OrigImage = globalThis.Image;
      const origGetContext = HTMLCanvasElement.prototype.getContext;
      const origToBlob = HTMLCanvasElement.prototype.toBlob;
      class MockImage {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_val: string) {
          queueMicrotask(() => this.onload?.());
        }
      }
      globalThis.Image = MockImage as unknown as typeof Image;
      HTMLCanvasElement.prototype.getContext = (() => ({
        drawImage: () => undefined,
      })) as unknown as typeof origGetContext;
      HTMLCanvasElement.prototype.toBlob = ((cb: BlobCallback) => {
        cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
      }) as typeof origToBlob;

      try {
        await exportBoardPng(seed.parts, { orthogonal: false, theme: 'light' });
        expect(capturedDownload).toMatch(/^Conflux_Diagram_\d{4}-\d{2}-\d{2}\.png$/);
      } finally {
        globalThis.Image = OrigImage;
        HTMLCanvasElement.prototype.getContext = origGetContext;
        HTMLCanvasElement.prototype.toBlob = origToBlob;
      }
    } finally {
      appendSpy.mockRestore();
      clickSpy.mockRestore();
      revokeUrlSpy.mockRestore();
      createUrlSpy.mockRestore();
    }
  });
});
