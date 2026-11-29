import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { RESEARCH_KINDS } from './researchIds';
import type { ResearchItem, ResearchSection } from './researchItems';

function ProgressCard({ label, count, total, note }: {
  label: string;
  count: number;
  total: number;
  note?: string;
}) {
  return (
    <Card className="justify-between gap-3 rounded-md border-cat-border bg-cat-surface p-3 text-cat-fg shadow-none sm:p-4">
      <h3 className="text-sm font-medium">{label}</h3>
      <div className="space-y-2">
        <p className="text-xs text-cat-fg-muted">
          <span className="font-mono text-lg font-semibold text-cat-fg">{count}</span>
          <span className="font-mono"> / {total}</span> 件
        </p>
        <Progress aria-label={label} aria-valuetext={`${count} / ${total} 件`}
          value={total ? count / total * 100 : 0} className="rounded-sm bg-cat-border"
          indicatorClassName="bg-cat-accent motion-reduce:transition-none" />
        {note && <p className="text-xs text-cat-fg-muted">{note}</p>}
      </div>
    </Card>
  );
}

export function ResearchProgress({ items, sections }: {
  items: readonly ResearchItem[];
  sections: readonly ResearchSection[];
}) {
  const verified = items.filter((item) => item.sections.every(({ state }) => state === '検証済み')).length;
  const details = sections.filter(({ kind }) => kind === '詳細確認');
  const descriptions = details.filter((item) => !item.detailConfirmed);
  const checkedDescriptions = descriptions.filter((item) => item.state === '検証済み').length;
  const checkedAttributes = details.filter((item) => item.record?.state === '検証済み').length;

  return (
    <section aria-labelledby="research-progress-title" className="space-y-3">
      <h2 id="research-progress-title" className="text-lg font-semibold">調査の進捗</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        <ProgressCard label="検証済みのパーツ" count={verified} total={items.length} />
        {RESEARCH_KINDS.map((kind) => (
          <ProgressCard key={kind} label={`${kind}の検証済み`}
            count={sections.filter((section) => section.kind === kind && section.state === '検証済み').length}
            total={items.length} />
        ))}
        <ProgressCard label="説明文の追加調査" count={checkedDescriptions} total={descriptions.length}
          note={`追加調査の対象外（確認済み）${details.length - descriptions.length} 件`} />
        <ProgressCard label="回転・スケール・カラー" count={checkedAttributes} total={details.length} />
      </div>
    </section>
  );
}
