import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { generateKeyPairSync } from 'node:crypto';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFirebaseOAuth } from '../src/oauth/index.ts';
import { digest, opaque } from '../src/oauth/protocol.ts';
import { clearEmulatorData, createEmuClient, PROJECT_ID } from '../../test/emu/emulator.ts';

const issuer = 'https://oauth.example.test';
const resource = issuer + '/mcp';
const redirectUri = 'https://client.example.test/callback';
const admin = initializeApp({ projectId: PROJECT_ID }, 'mcp-oauth-test');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const oauth = createFirebaseOAuth({
  issuer, app: admin,
  firebase: { projectId: PROJECT_ID, authDomain: 'example.test', appId: 'test', apiKey: 'test' },
  env: {
    MCP_CSRF_SECRET: opaque(),
    MCP_JWT_SIGNING_KEYS: JSON.stringify({
      activeKid: 'test', keys: [{ kid: 'test', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
        publicKey: publicKey.export({ type: 'spki', format: 'pem' }) }],
    }),
  },
});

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

async function start() {
  const registration = await handle('/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: '<script>unsafe</script>', redirect_uris: [redirectUri] }),
  });
  expect(registration.status).toBe(201);
  const { client_id: clientId } = await registration.json();
  const verifier = opaque();
  const parameters = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, state: 'example-state', response_type: 'code',
    code_challenge_method: 'S256', code_challenge: digest(verifier), resource, scope: 'spaces:write',
  });
  const page = await handle('/authorize?' + parameters);
  expect(page.status).toBe(200);
  const html = await page.text();
  expect(html).toContain('&lt;script&gt;unsafe&lt;/script&gt;');
  expect(html).toContain('スペースや回路の作成・編集・削除');
  const cookie = page.headers.get('set-cookie')?.split(';')[0];
  const ticket = /name="ticket" value="([^"]+)"/.exec(html)?.[1];
  if (!cookie || !ticket) throw new Error('Missing consent proof');
  const exchange = (code: string, overrides?: Record<string, string>) =>
    form('/token', { code, client_id: clientId, grant_type: 'authorization_code',
      redirect_uri: redirectUri, code_verifier: verifier, resource, ...overrides });
  return { clientId, cookie, ticket, exchange };
}

async function approve(consent: Awaited<ReturnType<typeof start>>, client: EmuClient, cookie = consent.cookie) {
  const idToken = await client.auth.currentUser?.getIdToken();
  if (!idToken) throw new Error('Missing Firebase ID token');
  return form('/authorize/approve', { ticket: consent.ticket, decision: 'approve', id_token: idToken },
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
      'mcpOAuthRevokedTokens', 'mcpRevokedUsers']) {
      const ref = doc(user.db, name, 'example');
      await expect(getDoc(ref)).rejects.toMatchObject({ code: 'permission-denied' });
      await expect(setDoc(ref, { uid: user.uid })).rejects.toMatchObject({ code: 'permission-denied' });
    }
  });
});
