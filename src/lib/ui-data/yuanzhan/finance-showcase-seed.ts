/**
 * 金流示範資料（新版介面第 13 輪 · F-06～F-12，並補第 5 輪 F-01／F-02 的 after 對照）。
 *
 * 只給 showcase／prototype 用：createV5State() 在「清空所有陣列」之前接上，
 * 所以 empty 模式與 database 模式都會一併被清掉，不會流進正式資料（ARC-042 §8）。
 * `v5-seed.js` 是由原型 HTML 產生的，不手改；示範要看得到的東西（待歸帳、退回、加註、
 * 公式、已結帳的 8 月、代墊的狀態軸）在這裡補。示範原話不含帳號、手機、email。
 */
type Row = Record<string, unknown>
type FinanceData = { txns: Row[]; reimb: Row[]; bank: Row[]; intake?: Row[]; periods?: Row[]; invoices?: Row[]; artifacts?: Row[]; facts?: Row[]; milestones?: Row[] }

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
  attachReconShowcase(d)
  attachConfirmationShowcase(d)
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

/** 示範用的月結報告快照（只給 showcase；數字是示意，報告頁讀得起來就好）。 */
const snapshot = (v: number, at: number, income: number, expense: number) => ({
  v, at, by: 'yz',
  data: {
    kpi: { income, expense, net: income + expense, passThrough: 0, txCount: 4 },
    cash: null,
    receivables: { open: 0, overdue: 0 },
    projects: [],
    findings: [],
    checks: [],
    discipline: { onTimeRate: 100, voucherRate: 100, reconDiffRate: 0, vatExplainedRate: null, collectDays: null, reopenCount: v > 1 ? 1 : 0 },
    vat: null,
  },
})

/**
 * 對帳、發票、月結、401（第 14 輪 · F-13～F-18）。
 * 9 月銀行明細 10 列（帶對帳單餘額）：7 列已勾稽、2 列建議（同額、日期差 3 日內）、1 列帳本沒有（利息存入）；
 * 帳本有、銀行沒有的是現金付的 cowork 咖啡。發票 7 張（2 張建議配對、用途建議來自同供應商上次的用途）。
 * 8 月已結帳（快照 v1），7 月鎖定 → 解鎖（補 401 差異）→ 再鎖定（快照 v2）。7–8 月 401：AI 讀到的數字待確認。
 */
function attachReconShowcase(d: FinanceData) {
  const tx = (id: string) => d.txns.find((t) => t.id === id)
  const t5 = tx('T5')
  if (t5) t5.note = '現金付款，待補憑證'
  // 同一張 Notion 方案 6 天內扣了兩次（異常 A4：可能重複付款）
  d.txns.push(
    { id: 'T15', d: '2026-09-05', t: 'Notion 團隊方案', p: '公司層級', cat: '工具', amt: -1260, pass: false, v: ['發票'], files: [], note: '' },
    { id: 'T16', d: '2026-09-11', t: 'Notion 團隊方案', p: '公司層級', cat: '工具', amt: -1260, pass: false, v: ['發票'], files: [], note: '' },
  )
  let bal = 1150000
  const bk = (id: string, day: string, t: string, amt: number, m = '') => { bal += amt; return { id, d: day, t, amt, m, bal } }
  d.bank = [
    bk('BK1', '2026-09-02', '跨行轉出 SUPABASE', -4200, 'T1'),
    bk('BK2', '2026-09-05', '匯出 UI 設計', -28000, 'T2'),
    bk('BK3', '2026-09-05', '刷卡 NOTION', -1260, 'T15'),
    bk('BK4', '2026-09-08', '匯入 柏翰科技', 120000, 'T3'),
    bk('BK5', '2026-09-08', '刷卡 META ADS', -60000, 'T4'),
    bk('BK6', '2026-09-11', '匯出 素材授權', -22200, 'T7'),
    bk('BK7', '2026-09-11', '跨行手續費／轉帳', -1800),
    bk('BK8', '2026-09-11', '利息存入', 38),
    bk('BK9', '2026-09-11', '刷卡 NOTION', -1260, 'T16'),
    bk('BK10', '2026-09-12', 'ATM 轉出 ANTHROPIC', -6800),
  ]
  // 統編是示範用的假號碼（同一家同一個），畫面只顯示「統編 8 碼」
  const taxIds: Record<string, string> = {}
  const taxIdOf = (party: string) => (taxIds[party] ||= String(Object.keys(taxIds).length + 1).padStart(8, '0'))
  const inv = (id: string, dir: string, no: string, day: string, party: string, total: number, extra: Row = {}) => {
    const net = Math.round(total / 1.05)
    return { id, dir, no, d: day, st: 'valid', taxType: '應稅', taxId: taxIdOf(party), party, detail: '', net, tax: total - net, total, usage: '', m: '', ...extra }
  }
  d.invoices = [
    inv('INV1', 'purchase', 'XY00000211', '2026-09-11', '素材公司', 22200),
    inv('INV2', 'purchase', 'XY00000212', '2026-09-12', '雲端服務商', 6800),
    inv('INV3', 'purchase', 'XY00000310', '2026-09-10', '文具店', 215),
    inv('INV4', 'sales', 'XY00000108', '2026-09-08', '柏翰科技', 120000, { m: 'T3' }),
    inv('INV5', 'purchase', 'XY00000105', '2026-09-05', '設計工作室', 28000, { m: 'T2', usage: '外包・柏翰' }),
    inv('INV6', 'purchase', 'XY00000102', '2026-09-02', '雲端主機', 4200, { m: 'T1', usage: '工具・landoffice' }),
    inv('INV7', 'purchase', 'XY00000103', '2026-09-03', '餐廳', 1200, { st: 'void' }),
    // 7–8 月（401 那一期）：同供應商上次的用途 → 9 月素材公司那張的用途建議
    inv('INV8', 'purchase', 'XY00000820', '2026-08-20', '素材公司', 18200, { usage: '素材・柏翰・Google Workspace 導入' }),
    inv('INV9', 'sales', 'XY00000801', '2026-08-20', 'AI landoffice', 180000, { m: 'T9' }),
    inv('INV10', 'purchase', 'XY00000802', '2026-08-22', '後端工作室', 32000, { m: 'T10', usage: '外包・landoffice' }),
    inv('INV11', 'purchase', 'XY00000803', '2026-08-25', '第三方工具', 4200, { m: 'T11', usage: '工具・landoffice' }),
  ]
  const net = (t: number) => Math.round(t / 1.05)
  const salesNet = net(180000), salesTax = 180000 - salesNet
  const purNet = net(18200) + net(32000) + net(4200), purTax = 18200 + 32000 + 4200 - purNet
  // 第 34 輪 F-24：上半年各月已封帳（各一版快照），6 月放第 2 季銀行版（7/15 已核准、鎖住快照版本）與上半年政府版草稿
  const h1 = [[1, 82000, -36000], [2, 64000, -35500], [3, 120000, -41000], [4, 90000, -39800], [5, 105000, -40200], [6, 98000, -42100]] as const
  const firstHalf: Row[] = h1.map(([mo, inc, exp]) => {
    const id = `2026-${String(mo).padStart(2, '0')}`
    const at = Date.UTC(2026, mo, 6, 9)
    const reports = mo === 6 ? [
      { id: 'RPT-2026Q2-BANK', kind: 'bank', range: '2026 Q2', at: Date.UTC(2026, 6, 10, 2), by: 'yz', text: '第 2 季現金充足，期款依約收回。', approvedAt: Date.UTC(2026, 6, 15, 3), approvedBy: 'yz', snaps: { '2026-04': 1, '2026-05': 1, '2026-06': 1 } },
      { id: 'RPT-2026H1-GOV', kind: 'gov', range: '2026 上半年', at: Date.UTC(2026, 8, 11, 2), by: 'yz', text: '上半年完成兩個導入專案與一個內部產品雛形。', approvedAt: 0, approvedBy: '' },
    ] : []
    return { id, st: 'closed', by: 'yz', at, checklist: [], findings: [], mailing: {}, vat: {}, reports, snapshots: [snapshot(1, at, inc, exp)], log: [{ action: 'close', by: 'yz', at }] }
  })
  d.periods = [
    ...firstHalf,
    { id: '2026-07', st: 'closed', by: 'yz', at: Date.UTC(2026, 7, 20, 7, 40), checklist: [], findings: [], mailing: {}, vat: {}, reports: [],
      snapshots: [snapshot(1, Date.UTC(2026, 7, 9, 10, 10), 96000, -41200), snapshot(2, Date.UTC(2026, 7, 20, 7, 40), 96000, -42400)],
      log: [
        { action: 'close', by: 'yz', at: Date.UTC(2026, 7, 9, 10, 10) },
        { action: 'reopen', by: 'yz', at: Date.UTC(2026, 7, 20, 2, 2), reason: '補 401 差異' },
        { action: 'close', by: 'yz', at: Date.UTC(2026, 7, 20, 7, 40) },
      ] },
    { id: '2026-08', st: 'closed', by: 'yz', at: Date.UTC(2026, 8, 8, 9, 30), checklist: [], findings: [], mailing: {}, reports: [],
      snapshots: [snapshot(1, Date.UTC(2026, 8, 8, 9, 30), 180000, -38000)],
      log: [{ action: 'close', by: 'yz', at: Date.UTC(2026, 8, 8, 9, 30) }],
      // 7–8 月 401：AI 讀到的數字待確認（紫色）。進項比我們的帳多一張 8/31 開票、9 月才入帳的素材授權費。
      vat: {
        notes: { purchaseTax: '同上：素材授權費發票 8/31 開、9/2 入帳' },
        ai: {
          confirmed: false, at: Date.UTC(2026, 8, 12, 1, 0),
          // 讀的是哪一份檔（示範：只記檔名與上傳時間；節奏那一列的上傳流程另外示範）
          file: file('401_115年7-8月.pdf', 'application/pdf', 183296, '2026-09-12 08:50', 'yz'),
          values: { sales: salesNet, salesTax, purchase: purNet + 21143, purchaseTax: purTax + 1057, payable: salesTax - purTax - 1057, credit: 0 },
          cites: {
            sales: { page: 1, quote: '銷售額合計 ' + salesNet.toLocaleString('en-US'), box: [0.62, 0.21, 0.2, 0.03] },
            salesTax: { page: 1, quote: '銷項稅額 ' + salesTax.toLocaleString('en-US'), box: [0.62, 0.25, 0.2, 0.03] },
            purchase: { page: 1, quote: '進項金額 ' + (purNet + 21143).toLocaleString('en-US'), box: [0.62, 0.41, 0.2, 0.03] },
            purchaseTax: { page: 1, quote: '進項稅額 ' + (purTax + 1057).toLocaleString('en-US'), box: [0.62, 0.45, 0.2, 0.03] },
            payable: { page: 2, quote: '本期應納稅額', box: null },
          },
        },
      } },
    // 9 月還沒結：現金付的 cowork 咖啡已經說明過
    // 第 34 輪 F-24：第 3 季銀行版草稿（9 月還沒封帳 → 缺 9 月快照）
    { id: '2026-09', st: 'open', by: '', at: 0, checklist: [], snapshots: [], mailing: {}, vat: {},
      reports: [{ id: 'RPT-2026Q3-BANK', kind: 'bank', range: '2026 Q3', at: Date.UTC(2026, 8, 10, 2), by: 'yz', text: '第 3 季營收集中在柏翰導入；應收款逐期追蹤中。', approvedAt: 0, approvedBy: '' }], log: [],
      findings: [{ id: 'A5:T5', rule: 'A5', ref: 'T5', title: '支出沒有憑證：cowork 咖啡', amount: -260, sev: 'mid', answer: '現金付款，收據在收件匣補', by: 'yz', at: Date.UTC(2026, 8, 12, 2) }] },
  ]
}


/**
 * 確認層示範（第 15 輪 · F-20／F-21 的 after 圖）：柏翰的預算單 v2 已確認（自核）、Lily 的 9 月獎金單 v3 已讀回 4 欄待確認；
 * 里程碑獎金掛在里程碑上（達成才計入）。示範文字不含帳號、手機、email。
 */
function attachConfirmationShowcase(d: FinanceData) {
  d.artifacts = [
    { id: 'BG-2026-09-001', kind: 'budget', p: 'PRJ-2026-004', seat: '', period: '2026-09', title: '柏翰 · Google Workspace 導入 · 9 月預算單', st: 'confirmed', v: 2,
      file: { name: '預算單_柏翰_v2.docx', sha: '', bytes: 24576, at: '2026-09-03T10:20:00.000Z', by: 'yz' },
      ext: { v: 2, method: 'sdt', at: '2026-09-03T10:20:00.000Z', by: 'yz', fields: [
        { key: 'projectBudget', label: '專案預算', value: 120000, method: 'sdt', quote: '120,000', confidence: 'high' },
        { key: 'labor', label: '人力', value: 45000, method: 'sdt', quote: '45,000', confidence: 'high' },
        { key: 'outsource', label: '外包', value: 50000, method: 'sdt', quote: '50,000', confidence: 'high' },
        { key: 'misc', label: '雜支上限', value: 5000, method: 'sdt', quote: '5,000', confidence: 'high' },
        { key: 'period', label: '本期預算', value: 100000, method: 'sdt', quote: '100,000', confidence: 'high' },
      ] },
      confirmedV: 2, confirmedBy: 'yz', confirmedAt: '2026-09-03T11:00:00.000Z', self: true, draft: false, voidReason: '', createdAt: '2026-09-01T09:00:00.000Z',
      history: [{ at: '2026-09-03T11:00:00.000Z', by: 'yz', status: 'confirmed', versionSeq: 2, note: '專案預算 120000 · 自核' }] },
    { id: 'BS-2026-09-003', kind: 'bonus', p: 'PRJ-2026-004', seat: 'lily', period: '2026-09', title: '柏翰 · Google Workspace 導入 · 9 月獎金單 · lily', st: 'extracted', v: 3,
      file: { name: '獎金單_2026Q3_柏翰_v3.docx', sha: '', bytes: 22528, at: '2026-09-11T15:20:00.000Z', by: 'yz' },
      ext: { v: 3, method: 'sdt', at: '2026-09-11T15:20:00.000Z', by: 'yz', fields: [
        { key: 'base', label: '獎金基數', value: 68000, method: 'sdt', quote: '68,000', confidence: 'high' },
        { key: 'rate', label: '分配比例（%）', value: 20, method: 'sdt', quote: '20', confidence: 'high' },
        { key: 'amount', label: '獎金', value: 17600, method: 'sdt', quote: '17,600', confidence: 'high' },
        { key: 'note', label: '說明', value: '依可分配毛利；驗收提前加計 4,000', method: 'sdt', quote: '依可分配毛利；驗收提前加計 4,000', confidence: 'high' },
      ] },
      confirmedV: null, confirmedBy: '', confirmedAt: '', self: false, draft: false, voidReason: '', createdAt: '2026-09-09T09:00:00.000Z',
      history: [{ at: '2026-09-11T15:20:00.000Z', by: 'yz', status: 'extracted', versionSeq: 3, note: 'sdt 4 欄' }] },
    // 第 43 輪（Owner #65）：P-19 after 圖右側四種——報價單 v2 已確認、驗收單 v1 已上傳（部分確認：金額確認了，日期與結果還沒）
    { id: 'QT-2026-09-001', kind: 'quote', p: 'PRJ-2026-004', seat: '', item: '', period: '2026-09', title: '柏翰 · Google Workspace 導入 · 報價單', st: 'confirmed', v: 2, ck: ['subtotal', 'tax', 'total', 'deposit', 'final', 'terms'], files: [],
      file: { name: '報價單_回簽_v2.docx', sha: '', bytes: 20480, at: '2026-09-02T09:20:00.000Z', by: 'yz' },
      ext: { v: 2, method: 'sdt', at: '2026-09-02T09:20:00.000Z', by: 'yz', fields: [
        { key: 'subtotal', label: '未稅總價', value: 300000, method: 'sdt', quote: '300,000', confidence: 'high' },
        { key: 'tax', label: '營業稅（5%）', value: 15000, method: 'sdt', quote: '15,000', confidence: 'high' },
        { key: 'total', label: '含稅總價', value: 315000, method: 'sdt', quote: '315,000', confidence: 'high' },
        { key: 'deposit', label: '簽約款', value: 126000, method: 'sdt', quote: '126,000', confidence: 'high' },
        { key: 'final', label: '驗收款', value: 189000, method: 'sdt', quote: '189,000', confidence: 'high' },
        { key: 'terms', label: '付款條件', value: '簽約 40%、驗收 60%，月結 30 天', method: 'sdt', quote: '簽約 40%、驗收 60%', confidence: 'high' },
      ] },
      confirmedV: 2, confirmedBy: 'yz', confirmedAt: '2026-09-02T10:00:00.000Z', self: true, draft: false, voidReason: '', createdAt: '2026-09-01T09:00:00.000Z',
      history: [{ at: '2026-09-02T10:00:00.000Z', by: 'yz', status: 'confirmed', versionSeq: 2, keys: ['subtotal', 'tax', 'total', 'deposit', 'final', 'terms'], note: '報價（未稅） 300000 · 自核' }] },
    { id: 'AC-2026-09-001', kind: 'acceptance', p: 'PRJ-2026-004', seat: '', item: 'MS-PRJ-2026-004-D3', period: '2026-09', title: '柏翰 · Google Workspace 導入 · 驗收單', st: 'partial', v: 1, ck: ['amount'], files: [],
      file: { name: '驗收單_柏翰_v1.docx', sha: '', bytes: 18432, at: '2026-09-12T09:20:00.000Z', by: 'yz' },
      ext: { v: 1, method: 'sdt', at: '2026-09-12T09:20:00.000Z', by: 'yz', fields: [
        { key: 'acceptedOn', label: '驗收日期', value: '2026-09-12', method: 'sdt', quote: '2026-09-12', confidence: 'high' },
        { key: 'result', label: '驗收結果', value: '有條件通過', method: 'sdt', quote: '有條件通過', confidence: 'high' },
        { key: 'amount', label: '驗收金額', value: 75600, method: 'sdt', quote: '75,600', confidence: 'high' },
      ] },
      confirmedV: null, confirmedBy: '', confirmedAt: '', self: true, draft: false, voidReason: '', createdAt: '2026-09-12T09:00:00.000Z',
      history: [{ at: '2026-09-12T09:30:00.000Z', by: 'yz', status: 'partial', versionSeq: 1, keys: ['amount'], note: '驗收金額 75600（1/3 欄）' }] },
  ]
  d.facts = [
    { id: 'CF-DEMO-002', f: 'quote.subtotal', p: 'PRJ-2026-004', seat: '', item: '', period: '2026-09', value: 300000, src: 'artifact', label: '報價單_回簽 v2', a: 'QT-2026-09-001', v: 2, method: 'sdt', sys: null, by: 'yz', at: '2026-09-02T10:00:00.000Z', self: true, note: '', sup: '' },
    { id: 'CF-DEMO-003', f: 'acceptance.amount', p: 'PRJ-2026-004', seat: '', item: 'MS-PRJ-2026-004-D3', period: '2026-09', value: 75600, src: 'artifact', label: '驗收單 v1', a: 'AC-2026-09-001', v: 1, method: 'sdt', sys: null, by: 'yz', at: '2026-09-12T09:30:00.000Z', self: true, note: '', sup: '' },
    { id: 'CF-DEMO-001', f: 'budget.projectBudget', p: 'PRJ-2026-004', seat: '', period: '2026-09', value: 120000, src: 'artifact', label: '預算單 v2', a: 'BG-2026-09-001', v: 2, method: 'sdt', sys: 90000, by: 'yz', at: '2026-09-03T11:00:00.000Z', self: true, note: '', sup: '' },
  ]
  const ms = (id: string, bonus: number, done = false) => { const m = (d.milestones ?? []).find((x) => x.id === id); if (m) { m.bonus = bonus; if (done) m.state = 'done' } }
  ms('MS-PRJ-2026-004-D1', 5000)
  ms('MS-PRJ-2026-004-D3', 5000)
  ms('MS-PRJ-2026-007-D1', 8000)
}
