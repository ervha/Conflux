// 盤面データから SVG を組み立てる（評価ドキュメント P06: DOM に頼らずデータから生成し、画面外が欠けないようにする）。
import {
  formatChannel,
  getConnectShortLabel,
  getCubeLabel,
  isSendType,
  sortConnectRows,
  type Part,
} from '@/domain';
import { sortParts } from '@/engine';
import {
  GRID_SIZE,
  LEFT_ANCHOR_X,
  RIGHT_ANCHOR_X,
  anchorY,
  channelUsage,
  deriveWires,
  nodeHeight,
  wireGeometry,
  wirePath,
  wirelessChannels,
} from '@/layout';
import { NODE } from '@/theme/dimensions';
import { channelBadgeBackgroundColor, channelBadgeTextColor, channelColor } from './channelColors';
import { formatCubeParamBadges } from './cubeMeta';

export interface RenderBoardSvgOptions {
  readonly orthogonal?: boolean;
  readonly theme?: 'light' | 'dark';
}

export interface ExportBoardSvgOptions extends RenderBoardSvgOptions {
  readonly filename?: string;
}

export function defaultDiagramFilename(ext: 'svg' | 'png', date = new Date()): string {
  const dateStr = date.toISOString().slice(0, 10);
  return `Conflux_Diagram_${dateStr}.${ext}`;
}

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function truncateText(text: string, maxChars: number): string {
  const chars = [...text];
  if (chars.length <= maxChars) return text;
  return `${chars.slice(0, maxChars - 1).join('')}…`;
}

interface SvgPalette {
  readonly canvasBg: string;
  readonly gridLine: string;
  readonly nodeBg: string;
  readonly nodeDisabledBg: string;
  readonly nodeBorder: string;
  readonly divider: string;
  readonly rowBg: string;
  readonly rowBorder: string;
  readonly textMain: string;
  readonly textSub: string;
  readonly badgeBg: string;
  readonly badgeText: string;
  readonly dangerBg: string;
  readonly dotMuted: string;
}

const LIGHT_PALETTE: SvgPalette = {
  canvasBg: '#f1f4f8',
  gridLine: '#dfe4ec',
  nodeBg: '#ffffff',
  nodeDisabledBg: '#e8ecf1',
  nodeBorder: '#c2cad6',
  divider: '#e2e8f0',
  rowBg: '#f6f8fa',
  rowBorder: '#dde3ec',
  textMain: '#0f172a',
  textSub: '#475569',
  badgeBg: '#e2e8f0',
  badgeText: '#1e293b',
  dangerBg: '#dc2626',
  dotMuted: '#cbd5e1',
};

const DARK_PALETTE: SvgPalette = {
  canvasBg: '#11141a',
  gridLine: '#1f242e',
  nodeBg: '#1b1f27',
  nodeDisabledBg: '#151820',
  nodeBorder: '#353b48',
  divider: '#2c323f',
  rowBg: '#141820',
  rowBorder: '#2a303c',
  textMain: '#f8fafc',
  textSub: '#94a3b8',
  badgeBg: '#272d38',
  badgeText: '#e2e8f0',
  dangerBg: '#dc2626',
  dotMuted: '#475569',
};

function partStatusLabels(part: Part): string[] {
  const labels: string[] = [];
  if (part.cubeType === 'counter') labels.push(`目標 ${part.targetCount}回`);
  if (part.cubeType === 'delay') labels.push(`遅延 ${part.delaySeconds}s`);
  if (part.cubeType === 'timer_a') labels.push(`送信まで ${part.timerSendSeconds}s`);
  if (part.cubeType === 'timer_b') labels.push(`初期値 ${part.timerInitialSeconds}s`);
  for (const b of formatCubeParamBadges(part)) labels.push(b.text);
  if (!part.isConnectEnabled) labels.push('初期無効');
  if (!part.isVisible) labels.push('非表示');
  if (!part.isTouchable) labels.push('接触OFF');
  if (!part.isAccessible) labels.push('操作OFF');
  return labels;
}

/** パーツ一覧から盤面全体の SVG 文字列を生成する。DOM の可視範囲に依存しない。 */
export function renderBoardSvg(inputParts: readonly Part[], options: RenderBoardSvgOptions = {}): string {
  const orthogonal = options.orthogonal ?? false;
  const theme = options.theme ?? 'light';
  const pal = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
  const parts = sortParts(inputParts);

  if (parts.length === 0) {
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">`,
      `<rect width="800" height="600" fill="${pal.canvasBg}"/>`,
      `<text x="400" y="300" text-anchor="middle" fill="${pal.textSub}" font-family="sans-serif" font-size="14">パーツがありません</text>`,
      `</svg>`,
    ].join('');
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of parts) {
    const h = nodeHeight(p);
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x + NODE.width > maxX) maxX = p.x + NODE.width;
    if (p.y + h > maxY) maxY = p.y + h;
  }

  const padding = 120;
  const width = Math.min(16000, Math.max(800, Math.ceil(maxX - minX + padding * 2)));
  const height = Math.min(16000, Math.max(600, Math.ceil(maxY - minY + padding * 2)));
  const offsetX = padding - minX;
  const offsetY = padding - minY;

  const partMap = new Map(parts.map((p) => [p.id, p]));
  const wires = deriveWires(parts, null);
  const wireless = wirelessChannels(parts);
  const usage = channelUsage(parts);

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
  );
  out.push(
    `<defs><pattern id="grid" width="${GRID_SIZE}" height="${GRID_SIZE}" patternUnits="userSpaceOnUse">`,
    `<path d="M ${GRID_SIZE} 0 L 0 0 0 ${GRID_SIZE}" fill="none" stroke="${pal.gridLine}" stroke-width="0.8"/>`,
    `</pattern></defs>`,
  );
  out.push(`<rect width="${width}" height="${height}" fill="${pal.canvasBg}"/>`);
  out.push(`<rect width="${width}" height="${height}" fill="url(#grid)"/>`);

  out.push(`<g transform="translate(${offsetX}, ${offsetY})">`);

  // 1. 配線をノードの背面へ描く（wiring.ts と同じ幾何計算）
  out.push('<g class="svg-wires">');
  for (const w of wires) {
    const sender = partMap.get(w.sourceId);
    const receiver = partMap.get(w.targetId);
    if (!sender || !receiver) continue;
    const geom = wireGeometry(sender, { x: sender.x, y: sender.y }, w.sendIndex, receiver, { x: receiver.x, y: receiver.y }, w.recvIndex);
    const d = wirePath(geom, orthogonal);
    const color = channelColor(w.channel);
    out.push(
      `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.9"/>`,
      `<circle cx="${geom.from.x}" cy="${geom.from.y}" r="3.8" fill="${color}"/>`,
      `<circle cx="${geom.to.x}" cy="${geom.to.y}" r="3.8" fill="${color}"/>`,
    );
  }
  out.push('</g>');

  // 2. ノードカード
  const fontSans = "'IBM Plex Sans JP', 'Noto Sans JP', 'Noto Sans CJK JP', sans-serif";
  const fontMono = "'JetBrains Mono', 'Noto Mono', monospace";
  out.push('<g class="svg-nodes">');
  for (const p of parts) {
    const h = nodeHeight(p);
    const cardBg = !p.isConnectEnabled ? pal.nodeDisabledBg : pal.nodeBg;
    const strokeDash = !p.isConnectEnabled ? ' stroke-dasharray="4 3"' : '';
    out.push(`<g transform="translate(${p.x}, ${p.y})">`);
    out.push(
      `<rect x="0.5" y="0.5" width="${NODE.width - 1}" height="${h - 1}" rx="10" fill="${cardBg}" stroke="${pal.nodeBorder}" stroke-width="1"${strokeDash}/>`,
    );

    let y = NODE.cardPadding;
    const badges = partStatusLabels(p);
    if (badges.length > 0) {
      let bx = NODE.cardPadding;
      for (const b of badges.slice(0, 3)) {
        const bw = Math.min(110, b.length * 8 + 12);
        if (bx + bw > NODE.width - NODE.cardPadding) break;
        out.push(
          `<rect x="${bx}" y="${y + 2}" width="${bw}" height="18" rx="4" fill="${pal.badgeBg}"/>`,
          `<text x="${bx + 6}" y="${y + 14.5}" fill="${pal.badgeText}" font-family="${fontSans}" font-size="10" font-weight="600">${escapeXml(truncateText(b, 12))}</text>`,
        );
        bx += bw + 4;
      }
    }
    y += NODE.badgesHeight + NODE.badgesMargin;

    out.push(
      `<text x="${NODE.cardPadding}" y="${y + 18}" fill="${pal.textMain}" font-family="${fontSans}" font-size="14" font-weight="600">${escapeXml(truncateText(p.name, 20))}</text>`,
    );
    y += NODE.titleHeight + NODE.barMarginTop;

    out.push(`<line x1="${NODE.cardPadding}" y1="${y + 1}" x2="${NODE.width - NODE.cardPadding}" y2="${y + 1}" stroke="${pal.divider}" stroke-width="1"/>`);
    y += NODE.barHeight + NODE.barMarginBottom;

    const tags = Object.keys(p.tags).sort();
    const subLeft = truncateText(getCubeLabel(p.cubeType), 18);
    const subRight = tags.length > 0 ? truncateText(tags.join(', '), 12) : '';
    out.push(
      `<text x="${NODE.cardPadding}" y="${y + 12}" fill="${pal.textSub}" font-family="${fontSans}" font-size="11">${escapeXml(subLeft)}</text>`,
    );
    if (subRight !== '') {
      out.push(
        `<text x="${NODE.width - NODE.cardPadding}" y="${y + 12}" text-anchor="end" fill="${pal.textSub}" font-family="${fontSans}" font-size="10.5">${escapeXml(subRight)}</text>`,
      );
    }
    y += NODE.subInfoHeight + NODE.subInfoMargin;

    const rows = sortConnectRows(p.connects);
    if (rows.length === 0) {
      out.push(
        `<rect x="${NODE.cardPadding}" y="${y}" width="${NODE.width - NODE.cardPadding * 2}" height="${NODE.rowHeight}" rx="6" fill="${pal.rowBg}" stroke="${pal.rowBorder}" stroke-width="1"/>`,
        `<text x="${NODE.width / 2}" y="${y + 25}" text-anchor="middle" fill="${pal.textSub}" font-family="${fontSans}" font-size="11">コネクト未設定</text>`,
      );
      y += NODE.rowHeight;
    } else {
      rows.forEach((row, idx) => {
        const send = isSendType(row.type);
        const unconnected = !(send ? usage.received : usage.sent).has(row.channel);
        const chColor = unconnected ? pal.dangerBg : channelColor(row.channel);
        const chipBg = channelBadgeBackgroundColor(chColor);
        const chInk = channelBadgeTextColor(chipBg);
        const isWireless = wireless.has(row.channel);
        const rowY = y + idx * (NODE.rowHeight + NODE.rowMargin);
        const dotY = anchorY(idx);

        out.push(
          `<rect x="${NODE.cardPadding}" y="${rowY}" width="${NODE.width - NODE.cardPadding * 2}" height="${NODE.rowHeight}" rx="6" fill="${pal.rowBg}" stroke="${pal.rowBorder}" stroke-width="1"/>`,
        );
        out.push(
          `<circle cx="${LEFT_ANCHOR_X}" cy="${dotY}" r="${NODE.anchorDiameter / 2}" fill="${!send ? chColor : pal.dotMuted}"/>`,
          `<circle cx="${RIGHT_ANCHOR_X}" cy="${dotY}" r="${NODE.anchorDiameter / 2}" fill="${send ? chColor : pal.dotMuted}"/>`,
        );

        const chipX = NODE.cardPadding + NODE.rowPaddingX + NODE.anchorDiameter + 6;
        const chipText = `${send ? '↑' : '↓'} CH ${formatChannel(row.channel)}${isWireless ? ' 無線' : ''}`;
        const chipW = isWireless ? 84 : 62;
        out.push(
          `<rect x="${chipX}" y="${rowY + 10}" width="${chipW}" height="22" rx="4" fill="${chipBg}"/>`,
          `<text x="${chipX + 6}" y="${rowY + 24.5}" fill="${chInk}" font-family="${fontMono}" font-size="10.5" font-weight="600">${escapeXml(chipText)}</text>`,
        );

        const actionX = chipX + chipW + 6;
        const actionText = row.label.trim() !== '' ? `[${getConnectShortLabel(row.type)}] ${row.label.trim()}` : `[${getConnectShortLabel(row.type)}]`;
        const maxActionChars = isWireless ? 12 : 16;
        out.push(
          `<text x="${actionX}" y="${rowY + 24.5}" fill="${pal.textMain}" font-family="${fontSans}" font-size="11" font-weight="500">${escapeXml(truncateText(actionText, maxActionChars))}</text>`,
        );
      });
      y += rows.length * NODE.rowHeight + (rows.length - 1) * NODE.rowMargin;
    }

    if (p.description.trim() !== '') {
      y += NODE.descMargin;
      out.push(
        `<text x="${NODE.cardPadding}" y="${y + 13}" fill="${pal.textSub}" font-family="${fontSans}" font-size="10.5">${escapeXml(truncateText(p.description.trim(), 28))}</text>`,
      );
    }

    out.push('</g>');
  }
  out.push('</g>');

  out.push('</g></svg>');
  return out.join('');
}

/** パーツ一覧から SVG を組み立ててブラウザでダウンロードする。 */
export function exportBoardSvg(parts: readonly Part[], options: ExportBoardSvgOptions = {}): void {
  if (parts.length === 0) {
    throw new Error('エクスポートするパーツがありません。');
  }
  const svg = renderBoardSvg(parts, options);
  const filename = options.filename ?? defaultDiagramFilename('svg');
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const anchor = document.createElement('a');
    anchor.href = svgUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
