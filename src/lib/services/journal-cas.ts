/**
 * 第 41 輪（Owner「日誌儲存不完整」）：日誌一天一列的 compare-and-set。
 *
 * 兩個分頁／裝置在幾毫秒內存同一天時，兩筆命令都通過了「全公司版本號」的檢查（那個檢查不在交易裡），
 * 後到的整列覆蓋先到的，兩邊都回 200。現在工作台送日誌那一列時多帶 baseHash＝「它以為伺服器上現在的那一天」
 * 的雜湊；伺服器在交易裡、拿著這個人這一天的 advisory lock 比對資料庫現值，不一致就整批回 409，
 * 工作台照既有流程併回伺服器現況（逐行三方合併）再重送。兩筆不可能同時成功互相覆蓋。
 *
 * 雜湊只看 blocks（標題就是日期）：鍵排序後的 JSON（物件裡 undefined 的鍵不算、陣列裡的 undefined 當 null），
 * 再取 53 位元的 cyrb53。工作台（journal-actions.source.js 的 jrnBlocksHash）用一模一樣的算法。
 * 沒帶 baseHash 的寫入（舊分頁、其他入口）照舊不比對。
 */

/** 兩參數 advisory lock 的命名空間（稽核讀回用 37018，這裡用 41001，不會互相碰撞）。 */
export const JOURNAL_CAS_LOCK_NAMESPACE = 41001

export function journalCanon(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map((v) => journalCanon(v === undefined ? null : v)).join(",") + "]"
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>
    return (
      "{" +
      Object.keys(obj)
        .filter((k) => obj[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + journalCanon(obj[k]))
        .join(",") +
      "}"
    )
  }
  return JSON.stringify(value === undefined ? null : value)
}

/** cyrb53（公開領域的 53 位元字串雜湊），回傳 16 進位字串。 */
export function cyrb53(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)
}

/** 一天的雜湊。沒有那一列＝空字串。 */
export function journalBlocksHash(blocks: unknown): string {
  return cyrb53(journalCanon(Array.isArray(blocks) ? blocks : []))
}

/** 比對失敗：讓 applyOperatingCommands 把整批改回 409（工作台會合併再送）。 */
export class JournalStaleError extends Error {
  constructor(readonly day: string) {
    super(`journal ${day} changed since the client last saw it`)
  }
}
