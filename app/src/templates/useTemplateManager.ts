import { useMemo, useRef, useState } from 'react';
import { orderedParts, toChannelMemos } from '@/data';
import { useBoardStore } from '@/stores/useBoardStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { recordTelemetryEvent } from '@/telemetry/browser';
import type { SavedTemplate, TemplateStorage } from './storage';
import { downloadTemplateFile, importedTemplateName, readTemplateFile } from './templateFile';
import { extractTemplate } from './template';
import {
  templateDraft, templateErrorMessage, TEMPLATE_READ_ONLY, TEMPLATE_SCOPE_LABEL, type TemplateDialogRequest, type TemplateMetadata, type TemplateScope,
} from './templateUi';

export function useTemplateManager(personal: TemplateStorage | undefined, shared: TemplateStorage | null) {
  const session = useSpaceStore((state) => state.session);
  const context = useMemo(() => ({ personal, shared, session }), [personal, shared, session]);
  const [scopeRequest, setScopeRequest] = useState<{ context: typeof context; value: TemplateScope }>();
  const [dialog, setDialog] = useState<{ context: typeof context; request: TemplateDialogRequest }>();
  const [failure, setFailure] = useState<{ context: typeof context; message: string }>();
  const [notice, setNotice] = useState<{ context: typeof context; message: string }>();
  const [pending, setPending] = useState<typeof context>();
  const inFlight = useRef<typeof context>(undefined);
  const [revision, setRevision] = useState(0);
  const scope = scopeRequest?.context === context ? scopeRequest.value : 'personal';
  const request = dialog?.context === context ? dialog.request : null;

  function report(error: unknown, fallback = 'テンプレートを操作できませんでした。') {
    setFailure({ context, message: templateErrorMessage(error, fallback) });
  }

  function storageFor(target: TemplateScope, requiresEdit: boolean) {
    const board = useSpaceStore.getState();
    if (board.session !== session) throw new Error('別のスペースへ切り替わりました。');
    if (requiresEdit && !board.canEdit) throw new Error(TEMPLATE_READ_ONLY);
    const storage = target === 'shared' ? shared : personal;
    if (!storage) throw new Error('この保存先を操作する権限がありません。');
    return storage;
  }

  function selectedTemplate() {
    const { content } = useSpaceStore.getState();
    const ids = new Set(useBoardStore.getState().nodes.filter((node) => node.selected).map((node) => node.id));
    const parts = orderedParts(content);
    return {
      template: extractTemplate(parts, ids, toChannelMemos(content.memos)),
      name: parts.find((part) => ids.has(part.id))?.name ?? '',
    };
  }

  function open(request: TemplateDialogRequest) {
    setFailure(undefined);
    setNotice(undefined);
    setDialog({ context, request });
  }

  function create(target: TemplateScope) {
    try {
      storageFor(target, target === 'shared');
      const { name, template } = selectedTemplate();
      open({ kind: 'create', scope: target, draft: { name, description: '', tags: [], template } });
    } catch (error) {
      report(error);
    }
  }

  async function mutate(operation: () => Promise<unknown>, success?: string) {
    if (inFlight.current === context) return;
    inFlight.current = context;
    setPending(context);
    setFailure(undefined);
    setNotice(undefined);
    try {
      await operation();
      if (success) setNotice({ context, message: success });
      setRevision((value) => value + 1);
      setDialog((previous) => previous?.context === context ? undefined : previous);
    } catch (error) {
      report(error);
    } finally {
      if (inFlight.current === context) inFlight.current = undefined;
      setPending((previous) => previous === context ? undefined : previous);
    }
  }

  function change(entry: SavedTemplate, action: 'overwrite' | 'edit' | 'delete' | 'copy') {
    try {
      if (action === 'copy') {
        const target = scope === 'personal' ? 'shared' : 'personal';
        const storage = storageFor(target, target === 'shared');
        void mutate(() => storage.save(templateDraft(entry)), `「${TEMPLATE_SCOPE_LABEL[target]}」にコピーしました。`);
        return;
      }
      storageFor(scope, true);
      if (action === 'overwrite') {
        open({ kind: action, scope, entry, template: selectedTemplate().template });
      } else {
        open({ kind: action, scope, entry });
      }
    } catch (error) {
      report(error);
    }
  }

  function importFile(file: File) {
    void mutate(async () => {
      const requiresEdit = scope === 'shared';
      const storage = storageFor(scope, requiresEdit);
      const draft = await readTemplateFile(file);
      const name = importedTemplateName(draft.name, await storage.list());
      await storageFor(scope, requiresEdit).save({ ...draft, name });
    }, `「${TEMPLATE_SCOPE_LABEL[scope]}」にテンプレートを読み込みました。`);
  }

  function exportFile(entry: SavedTemplate) {
    setFailure(undefined);
    setNotice(undefined);
    try {
      downloadTemplateFile(entry);
      setNotice({ context, message: 'テンプレートを書き出しました。' });
    } catch {
      setFailure({ context, message: 'テンプレートの書き出しに失敗しました。' });
    }
  }

  function submit(metadata: TemplateMetadata) {
    if (!request) return;
    void mutate(async () => {
      const target = request.scope;
      const requiresEdit = request.kind !== 'create' || target === 'shared';
      const storage = storageFor(target, requiresEdit);
      switch (request.kind) {
        case 'create':
          await storage.save({ ...request.draft, ...metadata });
          recordTelemetryEvent('template_save');
          return;
        case 'delete':
          await storage.delete(request.entry.id);
          return;
        case 'edit':
        case 'overwrite': {
          const current = await storage.load(request.entry.id);
          if (!current) throw new Error('テンプレートが見つかりません。');
          storageFor(target, requiresEdit);
          const draft = templateDraft(current);
          await storage.save(
            request.kind === 'edit' ? { ...draft, ...metadata } : { ...draft, template: request.template },
            current.id,
          );
          if (request.kind === 'overwrite') recordTelemetryEvent('template_save');
        }
      }
    });
  }

  return {
    scope,
    setScope: (value: TemplateScope) => setScopeRequest({ context, value }),
    request,
    busy: pending === context,
    error: failure?.context === context ? failure.message : null,
    revision,
    notice: notice?.context === context ? notice.message : null,
    create,
    change,
    importFile,
    exportFile,
    submit,
    report,
    clearError: () => setFailure(undefined),
    closeDialog: () => { setDialog(undefined); setFailure(undefined); },
  };
}
