import { useState, type FormEvent } from 'react';
import { BUTTON, FIELD } from './controls';
import { labelSchema, type MasterItem } from './researchRecords';
import type { ResearchStore } from './researchStore';

export function ResearchMaster({ kind, items, store, ready }: {
  kind: MasterItem['kind'];
  items: readonly MasterItem[];
  store?: ResearchStore;
  ready: boolean;
}) {
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<MasterItem>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const title = kind === 'connect' ? 'コネクト項目マスター' : 'カテゴリー管理';
  const list = items.filter((item) => item.kind === kind);

  function reset() {
    setDraft('');
    setEditing(undefined);
    setError('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = labelSchema.safeParse(draft);
    if (!ready || !store || pending || !label.success) return;
    if (list.some((item) => item.id !== editing?.id && item.label === label.data)) {
      setError('同じ名前の項目が登録されています。');
      return;
    }
    setPending(true);
    setError('');
    try {
      await store.saveMaster({ id: editing?.id ?? crypto.randomUUID(), kind, label: label.data }, editing?.label);
      reset();
    } catch {
      setError('保存できませんでした。接続と登録済みの項目を確認してください。');
    } finally {
      setPending(false);
    }
  }

  return (
    <details className="rounded border border-cat-border px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium">{title}</summary>
      <form className="my-3 flex flex-wrap items-end gap-2" onSubmit={(event) => void save(event)}>
        <label className="grid gap-1">
          {kind === 'connect' ? '項目名' : 'カテゴリー名'}
          <input className={FIELD} value={draft} maxLength={100} required disabled={!ready || pending}
            onChange={(event) => setDraft(event.target.value)} />
        </label>
        <button type="submit" className={BUTTON} disabled={!ready || pending || !draft.trim()}>
          {editing ? '変更を保存' : '追加'}
        </button>
        {editing && <button type="button" className={BUTTON} onClick={reset} disabled={pending}>キャンセル</button>}
      </form>
      {error && <p role="alert">{error}</p>}
      <ul className="grid gap-1">
        {list.map((item) => (
          <li key={item.id} className="flex items-baseline gap-3">
            <span>{item.label}</span>
            <button type="button" className="text-cat-accent underline disabled:opacity-50"
              aria-label={`${item.label}を編集`} disabled={!ready || pending}
              onClick={() => { setEditing(item); setDraft(item.label); setError(''); }}>編集</button>
          </li>
        ))}
      </ul>
    </details>
  );
}
