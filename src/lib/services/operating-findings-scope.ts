/**
 * 成員看「系統發現」的範圍（新版介面 S-05／S-12；Owner #3、SIG-05）：只列自己負責或參與的。
 *
 * 第 16 輪這條規則只在瀏覽器（ssot-polish.source.js 的 buildSignals 外層）；第 17 輪移到伺服器：
 * 成員拿到的資料裡帶一份 `findingScope`，工作台只照它過濾，不再自己判斷誰負責。負責人（full）沒有這一份＝看全部。
 *
 *   - 工作類（逾期、停滯、Blocker、缺 Evidence）：任務的負責人或審核人是自己
 *   - 承諾落後：承諾的負責人是自己
 *   - 未回寫的討論串：討論串在自己參與的專案（memberProjectIds）
 *   - 缺憑證：記帳是負責人的事（SSOT-10），成員不列
 *
 * 純函式、不碰資料庫（scripts/check-signal-line.mts 檢查）。
 */

type Row = Record<string, unknown>
const arr = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : [])
const str = (value: unknown): string => (typeof value === "string" ? value : "")

export type FindingScope = { issues: string[]; commitments: string[]; threads: string[]; voucher: boolean }

export function findingScopeFor(store: Record<string, unknown>, seatKeys: string[], projects: Set<string>): FindingScope {
  const mine = new Set(seatKeys)
  return {
    issues: arr(store.issues).filter((i) => mine.has(str(i.owner)) || mine.has(str(i.reviewer))).map((i) => str(i.id)).filter(Boolean),
    commitments: arr(store.commitments).filter((c) => mine.has(str(c.owner))).map((c) => str(c.id)).filter(Boolean),
    threads: arr(store.threads).filter((t) => projects.has(str(t.p))).map((t) => str(t.id)).filter(Boolean),
    voucher: false,
  }
}

/** 一個系統發現（buildSignals 的 id）在不在範圍裡。沒有範圍（負責人）＝都在。 */
export function findingInScope(id: string, scope: FindingScope | null | undefined): boolean {
  if (!scope) return true
  let m: RegExpMatchArray | null
  if (id === "sig-vch" || id.startsWith("sig-vch")) return scope.voucher
  if ((m = id.match(/^sig-(?:due|age|blk|ev)-(.+)$/))) return scope.issues.includes(m[1])
  if ((m = id.match(/^sig-cmt-(.+)$/))) return scope.commitments.includes(m[1])
  if ((m = id.match(/^sig-thr-(.+)$/))) return scope.threads.includes(m[1])
  return true
}
