import { Timestamp } from 'firebase/firestore';
import { z } from 'zod';
import type { SpaceContent } from '@/data/model';
import { MAX_PAYLOAD_BYTES, PAYLOAD_ENCODING, SNAPSHOT_VERSION } from './snapshot';

export const versionDetailsSchema = z.object({
  name: z.string().min(1).max(100).refine((name) => name.trim().length > 0),
  note: z.string().max(500).optional(),
});

export const versionMetadataSchema = versionDetailsSchema.extend({
  spaceName: z.string().min(1).max(100),
  partCount: z.int().nonnegative(),
  memoCount: z.int().nonnegative(),
  channelCount: z.int().nonnegative(),
  createdBy: z.string().min(1),
  createdAt: z.instanceof(Timestamp).transform((time) => time.toMillis()),
  snapshotVersion: z.literal(SNAPSHOT_VERSION),
  payloadEncoding: z.literal(PAYLOAD_ENCODING),
  payloadBytes: z.int().positive().max(MAX_PAYLOAD_BYTES),
});

export type VersionDetails = z.infer<typeof versionDetailsSchema>;
export type VersionMetadata = z.infer<typeof versionMetadataSchema> & { readonly id: string };

export interface VersionStorage {
  readonly spaceId: string;
  requireWriter(): Promise<void>;
  list(): Promise<readonly VersionMetadata[]>;
  subscribe(onUpdate: (versions: readonly VersionMetadata[]) => void, onError: (error: Error) => void): () => void;
  loadPayload(id: string): Promise<SpaceContent | null>;
  create(details: VersionDetails, content: SpaceContent): Promise<string>;
  updateMeta(id: string, details: VersionDetails): Promise<void>;
  delete(id: string): Promise<void>;
}
