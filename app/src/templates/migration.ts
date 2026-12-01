import { canonical } from '@/data/model';
import { templateDraftSchema, type SavedTemplate, type MigrationTemplateStorage, type LocalMigrationTemplateStorage } from './storage';
import type { MigrationChoice } from '@/data/guest/migrate';

export interface TemplateMigrationCandidate {
  readonly key: string;
  readonly scope: string;
  readonly entry: SavedTemplate;
  readonly sameName: boolean;
}

export async function templateMigrationCandidates(
  sources: readonly { scope: string; storage: MigrationTemplateStorage }[],
  target: MigrationTemplateStorage,
): Promise<TemplateMigrationCandidate[]> {
  const names = new Set((await target.listConfirmed()).map((entry) => entry.name));
  const candidates: TemplateMigrationCandidate[] = [];
  for (const { scope, storage } of sources) {
    for (const entry of await storage.list()) {
      candidates.push({ key: `template:${encodeURIComponent(scope)}:${entry.id}`, scope, entry, sameName: names.has(entry.name) });
    }
  }
  return candidates;
}

async function migrationId(scope: string, id: string, draft: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical([scope, id, draft])));
  return `migration_${Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

export async function migrateTemplate(
  source: LocalMigrationTemplateStorage,
  target: MigrationTemplateStorage,
  candidate: TemplateMigrationCandidate,
  choice: MigrationChoice,
): Promise<boolean> {
  if (choice === 'skip') return false;
  const draft = templateDraftSchema.parse(candidate.entry);
  const id = await migrationId(candidate.scope, candidate.entry.id, draft);
  await target.importIfMissing(draft, id);
  const confirmed = await target.loadConfirmed(id);
  const current = await source.load(candidate.entry.id);
  if (!confirmed || canonical(templateDraftSchema.parse(confirmed)) !== canonical(draft) ||
      !current || canonical(current) !== canonical(candidate.entry)) return false;
  return choice === 'import' ? source.deleteIfUnchanged(candidate.entry) : true;
}
