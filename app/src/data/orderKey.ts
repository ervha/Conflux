// 並び順のキー（文字列の分数インデックス）。評価ドキュメント 3.1 の order。
//
// キーは 62 進の数字列で、小数 0.d1d2d3… を表す。末尾は必ず '0' 以外にするので、
// どの2つのキーの間にも、別のキーを作れる。並べ替えは、動かしたパーツのキーを1つ書くだけで済む
// （試作Bの数値の並び順は、並べ替えのたびに後ろのパーツを書き直す必要があった）。
//
// 文字は 0-9A-Za-z（ASCII の順と数字の順が一致する）。比較は文字列の大小（< >）で行う。

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;
const MID = DIGITS[Math.floor(BASE / 2)]!;

export class OrderKeyError extends RangeError {}

const value = (ch: string) => {
  const v = DIGITS.indexOf(ch);
  if (v < 0) throw new RangeError(`並び順のキーに使えない文字です: ${ch}`);
  return v;
};

/** キーとして正しいか（空でなく、使える文字だけで、末尾が '0' でない）。 */
export function isOrderKey(key: string): boolean {
  return key.length > 0 && !key.endsWith('0') && [...key].every((ch) => DIGITS.includes(ch));
}

/** a より大きく b より小さいキー（a は '' で下限 0、b は null で上限 1）。 */
function midpoint(a: string, b: string | null): string {
  if (b !== null) {
    let n = 0;
    while ((a[n] ?? '0') === b[n]) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const da = a ? value(a[0]!) : 0;
  const db = b !== null ? value(b[0]!) : BASE;
  if (db - da > 1) return DIGITS[Math.floor((da + db) / 2)]!;
  // 隣り合う数字。b がそれより長ければ、b の先頭の1文字だけで a と b の間に入る。
  if (b !== null && b.length > 1) return b[0]!;
  return DIGITS[da]! + midpoint(a.slice(1), null);
}

/** a より後ろのキー。末尾に追加し続けても、長さはゆっくりとしか伸びない。 */
function after(a: string): string {
  if (a === '') return MID;
  const d = value(a[0]!);
  if (d < BASE - 1) return DIGITS[d + 1]!;
  return a[0]! + after(a.slice(1));
}

/** b より前のキー。 */
function before(b: string): string {
  const d = value(b[0]!);
  if (d > 1) return DIGITS[d - 1]!;
  if (d === 1) return b.length > 1 ? b[0]! : `0${MID}`;
  return `0${before(b.slice(1))}`;
}

/**
 * a と b の間のキーを作る。a が null なら先頭、b が null なら末尾。
 * a < b でなければ例外を投げる（同じキーの間には入れられない。呼び出し側で詰め直す）。
 */
export function keyBetween(a: string | null, b: string | null): string {
  if (a !== null && !isOrderKey(a)) throw new OrderKeyError(`並び順のキーが正しくありません: ${a}`);
  if (b !== null && !isOrderKey(b)) throw new OrderKeyError(`並び順のキーが正しくありません: ${b}`);
  if (a !== null && b !== null && a >= b) throw new OrderKeyError(`並び順のキーの順序が逆です: ${a} >= ${b}`);
  if (a === null && b === null) return MID;
  if (a === null) return before(b!);
  if (b === null) return after(a);
  return midpoint(a, b);
}

/** a と b の間に、n 個の昇順のキーを作る（取り込み、詰め直し）。長さが偏らないよう、半分に分けて作る。 */
export function keysBetween(a: string | null, b: string | null, n: number): string[] {
  if (n <= 0) return [];
  if (n === 1) return [keyBetween(a, b)];
  if (b === null) {
    // 末尾への追加は、順に後ろへ伸ばす方が短い。
    const keys: string[] = [];
    let prev = a;
    for (let i = 0; i < n; i++) keys.push((prev = keyBetween(prev, null)));
    return keys;
  }
  const middle = Math.floor(n / 2);
  const key = keyBetween(a, b);
  return [...keysBetween(a, key, middle), key, ...keysBetween(key, b, n - middle - 1)];
}
