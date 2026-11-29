import { useState, type FormEvent } from 'react';
import { loadResearchName, saveResearchName } from './researchName';

export function ResearchIdentity() {
  const [name, setName] = useState(loadResearchName);
  const [editing, setEditing] = useState(!name);
  const [draft, setDraft] = useState(name);
  const [notice, setNotice] = useState('');
  const [itemId, setItemId] = useState('');
  const [role, setRole] = useState('担当者');

  function submitName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextName = draft.trim();
    if (!nextName) return;
    setNotice(saveResearchName(nextName) ? '' : '名前をブラウザに保存できませんでした。');
    setName(nextName);
    setEditing(false);
  }

  return (
    <section aria-labelledby="research-name-title" className="space-y-2 text-sm">
      <h2 id="research-name-title" className="font-semibold">調査で使う名前</h2>
      {editing ? (
        <form onSubmit={submitName} className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1">
            名前
            <input className="rounded border border-cat-border-strong bg-cat-surface px-2 py-1"
              value={draft} onChange={(event) => setDraft(event.target.value)} required />
          </label>
          <button type="submit" disabled={!draft.trim()}
            className="rounded border border-cat-border-strong px-3 py-1 disabled:opacity-50">
            保存
          </button>
          {name && <button type="button" onClick={() => setEditing(false)}>キャンセル</button>}
        </form>
      ) : (
        <p className="flex flex-wrap items-baseline gap-3">
          <span>{name}</span>
          <button type="button" className="text-cat-accent underline" onClick={() => {
            setDraft(name);
            setEditing(true);
          }}>名前を変更</button>
        </p>
      )}
      {notice && <p role="alert">{notice}</p>}
      {name && (
        <details className="space-y-2">
          <summary className="w-fit cursor-pointer text-cat-accent">担当表明・結果記録の下書き</summary>
          <div className="flex flex-wrap gap-3">
            <label className="grid gap-1">
              調査項目 ID
              <input className="rounded border border-cat-border-strong bg-cat-surface px-2 py-1"
                value={itemId} onChange={(event) => setItemId(event.target.value)} />
            </label>
            <label className="grid gap-1">
              記録での役割
              <select className="rounded border border-cat-border-strong bg-cat-surface px-2 py-1"
                value={role} onChange={(event) => setRole(event.target.value)}>
                <option>担当者</option>
                <option>検証者</option>
              </select>
            </label>
          </div>
          <label className="grid gap-1">
            下書き
            <textarea className="max-w-lg rounded border border-cat-border-strong bg-cat-surface px-2 py-1"
              readOnly rows={2} value={`調査項目 ID：${itemId.trim()}\n${role}：${name}`} />
          </label>
        </details>
      )}
    </section>
  );
}
