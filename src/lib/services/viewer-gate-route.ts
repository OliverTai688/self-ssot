import "server-only"

import { NextResponse } from "next/server"

import { ViewerGateError, wasPresented } from "./viewer-gate"

/**
 * 可見性關卡的回應邊界（安全線第 39 輪）。
 *
 * 營運工作台的每一條讀取路由（src/app/api/company/operating/** 的 GET）都這樣接：
 *
 *   export const GET = withViewerGate(async function GET(request) {
 *     …
 *     return gateJson("ai.sessions", payload, { headers })
 *   })
 *
 * - gateJson(kind, payload)：成功的回應只能從這裡出去。kind 是白名單（RESPONSE_GATE），每一種寫明
 *   這份資料是在哪裡依檢視者過濾的；store 一定要是 presentStoreForViewer() 給的那一份。
 * - gateFile(kind, body)：檔案下載這類非 JSON 的成功回應。
 * - withViewerGate(handler)：開發模式下，2xx 的回應如果不是 gateJson／gateFile 做的，直接換成 500
 *   （viewer_gate_missing），避免以後新增的路由漏接。錯誤回應（4xx／5xx）不受影響。
 *
 * 檢查腳本 scripts/check-viewer-gate.mts 另外靜態確認每一條 GET 都包了 withViewerGate。
 */

/** 每一種回應的資料在哪裡依檢視者過濾（白名單；新種類要先在這裡登記）。 */
export const RESPONSE_GATE = {
  /** 整份 store：presentStoreForViewer（viewer-gate.ts） */
  store: "presentStoreForViewer",
  /** 在物件上問 AI：readableObject 只在已過關卡的 store 裡找物件，找不到一律 object_not_visible */
  "ai.object": "object-access.ts readableObject（讀過關卡的 store）",
  /** 對話清單、訊息、分享預覽、工作資料夾：只回自己的或分享給團隊的對話（operating-ai.service.ts） */
  "ai.session": "operating-ai.service.ts（本人或已分享）",
  /** AI 草稿：只回自己的（operating-ai-drafts.service.ts） */
  "ai.draft": "operating-ai-drafts.service.ts（本人）",
  /** AI 長期記憶（第 19 輪）：本人的、公司的、參與專案的；金流記憶只給負責人（ai-memory.service.ts 的 canSee） */
  "ai.memory": "ai-memory.service.ts（本人／公司／參與的專案／金流只給負責人）",
  /** 備註串「/ 叫 AI」與節奏的 AI 會議議題（第 21 輪）：物件、備註與總表列都取自過關卡的 store（operating-note-command.service.ts） */
  "ai.note": "operating-note-command.service.ts（loadOperatingStoreWithPrivacy＝presentStoreForViewer）",
  /** 用量、待處理、對話習慣、工具組：只算自己的 */
  "ai.own": "operating-ai.service.ts（本人）",
  /** 實況訪談：本人的場次與觀察；負責人只看本人確認過的（status-interview 服務） */
  "status-interview": "status-interview 服務（本人＋負責人看已確認）",
  /** 版本號與資料來源：不含任何列 */
  meta: "no_rows",
  /** 稽核軌跡：路由本身只給負責人 */
  audit: "owner_only",
  /** 稽核紀錄（第 37 輪 G-18）：整頁只給負責人；成員只有帶列代號、自己的改動；私人只給代號、金額只給負責人（operating-audit-trail.service.ts） */
  "audit.trail": "owner_only｜成員只看自己的改動（operating-audit-trail.service.ts presentAuditRow）",
  /** 垃圾桶（第 37 輪）：只列本人能還原的已刪列，每一列都跑過還原試算（operating-audit-trail.service.ts＋restoreOperatingRow dryRun） */
  trash: "restoreOperatingRow dryRun（刪除守門＋可見性關卡）",
  /** 確認文件（Word）：generateArtifact 只給負責人（operating-artifacts.service.ts） */
  artifact: "owner_only（operating-artifacts.service.ts）",
  /** 確認文件定稿原檔（第 43 輪）：負責人每一版；成員只有自己獎金確認值指向的那一份那一版（readArtifactOriginal） */
  "artifact.file": "readArtifactOriginal（負責人／成員只限自己獎金那一列）",
  /** 專案硬碟、雲端資料夾、文件庫搜尋、下載簽網址：每次查參與等級與 canSeeAsset（project-drive／asset-project-access） */
  drive: "projectAccessLevel + canSeeAsset（每次查資料庫）",
  /** 「剛剛做的事」能不能復原（第 25 輪 G-15）：只回答登入者自己的命令，別人的一律「找不到」；不含任何列（operating-undo.service.ts） */
  "undo.own": "operating-undo.service.ts（本人的命令；不含列）",
  /** 個人 AI 的對話、記憶、習慣、用量（第 35 輪 A-15）：只有本人（profileId＝登入者），負責人也讀不到（personal-ai-store.service.ts） */
  "personal-ai.own": "personal-ai-store.service.ts（只有本人；負責人與公司 AI 都讀不到）",
  /** 個人 AI 可以附的檔（第 35 輪第一次修正）：取自 presentStoreForViewer 的 store.assets，只留本人上傳或看得到的專案檔、金流排除（personal-ai-store.service.ts listAttachable） */
  "personal-ai.files": "personal-ai-store.service.ts listAttachable（presentStoreForViewer 的 store.assets，收窄到本人上傳／參與專案、排除金流）",
  /** 節奏紀錄與活動的錄音（第 44 輪 · Owner #68）：上傳者、參與者、負責人；每次查資料庫（operating-media.service.ts） */
  media: "operating-media.service.ts（上傳者／參與者／負責人，每次查資料庫）",
} as const

export type ResponseKind = keyof typeof RESPONSE_GATE

const GATED = new WeakSet<Response>()

export function gateJson(kind: ResponseKind, payload: unknown, init?: ResponseInit): NextResponse {
  if (!Object.prototype.hasOwnProperty.call(RESPONSE_GATE, kind)) throw new ViewerGateError(`可見性關卡沒有登記回應種類 ${String(kind)}`)
  if (kind === "store") {
    const store = (payload as { store?: unknown } | null)?.store
    // store 一定要走過 presentStoreForViewer；沒有就不送（失效即收緊，正式環境也一樣）
    const empty = !!store && typeof store === "object" && Object.keys(store).length === 0 // 工作區還沒建立
    if (!empty && !wasPresented(store)) throw new ViewerGateError("store 沒有經過可見性關卡（presentStoreForViewer）。")
  }
  const res = NextResponse.json(payload, init)
  GATED.add(res)
  return res
}

/** 非 JSON 的成功回應（檔案下載）：一樣要登記種類，withViewerGate 才認得它走過關卡。 */
export function gateFile(kind: ResponseKind, body: BodyInit, init?: ResponseInit): NextResponse {
  if (!Object.prototype.hasOwnProperty.call(RESPONSE_GATE, kind)) throw new ViewerGateError(`可見性關卡沒有登記回應種類 ${String(kind)}`)
  const res = new NextResponse(body, init)
  GATED.add(res)
  return res
}

const isJson = (res: Response) => (res.headers.get("content-type") ?? "").includes("application/json")

export function withViewerGate<A extends unknown[]>(handler: (...args: A) => Promise<Response>): (...args: A) => Promise<Response> {
  return async (...args: A) => {
    const res = await handler(...args)
    if (process.env.NODE_ENV !== "production" && res.status >= 200 && res.status < 300 && !GATED.has(res) && (isJson(res) || res.body !== null)) {
      console.error("[viewer-gate] 這個讀取路由的成功回應沒有經過 gateJson()：請用 gateJson(kind, payload) 送出。")
      return NextResponse.json(
        { error: "回應沒有經過可見性關卡。", code: "viewer_gate_missing" },
        { status: 500, headers: { "Cache-Control": "private, no-store, max-age=0" } },
      )
    }
    return res
  }
}
