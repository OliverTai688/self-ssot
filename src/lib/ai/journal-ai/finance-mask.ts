/**
 * 分享前確認（新版介面 A-09 · AI-02 · PLN-077 第 20 輪）：金流資料是要另外確認的一類，答案裡的金流數字可以遮掉。
 *
 * 純函式：伺服器（讀共享對話、送給模型的歷史）與檢查腳本共用。
 *   - isFinanceCite：這個引用是不是金流資料（交易、期、合約、發票、報帳、薪資、銀行、單據、帳戶、月結快照、專案預算）。
 *   - maskFinanceNumbers：把文字裡像金額的數字換成「▇▇」。寧可多遮（安全驗證第 20 輪第一次修正）：
 *       遮：幣別開頭（NT$、US$、NTD、USD、TWD、$，含全形）、帶金額單位（元、萬、千、億、塊、k、NTD、TWD、USD）、
 *           千分位、表格儲存格裡的數字、三位數以上的獨立數字（含小數）；負號（- − －）與括號負數一起遮。
 *       也遮：中文數字接金額單位或夾萬千億（三萬元、九萬三千元、九三〇〇〇）、NT／RMB 等字母前綴（有千分位或 5 位數以上）、
 *           檔名裡的金額（柏翰_93000元.pdf、invoice_93000.pdf）、93 000、93'000、93.000,00、9.3e4、93_000。
 *       也遮（第 45 輪：代號繞法）：前面緊貼英文字的金額只要帶單位、有千分位、或五位數以上就遮（v93000、v93,000、total93,000、A93000）；
 *           緊貼幣別或金額字（NT4500、total930、fee1200）三位數以上就遮；拆開寫的千分位（93、000）整段遮。
 *       不遮：日期（2026-12-06、11/20）、時間（10:00）、百分比（12.5%）、年份（2026 年）、代號（PRJ-2026-011、GPT-6.2、PRJ2026、ISO9001、gpt4o）、
 *           檔名裡的日期與時間戳記（報價_20261120.pdf：只放過無單位、無逗號的 8 位 yyyymmdd 與 10／13 位時間戳）、
 *           一兩位數的獨立數字（「3 件」「Sonnet 5.5」）。
 *     比對前把全形數字與符號一對一換成半形（只用來比對；輸出保留原文，只換掉被遮的那一段）。
 */

/** 金流物件的引用前綴（與 object-access.ts 的 FINANCE_OBJECT_TYPES 同一份清單，另加月結快照與專案預算）。 */
export const FINANCE_CITE_TYPES: ReadonlySet<string> = new Set([
  "txn", "period", "contract", "term", "invoice", "reimb", "payroll", "bank", "intake", "account",
  "close", "month_close", "budget", "project_budget", "cashflow",
])

export function isFinanceCite(cite: string): boolean {
  const i = cite.indexOf(":")
  if (i <= 0) return false
  return FINANCE_CITE_TYPES.has(cite.slice(0, i))
}

export const FINANCE_MASK = "▇▇"

/** 一對一的半形化（長度不變，索引對得回原文）。 */
const FULLWIDTH: Record<string, string> = { "，": ",", "．": ".", "＄": "$", "－": "-", "−": "-", "（": "(", "）": ")", "：": ":", "｜": "|", "／": "/", "％": "%", "　": " " }
function narrow(text: string): string {
  let out = ""
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const code = text.charCodeAt(i)
    if (code >= 0xff10 && code <= 0xff19) out += String.fromCharCode(code - 0xff10 + 48) // ０-９
    else if ((code >= 0xff21 && code <= 0xff3a) || (code >= 0xff41 && code <= 0xff5a)) out += String.fromCharCode(code - 0xfee0) // Ａ-Ｚ ａ-ｚ
    else out += FULLWIDTH[ch] ?? ch
  }
  return out
}

// 金額的寫法：底線分組（93_000）、歐式（93.000,00）、科學記號（9.3e4）、千分位（含空白、撇號分組：93 000、93'000）、一般數字
const CANDIDATE = /(?:(NT\$|US\$|HK\$|TW\$|NTD|USD|TWD|RMB|CNY|JPY|EUR|GBP|NT|\$|€|¥|£)\s?)?(-)?(\(?)(\d+(?:_\d+)+|\d{1,3}(?:\.\d{3})+,\d{1,2}|\d+(?:\.\d+)?e[+-]?\d+|\d{1,3}(?:[,'   ]\d{3}(?!\d))+(?:\.\d+)?|\d+(?:\.\d+)?)(\)?)(\s?(?:萬元|千元|億元|元|萬|億|塊|千|円|NTD|TWD|USD|k(?![a-z])))?/gi
/** 只有字母、沒有錢號的前綴（NT、RMB…）：數字要有千分位或 5 位數以上才算金額（避免「NT 2」這類） */
const BARE_PREFIX = /^(NT|RMB|CNY|JPY|EUR|GBP)$/i
/** 中文數字：一串數字字（可夾十百千萬億），接金額單位、夾萬千億百、或三個以上數字字（九三〇〇〇）才算 */
const CJK_NUM = /[〇零一二兩三四五六七八九][〇零一二兩三四五六七八九十百千萬億]*(?=(萬元|千元|億元|元|塊)?)/g
/** 緊貼數字時算「金額」的英文字（整串字母要完全相同）：幣別代碼與常見金額字。 */
const MONEY_WORD = /^(nt|ntd|twd|usd|us|tw|hk|hkd|rmb|cny|jpy|eur|gbp|total|subtotal|sum|amount|amt|price|cost|fee|fees|budget|pay|paid|due|balance|bal)$/i
/** 拆開寫的千分位（93、000；93 、 000）：一到三位數接「、」再接剛好三位數的一組以上。 */
const SPLIT_GROUP = /(?<![\d.,])\d{1,3}(?:\s?、\s?\d{3})+(?!\d)/g
const ALNUM = /[A-Za-z0-9]/
const DIGIT = /[0-9]/
const LETTER = /[A-Za-z]/

/** 這個數字是不是整格表格儲存格（| 4500 |）。 */
function isTableCell(s: string, start: number, end: number): boolean {
  const lineStart = s.lastIndexOf("\n", start - 1) + 1
  const lineEndRaw = s.indexOf("\n", end)
  const lineEnd = lineEndRaw < 0 ? s.length : lineEndRaw
  const left = s.lastIndexOf("|", start - 1)
  const right = s.indexOf("|", end)
  if (left < lineStart || right < 0 || right > lineEnd) return false
  return s.slice(left + 1, start).trim() === "" && s.slice(end, right).trim() === ""
}

/** 文字裡像金額的數字換成 ▇▇（不在乎是哪一筆：分享出去的內容只要像金額就遮）。 */
export function maskFinanceNumbers(text: string): string {
  if (!text) return text
  const s = narrow(text)
  const spans: Array<[number, number]> = []
  const re = new RegExp(CANDIDATE.source, CANDIDATE.flags)
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    const [whole, prefix, sign = "", open = "", num, close = "", unit = ""] = m
    const matchStart = m.index
    const openStart = matchStart + whole.length - unit.length - close.length - num.length - open.length
    const numEnd = openStart + open.length + num.length + close.length
    const lead = prefix ? matchStart : openStart - sign.length
    const before = s[lead - 1] ?? ""
    const after = s[numEnd] ?? ""
    const after2 = s[numEnd + 1] ?? ""
    const plain = num.replace(/[_,'   ]/g, "").replace(/\.\d{3}(?=[.,]|$)/g, (g) => g.slice(1))
    const intDigits = plain.split(/[.,e]/i)[0].length
    const grouped = num !== plain || /[,_' ]/.test(num) || /e/i.test(num)
    if (prefix && BARE_PREFIX.test(prefix) && !(num.includes(",") || intDigits >= 5)) {
      // 「NT 2」「EUR 5」：只有字母前綴、數字又短，照沒有前綴判斷
      // 只跳過字母前綴，數字照沒有前綴的規則重新判斷（「NT 4500 元」仍要遮；第 20 輪安全複驗）
      re.lastIndex = matchStart + prefix.length
      continue
    }
    // 字母前綴其實是前一個英文字的字尾（amount93000、payment 93000、rent 30,000 的「nt」）：丟掉前綴，
    // 從數字那一段重新判斷（第 45 輪安全複驗：以前整段跳過，連金額一起放過）
    if (prefix && LETTER.test(prefix[0]) && LETTER.test(s[matchStart - 1] ?? "")) {
      re.lastIndex = matchStart + prefix.length
      continue
    }
    if (!prefix) {
      if (DIGIT.test(before)) continue
      // 前面緊貼英文字（第 45 輪）：代號、版本（PRJ2026、ISO9001、gpt4o）放過；
      // 帶單位、有千分位、五位數以上（v93000、total93,000），或緊貼幣別／金額字的三位數以上（NT4500、fee1200）照遮
      if (LETTER.test(before)) {
        const word = (s.slice(0, lead).match(/[A-Za-z]+$/) ?? [""])[0]
        // 「k」單位：後面又接英數字（cmh3k9x…）或前面不是金額字（Y2K）時是代號的一段，不算單位
        const kUnit = /^\s?k$/i.test(unit)
        const unitOk = !!unit && !(kUnit && (ALNUM.test(s[numEnd + unit.length] ?? "") || !MONEY_WORD.test(word)))
        const glued = unitOk || grouped || (!LETTER.test(after) && (intDigits >= 5 || (intDigits >= 3 && MONEY_WORD.test(word))))
        if (!glued) continue
        spans.push([lead, numEnd])
        continue
      }
      // 日期、時間、版本、代號：「英數字-」「數字/」「數字:」「數字.」接著的短數字（四位以內）
      if ((before === "-" || before === "/" || before === "." || before === ":") && ALNUM.test(s[lead - 2] ?? "") && !(before === ":" && LETTER.test(s[lead - 2] ?? "")) && intDigits <= 4 && !grouped) continue
      // 後面接百分比；接 / : - . 與數字的短數字（日期、時間、版本）
      if (!unit && (after === "%" || (after === " " && after2 === "%"))) continue
      if (!unit && (after === "/" || after === ":" || after === "-" || after === ".") && DIGIT.test(after2) && intDigits <= 4 && !grouped) continue
      if (!unit && LETTER.test(after)) continue
      // 檔名裡的日期（報價_20261120.pdf）與時間戳記（上傳檔名的 13 位毫秒）：只放過「無單位、無逗號」的這兩種
      const fileCtx = before === "_" || after === "_" || (after === "." && LETTER.test(after2))
      if (fileCtx && !unit && !grouped && (/^(19|20)\d{6}$/.test(plain) || /^1\d{9}$|^1\d{12}$/.test(plain))) continue
    }
    // 年份：後面接「年」，或前面是季／半年／會計年度（Q3 2026、H1 2026、FY 2026）
    const year = !sign && /^(19|20)\d{2}$/.test(num) && (/^\s?年/.test(s.slice(numEnd)) || /(?:^|[^A-Za-z])(?:[QH][1-4]|FY)\s?$/i.test(s.slice(Math.max(0, lead - 5), lead)))
    const money = !!prefix || !!unit || grouped || isTableCell(s, lead, numEnd) || (intDigits >= 3 && !year)
    if (money) spans.push([lead, numEnd])
  }
  // 中文數字（三萬元、九萬三千元、九三〇〇〇）
  const cj = new RegExp(CJK_NUM.source, "g")
  while ((m = cj.exec(s))) {
    const run = m[0]
    const unit = m[1] ?? ""
    const digitsOnly = run.replace(/[十百千萬億]/g, "")
    if (run.length < 2 && !unit) continue
    const money = (unit && run.length >= 1 && /[〇零一二兩三四五六七八九]/.test(run)) || /[百千萬億]/.test(run) || /^[〇零一二兩三四五六七八九]{3,}$/.test(digitsOnly) && digitsOnly === run
    if (money && !spans.some(([a, b]) => m!.index < b && m!.index + run.length > a)) spans.push([m.index, m.index + run.length])
  }
  // 拆開寫的千分位（93、000）：整段一起遮，不留前段
  const sg = new RegExp(SPLIT_GROUP.source, "g")
  while ((m = sg.exec(s))) spans.push([m.index, m.index + m[0].length])
  if (!spans.length) return text
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1])
  let out = ""
  let at = 0
  for (const [a, b] of spans) {
    // 重疊的兩段：併成一段（後一段比較長時延到它的尾巴，不讓尾巴漏出來）
    if (a < at) {
      if (b > at) at = b
      continue
    }
    out += text.slice(at, a) + FINANCE_MASK
    at = b
  }
  return out + text.slice(at)
}
