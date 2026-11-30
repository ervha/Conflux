import { SidebarSection } from '@/shell/SidebarSection';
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
    <Card className="justify-between gap-3 p-3 shadow-none sm:p-4">
      <h3 className="text-sm font-medium">{label}</h3>
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">
          <span className="font-mono text-lg font-semibold text-foreground">{count}</span>
          <span className="font-mono"> / {total}</span> 件
        </p>
        <Progress aria-label={label} aria-valuetext={`${count} / ${total} 件`}
          value={total ? count / total * 100 : 0} indicatorClassName="motion-reduce:transition-none" />
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
    </Card>
  );
}

export function ResearchVerificationProgress({ items, sections = items.flatMap((item) => item.sections), showCompletion = false }: {
  items: readonly ResearchItem[];
  sections?: readonly ResearchSection[];
  showCompletion?: boolean;
}) {
  const verified = items.filter((item) => item.sections.every(({ state }) => state === '検証済み')).length;

  return (
    <>
      {showCompletion && verified === items.length && <p className="col-span-full font-medium">優先調査完了</p>}
      <ProgressCard label="検証済みのパーツ" count={verified} total={items.length} />
      {RESEARCH_KINDS.map((kind) => (
        <ProgressCard key={kind} label={`${kind}の検証済み`}
          count={sections.filter((section) => section.kind === kind && section.state === '検証済み').length}
          total={items.length} />
      ))}
    </>
  );
}

export function ResearchProgress({ items, sections }: {
  items: readonly ResearchItem[];
  sections: readonly ResearchSection[];
}) {
  const details = sections.filter(({ kind }) => kind === '詳細確認');
  const descriptions = details.filter((item) => !item.detailConfirmed);
  const checkedDescriptions = descriptions.filter((item) => item.state === '検証済み').length;
  const checkedAttributes = details.filter((item) => item.record?.state === '検証済み').length;

  return (
    <SidebarSection headingId="research-progress-title" heading="調査の進捗">
      <div className="grid gap-2">
        <ResearchVerificationProgress items={items} sections={sections} />
        <ProgressCard label="説明文の追加調査" count={checkedDescriptions} total={descriptions.length}
          note={`追加調査の対象外（確認済み）${details.length - descriptions.length} 件`} />
        <ProgressCard label="回転・スケール・カラー" count={checkedAttributes} total={details.length} />
      </div>
    </SidebarSection>
  );
}
