// Dart の List.sort（dart:_internal の Sort）の移植。
//
// 自動整列の並べ替えの比較関数は推移的でない（ブランチ → 同じベース名なら名前 → Y 座標）。
// そのため並べ替えの手順が違うと結果が変わる。JavaScript の Array.prototype.sort（V8 は TimSort）では
// 現行と座標が一致しない回路があったので、Dart と同じ手順で並べ替える。
// 33 件以下は挿入ソート、それより多いと dual-pivot quicksort（安定でない）。
//
// 元のコード: Dart SDK lib/internal/sort.dart
// Copyright (c) 2011, the Dart project authors. All rights reserved.
// Use of this source code is governed by a BSD-style license:
//
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions are
// met:
//     * Redistributions of source code must retain the above copyright
//       notice, this list of conditions and the following disclaimer.
//     * Redistributions in binary form must reproduce the above
//       copyright notice, this list of conditions and the following
//       disclaimer in the documentation and/or other materials provided
//       with the distribution.
//     * Neither the name of Google LLC nor the names of its
//       contributors may be used to endorse or promote products derived
//       from this software without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
// "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
// LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
// A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
// OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
// SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
// LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
// DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
// THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
// (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
// OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

export type Compare<E> = (a: E, b: E) => number;

const INSERTION_SORT_THRESHOLD = 32;

/** 配列をその場で並べ替える（Dart の List.sort と同じ手順）。 */
export function dartSort<E>(a: E[], compare: Compare<E>): void {
  doSort(a, 0, a.length - 1, compare);
}

function doSort<E>(a: E[], left: number, right: number, compare: Compare<E>): void {
  if (right - left <= INSERTION_SORT_THRESHOLD) insertionSort(a, left, right, compare);
  else dualPivotQuicksort(a, left, right, compare);
}

function insertionSort<E>(a: E[], left: number, right: number, compare: Compare<E>): void {
  for (let i = left + 1; i <= right; i++) {
    const el = a[i]!;
    let j = i;
    while (j > left && compare(a[j - 1]!, el) > 0) {
      a[j] = a[j - 1]!;
      j--;
    }
    a[j] = el;
  }
}

function dualPivotQuicksort<E>(a: E[], left: number, right: number, compare: Compare<E>): void {
  const sixth = Math.trunc((right - left + 1) / 6);
  const index1 = left + sixth;
  const index5 = right - sixth;
  const index3 = Math.trunc((left + right) / 2);
  const index2 = index3 - sixth;
  const index4 = index3 + sixth;

  let el1 = a[index1]!;
  let el2 = a[index2]!;
  let el3 = a[index3]!;
  let el4 = a[index4]!;
  let el5 = a[index5]!;
  // 5要素の並べ替えネットワーク
  if (compare(el1, el2) > 0) [el1, el2] = [el2, el1];
  if (compare(el4, el5) > 0) [el4, el5] = [el5, el4];
  if (compare(el1, el3) > 0) [el1, el3] = [el3, el1];
  if (compare(el2, el3) > 0) [el2, el3] = [el3, el2];
  if (compare(el1, el4) > 0) [el1, el4] = [el4, el1];
  if (compare(el3, el4) > 0) [el3, el4] = [el4, el3];
  if (compare(el2, el5) > 0) [el2, el5] = [el5, el2];
  if (compare(el2, el3) > 0) [el2, el3] = [el3, el2];
  if (compare(el4, el5) > 0) [el4, el5] = [el5, el4];

  const pivot1 = el2;
  const pivot2 = el4;
  a[index1] = el1;
  a[index3] = el3;
  a[index5] = el5;
  a[index2] = a[left]!;
  a[index4] = a[right]!;

  let less = left + 1;
  let great = right - 1;
  const pivotsAreEqual = compare(pivot1, pivot2) === 0;
  if (pivotsAreEqual) {
    const pivot = pivot1;
    for (let k = less; k <= great; k++) {
      const ak = a[k]!;
      let comp = compare(ak, pivot);
      if (comp === 0) continue;
      if (comp < 0) {
        if (k !== less) {
          a[k] = a[less]!;
          a[less] = ak;
        }
        less++;
      } else {
        for (;;) {
          comp = compare(a[great]!, pivot);
          if (comp > 0) {
            great--;
            continue;
          } else if (comp < 0) {
            a[k] = a[less]!;
            a[less++] = a[great]!;
            a[great--] = ak;
            break;
          } else {
            a[k] = a[great]!;
            a[great--] = ak;
            break;
          }
        }
      }
    }
  } else {
    for (let k = less; k <= great; k++) {
      const ak = a[k]!;
      const compPivot1 = compare(ak, pivot1);
      if (compPivot1 < 0) {
        if (k !== less) {
          a[k] = a[less]!;
          a[less] = ak;
        }
        less++;
      } else {
        const compPivot2 = compare(ak, pivot2);
        if (compPivot2 > 0) {
          for (;;) {
            let comp = compare(a[great]!, pivot2);
            if (comp > 0) {
              great--;
              if (great < k) break;
              continue;
            } else {
              comp = compare(a[great]!, pivot1);
              if (comp < 0) {
                a[k] = a[less]!;
                a[less++] = a[great]!;
                a[great--] = ak;
              } else {
                a[k] = a[great]!;
                a[great--] = ak;
              }
              break;
            }
          }
        }
      }
    }
  }

  a[left] = a[less - 1]!;
  a[less - 1] = pivot1;
  a[right] = a[great + 1]!;
  a[great + 1] = pivot2;

  doSort(a, left, less - 2, compare);
  doSort(a, great + 2, right, compare);

  if (pivotsAreEqual) return;

  if (less < index1 && great > index5) {
    while (compare(a[less]!, pivot1) === 0) less++;
    while (compare(a[great]!, pivot2) === 0) great--;
    for (let k = less; k <= great; k++) {
      const ak = a[k]!;
      const compPivot1 = compare(ak, pivot1);
      if (compPivot1 === 0) {
        if (k !== less) {
          a[k] = a[less]!;
          a[less] = ak;
        }
        less++;
      } else {
        const compPivot2 = compare(ak, pivot2);
        if (compPivot2 === 0) {
          for (;;) {
            let comp = compare(a[great]!, pivot2);
            if (comp === 0) {
              great--;
              if (great < k) break;
              continue;
            } else {
              comp = compare(a[great]!, pivot1);
              if (comp < 0) {
                a[k] = a[less]!;
                a[less++] = a[great]!;
                a[great--] = ak;
              } else {
                a[k] = a[great]!;
                a[great--] = ak;
              }
              break;
            }
          }
        }
      }
    }
    doSort(a, less, great, compare);
  } else {
    doSort(a, less, great, compare);
  }
}
