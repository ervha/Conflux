import { ReferenceSection } from '@/shell/ReferenceSection';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useState, type FormEvent } from 'react';
import { NAME_LIMIT } from './researchRecords';
import { saveResearchName } from './researchName';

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
    <ReferenceSection headingId="research-name-title" heading="調査で使う名前" className="text-sm">
      {name ? <p>{name}</p> : (
        <form onSubmit={submitName} className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 sm:max-w-xs">
            名前
            <Input className="min-h-10 text-base sm:text-sm" value={draft} maxLength={NAME_LIMIT} required
              onChange={(event) => setDraft(event.target.value)} />
          </label>
          <Button type="submit" disabled={!draft.trim()} variant="outline" className="min-h-10">保存</Button>
        </form>
      )}
      {failed && <p role="alert">名前をブラウザに保存できませんでした。</p>}
    </ReferenceSection>
  );
}
