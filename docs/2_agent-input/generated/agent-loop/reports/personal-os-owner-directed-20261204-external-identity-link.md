# Agent Loop Evidence Report

## Task

`EXTID-001` 外部帳號連結：LINE、Telegram、Discord 只能連結、不能註冊（`UI-089` · `RES-040`）。Owner-directed，2026-12-04。

Owner 原話：「確定的是要接上 LINE login、telegram login(如果有）、discord login，讓之後ＡＩ分身可以去到LINE, telegram, discord」；對 RES-040 Q1「外部登入先只做連結帳號，可以嗎？」回覆「可以，照這樣」；之後「好，開始 P1」。

## Source Docs Read

- `AGENTS.md`、`RES-036`、`AUT-008`、`AUT-009`、`AUT-010`（第 213 行：LINE Login 要建在同一個 provider）、`RES-037`～`RES-039`（日誌 AI／AI 團隊）、`REF-003`。
- 跨專案：take-seat（阿麒）`src/server/line/*`、`src/server/agent/*`、`src/auth.ts`、`member-identity.ts`、ARC-009；project-rag（春嬌，以 `origin/main` 為準）`/api/chat`、`chunjiao-deidentify.ts`、`organization-ai-policy.ts`、RES-029。
- 本站：`src/app/auth/{google,callback}/route.ts`、`src/lib/services/auth.service.ts`、`src/lib/auth/yuanzhan-actor.ts`、`src/lib/supabase/server.ts`、Next 16 `route.md`（params 是 Promise）、`@supabase/auth-js` 2.108.2 型別（`linkIdentity`、`unlinkIdentity`、`custom:` provider）。

## Scope

- 新增：`ExternalIdentity` 表與 migration `20261204090000_external_identities`（純新增一張表）。
- 新增：`src/lib/auth/external-identity-contract.ts`（純函式）、`src/lib/services/external-identity.service.ts`。
- 新增：`/auth/link/[provider]`、`/auth/sign-in/[provider]`。
- 修改：`/auth/callback`（連結記錄與守門）、登入頁（依開關顯示按鈕與拒絕訊息）、設定左側選單。
- 新增畫面：`/settings/accounts`（`UI-089`），含「確認是我的」「解除連結」兩個 server action。
- 新增檢查：`pnpm ops:external-identity:check`、`pnpm ops:external-identity:proof`。
- 不做：bot、AI 分身、平台訊息（P2／P3）；不動既有 `LineIdentity`；不改席位與白名單規則。

## Strategic Review

- 目標：讓公司 AI 與個人分身之後能在 LINE／Telegram／Discord 認出「這是哪位成員」。身分是所有後續 bot 工作的前提。
- 新價值：之前沒有任何通用外部身分表，LINE 只有以席位為單位的推播綁定。
- 這一段結束後更真的事：成員可以連結外部帳號；未連結的外部帳號無法進入系統（守門已有測試）。

## Research / Reference Basis

- [Supabase：Custom OAuth/OIDC Providers](https://supabase.com/docs/guides/auth/custom-oauth-providers)：OAuth2 與 OIDC 兩種、`custom:` 前綴、`email_optional`、Free 方案 3 個自訂 provider。
- [LINE：Verify ID token](https://developers.line.biz/en/docs/line-login/verify-id-token/)：網頁登入的 ID token 是 HS256 → Supabase OIDC（只用 JWKS）驗不了 → LINE 選 OAuth2 模式。
- [Telegram：Log In With Telegram](https://core.telegram.org/bots/telegram-login)：標準 OIDC、RS256、`telegram:bot_access`。
- [Supabase：Discord](https://supabase.com/docs/guides/auth/social-login/auth-discord)：內建。
- 選用：連結用 `linkIdentity`（Supabase 原生），登入守門放在 `/auth/callback`。
- 不採用：外部登入直接建帳號（繞過白名單與 email 席位）；LINE 用自訂 OIDC（HS256）；在每個請求的 `resolveSupabaseCurrentUser` 檢查 identity（會把有「待確認」帳號的人連 Email 登入都擋掉）。

## NANDA / Agent Protocol Alignment

這一段只做人的登入身分，沒有新增或改動 AI agent 能力，`externalRegisterable` 不變（false）。之後 P3 的平台 bot 要更新 AgentFacts-lite 的 endpoints 與 trust 欄位（RES-040 §7）。

## Verification

| 指令／動作 | 結果 |
|---|---|
| `pnpm exec tsc --noEmit --pretty false` | 0 錯 |
| `pnpm db:validate`、`pnpm db:generate` | PASS |
| `pnpm exec eslint`（改動的檔案） | 0 |
| `pnpm ops:external-identity:check` | 25/25 |
| `pnpm ops:proof:migrate`（拋棄式本機 Postgres，port 5547） | 全部 migration 依序套用，含 `20261204090000_external_identities` |
| `pnpm ops:external-identity:proof` | 15/15：連結、冪等、別人搶同帳號 conflict、換帳號、釋出、解除後登入被拒、解除的帳號可再用、不用 email 找 Profile |
| `prisma migrate diff`（DB 對 schema） | 12 項既有索引差異，與 `external_identities` 無關 |
| 瀏覽器（`next dev`，假 Supabase URL） | 登入頁出現三顆按鈕與 `external_not_linked` 訊息；`/auth/sign-in/discord`、`/auth/sign-in/line` 302 到 Supabase authorize（`provider=discord`／`custom:line`、帶 PKCE、`via=` 在 redirect_to）；`/auth/sign-in/google` 被拒；未登入 `/auth/link/discord` 導回登入 |
| 瀏覽器（mock 登入＋本機 DB） | `/settings/accounts` 在設定外框裡、選單有「連結的帳號」、顯示「目前的登入方式不能連結」；console 無錯 |
| `pnpm build` | PASS（`/auth/link/[provider]`、`/auth/sign-in/[provider]`、`/settings/accounts` 都在路由表） |

## Remaining Risks

- `linkIdentity()` 能否用於 `custom:line`／`custom:telegram`：官方文件沒寫，要在真的 Supabase 測。不行的話 LINE／Telegram 要改成自己做 OAuth 再寫 `ExternalIdentity`。
- LINE 的 OAuth2 自訂 provider 表單欄位（使用者 id 欄位對應）未實測。
- 被拒絕的外部登入可能在 Supabase 留下沒有權限的使用者（只有 publishable key，刪不掉）；沒有 Profile，進不了任何頁面。
- 設定頁「已連結」「待確認」兩種狀態的畫面只有純函式測試，沒有實際畫面（mock 登入沒有 Supabase session）。
- 改動在分支 `claude/external-login`（worktree `self-stucture-v1-external-login`），未 commit、未部署。

## Final Status

`IN_REVIEW`。下一步：Owner 同意後 commit／部署；Owner 依 RES-040 §11.1 先設 Discord（EXTID-002）驗收整條流程，再做 LINE、Telegram。
