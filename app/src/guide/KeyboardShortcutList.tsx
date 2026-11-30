const shortcuts = [
  { keys: ['Ctrl+Z'], action: '編集を元に戻す' },
  { keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], action: '編集をやり直す' },
  { keys: ['Ctrl+D'], action: '選択したパーツを複製（1件選択時、編集権限が必要）' },
  { keys: ['Delete', 'Backspace'], action: '選択したパーツを削除（編集権限が必要）' },
  { keys: ['Ctrl+0'], action: '盤面全体を表示' },
  { keys: ['Ctrl+=', 'Ctrl++'], action: '拡大' },
  { keys: ['Ctrl+-'], action: '縮小' },
  { keys: ['['], action: 'シミュレーション履歴を1ステップ戻る' },
  { keys: [']'], action: 'シミュレーション履歴を1ステップ進む' },
  { keys: ['Esc'], action: 'パーツの選択やチャンネルの強調を解除' },
  { keys: ['Enter', 'Space'], action: 'フォーカス中のパーツを選択' },
  { keys: ['矢印キー', 'Shift+矢印キー'], action: '選択したパーツを移動（Shift を押すと移動幅が広がります）' },
  { keys: ['Shift+ドラッグ'], action: '範囲を指定して複数のパーツを選択' },
  { keys: ['Shift+クリック', 'Ctrl+クリック'], action: 'パーツの選択を追加・解除' },
  { keys: ['Space+スクロール'], action: '盤面の表示範囲を移動' },
  { keys: ['Enter'], action: 'パーツ編集のタグ入力欄でタグを追加' },
];

export function KeyboardShortcutList() {
  return (
    <>
      <p>Mac では Ctrl の代わりに Command を使えます。入力欄にフォーカスがある間、削除キーは文字の編集に使えます。入力欄にフォーカスがある間は Ctrl+D で複製できません。</p>
      <dl className="mt-2 space-y-1">
        {shortcuts.map(({ keys, action }) => (
          <div key={action} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-3">
            <dt>{keys.map((key, index) => (
              <span key={key}>{index > 0 && ' / '}<kbd>{key}</kbd></span>
            ))}</dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
