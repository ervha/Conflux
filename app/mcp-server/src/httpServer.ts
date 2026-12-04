import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { z } from 'zod';
import packageInfo from '../../package.json';
import { getAuth, type UserRecord } from 'firebase-admin/auth';
import type { App } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createConfirmationGate } from '@/mcp/confirmation';
import { getGuidePrompt, guidePrompts, mcpInstructions } from '@/mcp/guide';
import { capabilities, createCore, RequestError, type Access } from '@/mcp/core';
import { createFirestoreSpaceStore } from './firestoreSpaceStore.ts';
import { createFirebaseOAuth } from './oauth/index.ts';
import type { FirebaseWebConfig } from './oauth/consent.ts';
import { createOAuthStore } from './oauth/store.ts';
import { isRecord, scopes } from './oauth/protocol.ts';
import { createConfirmationStore } from './confirmationStore.ts';
import { createConfirmationHttp } from './confirmationHttp.ts';
import { clientIp, createRuntime, estimateToolCost, slidingWindow } from './runtime.ts';
import { auditSpaceId, createAudit } from './audit.ts';

const versions = ['2025-11-25', '2025-06-18'];
const requestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.unknown().optional(),
});
const initialization = z.object({
  protocolVersion: z.string(),
  clientInfo: z.object({ name: z.string(), version: z.string() }),
  capabilities: z.record(z.string(), z.unknown()),
});
const oauthCosts = new Map([
  ['/register', { reads: 0, writes: 1 }],
  ['/clients', { reads: 0, writes: 0 }],
  ['/clients/manage', { reads: 5, writes: 1 }],
  ['/authorize', { reads: 1, writes: 1 }],
  ['/authorize/approve', { reads: 1, writes: 1 }],
  ['/token', { reads: 6, writes: 4 }],
  ['/revoke', { reads: 2, writes: 1 }],
]);
const normalBodyLimit = 256 * 1024;
const importBodyLimit = 5 * 1024 * 1024;

interface Options {
  app: App;
  issuer: string;
  firebase: FirebaseWebConfig;
  inviteOrigin: string;
  allowedOrigins?: readonly string[];
  trustedProxyHops?: number;
  env?: NodeJS.ProcessEnv;
}

class HttpError extends Error {
  constructor(status: number, code: string, headers?: HeadersInit) {
    super(code);
    this.status = status;
    this.headers = headers;
  }
  readonly status: number;
  readonly headers?: HeadersInit;
}

function rpcError(id: string | number | null, code: number, message: string, status = 200) {
  return Response.json({ jsonrpc: '2.0', id, error: { code, message } }, { status });
}

function denied(status: number, error: string, headers?: HeadersInit) {
  return Response.json({ error }, { status, headers });
}

function acceptJson(value: string | null) {
  if (!value) return true;
  let specificity = -1;
  let quality = 0;
  for (const entry of value.toLowerCase().split(',')) {
    const [mime, ...params] = entry.split(';').map((part) => part.trim());
    const rank = mime === 'application/json' ? 2 : mime === 'application/*' ? 1 : mime === '*/*' ? 0 : -1;
    if (rank < 0 || rank < specificity) continue;
    const q = Number(params.find((param) => param.startsWith('q='))?.slice(2) ?? '1');
    quality = rank === specificity ? Math.max(quality, q) : q;
    specificity = rank;
  }
  return quality > 0;
}

async function readBody(req: IncomingMessage, limit: number) {
  const length = Number(req.headers['content-length'] ?? 0);
  if (length > limit) throw new HttpError(413, 'payload_too_large');
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part);
    bytes += chunk.length;
    if (bytes > limit) throw new HttpError(413, 'payload_too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

async function writeResponse(res: ServerResponse, response: Response, origin: string | null) {
  const headers = Object.fromEntries(response.headers);
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Expose-Headers'] = 'WWW-Authenticate, Retry-After, MCP-Protocol-Version';
  }
  headers.Vary = 'Origin';
  headers['cache-control'] ??= 'no-store';
  headers['x-content-type-options'] ??= 'nosniff';
  if (response.status === 413) headers.Connection = 'close';
  const body = response.body ? Buffer.from(await response.arrayBuffer()) : undefined;
  res.writeHead(response.status, headers);
  res.end(body);
}

function authState(user: UserRecord): NonNullable<Access['auth']> {
  if (user.providerData.some((provider) => provider.providerId === 'google.com')) {
    return { kind: 'google', uid: user.uid, email: null, displayName: null };
  }
  return { kind: 'email', uid: user.uid, email: null, emailVerified: user.emailVerified };
}

export function createMcpHttpServer({ app, issuer, firebase, inviteOrigin, allowedOrigins = [],
  trustedProxyHops = 0, env = process.env }: Options) {
  const auth = getAuth(app);
  const db = getFirestore(app);
  const oauth = createFirebaseOAuth({ app, issuer, firebase, env });
  const oauthStore = createOAuthStore(db);
  const gate = createConfirmationGate({ store: createConfirmationStore(db), confirmBaseUrl: issuer + '/confirm' });
  const confirm = createConfirmationHttp({ auth, firebase, issuer, gate, isRevoked: oauthStore.isUserRevoked });
  const runtime = createRuntime(db, env.MCP_MODE);
  const audit = createAudit(db);
  const allow = slidingWindow();
  let simulations = 0;
  let imports = 0;
  const origins = new Set([issuer, ...allowedOrigins]);
  const resourceMetadata = `resource_metadata="${issuer}/.well-known/oauth-protected-resource/mcp"`;
  const unauthorized = () => denied(401, 'unauthorized', { 'WWW-Authenticate': 'Bearer ' + resourceMetadata });
  const stopped = () => denied(503, 'mcp_unavailable');
  const limited = () => denied(429, 'rate_limit_exceeded', { 'Retry-After': '60' });

  async function mcp(req: IncomingMessage, headers: Headers, writable: boolean) {
    if (req.method !== 'POST') return denied(405, 'method_not_allowed', { Allow: 'POST' });
    const protocol = headers.get('mcp-protocol-version');
    if (protocol && !versions.includes(protocol)) return denied(400, 'unsupported_protocol_version');
    if (headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return denied(415, 'unsupported_media_type');
    }
    if (!acceptJson(headers.get('accept'))) return denied(406, 'not_acceptable');

    const token = /^Bearer ([^\s]+)$/i.exec(headers.get('authorization') ?? '')?.[1];
    if (!token) return unauthorized();
    const claims = await oauth.verifyAccessToken(token, async () => {
      if (await runtime.reserve({ reads: 3, writes: 0 }) !== 'allowed') throw new HttpError(503, 'mcp_unavailable');
    });
    if (!claims) return unauthorized();
    if (!allow('uid:' + claims.uid, 120)) return limited();
    const user = await auth.getUser(claims.uid).catch((error: unknown) => {
      if (isRecord(error) && error.code === 'auth/user-not-found') return null;
      throw error;
    });
    if (!user || user.disabled) return unauthorized();
    const validSince = Date.parse(user.tokensValidAfterTime ?? '');
    if (Number.isFinite(validSince) && claims.authTime * 1000 < validSince) return unauthorized();

    if (imports >= 2) return denied(503, 'server_busy');
    imports++;
    let raw: unknown;
    let bytes: number;
    try {
      const body = await readBody(req, importBodyLimit);
      bytes = body.length;
      try {
        raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
      } catch {
        return bytes > normalBodyLimit ? denied(413, 'payload_too_large') : rpcError(null, -32700, 'Parse error', 400);
      }
    } finally {
      imports--;
    }
    const parsed = requestSchema.safeParse(raw);
    const call = parsed.success && parsed.data.method === 'tools/call' && isRecord(parsed.data.params) ? parsed.data.params : null;
    if (bytes > normalBodyLimit && call?.name !== 'import_space') return denied(413, 'payload_too_large');
    if (!parsed.success) return rpcError(null, -32600, 'Invalid request', 400);
    const { id, method, params } = parsed.data;
    if (id === undefined) return new Response(null, { status: 202 });
    try {
      let result: unknown;
      if (method === 'initialize') {
        const init = initialization.safeParse(params);
        if (!init.success) return rpcError(id, -32602, 'Invalid initialization');
        const protocolVersion = versions.includes(init.data.protocolVersion) ? init.data.protocolVersion : versions[0];
        result = {
          protocolVersion,
          capabilities: { ...capabilities, prompts: {} },
          serverInfo: { name: 'conflux', version: packageInfo.version },
          instructions: mcpInstructions,
        };
      } else if (method === 'ping') {
        result = {};
      } else if (method === 'prompts/list') {
        result = guidePrompts;
      } else if (method === 'prompts/get') {
        const promptRequest = z.object({ name: z.string() }).safeParse(params);
        if (!promptRequest.success) return rpcError(id, -32602, 'Invalid params');
        result = getGuidePrompt(promptRequest.data.name);
        if (!result) return rpcError(id, -32602, 'Unknown prompt');
      } else {
        const canWrite = writable && claims.scope !== scopes[0];
        const identity = authState(user);
        const access: Access = {
          uid: user.uid, auth: identity, clientId: claims.clientId,
          scopes: new Set(canWrite ? ['read', 'write'] : ['read']),
          usage: { available: true, dailyLimit: null },
        };
        let changedFields: string[] = [];
        let changedSpace: string | undefined;
        const store = createFirestoreSpaceStore(db, identity, {
          inviteOrigin,
          onCommit(spaceId, fields) {
            changedSpace = spaceId;
            changedFields = fields;
          },
        });
        const dispatch = createCore(store, {
          confirmationGate: gate,
          onToolDenied() {
            if (!writable) throw new HttpError(403, 'read_only');
            throw new HttpError(403, 'insufficient_scope', {
              'WWW-Authenticate': `Bearer error="insufficient_scope", scope="${scopes.join(' ')}", ${resourceMetadata}`,
            });
          },
          async runTool({ name, scope, args, execute }) {
            if (name === 'batch_update_parts' && Array.isArray(args.operations) && args.operations.length > 50) {
              throw new RequestError(-32602, 'At most 50 operations are allowed');
            }
            const simulation = name === 'simulate_circuit';
            if (simulation && simulations >= 2) throw new HttpError(503, 'simulation_busy');
            if (simulation) simulations++;
            try {
              if (!allow('tool:' + scope + ':' + claims.uid, scope === 'read' ? 120 : 60)) {
                throw new HttpError(429, 'rate_limit_exceeded');
              }
              const cost = estimateToolCost(name, args, scope);
              const reservation = await runtime.reserve(cost, { uid: claims.uid, scope });
              if (reservation === 'stopped') throw new HttpError(503, 'mcp_unavailable');
              if (reservation === 'user_limit') throw new HttpError(429, 'daily_user_limit');
              const start = performance.now();
              const response = await execute();
              const content = response.structuredContent;
              const failure = content.error;
              const data = content.result;
              const pending = isRecord(data) && data.status === 'confirmation_required';
              await audit({
                uid: claims.uid, clientId: claims.clientId, tokenId: claims.jti,
                spaceId: auditSpaceId(changedSpace ?? args.spaceId),
                tool: name, scope,
                changedFields,
                outcome: response.isError ? 'error' : pending ? 'confirmation_required' : 'success',
                errorCode: isRecord(failure) && typeof failure.code === 'string' ? failure.code : null,
                durationMs: Math.round(performance.now() - start),
                estFirestoreReads: cost.reads, estFirestoreWrites: cost.writes,
              });
              return response;
            } finally {
              if (simulation) simulations--;
            }
          },
        });
        result = await dispatch(method, params, access);
      }
      return Response.json({ jsonrpc: '2.0', id, result });
    } catch (error) {
      if (error instanceof RequestError) return rpcError(id, error.code, error.message);
      throw error;
    }
  }

  async function route(req: IncomingMessage, headers: Headers, origin: string | null) {
    const target = req.url ?? '';
    if (!target.startsWith('/') || target.startsWith('//') || target.includes('\\')) return denied(400, 'invalid_target');
    const url = new URL(issuer + target);
    const path = url.pathname;
    if (req.method === 'OPTIONS' && (path === '/mcp' || oauthCosts.has(path))) {
      return new Response(null, { status: 204, headers: {
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version',
      } });
    }
    if (path === '/healthz' && req.method === 'GET') return new Response(null, { status: 204 });
    const confirmationId = /^\/confirm\/([a-f0-9]{48})$/.exec(path)?.[1];
    const metadata = path === '/.well-known/oauth-protected-resource' ||
      path === '/.well-known/oauth-protected-resource/mcp' || path === '/.well-known/oauth-authorization-server';
    if (!metadata && path !== '/mcp' && !confirmationId && !oauthCosts.has(path)) return denied(404, 'not_found');
    const ip = clientIp(req.socket.remoteAddress, headers.get('x-forwarded-for') ?? undefined, trustedProxyHops);
    // Check before reading request bodies, looking up OAuth metadata, or touching Firestore.
    if (!allow('ip:' + ip, 180) ||
      (oauthCosts.has(path) && !allow(path + ':' + ip, path === '/register' ? 10 : 30))) return limited();
    if (metadata) return await oauth.handle(new Request(url, { method: req.method, headers })) ?? denied(404, 'not_found');
    const mode = await runtime.mode();
    if (mode === 'disabled') return stopped();
    if (path === '/mcp') return mcp(req, headers, mode === 'normal');
    if (confirmationId && req.method === 'POST' && origin !== issuer) return denied(403, 'invalid_origin');

    const body = req.method === 'POST' ? await readBody(req, normalBodyLimit) : undefined;
    const request = new Request(url, { method: req.method, headers, body });
    if (confirmationId) {
      if (req.method === 'POST' && await runtime.reserve({ reads: 3, writes: 1 }) !== 'allowed') return stopped();
      return confirm(request, confirmationId, mode === 'normal');
    }
    const cost = oauthCosts.get(path);
    if (cost && await runtime.reserve(cost) !== 'allowed') return stopped();
    return await oauth.handle(request) ?? denied(404, 'not_found');
  }

  return createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, async (req, res) => {
    const headers = new Headers();
    let origin: string | null = null;
    let response: Response;
    try {
      for (const [name, value] of Object.entries(req.headers)) {
        if (typeof value === 'string') headers.set(name, value);
        else for (const item of value ?? []) headers.append(name, item);
      }
      const requestedOrigin = headers.get('origin');
      if (requestedOrigin !== null && !origins.has(requestedOrigin)) {
        response = denied(403, 'invalid_origin');
      } else {
        origin = requestedOrigin;
        response = await route(req, headers, origin);
      }
    } catch (error) {
      if (error instanceof HttpError) {
        response = denied(error.status, error.message, error.status === 429 && error.message === 'rate_limit_exceeded'
          ? { 'Retry-After': '60' } : error.headers);
      } else {
        process.stdout.write(JSON.stringify({ severity: 'ERROR', event: 'mcp.http_failed' }) + '\n');
        response = denied(503, 'mcp_unavailable');
      }
    }
    try {
      if (!res.destroyed) await writeResponse(res, response, origin);
    } catch {
      res.destroy();
    }
  });
}
