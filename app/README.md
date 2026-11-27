# Connect（React 版）

Flutter 版からの移行先。計画は [docs/react-migration-evaluation.md](../docs/react-migration-evaluation.md) の8章。

## 構成

- React + TypeScript + Vite
- Tailwind CSS v4、shadcn/ui（`src/components/ui/`、既定の見た目）
- Zustand（`src/stores/`）
- Zod（`src/domain/schema.ts`）

| 置き場 | 中身 |
|---|---|
| `src/domain/` | キューブ種別・コネクト種別の定義（内部 ID と表示名を分ける）、パラメータの選択肢と入力範囲、Zod スキーマと検証規則 |
| `src/engine/` | シミュレーションエンジン（P03）。状態と入力を受けて、新しい状態とイベントを返す純粋な関数。時間の規則は `time.ts` |
| `src/layout/` | 自動整列とノード寸法（P05）。整列は座標だけを返し、パーツの順序を変えない |
| `src/analysis/` | 統合した診断（P04）と、チャンネルの集計・一括操作（P08）の純粋な関数 |
| `src/theme/theme.css` | 配色トークン（Tailwind の入口を兼ねる） |
| `src/theme/dimensions.ts` | 寸法の定数（盤面のノード寸法、外枠） |
| `src/stores/` | Zustand のストア |
| `src/components/ui/` | shadcn/ui のコンポーネント（`npx shadcn@4.23.1 add <名前>` で追加） |

公開パスは `/connect`（`vite.config.ts` の `base`）。

## コマンド

```sh
npm ci
npm run dev        # http://localhost:5173/connect
npm run typecheck
npm run lint
npm test
npm run test:parity   # 現行の Dart エンジンとの突き合わせ（40 回路）だけを実行
npm run build
npm run preview    # http://localhost:4173/connect
```
