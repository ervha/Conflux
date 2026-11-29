import { useState, type FormEvent } from 'react';
import { NAME_LIMIT } from './researchRecords';
import { saveResearchName } from './researchName';
import { BUTTON, FIELD } from './controls';

export function ResearchIdentity({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const [draft, setDraft] = useState('');
  const [failed, setFailed] = useState(false);

  function submitName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextName = draft.trim();
    if (!nextName || nextName.length > NAME_LIMIT) return;
    setFailed(!saveResearchName(nextName));
    onSave(nextName);
  }

  return (
    <section aria-labelledby="research-name-title" className="space-y-2 text-sm">
      <h2 id="research-name-title" className="font-semibold">調査で使う名前</h2>
      {name ? <p>{name}</p> : (
        <form onSubmit={submitName} className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1">
            名前
            <input className={FIELD} value={draft} maxLength={NAME_LIMIT} required
              onChange={(event) => setDraft(event.target.value)} />
          </label>
          <button type="submit" disabled={!draft.trim()} className={BUTTON}>保存</button>
        </form>
      )}
      {failed && <p role="alert">名前をブラウザに保存できませんでした。</p>}
    </section>
  );
}
