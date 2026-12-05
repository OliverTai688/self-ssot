# Agent Loop Evidence Report

## Task

`CAI-PRIV-2` 文件物件存下可見度。Owner 2026-12-05：「核准 CAI-PRIV-2，加 visibility 欄位並回填」。

接續 `CAI-PRIV-1`（[報告](personal-os-owner-directed-20261205-ai-private-doc-objects.md)）。那一輪的可見度是讀取時推導的：物件嵌在哪一本日誌、作者與日期對不對得上。作者在私人日誌刪掉召喚那一行後，物件推不回出生地，會變回公司物件，其他席位和共享對話又讀得到。

## Scope

- Schema：`OperatingDocObject.visibility String?`（`private`／`company`；空值＝推導）。
- Migration `20261205160000_doc_object_visibility`：`ADD COLUMN`（可空、無預設），再用一段遞迴 SQL 回填 `private`。不改其他欄位、不刪資料。
- 寫入端 `applyDocObject`：row 帶 `space`（`personal`／`team`）才寫；建立時照寫，之後只有 `row.author === ctx.actorKey`（作者本人）送的才改。舊版工作台不帶 `space`，不動。
- 讀取端：`classifyPrivateDocObjects` 先收存著 `private` 的物件（主人＝物件作者），欄位空的才照 CAI-PRIV-1 推導；存著 `company` 的不會變私人。被嵌進團隊日誌或公司物件的照舊算公開。store 的 `docObjects` 多一個 `space`（實際生效的空間），工作台存檔時原樣帶回。
- 工作台：`createDocObject(typeKey, day, tpl, host)` 新增 `space`，由 `docSpaceForNew(host)` 決定：插在某個文件物件的區段 → 跟父物件一樣；插在日誌 → 目前那一本（個人空間＝personal）。兩個呼叫點（`/` 模板召喚的 source patch、議題物件）都帶 `arr`。已重新產生 v5 runtime。

## Design Decisions

- **欄位可空、只回填 private**：回填要把日誌作者（profile id）對到物件作者（席位代號），SQL 拿不到 `YUANZHAN_SEATS`，只能從同時記了兩者的表（命令紀錄、留言、今日議題）對照。對不到的列如果凍成 `company`，反而會關掉讀取端原本用席位設定做的推導。所以只寫推得出來的 `private`，其餘維持空值、讀取端照舊推導。
- **只有作者能改可見度**：工作台把 `space` 原樣帶回，同事編輯作者的公司物件時會送 `team`；如果允許任何人改，成員也能把作者的物件改成 `private`，對所有人藏起來。
- **搬進團隊日誌仍算公開**：與 CAI-PRIV-1 一致；存著 private 的物件被嵌進團隊日誌或公司物件，就是作者公開它。

Rejected alternatives:

- `NOT NULL DEFAULT 'company'` 加全量回填：對不到席位的私人物件會被凍成 company，比現狀更糟。
- 用 TS 腳本對正式庫回填：要另外對正式庫寫入，也無法跟著 `prisma migrate deploy` 一起跑。SQL 跟著部署，可重跑（idempotent）。
- 寫入端不管作者，誰送就照寫：會讓成員藏起作者的物件。

## Verification

| 指令 | 結果 |
|---|---|
| `pnpm exec tsc --noEmit --pretty false` | 0 錯誤 |
| `pnpm db:validate`、`check-operating-command-fields`、`check-migration-coverage` | 通過 |
| `pnpm ops:private-doc-objects:check` | 31/31（新增 5 項：存著 private 的孤兒、空值子物件跟隨、搬進團隊日誌、存著 company 不變私人、主人＝作者） |
| `OPERATING_PROOF_DATABASE_URL=… pnpm ops:proof:migrate` | 新 migration 直接套在已經有 CAI-PRIV-1 種子資料的拋棄式 DB 上（模擬正式庫）：三個私人誕生的物件回填 `private`，公司會議紀錄維持空值 |
| `scripts/verify-private-doc-objects.mts` | 24/24（CAI-PRIV-1 的 15 項 ＋ 回填、重跑不變、刪掉那一行後 lily 與共享對話仍讀不到、工作台拿到生效空間、lily 新建私人物件存 private 且 yz 讀不到、lily 改不了 yz 物件的可見度） |
| 瀏覽器（拋棄式 DB、lily）個人空間 → 召喚「會議紀錄」 | 新物件 `MEETING-JRNL-000005-20261205`（續號接在看不到的 4 之後）存成 `private`；/store：yz 看不到，lily 看到且 `space: personal` |
| `pnpm ops:check` | 通過（exit 0） |
| `pnpm build`（`next build --webpack`） | 通過 |

拋棄式 DB 的瀏覽器實測另外看到一件事：種子用隨機 UUID 建物件，寫入管線用代號推出的固定 UUID，所以 lily 自動存檔時多建了兩列同代號的物件。這是種子造成的，正式資料都是經由管線寫入的，不會發生。

## NANDA Agent Protocol Gate

沒有新增或暴露 AI 能力；收緊公司 AI 語料的資料來源（internal runtime）。`externalRegisterable` 不變（false）。

## Remaining Risks

- 正式庫回填的筆數要等部署後才知道（auto mode 不讀正式庫）。回填對不到席位的列維持空值，讀取端仍用席位設定推導，行為不會比 CAI-PRIV-1 差。
- 從某個開著的物件抽屜、但不是從那個物件的區段裡建立的物件，`docSpaceForNew` 會退回抽屜或目前的日誌空間。兩個既有的呼叫點都會帶 `host`，不會走到這條。
- 共用切換帳號（`canSwitchActor`）以別人的身分在自己的私人日誌召喚時，物件作者是被切換成的那個席位，存成 private 後主人也是那個席位。
- `ai-input/actions.ts` 舊路徑仍待辦（AIINPUT-LEGACY-1）。

## Next Decision

無需 Owner 決定；部署後觀察即可。
