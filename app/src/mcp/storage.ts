import type { Change } from '@/data/changes';
import type { Role, SpaceContent, SpaceState, TrashedPart } from '@/data/model';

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

export interface SpaceStore {
  list(uid: string): Promise<readonly SpaceSummary[]>;
  read(uid: string, spaceId: string): Promise<SpaceSnapshot>;
  // The adapter must hold the read and commit in the same transaction, or retry on conflict.
  mutate<T>(uid: string, spaceId: string, plan: (space: SpaceSnapshot, now: number) => Mutation<T>): Promise<T>;
}

export class ToolError extends Error {
  readonly details: { code: string; message: string } & Record<string, unknown>;

  constructor(details: ToolError['details']) {
    super(details.message);
    this.details = details;
  }
}
