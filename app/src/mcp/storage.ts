import type { Part } from '@/domain';
import type { ImportedSpace } from '@/data/spaceJson';
import type { Change } from '@/data/changes';
import type { InviteInfo, MemberRole, Role, SpaceContent, SpaceState, TrashedPart } from '@/data/model';

export interface SpaceSummary {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
  readonly state: SpaceState;
}

export interface SpaceSnapshot {
  readonly summary: SpaceSummary;
  readonly content: SpaceContent;
  readonly revisions: ReadonlyMap<string, number>;
  readonly trash: ReadonlyMap<string, TrashedPart>;
}

export interface Mutation<T> {
  readonly changes: readonly Change[];
  readonly result: T;
}

export interface SpaceCreationStore {
  // Persist a new space and reject ID collisions without overwriting an existing space.
  create(uid: string, space: ImportedSpace): Promise<void>;
}

export interface InviteStore {
  list(uid: string, spaceId: string): Promise<readonly InviteInfo[]>;
  create(uid: string, spaceId: string, role: MemberRole): Promise<{
    readonly invite: InviteInfo;
    readonly url: string;
  }>;
}

export interface SpaceDeletionStore {
  // Soft-mark spaces/{spaceId} as deleted and delete its subcollections, owner only.
  delete(uid: string, spaceId: string): Promise<void>;
}

export interface SpaceReadOptions {
  readonly includeParts: boolean;
  readonly includeMemos: boolean;
}

export type MutationSelection =
  | { readonly kind: 'last-part' }
  | { readonly kind: 'parts'; readonly ids: readonly string[] };

export interface SpaceStore {
  readonly spaceCreation?: SpaceCreationStore;
  readonly invites?: InviteStore;
  readonly spaceDeletion?: SpaceDeletionStore;
  list(uid: string): Promise<readonly SpaceSummary[]>;
  read(uid: string, spaceId: string): Promise<SpaceSnapshot>;
  readDetails(uid: string, spaceId: string, options: SpaceReadOptions): Promise<{
    readonly summary: SpaceSummary;
    readonly totalParts: number;
    readonly parts?: readonly Part[];
    readonly memos?: SpaceContent['memos'];
  }>;
  readPart(uid: string, spaceId: string, partId: string): Promise<{ part: Part; rev: number } | undefined>;
  // The adapter must hold the read and commit in the same transaction, or retry on conflict.
  mutate<T>(uid: string, spaceId: string, plan: (space: SpaceSnapshot, now: number) => Mutation<T>, selection?: MutationSelection): Promise<T>;
}

export class ToolError extends Error {
  readonly details: { code: string; message: string } & Record<string, unknown>;

  constructor(details: ToolError['details']) {
    super(details.message);
    this.details = details;
  }
}
