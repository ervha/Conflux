import { Toggle } from '@/components/ui/toggle';
import { useState } from 'react';
import type { CubeTypeId } from '@/domain';
import type { ConnectTypeEntry } from '../types';

type ConnectFilterMode = 'all' | 'send' | 'receive';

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

  const visibleRows = connectTypes.filter((entry) => {
    switch (mode) {
      case 'all':
        return true;
      case 'send':
        return entry.direction === 'send';
      case 'receive':
        return entry.direction === 'receive';
    }
  });

  return (
    <section
      id="connect-types-appendix"
      aria-labelledby="connect-types-heading"
      className="scroll-mt-20 border-t border-border pt-8"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="connect-types-heading"
          className="text-xl font-semibold text-foreground [text-wrap:balance]"
        >
          コネクト種別一覧
        </h2>
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          全 {connectTypes.length} 種
        </span>
      </div>

      <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-muted-foreground [text-wrap:pretty]">
        コネクトの送信条件と受信後の動作を、対応するパーツとあわせて確認できます。
      </p>

      <div
        role="group"
        aria-label="コネクト種別の表示切替"
        className="mt-4 flex flex-wrap gap-2"
      >
        <Toggle
          type="button"
          variant="outline"
          pressed={mode === 'all'}
          onClick={() => setMode('all')}
          className="min-h-10"
        >
          <span>すべて</span>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {connectTypes.length}
          </span>
        </Toggle>
        <Toggle
          type="button"
          variant="outline"
          pressed={mode === 'send'}
          onClick={() => setMode('send')}
          className="min-h-10"
        >
          <span>送信</span>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">{sendCount}</span>
        </Toggle>
        <Toggle
          type="button"
          variant="outline"
          pressed={mode === 'receive'}
          onClick={() => setMode('receive')}
          className="min-h-10"
        >
          <span>受信</span>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {receiveCount}
          </span>
        </Toggle>
      </div>

      <div className="mt-4 rounded-lg border border-border bg-card">
        <table className="w-full table-fixed border-collapse text-start text-sm">
          <thead className="bg-surface-subtle text-xs font-semibold text-muted-foreground">
            <tr className="border-b border-border">
              <th scope="col" className="w-12 px-2 py-2.5 text-start sm:w-16 sm:px-3">
                方向
              </th>
              <th scope="col" className="w-[36%] px-2 py-2.5 text-start sm:px-3">
                表示名・短縮名
              </th>
              <th scope="col" className="px-2 py-2.5 sm:px-3 text-start">
                対応パーツ
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {visibleRows.map((entry) => (
              <tr key={entry.id} className="align-top wrap-anywhere">
                <td className="px-2 py-2.5 sm:px-3 text-xs font-medium text-foreground whitespace-nowrap">
                  {entry.direction === 'send' ? '送信' : '受信'}
                </td>
                <td className="px-2 py-2.5 sm:px-3">
                  <div className="font-medium text-foreground">{entry.label}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    短縮: {entry.shortLabel}
                    {entry.menuLabel !== null && entry.menuLabel !== entry.label
                      ? ` / 選択肢: ${entry.menuLabel}`
                      : ''}
                  </div>
                </td>
                <td className="px-2 py-2.5 sm:px-3 text-xs leading-relaxed">
                  {!entry.offeredInEditor ? (
                    <span className="text-muted-foreground">
                      エディタでは選択できません
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-x-2.5 gap-y-1 [&_a]:max-w-full">
                      {entry.supportedCubeTypes.map((cubeId) => (
                        <a
                          key={cubeId}
                          href={`#part-${cubeId}`}
                          onClick={(event) => {
                            event.preventDefault();
                            onPartSelect(cubeId);
                          }}
                          className="text-ring underline decoration-border underline-offset-2 hover:decoration-ring"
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
