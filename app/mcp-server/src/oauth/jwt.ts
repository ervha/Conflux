import { createPrivateKey, createPublicKey, timingSafeEqual } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import { accessSeconds, isOpaque, isRecord, isScope, opaque } from './protocol.ts';
import type { Grant } from './store.ts';

export function loadSigningKeys(serialized: string) {
  const input: unknown = JSON.parse(serialized);
  if (!isRecord(input) || typeof input.activeKid !== 'string' || !Array.isArray(input.keys)) {
    throw new Error('Invalid OAuth signing key set');
  }
  const publicKeys = new Map<string, ReturnType<typeof createPublicKey>>();
  let signingKey: ReturnType<typeof createPrivateKey> | undefined;
  for (const entry of input.keys) {
    if (!isRecord(entry) || typeof entry.kid !== 'string' || !entry.kid || publicKeys.has(entry.kid) ||
      typeof entry.publicKey !== 'string') throw new Error('Invalid OAuth verification key');
    const publicKey = createPublicKey(entry.publicKey);
    if (publicKey.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 key');
    publicKeys.set(entry.kid, publicKey);
    if (entry.kid === input.activeKid) {
      if (typeof entry.privateKey !== 'string') throw new Error('Missing OAuth signing key');
      signingKey = createPrivateKey(entry.privateKey);
      if (signingKey.asymmetricKeyType !== 'ed25519' || !timingSafeEqual(
        createPublicKey(signingKey).export({ type: 'spki', format: 'der' }),
        publicKey.export({ type: 'spki', format: 'der' }),
      )) throw new Error('OAuth signing key does not match its verification key');
    }
  }
  if (!signingKey) throw new Error('Unknown active OAuth signing key');
  return { signingKey, kid: input.activeKid, publicKeys };
}

export function createAccessTokens(issuer: string, resource: string, keys: ReturnType<typeof loadSigningKeys>) {
  return {
    async sign(grant: Grant, now: number) {
      const iat = Math.floor(now / 1000);
      const exp = Math.min(iat + accessSeconds, Math.floor(grant.absoluteExpiresAt / 1000));
      const token = await new SignJWT({ client_id: grant.clientId, scope: grant.scope, sid: grant.sid })
        .setProtectedHeader({ alg: 'EdDSA', kid: keys.kid, typ: 'at+jwt' })
        .setIssuer(issuer).setAudience(resource).setSubject(grant.uid).setJti(opaque())
        .setIssuedAt(iat).setExpirationTime(exp).sign(keys.signingKey);
      return { token, expiresIn: exp - iat };
    },

    async verify(token: string, now: number) {
      try {
        const { payload } = await jwtVerify(token, ({ kid }) => {
          const key = kid && keys.publicKeys.get(kid);
          if (!key) throw new Error('Unknown signing key');
          return key;
        }, { issuer, audience: resource, typ: 'at+jwt', algorithms: ['EdDSA'], currentDate: new Date(now),
          requiredClaims: ['sub', 'sid', 'jti', 'iat', 'exp', 'client_id', 'scope'] });
        const { sub, sid, jti, exp, client_id, scope } = payload;
        if (!sub || typeof sid !== 'string' || !isOpaque(sid) || !jti || !isOpaque(jti) ||
          typeof exp !== 'number' || typeof client_id !== 'string' || !isScope(scope)) return null;
        return { uid: sub, sid, jti, expiration: exp * 1000, clientId: client_id, scope };
      } catch {
        return null;
      }
    },
  };
}
