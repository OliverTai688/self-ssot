import { ABS, AVERAGE, INT, MAX, MIN, MOD, PRODUCT, ROUND, ROUNDDOWN, ROUNDUP, SUM } from "@formulajs/formulajs"

export type CellMap = Record<string, string | number>
export type FormulaResult = { value: number | null; error: string | null }

// Restricted arithmetic parser. Never executes JavaScript or follows external links.
export function evaluateFormula(raw: string, cells: CellMap = {}, visiting = new Set<string>(), budget = { steps: 0, cache: new Map<string, number>() }): FormulaResult {
  try {
    if (++budget.steps > 10000) throw new Error("#LIMIT!")
    if (!raw.trim()) return { value: null, error: null }
    if (!raw.startsWith("=")) {
      const value = Number(raw)
      if (!Number.isFinite(value)) throw new Error("#VALUE!")
      return { value, error: null }
    }
    if (raw.length > 2000 || visiting.size > 100) throw new Error("#LIMIT!")
    const expression = raw.slice(1).toUpperCase().replace(/\s+/g, "")
    const tokens = expression.match(/(?:\d+(?:\.\d*)?|\.\d+)|[A-Z]+\d*|[+\-*/(),:]/g) ?? []
    if (tokens.join("") !== expression) throw new Error("#FORMULA!")
    let position = 0
    const cell = (ref: string): number => {
      if (visiting.has(ref)) throw new Error("#CYCLE!")
      if (!(ref in cells)) throw new Error("#REF!")
      if (budget.cache.has(ref)) return budget.cache.get(ref)!
      const result = evaluateFormula(String(cells[ref]), cells, new Set(visiting).add(ref), budget)
      if (result.error) throw new Error(result.error)
      if (result.value === null) throw new Error("#VALUE!")
      budget.cache.set(ref, result.value)
      return result.value
    }
    const expect = (token: string) => { if (tokens[position++] !== token) throw new Error("#FORMULA!") }
    const atom = (): number => {
      if (++budget.steps > 10000) throw new Error("#LIMIT!")
      const token = tokens[position++]
      if (token === "+") return atom()
      if (token === "-") return -atom()
      if (token === "(") { const value = sum(); expect(")"); return value }
      if (/^(?:\d|\.)/.test(token ?? "")) return Number(token)
      if (/^[A-Z]+\d+$/.test(token ?? "")) return cell(token)
      if (["SUM", "AVERAGE", "MIN", "MAX"].includes(token)) {
        expect("("); const values: number[] = []
        while (tokens[position] !== ")") {
          const first = tokens[position]
          if (/^[A-Z]\d+$/.test(first ?? "") && tokens[position + 1] === ":") {
            position += 2; const last = tokens[position++]
            if (!/^[A-Z]\d+$/.test(last ?? "") || first[0] !== last[0]) throw new Error("#RANGE!")
            const from = Number(first.slice(1)), to = Number(last.slice(1))
            if (to < from || to - from > 1000) throw new Error("#RANGE!")
            for (let row = from; row <= to; row++) values.push(cell(`${first[0]}${row}`))
          } else values.push(sum())
          if (tokens[position] !== ",") break
          position++
        }
        expect(")"); if (!values.length) throw new Error("#VALUE!")
        const total = values.reduce((a, b) => a + b, 0)
        return token === "SUM" ? total : token === "AVERAGE" ? total / values.length : token === "MIN" ? Math.min(...values) : Math.max(...values)
      }
      throw new Error("#NAME?")
    }
    const product = (): number => {
      let value = atom()
      while (tokens[position] === "*" || tokens[position] === "/") {
        const operator = tokens[position++], next = atom()
        if (operator === "/" && next === 0) throw new Error("#DIV/0!")
        value = operator === "*" ? value * next : value / next
      }
      return value
    }
    const sum = (): number => {
      let value = product()
      while (tokens[position] === "+" || tokens[position] === "-") {
        const operator = tokens[position++], next = product()
        value = operator === "+" ? value + next : value - next
      }
      return value
    }
    const value = sum()
    if (position !== tokens.length || !Number.isFinite(value)) throw new Error("#FORMULA!")
    return { value, error: null }
  } catch (error) { return { value: null, error: error instanceof Error ? error.message : "#FORMULA!" } }
}

/* ------------------------------------------------------------------ */
/* 帳本公式：只算本列（Owner 2026-12-05 決定，原型遷移清單 CASH-05）     */
/* ------------------------------------------------------------------ */
/*
 * 舊的 evaluateFormula 讓 =D3 這種公式參照別列。但列號是每次載入時依日期現編的，
 * 數量（B）、單價（C）也沒有存進資料庫，所以重新整理或補一筆較早的交易之後，
 * 同一個 D3 會指到另一筆，金額被悄悄改掉。
 *
 * 新規則：公式只能用寫在這一格裡的數字，不參照任何列。函數的算法交給
 * @formulajs/formulajs（MIT，Excel 函數的 JavaScript 實作），四捨五入、取整與 Excel 一致；
 * 解析仍是下面這個白名單解析器 —— 不執行任何程式碼、不跟任何外部連結。
 *
 * 不選的：HyperFormula（GPLv3／商業授權）、expr-eval（CVE-2025-12735 程式碼注入）、
 * fast-formula-parser（2023 後無維護）、mathjs（語法不是 Excel、體積大）。
 */

const ROW_FUNCTIONS: Record<string, (...args: number[]) => unknown> = {
  SUM, AVERAGE, MIN, MAX, PRODUCT, ROUND, ROUNDUP, ROUNDDOWN, ABS, INT, MOD,
}

/** 公式裡出現儲存格參照（D3、B12…）時的錯誤。畫面直接顯示這段字。 */
export const ROW_FORMULA_REF_ERROR = "#REF! 公式只能用這一格裡的數字，不能參照其他列"

/** 這個公式是不是舊版那種參照其他列的公式（載入時不重算，金額保持原樣）。 */
export function formulaHasCellReference(raw: string): boolean {
  if (!raw || !raw.startsWith("=")) return false
  return /(^|[^A-Z])[A-Z]{1,3}\d+/.test(raw.slice(1).toUpperCase().replace(/\s+/g, ""))
}

function rowFormulaNumber(value: unknown): number {
  if (value instanceof Error) throw new Error(value.message || "#VALUE!")
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("#VALUE!")
  return value
}

/**
 * 只算本列的公式。可以用：數字、+ - * / ^、百分比（10%）、括號，
 * 以及 SUM、AVERAGE、MIN、MAX、PRODUCT、ROUND、ROUNDUP、ROUNDDOWN、ABS、INT、MOD。
 * 不是 = 開頭的就當一般數字（可以有千分位逗號）。
 */
export function evaluateRowFormula(raw: string): FormulaResult {
  try {
    const text = String(raw ?? "").trim()
    if (!text) return { value: null, error: null }
    if (!text.startsWith("=")) {
      const value = Number(text.replace(/,/g, ""))
      if (!Number.isFinite(value)) throw new Error("#VALUE!")
      return { value, error: null }
    }
    if (text.length > 500) throw new Error("#LIMIT!")
    const expression = text.slice(1).toUpperCase().replace(/\s+/g, "")
    // 冒號只為了認出 D1:D2 這種範圍，好回報「不能參照其他列」而不是看不懂的 #FORMULA!
    const tokens = expression.match(/\d+(?:\.\d*)?|\.\d+|[A-Z]+\d*|[+\-*/^(),%:]/g) ?? []
    if (tokens.join("") !== expression) throw new Error("#FORMULA!")
    let position = 0
    let steps = 0
    const expect = (token: string) => { if (tokens[position++] !== token) throw new Error("#FORMULA!") }
    const atom = (): number => {
      if (++steps > 2000) throw new Error("#LIMIT!")
      const token = tokens[position++]
      if (token === undefined) throw new Error("#FORMULA!")
      if (token === "+") return atom()
      if (token === "-") return -atom()
      if (token === "(") { const value = sum(); expect(")"); return value }
      if (/^(?:\d|\.)/.test(token)) return Number(token)
      if (/^[A-Z]+\d+$/.test(token)) throw new Error(ROW_FORMULA_REF_ERROR)
      const fn = ROW_FUNCTIONS[token]
      if (!fn) throw new Error("#NAME?")
      expect("(")
      const args: number[] = []
      if (tokens[position] !== ")") {
        for (;;) {
          args.push(sum())
          if (tokens[position] !== ",") break
          position++
        }
      }
      expect(")")
      if (!args.length) throw new Error("#VALUE!")
      return rowFormulaNumber(fn(...args))
    }
    const postfix = (): number => {
      let value = atom()
      while (tokens[position] === "%") { position++; value /= 100 }
      return value
    }
    const power = (): number => {
      const base = postfix()
      if (tokens[position] !== "^") return base
      position++
      return rowFormulaNumber(Math.pow(base, power()))
    }
    const product = (): number => {
      let value = power()
      while (tokens[position] === "*" || tokens[position] === "/") {
        const operator = tokens[position++], next = power()
        if (operator === "/" && next === 0) throw new Error("#DIV/0!")
        value = operator === "*" ? value * next : value / next
      }
      return value
    }
    const sum = (): number => {
      let value = product()
      while (tokens[position] === "+" || tokens[position] === "-") {
        const operator = tokens[position++], next = product()
        value = operator === "+" ? value + next : value - next
      }
      return value
    }
    const value = sum()
    if (position !== tokens.length || !Number.isFinite(value)) throw new Error("#FORMULA!")
    return { value, error: null }
  } catch (error) {
    return { value: null, error: error instanceof Error ? error.message : "#FORMULA!" }
  }
}
