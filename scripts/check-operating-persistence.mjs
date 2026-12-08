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
function instantiate({ serverVersion, versionGetOk = [], rejectCode = '', serverRequests = null, storeExtra = {}, maxBytes = 1_000_000, maxChanges = 50, rows = null, maxCommands = 10, staleAfterFirst = false }) {
  const log = []
  /** 每一次 POST 送出去的列，照送出順序。 */
  const posted = []
  /** 每一次 POST 的請求本文大小與各命令（第 26 輪補缺 26a：超量分批）。 */
  const bodies = []
  /** 片段掛在 root 上的事件（組字開始／結束）。 */
  const listeners = {}
  let renders = 0
  const offline = { on: false }
  const firstApplied = []
  const shadow = { activeElement: null }
  const DB = { requests: rows ? JSON.parse(JSON.stringify(rows)) : [{ id: 'R1', to: 'yz', seenAt: 111 }, { id: 'R2', to: 'yz', seenAt: 111 }] }
  let version = serverVersion
  const gets = [...versionGetOk]

  // 與真的 snapshotCollections 同形：集合 → { 列 id: 序列化字串 }（修正 2：漂移判斷比的是同一列 apply 前後的字串）
  const snapshotCollections = (db) => ({ requests: Object.fromEntries(db.requests.map((r) => [r.id, JSON.stringify(r)])) })
  // 與真的 diffCollections 同形：改過的列是 update（新的是 create），基準線有、現況沒有的列是 delete（第 26 輪補缺 26a 修正 1）
  const diffCollections = (before, after) => [
    ...Object.entries(after.requests)
      .filter(([id, json]) => before.requests[id] !== json)
      .map(([id, json]) => ({ collection: 'requests', id, op: id in before.requests ? 'update' : 'create', after: JSON.parse(json) })),
    ...Object.keys(before.requests).filter((id) => !(id in after.requests)).map((id) => ({ collection: 'requests', id, op: 'delete' })),
  ]

  const fetchStub = async (url, init) => {
    if (offline.on) throw new TypeError('Failed to fetch')
    // GET 也帶 init（逾時用的 signal），只有 POST 才是送出命令。
    if (init && init.method === 'POST') {
      const body = JSON.parse(init.body)
      log.push(`POST base=${body.baseVersion}`)
      bodies.push({ bytes: init.body.length, commands: body.commands.map((c) => ({ ref: c.clientRef, bytes: JSON.stringify(c.changes).length, n: c.changes.length, ids: c.changes.map((x) => x.id), ops: c.changes.map((x) => x.op), bulk: c.bulk === true })) })
      if (body.baseVersion === version) posted.push(...body.commands.flatMap((c) => c.changes.map((x) => x.id)))
      if (body.baseVersion !== version) {
        return { status: 409, ok: false, json: async () => ({ code: 'version_conflict', version }) }
      }
      // 修正 2：同一請求裡第一筆套用了、第二筆撞 journal_stale → 整批 409，附上已套用的 clientRef
      if (staleAfterFirst && body.commands.length >= 2) {
        staleAfterFirst = false
        const first = body.commands[0]
        firstApplied.push(first.clientRef)
        version += 1
        return { status: 409, ok: false, json: async () => ({ code: 'journal_stale', version, applied: [first.clientRef] }) }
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
      // serverRequests 給了就當伺服器那一份：收下的列寫進去，之後的 store 讀回才是伺服器上的樣子。
      if (serverRequests) {
        for (const c of body.commands) for (const x of c.changes) {
          if (x.collection !== 'requests') continue
          const at = serverRequests.findIndex((r) => r.id === x.id)
          if (x.op === 'delete') { if (at >= 0) serverRequests.splice(at, 1) }
          else if (at >= 0) serverRequests[at] = JSON.parse(JSON.stringify(x.after))
          else serverRequests.push(JSON.parse(JSON.stringify(x.after)))
        }
      }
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

  // runtime 的 commit()（source-patches 之後的樣子）：取「之前」→ apply() → 排進佇列。片段會把它包一層（opPreApply）。
  const hook = {}
  const runtimeCommit = (op, ent, label, apply) => { const before = hook.before(); apply(); hook.enqueue(op, ent, label, before) }
  const deps = {
    commit: runtimeCommit,
    initialState: { dataSource: 'database' },
    DB,
    snapshotCollections,
    diffCollections,
    identifyRow: (_collection, row) => row.id,
    root: {
      querySelector: () => null,
      appendChild() {},
      addEventListener(type, fn) {
        ;(listeners[type] ||= []).push(fn)
      },
    },
    doc: { createElement: () => ({ setAttribute() {}, style: {}, dataset: {} }), addEventListener() {} },
    controller: { signal: null },
    render: () => {
      renders += 1
    },
    fetch: fetchStub,
    OP_WRITE_ENABLED: ['requests', ...Object.keys(storeExtra)],
    OP_MAX_COMMANDS: maxCommands,
    OP_MAX_CHANGES: maxChanges,
    OP_MAX_BYTES: maxBytes,
    // 與 operating-commands.ts 的 APPLY_PRIORITY 同一份（節錄）
    OP_APPLY_PRIORITY: { projects: 0, phases: 12, milestones: 13, bank: 18 },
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
    shadow,
  }

  const body = `${fragment}
    return {
      enqueue: () => opEnqueue('update', '日誌', '自動保存', OP_BASELINE),
      // 一般的使用者動作（不是自動保存）；bulk＝明確的批次操作（例如復原）
      act: (label, bulk) => opEnqueue('update', '測試', label || '一般動作', OP_BASELINE, undefined, bulk ? { bulk: true } : undefined),
      // 與 runtime 的 commit() 同一個形狀：先取快照、再 apply()、再排入佇列。
      commit: (apply) => { const before = opSnapshot(); apply(); opEnqueue('update', '請求回覆', '測試', before); },
      status: () => [OP_STATUS, OP_STATUS_NOTE],
      queued: () => OP_QUEUE.length,
      merge: () => opMergeRemote({ quiet: true }),
      chunk: (changes) => opChunkChanges(changes),
      // 經過片段包過的 commit()（修正 2：apply() 前另取快照，分辨漂移）
      viaCommit: (label, apply) => commit('update', '測試', label, apply),
      _before: () => OP_BASELINE || opSnapshot(),
      _enqueue: (op, ent, label, before) => opEnqueue(op, ent, label, before),
      batchOf: () => opNextBatch().length,
      queue: (cmds) => { OP_QUEUE.push(...cmds) },
      flush: () => opFlush(),
      queuedRefs: () => OP_QUEUE.map((c) => c.clientRef),
      // 第 26 輪補缺 26g：打開通知匣＝讀過。新版在一個安靜的動作（opQuietCommit）裡標；舊版在動作之外標、靠自動保存（opTouch）送
      quiet: (apply) => (typeof opQuietCommit === 'function' ? opQuietCommit('通知', '通知已讀', apply) : (apply(), opTouch())),
    };`

  const names = Object.keys(deps)
  const api = new Function(...names, body)(...names.map((n) => deps[n]))
  hook.before = api._before
  hook.enqueue = api._enqueue
  const fire = (type) => (listeners[type] || []).forEach((fn) => fn({ type }))
  return { api, DB, log, posted, bodies, shadow, fire, renders: () => renders, serverVersion: () => version, bump: () => (version += 1), setOffline: (on) => { offline.on = on } }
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

/**
 * 第 26 輪補缺 26a · V09：一次寫入超過上限（帳本貼上 150 列、554 KB）。先前整包不送、也不推進基準線，
 * 之後每一次比對都含著那一包，所以之後所有保存都卡在「變更過大」，重新整理後後來加的備註也不見。
 * 現在切成多批（每批都在上限內、依序），送完之後的編輯照常保存。
 */
async function caseOversizeSplitsAndKeepsSaving() {
  const rows = Array.from({ length: 150 }, (_, i) => ({ id: 'Q' + String(i).padStart(3, '0'), to: 'yz', seenAt: 1 }))
  const t = instantiate({ serverVersion: 57, maxBytes: 20_000, maxChanges: 50, rows, serverRequests: rows })
  await sleep(10)
  for (const row of t.DB.requests) row.note = 'X'.repeat(300)
  // 帳本貼上是使用者的一個動作（commit），不是自動保存
  t.api.act('貼上 150 列')
  await sleep(200)

  const ids = rows.map((r) => r.id)
  const cmds = t.bodies.flatMap((b) => b.commands)
  check('超量：切成多批送出，全部存進去、佇列清空、狀態回到已保存', t.api.status()[0] === 'idle' && t.api.queued() === 0 && cmds.length >= 3, { status: t.api.status(), queued: t.api.queued(), cmds: cmds.length })
  check('超量：每一批都在位元組與筆數上限內', cmds.every((c) => c.bytes <= 20_000 && c.n <= 50), cmds.map((c) => [c.bytes, c.n]))
  check('超量：每一個請求本文也在上限附近（不會一次把所有批塞進同一個請求）', t.bodies.every((b) => b.bytes <= 20_000 + 400), t.bodies.map((b) => b.bytes))
  check('超量：150 列各送一次、依原本順序', JSON.stringify(t.posted) === JSON.stringify(ids), { posted: t.posted.length })
  check('超量：每一批有自己的 clientRef（冪等鍵）', new Set(cmds.map((c) => c.ref)).size === cmds.length, cmds.map((c) => c.ref))

  // 之後的編輯（例如在營運加一則備註）照常送出，不會卡在「變更過大」
  t.DB.requests[0].note2 = '後來加的備註'
  t.api.commit(() => { t.DB.requests[1].seenAt = 2 })
  await sleep(120)
  check('超量之後的編輯照常保存（V09）', t.posted.filter((id) => id === 'Q000').length === 2 && t.posted.filter((id) => id === 'Q001').length === 2 && t.api.queued() === 0 && t.api.status()[0] === 'idle', { tail: t.posted.slice(-3), status: t.api.status() })
  // serverRequests 就是 rows（伺服器替身那一份）：重新整理讀回的是它
  check('伺服器上有後來加的備註（重新整理讀得到）', rows[0].note2 === '後來加的備註' && rows.every((r) => r.note === 'X'.repeat(300)), { row: rows[0] })
}

/** 筆數超過上限（沒有超過位元組）也是切批，不是整包擋下。 */
async function caseTooManyChangesSplits() {
  const rows = Array.from({ length: 120 }, (_, i) => ({ id: 'N' + i, to: 'yz', seenAt: 1 }))
  const t = instantiate({ serverVersion: 57, maxChanges: 50, rows })
  await sleep(10)
  for (const row of t.DB.requests) row.seenAt = 2
  t.api.act('批次改 120 列')
  await sleep(150)
  const cmds = t.bodies.flatMap((b) => b.commands)
  check('筆數超量：切成 3 批（50＋50＋20）全部送出', cmds.map((c) => c.n).join(',') === '50,50,20' && t.api.queued() === 0 && t.api.status()[0] === 'idle', { n: cmds.map((c) => c.n), status: t.api.status() })
}

/**
 * 單一列就超過上限：只有那一列拒絕（不送、換回伺服器上的內容、說清楚），同一次的其他列照常存；
 * 佇列不會卡住，下一次一般編輯照常保存、提示收掉。
 */
async function caseOversizeRowRefusedOthersSaved() {
  const rows = [{ id: 'R1', to: 'yz', seenAt: 111 }, { id: 'R2', to: 'yz', seenAt: 111 }, { id: 'R3', to: 'yz', seenAt: 111 }]
  const server = JSON.parse(JSON.stringify(rows))
  const t = instantiate({ serverVersion: 57, maxBytes: 2_000, rows, serverRequests: server })
  await sleep(10)
  t.DB.requests[0].seenAt = 222
  t.DB.requests[1].blob = 'Y'.repeat(5_000)
  t.DB.requests[2].seenAt = 333
  t.api.enqueue()
  await sleep(200)
  const [status, note] = t.api.status()
  check('單列超量：其他列照常送出', t.posted.includes('R1') && t.posted.includes('R3'), { posted: t.posted })
  check('單列超量：那一列沒有送出', !t.posted.includes('R2'), { posted: t.posted })
  check('單列超量：那一列換回伺服器上的內容', t.DB.requests.find((r) => r.id === 'R2')?.blob === undefined, { row: t.DB.requests.find((r) => r.id === 'R2') })
  check('單列超量：清楚提示（超過上限、已換回、其他照常）', status === 'error' && /超過上限/.test(note) && /換回/.test(note) && t.api.queued() === 0, { status, note })
  check('單列超量：其他列的內容留著（沒有被換回去）', t.DB.requests.find((r) => r.id === 'R1')?.seenAt === 222 && t.DB.requests.find((r) => r.id === 'R3')?.seenAt === 333, { rows: t.DB.requests })

  t.api.commit(() => { t.DB.requests[0].seenAt = 444 })
  await sleep(150)
  check('單列超量之後：下一次編輯照常保存、提示收掉（佇列不卡死）', t.posted.filter((id) => id === 'R1').length === 2 && t.api.status()[0] === 'idle' && t.api.queued() === 0, { posted: t.posted, status: t.api.status() })
}

/**
 * 第 26 輪補缺 26a · V05：打注音時另一台在寫入，即時合併偶發打掉焦點，組好的字沒寫進去。
 * 組字中（compositionstart～compositionend）任何來源的合併都延到組字結束之後；重畫也在那之後。
 */
async function caseImeDefersMerge() {
  const server = [{ id: 'R1', to: 'yz', seenAt: 111 }, { id: 'R2', to: 'yz', seenAt: 111, by: 'lily' }]
  const t = instantiate({ serverVersion: 57, serverRequests: server })
  await sleep(10)
  t.shadow.activeElement = { isContentEditable: true, tagName: 'DIV' }
  t.fire('compositionstart')
  const r0 = t.renders()
  const n0 = t.log.filter((l) => l === 'GET store').length
  let done = false
  t.api.merge().then(() => { done = true })
  await sleep(700)
  check('組字中不去合併、不重畫（焦點不會被打掉）', t.log.filter((l) => l === 'GET store').length === n0 && t.renders() === r0 && !done, { log: t.log, renders: t.renders() })
  t.fire('compositionend')
  await sleep(80)
  check('組字結束後才補做合併並重畫', t.log.filter((l) => l === 'GET store').length === n0 + 1 && t.renders() > r0 && done && t.DB.requests[1].by === 'lily', { log: t.log, renders: t.renders(), done })

  // 組字中撞版本（另一台剛寫入）：佇列保留、合併延後，組字結束後才併回並重送
  t.fire('compositionstart')
  t.bump()
  t.DB.requests[0].seenAt = 999
  t.api.enqueue()
  await sleep(150)
  check('組字中撞版本：佇列保留、不合併', t.api.queued() === 1 && t.log.filter((l) => l === 'GET store').length === n0 + 1, { log: t.log, queued: t.api.queued() })
  t.fire('compositionend')
  await sleep(150)
  check('組字結束後併回並重送成功', t.api.queued() === 0 && t.api.status()[0] === 'idle' && server[0].seenAt === 999, { status: t.api.status(), server: server[0] })

  // 安全網：焦點已經離開輸入格（瀏覽器沒送 compositionend）就照常合併，不讓保存卡住
  t.fire('compositionstart')
  t.shadow.activeElement = null
  const n1 = t.log.filter((l) => l === 'GET store').length
  await t.api.merge()
  check('焦點離開輸入格就不再延後（沒有 compositionend 也不卡住）', t.log.filter((l) => l === 'GET store').length === n1 + 1, { log: t.log })
}

/**
 * 第 26 輪補缺 26a 修正 1：基準線出錯造成的大量刪除／覆寫不能被切批全部送出去。
 * 只攔那幾列（不送、換回伺服器上的內容、一行寫原因），同一次的其他變更照常送，佇列不卡。
 */
const many = (n, pre = 'M') => Array.from({ length: n }, (_, i) => ({ id: pre + String(i).padStart(4, '0'), to: 'yz', seenAt: 1 }))
async function caseMassDeleteHeld() {
  const rows = [...many(300), { id: 'K1', to: 'yz', seenAt: 1 }, { id: 'K2', to: 'yz', seenAt: 1 }]
  const server = JSON.parse(JSON.stringify(rows))
  const t = instantiate({ serverVersion: 57, rows, serverRequests: server })
  await sleep(10)
  // 基準線還是 302 列，畫面上的集合卻只剩 2 列（載入不完整／被換成過濾後的副本），其中一列是真的改了
  t.DB.requests = t.DB.requests.filter((r) => r.id.startsWith('K'))
  t.DB.requests[0].seenAt = 5
  t.api.act('改一列')
  await sleep(250)
  const ops = t.bodies.flatMap((b) => b.commands.flatMap((c) => c.ops))
  const [status, note] = t.api.status()
  check('大量刪除：300 筆 delete 一筆都沒送出', !ops.includes('delete') && server.length === 302, { ops: ops.length, server: server.length })
  check('大量刪除：同一次的其他修改照常送出', t.posted.includes('K1') && server.find((r) => r.id === 'K1').seenAt === 5, { posted: t.posted })
  check('大量刪除：畫面換回伺服器上的 302 列', t.DB.requests.length === 302, { local: t.DB.requests.length })
  check('大量刪除：一行寫攔截原因、佇列不卡', status === 'error' && /一次刪除 300 列/.test(note) && /沒有送出/.test(note) && t.api.queued() === 0, { status, note })
  t.DB.requests.find((r) => r.id === 'K2').seenAt = 9
  t.api.act('之後的動作')
  await sleep(150)
  check('大量刪除之後：下一個動作照常保存、提示收起', server.find((r) => r.id === 'K2').seenAt === 9 && t.api.status()[0] === 'idle' && t.api.queued() === 0, { status: t.api.status() })
}
async function caseCollectionHalfDeleted() {
  const rows = many(40)
  const server = JSON.parse(JSON.stringify(rows))
  const t = instantiate({ serverVersion: 57, rows, serverRequests: server })
  await sleep(10)
  t.DB.requests = t.DB.requests.slice(25)
  t.api.act('刪一半以上')
  await sleep(200)
  check('一個集合一次刪掉一半以上（25/40）：攔下、換回', !t.bodies.some((b) => b.commands.some((c) => c.ops.includes('delete'))) && t.DB.requests.length === 40 && /一半以上|共 40 列/.test(t.api.status()[1]), { local: t.DB.requests.length, note: t.api.status()[1] })
  const t2 = instantiate({ serverVersion: 57, rows: many(40), serverRequests: many(40) })
  await sleep(10)
  t2.DB.requests = t2.DB.requests.slice(5)
  t2.api.act('刪 5 列')
  await sleep(150)
  check('一般的刪除（5/40）照常送出', t2.bodies.flatMap((b) => b.commands.flatMap((c) => c.ops)).filter((o) => o === 'delete').length === 5 && t2.api.status()[0] === 'idle', { status: t2.api.status() })
}
async function caseAutosaveMassUpdateHeld() {
  const rows = many(250)
  const server = JSON.parse(JSON.stringify(rows))
  const t = instantiate({ serverVersion: 57, rows, serverRequests: server })
  await sleep(10)
  for (const r of t.DB.requests) r.author = 'lily' // 合併後衍生欄位被整批重蓋這類
  t.api.enqueue()
  await sleep(200)
  check('自動保存一次比出 250 筆修改：攔下不送、換回伺服器上的內容', t.posted.length === 0 && t.DB.requests.every((r) => r.author === undefined) && /自動保存一次改了 250 列/.test(t.api.status()[1]), { posted: t.posted.length, note: t.api.status()[1] })
}
async function caseBulkFlagPasses() {
  const rows = many(300)
  const server = JSON.parse(JSON.stringify(rows))
  const t = instantiate({ serverVersion: 57, rows, serverRequests: server })
  await sleep(10)
  t.DB.requests = []
  t.api.act('復原：貼上 300 列', true)
  await sleep(250)
  const cmds = t.bodies.flatMap((b) => b.commands)
  check('明確的批次操作（bulk，例如復原）：300 筆刪除照常切批送出、每批帶 bulk', cmds.flatMap((c) => c.ops).filter((o) => o === 'delete').length === 300 && cmds.every((c) => c.bulk) && server.length === 0 && t.api.status()[0] === 'idle', { n: cmds.length, server: server.length, status: t.api.status() })
}
/** 單列超限被拒、接著換回時連不上：那一列標成未存，恢復連線後自動換回（不靜默留在畫面上）。 */
async function caseRollbackRetriesWhenOffline() {
  const rows = [{ id: 'R1', to: 'yz', seenAt: 111 }]
  const server = JSON.parse(JSON.stringify(rows))
  const t = instantiate({ serverVersion: 57, maxBytes: 2_000, rows, serverRequests: server })
  await sleep(10)
  t.DB.requests[0].blob = 'Y'.repeat(5_000)
  t.setOffline(true)
  t.api.act('貼一大段')
  await sleep(150)
  check('換回時連不上：狀態寫「還沒換回（沒有存進去）」', t.api.status()[0] === 'error' && /還沒換回/.test(t.api.status()[1]) && t.DB.requests[0].blob !== undefined, t.api.status())
  t.setOffline(false)
  await sleep(2600)
  check('恢復連線後自動換回伺服器上的內容', t.DB.requests[0].blob === undefined, { row: t.DB.requests[0] })
}
/** 切批前照伺服器的套用順序：專案在階段前、銀行明細（解除勾稽）在交易前，不會被切成半套。 */
async function caseChunkFollowsApplyOrder() {
  const t = instantiate({ serverVersion: 57, maxChanges: 2 })
  await sleep(10)
  const ch = (collection, id, op = 'update') => ({ collection, id, op, after: { id } })
  const { chunks } = t.api.chunk([ch('phases', 'PH1', 'create'), ch('txns', 'T1', 'delete'), ch('projects', 'P1', 'create'), ch('bank', 'B1')])
  const order = chunks.map((c) => c.map((x) => x.collection).join('+')).join(' | ')
  check('切批照套用順序：專案→階段、銀行明細→交易', order === 'projects+phases | bank+txns', order)
}

/**
 * 修正 2：commit 之外累積的大量覆寫（漂移）不能跟著一個只改 1 列的動作一起送出。
 * 250 列在 apply() 之外被改（基準線錯、合併期間、衍生欄位重蓋），接著一個只改 1 列的 commit → 只送那 1 列，
 * 250 列換回伺服器上的內容、一行寫原因；250 列在 apply() 裡改（全部標已讀、批次改類別）→ 照常送。
 */
async function caseDriftHeldButApplyMassPasses() {
  const rows = many(250)
  const server = JSON.parse(JSON.stringify(rows))
  const t = instantiate({ serverVersion: 57, rows, serverRequests: server })
  await sleep(10)
  for (const r of t.DB.requests.slice(1)) r.to = '' // apply() 之外被整批改掉（249 列；這次動作改的是第 1 列）
  t.api.viaCommit('改一列', () => { t.DB.requests[0].seenAt = 99 })
  await sleep(250)
  const sent = t.bodies.flatMap((b) => b.commands.flatMap((c) => c.ids))
  const [status, note] = t.api.status()
  check('漂移：249 列漂移＋改 1 列的 commit → 只送那 1 列', sent.length === 1 && sent[0] === 'M0000' && server[0].seenAt === 99 && server.every((r) => r.to === 'yz'), { sent: sent.length, first: server[0] })
  check('漂移：249 列換回伺服器上的內容（第 1 列保留這次的修改）', t.DB.requests.every((r) => r.to === 'yz') && t.DB.requests[0].seenAt === 99, { row1: t.DB.requests[1], row0: t.DB.requests[0] })
  check('漂移：一行寫原因、佇列不卡', status === 'error' && /這次動作以外有 249 列跟著變了/.test(note) && t.api.queued() === 0, { status, note })

  const t2 = instantiate({ serverVersion: 57, rows: many(250), serverRequests: many(250) })
  await sleep(10)
  t2.api.viaCommit('全部標已讀', () => { for (const r of t2.DB.requests) r.seenAt = 7 })
  await sleep(250)
  const sent2 = t2.bodies.flatMap((b) => b.commands.flatMap((c) => c.ids))
  check('apply() 裡改 250 列（全部標已讀這類）照常切批送出', sent2.length === 250 && t2.api.status()[0] === 'idle', { sent: sent2.length, status: t2.api.status() })

  const t3 = instantiate({ serverVersion: 57, rows: many(40), serverRequests: many(40) })
  await sleep(10)
  for (const r of t3.DB.requests.slice(0, 25)) r.to = 'x' // 某集合一半以上漂移
  t3.api.viaCommit('改一列', () => { t3.DB.requests[39].seenAt = 3 })
  await sleep(200)
  const sent3 = t3.bodies.flatMap((b) => b.commands.flatMap((c) => c.ids))
  check('某集合漂移一半以上（25/40）且 ≥20 列：只送這次那 1 列', sent3.length === 1 && sent3[0] === 'M0039' && t3.DB.requests.slice(0, 25).every((r) => r.to === 'yz'), { sent: sent3 })
}
/** 修正 2：一個請求裡非復原的刪除不超過 200 列（多的留到下一個請求）；離線累積 50 筆各刪 5 列不會被當成大量刪除。 */
async function caseRequestDeleteCap() {
  const t = instantiate({ serverVersion: 57, maxCommands: 50 })
  await sleep(10)
  const del = (k) => ({ clientRef: 'd' + k, op: 'delete', ent: 'x', label: 'x', changes: Array.from({ length: 5 }, (_, i) => ({ collection: 'requests', id: 'X' + k + '-' + i, op: 'delete' })) })
  t.api.queue(Array.from({ length: 50 }, (_, k) => del(k)))
  const n = t.api.batchOf()
  check('一個請求最多 40 筆×5 列＝200 列刪除，其餘留到下一個請求', n === 40, n)
  const t2 = instantiate({ serverVersion: 57, maxCommands: 50 })
  await sleep(10)
  t2.api.queue([{ ...del(0), undoOf: 'u' }, ...Array.from({ length: 40 }, (_, k) => del(k + 1))])
  check('復原（undoOf）的刪除不算進每個請求的上限', t2.api.batchOf() === 41, t2.api.batchOf())
}

/** 修正 2：整批回 journal_stale 409、但前面幾筆已經套用（伺服器附 applied）→ 那幾筆移出佇列，不再當成未送出。 */
async function caseStaleAppliedDropped() {
  const t = instantiate({ serverVersion: 57, staleAfterFirst: true })
  await sleep(10)
  const cmd = (k) => ({ clientRef: 'S' + k, op: 'update', ent: '日誌', label: '自動保存', changes: [{ collection: 'requests', id: 'R' + k, op: 'update', after: { id: 'R' + k, to: 'yz', seenAt: 5 } }] })
  t.api.queue([cmd(1), cmd(2)])
  t.api.flush()
  await sleep(240)
  const posts = t.bodies.map((b) => b.commands.map((c) => c.ref).join('+'))
  check('重送時不再帶已套用的那一筆（只送 S2）', posts.length >= 2 && posts[posts.length - 1] === 'S2' && t.api.queued() === 0, posts)
  check('journal_stale 409 附 applied：已套用的那一筆只送過一次、佇列裡沒有它', posts.filter((p) => p.split('+').includes('S1')).length === 1 && !t.api.queuedRefs().includes('S1'), posts)
}

/**
 * 第 26 輪補缺 26g：打開通知匣一次標 250 則已讀。先前在動作之外標、靠 1.5 秒後的自動保存送 →「自動保存一次改了 250 列」
 * 被攔下、換回未讀、跳「資料沒有載入完整」，之後每次打開都重來。現在在動作的 apply() 裡標：不攔、全部存成已讀、沒有錯誤提示。
 */
async function caseMarkAllSeenNotHeld() {
  const rows = many(250).map((r) => ({ ...r, seenAt: 0 }))
  const server = JSON.parse(JSON.stringify(rows))
  const t = instantiate({ serverVersion: 57, rows, serverRequests: server })
  await sleep(10)
  t.api.quiet(() => { for (const r of t.DB.requests) r.seenAt = 9 })
  await sleep(1900)
  const [status, note] = t.api.status()
  check('通知 250 則標已讀：全部存成已讀（伺服器 250 則）', server.filter((r) => r.seenAt === 9).length === 250, { saved: server.filter((r) => r.seenAt === 9).length })
  check('通知 250 則標已讀：畫面沒有被換回未讀', t.DB.requests.every((r) => r.seenAt === 9), t.DB.requests.filter((r) => r.seenAt !== 9).length)
  check('通知 250 則標已讀：不攔、沒有「資料沒有載入完整」', status === 'idle' && !/沒有載入完整|攔下/.test(note), { status, note })
}

/**
 * 第 26 輪補缺 26g：漂移欄位收斂。被這次動作碰到的列，只送 apply() 真正改到的欄位；同一列在動作之外被改的欄位換回基準線的值。
 *  (1) 250 列漂移（基準線看起來壞了 → 被攔換回），動作改的那一列本身也有一個漂移欄位：送出的那一列只帶動作改的 seenAt，漂移的 to 是基準線的值
 *  (2) 沒有大量漂移（一列有一個動作以外改的欄位）：動作那一筆只帶動作改的欄位；漂移欄位之後由自動保存單獨送（不會因此遺失）
 *  (3) 新增整列照送、刪除照舊
 */
async function caseDriftFieldsNotSent() {
  const rows = many(250)
  const server = JSON.parse(JSON.stringify(rows))
  const t = instantiate({ serverVersion: 57, rows, serverRequests: server })
  await sleep(10)
  for (const r of t.DB.requests) r.to = '' // 250 列都在 apply() 之外被改掉（含這次動作要改的第 1 列）
  t.api.viaCommit('改一列', () => { t.DB.requests[0].seenAt = 99 })
  await sleep(300)
  const first = t.bodies[0] && t.bodies[0].commands[0]
  check('漂移欄位：動作碰到的那一列，送出的 to 是基準線的值（漂移的空白沒有寫上伺服器）', server[0].seenAt === 99 && server[0].to === 'yz' && server.every((r) => r.to === 'yz'), { row0: server[0], cmd: first })
  check('漂移欄位：畫面上那一列換回伺服器（to＝yz）、保留這次的修改', t.DB.requests[0].to === 'yz' && t.DB.requests[0].seenAt === 99, t.DB.requests[0])

  const rows2 = many(3)
  const server2 = JSON.parse(JSON.stringify(rows2))
  const t2 = instantiate({ serverVersion: 57, rows: rows2, serverRequests: server2 })
  await sleep(10)
  t2.DB.requests[1].to = 'lily' // 動作以外改的欄位（少量，不像資料壞掉）
  const sentAfter = []
  t2.api.viaCommit('改一列', () => { t2.DB.requests[1].seenAt = 42 })
  await sleep(120)
  for (const b of t2.bodies) for (const c of b.commands) sentAfter.push(c)
  const firstBody = t2.bodies[0]
  check('漂移欄位（少量）：動作那一筆只帶動作改的欄位（seenAt），to 還是基準線的值', !!firstBody && firstBody.commands.length === 1 && server2[1].seenAt === 42 && server2[1].to === 'yz', { server: server2[1], bodies: t2.bodies.length })
  await sleep(1900)
  check('漂移欄位（少量）：動作以外改的欄位之後由自動保存單獨送出（沒有遺失）', server2[1].to === 'lily' && server2[1].seenAt === 42 && t2.api.status()[0] === 'idle', { server: server2[1], status: t2.api.status(), bodies: t2.bodies.length })

  const t3 = instantiate({ serverVersion: 57, rows: many(3), serverRequests: many(3) })
  await sleep(10)
  t3.api.viaCommit('新增一列', () => { t3.DB.requests.push({ id: 'NEW1', to: 'yz', seenAt: 5 }) })
  await sleep(150)
  t3.api.viaCommit('刪一列', () => { t3.DB.requests.splice(0, 1) })
  await sleep(150)
  const ops = t3.bodies.flatMap((b) => b.commands.flatMap((c) => c.ops))
  check('漂移欄位收斂不影響新增（整列）與刪除', ops.join(',') === 'create,delete', ops)
}

/** 第 26 輪補缺 26g 修正 1（順手）：自動保存也套「某集合一次改了一半以上、而且至少 20 列」的規則（與 commit 的漂移規則一致）。 */
async function caseAutosaveHalfCollectionHeld() {
  const rows = many(40)
  const server = JSON.parse(JSON.stringify(rows))
  const t = instantiate({ serverVersion: 57, rows, serverRequests: server })
  await sleep(10)
  for (const r of t.DB.requests.slice(0, 25)) r.to = '' // 40 列裡 25 列被改（不是一個動作）
  t.api.enqueue()
  await sleep(250)
  const sent = t.bodies.flatMap((b) => b.commands.flatMap((c) => c.ids))
  const [status, note] = t.api.status()
  check('自動保存一次改了某集合一半以上（25/40）且 ≥20 列：攔下不送、換回伺服器上的內容', sent.length === 0 && server.every((r) => r.to === 'yz') && t.DB.requests.every((r) => r.to === 'yz'), { sent: sent.length })
  check('自動保存半數規則：一行寫原因', status === 'error' && /自動保存一次改了「requests」25 列（共 40 列）/.test(note), { status, note })
  const t2 = instantiate({ serverVersion: 57, rows: many(40), serverRequests: many(40) })
  await sleep(10)
  for (const r of t2.DB.requests.slice(0, 19)) r.seenAt = 2 // 19 列（未滿 20）照送
  t2.api.enqueue()
  await sleep(250)
  check('自動保存半數規則：未滿 20 列照常送出', t2.bodies.flatMap((b) => b.commands.flatMap((c) => c.ids)).length === 19 && t2.api.status()[0] === 'idle', t2.api.status())
}

await caseStaleVersionRecovers()
await caseHappyPath()
await caseQueueNeverDropped()
await caseEarlyMutationNotSwallowed()
await caseForbiddenRollsBack()
await caseRetryableNotRolledBack()
await caseMergeKeepsAuthors()
await caseOversizeSplitsAndKeepsSaving()
await caseTooManyChangesSplits()
await caseOversizeRowRefusedOthersSaved()
await caseImeDefersMerge()
await caseMassDeleteHeld()
await caseCollectionHalfDeleted()
await caseAutosaveMassUpdateHeld()
await caseBulkFlagPasses()
await caseRollbackRetriesWhenOffline()
await caseChunkFollowsApplyOrder()
await caseDriftHeldButApplyMassPasses()
await caseRequestDeleteCap()
await caseStaleAppliedDropped()
await caseMarkAllSeenNotHeld()
await caseDriftFieldsNotSent()
await caseAutosaveHalfCollectionHeld()

console.log(failures ? `\n${failures} failing` : '\noperating persistence: all checks passed')
process.exit(failures ? 1 : 0)
