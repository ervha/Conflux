import { normalizeAppBasePath, resolveAppBaseUrl } from '@/routing';

export const EDITOR_TOUR_SEEN_KEY = 'conflux.editor-tour.seen';
const PRACTICE_PARAM = 'guide-practice';

export function hasSeenEditorTour(): boolean {
  try {
    return window.localStorage.getItem(EDITOR_TOUR_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function recordEditorTourSeen() {
  try {
    window.localStorage.setItem(EDITOR_TOUR_SEEN_KEY, '1');
  } catch {
    // ストレージが使えない場合も、開いている画面では終了できる。
  }
}

export function practiceBoardUrl(theme: 'light' | 'dark'): string {
  const params = new URLSearchParams({ [PRACTICE_PARAM]: '1', theme });
  return `${normalizeAppBasePath(resolveAppBaseUrl())}?${params}`;
}

export function isPracticeBoardFrame(): boolean {
  return window.parent !== window && new URLSearchParams(window.location.search).get(PRACTICE_PARAM) === '1';
}

const addPart = {
  target: 'add-part',
  title: 'パーツを追加する',
  instructions: '「パーツを追加」を押し、キューブ種別を選びます。パーツ名を入力して保存します。',
};

export const editorTourSteps = [
  addPart,
  {
    target: 'connect-parts',
    title: 'パーツをつなぐ',
    instructions: 'スイッチのプラグを「表示パーツ」へドラッグし、「接続の確認」で送信と受信の動作を選び、「接続」を押します。',
  },
  {
    target: 'start-simulation',
    title: 'シミュレーションを開始する',
    instructions: '「シミュレーション開始」を押し、盤面のスイッチを操作して信号の流れを確認します。',
  },
  {
    target: 'wiring-checklist',
    title: '配線チェックを見る',
    instructions: '「配線チェック」を開き、確認した配線にチェックを入れます。',
  },
] satisfies [typeof addPart, ...typeof addPart[]];
