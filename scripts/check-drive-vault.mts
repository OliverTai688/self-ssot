/**
 * RES-043 GD-1 純函式檢查（不連資料庫、不連 Google）：
 * token 加密、存檔計畫、卡片種類、保險庫 key、要不要重抓、參考碼、OAuth 網址。
 *
 *   pnpm ops:drive-vault:check
 */
import { randomBytes } from "node:crypto"

import { openSecret, parseSecretBoxKey, sealSecret, SecretBoxError } from "../src/lib/crypto/secret-box"
import { buildDriveAuthUrl, DRIVE_SCOPE, FOLDER_MIME } from "../src/lib/drive/drive-api"
import { kindForDriveFile, MAX_CAPTURE_BYTES, planCapture, shouldFetch, vaultObjectKey } from "../src/lib/drive/drive-capture"
import { nameSimilarity, normalizeName, proposeProjectLinks } from "../src/lib/drive/drive-project-match"
import { classifySensitivity } from "../src/lib/drive/drive-sensitivity"
import {
  ASSET_REF_CODE_PATTERN,
  formatAssetRefCode,
  isWellFormedAssetKey,
  parseAssetRefSeq,
} from "../src/lib/ui-data/yuanzhan/operating-assets"

let passed = 0
const failures: string[] = []
function check(name: string, ok: boolean) {
  if (ok) passed += 1
  else failures.push(name)
}
function throws(fn: () => unknown, code: string): boolean {
  try {
    fn()
    return false
  } catch (error) {
    return error instanceof SecretBoxError && error.message === code
  }
}

// ── secret-box ────────────────────────────────────────────────────────
const key = randomBytes(32)
const sealed = sealSecret("1//refresh-token-value", key)
check("密文不含明文", !sealed.includes("refresh-token-value"))
check("密文有版本前綴", sealed.startsWith("v1."))
check("解得回來", openSecret(sealed, key) === "1//refresh-token-value")
check("同明文兩次加密結果不同（隨機 IV）", sealSecret("x", key) !== sealSecret("x", key))
check("錯的金鑰解不開", throws(() => openSecret(sealed, randomBytes(32)), "cannot_open"))
const parts = sealed.split(".")
const tampered = [parts[0], parts[1], parts[2], Buffer.from("tampered").toString("base64url")].join(".")
check("被改過的密文解不開", throws(() => openSecret(tampered, key), "cannot_open"))
check("格式不對直接拒絕", throws(() => openSecret("plain", key), "bad_format"))
check("金鑰長度不對拒絕", throws(() => parseSecretBoxKey(randomBytes(16).toString("base64")), "bad_key_length"))
check("沒有金鑰拒絕", throws(() => parseSecretBoxKey(undefined), "missing_key"))
check("32 bytes base64 金鑰可用", parseSecretBoxKey(randomBytes(32).toString("base64")).length === 32)

// ── 存檔計畫 ──────────────────────────────────────────────────────────
check("資料夾", planCapture({ mimeType: FOLDER_MIME }).mode === "folder")
check("一般檔案直接下載", planCapture({ mimeType: "application/pdf", size: "1000" }).mode === "download")
const docPlan = planCapture({ mimeType: "application/vnd.google-apps.document" })
check("Google 文件匯出 docx", docPlan.mode === "export" && docPlan.extension === "docx")
const sheetPlan = planCapture({ mimeType: "application/vnd.google-apps.spreadsheet" })
check("Google 試算表匯出 xlsx", sheetPlan.mode === "export" && sheetPlan.extension === "xlsx")
const slidePlan = planCapture({ mimeType: "application/vnd.google-apps.presentation" })
check("Google 簡報匯出 pptx", slidePlan.mode === "export" && slidePlan.extension === "pptx")
const formPlan = planCapture({ mimeType: "application/vnd.google-apps.form" })
check("表單不支援", formPlan.mode === "skip" && formPlan.reason === "unsupported_google_type")
const shortcutPlan = planCapture({ mimeType: "application/vnd.google-apps.shortcut" })
check("捷徑略過", shortcutPlan.mode === "skip" && shortcutPlan.reason === "shortcut")
const bigPlan = planCapture({ mimeType: "video/mp4", size: String(MAX_CAPTURE_BYTES + 1) })
check("超過上限不下載", bigPlan.mode === "skip" && bigPlan.reason === "too_large")
check("剛好在上限內照常下載", planCapture({ mimeType: "video/mp4", size: String(MAX_CAPTURE_BYTES) }).mode === "download")

// ── 卡片種類 ──────────────────────────────────────────────────────────
const kinds: [string, string][] = [
  ["application/vnd.google-apps.document", "doc"],
  ["application/vnd.google-apps.spreadsheet", "sheet"],
  ["application/vnd.google-apps.presentation", "slide"],
  ["application/pdf", "pdf"],
  ["image/svg+xml", "image"],
  ["audio/mpeg", "audio"],
  ["video/quicktime", "video"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "doc"],
  ["application/msword", "doc"],
  ["application/vnd.oasis.opendocument.text", "doc"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "sheet"],
  ["text/csv", "sheet"],
  ["application/vnd.oasis.opendocument.presentation", "slide"],
  ["application/zip", "doc"],
]
for (const [mime, kind] of kinds) check(`種類 ${mime} → ${kind}`, kindForDriveFile(mime) === kind)

// ── 保險庫 key ───────────────────────────────────────────────────────
const sha = "a".repeat(64)
const vkey = vaultObjectKey({ workspaceId: "ws-1", assetId: "asset-1", sha256: sha })
check("key 形狀", vkey === `operating/ws-1/vault/asset-1/${sha}`)
check("既有下載授權認得這個 key", isWellFormedAssetKey(vkey))
let rejected = false
try {
  vaultObjectKey({ workspaceId: "ws", assetId: "a", sha256: "../etc" })
} catch {
  rejected = true
}
check("不是 sha256 的 key 拒絕", rejected)

// ── 要不要重抓 ───────────────────────────────────────────────────────
const ok = { status: "ok", driveVersion: "10", driveMd5: "m1", sha256: sha }
check("沒有任何版本 → 抓", shouldFetch({ version: "1" }, null))
check("版本號沒變 → 不抓", !shouldFetch({ version: "10", md5Checksum: "m2" }, ok))
check("版本變了、md5 一樣 → 不抓", !shouldFetch({ version: "11", md5Checksum: "m1" }, ok))
check("版本變了、md5 不同 → 抓", shouldFetch({ version: "11", md5Checksum: "m2" }, ok))
check("Google 文件版本變了（沒有 md5）→ 抓", shouldFetch({ version: "11" }, { ...ok, driveMd5: null }))
check("太大的檔、版本沒變 → 不重試", !shouldFetch({ version: "10" }, { ...ok, status: "too_large" }))
check("太大的檔、版本變了 → 再試一次", shouldFetch({ version: "11" }, { ...ok, status: "too_large" }))
check("上一版太大、md5 相同也要重試", shouldFetch({ version: "11", md5Checksum: "m1" }, { ...ok, status: "too_large" }))

// ── 參考碼 ───────────────────────────────────────────────────────────
const ref = formatAssetRefCode({ origin: "drive", seq: 7, now: new Date("2026-12-04T00:00:00Z") })
check("雲端參考碼格式", ref === "AST-DRV-000007-20261204")
check("參考碼通過既有驗證", ASSET_REF_CODE_PATTERN.test(ref))
check("續號讀得回來", parseAssetRefSeq(ref) === 7)
check("舊的參考碼照樣通過", ASSET_REF_CODE_PATTERN.test("AST-JRNL-000124-20260928"))

// ── OAuth 網址 ───────────────────────────────────────────────────────
const auth = new URL(buildDriveAuthUrl({ clientId: "cid", redirectUri: "https://x.test/api/drive/oauth/callback", state: "s1" }))
check("要 offline 才拿得到 refresh token", auth.searchParams.get("access_type") === "offline")
check("每次都要求同意（重連也拿得到 refresh token）", auth.searchParams.get("prompt") === "consent")
check("scope 是完整雲端", auth.searchParams.get("scope") === DRIVE_SCOPE)
check("帶 state", auth.searchParams.get("state") === "s1")
check("redirect_uri 原樣帶上", auth.searchParams.get("redirect_uri") === "https://x.test/api/drive/oauth/callback")
const hinted = new URL(buildDriveAuthUrl({ clientId: "cid", redirectUri: "https://x.test/cb", state: "s", loginHint: "team.yzedtech@gmail.com" }))
check("帶團隊帳號的 login_hint", hinted.searchParams.get("login_hint") === "team.yzedtech@gmail.com")
check("沒給就不帶 login_hint", !auth.searchParams.has("login_hint"))


// ── 機密等級（GD-2）─────────────────────────────────────────────────
const lvl = (folders: string[], file: string) => classifySensitivity({ folderNames: folders, fileName: file }).level
check("專案單資料夾 → 機密", lvl(["2_2026 Projects", "與Lily的合作專案", "專案單"], "摸摸寵物_專案獎金確認單.docx") === "confidential")
check("股東會議 → 機密", lvl(["2_2026 Projects", "與Lily的合作專案", "0_工作區", "20260818股東會議"], "錄音.m4a") === "confidential")
check("全形 ＄＄＄ 財務試算表 → 機密", lvl(["2_2026 Projects", "與Lily的合作專案"], "＄＄＄圓圓展展｜圓圓滿滿 ＄＄＄") === "confidential")
check("半形 $$$ 也認", lvl(["x"], "$$$ 帳") === "confidential")
check("報價單資料夾 → 內部", lvl(["2_2026 Projects", "與Lily的合作專案", "2_專案報價單（開給客戶過的報價單都在這）"], "20261118-mk-01 報價單.pdf") === "internal")
check("合作文件 NDA → 內部", lvl(["2_2026 Projects", "與Lily的合作專案", "1_合作文件"], "NDA") === "internal")
check("規格書 → 一般", lvl(["2_2026 Projects", "[ PROJECT ] 大考中心-報告生成器"], "職涯風格量表_題本_2026_0209.docx") === "general")
check("一層機密就整個機密（取最高）", lvl(["2_2026 Projects", "專案單", "1_合作文件"], "a.docx") === "confidential")
check("理由寫得出哪一層", classifySensitivity({ folderNames: ["2_2026 Projects", "專案單"], fileName: "x" }).reason.includes("專案單"))

// ── 專案比對（GD-2）─────────────────────────────────────────────────
check("正規化去掉標籤與分級", normalizeName("[ PROJECT ] 大考中心-報告生成器") === "大考中心報告生成器")
check("正規化去掉編號與尾碼", normalizeName("08. 大考中心AI報告生成 -3") === "大考中心ai報告生成")
check("相似度：大考中心", nameSimilarity("大考中心 生涯興趣量表 AI 解釋系統", "[ PROJECT ] 大考中心-報告生成器") > 0.2)
check("相似度：不相干接近 0", nameSimilarity("摸摸寵物系統", "[ PROJECT ] 記憶力課程 - 育群 1") < 0.1)
const ROOT = "root"
const F = (id: string, parent: string | null, name: string) => ({ driveFolderId: id, parentId: parent, name })
const folders = [
  F(ROOT, null, "2_2026 Projects"),
  F("p-exam", ROOT, "[ PROJECT ] 大考中心-報告生成器"),
  F("p-ssot", ROOT, "[ PROJECT ] 商會-SSOT 宜均"),
  F("p-hr", ROOT, "[ PROJECT ] 人資系統 - 士銓、Timonthy"),
  F("lily", ROOT, "與Lily的合作專案"),
  F("shared-ssot", "lily", "商會SSOT共用資料夾"),
  F("ws", "lily", "0_工作區"),
  F("ws08", "ws", "08. 大考中心AI報告生成 -3"),
  F("ws09", "ws", "09. 霽雲燕窩品牌行銷"),
  F("ws13", "ws", "13.  品牌顧問鑫見康 MoU"),
  F("arch", "ws", "封存的專案"),
  F("arch09", "arch", "09. 禾境室內設計 - 3 (20260912暫時封存）"),
]
const projects = [
  { id: "exam", name: "大考中心 生涯興趣量表 AI 解釋系統", clientName: "財團法人大學入學考試中心基金會", legacyFolderNo: "08", closed: false },
  { id: "bird", name: "霽雲燕窩 品牌行銷", clientName: "霽雲燕窩", legacyFolderNo: "09", closed: false },
  { id: "home", name: "禾境室內設計 Planner5D AI SSOT 導入", clientName: "禾境室內設計", legacyFolderNo: "09", closed: true },
  { id: "ssot", name: "商會 SSOT", clientName: "Mina", legacyFolderNo: "07", closed: false },
]
const match = proposeProjectLinks({ rootFolderId: ROOT, folders, projects })
const find = (folder: string) => match.proposals.find((p) => p.driveFolderId === folder)
check("編號 08 → 大考中心（0_工作區）", find("ws08")?.projectId === "exam" && find("ws08")?.role === "LEGACY_WORKSPACE")
check("編號 09 進行中 → 霽雲燕窩", find("ws09")?.projectId === "bird")
check("編號 09 封存 → 禾境（ARCHIVE）", find("arch09")?.projectId === "home" && find("arch09")?.role === "ARCHIVE")
check("[ PROJECT ] 大考中心 → MAIN", find("p-exam")?.projectId === "exam" && find("p-exam")?.role === "MAIN")
check("[ PROJECT ] 商會-SSOT → 商會 SSOT", find("p-ssot")?.projectId === "ssot")
check("商會SSOT共用資料夾 → CLIENT_SHARED", find("shared-ssot")?.projectId === "ssot" && find("shared-ssot")?.role === "CLIENT_SHARED")
check("系統沒有的專案（人資系統）列為未對應", match.unmatchedFolders.some((f) => f.driveFolderId === "p-hr"))
check("系統沒有的編號（13）列為未對應", match.unmatchedFolders.some((f) => f.driveFolderId === "ws13"))
check("非專案資料夾（與Lily的合作專案）不會被提案", !find("lily") && !match.unmatchedFolders.some((f) => f.driveFolderId === "lily"))

console.log(`drive-vault check: ${passed}/${passed + failures.length}`)
if (failures.length > 0) {
  for (const name of failures) console.error("  ✗ " + name)
  process.exit(1)
}
