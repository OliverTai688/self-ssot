/**
 * 寫入管線前端半邊的行為測試（契約見 ARC-042 §5、§7.5）。
 *
 * 這一支測的不是 diff（那在 check-operating-commands），而是「版本號對不上時
 * 會發生什麼」——也就是使用者實際看到的那個「有衝突⋯請重新整理後重做」。
 *
 * operating-persistence.source.js 是被接進 mountV5() 作用域裡的片段，不是模組，
 * 所以這裡用 new Function 把它連同一組替身一起實例化。替身要夠真：版本號由伺服器
 * 替身持有並在每次成功寫入後 +1，POST 時嚴格比對 baseVersion —— 與
 * operating-commands.service.ts 的 `if (baseVersion !== current) throw` 同一條規則。
 */
import fs from 'node:fs'
import path from 'node:path'

// OP_PERSISTENCE_FRAGMENT 讓這一支能對著任意一版的片段跑（例如 git show 出來的舊版），
// 用來確認這些檢查真的抓得到那個回歸，而不是恆真。
const FRAGMENT =
  process.env.OP_PERSISTENCE_FRAGMENT ||
  path.join('src', 'components', 'yuanzhan', 'v5', 'operating-persistence.source.js')
const fragment = fs.readFileSync(FRAGMENT, 'utf8')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * @param serverVersion 伺服器目前的版本號。刻意不是 0：前端從 0 起算，
 *   所以「沒對齊就送出」與「對齊過了」這兩件事才分得開。
 * @param versionGetOk  依序決定每一次 GET 版本成不成功。用 [false] 模擬
 *   啟動時那一次取不到（部署中、離線一瞬間、或 401 剛好落在那一刻）。
 */
function instantiate({ serverVersion, versionGetOk = [], rejectCode = '', serverRequests = null, storeExtra = {} }) {
  const log = []
  /** 每一次 POST 送出去的列，照送出順序。 */
  const posted = []
  const DB = { requests: [{ id: 'R1', to: 'yz', seenAt: 111 }, { id: 'R2', to: 'yz', seenAt: 111 }] }
  let version = serverVersion
  const gets = [...versionGetOk]

  const snapshotCollections = (db) => JSON.parse(JSON.stringify({ requests: db.requests }))
  const diffCollections = (before, after) =>
    after.requests
      .filter((row) => JSON.stringify(before.requests.find((r) => r.id === row.id)) !== JSON.stringify(row))
      .map((row) => ({ collection: 'requests', id: row.id, op: 'update', after: row }))

  const fetchStub = async (url, init) => {
    // GET 也帶 init（逾時用的 signal），只有 POST 才是送出命令。
    if (init && init.method === 'POST') {
      const body = JSON.parse(init.body)
      log.push(`POST base=${body.baseVersion}`)
      if (body.baseVersion === version) posted.push(...body.commands.flatMap((c) => c.changes.map((x) => x.id)))
      if (body.baseVersion !== version) {
        return { status: 409, ok: false, json: async () => ({ code: 'version_conflict', version }) }
      }
      // 伺服器拒絕（權限、月結、暫時失敗）：版本不動、什麼都沒寫。
      if (rejectCode) {
        return {
          status: 200,
          ok: true,
          json: async () => ({
            version,
            applied: [],
            rejected: body.commands.map((c) => ({ clientRef: c.clientRef, code: rejectCode, message: '只能修改自己送出的報帳。' })),
          }),
        }
      }
      version += 1
      return {
        status: 200,
        ok: true,
        json: async () => ({ version, applied: body.commands.map((c) => c.clientRef), rejected: [] }),
      }
    }
    if (url.includes('/store')) {
      log.push('GET store')
      // serverRequests 給了就是伺服器自己的那一份；沒給沿用本地（舊案例不在乎內容）。
      const requests = serverRequests ? JSON.parse(JSON.stringify(serverRequests)) : DB.requests
      return { ok: true, json: async () => ({ version, store: { requests, ...JSON.parse(JSON.stringify(storeExtra)) } }) }
    }
    const ok = gets.length ? gets.shift() : true
    log.push(`GET version${ok ? '' : ' (fail)'}`)
    return ok ? { ok: true, json: async () => ({ version }) } : { ok: false, json: async () => ({}) }
  }

  const deps = {
    initialState: { dataSource: 'database' },
    DB,
    snapshotCollections,
    diffCollections,
    identifyRow: (_collection, row) => row.id,
    root: { querySelector: () => null, appendChild() {} },
    doc: { createElement: () => ({ setAttribute() {}, style: {}, dataset: {} }), addEventListener() {} },
    controller: { signal: null },
    render: () => {},
    fetch: fetchStub,
    OP_WRITE_ENABLED: ['requests', ...Object.keys(storeExtra)],
    OP_MAX_COMMANDS: 10,
    OP_MAX_CHANGES: 50,
    OP_MAX_BYTES: 1_000_000,
    OPERATING_COMMANDS_ENDPOINT: '/api/company/operating/commands',
    // 片段尾端接了稽核抽屜與「取基準線前先補齊衍生欄位」，用得到 runtime 的這幾個名字。
    // 這一支不測它們（那在 check-audit-trail），給最小的替身讓片段掛得起來。
    // 與 runtime 的 stampAuthors() 同一個行為：沒有作者的列蓋上目前的人。
    stampAuthors: () => {
      for (const key of ['issues', 'projects', 'txns']) for (const row of DB[key] || []) if (!row.author) row.author = 'lily'
    },
    recalcLedger: () => {},
    DRAWERS: { audit: () => ({ crumb: '', title: '', sub: '', body: '', foot: '' }) },
    openAudit: () => {},
    paintDrawer: () => {},
    can: () => true,
    esc: (v) => String(v),
    person: (v) => String(v),
    S: { stack: [] },
    // 合併前先把還沒排進佇列的打字收進來（opCapture），合併後重畫時保留焦點。
    saveJournalDraft: () => {},
    shadow: { activeElement: null },
  }

  const body = `${fragment}
    return {
      enqueue: () => opEnqueue('update', '日誌', '自動保存', OP_BASELINE),
      // 與 runtime 的 commit() 同一個形狀：先取快照、再 apply()、再排入佇列。
      commit: (apply) => { const before = opSnapshot(); apply(); opEnqueue('update', '請求回覆', '測試', before); },
      status: () => [OP_STATUS, OP_STATUS_NOTE],
      queued: () => OP_QUEUE.length,
      merge: () => opMergeRemote({ quiet: true }),
    };`

  const names = Object.keys(deps)
  const api = new Function(...names, body)(...names.map((n) => deps[n]))
  return { api, DB, log, posted, serverVersion: () => version }
}

let failures = 0
function check(name, ok, detail) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}`)
  if (!ok) {
    failures += 1
    console.log(`      ${JSON.stringify(detail)}`)
  }
}

/** 模擬「看昨天的日誌」時被自動標成已讀的那一列。 */
function touchSeen(t) {
  t.DB.requests[0].seenAt = 222
}

/**
 * 回歸案例。使用者的回報是「返回到昨天的日誌就出現衝突提示」：看過去某一天會把
 * 那天寫給自己的請求標成已讀（replies.source.js 的 enhanceView），那是一筆真的
 * 列變更，於是被排進佇列送出 —— 而如果啟動時那次版本對齊沒成功，這一批會帶著
 * baseVersion=0 過去，伺服器回 409，畫面顯示「另一個裝置先改了」。實際上沒有
 * 另一個裝置，只是本地還不知道版本號。
 */
async function caseStaleVersionRecovers() {
  const t = instantiate({ serverVersion: 57, versionGetOk: [false, true] })
  await sleep(10)
  touchSeen(t)
  t.api.enqueue()
  await sleep(80)

  check('啟動對齊失敗後仍然保存成功', t.api.status()[0] === 'idle' && t.api.queued() === 0, {
    status: t.api.status(),
    queued: t.api.queued(),
    log: t.log,
  })
  check('伺服器版本推進了一格', t.serverVersion() === 58, { version: t.serverVersion() })
  check('不會把落後版本說成別的裝置在改', t.api.status()[1].includes('另一個裝置') === false, {
    note: t.api.status()[1],
  })
}

/** 版本本來就對齊時不該多送、也不該多取。 */
async function caseHappyPath() {
  const t = instantiate({ serverVersion: 57 })
  await sleep(10)
  touchSeen(t)
  t.api.enqueue()
  await sleep(80)

  check('對齊時只送一次', t.log.filter((l) => l.startsWith('POST')).length === 1, { log: t.log })
  check('對齊時不需要合併 store', t.log.includes('GET store') === false, { log: t.log })
  check('狀態回到已保存', t.api.status()[0] === 'idle', { status: t.api.status() })
}

/** 佇列永遠不因衝突而被丟掉：裡面是使用者已經看到的編輯。 */
async function caseQueueNeverDropped() {
  const t = instantiate({ serverVersion: 57, versionGetOk: [false, false, false, false] })
  await sleep(10)
  touchSeen(t)
  t.api.enqueue()
  await sleep(120)

  const [status] = t.api.status()
  check('取不到版本時不會靜默丟掉編輯', status === 'idle' || t.api.queued() >= 1, {
    status,
    queued: t.api.queued(),
    log: t.log,
  })
}

/**
 * 回歸案例（2026-10-07 正式站）：決策卡選了選項，重新整理之後決定不見。
 *
 * 那一列是在 commit() 取「之前」快照之前就改好的，所以不在這筆命令的前後差異裡；
 * 而同一次 commit 另外帶出了別的變更（stampAuthors 補的欄位），佇列一推進，基準線
 * 就被設成現況 —— 先改好的那一列落進基準線，之後的自動保存再也比不出來。
 * 基準線推進到哪裡，送出去的差異就必須涵蓋到哪裡。
 */
async function caseEarlyMutationNotSwallowed() {
  const t = instantiate({ serverVersion: 57 })
  await sleep(10)
  t.DB.requests[0].choice = 'B' // commit() 之前就改好的那一列
  t.api.commit(() => { t.DB.requests[1].seenAt = 222 }) // apply() 裡順手改到的另一列
  await sleep(80)
  t.api.enqueue() // 之後的自動保存
  await sleep(80)

  check('commit 之前就改好的列也會被送出', t.posted.includes('R1'), { posted: t.posted, log: t.log })
  check('apply() 裡改的列照常送出', t.posted.includes('R2'), { posted: t.posted })
  check('同一列不會被送兩次', t.posted.filter((id) => id === 'R1').length === 1, { posted: t.posted })
}

/**
 * SSOT-10：伺服器以權限拒絕的編輯，畫面上不能還停在改過的樣子（看起來像存好了）。
 * 換回伺服器上的內容，並告訴使用者為什麼、已經換回去。
 */
async function caseForbiddenRollsBack() {
  const server = [{ id: 'R1', to: 'yz', seenAt: 111 }, { id: 'R2', to: 'yz', seenAt: 111 }]
  const t = instantiate({ serverVersion: 57, rejectCode: 'forbidden', serverRequests: server })
  await sleep(10)
  touchSeen(t)
  t.api.enqueue()
  await sleep(120)

  check('權限被拒後，那一列換回伺服器上的內容', t.DB.requests[0].seenAt === 111, { row: t.DB.requests[0], log: t.log })
  const [status, note] = t.api.status()
  check('被拒的原因與「已還原」都顯示出來', status === 'error' && note.includes('只能修改自己送出的報帳') && note.includes('已還原'), { status, note })
  check('被拒的那一批沒有讓版本前進', t.serverVersion() === 57, { version: t.serverVersion() })
}

/** 暫時性的失敗（apply_failed）要留著重送，不能被換回去。 */
async function caseRetryableNotRolledBack() {
  const t = instantiate({ serverVersion: 57, rejectCode: 'apply_failed', serverRequests: [{ id: 'R1', to: 'yz', seenAt: 111 }, { id: 'R2', to: 'yz', seenAt: 111 }] })
  await sleep(10)
  touchSeen(t)
  t.api.enqueue()
  await sleep(120)

  check('暫時失敗的編輯留在畫面上等重送', t.DB.requests[0].seenAt === 222, { row: t.DB.requests[0] })
  check('暫時失敗不去取伺服器現況', !t.log.includes('GET store'), { log: t.log })
}

/**
 * SSOT-10：合併換進來的工作、專案、交易沒有作者。交給 stampAuthors() 會全部蓋成目前的人，
 * 成員於是對每一列都看得到編輯入口；要跟載入時一樣，用「負責人，沒有就 yz」。
 */
async function caseMergeKeepsAuthors() {
  const t = instantiate({
    serverVersion: 57,
    storeExtra: { txns: [{ id: 'T1', amt: -1000 }], projects: [{ id: 'P1', owner: 'yz' }, { id: 'P2', owner: 'lily' }], issues: [{ id: 'I1', owner: '' }] },
  })
  await sleep(10)
  await t.api.merge()

  check('合併進來的交易不算成員寫的', t.DB.txns?.[0]?.author === 'yz', { txns: t.DB.txns })
  check('合併進來的專案作者是它的負責人', t.DB.projects?.[0]?.author === 'yz' && t.DB.projects?.[1]?.author === 'lily', { projects: t.DB.projects })
  check('沒有負責人的工作不算成員寫的', t.DB.issues?.[0]?.author === 'yz', { issues: t.DB.issues })
}

await caseStaleVersionRecovers()
await caseHappyPath()
await caseQueueNeverDropped()
await caseEarlyMutationNotSwallowed()
await caseForbiddenRollsBack()
await caseRetryableNotRolledBack()
await caseMergeKeepsAuthors()

console.log(failures ? `\n${failures} failing` : '\noperating persistence: all checks passed')
process.exit(failures ? 1 : 0)
