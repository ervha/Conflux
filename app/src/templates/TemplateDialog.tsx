import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { TEMPLATE_SCOPE_LABEL, type TemplateDialogRequest, type TemplateMetadata } from './templateUi';

const LABELS = {
  create: 'テンプレートを作成',
  edit: 'テンプレートを編集',
  overwrite: 'テンプレートを上書き保存',
  delete: 'テンプレートを削除',
};
const SUBMIT = { create: '作成', edit: '保存', overwrite: '上書き保存', delete: '削除' };

export function TemplateDialog({ request, busy, error, onClose, onSubmit }: {
  readonly request: TemplateDialogRequest;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onClose: () => void;
  readonly onSubmit: (metadata: TemplateMetadata) => void;
}) {
  const initial = request.kind === 'create' ? request.draft : request.entry;
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [tags, setTags] = useState(initial.tags.join('\n'));
  const editsMetadata = request.kind === 'create' || request.kind === 'edit';
  const details = request.kind === 'overwrite'
    ? `「${initial.name}」の中身を選択したパーツで置き換えます。`
    : request.kind === 'delete'
      ? `「${initial.name}」を削除します。`
      : `保存先は「${TEMPLATE_SCOPE_LABEL[request.scope]}」です。`;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent>
        <form onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          onSubmit({
            name: name.trim(),
            description,
            tags: tags === initial.tags.join('\n') ? initial.tags : [...new Set(tags.split('\n').map((tag) => tag.trim()).filter(Boolean))],
          });
        }}>
          <DialogHeader>
            <DialogTitle>{LABELS[request.kind]}</DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">{details}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            {editsMetadata && (
              <div className="grid gap-3">
                <Label className="grid gap-1.5">
                  名前
                  <Input value={name} onChange={(event) => setName(event.target.value)} required maxLength={200} />
                </Label>
                {request.kind === 'edit' && (
                  <>
                    <Label className="grid gap-1.5">
                      説明
                      <Textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} />
                    </Label>
                    <Label className="grid gap-1.5">
                      タグ（1行に1つ）
                      <Textarea value={tags} onChange={(event) => setTags(event.target.value)} />
                    </Label>
                  </>
                )}
              </div>
            )}
            {error && <p role="alert" className="text-destructive">{error}</p>}
          </DialogBody>
          <DialogFooter>
            <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={busy}>キャンセル</Button>
            <Button type="submit" size="sm" variant={request.kind === 'delete' ? 'destructive' : 'default'} disabled={busy || (editsMetadata && !name.trim())}>
              {busy ? '処理中…' : SUBMIT[request.kind]}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
