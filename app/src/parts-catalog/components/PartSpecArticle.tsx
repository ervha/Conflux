import { Card } from '@/components/ui/card';
import type { ConnectOptionSpec, ParameterSpec, PartSpecEntry } from '../types';

interface PartSpecArticleProps {
  readonly part: PartSpecEntry;
}

function ConnectOptionList({ items }: { readonly items: readonly ConnectOptionSpec[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((opt) => (
        <li
          key={opt.id}
          className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded border border-border bg-surface-subtle/50 px-2.5 py-1.5 text-sm"
        >
          <span className="text-foreground">
            <span>{opt.label}</span>
            {opt.menuLabel !== null && opt.menuLabel !== opt.label && (
              <span className="ms-2 text-xs text-muted-foreground">
                （選択肢: {opt.menuLabel}）
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ParameterTable({ parameters }: { readonly parameters: readonly ParameterSpec[] }) {
  return (
    <div className="rounded-md border border-border">
      <table className="w-full table-fixed border-collapse text-start text-xs sm:text-sm">
        <thead className="bg-surface-subtle text-xs font-semibold text-muted-foreground">
          <tr className="border-b border-border">
            <th scope="col" className="px-2 py-2 sm:px-3 text-start">
              項目
            </th>
            <th scope="col" className="px-2 py-2 sm:px-3 text-start">
              範囲・選択肢
            </th>
            <th scope="col" className="px-2 py-2 sm:px-3 text-start">
              初期値
            </th>
            <th scope="col" className="px-2 py-2 sm:px-3 text-start">
              シミュレータ反映
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {parameters.map((param) => (
            <tr key={param.key} className="align-top wrap-anywhere">
              <td className="px-2 py-2 sm:px-3">
                <div className="font-medium text-foreground">{param.label}</div>
              </td>
              <td className="px-2 py-2 sm:px-3 tabular-nums text-foreground">
                {param.kind === 'number'
                  ? `${param.min}〜${param.max}${param.unit}`
                  : param.options.map((opt) => opt.label).join(' / ')}
              </td>
              <td className="px-2 py-2 sm:px-3 tabular-nums text-foreground">
                {param.kind === 'number'
                  ? `${param.defaultValue}${param.unit}`
                  : param.defaultLabel}
              </td>
              <td className="px-2 py-2 sm:px-3 text-xs">
                {param.affectsSimulation ? (
                  <span className="font-medium text-foreground">反映する</span>
                ) : (
                  <span className="text-muted-foreground">反映しない（保存のみ）</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PartSpecArticle({ part }: PartSpecArticleProps) {
  const touchableText = part.touchableSupported
    ? `設定可（初期 ${part.initialStates.isTouchable ? 'ON' : 'OFF'}）`
    : '非対応';
  const accessibleText = part.accessibleSupported
    ? `設定可（初期 ${part.initialStates.isAccessible ? 'ON' : 'OFF'}）`
    : '非対応';

  return (
    <Card asChild className="scroll-mt-4 gap-0 p-4 shadow-none sm:p-6">
      <article
        id={`part-${part.id}`}
        aria-labelledby={`heading-${part.id}`}
      >
        <header>
          <h3
            id={`heading-${part.id}`}
            className="text-lg font-semibold leading-snug text-foreground [text-wrap:balance]"
          >
            {part.label}
          </h3>
          <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-foreground [text-wrap:pretty]">
            {part.role}
          </p>
        </header>

        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-md border border-border bg-surface-subtle/60 px-3.5 py-3 text-xs sm:grid-cols-3 xl:grid-cols-6">
          <div>
            <dt className="text-muted-foreground">送信上限</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-foreground">{part.maxSend} 件</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">受信上限（参考）</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-foreground">
              {part.maxReceive} 件
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">初期表示</dt>
            <dd className="mt-0.5 font-medium text-foreground">
              {part.initialStates.isVisible ? '表示' : '非表示'}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">初期有効</dt>
            <dd className="mt-0.5 font-medium text-foreground">
              {part.initialStates.initialDisabled ? '無効（要有効化）' : '有効'}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">初期状態の接触</dt>
            <dd className="mt-0.5 font-medium text-foreground">{touchableText}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">初期状態のアクセス</dt>
            <dd className="mt-0.5 font-medium text-foreground">{accessibleText}</dd>
          </div>
        </dl>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <section aria-label={`${part.label}の送信条件`} className="min-w-0">
            <h4 className="mb-2 text-sm font-semibold text-foreground">
              送信条件（最大 <span className="tabular-nums">{part.maxSend}</span> 件）
            </h4>
            <ConnectOptionList items={part.sendOptions} />
          </section>

          <section aria-label={`${part.label}の受信後の動作`} className="min-w-0 space-y-3">
            <h4 className="text-sm font-semibold text-foreground">受信後の動作</h4>
            {part.specificReceiveOptions.length > 0 && (
              <div>
                <h5 className="mb-1.5 text-xs font-medium text-muted-foreground">固有の受信動作</h5>
                <ConnectOptionList items={part.specificReceiveOptions} />
              </div>
            )}
            <div>
              <h5 className="mb-1.5 text-xs font-medium text-muted-foreground">
                共通の基本・状態制御（<span className="tabular-nums">{part.commonReceiveOptions.length}</span> 件）
              </h5>
              <ConnectOptionList items={part.commonReceiveOptions} />
            </div>
          </section>
        </div>

        <section aria-label={`${part.label}のパラメータ`} className="mt-6">
          <h4 className="mb-2 text-sm font-semibold text-foreground">パラメータ（範囲・初期値）</h4>
          {part.parameters.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              固有パラメータはありません（共通の基本状態とコネクト設定を使用します）。
            </p>
          ) : (
            <ParameterTable parameters={part.parameters} />
          )}
        </section>

        <section aria-label={`${part.label}の使い方の要点`} className="mt-6">
          <h4 className="mb-2 text-sm font-semibold text-foreground">使い方の要点</h4>
          <ul className="max-w-[68ch] list-disc space-y-1 ps-5 text-sm leading-relaxed text-foreground">
            {part.usageNotes.map((note, index) => (
              <li key={index} className="[text-wrap:pretty]">
                {note}
              </li>
            ))}
          </ul>
        </section>
      </article>
    </Card>
  );
}
