import { createHash, randomBytes } from 'node:crypto';

export const scopes = ['spaces:read', 'spaces:write'] as const;
export const day = 86_400_000;
const writeScope = `${scopes[0]} ${scopes[1]}` as const;
export type Scope = typeof scopes[0] | typeof writeScope;

export function isScope(value: unknown): value is Scope {
  return value === scopes[0] || value === writeScope;
}
export const accessSeconds = 900;
export const opaque = () => randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest('base64url');
export const isOpaque = (value: string) => /^[A-Za-z0-9_-]{43}$/.test(value);

export class OAuthError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export function parseScope(value: string): Scope {
  const requested = value.split(' ');
  if (!requested.every((scope) => scopes.some((supported) => supported === scope))) {
    throw new OAuthError('invalid_scope');
  }
  return requested.includes('spaces:write') ? writeScope : scopes[0];
}

export interface Client {
  name: string;
  redirects: string[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const loopback = /^(http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]))(?::[0-9]+)?(?=[/?]|$)/;

export function isRedirect(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048 || !/^https?:\/\//.test(value) ||
    /[\s\\#]/.test(value)) return false;
  const uri = URL.parse(value);
  if (!uri || uri.username || uri.password) return false;
  return uri.protocol === 'https:' || loopback.test(value);
}

export function matchesRedirect(registered: string, requested: string) {
  if (registered === requested) return true;
  return loopback.test(registered) && loopback.test(requested) &&
    registered.replace(loopback, '$1') === requested.replace(loopback, '$1');
}

export function parseClient(input: unknown, clientId?: string): Client {
  const error = new OAuthError(clientId ? 'invalid_client' : 'invalid_client_metadata');
  if (!isRecord(input)) throw error;
  const { client_name, redirect_uris, token_endpoint_auth_method, grant_types, response_types } = input;
  if (clientId && (input.client_id !== clientId || typeof client_name !== 'string')) throw error;
  if (token_endpoint_auth_method !== undefined && token_endpoint_auth_method !== 'none') throw error;
  if (grant_types !== undefined && (!Array.isArray(grant_types) ||
    !grant_types.includes('authorization_code') ||
    !grant_types.every((grant) => typeof grant === 'string' &&
      (clientId !== undefined || grant === 'authorization_code' || grant === 'refresh_token')))) throw error;
  if (response_types !== undefined && (!Array.isArray(response_types) ||
    !response_types.includes('code') ||
    !response_types.every((response) => typeof response === 'string' &&
      (clientId !== undefined || response === 'code')))) throw error;
  if (!Array.isArray(redirect_uris) || redirect_uris.length < 1 || redirect_uris.length > 20 ||
    !redirect_uris.every(isRedirect)) {
    throw clientId ? error : new OAuthError('invalid_redirect_uri');
  }
  if (client_name !== undefined && (typeof client_name !== 'string' ||
    !client_name.trim() || client_name.length > 120 || /[\p{Cc}\p{Cf}]/u.test(client_name))) throw error;
  return { name: client_name ?? (clientId ? new URL(clientId).hostname : '名称未設定のクライアント'),
    redirects: redirect_uris };
}

export interface Authorization {
  clientId: string;
  redirectUri: string;
  scope: Scope;
  challenge: string;
  state: string | null;
}

export function parameter(parameters: URLSearchParams, name: string): string | null {
  const values = parameters.getAll(name);
  if (values.length > 1) throw new OAuthError('invalid_request');
  return values[0] ?? null;
}

export function redirectTo(request: Authorization, result: { code: string } | { error: string }) {
  const url = new URL(request.redirectUri);
  for (const name of ['code', 'error', 'error_description', 'state']) url.searchParams.delete(name);
  for (const [key, value] of Object.entries(result)) url.searchParams.set(key, value);
  if (request.state !== null) url.searchParams.set('state', request.state);
  return url.href;
}
