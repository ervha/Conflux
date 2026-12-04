import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { once } from 'node:events';
import { generateKeyPairSync } from 'node:crypto';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createMcpHttpServer } from '../src/httpServer.ts';
import { createRuntime } from '../src/runtime.ts';
import { createFirebaseOAuth } from '../src/oauth/index.ts';
import { digest, opaque } from '../src/oauth/protocol.ts';
import { clearEmulatorData, createEmuClient, PROJECT_ID } from '../../test/emu/emulator.ts';

const issuer = 'https://oauth.example.test';
const resource = issuer + '/mcp';
const redirectUri = 'https://client.example.test/callback';
const admin = initializeApp({ projectId: PROJECT_ID }, 'mcp-oauth-test');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const options = {
  issuer, app: admin,
  firebase: { projectId: PROJECT_ID, authDomain: 'example.test', appId: 'test', apiKey: 'test' },
  env: {
    MCP_CSRF_SECRET: opaque(),
    MCP_JWT_SIGNING_KEYS: JSON.stringify({
      activeKid: 'test', keys: [{ kid: 'test', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
        publicKey: publicKey.export({ type: 'spki', format: 'pem' }) }],
    }),
  },
};
const oauth = createFirebaseOAuth(options);

type EmuClient = Awaited<ReturnType<typeof createEmuClient>>;
let user: EmuClient;
let anonymous: EmuClient;

beforeAll(async () => {
  await clearEmulatorData();
  user = await createEmuClient('oauth', { user: 'oauth' });
  anonymous = await createEmuClient('oauth-anonymous');
});
afterAll(async () => {
  await Promise.all([user?.dispose(), anonymous?.dispose(), deleteApp(admin)]);
});

async function handle(path: string, init?: RequestInit) {
  const response = await oauth.handle(new Request(issuer + path, init));
  if (!response) throw new Error('Missing OAuth response');
  return response;
}

function form(path: string, values: Record<string, string>, headers?: HeadersInit) {
  return handle(path, { method: 'POST', body: new URLSearchParams(values), headers });
}

async function start(scope = 'spaces:write', existingClientId?: string) {
  const registration = existingClientId ? null : await handle('/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: '<script>unsafe</script>', redirect_uris: [redirectUri] }),
  });
  if (registration) expect(registration.status).toBe(201);
  const clientId: string = registration ? (await registration.json()).client_id : existingClientId!;
  const verifier = opaque();
  const parameters = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, state: 'example-state', response_type: 'code',
    code_challenge_method: 'S256', code_challenge: digest(verifier), resource, scope,
  });
  const page = await handle('/authorize?' + parameters);
  expect(page.status).toBe(200);
  const html = await page.text();
  if (!existingClientId) expect(html).toContain('&lt;script&gt;unsafe&lt;/script&gt;');
  if (scope === 'spaces:write') expect(html).toContain('スペースや回路の作成・編集・削除');
  const cookie = page.headers.get('set-cookie')?.split(';')[0];
  const ticket = /name="ticket" value="([^"]+)"/.exec(html)?.[1];
  if (!cookie || !ticket) throw new Error('Missing consent proof');
  const exchange = (code: string, overrides?: Record<string, string>) =>
    form('/token', { code, client_id: clientId, grant_type: 'authorization_code',
      redirect_uri: redirectUri, code_verifier: verifier, resource, ...overrides });
  return { clientId, cookie, ticket, exchange, html, defaultScope: scope === 'spaces:read' ? 'spaces:read' : 'spaces:read spaces:write' };
}

async function approve(consent: Awaited<ReturnType<typeof start>>, client: EmuClient, cookie = consent.cookie, scope = consent.defaultScope) {
  const idToken = await client.auth.currentUser?.getIdToken();
  if (!idToken) throw new Error('Missing Firebase ID token');
  return form('/authorize/approve', { ticket: consent.ticket, decision: 'approve', id_token: idToken, scope },
    { Origin: issuer, Cookie: cookie, Accept: 'application/json' });
}

async function authorizeAndGetCode(consent: Awaited<ReturnType<typeof start>>) {
  const response = await approve(consent, user);
  expect(response.status).toBe(200);
  const redirect = new URL((await response.json()).redirect_uri);
  expect(redirect.origin + redirect.pathname).toBe(redirectUri);
  expect(redirect.searchParams.get('state')).toBe('example-state');
  const code = redirect.searchParams.get('code');
  if (!code) throw new Error('Missing authorization code');
  return code;
}

describe('hosted MCP OAuth', () => {
  it('manages owned clients and rejects deleted clients at authorization and token exchange', async () => {
    const other = await createEmuClient('oauth-other', { user: 'other' });
    try {
      const userToken = await user.auth.currentUser!.getIdToken();
      const otherToken = await other.auth.currentUser!.getIdToken();
      const anonymousToken = await anonymous.auth.currentUser!.getIdToken();
      const manage = (id_token: string, values: Record<string, string>) =>
        form('/clients/manage', { id_token, ...values }, { Origin: issuer });
      expect((await manage('', { action: 'create', redirect_uri: redirectUri })).status).toBe(401);
      expect((await manage(anonymousToken, { action: 'create', redirect_uri: redirectUri })).status).toBe(401);
      expect((await form('/clients/manage', { action: 'create', id_token: userToken, redirect_uri: redirectUri })).status).toBe(400);
      for (const uri of ['http://example.com/cb', 'http://[::1]/cb', 'javascript:alert(1)', 'https://example.com/#fragment']) {
        expect((await manage(userToken, { action: 'create', redirect_uri: uri })).status).toBe(400);
      }
      for (const uri of ['http://localhost:123/cb', 'http://127.0.0.1/cb']) {
        expect((await manage(userToken, { action: 'create', redirect_uri: uri })).status).toBe(201);
      }
      const created = await manage(userToken, { action: 'create', redirect_uri: redirectUri, name: 'Example' });
      expect(created.status).toBe(201);
      const { client_id: id } = await created.json();
      const record = (await getFirestore(admin).collection('mcpOAuthClients').doc(id).get()).data();
      expect(record).toMatchObject({ owner: user.uid, name: 'Example', redirects: [redirectUri] });
      expect(record?.expireAt).toBeUndefined();
      expect((await (await manage(otherToken, { action: 'list' })).json()).clients).toEqual([]);
      expect((await (await manage(userToken, { action: 'list' })).json()).clients).toEqual(expect.arrayContaining([
        expect.objectContaining({ id, name: 'Example' }),
      ]));
      expect((await manage(otherToken, { action: 'delete', client_id: id })).status).toBe(400);
      const consent = await start('spaces:write', id);
      const code = await authorizeAndGetCode(consent);
      const anotherConsent = await start('spaces:write', id);
      const issuedConsent = await start('spaces:write', id);
      const issued = await (await issuedConsent.exchange(await authorizeAndGetCode(issuedConsent))).json();
      expect((await manage(userToken, { action: 'delete', client_id: id })).status).toBe(200);
      expect((await consent.exchange(code)).status).toBe(400);
      expect((await form('/token', { client_id: id, grant_type: 'refresh_token', refresh_token: issued.refresh_token })).status).toBe(400);
      expect((await approve(anotherConsent, user)).status).toBe(400);
      expect((await handle('/authorize?' + new URLSearchParams({ client_id: id, redirect_uri: redirectUri }))).status).toBe(400);
      expect((await (await manage(userToken, { action: 'list' })).json()).clients).not.toEqual(expect.arrayContaining([
        expect.objectContaining({ id }),
      ]));
    } finally { await other.dispose(); }
  });
  it('advertises PKCE, DCR and CIMD discovery', async () => {
    expect(await (await handle('/.well-known/oauth-authorization-server')).json()).toMatchObject({
      issuer, registration_endpoint: issuer + '/register', code_challenge_methods_supported: ['S256'],
      client_id_metadata_document_supported: true,
    });
    expect(await (await handle('/.well-known/oauth-protected-resource/mcp')).json()).toMatchObject({ resource });
  });

  it('binds approval to the browser, rejects anonymous identity and preserves state on cancel', async () => {
    const consent = await start();
    expect((await approve(consent, user, '__Host-conflux_oauth=' + opaque())).status).toBe(400);
    const rejected = new URL((await (await approve(consent, anonymous)).json()).redirect_uri);
    expect(rejected.searchParams.get('error')).toBe('access_denied');
    const canceled = await form('/authorize/approve', { ticket: consent.ticket, decision: 'deny' },
      { Origin: issuer, Cookie: consent.cookie });
    expect(canceled.status).toBe(303);
    expect(canceled.headers.get('location')).toBe(redirectUri + '?error=access_denied&state=example-state');
  });

  it('logs approval outcomes without credentials or identity information', async () => {
    const consent = await start();
    const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      const headers = { Origin: issuer, Cookie: consent.cookie, Accept: 'application/json' };
      const denied = await form('/authorize/approve', { ticket: consent.ticket, decision: 'deny' }, headers);
      expect(new URL((await denied.json()).redirect_uri).searchParams.get('error')).toBe('access_denied');
      const invalid = await form('/authorize/approve', {
        ticket: consent.ticket, decision: 'approve', id_token: 'invalid-token', scope: consent.defaultScope,
      }, headers);
      expect(new URL((await invalid.json()).redirect_uri).searchParams.get('error')).toBe('access_denied');
      expect(new URL((await (await approve(consent, anonymous)).json()).redirect_uri).searchParams.get('error'))
        .toBe('access_denied');
      await authorizeAndGetCode(consent);
      expect(output.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
        { severity: 'INFO', event: 'mcp.oauth.denied', reason: 'user_denied' },
        { severity: 'WARNING', event: 'mcp.oauth.denied', reason: 'id_token_verify_failed' },
        { severity: 'WARNING', event: 'mcp.oauth.denied', reason: 'unsupported_provider' },
        { severity: 'INFO', event: 'mcp.oauth.code_issued' },
      ]);
    } finally {
      output.mockRestore();
    }
  });

  it('enforces exact redirect URI and PKCE at exchange and revokes the grant after code reuse', async () => {
    const consent = await start();
    const code = await authorizeAndGetCode(consent);
    expect((await approve(consent, user)).status).toBe(400);
    expect((await consent.exchange(code, { code_verifier: opaque() })).status).toBe(400);
    expect((await consent.exchange(code, { redirect_uri: redirectUri + '/' })).status).toBe(400);
    const response = await consent.exchange(code);
    expect(response.status).toBe(200);
    const tokens = await response.json();
    expect(tokens).toMatchObject({ scope: 'spaces:read spaces:write', expires_in: 900, token_type: 'Bearer' });
    expect(await oauth.verifyAccessToken(tokens.access_token)).toMatchObject({ uid: user.uid, clientId: consent.clientId });
    expect((await consent.exchange(code)).status).toBe(400);
    expect(await oauth.verifyAccessToken(tokens.access_token)).toBeNull();
  });

  it('defaults to editing and preserves a read-only approval through refresh', async () => {
    const consent = await start();
    expect(consent.html).toContain('value="spaces:read spaces:write" checked');
    const response = await approve(consent, user, consent.cookie, 'spaces:read');
    const code = new URL((await response.json()).redirect_uri).searchParams.get('code');
    if (!code) throw new Error('Missing authorization code');
    const first = await (await consent.exchange(code)).json();
    expect(first.scope).toBe('spaces:read');
    expect(await oauth.verifyAccessToken(first.access_token)).toMatchObject({ scope: 'spaces:read' });
    const refresh = (scope?: string) => form('/token', {
      client_id: consent.clientId, grant_type: 'refresh_token', refresh_token: first.refresh_token, resource,
      ...(scope ? { scope } : {}),
    });
    expect((await refresh('spaces:read spaces:write')).status).toBe(400);
    const renewed = await (await refresh()).json();
    expect(renewed.scope).toBe('spaces:read');
    expect(await oauth.verifyAccessToken(renewed.access_token)).toMatchObject({ scope: 'spaces:read' });
  });

  it('prevents editing when the client requests read-only access', async () => {
    const consent = await start('spaces:read');
    expect(consent.html).toContain('value="spaces:read" checked');
    expect(consent.html).not.toContain('value="spaces:read spaces:write"');
    expect((await approve(consent, user, consent.cookie, 'spaces:read spaces:write')).status).toBe(400);
    const tokens = await (await consent.exchange(await authorizeAndGetCode(consent))).json();
    expect(tokens.scope).toBe('spaces:read');
  });

  it('exchanges a code only once across concurrent requests', async () => {
    const consent = await start();
    const code = await authorizeAndGetCode(consent);
    const responses = await Promise.all([consent.exchange(code), consent.exchange(code)]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 400]);
    const issued = responses.find(({ ok }) => ok);
    if (!issued) throw new Error('Missing token response');
    const { access_token } = await issued.json();
    expect(await oauth.verifyAccessToken(access_token)).toBeNull();
  });

  it('rotates refresh tokens, revokes individual JWTs and revokes the grant after refresh reuse', async () => {
    const consent = await start();
    const first = await (await consent.exchange(await authorizeAndGetCode(consent))).json();
    expect((await form('/revoke', { client_id: consent.clientId, token: first.access_token })).status).toBe(200);
    expect(await oauth.verifyAccessToken(first.access_token)).toBeNull();
    const refresh = (token: string, scope?: string) => form('/token', {
      client_id: consent.clientId, grant_type: 'refresh_token', refresh_token: token, resource,
      ...(scope ? { scope } : {}),
    });
    const renewed = await refresh(first.refresh_token, 'spaces:read');
    expect(renewed.status).toBe(200);
    const second = await renewed.json();
    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect(await oauth.verifyAccessToken(second.access_token)).toMatchObject({ uid: user.uid, scope: 'spaces:read' });
    expect((await refresh(first.refresh_token)).status).toBe(400);
    expect(await oauth.verifyAccessToken(second.access_token)).toBeNull();
    expect((await refresh(second.refresh_token)).status).toBe(400);
  });

  it('rejects issued access tokens after an operator revokes the Firebase UID', async () => {
    const consent = await start();
    const { access_token } = await (await consent.exchange(await authorizeAndGetCode(consent))).json();
    const revocation = getFirestore(admin).collection('mcpRevokedUsers').doc(user.uid);
    await revocation.set({ revoked: true });
    try {
      expect(await oauth.verifyAccessToken(access_token)).toBeNull();
    } finally {
      await revocation.delete();
    }
  });

  it('denies client SDK reads and writes to internal OAuth collections', async () => {
    for (const name of ['mcpOAuthClients', 'mcpOAuthCodes', 'mcpOAuthGrants', 'mcpOAuthRefreshTokens',
      'mcpOAuthRevokedTokens', 'mcpRevokedUsers', 'mcpAudit', 'mcpConfirmations', 'mcpControl',
      'mcpDailyUsage', 'mcpUserDailyUsage']) {
      const ref = doc(user.db, name, 'example');
      await expect(getDoc(ref)).rejects.toMatchObject({ code: 'permission-denied' });
      await expect(setDoc(ref, { uid: user.uid })).rejects.toMatchObject({ code: 'permission-denied' });
    }
  });
});

async function withHttp(run: (url: string) => Promise<void>, env: NodeJS.ProcessEnv = options.env) {
  const server = createMcpHttpServer({ ...options, env, inviteOrigin: issuer });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing HTTP port');
    await run('http://127.0.0.1:' + address.port);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

describe('hosted MCP over HTTP', () => {
  it('negotiates stateless MCP, verifies origins and executes one owner-confirmed deletion', async () => {
    const consent = await start();
    const { access_token } = await (await consent.exchange(await authorizeAndGetCode(consent))).json();
    const readConsent = await start('spaces:read');
    const reader = await (await readConsent.exchange(await authorizeAndGetCode(readConsent))).json();
    const idToken = await user.auth.currentUser?.getIdToken();
    const other = await createEmuClient('different-owner', { user: 'different-owner' });
    const otherToken = await other.auth.currentUser?.getIdToken();
    await other.dispose();
    const db = getFirestore(admin);
    const spaceId = 'a'.repeat(48);
    const spaceName = '<script>private name</script>';
    const space = db.collection('spaces').doc(spaceId);
    await space.set({ ownerUid: user.uid, name: spaceName, deletedAt: null, rev: 1 });
    await withHttp(async (url) => {
      const rpc = (method: string, params?: unknown, headers?: HeadersInit, id: number | null = 1) => {
        const all = new Headers(headers);
        all.set('Content-Type', 'application/json');
        all.set('Accept', 'application/json, text/event-stream');
        if (!all.has('Authorization')) all.set('Authorization', 'Bearer ' + access_token);
        return fetch(url + '/mcp', { method: 'POST', headers: all,
          body: JSON.stringify({ jsonrpc: '2.0', ...(id !== null && { id }), method, params }) });
      };
      expect((await fetch(url + '/mcp')).status).toBe(405);
      expect((await rpc('ping', undefined, { Origin: 'https://elsewhere.example' })).status).toBe(403);
      const invalid = await rpc('ping', undefined, { Authorization: 'Bearer invalid' });
      expect(invalid.status).toBe(401);
      expect(invalid.headers.get('www-authenticate')).toContain(issuer + '/.well-known/oauth-protected-resource/mcp');
      const initialized = await rpc('initialize', {
        protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' },
      }, { Origin: issuer });
      expect(initialized.headers.get('access-control-allow-origin')).toBe(issuer);
      expect(await initialized.json()).toMatchObject({ result: {
        protocolVersion: '2025-11-25',
        capabilities: { prompts: {} },
        instructions: expect.stringContaining('https://mcp.conflux.reiun.com/mcp'),
      } });
      expect((await rpc('notifications/initialized', undefined, undefined, null)).status).toBe(202);
      expect((await rpc('ping', undefined, { 'MCP-Protocol-Version': 'invalid' })).status).toBe(400);

      const name = 'conflux-getting-started';
      const uri = 'conflux://spec/mcp-guide';
      expect(await (await rpc('prompts/list')).json()).toMatchObject({ result: { prompts: [{ name }] } });
      expect(await (await rpc('resources/list')).json()).toMatchObject({
        result: { resources: expect.arrayContaining([{ uri, name: 'Conflux MCP の使い方', mimeType: 'text/markdown' }]) },
      });
      const guide = await (await rpc('resources/read', { uri })).json();
      const text = guide.result.contents[0].text;
      expect(text).toContain('https://mcp.conflux.reiun.com/mcp');
      expect(text).toContain('confirmationId');
      expect(await (await rpc('prompts/get', { name })).json()).toMatchObject({
        result: { messages: [{ role: 'user', content: { type: 'text', text } }] },
      });
      expect(await (await rpc('prompts/get', { name: 'missing' })).json()).toMatchObject({ error: { code: -32602 } });

      const wrongScope = await rpc('tools/call', { name: 'delete_space', arguments: { spaceId } },
        { Authorization: 'Bearer ' + reader.access_token });
      expect(wrongScope.status).toBe(403);
      expect(wrongScope.headers.get('www-authenticate')).toContain('error="insufficient_scope"');

      const remove = (confirmationId?: string) => rpc('tools/call', {
        name: 'delete_space', arguments: { spaceId, confirmationId },
      });
      const issued = await (await remove()).json();
      const prompt = issued.result.structuredContent.result;
      expect(prompt.status).toBe('confirmation_required');
      expect((await space.get()).get('deletedAt')).toBeNull();
      const confirmation = new URL(prompt.confirmUrl);
      const page = await fetch(url + confirmation.pathname);
      expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      expect(await page.text()).toContain('削除操作の確認');

      const decide = (action: string, token = idToken, name = spaceName, origin = issuer) =>
        fetch(url + confirmation.pathname, { method: 'POST', headers: {
          Origin: origin, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
        }, body: JSON.stringify({ action, spaceNameConfirmation: name }) });
      expect((await decide('inspect', otherToken)).status).toBe(404);
      expect((await decide('approve', idToken, spaceName, 'https://elsewhere.example')).status).toBe(403);
      expect(await (await decide('inspect')).json()).toMatchObject({ status: 'pending', requiresSpaceNameConfirmation: true });
      expect((await decide('approve', idToken, 'wrong')).status).toBe(409);
      expect(await (await decide('approve')).json()).toMatchObject({ status: 'approved' });
      expect((await space.get()).get('deletedAt')).toBeNull();
      expect(await (await remove(prompt.confirmationId)).json()).toMatchObject({ result: { isError: false } });
      expect((await space.get()).get('deletedAt')).not.toBeNull();
      expect(await (await remove(prompt.confirmationId)).json()).toMatchObject({ result: {
        structuredContent: { error: { code: 'confirmation_consumed' } },
      } });
      const entries = await db.collection('mcpAudit').get();
      const audit = entries.docs.map((entry) => entry.data());
      expect(audit.map((entry) => entry.outcome).sort()).toEqual(['confirmation_required', 'error', 'success']);
      const success = audit.find((entry) => entry.outcome === 'success');
      expect(success).toMatchObject({ uid: user.uid, clientId: consent.clientId, tool: 'delete_space',
        spaceId, changedFields: ['deletedAt'] });
      expect(JSON.stringify(audit)).not.toContain(spaceName);
      expect(JSON.stringify(audit)).not.toContain(access_token);
      expect(success?.expireAt.toMillis() - Date.parse(success?.timestamp)).toBe(90 * 86_400_000);
    });
  });

  it('limits dynamic registration by IP before processing the eleventh request', async () => {
    await withHttp(async (url) => {
      for (let index = 0; index <= 10; index++) {
        const response = await fetch(url + '/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '192.0.2.' + index },
          body: JSON.stringify({ client_name: 'Client', redirect_uris: [redirectUri] }),
        });
        expect(response.status).toBe(index < 10 ? 201 : 429);
      }
    });
  });

  it('shares the circuit breaker across instances and resets counters on the next day', async () => {
    const db = getFirestore(admin);
    let now = Date.parse('2027-01-03T12:00:00Z');
    const a = createRuntime(db, undefined, () => now);
    const b = createRuntime(db, undefined, () => now);
    expect(await a.reserve({ reads: 24_997, writes: 0 })).toBe('allowed');
    const results = await Promise.all([a.reserve({ reads: 1, writes: 0 }), b.reserve({ reads: 1, writes: 0 })]);
    expect(results.sort()).toEqual(['allowed', 'stopped']);
    expect(await b.reserve({ reads: 0, writes: 0 })).toBe('stopped');
    now += 86_400_000;
    expect(await b.reserve({ reads: 0, writes: 9_999 })).toBe('allowed');
    expect(await a.reserve({ reads: 0, writes: 0 })).toBe('stopped');
  });

  it('enforces per-user write budgets and honors the runtime and environment stop modes', async () => {
    const db = getFirestore(admin);
    const runtime = createRuntime(db, undefined, () => Date.parse('2027-01-05T12:00:00Z'));
    const ref = db.collection('mcpUserDailyUsage').doc('2027-01-05-' + digest(user.uid));
    await ref.set({ read: 999, write: 299 });
    const call = { uid: user.uid, scope: 'write' } as const;
    expect(await runtime.reserve({ reads: 0, writes: 0 }, call)).toBe('allowed');
    expect(await runtime.reserve({ reads: 0, writes: 0 }, call)).toBe('user_limit');
    expect(await runtime.reserve({ reads: 0, writes: 0 }, { ...call, scope: 'read' })).toBe('allowed');
    expect(await runtime.reserve({ reads: 0, writes: 0 }, { ...call, scope: 'read' })).toBe('user_limit');

    const consent = await start();
    const { access_token } = await (await consent.exchange(await authorizeAndGetCode(consent))).json();
    const control = db.doc('mcpControl/runtime');
    await control.set({ mode: 'disabled' });
    try {
      await withHttp(async (url) => {
        expect((await fetch(url + '/register', { method: 'POST' })).status).toBe(503);
        expect((await fetch(url + '/healthz')).status).toBe(204);
      });
      await withHttp(async (url) => {
        const list = await fetch(url + '/mcp', { method: 'POST', headers: {
          Authorization: 'Bearer ' + access_token, 'Content-Type': 'application/json',
        }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
        const { result } = await list.json();
        expect(result.tools).not.toHaveLength(0);
        expect(result.tools.every((tool: { annotations: { readOnlyHint: boolean } }) => tool.annotations.readOnlyHint)).toBe(true);
      }, { ...options.env, MCP_MODE: 'read_only' });
    } finally {
      await control.delete();
    }
  });
});
