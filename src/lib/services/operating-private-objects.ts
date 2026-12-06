/**
 * 私人日誌裡誕生的文件物件（會議紀錄、議題、Standup…）只有作者讀得到（契約 §18）。
 *
 * 物件自己記得：operating_doc_objects.visibility（CAI-PRIV-2）在召喚時寫下當下的日誌空間，
 * 作者之後刪掉日誌裡那一行，它仍然是私人的。舊資料由 migration 回填推得出來的 'private'。
 *
 * 欄位是空的（舊資料推不出來、或舊版工作台寫的列）才推導。「誕生」在既有欄位裡留下了完整的痕跡：
 *
 *   - 工作台在日誌裡召喚物件時，物件的 author ＝ 當下的席位、day ＝ 當下的日誌日期（createDocObject）；
 *   - 同時在那一本日誌插一個 obj 區塊 { t: 'obj', obj: { ty: 'doc_object', rid } } 指回它；
 *   - 那一本日誌的列有 visibility（company／private）與作者。
 *
 * 所以「私人誕生」＝ 被嵌在某一本私人日誌裡，而且物件的作者與日期正好就是那一本的作者與日期。
 * 物件區段裡再召喚的子物件（會議紀錄裡開的議題）用同一條規則往下傳。
 *
 * 只認 obj 區塊（嵌入），不認行內提及（refs）：在私人日誌裡提到一個公司物件，不會讓它變私人。
 * 也要求作者與日期都對得上：把一個早就存在的公司物件嵌進自己的私人日誌，不會把它藏起來。
 *
 * 反過來，只要物件被嵌在任何一本團隊日誌、或任何一個公司可見的物件裡，它就是公司的 ——
 * 作者自己把它搬到團隊日誌，就是公開它。
 *
 * 欄位寫著 'private' 的物件同樣適用這條：被搬進團隊日誌就是公開了。寫著 'company' 的不會變私人。
 * 欄位空、又推不出來的（孤兒）照舊當公司物件。
 *
 * 純函式、不碰資料庫，方便用腳本檢查（scripts/check-private-doc-objects.mts）。
 */

import { presentStoreForViewer, type GateViewer } from "@/lib/services/viewer-gate"

type Row = Record<string, unknown>

export type JournalForPrivacy = {
  /** 日誌作者的席位代號；對不到席位時給一個不會撞到席位的字串 */
  author: string
  /** YYYY-MM-DD */
  day: string
  visibility: string
  blocks: unknown
}

export type DocObjectForPrivacy = {
  ref: string
  author: string
  day: string
  /** payload.secs */
  secs: unknown
  /** operating_doc_objects.visibility：private／company；空值才推導 */
  visibility?: string | null
}

const arr = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : [])
const str = (value: unknown): string => (typeof value === "string" ? value : "")

/** 嵌在這串區塊裡的物件（obj 區塊）。行內提及不算。 */
export function embeddedRefs(blocks: unknown): string[] {
  const out: string[] = []
  for (const b of arr(blocks)) {
    if (b.t !== "obj") continue
    const obj = (b.obj ?? null) as Row | null
    if (!obj || typeof obj.rid !== "string") continue
    if (obj.ty != null && obj.ty !== "doc_object") continue
    out.push(obj.rid)
  }
  return out
}

/** 文件物件區段裡所有的區塊。 */
function secBlocks(secs: unknown): Row[] {
  return arr(secs).flatMap((sec) => arr(sec.blocks))
}

/** 這串區塊裡每一個區塊的 id（行內留言、今日議題用 blockId 掛回這一行）。 */
export function blockIds(blocks: unknown): string[] {
  return arr(blocks).map((b) => str(b.id)).filter(Boolean)
}

export function docObjectBlockIds(secs: unknown): string[] {
  return blockIds(secBlocks(secs))
}

/**
 * 回傳私人誕生的物件 → 它的主人（席位代號）。不在表裡的就是公司物件。
 */
export function classifyPrivateDocObjects(journals: JournalForPrivacy[], docObjects: DocObjectForPrivacy[]): Map<string, string> {
  const byRef = new Map(docObjects.filter((d) => d.ref).map((d) => [d.ref, d]))
  const born = (ref: string, author: string, day: string) => {
    const d = byRef.get(ref)
    return Boolean(d && d.visibility == null && author && d.author === author && d.day === day)
  }

  // 1. 候選：存著 private 的；欄位空的話，嵌在私人日誌裡、作者與日期對得上的；
  //    再往下傳給它區段裡同作者同日誕生、欄位也空的子物件
  const candidates = new Map<string, string>()
  const queue: string[] = []
  for (const d of docObjects) {
    if (d.ref && d.visibility === "private" && !candidates.has(d.ref)) {
      candidates.set(d.ref, d.author)
      queue.push(d.ref)
    }
  }
  for (const j of journals) {
    if (j.visibility !== "private") continue
    for (const ref of embeddedRefs(j.blocks)) {
      if (!candidates.has(ref) && born(ref, j.author, j.day)) {
        candidates.set(ref, j.author)
        queue.push(ref)
      }
    }
  }
  while (queue.length) {
    const parent = byRef.get(queue.shift() as string)
    if (!parent) continue
    for (const ref of embeddedRefs(secBlocks(parent.secs))) {
      if (!candidates.has(ref) && born(ref, parent.author, parent.day)) {
        candidates.set(ref, candidates.get(parent.ref) as string)
        queue.push(ref)
      }
    }
  }

  // 2. 公司可見的閉包：團隊日誌嵌入的，加上所有非候選物件，再沿區段往下
  const company = new Set<string>()
  const walk: string[] = []
  const reach = (ref: string) => {
    if (company.has(ref) || !byRef.has(ref)) return
    company.add(ref)
    walk.push(ref)
  }
  for (const j of journals) if (j.visibility !== "private") for (const ref of embeddedRefs(j.blocks)) reach(ref)
  for (const d of docObjects) if (!candidates.has(d.ref)) reach(d.ref)
  while (walk.length) {
    const d = byRef.get(walk.shift() as string)
    if (d) for (const ref of embeddedRefs(secBlocks(d.secs))) reach(ref)
  }

  const out = new Map<string, string>()
  for (const [ref, owner] of candidates) if (!company.has(ref)) out.set(ref, owner)
  return out
}

/**
 * 把檢視者看不到的私人內容從工作台資料裡拿掉：別人私人誕生的物件、掛在它們上面的留言，
 * 以及指向別人私人日誌行或那些物件裡某一行的行內留言與今日議題。
 *
 * `hiddenBlockIds` 是別人私人日誌的區塊 id（呼叫端從那幾本日誌收集；那幾本本身不會送進 store）。
 * 負責人也一樣套用：私人日誌連負責人都讀不到，從裡面長出來的物件也是。
 */
export function hidePrivateDocObjects<T extends Record<string, unknown>>(
  store: T,
  privateOwners: Map<string, string>,
  viewerSeatKeys: string[],
  hiddenBlockIds: Iterable<string> = [],
): T {
  const mine = new Set(viewerSeatKeys)
  const hiddenRefs = new Set<string>()
  for (const [ref, owner] of privateOwners) if (!mine.has(owner)) hiddenRefs.add(ref)
  const hiddenBlocks = new Set(hiddenBlockIds)
  if (!hiddenRefs.size && !hiddenBlocks.size) return store

  const out: Record<string, unknown> = { ...store }
  if ("docObjects" in store) {
    out.docObjects = arr(store.docObjects).filter((d) => {
      if (!hiddenRefs.has(str(d.id))) return true
      for (const id of docObjectBlockIds(d.secs)) hiddenBlocks.add(id)
      return false
    })
  }
  if ("objectComments" in store) out.objectComments = arr(store.objectComments).filter((c) => !hiddenRefs.has(str(c.parent)))
  if ("lineComments" in store) out.lineComments = arr(store.lineComments).filter((c) => !hiddenBlocks.has(str(c.blockId)) && !hiddenRefs.has(str(c.parent)))
  if ("todayIssues" in store) out.todayIssues = arr(store.todayIssues).filter((t) => !hiddenBlocks.has(str(t.blockId)))
  return out as T
}

/**
 * ?@ 請求的可見度（RES-046 · ECO-2d，Owner 2026-12-05 採納）：與畫面一致。
 *
 * 畫面上：收件匣、訊號頁、通知匣只列自己發出或收到的；但寫在公司日誌（或公司可見的物件）那一行上的請求，
 * 任何打開那一頁的人都看得到標籤、決策紀錄與對話串。私人日誌裡發出的，第三人看不到那一頁，所以也看不到。
 *
 * 所以：
 *   company   那一行找得到，在公司日誌或公司可見的物件裡 → 每個席位都讀得到
 *   personal  其他（私人日誌、私人物件、那一行已刪除）→ 只有發問與被問的人
 *
 * 那一行刪掉了算 personal：第三人在畫面上本來就再也看不到它，只剩兩個當事人的收件匣。
 */
export function classifyRequestScope(requests: Row[], companyBlockIds: Set<string>): Row[] {
  // 向公司（to === '*'）的提問本來就是問所有人（詢問與回覆 S-01）。
  return requests.map((r) => ({ ...r, scope: str(r.to) === "*" || companyBlockIds.has(str(r.blockId)) ? "company" : "personal" }))
}

/**
 * LINE 原話只給當事人與負責人（Owner 2026-12-06 決定 #4）：其他人看的是那一列的摘要（text）。
 * 當事人＝納入追蹤的人（from）、被問的人（to）、原話是他說的那位成員（origin.speakerKey）。
 */
export function redactRequestOrigins<T extends Record<string, unknown>>(store: T, viewerSeatKeys: string[], full: boolean): T {
  if (full || !("requests" in store)) return store
  const mine = new Set(viewerSeatKeys)
  // 併入詢問的 LINE 原話（回覆上的 lineOrigin，Owner #4）：只給寫那一則的人與說話的成員，詢問的另一方也看摘要。
  const redactReplies = (replies: unknown) =>
    Array.isArray(replies)
      ? replies.map((m) => {
          const reply = m && typeof m === "object" ? (m as Row) : null
          const lo = reply && reply.lineOrigin && typeof reply.lineOrigin === "object" ? (reply.lineOrigin as Row) : null
          if (!reply || !lo || mine.has(str(reply.w)) || mine.has(str(lo.speakerKey))) return m
          return { ...reply, lineOrigin: { group: str(lo.group), speaker: str(lo.speaker), at: str(lo.at), quote: "", redacted: true } }
        })
      : replies
  return {
    ...store,
    requests: arr(store.requests).map((r0) => {
      const r = Array.isArray(r0.replies) ? { ...r0, replies: redactReplies(r0.replies) } : r0
      const origin = r.origin && typeof r.origin === "object" ? (r.origin as Row) : null
      if (!origin) return r
      if (mine.has(str(r.from)) || mine.has(str(r.to)) || mine.has(str(origin.speakerKey))) return r
      return { ...r, origin: { ...origin, quote: "", context: [], redacted: true } }
    }),
  }
}

/**
 * 任務留言上的 LINE 原話（Owner #4）：留言跟著任務大家都讀得到，原話只給當事人與負責人。
 * 當事人＝寫這則留言的人、LINE 上說這句話的成員（speakerKey）。其他人拿到的是遮蔽過的副本。
 */
export function redactCommentLineOrigins<T extends Record<string, unknown>>(store: T, viewerSeatKeys: string[], full: boolean): T {
  if (full || !("objectComments" in store)) return store
  const mine = new Set(viewerSeatKeys)
  return {
    ...store,
    objectComments: arr(store.objectComments).map((c) => {
      const origin = c.lineOrigin && typeof c.lineOrigin === "object" ? (c.lineOrigin as Row) : null
      if (!origin) return c
      if (mine.has(str(c.w)) || mine.has(str(origin.speakerKey))) return c
      return { ...c, lineOrigin: { group: str(origin.group), speaker: str(origin.speaker), at: str(origin.at), quote: "", redacted: true } }
    }),
  }
}

/** 只留檢視者讀得到的請求：公司那一行上的，或自己發出／收到的。負責人也一樣。 */
export function hideOthersPersonalRequests<T extends Record<string, unknown>>(store: T, viewerSeatKeys: string[]): T {
  if (!("requests" in store)) return store
  const mine = new Set(viewerSeatKeys)
  return { ...store, requests: arr(store.requests).filter((r) => r.scope === "company" || mine.has(str(r.from)) || mine.has(str(r.to))) }
}

/**
 * AI 共享對話（RES-038 §4）用的那一份：每個席位都看得到的部分。
 *
 * 共享對話的答案公司裡每個席位都讀得到，所以語料只能是所有人的交集：
 *   - 金流照「沒有參與任何專案的成員」過濾（operating-store-scope.ts）—— 交易全部不帶，專案拿掉預算、獎金率、上限；
 *   - 私人日誌裡誕生的文件物件與掛在上面的留言一律拿掉，連提問者自己的也不留；
 *   - 請求只留寫在公司那一行上的（classifyRequestScope）。
 *   - 專案底下的列（任務、階段、里程碑、議題串、會議…）只留每個席位都參與的專案（可見性關卡的交集）。
 * 負責人在共享對話裡問也一樣：問的人看得到，不代表讀答案的人看得到；要問其他專案請用私人對話。
 */
export function companyCommonStore<T extends Record<string, unknown>>(store: T, privateDocOwners: Map<string, string>, commonViewer?: GateViewer): T {
  // 可見性關卡（第 39 輪，Owner #47「成員問 AI 限看得到的」）：專案子列只留所有席位都看得到的專案
  // （commonViewerFor 的交集）；沒給或算失敗就退到 { full:false, seatKeys:[] }＝不帶任何專案子列。
  let common: Record<string, unknown>
  try {
    common = presentStoreForViewer(store, commonViewer && !commonViewer.full ? commonViewer : { full: false, seatKeys: [] })
  } catch {
    common = presentStoreForViewer(store, { full: false, seatKeys: [] })
  }
  common = { ...common }
  if ("docObjects" in common) common.docObjects = arr(common.docObjects).filter((d) => !privateDocOwners.has(str(d.id)))
  if ("objectComments" in common) common.objectComments = arr(common.objectComments).filter((c) => !privateDocOwners.has(str(c.parent)))
  // 請求只留寫在公司那一行上的：兩個人之間的私人往來，不能出現在大家都讀得到的答案裡（ECO-2d）
  if ("requests" in common)
    common.requests = arr(redactRequestOrigins({ requests: arr(common.requests).filter((r) => r.scope === "company") }, [], false).requests)
  if ("objectComments" in common) common.objectComments = arr(redactCommentLineOrigins({ objectComments: common.objectComments }, [], false).objectComments)
  return common as T
}

/** 文件物件參考碼 `{TYPE}-JRNL-{SEQ:6}-{DATE}` 裡用過的最大序號（與 template-objects.source.js 同一條 regex）。 */
export function docRefFloor(refs: string[]): number {
  let max = 0
  for (const ref of refs) {
    const m = /^[A-Z0-9]+-JRNL-(\d{6})-/.exec(ref)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return max
}
