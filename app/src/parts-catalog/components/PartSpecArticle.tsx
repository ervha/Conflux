import { VERIFICATION_ASPECT_LABELS, VERIFICATION_ASPECT_ORDER } from '../supplements';
import type { ConnectOptionSpec, ParameterSpec, PartSpecEntry } from '../types';
import { VerificationBadge } from './VerificationBadge';

interface PartSpecArticleProps {
  readonly part: PartSpecEntry;
}

function ConnectOptionList({ items }: { readonly items: readonly ConnectOptionSpec[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((opt) => (
        <li
          key={opt.id}
          className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded border border-cat-border bg-cat-surface-subtle/50 px-2.5 py-1.5 text-sm"
        >
          <span className="text-cat-fg">
            <span>{opt.label}</span>
            {opt.menuLabel !== null && opt.menuLabel !== opt.label && (
              <span className="ms-2 text-xs text-cat-fg-muted">
                （選択肢: {opt.menuLabel}）
              </span>
            )}
          </span>
          <code className="font-mono text-xs text-cat-fg-muted">{opt.id}</code>
        </li>
      ))}
    </ul>
  );
}

function ParameterTable({ parameters }: { readonly parameters: readonly ParameterSpec[] }) {
  return (
    <div className="overflow-x-auto rounded-md border border-cat-border">
      <table className="w-full min-w-[32rem] border-collapse text-start text-sm">
        <thead className="bg-cat-surface-subtle text-xs font-semibold text-cat-fg-muted">
          <tr className="border-b border-cat-border">
            <th scope="col" className="px-3 py-2 text-start">
              項目
            </th>
            <th scope="col" className="px-3 py-2 text-start">
              範囲・選択肢
            </th>
            <th scope="col" className="px-3 py-2 text-start">
              初期値
            </th>
            <th scope="col" className="px-3 py-2 text-start">
              シミュレータ反映
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-cat-border">
          {parameters.map((param) => (
            <tr key={param.key} className="align-top">
              <td className="px-3 py-2">
                <div className="font-medium text-cat-fg">{param.label}</div>
                <code className="font-mono text-xs text-cat-fg-muted">{param.key}</code>
              </td>
              <td className="px-3 py-2 tabular-nums text-cat-fg">
                {param.kind === 'number'
                  ? `${param.min}〜${param.max}${param.unit}`
                  : param.options.map((opt) => opt.label).join(' / ')}
              </td>
              <td className="px-3 py-2 tabular-nums text-cat-fg whitespace-nowrap">
                {param.kind === 'number'
                  ? `${param.defaultValue}${param.unit}`
                  : param.defaultLabel}
              </td>
              <td className="px-3 py-2 text-xs">
                {param.affectsSimulation ? (
                  <span className="font-medium text-cat-fg">反映する</span>
                ) : (
                  <span className="text-cat-fg-muted">反映しない（保存のみ）</span>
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
    <article
      id={`part-${part.id}`}
      aria-labelledby={`heading-${part.id}`}
      className="scroll-mt-20 rounded-lg border border-cat-border bg-cat-surface p-5 sm:p-6"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h3
              id={`heading-${part.id}`}
              className="text-lg font-semibold leading-snug text-cat-fg [text-wrap:balance]"
            >
              {part.label}
            </h3>
            <code className="rounded border border-cat-border bg-cat-surface-subtle px-1.5 py-0.5 font-mono text-xs text-cat-fg-muted">
              {part.id}
            </code>
          </div>
          <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-cat-fg [text-wrap:pretty]">
            {part.role}
          </p>
        </div>
        <VerificationBadge status={part.verificationStatus} />
      </header>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-md border border-cat-border bg-cat-surface-subtle/60 px-3.5 py-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
        <div>
          <dt className="text-cat-fg-muted">送信上限</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-cat-fg">{part.maxSend} 件</dd>
        </div>
        <div>
          <dt className="text-cat-fg-muted">受信上限（定義値）</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-cat-fg">
            {part.maxReceive} 件（未強制）
          </dd>
        </div>
        <div>
          <dt className="text-cat-fg-muted">初期表示</dt>
          <dd className="mt-0.5 font-medium text-cat-fg">
            {part.initialStates.isVisible ? '表示' : '非表示'}
          </dd>
        </div>
        <div>
          <dt className="text-cat-fg-muted">初期有効</dt>
          <dd className="mt-0.5 font-medium text-cat-fg">
            {part.initialStates.initialDisabled ? '無効（要有効化）' : '有効'}
          </dd>
        </div>
        <div>
          <dt className="text-cat-fg-muted">初期状態の接触</dt>
          <dd className="mt-0.5 font-medium text-cat-fg">{touchableText}</dd>
        </div>
        <div>
          <dt className="text-cat-fg-muted">初期状態のアクセス</dt>
          <dd className="mt-0.5 font-medium text-cat-fg">{accessibleText}</dd>
        </div>
      </dl>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <section aria-label={`${part.label}の送信条件`} className="min-w-0">
          <h4 className="mb-2 text-sm font-semibold text-cat-fg">
            送信条件（最大 <span className="tabular-nums">{part.maxSend}</span> 件）
          </h4>
          <ConnectOptionList items={part.sendOptions} />
        </section>

        <section aria-label={`${part.label}の受信後の動作`} className="min-w-0 space-y-3">
          <h4 className="text-sm font-semibold text-cat-fg">受信後の動作</h4>
          {part.specificReceiveOptions.length > 0 && (
            <div>
              <h5 className="mb-1.5 text-xs font-medium text-cat-fg-muted">固有の受信動作</h5>
              <ConnectOptionList items={part.specificReceiveOptions} />
            </div>
          )}
          <div>
            <h5 className="mb-1.5 text-xs font-medium text-cat-fg-muted">
              共通の基本・状態制御（<span className="tabular-nums">{part.commonReceiveOptions.length}</span> 件）
            </h5>
            <ConnectOptionList items={part.commonReceiveOptions} />
          </div>
        </section>
      </div>

      <section aria-label={`${part.label}のパラメータ`} className="mt-6">
        <h4 className="mb-2 text-sm font-semibold text-cat-fg">パラメータ（範囲・初期値）</h4>
        {part.parameters.length === 0 ? (
          <p className="text-sm text-cat-fg-muted">
            固有パラメータはありません（共通の基本状態とコネクト設定を使用します）。
          </p>
        ) : (
          <ParameterTable parameters={part.parameters} />
        )}
      </section>

      <section aria-label={`${part.label}の使い方の要点`} className="mt-6">
        <h4 className="mb-2 text-sm font-semibold text-cat-fg">使い方の要点</h4>
        <ul className="max-w-[68ch] list-disc space-y-1 ps-5 text-sm leading-relaxed text-cat-fg">
          {part.usageNotes.map((note, index) => (
            <li key={index} className="[text-wrap:pretty]">
              {note}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label={`${part.label}の項目別確認状態`} className="mt-6">
        <h4 className="mb-2 text-sm font-semibold text-cat-fg">項目別の仕様確認状態</h4>
        <div className="overflow-x-auto rounded-md border border-cat-border">
          <table className="w-full min-w-[28rem] border-collapse text-start text-sm">
            <thead className="bg-cat-surface-subtle text-xs font-semibold text-cat-fg-muted">
              <tr className="border-b border-cat-border">
                <th scope="col" className="w-32 px-3 py-2 text-start">
                  観点
                </th>
                <th scope="col" className="w-36 px-3 py-2 text-start">
                  確認状態
                </th>
                <th scope="col" className="px-3 py-2 text-start">
                  根拠・未確認事項
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cat-border">
              {VERIFICATION_ASPECT_ORDER.map((aspect) => {
                const record = part.verification[aspect];
                return (
                  <tr key={aspect} className="align-top">
                    <th scope="row" className="px-3 py-2 text-start font-medium text-cat-fg">
                      {VERIFICATION_ASPECT_LABELS[aspect]}
                    </th>
                    <td className="px-3 py-2">
                      <VerificationBadge status={record.status} size="sm" />
                    </td>
                    <td className="px-3 py-2 text-xs leading-relaxed text-cat-fg-muted [text-wrap:pretty]">
                      {record.note}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </article>
  );
}
