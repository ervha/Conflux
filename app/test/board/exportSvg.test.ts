import { describe, expect, it } from 'vitest';
import { renderBoardSvg } from '@/board/exportSvg';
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
  it('全 16 種キューブの盤面から有効な SVG を生成し、自己ループは描画してワイヤレスは省略する', () => {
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
});
