import { cn } from 'cn';
import { useState } from 'react';
import type { CubeTypeId } from '@/domain';
import type { ConnectTypeEntry } from '../types';
import { VerificationBadge } from './VerificationBadge';

type ConnectFilterMode = 'all' | 'send' | 'receive' | 'unoffered';

interface ConnectTypesAppendixProps {
  readonly connectTypes: readonly ConnectTypeEntry[];
  readonly partLabelsById: Readonly<Record<CubeTypeId, string>>;
  readonly onPartSelect: (id: CubeTypeId) => void;
}

export function ConnectTypesAppendix({
  connectTypes,
  partLabelsById,
  onPartSelect,
}: ConnectTypesAppendixProps) {
  const [mode, setMode] = useState<ConnectFilterMode>('all');

  const sendCount = connectTypes.filter((c) => c.direction === 'send').length;
  const receiveCount = connectTypes.filter((c) => c.direction === 'receive').length;
  const unofferedCount = connectTypes.filter((c) => !c.offeredInEditor).length;

  const visibleRows = connectTypes.filter((entry) => {
    switch (mode) {
      case 'all':
        return true;
      case 'send':
        return entry.direction === 'send';
      case 'receive':
        return entry.direction === 'receive';
      case 'unoffered':
        return !entry.offeredInEditor;
    }
  });

  const tabClass = (active: boolean) =>
    cn(
      'inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors duration-150 ease-out cursor-pointer',
      active
        ? 'border-cat-accent bg-cat-accent-surface text-cat-accent-fg'
        : 'border-cat-border bg-cat-surface text-cat-fg hover:bg-cat-surface-subtle',
    );

  return (
    <section
      id="connect-types-appendix"
      aria-labelledby="connect-types-heading"
      className="scroll-mt-20 border-t border-cat-border pt-8"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="connect-types-heading"
          className="text-xl font-semibold text-cat-fg [text-wrap:balance]"
        >
          コネクト種別一覧
        </h2>
        <span className="font-mono text-xs tabular-nums text-cat-fg-muted">
          全 {connectTypes.length} 種
        </span>
      </div>

      <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-cat-fg-muted [text-wrap:pretty]">
        app/src/domain/connectTypes.ts に定義された全 {connectTypes.length}{' '}
        種の送信条件・受信動作です。うち {connectTypes.length - unofferedCount}{' '}
        種がパーツ編集画面の選択肢に採用され、残る {unofferedCount}{' '}
        種（切替系・タイマー複合系）は定義のみ存在し選択肢には出ていません。
      </p>

      <div
        role="group"
        aria-label="コネクト種別の表示切替"
        className="mt-4 flex flex-wrap gap-2"
      >
        <button
          type="button"
          aria-pressed={mode === 'all'}
          onClick={() => setMode('all')}
          className={tabClass(mode === 'all')}
        >
          <span>すべて</span>
          <span className="font-mono text-xs tabular-nums text-cat-fg-muted">
            {connectTypes.length}
          </span>
        </button>
        <button
          type="button"
          aria-pressed={mode === 'send'}
          onClick={() => setMode('send')}
          className={tabClass(mode === 'send')}
        >
          <span>送信</span>
          <span className="font-mono text-xs tabular-nums text-cat-fg-muted">{sendCount}</span>
        </button>
        <button
          type="button"
          aria-pressed={mode === 'receive'}
          onClick={() => setMode('receive')}
          className={tabClass(mode === 'receive')}
        >
          <span>受信</span>
          <span className="font-mono text-xs tabular-nums text-cat-fg-muted">
            {receiveCount}
          </span>
        </button>
        <button
          type="button"
          aria-pressed={mode === 'unoffered'}
          onClick={() => setMode('unoffered')}
          className={tabClass(mode === 'unoffered')}
        >
          <span>定義のみ・選択肢未採用</span>
          <span className="font-mono text-xs tabular-nums text-cat-fg-muted">
            {unofferedCount}
          </span>
        </button>
      </div>

      <div className="mt-4 overflow-x-auto rounded-lg border border-cat-border bg-cat-surface">
        <table className="w-full min-w-[42rem] border-collapse text-start text-sm">
          <thead className="bg-cat-surface-subtle text-xs font-semibold text-cat-fg-muted">
            <tr className="border-b border-cat-border">
              <th scope="col" className="w-20 px-3 py-2.5 text-start">
                方向
              </th>
              <th scope="col" className="px-3 py-2.5 text-start">
                表示名・短縮名
              </th>
              <th scope="col" className="px-3 py-2.5 text-start">
                内部 ID
              </th>
              <th scope="col" className="w-36 px-3 py-2.5 text-start">
                確認状態
              </th>
              <th scope="col" className="px-3 py-2.5 text-start">
                対応パーツ
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cat-border">
            {visibleRows.map((entry) => (
              <tr key={entry.id} className="align-top">
                <td className="px-3 py-2.5 text-xs font-medium text-cat-fg whitespace-nowrap">
                  {entry.direction === 'send' ? '送信' : '受信'}
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-medium text-cat-fg">{entry.label}</div>
                  <div className="mt-0.5 text-xs text-cat-fg-muted">
                    短縮: {entry.shortLabel}
                    {entry.menuLabel !== null && entry.menuLabel !== entry.label
                      ? ` / 選択肢: ${entry.menuLabel}`
                      : ''}
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <code className="font-mono text-xs text-cat-fg-muted">{entry.id}</code>
                </td>
                <td className="px-3 py-2.5">
                  <VerificationBadge status={entry.verificationStatus} size="sm" />
                </td>
                <td className="px-3 py-2.5 text-xs leading-relaxed">
                  {!entry.offeredInEditor ? (
                    <span className="text-cat-fg-muted">
                      編集選択肢に未採用（menuLabel: null）
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-x-2.5 gap-y-1">
                      {entry.supportedCubeTypes.map((cubeId) => (
                        <a
                          key={cubeId}
                          href={`#part-${cubeId}`}
                          onClick={(event) => {
                            event.preventDefault();
                            onPartSelect(cubeId);
                          }}
                          className="text-cat-accent underline decoration-cat-border underline-offset-2 hover:decoration-cat-accent"
                        >
                          {partLabelsById[cubeId]}
                        </a>
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
