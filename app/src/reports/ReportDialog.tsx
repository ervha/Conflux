import { useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { REPORT_CONTENT_LIMIT, REPORT_SUBJECT_LIMIT, reportDraftSchema, type SendReport } from './reportDraft';

type Submission = 'ready' | 'invalid' | 'sending' | 'failed' | 'sent';

export function ReportDialog({ sendReport }: { sendReport?: SendReport }) {
  const [open, setOpen] = useState(false);
  const [submission, setSubmission] = useState<Submission>('ready');
  const sending = useRef(false);
  const subjectId = useId();
  const contentId = useId();

  function changeOpen(next: boolean) {
    if (sending.current) return;
    if (next) setSubmission('ready');
    setOpen(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sendReport || sending.current) return;

    const fields = new FormData(event.currentTarget);
    const draft = reportDraftSchema.safeParse({
      subject: fields.get('subject'),
      content: fields.get('content'),
    });
    if (!draft.success) {
      setSubmission('invalid');
      return;
    }

    sending.current = true;
    setSubmission('sending');
    try {
      await sendReport(draft.data);
      setSubmission('sent');
    } catch {
      setSubmission('failed');
    } finally {
      sending.current = false;
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">問題を報告</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md" showCloseButton={submission !== 'sending'}>
        <DialogHeader>
          <DialogTitle>問題を報告</DialogTitle>
          <DialogDescription>
            連絡先を収集しないため、報告には返信できません。個人を特定できる情報は入力しないでください。
          </DialogDescription>
        </DialogHeader>
        <p role="status" className={submission === 'sent' ? 'p-5 text-sm' : 'sr-only'}>
          {submission === 'sent' && '報告を送信しました。'}
          {submission === 'sending' && '送信中です。'}
        </p>
        {submission === 'sent' ? (
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" autoFocus>フォームを閉じる</Button>
            </DialogClose>
          </DialogFooter>
        ) : (
          <form onSubmit={submit}>
            <div className="space-y-4 p-5">
              <fieldset disabled={!sendReport || submission === 'sending'} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor={subjectId}>件名</Label>
                  <Input id={subjectId} name="subject" required maxLength={REPORT_SUBJECT_LIMIT} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={contentId}>内容</Label>
                  <textarea id={contentId} name="content" rows={5} required maxLength={REPORT_CONTENT_LIMIT}
                    className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50" />
                </div>
              </fieldset>
              {!sendReport && <p className="text-sm">この環境では報告を送信できません。</p>}
              {submission === 'invalid' && <p role="alert" className="text-sm">件名と内容を入力してください。</p>}
              {submission === 'failed' && <p role="alert" className="text-sm">送信できませんでした。時間をおいて、もう一度お試しください。</p>}
            </div>
            <DialogFooter>
              <Button type="submit" disabled={!sendReport || submission === 'sending'}>
                {submission === 'sending' ? '送信中…' : '送信'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
