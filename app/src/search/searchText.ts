export function normalizeSearchText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (kana) =>
    String.fromCharCode(kana.charCodeAt(0) - 0x60),
  );
}

const FOLDED_OUT = new Set(['ー', 'っ', '\u3099', '\u309A']);

export function foldKanaVariants(text: string): string {
  return [...text.normalize('NFD')]
    .filter((ch) => !FOLDED_OUT.has(ch))
    .join('')
    .normalize('NFC');
}
