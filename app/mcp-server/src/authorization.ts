import { canCreateCloudSpace, type AuthState } from '../../src/data/authState.ts';

interface SpaceAccess {
  readonly ownerUid: string;
  readonly deletedAt: unknown;
  // The document at spaces/{sid}/members/{auth.uid}, if it exists.
  readonly member: { readonly role?: unknown } | null;
}

type SpaceOperation =
  | { readonly kind: 'get-space'; readonly space: SpaceAccess | null }
  | {
      readonly kind: 'list-owned-spaces' | 'read-content' | 'write-content' | 'rename-space'
        | 'delete-space' | 'list-invites' | 'create-invite';
      readonly space: SpaceAccess;
    }
  | {
      readonly kind: 'revoke-invite';
      readonly space: SpaceAccess;
      readonly invite: { readonly revokedAt: unknown } | null;
    }
  | {
      readonly kind: 'purge';
      readonly space: SpaceAccess;
      readonly part: { readonly inTrash: boolean } | null;
    };

type Operation = SpaceOperation
  | { readonly kind: 'create-space'; readonly ownerUid: string }
  | { readonly kind: 'import-space'; readonly ownerUid: string }
  | { readonly kind: 'list-memberships'; readonly memberUid: string };

interface AuthorizationRequest {
  // Auth and resource facts must come from verified identity and trusted snapshots.
  // Recheck them in the transaction that applies the write.
  readonly auth: AuthState;
  readonly operation: Operation;
}

export function authorize({ auth, operation }: AuthorizationRequest): boolean {
  if (auth.kind === 'guest' || !auth.uid) return false;

  if (operation.kind === 'create-space' || operation.kind === 'import-space') {
    return operation.ownerUid === auth.uid && canCreateCloudSpace(auth);
  }
  if (operation.kind === 'list-memberships') return operation.memberUid === auth.uid;
  if (operation.kind === 'get-space' && operation.space === null) return true;

  const space = operation.space;
  if (space === null) return false;

  const owner = space.ownerUid === auth.uid;
  const active = space.deletedAt === null;
  const canRead = active && (owner || space.member !== null);
  const canWrite = active && (owner || space.member?.role === 'editor');

  switch (operation.kind) {
    case 'get-space':
    case 'read-content':
      return canRead;
    case 'write-content':
      return canWrite;
    case 'list-owned-spaces':
    case 'rename-space':
    case 'delete-space':
    case 'create-invite':
      return active && owner;
    case 'list-invites':
      return owner;
    case 'revoke-invite':
      return active && owner && operation.invite?.revokedAt === null;
    case 'purge':
      return (owner || canWrite) && operation.part?.inTrash === true;
  }
}
