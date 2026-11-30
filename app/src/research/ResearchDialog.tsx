import { Badge } from '@/components/ui/badge';
import { NativeSelect } from '@/components/ui/native-select';
import { Toggle } from '@/components/ui/toggle';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useId, useState, type FormEvent } from 'react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ResearchStatusBadge } from './ResearchStatusBadge';
import type { ResearchItem, ResearchSection } from './researchItems';
import {
  CAPABILITIES, COLORS, OPERATIONS, PRESENCE, canWithdrawResearch, resultSchema,
  type MasterItem, type ResearchAction, type ResearchResult,
} from './researchRecords';
import { getProvisionalSubcategories } from './provisionalSubcategories';
import type { ResearchStore } from './researchStore';

function Choice({ label, field, options }: {
  label: string;
  field: string;
  options: readonly string[];
}) {
  return (
    <label className="grid gap-1">
      {label}
      <NativeSelect name={field} className="min-h-10 text-base sm:text-sm" defaultValue="" required>
        <option value="" disabled>選択してください</option>
        {options.map((option) => <option key={option}>{option}</option>)}
      </NativeSelect>
    </label>
  );
}

function ResultFields({ item, master, provisionalLabels }: {
  item: ResearchSection;
  master: readonly MasterItem[];
  provisionalLabels?: readonly string[];
}) {
  switch (item.kind) {
    case '詳細確認':
      return <>
        {item.detailConfirmed ? <p>説明文・従来の属性は確認済み</p> : (
          <label className="grid gap-1">
            説明文・従来の属性
            <Textarea name="description" className="text-sm dark:bg-background" required maxLength={4000} rows={4} />
          </label>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Choice label="回転" field="rotation" options={CAPABILITIES} />
          <Choice label="スケール" field="scale" options={CAPABILITIES} />
          <Choice label="カラー" field="color" options={COLORS} />
        </div>
      </>;
    case 'コネクト対応チェック':
      return <>
        <label className="grid gap-1">
          パーツ種別
          <Input name="partType" className="min-h-10 text-base sm:text-sm" maxLength={100} required />
        </label>
        <Choice label="パーツ種別のユーザー操作" field="operation" options={OPERATIONS} />
        <fieldset className="space-y-2">
          <legend className="font-medium">コネクトで設定できる項目</legend>
          {master.map(({ id, label }) => <Choice key={id} label={label} field={id} options={PRESENCE} />)}
        </fieldset>
      </>;
    case 'カテゴリー確認':
      return (
        <fieldset className="space-y-2">
          <legend className="font-medium">文献で確認したサブカテゴリー</legend>
          <p className="text-muted-foreground">
            {master.length ? '該当するサブカテゴリーを選択してください。' : 'サブカテゴリー管理から登録してください。'}
          </p>
          {master.map(({ id, label }) => (
            <label key={id} className="flex min-h-8 items-center gap-2">
              <input type="checkbox" name="categories" value={id} defaultChecked={provisionalLabels?.includes(label)} /> {label}
            </label>
          ))}
        </fieldset>
      );
  }
}

function readResult(item: ResearchSection, master: readonly MasterItem[], data: FormData): ResearchResult {
  const { kind } = item;
  if (kind === '詳細確認') {
    return resultSchema.parse({
      kind,
      description: item.detailConfirmed ? '' : data.get('description'),
      rotation: data.get('rotation'),
      scale: data.get('scale'),
      color: data.get('color'),
    });
  }
  if (kind === 'コネクト対応チェック') {
    return resultSchema.parse({
      kind,
      partType: data.get('partType'),
      operation: data.get('operation'),
      options: master.map(({ id, label }) => ({ id, label, presence: data.get(id) })),
    });
  }
  const selected = data.getAll('categories');
  return resultSchema.parse({
    kind,
    categories: master.filter(({ id }) => selected.includes(id)).map(({ id, label }) => ({ id, label })),
  });
}

export function ResultSummary({ result }: { result: ResearchResult }) {
  function fields(): [string, string][] {
    switch (result.kind) {
      case '詳細確認':
        return [
          ...(result.description ? [['説明文・従来の属性', result.description] satisfies [string, string]] : []),
          ['回転', result.rotation], ['スケール', result.scale], ['カラー', result.color],
        ];
      case 'コネクト対応チェック':
        return [
          ['パーツ種別', result.partType], ['パーツ種別のユーザー操作', result.operation],
          ...result.options.map(({ label, presence }): [string, string] => [label, presence]),
        ];
      case 'カテゴリー確認':
        return [['サブカテゴリー', result.categories.map(({ label }) => label).join('、') || '該当なし']];
    }
  }

  return (
    <dl className="space-y-2">
      {fields().map(([label, value], index) => (
        <div key={index} className="grid gap-0.5">
          <dt className="font-medium">{label}</dt>
          <dd className="wrap-anywhere whitespace-pre-wrap">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ResearchDialog({ part, initialKind, name, master, store, ready, open, onClose, restoreFocus }: {
  part: ResearchItem;
  initialKind: ResearchSection['kind'];
  name: string;
  master: readonly MasterItem[];
  store?: ResearchStore;
  ready: boolean;
  open: boolean;
  onClose: () => void;
  restoreFocus: () => void;
}) {
  const sectionId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [kind, setKind] = useState(initialKind);
  const item = part.sections.find((section) => section.kind === kind);
  if (!item) return null;
  const record = item.record;
  const isAdmin = store?.isAdmin === true;
  const canSubmit = !isAdmin && record?.state === '調査中' && record.assigneeUid === store?.uid && item.assignee === name;
  const canVerify = !isAdmin && record?.state === '検証待ち' && item.assignee !== name && record.assigneeUid !== store?.uid;
  const options = master.filter(({ kind }) => kind === (item.kind === 'カテゴリー確認' ? 'category' : 'connect'));

  const provisional = item.kind === 'カテゴリー確認' && !(record && 'result' in record)
    ? getProvisionalSubcategories(part.id)
    : undefined;

  async function send(action: ResearchAction) {
    if (!store || !ready || pending || (action.kind !== 'withdraw' && (isAdmin || !name))) return;
    setPending(true);
    setError('');
    try {
      await store.send(action);
      onClose();
    } catch {
      setError('送信できませんでした。接続と一覧の最新の状態を確認してください。');
    } finally {
      setPending(false);
    }
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const data = new FormData(event.currentTarget);
      const result = readResult(item, options, data);
      if (result.kind === '詳細確認' && !item.detailConfirmed && !result.description) {
        setError('説明文・従来の属性を入力してください。');
        return;
      }
      void send({ kind: 'submit', id: part.id, section: item.kind, name, result, evidence: String(data.get('evidence') ?? '') });
    } catch {
      setError('入力内容を確認してください。');
    }
  };

  const actor = { id: part.id, section: item.kind, name };
  const blocked = pending || !ready || !name;
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent showCloseButton={false} className="overscroll-contain rounded-md border-border bg-card text-foreground sm:max-w-xl"
        onCloseAutoFocus={(event) => { event.preventDefault(); restoreFocus(); }}>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-border bg-surface-subtle p-3 sm:p-5">
          <div className="min-w-0 space-y-1">
            <DialogTitle className="text-base wrap-anywhere text-foreground">{part.name}</DialogTitle>
            <DialogDescription className="font-mono text-muted-foreground">{part.id}</DialogDescription>
          </div>
          <DialogClose asChild><Button type="button" variant="outline" className="min-h-11">閉じる</Button></DialogClose>
        </div>
        <div className="grid gap-4 p-3 text-sm sm:p-5">
          <div role="group" aria-label="調査区分" className="grid grid-cols-3 gap-1.5">
            {part.sections.map((section, index) => (
              <Toggle key={section.kind} type="button" variant="outline" pressed={section.kind === kind}
                aria-label={section.kind} aria-describedby={`${sectionId}-${index}`}
                className="h-auto min-h-16 min-w-0 flex-col justify-between px-1 py-2 text-center leading-tight whitespace-normal text-balance"
                disabled={pending} onClick={() => { setKind(section.kind); setError(''); }}>
                {section.kind}
                <ResearchStatusBadge id={`${sectionId}-${index}`} state={section.state} />
              </Toggle>
            ))}
          </div>
          <div key={kind} className="grid min-w-0 gap-4 animate-in fade-in-0 duration-150 motion-reduce:animate-none">
            <p>{item.method}</p>
            {provisional && (
              <div className="grid gap-1">
                <p className="flex items-center gap-2">
                  <Badge variant="warning">仮</Badge>
                  {provisional.subcategories.join('、')}
                </p>
                <p className="text-muted-foreground">根拠 {provisional.basis}</p>
              </div>
            )}
            {item.assignee && <p>担当者 {item.assignee}</p>}
            {record && 'result' in record && <ResultSummary result={record.result} />}
            {item.evidence && <p className="wrap-anywhere whitespace-pre-wrap">証跡 {item.evidence}</p>}
            {item.verifier && <p>検証者 {item.verifier}</p>}
            {item.date && <p>日付 {item.date}</p>}
            {item.gp !== undefined && <p>GP {item.gp}</p>}
            {item.sg !== undefined && <p>SG {item.sg}</p>}
            {!isAdmin && item.state === '未着手' && (
              <Button type="button" variant="outline" className="min-h-10" disabled={blocked}
                onClick={() => void send({ kind: 'claim', ...actor })}>担当を表明</Button>
            )}
            {canSubmit && (item.kind !== 'カテゴリー確認' || ready) && (
              <form key={kind} className="grid gap-3" onSubmit={submit}>
                <ResultFields item={item} master={options} provisionalLabels={provisional?.subcategories} />
                <label className="grid gap-1">
                  証跡
                  <Textarea name="evidence" className="text-sm dark:bg-background" maxLength={1000} rows={2} />
                </label>
                <Button type="submit" variant="outline" className="min-h-10"
                  disabled={blocked || (item.kind === 'カテゴリー確認' && !options.length)}>結果を送信</Button>
              </form>
            )}
            {record && (isAdmin || record.assigneeUid === store?.uid) && (
              <div className="grid gap-2">
                {record.state === '検証待ち' && <p>担当表明を取り消すと、提出した記録も取り下げます。</p>}
                {record.state === '検証済み' && <p>検証済みのため、担当表明は取り消せません。</p>}
                <Button type="button" variant="outline" className="min-h-10"
                  disabled={pending || !ready || !canWithdrawResearch(record, store?.uid, isAdmin)}
                  onClick={() => void send({ kind: 'withdraw', id: part.id, section: item.kind })}>
                  担当表明を取り消す
                </Button>
              </div>
            )}
            {!isAdmin && item.state === '検証待ち' && <p>担当者とは別の人が、自分の名前で結果を検証してください。</p>}
            {canVerify && (
              <Button type="button" variant="outline" className="min-h-10" disabled={blocked}
                onClick={() => void send({ kind: 'verify', ...actor })}>検証済みにする</Button>
            )}
            {!isAdmin && !name && <p>送信するには一覧ページで名前を保存してください。</p>}
            {pending && <p role="status">送信中…</p>}
            {error && <p role="alert">{error}</p>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
