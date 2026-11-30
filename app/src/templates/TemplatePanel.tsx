import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SidebarSection } from '@/shell/SidebarSection';
import type { SavedTemplate, TemplateStorage } from './storage';
import { filterTemplates, templateErrorMessage, TEMPLATE_READ_ONLY, type TemplateScope } from './templateUi';

interface TemplatePanelProps {
  readonly scope: TemplateScope;
  readonly onScopeChange: (scope: TemplateScope) => void;
  readonly personal: TemplateStorage;
  readonly shared: TemplateStorage | null;
  readonly revision: number;
  readonly canEdit: boolean;
  readonly hasSelection: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly notice: string | null;
  readonly onDismissError: () => void;
  readonly onClose: () => void;
  readonly onImportFile: (file: File) => void;
  readonly onExportFile: (entry: SavedTemplate) => void;
  readonly onCreate: () => void;
  readonly onApply: (entry: SavedTemplate, mode: 'center' | 'pointer') => void;
  readonly onChange: (entry: SavedTemplate, action: 'overwrite' | 'edit' | 'delete' | 'copy') => void;
}

type Listing =
  | { kind: 'ready'; entries: readonly SavedTemplate[] }
  | { kind: 'error'; message: string };

function TemplateList({ storage, query, revision, scope, canEdit, hasSelection, shared, busy, onApply, onChange, onExportFile }: Pick<
  TemplatePanelProps, 'revision' | 'scope' | 'canEdit' | 'hasSelection' | 'shared' | 'busy' | 'onApply' | 'onChange' | 'onExportFile'
> & { readonly storage: TemplateStorage; readonly query: string }) {
  const [result, setResult] = useState<{ storage: TemplateStorage; listing: Listing } | null>(null);
  const listing = result?.storage === storage ? result.listing : null;
  const listRevision = storage.subscribe ? 0 : revision;
  useEffect(() => {
    let active = true;
    const update = (entries: readonly SavedTemplate[]) => {
      if (active) setResult({ storage, listing: { kind: 'ready', entries } });
    };
    const fail = (error: unknown) => {
      if (active) {
        setResult({ storage, listing: { kind: 'error', message: templateErrorMessage(error, 'テンプレートを読み込めませんでした。') } });
      }
    };
    const unsubscribe = storage.subscribe?.(update, fail);
    if (!storage.subscribe) void storage.list().then(update, fail);
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [storage, listRevision]);

  if (!listing) return <p role="status">テンプレートを読み込み中です。</p>;
  if (listing.kind === 'error') return <p role="alert" className="text-destructive">{listing.message}</p>;

  const entries = filterTemplates(listing.entries, query);
  if (entries.length === 0) {
    return <p className="text-muted-foreground">{query.trim() ? '条件に合うテンプレートがありません。' : 'テンプレートがありません。'}</p>;
  }

  return (
    <ul className="space-y-2">
      {entries.map((entry) => (
        <li key={entry.id} className="space-y-2 rounded-md border bg-background p-3 [overflow-wrap:anywhere]">
          <h3 className="text-sm font-semibold">{entry.name}</h3>
          {entry.description && <p className="whitespace-pre-wrap text-muted-foreground">{entry.description}</p>}
          {entry.tags.length > 0 && <p className="text-muted-foreground">{entry.tags.join(' · ')}</p>}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={entry.name}>
            <Button size="sm" onClick={() => onApply(entry, 'pointer')} disabled={!canEdit || busy}>配置する</Button>
            <Button size="sm" variant="outline" onClick={() => onApply(entry, 'center')} disabled={!canEdit || busy}>中央に適用</Button>
            <Button size="sm" variant="outline" onClick={() => onChange(entry, 'overwrite')} disabled={!canEdit || !hasSelection || busy}>上書き保存</Button>
            <Button size="sm" variant="outline" onClick={() => onChange(entry, 'edit')} disabled={!canEdit || busy}>編集</Button>
            <Button size="sm" variant="outline" onClick={() => onChange(entry, 'delete')} disabled={!canEdit || busy}>削除</Button>
            <Button size="sm" variant="outline" onClick={() => onExportFile(entry)} disabled={busy}>書き出す</Button>
            {shared && (
              <Button size="sm" variant="outline" onClick={() => onChange(entry, 'copy')} disabled={busy || (scope === 'personal' && !canEdit)}>
                {scope === 'personal' ? '共有へコピー' : '個人へコピー'}
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function TemplatePanel({ onClose, onCreate, onScopeChange, personal, shared, scope, ...props }: TemplatePanelProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const importDisabled = props.busy || (scope === 'shared' && !props.canEdit);
  const [query, setQuery] = useState('');
  return (
    <SidebarSection
      heading="テンプレート"
      headingId="board-templates-title"
      action={<Button type="button" variant="ghost" size="sm" onClick={onClose}>閉じる</Button>}
      className="h-full space-y-3 overflow-y-auto overscroll-contain p-3 text-xs"
    >
      <Tabs value={scope} onValueChange={(value) => onScopeChange(value === 'shared' && shared ? 'shared' : 'personal')}>
        <TabsList aria-label="保存先">
          <TabsTrigger value="personal">個人</TabsTrigger>
          {shared && <TabsTrigger value="shared">共有</TabsTrigger>}
        </TabsList>
        <Input type="search" aria-label="テンプレートを検索" placeholder="名前・説明・タグで検索" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="flex flex-wrap gap-1.5">
          <Button type="button" size="sm" variant="outline" onClick={() => fileInput.current?.click()} disabled={importDisabled}>
            読み込む
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,.conflux,application/json"
            aria-label="テンプレートファイルを選択"
            hidden
            disabled={importDisabled}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file && !importDisabled) props.onImportFile(file);
            }}
          />
          <Button type="button" size="sm" variant="outline" onClick={onCreate} disabled={props.busy || !props.hasSelection || (scope === 'shared' && !props.canEdit)}>
            選択中のパーツから作成
          </Button>
        </div>
        {!props.hasSelection && <p className="text-muted-foreground">作成・上書き保存にはパーツの選択が必要です。</p>}
        {!props.canEdit && <p className="text-muted-foreground">
          {TEMPLATE_READ_ONLY} {shared && '共有への保存・コピー・読み込みには編集権限が必要です。'}
        </p>}
        {props.error && (
          <div role="alert" className="flex items-center justify-between gap-2 rounded-md border bg-board-danger-subtle p-2 text-board-danger-ink">
            <span>{props.error}</span>
            <Button variant="ghost" size="xs" onClick={props.onDismissError}>閉じる</Button>
          </div>
        )}
        {props.notice && <p role="status" className="text-muted-foreground">{props.notice}</p>}
        <TabsContent value={scope}>
          <TemplateList key={scope} {...props} scope={scope} storage={scope === 'shared' && shared ? shared : personal} query={query} shared={shared} />
        </TabsContent>
      </Tabs>
    </SidebarSection>
  );
}
