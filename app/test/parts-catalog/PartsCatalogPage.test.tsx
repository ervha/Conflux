import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  loadLocalUserPreferences,
  saveLocalUserPreferences,
  USER_PREFS_STORAGE_KEY,
} from '@/data/localUserPreferences';
import { ConnectType, CUBE_CATEGORIES, CUBE_CATEGORY_IDS, CUBE_TYPE_IDS, CUBE_TYPES } from '@/domain';
import { PartsCatalogPage } from '@/parts-catalog/PartsCatalogPage';

describe('PartsCatalogPage', () => {
  beforeEach(() => {
    localStorage.removeItem(USER_PREFS_STORAGE_KEY);
    document.documentElement.classList.remove('dark');
  });

  it('全パーツの仕様と件数を表示し、確認状態は表示しない', () => {
    const { container } = render(<PartsCatalogPage />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'クリエイティブスペース パーツ仕様一覧' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'エディタ' })).toHaveAttribute('href', '/');

    const main = screen.getByRole('main');
    expect(main).toHaveTextContent('パラメータの範囲と既定値を調べられます。');
    expect(main).not.toHaveTextContent(/app\/src\/|\.tsx?\b|get(?:Send|Receive)Options|#\d+|\bJ9\b|on_off_mixed|maxReceive|hasSentOnce|menuLabel/);

    expect(main).not.toHaveTextContent(/(?:送信|受信) \(基本\)|基本受信|エディタでは上限を適用しません/);

    const delayArticle = screen.getByRole('article', { name: 'ディレイキューブ' });
    expect(delayArticle).toHaveTextContent(/設定可能な受信項目数\s*\d+ 件/);
    expect(within(delayArticle).getByRole('region', { name: 'ディレイキューブの使い方の要点' }))
      .toHaveTextContent('待機中に再受信すると、待機時間を最初から数え直します。');
    for (const [part, limit] of [['アークスデコイ', 20], ['メッセージパック', 15]] as const) {
      expect(screen.getByRole('region', { name: `${part}の使い方の要点` }))
        .toHaveTextContent(`最大設置可能数は ${limit} です。`);
    }

    for (const catId of CUBE_CATEGORY_IDS) {
      expect(
        screen.getByRole('heading', { level: 2, name: CUBE_CATEGORIES[catId].label }),
      ).toBeInTheDocument();
    }

    for (const cubeId of CUBE_TYPE_IDS) {
      expect(
        screen.getByRole('heading', { level: 3, name: CUBE_TYPES[cubeId].label }),
      ).toBeInTheDocument();
    }

    expect(container).not.toHaveTextContent(/確認状態|実機確認済み|資料ベース|未確認|根拠|文献/);
    expect(main).toHaveTextContent(/パーツ種別\s*20 種/);
    expect(main).toHaveTextContent(/コネクト定義\s*34 種/);
    expect(main).toHaveTextContent('チャンネル範囲');
    expect(screen.getByRole('status')).toHaveTextContent(/^全 20 種を表示中$/);
  });

  it('キーワード検索・クリアボタン・状態通知が連動する', () => {
    render(<PartsCatalogPage />);

    const searchInput = screen.getByLabelText('キーワード検索');
    fireEvent.change(searchInput, { target: { value: 'logic_and' } });

    expect(screen.getByRole('status')).toHaveTextContent('表示中: 1 / 20 種');
    expect(
      screen.getByRole('heading', { level: 3, name: '混合キューブ' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 3, name: 'ディレイキューブ' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '検索語をクリア' }));
    expect(screen.getByRole('status')).toHaveTextContent('全 20 種を表示中');
  });

  it('表記ゆれを含めて検索し、保存した設定を反映する', () => {
    render(<PartsCatalogPage />);
    const search = screen.getByLabelText('キーワード検索');
    fireEvent.change(search, { target: { value: 'たいまｷｭｰﾌﾞ' } });

    const results = screen.getByRole('region', { name: '検索結果' });
    expect(within(results).getAllByRole('article')[0]).toHaveAccessibleName('タイマーキューブ');

    saveLocalUserPreferences({ ...loadLocalUserPreferences(), catalogFuzzySearch: false });
    fireEvent(window, new StorageEvent('storage', { key: USER_PREFS_STORAGE_KEY }));
    expect(screen.getByRole('region', { name: '検索結果なし' })).toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'タイマーキューブ' } });
    expect(screen.getByRole('article', { name: 'タイマーキューブ' })).toBeInTheDocument();
  });

  it('あいまい検索の切り替えを検索結果に即時反映し、端末に保存する', () => {
    const { unmount } = render(<PartsCatalogPage />);
    const filters = screen.getByRole('region', { name: '検索と絞り込み' });
    const toggle = within(filters).getByRole('switch', { name: 'あいまい検索' });
    const search = within(filters).getByRole('searchbox', { name: 'キーワード検索' });

    expect(toggle).toBeChecked();
    fireEvent.change(search, { target: { value: 'たいまｷｭｰﾌﾞ' } });

    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(loadLocalUserPreferences().catalogFuzzySearch).toBe(false);
    expect(screen.getByRole('region', { name: '検索結果なし' })).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(screen.getByRole('article', { name: 'タイマーキューブ' })).toBeInTheDocument();
    expect(loadLocalUserPreferences().catalogFuzzySearch).toBe(true);

    fireEvent.click(toggle);
    unmount();
    render(<PartsCatalogPage />);
    expect(screen.getByRole('switch', { name: 'あいまい検索' })).not.toBeChecked();
  });

  it('分類・送受信動作による絞り込みと解除ができる', () => {
    render(<PartsCatalogPage />);

    const categoryGroup = screen.getByRole('group', { name: '分類' });
    const areaBtn = within(categoryGroup).getByRole('button', { name: /判定エリア/ });
    fireEvent.click(areaBtn);
    expect(areaBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('表示中: 2 / 20 種');

    const connectSelect = screen.getByLabelText('送信条件・受信動作で絞り込み');
    fireEvent.change(connectSelect, { target: { value: ConnectType.timerStart } });
    expect(screen.getByRole('status')).toHaveTextContent('表示中: 0 / 20 種');
    const emptyRegion = screen.getByRole('region', { name: '検索結果なし' });
    expect(
      within(emptyRegion).getByRole('heading', {
        level: 2,
        name: '条件に一致するパーツはありません',
      }),
    ).toBeInTheDocument();

    expect(emptyRegion).toHaveTextContent('選択中の分類・送受信動作の組み合わせに該当するパーツがありません。');
    fireEvent.click(within(emptyRegion).getByRole('button', { name: '絞り込みを解除' }));
    expect(screen.getByRole('status')).toHaveTextContent('全 20 種を表示中');

    expect(within(connectSelect).queryByRole('option', { name: '送信 (基本)' })).not.toBeInTheDocument();
    expect(within(connectSelect).queryByRole('option', { name: '受信 (基本)' })).not.toBeInTheDocument();
    fireEvent.change(connectSelect, { target: { value: ConnectType.sendOn } });
    expect(screen.getByRole('status')).toHaveTextContent('表示中: 3 / 20 種');
    expect(
      screen.getByRole('heading', { level: 3, name: 'フットスイッチ' }),
    ).toBeInTheDocument();
  });

  it('コネクト種別一覧セクションで全 34 種を表示し、方向フィルタが動作する', () => {
    render(<PartsCatalogPage />);

    const appendix = screen.getByRole('region', { name: 'コネクト種別一覧' });
    expect(within(appendix).getAllByRole('row')).toHaveLength(35); // header + 34 rows

    const group = within(appendix).getByRole('group', { name: 'コネクト種別の表示切替' });
    fireEvent.click(within(group).getByRole('button', { name: /送信/ }));
    expect(within(appendix).getAllByRole('row')).toHaveLength(10);

    fireEvent.click(within(group).getByRole('button', { name: /受信/ }));
    expect(within(appendix).getAllByRole('row')).toHaveLength(26);
  });

  it('本体の保存テーマを表示し、切り替えを盤面設定と同じキーに保存する', () => {
    const board = { snapToGrid: true, orthogonal: true, showMinimap: false };
    saveLocalUserPreferences({ theme: 'dark', board });

    render(<PartsCatalogPage />);

    expect(document.documentElement).toHaveClass('dark');
    const theme = screen.getByRole('combobox', { name: '外観テーマ' });
    expect(theme).toHaveValue('dark');
    expect(within(theme).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'ライト', 'ダーク', '端末に合わせる',
    ]);
    fireEvent.change(theme, { target: { value: 'light' } });
    expect(document.documentElement).not.toHaveClass('dark');
    expect(loadLocalUserPreferences()).toEqual({
      theme: 'light',
      board,
      catalogThemeOverride: true,
    });
  });
});
