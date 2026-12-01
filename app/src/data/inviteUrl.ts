import type { InviteInfo } from './model';

export const DEFAULT_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function normalizeBasePath(basePath: string): string {
  const trimmed = basePath.replace(/\/+$/, '');
  if (trimmed === '' || trimmed === '/') return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** 配置先（ルート '/' または任意のサブパス）から招待 URL を組み立てる（評価ドキュメント P14・#21）。 */
export function buildInviteUrl(
  origin: string,
  basePath: string,
  invite: Pick<InviteInfo, 'spaceId' | 'token' | 'role'>,
): string {
  const base = normalizeBasePath(basePath);
  const url = new URL(`${origin.replace(/\/+$/, '')}${base}/invite`);
  url.searchParams.set('space', invite.spaceId);
  url.searchParams.set('token', invite.token);
  url.searchParams.set('role', invite.role);
  return url.toString();
}

export function parseInviteUrl(
  rawUrl: string,
  basePath = '/',
): Pick<InviteInfo, 'spaceId' | 'token' | 'role'> | null {
  try {
    const url = new URL(rawUrl, 'http://localhost');
    const expectedPath = `${normalizeBasePath(basePath)}/invite`;
    if (url.pathname !== expectedPath) return null;
    const spaceId = url.searchParams.get('space');
    const token = url.searchParams.get('token');
    const role = url.searchParams.get('role');
    if (!spaceId || !token || (role !== 'editor' && role !== 'viewer')) return null;
    return { spaceId, token, role };
  } catch {
    return null;
  }
}
