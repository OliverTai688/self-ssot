/**
 * 物件登錄（RES-046 §6 · ECO-2）：網站上每一類資料，AI 是怎麼用的，只在這裡登記一次。
 *
 *   OBJECT_REGISTRY   AI 語料裡的物件型別：從 store 哪一格來、怎麼變成可搜尋的全文、共享對話能不能帶。
 *                     `objects.search`／`objects.get` 與引用 `<type>:<id>` 都由這裡來。
 *   STORE_COVERAGE    operating store 的**每一格**都要在這裡分類：當物件給 AI、由某個工具組讀、
 *                     刻意不給（附理由）、或還沒接（附說明）。新增 store 欄位卻沒分類，
 *                     `pnpm ops:object-coverage:check` 會失敗 —— 這就是「模組要登記才算完工」。
 *
 * 這一檔是純函式，不碰資料庫：store 已由 loadOperatingStore 依 viewer 席位過濾（FIN-10、CAI-PRIV-1），
 * 這裡不再判斷權限，只決定「看得到的資料怎麼交給 AI」。
 *
 * 物件型別的順序與 OBJECT_TYPES（corpus.ts）一致；那份清單也是 `search_objects` 工具的 enum，
 * 上線後不改順序與名稱（改了會讓工具定義變動、快取失效、舊對話接不上）。
 */
import {
  flattenObject,
  OBJECT_TYPE_LABEL,
  OBJECT_TYPES,
  type CorpusObject,
  type ObjectType,
  type RawBlock,
} from "../journal-ai/corpus"

type Row = Record<string, unknown>
const list = (store: Record<string, unknown>, key: string): Row[] => (Array.isArray(store[key]) ? (store[key] as Row[]) : [])
const str = (v: unknown) => (typeof v === "string" ? v : "")
const TEXTY = (t: unknown) => t !== "divider" && t !== "obj"

/** 營運工作台的模組（rail／分頁）。覆蓋率報表依這個分組。 */
export type WorkbenchModule =
  | "日誌"
  | "專案"
  | "營運日曆"
  | "決策"
  | "承諾"
  | "金流"
  | "容量與出勤"
  | "文件"
  | "回覆請求"
  | "專案對話"
  | "證據庫"

/**
 * company：公司資料；private：可能是某人的私人資料（store 已只留 viewer 自己的）；
 * financial：金額與帳務，store 已依席位過濾（FIN-10），共享對話另有邊界。
 */
export type ObjectDataClass = "company" | "private" | "financial"

export type CorpusEntry = { rid: string; name: string; day: string; body: string; label?: string }

/**
 * 只進語料、不進 search_objects enum 的型別（RES-046 ECO-2 第二輪）。
 * 工具定義被 TL1 釘住（快取、舊對話接得上），所以新型別不加進 enum：
 * 不指定型別的搜尋找得到它們，get_object 用 cite 讀得到，引用照常驗證。
 */
export const EXTRA_OBJECT_TYPES = ["occasion", "rhythm", "library_file", "commitment", "commit_doc", "thread", "request"] as const
export type ExtraObjectType = (typeof EXTRA_OBJECT_TYPES)[number]
export type RegistryType = ObjectType | ExtraObjectType

export type ObjectTypeDef = {
  type: RegistryType
  label: string
  module: WorkbenchModule
  /** 從 operating store 的哪一格來。 */
  storeKey: string
  dataClass: ObjectDataClass
  /**
   * 共享對話（companyOnly，RES-038 §4）時這一列能不能帶。多數型別由 companyCommonStore 先濾好，
   * 這裡只放 store 濾不到的（檔案與連結的 space）。
   */
  sharedOk?: (row: Row) => boolean
  toCorpus: (row: Row) => CorpusEntry
}

const DOC_SUBTYPE_LABEL: Record<string, string> = { agenda: "議題", meeting: "會議紀錄", interview: "訪談稿", standup: "Standup", review: "回顧" }

function docObjectText(d: Row): string {
  const parts: string[] = []
  const secs = Array.isArray(d.secs) ? (d.secs as Row[]) : []
  for (const sec of secs) {
    if (str(sec.title)) parts.push(`## ${str(sec.title)}`)
    const blocks = Array.isArray(sec.blocks) ? (sec.blocks as RawBlock[]) : []
    if (blocks.length) for (const b of blocks) { if (TEXTY(b.t) && typeof b.text === "string" && b.text.trim()) parts.push(b.text) }
    else if (str(sec.text)) parts.push(str(sec.text))
  }
  if (d.agenda) parts.push(flattenObject(d.agenda, 4000))
  return parts.join("\n")
}

const teamSpaceOnly = (row: Row) => str(row.space) === "team"
const lines = (parts: Array<string | false>) => parts.filter((p): p is string => typeof p === "string" && p.length > 0).join("\n")
const names = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x).join("、") : "")
/** 活動的準備清單：字串或 {t, done} 都收。 */
const flatPrep = (v: unknown) =>
  Array.isArray(v) ? v.map((p) => (typeof p === "string" ? p : p && typeof p === "object" ? str((p as Row).t) || str((p as Row).text) : "")).filter(Boolean).join("；") : ""
/** 與工作台的 commitStatus 相同：已完成、最近兩筆有未履行就落後、沒有紀錄待回顧、其餘履行中。 */
function commitStatus(c: Row): string {
  if (str(c.st) === "已完成") return "已完成"
  const logs = Array.isArray(c.logs) ? (c.logs as Row[]) : []
  if (logs.slice(0, 2).some((l) => l.ok === false)) return "落後"
  if (!logs.length) return "待回顧"
  return "履行中"
}
/** 與 replies.source.js 的狀態一致：通知不追蹤；有回覆或已解決就結束；其餘等回覆。 */
function requestState(r: Row): string {
  if (str(r.kind) === "notice") return "通知（不需回覆）"
  if (str(r.choice)) return "已決定"
  if (typeof r.resolvedAt === "number" && r.resolvedAt > 0) return "已解決"
  if (typeof r.firstReplyAt === "number" && r.firstReplyAt > 0) return "已回覆"
  if (str(r.deferReason)) return "延後"
  return "等回覆"
}
/** 承諾文件常是整份合約或手冊；全文給前段，條文細節由承諾頁看。 */
const COMMIT_DOC_CAP = 8000
/** 文件庫只取最新版本內文的前段；全文由 files.read（檔案物件）或文件庫抽屜看。 */
const LIBRARY_TEXT_CAP = 6000

export const OBJECT_REGISTRY: Record<RegistryType, ObjectTypeDef> = {
  doc_object: {
    type: "doc_object",
    label: OBJECT_TYPE_LABEL.doc_object,
    module: "日誌",
    storeKey: "docObjects",
    dataClass: "private",
    toCorpus: (d) => ({ rid: str(d.id), name: str(d.title), day: str(d.day), body: docObjectText(d), label: DOC_SUBTYPE_LABEL[str(d.type)] ?? OBJECT_TYPE_LABEL.doc_object }),
  },
  issue: {
    type: "issue",
    label: OBJECT_TYPE_LABEL.issue,
    module: "專案",
    storeKey: "issues",
    dataClass: "company",
    toCorpus: (x) => ({ rid: str(x.id), name: str(x.t), day: str(x.created), body: flattenObject(x) }),
  },
  project: {
    type: "project",
    label: OBJECT_TYPE_LABEL.project,
    module: "專案",
    storeKey: "projects",
    dataClass: "company",
    toCorpus: (x) => ({ rid: str(x.id), name: str(x.t), day: "", body: flattenObject(x) }),
  },
  decision: {
    type: "decision",
    label: OBJECT_TYPE_LABEL.decision,
    module: "決策",
    storeKey: "decisions",
    dataClass: "company",
    toCorpus: (x) => ({ rid: str(x.id), name: str(x.t), day: str(x.d), body: flattenObject(x) }),
  },
  txn: {
    type: "txn",
    label: OBJECT_TYPE_LABEL.txn,
    module: "金流",
    storeKey: "txns",
    dataClass: "financial",
    toCorpus: (x) => ({ rid: str(x.id), name: str(x.t), day: str(x.d), body: flattenObject(x) }),
  },
  asset: {
    type: "asset",
    label: OBJECT_TYPE_LABEL.asset,
    module: "文件",
    storeKey: "assets",
    dataClass: "private",
    sharedOk: teamSpaceOnly,
    toCorpus: (x) => ({ rid: str(x.id), name: str(x.name), day: str(x.day), body: [str(x.name), `kind: ${str(x.kind)}`, str(x.text)].filter(Boolean).join("\n") }),
  },
  link: {
    type: "link",
    label: OBJECT_TYPE_LABEL.link,
    module: "日誌",
    storeKey: "links",
    dataClass: "private",
    sharedOk: teamSpaceOnly,
    toCorpus: (x) => ({ rid: str(x.id), name: str(x.title), day: str(x.day), body: [str(x.title), str(x.url), str(x.note)].filter(Boolean).join("\n") }),
  },
  occasion: {
    type: "occasion",
    label: "活動",
    module: "營運日曆",
    storeKey: "occasions",
    dataClass: "company",
    toCorpus: (x) => ({
      rid: str(x.id),
      name: str(x.title),
      day: str(x.onDate),
      body: lines([
        str(x.title),
        str(x.cat) && `類別：${str(x.cat)}`,
        str(x.onDate) && `日期：${str(x.onDate)}${str(x.endOn) ? " → " + str(x.endOn) : ""}`,
        str(x.place) && `地點：${str(x.place)}`,
        names(x.actorIds) && `參與：${names(x.actorIds)}`,
        str(x.projectId) && `專案：${str(x.projectId)}`,
        str(x.guests) && `外部與會者：${str(x.guests)}`,
        flatPrep(x.prep) && `準備：${flatPrep(x.prep)}`,
        str(x.cautions) && `注意事項：${str(x.cautions)}`,
        str(x.recap) && `回顧：${str(x.recap)}`,
      ]),
    }),
  },
  rhythm: {
    type: "rhythm",
    label: "節律",
    module: "營運日曆",
    storeKey: "rhythms",
    dataClass: "company",
    toCorpus: (x) => ({
      rid: str(x.id),
      name: str(x.title),
      day: str(x.dtstart),
      body: lines([
        str(x.title),
        `種類：${str(x.kind)}${str(x.scope) ? "（" + str(x.scope) + "）" : ""}${x.active === false ? "，已停用" : ""}`,
        str(x.rrule) && `規則：${str(x.rrule)}${str(x.timeOfDay) ? " " + str(x.timeOfDay) : ""}`,
        str(x.dtstart) && `開始：${str(x.dtstart)}${str(x.until) ? "，到 " + str(x.until) : ""}`,
        names(x.ownerIds) && `負責：${names(x.ownerIds)}`,
      ]),
    }),
  },
  library_file: {
    type: "library_file",
    label: "文件庫",
    module: "文件",
    storeKey: "files",
    dataClass: "private",
    sharedOk: teamSpaceOnly,
    toCorpus: (x) => {
      const versions = Array.isArray(x.versions) ? (x.versions as Row[]) : []
      const latest = versions.at(-1)
      const text = latest ? str(latest.text).slice(0, LIBRARY_TEXT_CAP) : ""
      return {
        rid: str(x.id),
        name: str(x.name),
        day: latest && typeof latest.at === "string" ? latest.at.slice(0, 10) : "",
        body: lines([str(x.name), str(x.category) && `分類：${str(x.category)}`, str(x.tags) && `標籤：${str(x.tags)}`, `版本：${versions.length}`, text]),
      }
    },
  },
  commitment: {
    type: "commitment",
    label: "承諾",
    module: "承諾",
    storeKey: "commitments",
    dataClass: "company",
    toCorpus: (x) => {
      const logs = Array.isArray(x.logs) ? (x.logs as Row[]) : []
      return {
        rid: str(x.id),
        name: str(x.t),
        day: logs.length ? str(logs[0].d) : "",
        body: lines([
          str(x.t),
          `方向：${str(x.dir)}`,
          `狀態：${commitStatus(x)}`,
          str(x.owner) && `負責：${str(x.owner)}`,
          str(x.due) && `期限或頻率：${str(x.due)}`,
          str(x.doc) && `出自文件：${str(x.doc)}${str(x.clause) ? "，條文 " + str(x.clause) : ""}`,
          ...logs.slice(0, 20).map((l) => `${str(l.d)} ${l.ok === true ? "已履行" : l.ok === false ? "未履行" : "待確認"}：${str(l.t)}${str(l.src) ? "（" + str(l.src) + "）" : ""}`),
        ]),
      }
    },
  },
  commit_doc: {
    type: "commit_doc",
    label: "承諾文件",
    module: "承諾",
    storeKey: "docs",
    dataClass: "company",
    toCorpus: (x) => {
      const clauses = Array.isArray(x.clauses) ? (x.clauses as Row[]) : []
      return {
        rid: str(x.id),
        name: str(x.t),
        day: "",
        body: lines([str(x.t), `方向：${str(x.dir)}`, ...clauses.map((c) => `${str(c.ref)} ${str(c.text)}`.trim())]).slice(0, COMMIT_DOC_CAP),
      }
    },
  },
  thread: {
    type: "thread",
    label: "議題串",
    module: "專案對話",
    storeKey: "threads",
    dataClass: "company",
    toCorpus: (x) => {
      const msgs = Array.isArray(x.msgs) ? (x.msgs as Row[]) : []
      const close = x.close && typeof x.close === "object" ? (x.close as Row) : null
      return {
        rid: str(x.id),
        name: str(x.t),
        day: msgs.length ? str(msgs[msgs.length - 1].ts) : "",
        body: lines([
          str(x.t),
          str(x.p) && `專案：${str(x.p)}`,
          x.closed ? "狀態：已結案" : "狀態：進行中",
          close ? lines([str(close.sum) && `摘要：${str(close.sum)}`, str(close.dec) && `決定：${str(close.dec)}`, str(close.act) && `行動：${str(close.act)}`, str(close.un) && `未解決：${str(close.un)}`]) : false,
          ...msgs.slice(-40).map((m) => `${str(m.ts)} ${str(m.w)}：${str(m.x)}`),
        ]),
      }
    },
  },
  request: {
    type: "request",
    label: "請求",
    module: "回覆請求",
    storeKey: "requests",
    dataClass: "private",
    // store 已依 scope 過濾（ECO-2d）；共享對話再保險一次：只帶寫在公司那一行上的
    sharedOk: (row) => str(row.scope) === "company",
    toCorpus: (x) => {
      const replies = Array.isArray(x.replies) ? (x.replies as Row[]) : []
      const options = Array.isArray(x.options) ? (x.options as unknown[]).filter((o): o is string => typeof o === "string" && !!o) : []
      const kind = str(x.kind)
      return {
        rid: str(x.id),
        name: str(x.text).slice(0, 80) || str(x.id),
        day: str(x.day),
        label: kind === "decision" ? "決策卡" : kind === "notice" ? "通知" : "請求",
        body: lines([
          str(x.text),
          `${str(x.from)} → ${str(x.to)}`,
          `狀態：${requestState(x)}`,
          options.length > 0 && `選項：${options.join("／")}`,
          str(x.choice) && `選定：${str(x.choice)}`,
          str(x.deferReason) && `延後理由：${str(x.deferReason)}`,
          ...replies.slice(-20).map((r) => `${str(r.ts)} ${str(r.w)}：${str(r.choice) ? "選了「" + str(r.choice) + "」" : str(r.x)}`),
        ]),
      }
    },
  },
}

/** 先依 OBJECT_TYPES 的順序（原本 7 種的語料順序不變），再接只進語料的型別。 */
export const OBJECT_TYPE_DEFS: readonly ObjectTypeDef[] = [...OBJECT_TYPES, ...EXTRA_OBJECT_TYPES].map((t) => OBJECT_REGISTRY[t])

/**
 * 把（已依 viewer 過濾的）store 變成 AI 語料裡的物件。留言掛在物件上（objectComments），
 * 共享對話時套用各型別的 sharedOk。
 */
export function corpusObjectsFromStore(store: Record<string, unknown>, opts: { companyOnly?: boolean } = {}): CorpusObject[] {
  const commentsByParent = new Map<string, CorpusObject["comments"]>()
  for (const c of list(store, "objectComments")) {
    const parent = str(c.parent)
    if (!parent) continue
    const bucket = commentsByParent.get(parent) ?? []
    bucket.push({ who: str(c.w), text: str(c.x), day: str(c.day) })
    commentsByParent.set(parent, bucket)
  }
  const objects: CorpusObject[] = []
  for (const def of OBJECT_TYPE_DEFS) {
    for (const row of list(store, def.storeKey)) {
      if (opts.companyOnly && def.sharedOk && !def.sharedOk(row)) continue
      const e = def.toCorpus(row)
      if (!e.rid) continue
      objects.push({ ty: def.type, rid: e.rid, label: e.label ?? def.label, name: e.name || e.rid, day: e.day, body: e.body, comments: commentsByParent.get(e.rid) ?? [] })
    }
  }
  return objects
}

/* ---------- 覆蓋率：store 的每一格都要分類 ---------- */

export type StoreCoverage =
  /** 當 AI 語料的物件（objects.search／objects.get、引用 <type>:<id>） */
  | { use: "object"; module: WorkbenchModule; type: RegistryType; note?: string }
  /** 由某個工具組讀（不是通用物件） */
  | { use: "toolset"; module: WorkbenchModule; toolset: "journal" | "project" | "cashflow"; note: string }
  /** 掛在物件上一起給（例如留言） */
  | { use: "attached"; module: WorkbenchModule; to: string; note: string }
  /** 刻意不給 AI */
  | { use: "excluded"; module: WorkbenchModule; reason: string }
  /** 還沒接，之後要接 */
  | { use: "not_yet"; module: WorkbenchModule; note: string }

export const STORE_COVERAGE: Record<string, StoreCoverage> = {
  // 日誌
  journal: { use: "toolset", module: "日誌", toolset: "journal", note: "日誌行由 corpus-loader 另查資料庫（同 store 條件），journal.search／read_day" },
  journalPeer: { use: "toolset", module: "日誌", toolset: "journal", note: "同上；store 的 peer 會互相蓋掉，AI 不用這一格" },
  privateJournal: { use: "toolset", module: "日誌", toolset: "journal", note: "同上；只有作者本人的私人日誌" },
  docObjects: { use: "object", module: "日誌", type: "doc_object", note: "私人日誌誕生的只有作者看得到（CAI-PRIV-1）" },
  links: { use: "object", module: "日誌", type: "link" },
  dayLogs: { use: "toolset", module: "日誌", toolset: "journal", note: "journal.activity" },
  objectComments: { use: "attached", module: "日誌", to: "OBJECT_REGISTRY 的每個物件", note: "物件上的留言" },
  lineComments: { use: "not_yet", module: "日誌", note: "日誌行上的留言還沒進語料" },
  journalComments: { use: "not_yet", module: "日誌", note: "整篇日誌的留言還沒進語料" },
  todayIssues: { use: "not_yet", module: "日誌", note: "今日議題（日誌右側）還沒進語料" },
  // 專案
  goals: { use: "not_yet", module: "專案", note: "公司目標；專案只帶 goal 代號" },
  projects: { use: "object", module: "專案", type: "project", note: "另由 project.* 讀完整結構" },
  issues: { use: "object", module: "專案", type: "issue", note: "ProjectTask；另由 project.* 依里程碑讀" },
  phases: { use: "toolset", module: "專案", toolset: "project", note: "project.get" },
  milestones: { use: "toolset", module: "專案", toolset: "project", note: "project.get、里程碑膠囊" },
  phaseCycles: { use: "toolset", module: "專案", toolset: "project", note: "project.get" },
  objectives: { use: "toolset", module: "專案", toolset: "project", note: "project.get 的里程碑帶上目標（ECO-2 第二輪）" },
  folders: { use: "not_yet", module: "專案", note: "專案硬碟的資料夾結構" },
  // 營運日曆
  rhythms: { use: "object", module: "營運日曆", type: "rhythm", note: "引用開「節律」表單" },
  sessions: { use: "not_yet", module: "營運日曆", note: "節律場次（沒有 id，之後併進節律的全文）" },
  occasions: { use: "object", module: "營運日曆", type: "occasion", note: "引用開「活動」表單" },
  // 決策、承諾
  decisions: { use: "object", module: "決策", type: "decision" },
  docs: { use: "object", module: "承諾", type: "commit_doc", note: "條文全文前 8000 字；引用開承諾頁並選到該文件" },
  commitments: { use: "object", module: "承諾", type: "commitment", note: "狀態與工作台 commitStatus 相同；引用開承諾頁並選到該條文" },
  threads: { use: "object", module: "專案對話", type: "thread", note: "最近 40 則訊息與結案五欄；引用開專案的議題串" },
  // 金流
  txns: { use: "object", module: "金流", type: "txn", note: "store 已依席位過濾；共享對話不帶（companyCommonStore）" },
  periods: { use: "toolset", module: "金流", toolset: "cashflow", note: "finance.*，只讀封帳快照，只給負責人" },
  contracts: { use: "not_yet", module: "金流", note: "合約與期款；目前只經封帳快照間接讀到" },
  terms: { use: "not_yet", module: "金流", note: "合約期款" },
  accounts: { use: "excluded", module: "金流", reason: "現金帳戶（只給負責人，RES-037 D2 不給 AI）" },
  cashConfig: { use: "excluded", module: "金流", reason: "支出假設與設定" },
  invoices: { use: "not_yet", module: "金流", note: "發票；目前只經封帳快照間接讀到" },
  intake: { use: "excluded", module: "金流", reason: "收件匣（RES-037 D2）" },
  reimb: { use: "excluded", module: "金流", reason: "報帳（RES-037 D2）" },
  bank: { use: "excluded", module: "金流", reason: "銀行對帳（RES-037 D2）" },
  payroll: { use: "excluded", module: "金流", reason: "薪資（RES-037 D2）" },
  // 容量與出勤
  capacity: { use: "not_yet", module: "容量與出勤", note: "週配置" },
  timesheet: { use: "excluded", module: "容量與出勤", reason: "出勤紀錄是法遵文件，含個人工時（FIN-9）；專案工時由 FIN-5 進封帳快照" },
  // 文件
  assets: { use: "object", module: "文件", type: "asset", note: "files.read 可讀圖、PDF、Office 內文" },
  files: { use: "object", module: "文件", type: "library_file", note: "最新版本內文前 6000 字；私人文件只有作者看得到，共享對話只帶公司文件庫" },
  // 其他
  requests: { use: "object", module: "回覆請求", type: "request", note: "寫在公司那一行上的每個席位讀得到，其他只有當事人（ECO-2d）；共享對話只帶公司那一行上的；引用跳回那一行" },
  chatChannels: { use: "not_yet", module: "專案對話", note: "專案聊天室；含 LINE 鏡像，要先定客戶訊息的邊界" },
  chatMessages: { use: "not_yet", module: "專案對話", note: "同上" },
  repos: { use: "not_yet", module: "證據庫", note: "Evidence Repo" },
}

export type CoverageRow = { storeKey: string } & StoreCoverage

export function coverageRows(): CoverageRow[] {
  return Object.entries(STORE_COVERAGE).map(([storeKey, c]) => ({ storeKey, ...c }))
}

export function coverageSummary(): Record<StoreCoverage["use"], number> {
  const out: Record<StoreCoverage["use"], number> = { object: 0, toolset: 0, attached: 0, excluded: 0, not_yet: 0 }
  for (const c of Object.values(STORE_COVERAGE)) out[c.use] += 1
  return out
}
