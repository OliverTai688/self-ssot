/**
 * AI 命名的規則與整理（RES-043 §3.3、§5.1）。純函式，不連雲端、不呼叫 Claude。
 *
 * AI 名稱是主名稱，也是雲端上的實際檔名；原始檔名永不改，存在登記簿，並寫進雲端檔案的說明欄。
 * 對客戶共用的資料夾裡的檔不改名（客戶看得到）。
 */

/** 給 Claude 的命名規則。規則的來源寫在 RES-043 §5.1。 */
export const NAMING_RULES = `命名規則（依文件類型，第一個符合的就用它）：
1. 報價單：「報價日-類型-當日序號 報價單 - 名稱」。類型是 web（網頁）、ai（SSOT 系統）、edu（教育）、mk（行銷）、th（其他）。例：「20261118-mk-01 報價單 - 社區活動企劃」。
2. 會議紀錄、逐字稿、訪談紀錄：「YYYYMMDD - 主題（對象）」。例：「20261113 - AI 應用情境討論（客戶A）」。逐字稿在主題後加「逐字稿」。
3. 里程碑交付物（原檔名有 _M01_ 這類編號）：「YYYYMMDD_Mnn_名稱」。
4. 其他：「YYYYMMDD_類型_主題（專案簡稱）」。類型用兩到四個字，例如：合約、需求書、提案書、規格書、企劃、報告、簡報、試算表、獎金確認單、素材、照片、筆記、範本。

日期：優先用文件內容裡的日期（簽約日、會議日、報價日）；內容沒有的話，用原檔名裡的日期；都沒有才用最後修改日。格式一律 YYYYMMDD。
名稱要讓人不打開檔案也知道是什麼、屬於哪個專案。用繁體中文，保留原本的專有名詞、客戶名、產品名，不要翻譯英文專有名詞。
不要寫副檔名、不要用「/」「\\」、不要超過 60 個字。
原檔名已經符合規則而且清楚的，keep 設 true，不要為了改而改。`

const ILLEGAL = /[\\/\u0000-\u001f\u007f]/g

export function sanitizeName(name: string): string {
  return name.replace(ILLEGAL, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim()
}

/** Google 文件、試算表等原生格式沒有副檔名；其他檔案保留原本的副檔名（.pdf、.docx…）。 */
export function withExtension(base: string, originalName: string, mimeType: string | null): string {
  const clean = sanitizeName(base.replace(/\.[A-Za-z0-9]{1,5}$/, ""))
  if (mimeType?.startsWith("application/vnd.google-apps.")) return clean
  const ext = originalName.match(/\.([A-Za-z0-9]{1,5})$/)?.[1]
  return ext ? `${clean}.${ext}` : clean
}

/** 已經符合四條規則之一的檔名。 */
export function conformsToRule(name: string): boolean {
  const base = name.replace(/\.[A-Za-z0-9]{1,5}$/, "")
  return (
    /^\d{8}-(web|ai|edu|mk|th)-\d{2} 報價單 - .+/.test(base) ||
    /^\d{8} - .+（.+）/.test(base) ||
    /^\d{8}_M\d{2}_.+/.test(base) ||
    /^\d{8}_[^_]{2,6}_.+/.test(base)
  )
}

/** 對客戶或外部共用的資料夾名稱（與重組時的判斷一致）。這些資料夾裡的檔不改名。 */
export const SHARED_FOLDER_PATTERN = /共用|提供客戶|提供的資料/

export type NameSuggestion = {
  keep: boolean
  name: string
  date: string | null
  kind: string
  reason: string
  confidence: number
}

/** 把 Claude 的建議整理成最後要寫到雲端的檔名；不需要改的回傳 null。 */
export function finalName(input: { suggestion: NameSuggestion; originalName: string; currentName: string; mimeType: string | null }): string | null {
  if (input.suggestion.keep) return null
  const name = withExtension(input.suggestion.name, input.originalName, input.mimeType)
  if (!name || name === input.currentName) return null
  if (!/^\d{8}/.test(name)) return null // 規則都以日期開頭；沒有日期代表 Claude 沒照規則，不採用
  return name
}

export const ORIGINAL_NAME_PREFIX = "原始檔名："

/** 說明欄：已經有原始檔名就不重複寫；有其他說明就接在後面。 */
export function descriptionWithOriginal(current: string | undefined, originalName: string): string {
  const line = ORIGINAL_NAME_PREFIX + originalName
  if (!current?.trim()) return line
  if (current.includes(ORIGINAL_NAME_PREFIX)) return current
  return `${current.trim()}\n${line}`
}

/** 復原時拿掉我們加上的那一行。 */
export function descriptionWithoutOriginal(current: string | undefined): string {
  return (current ?? "")
    .split("\n")
    .filter((line) => !line.startsWith(ORIGINAL_NAME_PREFIX))
    .join("\n")
    .trim()
}
