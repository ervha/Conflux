export function normalizeSearchText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (kana) =>
    String.fromCharCode(kana.charCodeAt(0) - 0x60),
  );
}

export function foldKanaVariants(text: string): string {
  return text.normalize('NFD').replace(/[ーっ\u3099\u309A]/g, '').normalize('NFC');
}
