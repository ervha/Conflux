export const TELEMETRY_NOTICE_KEY = 'conflux.telemetry.notice.v1';
export const TELEMETRY_NOTICE_EVENT = 'conflux:telemetry-notice';
export const TELEMETRY_DELAY_MS = 60_000;

export function claimTelemetryNotice(): boolean {
  try {
    if (localStorage.getItem(TELEMETRY_NOTICE_KEY) !== null) return false;
    localStorage.setItem(TELEMETRY_NOTICE_KEY, String(Date.now()));
    window.dispatchEvent(new Event(TELEMETRY_NOTICE_EVENT));
    return true;
  } catch {
    return false;
  }
}

export function closeTelemetryNotice() {
  try {
    localStorage.setItem(TELEMETRY_NOTICE_KEY, 'closed');
    window.dispatchEvent(new Event(TELEMETRY_NOTICE_EVENT));
  } catch {
    // ストレージを利用できない間は送信しない。
  }
}
