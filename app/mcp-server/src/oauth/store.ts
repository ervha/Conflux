import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { day, digest, isOpaque, isScope, OAuthError, scopes, type Authorization, type Client, type Scope } from './protocol.ts';

export interface Grant {
  sid: string;
  uid: string;
  clientId: string;
  scope: Scope;
  authTime: number;
  absoluteExpiresAt: number;
}

interface Code extends Omit<Authorization, 'state' | 'scope'> {
  grant: Grant;
  validUntil: number;
  ticketExpiresAt: number;
}

export function createOAuthStore(db: Firestore) {
  const clients = db.collection('mcpOAuthClients');
  const codes = db.collection('mcpOAuthCodes');
  const grants = db.collection('mcpOAuthGrants');
  const refresh = db.collection('mcpOAuthRefreshTokens');
  const revokedUsers = db.collection('mcpRevokedUsers');
  const revokedTokens = db.collection('mcpOAuthRevokedTokens');
  const expires = (ms: number) => ({ expireAt: Timestamp.fromMillis(ms) });
  const docGrant = (sid: string) => grants.doc(sid);
  const docUser = (uid: string) => revokedUsers.doc(
    /^(?:\.{1,2}|__.*__)$|[/%]/s.test(uid) ? '%' + digest(uid) : uid,
  );

  function activeGrant(data: FirebaseFirestore.DocumentData | undefined, now: number): Grant | null {
    if (!data || data.revokedAt !== null || typeof data.absoluteExpiresAt !== 'number' ||
      data.absoluteExpiresAt <= now || typeof data.sid !== 'string' || typeof data.uid !== 'string' ||
      typeof data.clientId !== 'string' || !isScope(data.scope) || typeof data.authTime !== 'number') return null;
    const { sid, uid, clientId, scope, authTime, absoluteExpiresAt } = data;
    return { sid, uid, clientId, scope, authTime, absoluteExpiresAt };
  }

  function refreshData(grant: Grant, now: number) {
    const validUntil = Math.min(now + 30 * day, grant.absoluteExpiresAt);
    return { sid: grant.sid, clientId: grant.clientId, used: false, validUntil,
      ...expires(validUntil) };
  }

  return {
    async isUserRevoked(uid: string) {
      return (await docUser(uid).get()).exists;
    },

    async register(id: string, client: Client, now: number) {
      await clients.doc(id).create({ ...client, ...expires(now + 90 * day) });
    },

    async registerOwned(id: string, client: Client, uid: string) {
      await clients.doc(id).create({ ...client, owner: uid, deleted: false });
    },

    async ownedClients(uid: string) {
      const snapshot = await clients.where('owner', '==', uid).get();
      return snapshot.docs.filter((doc) => doc.data().deleted === false).map((doc) => {
        const data = doc.data();
        return { id: doc.id, name: data.name, redirects: data.redirects };
      });
    },

    async deleteOwned(id: string, uid: string) {
      return db.runTransaction(async (tx) => {
        const ref = clients.doc(id);
        const data = (await tx.get(ref)).data();
        if (!data || data.owner !== uid || data.deleted !== false) return false;
        tx.set(ref, { deleted: true });
        return true;
      });
    },

    async client(id: string, now: number): Promise<unknown> {
      return db.runTransaction(async (tx) => {
        const ref = clients.doc(id);
        const data = (await tx.get(ref)).data();
        if (!data || data.deleted === true) return null;
        if (data.owner === undefined) {
          if (!(data.expireAt instanceof Timestamp) || data.expireAt.toMillis() <= now) return null;
          tx.update(ref, expires(now + 90 * day));
        }
        return { client_name: data.name, redirect_uris: data.redirects };
      });
    },

    async saveCode(code: string, { grant, ticketExpiresAt, ...details }: Code) {
      await db.runTransaction(async (tx) => {
        if (isOpaque(details.clientId) && (await tx.get(clients.doc(details.clientId))).data()?.deleted === true) {
          throw new OAuthError('invalid_client');
        }
        tx.create(codes.doc(digest(code)), { ...details, ...grant, used: false,
          ...expires(Math.max(details.validUntil, ticketExpiresAt)) });
      });
    },

    async exchangeCode(input: { code: string; clientId: string; redirectUri: string; challenge: string;
      next: string; now: number }): Promise<Grant | null> {
      return db.runTransaction(async (tx) => {
        const ref = codes.doc(digest(input.code));
        const data = (await tx.get(ref)).data();
        if (!data || data.clientId !== input.clientId || data.redirectUri !== input.redirectUri ||
          data.challenge !== input.challenge || typeof data.sid !== 'string') return null;
        if (isOpaque(input.clientId) && (await tx.get(clients.doc(input.clientId))).data()?.deleted === true) return null;
        const grantRef = docGrant(data.sid);
        if (data.used === true) {
          if ((await tx.get(grantRef)).exists) tx.update(grantRef, { revokedAt: Timestamp.fromMillis(input.now) });
          return null;
        }
        if (typeof data.validUntil !== 'number' || data.validUntil <= input.now) return null;
        const grant = activeGrant({ ...data, revokedAt: null }, input.now);
        if (!grant || (await tx.get(docUser(grant.uid))).exists) return null;
        tx.update(ref, { used: true, ...expires(grant.absoluteExpiresAt) });
        tx.create(grantRef, { ...grant, revokedAt: null, ...expires(grant.absoluteExpiresAt) });
        tx.create(refresh.doc(digest(input.next)), refreshData(grant, input.now));
        return grant;
      });
    },

    async rotate(input: { token: string; clientId: string; next: string; now: number;
      scope: Scope | null; checkUser: (grant: Grant) => Promise<boolean> }): Promise<Grant | null> {
      const ref = refresh.doc(digest(input.token));
      // Firebase user lookup stays outside Firestore's retryable transaction.
      const snapshot = (await ref.get()).data();
      if (!snapshot || snapshot.clientId !== input.clientId || typeof snapshot.sid !== 'string') return null;
      const grantRef = docGrant(snapshot.sid);
      const current = activeGrant((await grantRef.get()).data(), input.now);
      if (!current) return null;
      const userActive = snapshot.used === true || await input.checkUser(current);
      return db.runTransaction(async (tx) => {
        const [token, record, blocked] = await tx.getAll(ref, grantRef, docUser(current.uid));
        const data = token?.data();
        const grant = activeGrant(record?.data(), input.now);
        if (!data || !grant || data.clientId !== input.clientId || data.sid !== grant.sid || blocked?.exists !== false) return null;
        if (isOpaque(input.clientId) && (await tx.get(clients.doc(input.clientId))).data()?.deleted === true) return null;
        if (data.used === true || !userActive) {
          tx.update(grantRef, { revokedAt: Timestamp.fromMillis(input.now) });
          return null;
        }
        if (typeof data.validUntil !== 'number' || data.validUntil <= input.now) return null;
        if (input.scope !== null && input.scope !== scopes[0] && input.scope !== grant.scope) {
          throw new OAuthError('invalid_scope');
        }
        tx.update(ref, { used: true, ...expires(grant.absoluteExpiresAt) });
        tx.create(refresh.doc(digest(input.next)), refreshData(grant, input.now));
        return { ...grant, scope: input.scope ?? grant.scope };
      });
    },

    async verifyGrant(sid: string, uid: string, jti: string, now: number) {
      const [record, user, token] = await db.getAll(
        docGrant(sid), docUser(uid), revokedTokens.doc(jti),
      );
      return user?.exists === false && token?.exists === false ? activeGrant(record?.data(), now) : null;
    },

    async revokeRefresh(token: string, clientId: string, now: number) {
      await db.runTransaction(async (tx) => {
        const data = (await tx.get(refresh.doc(digest(token)))).data();
        if (!data || data.clientId !== clientId || typeof data.sid !== 'string') return;
        const ref = docGrant(data.sid);
        const grant = activeGrant((await tx.get(ref)).data(), now);
        if (grant) tx.update(ref, { revokedAt: Timestamp.fromMillis(now) });
      });
    },

    async revokeAccess(jti: string, expiration: number) {
      await revokedTokens.doc(jti).set(expires(expiration));
    },
  };
}
