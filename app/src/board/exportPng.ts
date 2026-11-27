// renderBoardSvg が組み立てた SVG を PNG に変換してダウンロードする（評価ドキュメント P06）。
import type { Part } from '@/domain';
import { renderBoardSvg, type RenderBoardSvgOptions } from './exportSvg';

export interface ExportBoardPngOptions extends RenderBoardSvgOptions {
  readonly filename?: string;
}

export async function svgToPngBlob(svgMarkup: string): Promise<Blob> {
  const parserMatch = /viewBox="0 0 (\d+) (\d+)"/.exec(svgMarkup);
  const width = parserMatch ? Number(parserMatch[1]) : 800;
  const height = parserMatch ? Number(parserMatch[2]) : 600;

  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('SVG 画像の読み込みに失敗しました。'));
      image.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D キャンバスの初期化に失敗しました。');
    ctx.drawImage(img, 0, 0, width, height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG データの生成に失敗しました。'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export async function exportBoardPng(parts: readonly Part[], options: ExportBoardPngOptions = {}): Promise<void> {
  if (parts.length === 0) {
    throw new Error('エクスポートするパーツがありません。');
  }
  const svg = renderBoardSvg(parts, options);
  const pngBlob = await svgToPngBlob(svg);
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = options.filename ?? `Connect_Diagram_${dateStr}.png`;

  const pngUrl = URL.createObjectURL(pngBlob);
  try {
    const anchor = document.createElement('a');
    anchor.href = pngUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(pngUrl);
  }
}
