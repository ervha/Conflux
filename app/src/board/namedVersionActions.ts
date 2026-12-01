import { useRef, useState } from 'react';
import { CONFLUX_FILE_EXTENSION, downloadSpaceFile, randomToken, type SpaceContent } from '@/data';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { recordTelemetryEvent } from '@/telemetry/browser';
import type { DuplicateVersion } from './types';
import type { TemplateStorage } from '@/templates/storage';
import type { VersionDetails, VersionMetadata, VersionStorage } from '@/versions/storage';

type Version = Pick<VersionMetadata, 'id' | 'name'>;

export type VersionAction =
  | { readonly kind: 'save' }
  | { readonly kind: 'edit'; readonly version: VersionMetadata }
  | { readonly kind: 'remove'; readonly version: VersionMetadata }
  | { readonly kind: 'restore'; readonly version: Version; readonly target: SpaceContent };

export function useNamedVersionActions(onDuplicate: DuplicateVersion | undefined, sharedTemplates: TemplateStorage | null) {
  const storage = useSpaceStore((s) => s.versions);
  const auth = useSpaceStore((s) => s.auth);
  const role = useSpaceStore((s) => s.role);
  const cloudCreator = useSpaceStore((s) => s.canCreateCloudSpace);
  const [dialog, setDialog] = useState<{ storage: VersionStorage; action: VersionAction } | null>(null);
  const [failure, setFailure] = useState<{ storage: VersionStorage; message: string } | null>(null);
  const [pending, setPending] = useState<VersionStorage | null>(null);
  const duplicateRetry = useRef(new WeakMap<VersionStorage, Map<string, string>>());
  const inFlight = useRef<VersionStorage | null>(null);

  const action = dialog?.storage === storage ? dialog?.action ?? null : null;
  const canWrite = role === 'owner' || role === 'editor';
  const canDuplicate = cloudCreator && Boolean(onDuplicate);
  const canManage = (version: VersionMetadata) =>
    role === 'owner' || (role === 'editor' && auth.kind !== 'guest' && version.createdBy === auth.uid);

  async function run(operation: (active: VersionStorage) => Promise<void>) {
    if (!storage || inFlight.current === storage) return;
    inFlight.current = storage;
    setPending(storage);
    setFailure(null);
    try {
      await operation(storage);
    } catch (error) {
      if (useSpaceStore.getState().versions === storage) {
        setFailure({ storage, message: error instanceof Error ? error.message : '版の操作に失敗しました。' });
      }
    } finally {
      if (inFlight.current === storage) {
        inFlight.current = null;
        setPending(null);
      }
    }
  }

  function open(action: VersionAction) {
    if (!storage) return;
    setFailure(null);
    setDialog({ storage, action });
  }

  async function load(active: VersionStorage, version: Version) {
    const preview = useSpaceStore.getState().versionPreview;
    const content = preview?.version.id === version.id ? preview.content : await active.loadPayload(version.id);
    if (!content) throw new Error('版が見つかりません。');
    return content;
  }

  return {
    action,
    busy: storage !== null && pending === storage,
    error: failure?.storage === storage ? failure.message : null,
    canWrite,
    canDuplicate,
    canManage,
    clearError: () => setFailure(null),
    cancel: () => {
      setFailure(null);
      setDialog(null);
    },
    save: () => open({ kind: 'save' }),
    edit: (version: VersionMetadata) => open({ kind: 'edit', version }),
    remove: (version: VersionMetadata) => open({ kind: 'remove', version }),
    preview: (version: Version) => run(async () => useSpaceStore.getState().openVersionPreview(version)),
    restore: (version: Version) => run(async (active) => {
      const target = await load(active, version);
      if (useSpaceStore.getState().versions === active) open({ kind: 'restore', version, target });
    }),
    download: (version: Version) => run(async (active) => {
      const content = await load(active, version);
      if (useSpaceStore.getState().versions === active) {
        const templates = sharedTemplates ? await sharedTemplates.list() : [];
        await downloadSpaceFile(content, CONFLUX_FILE_EXTENSION, { templates });
        recordTelemetryEvent('export_conflux');
      }
    }),
    duplicate: (version: Version) => run(async (active) => {
      const content = await load(active, version);
      const state = useSpaceStore.getState();
      if (!onDuplicate || state.versions !== active || !state.canCreateCloudSpace) return;
      const retryIds = duplicateRetry.current.get(active) ?? new Map<string, string>();
      duplicateRetry.current.set(active, retryIds);
      const id = retryIds.get(version.id) ?? randomToken();
      retryIds.set(version.id, id);
      await onDuplicate({ id, content });
      retryIds.delete(version.id);
    }),
    confirm: (details?: VersionDetails) => run(async (active) => {
      if (!action) return;
      const { session, content } = useSpaceStore.getState();
      switch (action.kind) {
        case 'save':
          if (!details) return;
          await active.create(details, content);
          recordTelemetryEvent('version_save');
          break;
        case 'edit':
          if (!details) return;
          await active.updateMeta(action.version.id, details);
          break;
        case 'remove':
          await active.delete(action.version.id);
          break;
        case 'restore': {
          if (!session) return;
          const result = await session.restoreVersion(active, action.version.id, details);
          await result.done;
          recordTelemetryEvent('version_restore');
          break;
        }
      }
      if (useSpaceStore.getState().versions === active) {
        setDialog(null);
        if (action.kind === 'restore') useSpaceStore.getState().closeVersionPreview();
      }
    }),
  };
}

export type VersionControls = ReturnType<typeof useNamedVersionActions>;
