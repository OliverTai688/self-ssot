import "server-only"

import { getYuanzhanSeats } from "@/lib/auth/yuanzhan-actor"
import { db } from "@/lib/db"
import { projectDataFromStore } from "@/lib/ai/tool-library/project-data"
import { financeDataFromStore } from "@/lib/ai/tool-library/toolsets/finance"
import { loadOperatingStoreWithPrivacy } from "@/lib/services/operating-store.service"
import { companyCommonStore } from "@/lib/services/operating-private-objects"
import { corpusObjectsFromStore } from "@/lib/ai/object-registry"

import {
  blockRefs,
  type ActivityEvent,
  type JournalCorpus,
  type JournalLine,
  type RawBlock,
} from "./corpus"

/**
 * 用 viewer 的權限載入日誌 AI 的語料（RES-037 §1「AI 看得到的 ＝ 你看得到的」）。
 *
 * 物件一律取自 loadOperatingStore(workspaceId, viewerProfileId) —— 也就是畫面上那一份。
 * 可見性因此只有一個真相：私人檔、私人連結、只有負責人看得到的收件，這裡全部沿用，不另外判斷。
 *
 * 日誌另外查：store 把別人的日誌依日期收成一份 journalPeer，同一天有兩位以上同事時會互相蓋掉，
 * 給 AI 讀會漏行。查詢條件與 store 一字不差（company，或作者本人）。
 *
 * 刻意不載入（RES-037 D2）：薪資（payroll）、銀行對帳（bank）、報帳、收件匣。
 */

const TEXTY = (t: unknown) => t !== "divider" && t !== "obj"

function iso(value: Date | null | undefined): string {
  return value ? value.toISOString().slice(0, 10) : ""
}

type Row = Record<string, unknown>
const list = (store: Record<string, unknown>, key: string): Row[] => (Array.isArray(store[key]) ? (store[key] as Row[]) : [])
const str = (v: unknown) => (typeof v === "string" ? v : "")

/**
 * companyOnly：共享對話（RES-038 §4）。只用公司看得到的資料 —— 不含任何人的私人日誌、私人檔案、私人連結、
 * 私人日誌裡誕生的文件物件，連提問者自己的也不含，否則他的私人資料會出現在大家都看得到的答案裡。
 *
 * 金流同理：交易、專案預算與獎金率是依席位給的（operating-store-scope.ts），
 * 共享對話的答案每個席位都讀得到，所以這裡改用「沒有參與任何專案的成員」那一份 ——
 * 交易全部不帶、專案只留清單，負責人在共享對話裡問也一樣（FIN-10 的邊界延伸到共享對話）。
 */
export async function loadJournalCorpus(params: {
  workspaceId: string
  viewerProfileId: string
  viewerKey: string
  companyOnly?: boolean
  /** 今天（台灣時間），專案工具算逾期用 */
  today?: string
}): Promise<JournalCorpus> {
  const { workspaceId, viewerProfileId, viewerKey, companyOnly, today } = params
  const seats = getYuanzhanSeats()
  const [loaded, journalRows, profiles] = await Promise.all([
    loadOperatingStoreWithPrivacy(workspaceId, viewerProfileId),
    db.operatingJournalEntry.findMany({
      where: companyOnly ? { workspaceId, visibility: "company" } : { workspaceId, OR: [{ visibility: "company" }, { authorId: viewerProfileId }] },
      orderBy: { onDate: "asc" },
    }),
    db.profile.findMany({ where: { email: { in: seats.map((s) => s.email) } }, select: { id: true, email: true } }),
  ])
  const store = companyOnly ? companyCommonStore(loaded.store, loaded.privateDocOwners) : loaded.store
  const seatByProfile = new Map<string, string>()
  for (const p of profiles) {
    const seat = seats.find((s) => s.email.toLowerCase() === p.email.toLowerCase())
    if (seat) seatByProfile.set(p.id, seat.actor)
  }

  const lines: JournalLine[] = []
  const dayTitles: Record<string, string> = {}
  for (const row of journalRows) {
    const day = iso(row.onDate)
    const author = seatByProfile.get(row.authorId) ?? (row.authorId === viewerProfileId ? viewerKey : "member")
    if (row.title && row.title !== day && !dayTitles[day]) dayTitles[day] = row.title
    const blocks = Array.isArray(row.blocks) ? (row.blocks as RawBlock[]) : []
    blocks.forEach((b, i) => {
      if (!b || typeof b.id !== "string") return
      const text = TEXTY(b.t) && typeof b.text === "string" ? b.text.trim() : ""
      const refs = blockRefs(b)
      if (!text && !refs.length) return
      lines.push({ day, author, blockId: b.id, line: i + 1, text, refs })
    })
  }

  // 物件型別與「共享對話能不能帶」都在物件登錄（RES-046 ECO-2）；store 已依 viewer 過濾
  const objects = corpusObjectsFromStore(store, { companyOnly })

  const activity: ActivityEvent[] = list(store, "dayLogs").map((e) => ({ day: str(e.day), at: str(e.t), who: str(e.w), text: str(e.text) }))

  // 專案、期、階段、里程碑、工作都是公司資料（store 已照 viewer 載入），共享對話也一樣用（RES-042 TL-2）
  const projects = projectDataFromStore(store as unknown as Record<string, unknown>)
  // 月結快照只給負責人；共享對話（companyOnly）一律不帶，免得同事接著問時看到（RES-044 FIN-7）
  const isOwner = seats.some((s) => s.actor === viewerKey && s.role === "owner")
  const finance = isOwner && !companyOnly ? financeDataFromStore(store as unknown as Record<string, unknown>) : undefined

  return { viewer: viewerKey, seats: seats.map((s) => s.actor), lines, dayTitles, objects, activity, today, projects, ...(finance ? { finance } : {}) }
}
