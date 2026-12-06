/**
 * 金流示範資料（新版介面第 13 輪 · F-06～F-12，並補第 5 輪 F-01／F-02 的 after 對照）。
 *
 * 只給 showcase／prototype 用：createV5State() 在「清空所有陣列」之前接上，
 * 所以 empty 模式與 database 模式都會一併被清掉，不會流進正式資料（ARC-042 §8）。
 * `v5-seed.js` 是由原型 HTML 產生的，不手改；示範要看得到的東西（待歸帳、退回、加註、
 * 公式、已結帳的 8 月、代墊的狀態軸）在這裡補。示範原話不含帳號、手機、email。
 */
type Row = Record<string, unknown>
type FinanceData = { txns: Row[]; reimb: Row[]; bank: Row[]; intake?: Row[]; periods?: Row[]; invoices?: Row[] }

const file = (name: string, type: string, bytes: number, at: string, by: string) => ({ name, type, bytes, at, by })

export function attachFinanceShowcase<T extends object>(data: T): T {
  const d = data as unknown as FinanceData
  const tx = (id: string) => d.txns.find((t) => t.id === id)
  // 帳本：外包 UI 設計用公式（−2 × 14,000）、有驗收單與一則加註；cowork 咖啡缺憑證（F-08 最上面那一列）
  const t2 = tx('T2')
  if (t2) Object.assign(t2, {
    formula: '=-2*14000',
    files: [file('外包 UI 驗收.jpg', 'image/jpeg', 421888, '2026-09-05 14:20', 'lily'), file('外包 UI 設計 發票.pdf', 'application/pdf', 96256, '2026-09-05 14:22', 'yz')],
    notes: [{ at: '2026-09-05 18:02', by: 'lily', text: '設計稿分兩次驗收，第二張驗收單已附。' }],
  })
  const withFile = (id: string, f: ReturnType<typeof file>) => { const t = tx(id); if (t) t.files = [f] }
  withFile('T1', file('Supabase 帳單.pdf', 'application/pdf', 58368, '2026-09-02 09:10', 'yz'))
  withFile('T3', file('柏翰 收款 發票.pdf', 'application/pdf', 61440, '2026-09-08 11:05', 'yz'))
  withFile('T4', file('Meta 廣告 帳單.pdf', 'application/pdf', 73728, '2026-09-08 16:40', 'yz'))
  withFile('T6', file('金流手續費 對帳單.pdf', 'application/pdf', 40960, '2026-09-11 10:02', 'yz'))
  withFile('T7', file('素材授權費 發票.pdf', 'application/pdf', 88064, '2026-09-11 15:30', 'yz'))
  withFile('T8', file('Claude 用量 發票.pdf', 'application/pdf', 52224, '2026-09-12 09:00', 'yz'))
  // 8 月已結帳（F-10-b）：外包 文案有一則記帳士詢問後的加註
  d.txns.push(
    { id: 'T13', d: '2026-08-15', t: '外包 文案', p: 'PRJ-2026-007', cat: '外包', amt: -18000, pass: false, v: ['發票'], files: [], note: '',
      notes: [{ at: '2026-09-20 10:30', by: 'yz', text: '記帳士 9/20 詢問：這筆是文案外包第一期，合約在專案檔案。' }] },
    // 上個月同店家（cowork）用過「場地」：待歸帳的 cowork 會得到「建議：場地」。電子發票，不是紙本，不進寄件清單。
    { id: 'T14', d: '2026-08-26', t: 'cowork 場地費', p: '公司層級', cat: '場地', amt: -1680, pass: false, v: ['發票'], files: [], note: '' },
  )
  d.periods = [
    { id: '2026-08', st: 'closed', by: 'yz', at: Date.UTC(2026, 8, 8, 2), checklist: [], findings: [], snapshots: [], mailing: {}, vat: {}, reports: [],
      log: [{ action: 'close', by: 'yz', at: '2026-09-08' }] },
  ]
  // 報帳：等你核准 2、待付款 2（其中一筆是自己代墊）、已付款 2（F-07）
  d.reimb = [
    { id: 'R1', who: 'lily', t: 'cowork 場地費 ×4', amt: 1840, st: '已送', d: '2026-09-09', steps: { sent: { at: '2026-09-09 10:15', by: 'lily' } } },
    { id: 'R4', who: 'lily', t: 'Notion 團隊方案', amt: 1260, st: '已送', d: '2026-09-10', steps: { sent: { at: '2026-09-11 09:40', by: 'lily' } } },
    { id: 'R2', who: 'lily', t: '訪談交通費', amt: 640, st: '已核', d: '2026-09-05', steps: { sent: { at: '2026-09-05 18:20', by: 'lily' }, approved: { at: '2026-09-08 09:30', by: 'yz' } } },
    { id: 'R5', who: 'yz', t: 'Figma 年費', amt: 4320, st: '已核', d: '2026-09-12', steps: { sent: { at: '2026-09-12 08:50', by: 'yz' }, approved: { at: '2026-09-12 08:50', by: 'yz' } } },
    { id: 'R6', who: 'lily', t: '印刷 名片', amt: 1260, st: '已付', d: '2026-08-28', steps: { sent: { at: '2026-08-28 17:00', by: 'lily' }, approved: { at: '2026-08-29 10:00', by: 'yz' }, paid: { at: '2026-09-03 11:00', by: 'yz' } } },
    { id: 'R3', who: 'yz', t: 'BNI 月費', amt: 3200, st: '已付', d: '2026-08-28', steps: { sent: { at: '2026-08-28 09:00', by: 'yz' }, approved: { at: '2026-08-28 09:00', by: 'yz' }, paid: { at: '2026-08-31 15:00', by: 'yz' } } },
  ]
  // 收件匣：Lily 的兩張待補（F-06）、送出的單（等核准／已核待付款）、兩筆待歸帳（F-12，一筆建議「場地」）
  d.intake = [
    { id: 'INT-041', who: 'lily', t: '高鐵 台北－台中', amt: 1490, d: '2026-09-10', p: '', st: 'draft', file: file('高鐵票.jpg', 'image/jpeg', 204800, '2026-09-10 19:02', 'lily'), reimb: '', txn: '', at: Date.UTC(2026, 8, 10, 11) },
    { id: 'INT-042', who: 'lily', t: '影印 驗收文件', amt: null, d: '2026-09-11', p: '', st: 'draft', file: null, reimb: '', txn: '', at: Date.UTC(2026, 8, 11, 6) },
    { id: 'INT-030', who: 'lily', t: 'cowork 場地費 ×4', amt: 1840, d: '2026-09-09', p: '公司層級', st: 'unfiled', file: file('cowork 收據.jpg', 'image/jpeg', 182272, '2026-09-09 10:12', 'lily'), reimb: 'R1', txn: '', at: Date.UTC(2026, 8, 9, 2) },
    { id: 'INT-033', who: 'lily', t: 'Notion 團隊方案', amt: 1260, d: '2026-09-10', p: '公司層級', st: 'unfiled', file: file('Notion 收據.pdf', 'application/pdf', 45056, '2026-09-11 09:38', 'lily'), reimb: 'R4', txn: '', at: Date.UTC(2026, 8, 11, 1) },
    { id: 'INT-031', who: 'lily', t: 'cowork 場地費 ×2', amt: 920, d: '2026-09-11', p: '公司層級', st: 'unfiled', file: file('cowork 9-11 收據.jpg', 'image/jpeg', 176128, '2026-09-11 17:20', 'lily'), reimb: 'R7', txn: '', at: Date.UTC(2026, 8, 11, 9) },
    { id: 'INT-032', who: 'lily', t: '訪談交通費', amt: 640, d: '2026-09-05', p: 'PRJ-2026-004', st: 'unfiled', file: null, reimb: 'R2', txn: '', at: Date.UTC(2026, 8, 5, 10) },
    { id: 'INT-034', who: 'lily', t: '印刷 名片', amt: 1260, d: '2026-08-28', p: '公司層級', st: 'posted', file: null, reimb: 'R6', txn: '', at: Date.UTC(2026, 7, 28, 9) },
  ]
  d.reimb.splice(2, 0, { id: 'R7', who: 'lily', t: 'cowork 場地費 ×2', amt: 920, st: '已核', d: '2026-09-11', steps: { sent: { at: '2026-09-11 17:25', by: 'lily' }, approved: { at: '2026-09-12 09:05', by: 'yz' } } })
  return data
}
