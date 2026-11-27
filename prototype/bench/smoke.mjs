// デモ盤面を実際のブラウザで操作して確認し、画面を保存する。
//   node bench/smoke.mjs <画像の出力先ディレクトリ>
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE_URL, launchChrome, startPreview } from './chrome.mjs';

const outDir = process.argv[2] ?? '.';
const stopPreview = await startPreview();
const chrome = await launchChrome().catch((error) => {
  stopPreview();
  throw error;
});
try {
  const page = await chrome.openPage(BASE_URL);
  await page.waitFor("document.querySelectorAll('.react-flow__edge .wire').length > 0");
  const shot = async (name) => {
    await page.evaluate('new Promise((r) => setTimeout(r, 400))');
    const { data } = await page.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const state = () =>
    page.evaluate(`(() => {
      const kinds = {};
      for (const w of document.querySelectorAll('.react-flow__edge .wire')) kinds[w.dataset.kind] = (kinds[w.dataset.kind] ?? 0) + 1;
      return {
        nodes: document.querySelectorAll('.react-flow__node').length,
        wires: kinds,
        dimmedNodes: document.querySelectorAll('.part.dimmed').length,
        redChips: [...document.querySelectorAll('.row .chip')].filter((c) => c.style.background.includes('239, 68, 68')).length,
        logs: document.querySelectorAll('.logs li').length,
      };
    })()`);

  /** 要素の中心を、実際のマウス操作として押す・ドラッグする */
  const center = (expression) =>
    page.evaluate(`(() => { const r = (${expression}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const mouse = (type, x, y, buttons = 1) =>
    page.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
  const click = async (expression) => {
    const p = await center(expression);
    await mouse('mousePressed', p.x, p.y);
    await mouse('mouseReleased', p.x, p.y, 0);
  };
  const drag = async (expression, dx, dy) => {
    const p = await center(expression);
    await mouse('mousePressed', p.x, p.y);
    for (let i = 1; i <= 10; i++) await mouse('mouseMoved', p.x + (dx * i) / 10, p.y + (dy * i) / 10);
    await mouse('mouseReleased', p.x + dx, p.y + dy, 0);
    await page.evaluate('new Promise((r) => setTimeout(r, 200))');
  };
  const node = (id) => `document.querySelector('.react-flow__node[data-id="${id}"]')`;
  const transform = (id) => page.evaluate(`${node(id)}.style.transform`);
  const button = (text) => `[...document.querySelectorAll('.toolbar button')].find((b) => b.textContent === '${text}')`;
  const checkbox = (text) => `[...document.querySelectorAll('.toolbar label')].find((l) => l.textContent === '${text}').querySelector('input')`;

  console.log('初期表示', JSON.stringify(await state()));
  await shot('01-initial');

  // ワイヤレス CH 020 の行を押すと線が出て、無関係なノードが薄くなる
  await click(`${node('reset')}.querySelector('.row')`);
  console.log('CH020 フォーカス', JSON.stringify(await state()));
  await shot('02-focus-wireless');
  await click(button('CH 20 の強調を解除'));

  await click(checkbox('直角配線'));
  console.log('直角配線', await page.evaluate("[...document.querySelectorAll('.wire path')].map((p) => p.getAttribute('d')).filter((d) => d.includes(' L ')).length"), '本が折れ線');
  await shot('03-orthogonal');
  await click(checkbox('直角配線'));

  // 実際のマウスドラッグ: 吸着なし → 自由座標、吸着あり → 離したときに 40 の倍数
  const before = await transform('button');
  await drag(`${node('button')}.querySelector('.sub')`, 33, 17);
  const free = await transform('button');
  await click(checkbox('40px吸着'));
  await drag(`${node('button')}.querySelector('.sub')`, -27, -31);
  console.log('ドラッグ', { before, free, snapped: await transform('button') });

  // 左右の入れ替わり: 下の段のノードを左へ大きく動かすと、端子の側が変わる
  const kindsBefore = (await state()).wires;
  await drag(`${node('delay')}.querySelector('.sub')`, -420, 0);
  console.log('移動で線の種類が変化', JSON.stringify(kindsBefore), '->', JSON.stringify((await state()).wires));
  await shot('04-after-drag');

  await click(button('シミュレーション開始'));
  await click(`${node('button')}.querySelector('.row')`);
  await page.evaluate('new Promise((r) => setTimeout(r, 100))');
  console.log('送信テスト', JSON.stringify(await state()));
  console.log(await page.evaluate("[...document.querySelectorAll('.logs li')].reverse().slice(0, 8).map((l) => l.textContent).join('\\n')"));
  await shot('05-simulating');

  console.log('コンソールの警告・エラー:', page.messages.length ? page.messages : 'なし');
  await page.close();
} finally {
  await chrome.close();
  stopPreview();
}
