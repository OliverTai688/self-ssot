# ECO-3 第一批共用套件 — 證據報告（2026-12-05）

## 觸發與對應

- Owner：「做 ECO-3」（RES-046 §11）。
- 對應：RES-046 D1（各家獨立部署＋共用套件）、D4（私有 repo `yz-ecosystem-kit`）。這一步讓下一家（ECO-5 鑫判）可以直接用套件，不必複製圓展的程式。

## 範圍

第一批只抽**純函式、圓展已經在正式站驗證過**的四個模組：

| 套件 | 來源 | 抽出時改了什麼 |
|---|---|---|
| `budget` | `journal-ai/budget.ts` | 原本寫死負責人是 `yz`，改成由呼叫端傳入 pool；預設上限與保留改成參數 |
| `citations` | `journal-ai/citations.ts` | 原樣搬過去 |
| `tool-library` | `tool-library/types.ts` | `ToolDef` 改成泛型 `<Ctx, Outcome, Toolset>`；`ToolOutcome<Extra>` 讓各組織加自己的欄位 |
| `object-registry` | `object-registry/index.ts`（ECO-2） | 抽出登錄引擎 `buildObjects` 和覆蓋率檢查 `checkCoverage`；登錄表本身留在圓展 |

不在這一批：
- `claude-auth`／runner：有 SDK 和 `@vercel/oidc` 的依賴，runner 也和圓展的語料型別綁在一起。
- 閘門（政策版本）：圓展還沒有這一塊，要從春嬌取。
- 寫入協定 helper、評測骨架。

## 發布方式（偏離 RES-046 原計畫）

原本寫的是 GitHub Packages。改成「同步進使用方 repo」，原因是私有 registry 要在每一個部署設讀取金鑰，客戶的部署也不例外，這和 D1「各家獨立部署」相衝。

做法：
- kit 的 `scripts/sync-into.mjs` 要求 kit 是乾淨的工作樹。
- 同步時寫入 `src/vendor/yz-kit/<套件>/index.ts`，檔頭標明「產生的、不要手改」。
- `VERSION.json` 記下 kit 的 commit 和每個檔的 sha256。
- 使用方的 `ops:kit-vendor:check` 檢查四件事：K1 有 commit、K2 sha256 對得上、K3 沒有多出來的檔、K4 一律透過 `@yz-kit/*` 匯入。

之後要換成 registry，只要改 tsconfig paths 一行，程式碼不用動。

## 圓展的改動

- `budget.ts`：轉出套件，只留 `OWNER_SEAT='yz'`、預設 150／45、`poolOfSeat`、`addSpend(seatKey)`、`BUDGET_TEXT`。
- `citations.ts`：整支轉出。
- `tool-library/types.ts`：`ToolDef = KitToolDef<ToolContext, ToolOutcome, ToolsetId>`；`ToolOutcome` 加上 `blocks`、`proposal`。
- `object-registry/index.ts`：`corpusObjectsFromStore` 改呼叫 `buildObjects`，`StoreCoverage` 用套件的泛型，新增 `coverageIssues()`。
- `tsconfig.json` 加 `@yz-kit/*` 路徑；AGENTS.md §9 補上規則；`ops:check` 加入 `check-kit-vendor`。

所有呼叫端都不用改；工具定義和系統提示不變，所以快取前綴也不受影響。

## 驗證

- kit：`pnpm test` 6/6、`tsc` 通過。
- 圓展：
  - `tsc` 通過。
  - kit-vendor 4/4。竄改測試：在 `budget/index.ts` 加一行，K2 失敗並指出是哪個檔。
  - journal-ai 90/90（含 B1–B8 預算、TL1 工具定義雜湊不變）。
  - personal-ai 31/31。
  - project-tools 41/41。
  - interview-tools 35/35、interview-redact 33/33。
  - object-coverage 19/19。
  - request-scope 15/15。
  - private-doc-objects 31/31。
  - store-scope 17/17。
  - `pnpm build` 成功。

## NANDA／AgentFacts-lite

公司 AI 的能力不變。套件是內部共用程式，不對外登錄；`externalRegisterable: false` 維持不變。

## 風險與下一步

- 套件之間目前沒有互相依賴；之後如果有，同步腳本要按依賴順序處理。
- 升級時要在 kit commit、同步、在使用方 commit。忘了同步不會壞，只是停在舊版本。
- 下一步：ECO-3 第二批（runner 與 claude-auth、閘門），或 ECO-5 鑫判試點時直接同步第一批進鑫判的 repo。
