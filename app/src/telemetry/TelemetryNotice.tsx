import { useEffect, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { getLocalTelemetryEnabled, subscribeLocalTelemetryEnabled } from '@/data/localUserPreferences';
import { isProductionTelemetryPage } from './browser';
import { claimTelemetryNotice, closeTelemetryNotice } from './notice';
import { telemetryHelpHref, telemetryReleased } from './release';

export function TelemetryNotice({ eligible, openSettings }: {
  eligible: boolean;
  openSettings: () => void;
}) {
  const [shown, setShown] = useState(false);

  const enabled = useSyncExternalStore(subscribeLocalTelemetryEnabled, getLocalTelemetryEnabled, () => true);

  useEffect(() => {
    if (!telemetryReleased || !eligible || !enabled || !isProductionTelemetryPage()) return;
    const frame = requestAnimationFrame(() => {
      if (claimTelemetryNotice()) setShown(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [eligible, enabled]);

  if (!shown || !eligible || !enabled) return null;

  function close() {
    closeTelemetryNotice();
    setShown(false);
  }

  return (
    <aside aria-label="使用状況とエラー情報" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-2 text-sm">
      <p className="me-auto">アプリの改善に、操作とエラーの種類や回数を匿名で送ります。送信は設定で停止できます。</p>
      <Button type="button" variant="ghost" size="sm" onClick={openSettings}>設定を開く</Button>
      <a href={telemetryHelpHref} className="text-primary underline underline-offset-2">詳しく見る</a>
      <Button type="button" variant="ghost" size="sm" onClick={close}>閉じる</Button>
    </aside>
  );
}
