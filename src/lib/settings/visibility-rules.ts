/**
 * 身分與可見性（PLN-077 第 32 輪 · G-11）：成員看得到什麼、為什麼、依據哪一條。
 *
 * 畫面不再寫死文案：這份清單在伺服器上依「目前的組織設定」算出來，跟著設定快照下去。
 * 每一列寫明實際擋在哪裡（enforcedIn），改規則時要兩邊一起改：
 *   - 讀取：src/lib/services/operating-store-scope.ts（成員只拿自己參與的專案、自己的薪資與出勤）
 *   - 寫入：src/lib/services/operating-commands.service.ts（帳本只有負責人記，SSOT-10）
 *   - 稽核：src/app/api/company/operating/audit/route.ts（僅負責人）
 *   - §20.4：org.memberSeesOwnerCapacity（extensions.source.js 容量頁依設定移除負責人那一欄）
 * 成員只拿到自己的那一份（沒有「成員看不看得到」欄）；負責人多一欄 member。
 */

export type VisibilityBasis = "§18" | "§9.6" | "§20.4" | "SSOT-10" | "本人"

/** 依據的條文摘要：hover 顯示，點一下展開。 */
export const VISIBILITY_BASIS_TEXT: Record<VisibilityBasis, string> = {
  "§18": "§18 保密：契約第 18 條。公司營運、財務與他人的資料只開放給需要的人。",
  "§9.6": "§9.6：契約第 9.6 條。參與專案的人看得到該專案的收入與成本，用來評估這個案子。",
  "§20.4": "§20.4 資安遮蔽：契約第 20.4 條。工作負荷資料不得作為考核依據；負責人的週配置要不要給成員看，由組織設定決定。",
  "SSOT-10": "SSOT-10：系統規則。帳本只有負責人記；成員只能看自己參與專案的部分，單據走報帳送出。",
  本人: "本人：自己的資料自己看得到。",
}

type RuleDef = {
  key: string
  data: string
  basis: VisibilityBasis
  enforcedIn: string
  member: (org: Record<string, unknown>) => { sees: boolean; why: string }
}

const RULES: RuleDef[] = [
  { key: "cash", data: "公司現金部位與 runway", basis: "§18", enforcedIn: "operating-store-scope.ts", member: () => ({ sees: false, why: "只有負責人需要做資金決策" }) },
  { key: "ownProjectMoney", data: "自己參與專案的收入與成本", basis: "§9.6", enforcedIn: "operating-store-scope.ts", member: () => ({ sees: true, why: "你要算這個案子賺不賺" }) },
  { key: "otherProjectMoney", data: "沒參與的專案金額", basis: "§18", enforcedIn: "operating-store-scope.ts", member: () => ({ sees: false, why: "客戶報價保密" }) },
  { key: "othersPay", data: "他人薪資與獎金", basis: "§18", enforcedIn: "operating-store-scope.ts", member: () => ({ sees: false, why: "個人資料" }) },
  { key: "ownPay", data: "自己的薪資、出勤、報帳", basis: "本人", enforcedIn: "operating-store-scope.ts", member: () => ({ sees: true, why: "本人資料" }) },
  {
    key: "ownerCapacity",
    data: "負責人的週配置",
    basis: "§20.4",
    enforcedIn: "org.memberSeesOwnerCapacity",
    member: (org) =>
      org["org.memberSeesOwnerCapacity"] === false
        ? { sees: false, why: "組織設定目前關閉" }
        : { sees: true, why: "組織設定目前開啟" },
  },
  { key: "audit", data: "稽核紀錄", basis: "§18", enforcedIn: "api/company/operating/audit", member: () => ({ sees: false, why: "由負責人檢視" }) },
  { key: "ledger", data: "帳本（記帳）", basis: "SSOT-10", enforcedIn: "operating-commands.service.ts", member: () => ({ sees: true, why: "只能看；單據走報帳送出" }) },
]

export type VisibilityRow = {
  key: string
  data: string
  /** 檢視者自己看不看得到 */
  you: boolean
  why: string
  basis: VisibilityBasis
  basisText: string
  /** 只有負責人拿得到：成員看不看得到、為什麼 */
  member?: { sees: boolean; why: string }
}

export function visibilityRowsFor(role: "owner" | "member", org: Record<string, unknown>): VisibilityRow[] {
  return RULES.map((rule) => {
    const member = rule.member(org)
    const base = { key: rule.key, data: rule.data, basis: rule.basis, basisText: VISIBILITY_BASIS_TEXT[rule.basis] }
    if (role === "member") return { ...base, you: member.sees, why: member.why }
    return { ...base, you: true, why: "負責人", member }
  })
}
