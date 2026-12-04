import { browserResponse } from '../browserLogin.ts';
import { createHmac } from 'node:crypto';
import type { Auth } from 'firebase-admin/auth';
import { jwtVerify, SignJWT } from 'jose';
import { fetchClientMetadata } from './client-metadata.ts';
import { consentPage, type FirebaseWebConfig } from './consent.ts';
import { clientsPage } from './clients-page.ts';
import { createAccessTokens, loadSigningKeys } from './jwt.ts';
import {
  day, digest, isOpaque, isRedirect, isScope, matchesRedirect, OAuthError, opaque, parameter, parseClient, parseScope, redirectTo, scopes,
  type Authorization,
} from './protocol.ts';
import type { createOAuthStore, Grant } from './store.ts';

interface Options {
  issuer: string;
  store: ReturnType<typeof createOAuthStore>;
  auth: Pick<Auth, 'verifyIdToken' | 'getUser'>;
  firebase: FirebaseWebConfig;
  signingKeys: ReturnType<typeof loadSigningKeys>;
  csrfKey: Uint8Array;
}

const consentSeconds = 600;
const cookieName = '__Host-conflux_oauth';
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };

async function readBody(request: Request, mime: string) {
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== mime || !request.body) {
    throw new OAuthError('invalid_request');
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 16_384) {
        void reader.cancel().catch(() => {});
        throw new OAuthError('invalid_request', 413);
      }
      chunks.push(value);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  } catch (error) {
    if (error instanceof OAuthError) throw error;
    throw new OAuthError('invalid_request');
  } finally {
    reader.releaseLock();
  }
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}

function consentCookie(request: Request) {
  const values = (request.headers.get('cookie') ?? '').split(';')
    .map((item) => item.trim()).filter((item) => item.startsWith(cookieName + '='));
  const value = values.length === 1 ? values[0]?.slice(cookieName.length + 1) : undefined;
  return value && isOpaque(value) ? value : null;
}

function redirect(authorize: Authorization, result: { code: string } | { error: string }) {
  return new Response(null, { status: 303, headers: { ...headers, Location: redirectTo(authorize, result) } });
}

export function createOAuthServer({ issuer, store, auth, firebase, signingKeys, csrfKey }: Options) {
  const issuerUrl = new URL(issuer);
  if (issuerUrl.origin !== issuer || issuerUrl.protocol !== 'https:' || csrfKey.length < 32) {
    throw new Error('Expected an HTTPS issuer origin and at least 32 bytes of CSRF key material');
  }
  const resource = issuer + '/mcp';
  const access = createAccessTokens(issuer, resource, signingKeys);

  const authorizationMetadata = {
    issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token',
    registration_endpoint: issuer + '/register', revocation_endpoint: issuer + '/revoke',
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'], scopes_supported: scopes,
    token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
  };
  const resourceMetadata = {
    resource, authorization_servers: [issuer], scopes_supported: scopes, bearer_methods_supported: ['header'],
  };

  function checkResource(value: string | null, required: boolean) {
    if (value === null && !required) return;
    const normalized = value?.replace(/^https:\/\/[^/]+/i, (origin) => origin.toLowerCase());
    if (normalized !== resource) throw new OAuthError('invalid_target');
  }

  async function register(request: Request, now: number) {
    const body = await readBody(request, 'application/json');
    let input: unknown;
    try {
      input = JSON.parse(body);
    } catch {
      throw new OAuthError('invalid_client_metadata');
    }
    const client = parseClient(input);
    const clientId = opaque();
    await store.register(clientId, client, now);
    return json({
      client_id: clientId, client_id_issued_at: Math.floor(now / 1000),
      client_name: client.name, redirect_uris: client.redirects,
      token_endpoint_auth_method: 'none', grant_types: authorizationMetadata.grant_types_supported,
      response_types: authorizationMetadata.response_types_supported,
    }, 201);
  }

  async function manageClients(request: Request) {
    if (request.headers.get('origin') !== issuer) throw new OAuthError('invalid_request');
    const params = new URLSearchParams(await readBody(request, 'application/x-www-form-urlencoded'));
    const token = parameter(params, 'id_token');
    const identity = token ? await auth.verifyIdToken(token, true).catch(() => null) : null;
    const provider = identity?.firebase.sign_in_provider;
    if (!identity || (provider !== 'google.com' && provider !== 'password') || await store.isUserRevoked(identity.uid)) {
      throw new OAuthError('invalid_token', 401);
    }
    const action = parameter(params, 'action');
    if (action === 'list') return json({ clients: await store.ownedClients(identity.uid) });
    if (action === 'create') {
      const redirectUri = parameter(params, 'redirect_uri') ?? '';
      const uri = URL.parse(redirectUri);
      if (!isRedirect(redirectUri) || (uri?.protocol === 'http:' && uri.hostname !== 'localhost' && uri.hostname !== '127.0.0.1')) {
        throw new OAuthError('invalid_redirect_uri');
      }
      const name = parameter(params, 'name')?.trim();
      const client = parseClient({ redirect_uris: [redirectUri], ...(name ? { client_name: name } : {}) });
      const id = opaque();
      await store.registerOwned(id, client, identity.uid);
      return json({ client_id: id }, 201);
    }
    if (action === 'delete') {
      const id = parameter(params, 'client_id') ?? '';
      if (!isOpaque(id) || !await store.deleteOwned(id, identity.uid)) throw new OAuthError('invalid_client');
      return json({});
    }
    throw new OAuthError('invalid_request');
  }

  async function authorize(request: Request, params: URLSearchParams, now: number) {
    const clientId = parameter(params, 'client_id') ?? '';
    const redirectUri = parameter(params, 'redirect_uri') ?? '';
    if (!clientId || clientId.length > 2048) throw new OAuthError('invalid_client');
    const registered = isOpaque(clientId) ? await store.client(clientId, now) : null;
    if (isOpaque(clientId) && !registered) throw new OAuthError('invalid_client');
    const client = registered ? parseClient(registered) : await fetchClientMetadata(clientId);
    if (!isRedirect(redirectUri) || !client.redirects.some((registered) => matchesRedirect(registered, redirectUri))) {
      throw new OAuthError('invalid_request');
    }
    const state = parameter(params, 'state');
    if (state !== null && (state.length > 2048 || /[\p{Cc}]/u.test(state))) {
      throw new OAuthError('invalid_request');
    }
    const details: Authorization = { clientId, redirectUri, state, scope: scopes[0], challenge: '' };
    try {
      if (parameter(params, 'response_type') !== 'code') throw new OAuthError('unsupported_response_type');
      checkResource(parameter(params, 'resource'), true);
      details.challenge = parameter(params, 'code_challenge') ?? '';
      if (parameter(params, 'code_challenge_method') !== 'S256' || !isOpaque(details.challenge)) {
        throw new OAuthError('invalid_request');
      }
      details.scope = parseScope(parameter(params, 'scope') ?? scopes[0]);
    } catch (error) {
      if (error instanceof OAuthError) return redirect(details, { error: error.code });
      throw error;
    }
    const browser = consentCookie(request) ?? opaque();
    const nonce = opaque();
    const iat = Math.floor(now / 1000);
    const ticket = await new SignJWT({ ...details, browser: digest(browser) })
      .setProtectedHeader({ alg: 'HS256', typ: 'conflux-consent+jwt' })
      .setIssuer(issuer).setAudience(issuer + '/authorize/approve')
      .setJti(opaque()).setIssuedAt(iat).setExpirationTime(iat + consentSeconds).sign(csrfKey);
    const page = browserResponse({ markup: consentPage({ client, request: details, ticket, nonce, firebase }), nonce, firebase });
    page.headers.set('Set-Cookie', `${cookieName}=${browser}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${consentSeconds}`);
    return page;
  }

  async function approve(request: Request, now: number) {
    const browser = consentCookie(request);
    if (request.headers.get('origin') !== issuer || !browser) throw new OAuthError('invalid_request');
    const params = new URLSearchParams(await readBody(request, 'application/x-www-form-urlencoded'));
    const ticket = parameter(params, 'ticket') ?? '';
    const consent = await jwtVerify(ticket, csrfKey, {
      algorithms: ['HS256'], typ: 'conflux-consent+jwt', issuer, audience: issuer + '/authorize/approve',
      currentDate: new Date(now), requiredClaims: ['jti', 'iat', 'exp'],
    }).catch(() => null);
    const p = consent?.payload;
    if (!p || typeof p.exp !== 'number' || p.browser !== digest(browser) || !p.jti || typeof p.clientId !== 'string' ||
      typeof p.redirectUri !== 'string' || typeof p.challenge !== 'string' || !isScope(p.scope) ||
      (p.state !== null && typeof p.state !== 'string')) throw new OAuthError('invalid_request');
    const details = { clientId: p.clientId, redirectUri: p.redirectUri, challenge: p.challenge,
      scope: p.scope, state: p.state };
    const finish = (result: { code: string } | { error: string }) =>
      request.headers.get('accept') === 'application/json'
        ? json({ redirect_uri: redirectTo(details, result) })
        : redirect(details, result);
    const decision = parameter(params, 'decision');
    if (decision === 'deny') {
      process.stdout.write(JSON.stringify({ severity: 'INFO', event: 'mcp.oauth.denied', reason: 'user_denied' }) + '\n');
      return finish({ error: 'access_denied' });
    }
    const idToken = parameter(params, 'id_token');
    if (decision !== 'approve' || !idToken) throw new OAuthError('invalid_request');
    const selectedScope = parameter(params, 'scope');
    if (!isScope(selectedScope) || (details.scope === scopes[0] && selectedScope !== scopes[0])) {
      throw new OAuthError('invalid_scope');
    }
    const identity = await auth.verifyIdToken(idToken, true).catch(() => null);
    const provider = identity?.firebase.sign_in_provider;
    if (!identity || (provider !== 'google.com' && provider !== 'password')) {
      process.stdout.write(JSON.stringify({ severity: 'WARNING', event: 'mcp.oauth.denied',
        reason: !identity ? 'id_token_verify_failed' : 'unsupported_provider' }) + '\n');
      return finish({ error: 'access_denied' });
    }
    // A ticket can create at most one code, including across concurrent approvals.
    const code = createHmac('sha256', csrfKey).update('oauth-code:' + p.jti).digest('base64url');
    const grant = {
      sid: opaque(), uid: identity.uid, clientId: details.clientId, scope: selectedScope,
      authTime: identity.auth_time, absoluteExpiresAt: now + 90 * day,
    };
    try {
      await store.saveCode(code, { grant, validUntil: now + 60_000, ticketExpiresAt: p.exp * 1000, clientId: details.clientId,
        redirectUri: details.redirectUri, challenge: details.challenge });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 6) {
        throw new OAuthError('invalid_request');
      }
      throw error;
    }
    process.stdout.write(JSON.stringify({ severity: 'INFO', event: 'mcp.oauth.code_issued' }) + '\n');
    return finish({ code });
  }

  async function isActiveUser(grant: Grant) {
    try {
      const user = await auth.getUser(grant.uid);
      const validSince = Date.parse(user.tokensValidAfterTime ?? '');
      return !user.disabled && (!Number.isFinite(validSince) || grant.authTime * 1000 >= validSince);
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error &&
        error.code === 'auth/user-not-found') return false;
      throw error;
    }
  }

  async function token(params: URLSearchParams, now: number) {
    const clientId = parameter(params, 'client_id');
    if (!clientId || parameter(params, 'client_secret') !== null) throw new OAuthError('invalid_client');
    const next = opaque();
    const type = parameter(params, 'grant_type');
    let grant: Grant | null;
    if (type === 'authorization_code') {
      checkResource(parameter(params, 'resource'), true);
      const code = parameter(params, 'code') ?? '';
      const redirectUri = parameter(params, 'redirect_uri');
      const verifier = parameter(params, 'code_verifier') ?? '';
      if (!isOpaque(code) || !redirectUri || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
        throw new OAuthError('invalid_grant');
      }
      grant = await store.exchangeCode({ code, clientId, redirectUri, challenge: digest(verifier), next, now });
    } else if (type === 'refresh_token') {
      checkResource(parameter(params, 'resource'), false);
      const refreshToken = parameter(params, 'refresh_token') ?? '';
      if (!isOpaque(refreshToken)) throw new OAuthError('invalid_grant');
      const scope = parameter(params, 'scope');
      grant = await store.rotate({ token: refreshToken, clientId, next, now,
        scope: scope === null ? null : parseScope(scope), checkUser: isActiveUser });
    } else {
      throw new OAuthError('unsupported_grant_type');
    }
    if (!grant) throw new OAuthError('invalid_grant');
    const signed = await access.sign(grant, now);
    return json({ access_token: signed.token, token_type: 'Bearer', expires_in: signed.expiresIn,
      refresh_token: next, scope: grant.scope });
  }

  async function revoke(params: URLSearchParams, now: number) {
    const clientId = parameter(params, 'client_id');
    if (!clientId || parameter(params, 'client_secret') !== null) throw new OAuthError('invalid_client');
    const token = parameter(params, 'token');
    if (!token) throw new OAuthError('invalid_request');
    if (isOpaque(token)) {
      await store.revokeRefresh(token, clientId, now);
    } else {
      const info = await access.verify(token, now);
      if (info?.clientId === clientId) await store.revokeAccess(info.jti, info.expiration);
    }
    return new Response(null, { headers });
  }

  return {
    async handle(request: Request): Promise<Response | null> {
      const url = new URL(request.url);
      const now = Date.now();
      try {
        switch (url.pathname) {
          case '/.well-known/oauth-protected-resource':
          case '/.well-known/oauth-protected-resource/mcp':
            return request.method === 'GET' ? json(resourceMetadata) : methodNotAllowed('GET');
          case '/.well-known/oauth-authorization-server':
            return request.method === 'GET' ? json(authorizationMetadata) : methodNotAllowed('GET');
          case '/authorize':
            return request.method === 'GET' ? await authorize(request, url.searchParams, now) : methodNotAllowed('GET');
          case '/authorize/approve':
            return request.method === 'POST' ? await approve(request, now) : methodNotAllowed('POST');
          case '/register':
            return request.method === 'POST' ? await register(request, now) : methodNotAllowed('POST');
          case '/clients': {
            if (request.method !== 'GET') return methodNotAllowed('GET');
            const nonce = opaque();
            return browserResponse({ markup: clientsPage({ nonce, firebase }), nonce, firebase });
          }
          case '/clients/manage':
            return request.method === 'POST' ? await manageClients(request) : methodNotAllowed('POST');
          case '/token':
          case '/revoke': {
            if (request.method !== 'POST') return methodNotAllowed('POST');
            if (request.headers.has('authorization')) throw new OAuthError('invalid_client');
            const params = new URLSearchParams(await readBody(request, 'application/x-www-form-urlencoded'));
            return url.pathname === '/token' ? await token(params, now) : await revoke(params, now);
          }
          default:
            return null;
        }
      } catch (error) {
        if (error instanceof OAuthError) return json({ error: error.code }, error.status);
        throw error;
      }
    },

    async verifyAccessToken(token: string, beforeLookup?: () => Promise<void>) {
      const now = Date.now();
      const claims = await access.verify(token, now);
      if (!claims) return null;
      await beforeLookup?.();
      const grant = await store.verifyGrant(claims.sid, claims.uid, claims.jti, now);
      if (!grant || claims.uid !== grant.uid || claims.clientId !== grant.clientId ||
        (claims.scope !== scopes[0] && claims.scope !== grant.scope)) return null;
      return { ...claims, authTime: grant.authTime };
    },
  };
}

function methodNotAllowed(method: string) {
  return new Response(null, { status: 405, headers: { ...headers, Allow: method } });
}
