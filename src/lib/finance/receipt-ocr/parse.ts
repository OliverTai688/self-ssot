/**
 * 收據本機辨識的預填解析（第 26 輪補缺 26d · Owner #81）——不碰網路、不碰資料庫的純函式。
 *
 * 收據照依 #44 不送 AI；改在本人的瀏覽器裡做離線 OCR（tesseract.js，見 ocr-client.ts），
 * 這裡只把辨識出的文字解析成「金額」「日期」兩個預填值。預填只放進本人的輸入框，本人確認或修改後才存。
 *
 *   金額：NT$／NTD／$／新台幣／元、千分位、全形數字；優先「總計、合計、應付、實付、總金額、Total」那一行，
 *         避開找零、收現、稅額、統編、電話、發票號碼等行；都沒有關鍵字時，只有一個帶幣別的金額才採用。
 *   日期：西元（2026-12-05、2026/12/5、2026.12.05、2026年12月5日）與民國（115/12/05、115年12月5日、民國115.12.5）；
 *         優先「日期、時間、Date」那一行；月日要合理。
 */
export type ReceiptGuess = { amount: number | null; date: string | null; amountText: string; dateText: string }

/** 全形英數與常見全形標點 → 半形；去掉千分位以外的空白干擾。 */
export function normalizeReceiptText(text: string): string {
  return String(text ?? "")
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/　/g, " ")
    .replace(/[，﹐]/g, ",")
    .replace(/[．。](?=\d)/g, ".")
    .replace(/[／]/g, "/")
    .replace(/[－—–]/g, "-")
    .replace(/[：]/g, ":")
    // OCR 常把千分位後面讀出空格：「1, 234」→「1,234」（數字之間的一般空格不動，免得把日期與時間黏在一起）
    .replace(/(\d),\s+(?=\d{3}\b)/g, "$1,")
    // 繁中辨識常在每個漢字之間插空格：「總 計」→「總計」（只併漢字與漢字之間，數字、英文不動）
    .replace(/([\u3400-\u9fff\uf900-\ufaff])[ \t]+(?=[\u3400-\u9fff\uf900-\ufaff])/g, "$1")
}

const AMOUNT_GOOD = /(總計|合計|總額|總金額|應付|實付|應收|實收金額|消費金額|金額|小計|total|amount|due)/i
const AMOUNT_BAD = /(隨機碼|找零|找回|收現|現金收|收款|付現|稅額|營業稅|稅|統編|統一編號|電話|tel|發票號碼|號碼|卡號|會員|點數|數量|單價|折扣|編號|no\.?|序號|交易序|機號|時間|日期)/i
const CURRENCY = /(NT\$|NTD|NT|\$|新台幣|新臺幣|元)/i

type Cand = { value: number; line: string; score: number; currency: boolean }

export function guessAmount(text: string): { amount: number | null; amountText: string } {
  const lines = normalizeReceiptText(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const cands: Cand[] = []
  for (const line of lines) {
    const re = /(NT\$|NTD|NT|\$|新台幣|新臺幣)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(元)?/gi
    let m: RegExpExecArray | null
    let prevEnd = 0
    while ((m = re.exec(line))) {
      // 緊貼在這個數字前面、上一個數字之後的那段字：同一行有兩個數字時（「隨機碼 8391 總計 1,280」）看這一段分高下
      const near = line.slice(prevEnd, m.index)
      prevEnd = m.index + m[0].length
      const raw = m[2]
      const value = Number(raw.replace(/,/g, "") + (m[3] ? "." + m[3] : ""))
      if (!Number.isFinite(value) || value <= 0 || value > 10_000_000) continue
      // 太長又沒有千分位的數字多半是統編、電話、發票號碼、時間戳
      if (!raw.includes(",") && raw.length > 7) continue
      const currency = !!(m[1] || m[4])
      // 年份與日期片段不當金額
      if (!currency && /^(19|20)\d{2}$/.test(raw)) continue
      const around = line.slice(Math.max(0, m.index - 1), m.index + m[0].length + 1)
      if (!currency && /[/.\-:]\d|\d[/.\-:]/.test(around)) continue
      const nearGood = AMOUNT_GOOD.test(near) && !/小計/.test(near)
      let score = 0
      if (AMOUNT_GOOD.test(line)) score += 10
      if (/(總計|合計|總金額|應付|實付|total)/i.test(line)) score += 5
      if (/小計/.test(line)) score -= 2
      // 同一行有干擾字（隨機碼、找零…）但這個數字前面緊貼著「總計」：干擾字是在講別的數字
      if (AMOUNT_BAD.test(line) && !nearGood) score -= 20
      if (currency) score += 3
      if (nearGood) score += 8
      if (AMOUNT_BAD.test(near)) score -= 12
      cands.push({ value: Math.round(value), line, score, currency })
    }
  }
  const keyed = cands.filter((c) => c.score >= 10)
  if (keyed.length) {
    keyed.sort((a, b) => b.score - a.score || b.value - a.value)
    return { amount: keyed[0].value, amountText: keyed[0].line }
  }
  const withCurrency = cands.filter((c) => c.currency && c.score >= 0)
  const uniq = [...new Set(withCurrency.map((c) => c.value))]
  if (uniq.length === 1) return { amount: uniq[0], amountText: withCurrency[0].line }
  return { amount: null, amountText: "" }
}

const pad = (n: number) => String(n).padStart(2, "0")
function validDate(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCMonth() !== m - 1) return null
  if (y < 1990 || y > 2100) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

/** 「年」配「月」，其他分隔符號前後要一樣（「115年11-12月」是發票期別，不是日期）。 */
const sameSeparators = (a: string, b: string) => (a === "年" ? b === "月" : a === b)

export function guessDate(text: string): { date: string | null; dateText: string } {
  const lines = normalizeReceiptText(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const found: Array<{ date: string; line: string; score: number }> = []
  for (const line of lines) {
    const score = /(日期|時間|date|交易時間|開立)/i.test(line) ? 10 : 0
    // 西元：2026-12-05、2026/12/5、2026.12.05、2026年12月5日
    for (const m of line.matchAll(/(?<!\d)(19\d{2}|20\d{2})\s*([./\-年])\s*(\d{1,2})\s*([./\-月])\s*(\d{1,2})\s*(日?)(?![\d月])/g)) {
      if (!sameSeparators(m[2], m[4])) continue
      const d = validDate(Number(m[1]), Number(m[3]), Number(m[5]))
      if (d) found.push({ date: d, line, score: score + 2 })
    }
    // 民國：115/12/05、115年12月5日、民國115.12.5（三位數 100～199 年）
    for (const m of line.matchAll(/(?<![\d/.\-])(?:民國\s*)?(1\d{2})\s*([./\-年])\s*(\d{1,2})\s*([./\-月])\s*(\d{1,2})\s*(日?)(?![\d月])/g)) {
      if (!sameSeparators(m[2], m[4])) continue
      const d = validDate(Number(m[1]) + 1911, Number(m[3]), Number(m[5]))
      if (d) found.push({ date: d, line, score: score + (/民國|年/.test(m[0]) ? 2 : 1) })
    }
  }
  if (!found.length) return { date: null, dateText: "" }
  found.sort((a, b) => b.score - a.score)
  return { date: found[0].date, dateText: found[0].line }
}

/** 一次解析：金額與日期。都只是預填，本人確認或修改後才存。 */
export function parseReceiptText(text: string): ReceiptGuess {
  const a = guessAmount(text)
  const d = guessDate(text)
  return { amount: a.amount, date: d.date, amountText: a.amountText, dateText: d.dateText }
}
