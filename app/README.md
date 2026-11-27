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
npm run build
npm run preview    # http://localhost:4173/connect
```
