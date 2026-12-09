/**
 * 第 26m 輪（Owner 2026-12-10「loading 有點慢」）：工作台開頁路徑的守門。
 *
 * 量測（scripts/perf/、RPT 見回報）：開頁時間幾乎全是「函式到資料庫的往返次數 × 跨區 RTT」。
 * 正式站函式原本跑在 Vercel 預設的 iad1（華盛頓），資料庫在 Supabase ap-southeast-1（新加坡），
 * 一次往返約 220ms；頁面依序往返十幾次，光讀資料就要 3.7 秒以上。
 *
 * 這支檢查擋兩件事退回去：
 *   1. vercel.json 的函式區域要跟資料庫同區（sin1 ＝ AWS ap-southeast-1）。
 *   2. 工作台頁面的設定、store、已停用成員要一起讀（不能又排成依序），
 *      而 store 那條仍是「版本先讀、資料後讀」、且一定走過可見性關卡。
 */
import { readFileSync } from "node:fs"

let failed = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}

const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as { regions?: string[]; crons?: unknown[] }
check("vercel.json：函式區域是 sin1（與 Supabase ap-southeast-1 同區）", JSON.stringify(vercel.regions) === JSON.stringify(["sin1"]), vercel.regions)
check("vercel.json：排程沒有被動到", Array.isArray(vercel.crons) && vercel.crons.length >= 7)

const page = readFileSync("src/app/(operating)/company/operating/page.tsx", "utf8")
const body = page.slice(page.indexOf("export default async function OperatingPage"))
check("頁面：設定、store、已停用成員在同一個 Promise.all", /Promise\.all\(\[\s*loadOperatingSettings\(user, seat\),\s*loadStore\(\),\s*\/\/[^\n]*\n\s*dataSource === "database" \? listInactiveMemberPeople\(\)/.test(body))
check("頁面：沒有再依序 await 設定或已停用成員", !/await loadOperatingSettings\(/.test(body) && !/await listInactiveMemberPeople\(/.test(body))
const loadStore = body.slice(body.indexOf("const loadStore"), body.indexOf("const [settings, { store, storeVersion }, inactivePeople]"))
check("store：版本與 workspace 先讀完，才讀資料（版本先讀、資料後讀）",
  /Promise\.all\(\[\s*readOperatingVersion\(\),\s*findOperatingWorkspaceId\(OPERATING_WORKSPACE_SLUG\),?\s*\]\)/.test(loadStore) &&
    loadStore.indexOf("readOperatingVersion()") < loadStore.indexOf("loadOperatingStore(workspaceId, user.id)"))
check("store：仍確認走過可見性關卡（wasPresented）", loadStore.includes("if (store && !wasPresented(store)) throw"))
check("store：讀取失敗不靜默降級（仍丟錯）", loadStore.includes('throw new Error("營運資料讀取失敗'))
check("store：只有 database 模式才讀資料庫", loadStore.includes('if (dataSource !== "database") return { store: null, storeVersion: undefined }'))

if (failed) {
  console.error(`\n${failed} 項失敗`)
  process.exit(1)
}
console.log("\n開頁路徑檢查全部通過")
