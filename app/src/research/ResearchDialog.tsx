import { Textarea } from '@/components/ui/textarea';
import { useId, useState, type FormEvent } from 'react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ResearchStatusBadge } from './ResearchStatusBadge';
import { BUTTON, FIELD } from './controls';
import type { ResearchItem, ResearchSection } from './researchItems';
import {
  CAPABILITIES, COLORS, OPERATIONS, PRESENCE, resultSchema,
  type MasterItem, type ResearchAction, type ResearchResult,
} from './researchRecords';
import type { ResearchStore } from './researchStore';

function Choice({ label, field, options }: {
  label: string;
  field: string;
  options: readonly string[];
}) {
  return (
    <label className="grid gap-1">
      {label}
      <select name={field} className={FIELD} defaultValue="" required>
        <option value="" disabled>選択してください</option>
        {options.map((option) => <option key={option}>{option}</option>)}
      </select>
    </label>
  );
}

function ResultFields({ item, master }: { item: ResearchSection; master: readonly MasterItem[] }) {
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
          <input name="partType" className={FIELD} maxLength={100} required />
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
          <legend className="font-medium">文献で確認したカテゴリー</legend>
          <p className="text-cat-fg-muted">
            {master.length ? '該当するカテゴリーを選択してください。' : 'カテゴリー管理から登録してください。'}
          </p>
          {master.map(({ id, label }) => (
            <label key={id} className="flex min-h-8 items-center gap-2">
              <input type="checkbox" name="categories" value={id} /> {label}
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
        return [['カテゴリー', result.categories.map(({ label }) => label).join('、') || '該当なし']];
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
  const canSubmit = record?.state === '調査中' && record.assigneeUid === store?.uid && item.assignee === name;
  const canVerify = record?.state === '検証待ち' && item.assignee !== name && record.assigneeUid !== store?.uid;
  const options = master.filter(({ kind }) => kind === (item.kind === 'カテゴリー確認' ? 'category' : 'connect'));

  async function send(action: ResearchAction) {
    if (!store || !ready || !name || pending) return;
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
      <DialogContent showCloseButton={false} className="overscroll-contain rounded-md border-cat-border bg-cat-surface text-cat-fg sm:max-w-xl"
        onCloseAutoFocus={(event) => { event.preventDefault(); restoreFocus(); }}>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-cat-border bg-cat-surface-subtle p-3 sm:p-5">
          <div className="min-w-0 space-y-1">
            <DialogTitle className="text-base wrap-anywhere text-cat-fg">{part.name}</DialogTitle>
            <DialogDescription className="font-mono text-cat-fg-muted">{part.id}</DialogDescription>
          </div>
          <DialogClose className={`${BUTTON} min-h-11 shrink-0 text-sm`}>閉じる</DialogClose>
        </div>
        <div className="grid gap-4 p-3 text-sm sm:p-5">
          <div role="group" aria-label="調査区分" className="grid grid-cols-3 gap-1.5">
            {part.sections.map((section, index) => (
              <button key={section.kind} type="button" aria-pressed={section.kind === kind}
                aria-label={section.kind} aria-describedby={`${sectionId}-${index}`}
                className="flex min-h-16 min-w-0 flex-col items-center justify-between gap-1 rounded-md border
                  border-cat-border bg-cat-surface-subtle px-1 py-2 text-xs leading-tight
                  hover:border-cat-accent focus-visible:outline-2 focus-visible:outline-cat-ring
                  aria-pressed:border-cat-accent aria-pressed:bg-cat-accent-surface aria-pressed:font-semibold
                  aria-pressed:text-cat-accent-fg disabled:opacity-60 transition-colors motion-reduce:transition-none"
                disabled={pending} onClick={() => { setKind(section.kind); setError(''); }}>
                {section.kind}
                <ResearchStatusBadge id={`${sectionId}-${index}`} state={section.state} />
              </button>
            ))}
          </div>
          <div key={kind} className="research-section-content grid min-w-0 gap-4 animate-in fade-in-0 duration-150">
            <p>{item.method}</p>
            {item.assignee && <p>担当者 {item.assignee}</p>}
            {record && 'result' in record && <ResultSummary result={record.result} />}
            {item.evidence && <p className="wrap-anywhere whitespace-pre-wrap">証跡 {item.evidence}</p>}
            {item.verifier && <p>検証者 {item.verifier}</p>}
            {item.date && <p>日付 {item.date}</p>}
            {item.gp !== undefined && <p>GP {item.gp}</p>}
            {item.sg !== undefined && <p>SG {item.sg}</p>}
            {item.state === '未着手' && (
              <button type="button" className={BUTTON} disabled={blocked}
                onClick={() => void send({ kind: 'claim', ...actor })}>担当を表明</button>
            )}
            {canSubmit && (
              <form key={kind} className="grid gap-3" onSubmit={submit}>
                <ResultFields item={item} master={options} />
                <label className="grid gap-1">
                  証跡
                  <Textarea name="evidence" className="text-sm dark:bg-background" maxLength={1000} rows={2} />
                </label>
                <button type="submit" className={BUTTON}
                  disabled={blocked || (item.kind === 'カテゴリー確認' && !options.length)}>結果を送信</button>
              </form>
            )}
            {item.state === '検証待ち' && <p>担当者とは別の人が、自分の名前で結果を検証してください。</p>}
            {canVerify && (
              <button type="button" className={BUTTON} disabled={blocked}
                onClick={() => void send({ kind: 'verify', ...actor })}>検証済みにする</button>
            )}
            {!name && <p>送信するには一覧ページで名前を保存してください。</p>}
            {pending && <p role="status">送信中…</p>}
            {error && <p role="alert">{error}</p>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
