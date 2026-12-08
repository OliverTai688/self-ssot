/* ==================================================================
   寫入管線的前端半邊（契約見 ARC-042）

   commit() 是 runtime 唯一的寫入入口，但它改的是記憶體。這裡在它前後各取一次
   快照，比出被改動的「列」，排進佇列送去 BFF —— 送出的是 1–3 列差異，
   不是整包 store（PLN-071 YZLIVE-005 的停止條件）。

   純比對邏輯在 @/lib/ui-data/yuanzhan/operating-commands（node 測試腳本單獨跑），
   這裡只做 DB ↔ 純函式的接線，以及佇列與狀態顯示。
   ================================================================== */

const OP_SOURCE = initialState.dataSource || 'prototype';
const OP_LIVE = OP_SOURCE === 'database';

let OP_VERSION = 0;
let OP_QUEUE = [];
let OP_SENDING = false;
/** idle | sending | error | conflict */
let OP_STATUS = 'idle';
let OP_STATUS_NOTE = '';

/**
 * 滾動基準線：最後一次成功排入佇列時的樣子。
 *
 * commit() 與日誌自動保存都是「與基準線比對」，共用同一個 diff 與同一個佇列。
 * commit() 另外傳進來的前後快照只用來判斷有沒有開 database 模式 —— 拿它當比對
 * 起點會漏掉 apply() 之前就改好的列（見 opEnqueue）。
 */
let OP_BASELINE = null;
let OP_TOUCH_TIMER = null;

/**
 * 啟動時的版本對齊。OP_VERSION 從 0 起算而伺服器上的值不會是 0，所以這一步
 * 沒完成就送出，第一批必定撞 409 —— 而那個 409 看起來會像「另一個裝置先改了」，
 * 實際上只是本地還不知道版本號。opFlush() 因此先等這個 promise。
 */
let OP_READY = null;
/** 連續撞版本幾次了。成功送出一次才歸零；用來決定下一次重試要等多久。 */
let OP_CONFLICT_RETRY = 0;
/** 最近一次 409 的原因（version_conflict／journal_stale，第 41 輪）：日誌那邊只對 journal_stale 計數。 */
let OP_LAST_409 = '';
/** 最近一次 409（journal_stale）時，同一請求裡已經套用的 clientRef（修正 2）。每次送出前清空。 */
let OP_LAST_409_APPLIED = [];
let OP_RESYNC_PENDING = false;
/** 伺服器以權限或月結拒絕了這一批：送完之後把那幾列換回伺服器上的內容。 */
let OP_ROLLBACK_PENDING = false;
/** 連線或伺服器錯誤之後自動重送的次數與計時器（退避到最多 30 秒）。 */
let OP_ERROR_RETRY = 0;
let OP_RETRY_TIMER = null;
/** 每個請求最多等多久：沒有上限的話，一個卡住的連線會讓「保存中…」永遠停在那裡。 */
const OP_REQUEST_TIMEOUT_MS = 20000;
function opSignal(ms) {
  const t = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms || OP_REQUEST_TIMEOUT_MS) : undefined;
  const life = controller && controller.signal;
  if (t && life && AbortSignal.any) return AbortSignal.any([t, life]);
  return t || life || undefined;
}
/** 錯誤後排一次重送；有新的編輯或恢復連線時會提早送。 */
function opScheduleRetry() {
  if (!OP_LIVE || OP_RETRY_TIMER || !OP_QUEUE.length) return;
  OP_ERROR_RETRY += 1;
  const wait = Math.min(30000, 1000 * 2 ** Math.min(OP_ERROR_RETRY, 5));
  OP_RETRY_TIMER = setTimeout(() => {
    OP_RETRY_TIMER = null;
    if (controller.signal && controller.signal.aborted) return;
    if (OP_STATUS === 'error') OP_STATUS = 'sending';
    opFlush();
  }, wait);
}
/** 正在把伺服器現況併回來（取 store 是一次較慢的請求，這段時間內可能還有送出與打字）。 */
let OP_MERGING = false;
/** 合併的 store 請求還在路上時，送出成功的那些列。store 的快照比它們舊，不能拿來蓋掉它們。 */
let OP_SENT_DURING_MERGE = null;
/** 正在用輸入法組字時跳過的那次重畫；組字結束、停下來之後再補。 */
let OP_RENDER_DEFERRED = false;

/**
 * 比對用的那一本日誌，永遠是登入者自己在圓展空間的那一本。
 *
 * DB.journal 不是欄位，是 getter：它依「目前在哪個空間、正在看誰」回傳不同的本子
 * （個人空間是另一本；回顧頁跳到對方那一天時是對方那一本）。直接拿它去比對，切一次
 * 空間就等於告訴伺服器「原本那幾天全部不見了」—— 2026-10-06 正式站就是這樣被一筆
 * 自動保存刪掉五天的日誌。伺服器那一頭只認登入者（profileId），所以比對也只能認
 * 同一本，與畫面此刻停在哪裡無關。
 *
 * 席位在載入時記下來，不跟著 DB.me 走：切換視角改的是畫面，不是登入的人。
 */
const OP_SEAT = DB.me;

function opOwnJournal() {
  const team = DB.journalBooks && DB.journalBooks.team;
  if (!team) return DB.journal;
  if (!team[OP_SEAT]) team[OP_SEAT] = {};
  return team[OP_SEAT];
}

/** 個人空間那一本（privateJournal）：同樣只認登入者自己的，與畫面停在哪個空間無關。 */
function opOwnPrivateJournal() {
  const personal = DB.journalBooks && DB.journalBooks.personal;
  if (!personal) return DB.privateJournal || (DB.privateJournal = {});
  if (!personal[OP_SEAT]) personal[OP_SEAT] = {};
  return personal[OP_SEAT];
}

/** 合併伺服器現況時的讀寫也走同一本，否則人在個人空間時會把團隊日誌併進私人那一本。 */
function opRead(collection) {
  if (collection === 'journal') return opOwnJournal();
  if (collection === 'privateJournal') return opOwnPrivateJournal();
  return DB[collection];
}

function opWrite(collection, value) {
  const team = DB.journalBooks && DB.journalBooks.team;
  const personal = DB.journalBooks && DB.journalBooks.personal;
  if (collection === 'journal' && team) team[OP_SEAT] = value;
  else if (collection === 'privateJournal' && personal) personal[OP_SEAT] = value;
  else DB[collection] = value;
}

function opSnap() {
  return snapshotCollections(
    Object.create(DB, {
      journal: { value: opOwnJournal(), enumerable: true },
      privateJournal: { value: opOwnPrivateJournal(), enumerable: true }
    }),
    OP_WRITE_ENABLED
  );
}

function opSnapshot() {
  return OP_LIVE ? opSnap() : null;
}

/** 一天的日誌有沒有寫東西：有字的行，或嵌了物件。解析不了就當作有，寧可多擋。 */
function opJournalDayHasContent(json) {
  if (typeof json !== 'string') return false;
  try {
    const row = JSON.parse(json);
    return Array.isArray(row && row.blocks)
      && row.blocks.some(b => b && (b.t === 'obj' || String(b.text || '').trim() || (Array.isArray(b.refs) && b.refs.length)));
  } catch {
    return true;
  }
}

/** 被攔下的整天刪除。留到重新整理為止，否則下一次成功保存就會把警告蓋成「已保存」。 */
let OP_HELD_NOTE = '';
/** 單筆就超過上限、沒送出的那幾列（第 26 輪補缺 26a）。留到下一次一般編輯排進佇列為止，不讓「已保存」蓋掉它。 */
let OP_REFUSED_NOTE = '';
/** 有列因為超過上限被拒：這一輪送完之後併回伺服器現況，把那幾列換回去。 */
let OP_ROLLBACK_AFTER_FLUSH = false;

/**
 * 取基準線之前，先把 runtime 自己會補的欄位補齊。
 *
 * commit() 每次都會跑 stampAuthors() 與 recalcLedger()：前者替沒有作者的列蓋上作者、
 * 替交易編 ledgerRow，後者替有公式的交易寫上 formulaError 並重算金額。伺服器讀回來的列
 * 沒有這些欄位（它們不是資料，是畫面用的衍生值），所以基準線若在補齊之前取，下一次
 * commit 就會把「補上這些欄位」比成一筆變更，跟著那一筆命令一起送出去。
 *
 * 內容其實沒有變，伺服器收到後寫回同樣的值 —— 但命令紀錄上那一筆行內留言就此變成
 * 「動了 txns、高風險」，稽核軌跡裡的帳務變更於是跟留言分不開。2026-10-07 之前有 29 筆
 * 非帳務命令被這樣標成高風險：每一頁載入後的第一筆 commit 帶到有公式的那筆交易，
 * 每一次併回伺服器現況後的第一筆則是所有專案（作者被重蓋）。
 *
 * 兩個函式都是冪等的，重複呼叫不會再改任何東西。
 */
function opSettle() {
  try {
    stampAuthors();
    recalcLedger();
  } catch (err) {
    console.warn('[operating] settle before baseline failed', err);
  }
}

/**
 * commit() 的第一條下游影響，去掉標記後就是稽核軌跡上的「改了什麼」。
 *
 * 那句話是給「資料流」用的 HTML 片段：會有 <b>，使用者打的字是 esc() 過的。存進稽核的
 * 是純文字，所以標記拿掉、實體還原（抽屜顯示時會再 esc 一次，不還原就會出現 &amp;lt;）。
 */
const OP_ENTITY = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };
function opDetail(eff) {
  const first = Array.isArray(eff) && eff.length ? String(eff[0] == null ? '' : eff[0]) : '';
  return first
    .replace(/<[^>]+>/g, '')
    .replace(/&(?:lt|gt|quot|#39|amp);/g, m => OP_ENTITY[m])
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);
}

/**
 * 日誌是連續輸入，不會每個字都觸發 commit()。render() 之後排一個延遲比對，
 * 讓打完字停下來就保存，而不是等到下一次 commit 才順便被帶上去。
 */
function opTouch() {
  if (!OP_LIVE) return;
  if (OP_TOUCH_TIMER) clearTimeout(OP_TOUCH_TIMER);
  OP_TOUCH_TIMER = setTimeout(() => {
    OP_TOUCH_TIMER = null;
    if (!OP_BASELINE) {
      opSettle();
      OP_BASELINE = opSnapshot();
      return;
    }
    // 新的一天第一段字還在草稿（journalDrafts）裡，不在 DB.journal；不先收進來，
    // 比對永遠看不到它，畫面顯示已保存、重新整理卻不見。
    try {
      if (!opComposing() && typeof syncAll === 'function') syncAll();
      saveJournalDraft();
    } catch (err) {
      console.warn('[operating] capture before autosave failed', err);
    }
    opEnqueue('update', '日誌', '自動保存', OP_BASELINE);
    if (OP_RENDER_DEFERRED && !opComposing()) {
      OP_RENDER_DEFERRED = false;
      opRenderKeepingFocus();
    }
  }, 1500);
}

function opComposing() {
  return typeof COMPOSING !== 'undefined' && !!COMPOSING;
}

/**
 * 把「已經在畫面上、但還沒排進佇列」的編輯收進佇列（不送出）。
 *
 * 日誌打字只改記憶體裡的那一列，要等 1.5 秒的自動保存才會比對、排進佇列。合併伺服器
 * 現況時只保留「佇列裡有的列」—— 這段空窗裡打的字不在佇列裡，於是被伺服器那一份
 * 整列換掉，接著基準線又被設成換掉之後的樣子，那些字就再也比不出來、永遠不會被保存。
 * 畫面重畫後字直接消失；沒重畫的話，字還在畫面上卻沒有存，重新整理才發現不見。
 * 合併之前先收一次，這些列就算進「未送出、以本地為準」。
 */
function opCapture() {
  if (!OP_LIVE || !OP_BASELINE) return;
  if (OP_TOUCH_TIMER) {
    clearTimeout(OP_TOUCH_TIMER);
    OP_TOUCH_TIMER = null;
  }
  try {
    // 組字中不從 DOM 抄回：那時畫面上的是還沒確定的注音／拼音。
    if (!opComposing() && typeof syncAll === 'function') syncAll();
    saveJournalDraft();
  } catch (err) {
    console.warn('[operating] capture before merge failed', err);
  }
  opEnqueue('update', '日誌', '自動保存', OP_BASELINE, undefined, { flush: false });
}

/**
 * 合併之後要重畫，但重畫會重建書寫區與回覆框 —— 打到一半的游標會被丟掉。
 * 先記下焦點在哪一格、游標在哪，畫完放回去。組字中不重畫（會打斷輸入法），留給停下來之後。
 */
function opFocusMemo() {
  const a = shadow.activeElement;
  if (!a || !(a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName))) return null;
  const q = v => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : v);
  let sel = '';
  if (a.classList && a.classList.contains('eb-tx') && a.dataset && a.dataset.id) sel = '.eb-tx[data-id="' + q(a.dataset.id) + '"]';
  else if (a.id) sel = '#' + q(a.id);
  else {
    const attr = Array.from(a.attributes || []).find(x => /^data-[a-z-]*input$/.test(x.name));
    if (attr) sel = a.tagName.toLowerCase() + '[' + attr.name + '="' + q(attr.value) + '"]';
  }
  if (!sel) return null;
  const inDrawer = !!a.closest('#drBody');
  if (a.isContentEditable) return { sel, inDrawer, caret: typeof caretOff === 'function' ? caretOff(a) : null };
  return { sel, inDrawer, start: a.selectionStart, end: a.selectionEnd };
}

function opFocusRestore(memo) {
  if (!memo) return;
  const all = Array.from(root.querySelectorAll(memo.sel));
  const el = all.find(x => !!x.closest('#drBody') === memo.inDrawer) || all[0];
  if (!el || el === shadow.activeElement) return;
  try {
    if (memo.caret != null && typeof setCaret === 'function') setCaret(el, memo.caret);
    else {
      el.focus();
      if (memo.start != null && el.setSelectionRange) el.setSelectionRange(memo.start, memo.end);
    }
  } catch {
    /* 游標放不回去不影響資料 */
  }
}

function opRenderKeepingFocus() {
  const memo = opFocusMemo();
  render();
  opFocusRestore(memo);
}

function opRef() {
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/**
 * apply() 之後呼叫。沒開 database 就什麼都不做 —— prototype 模式一個網路請求都不發，
 * 那是 ARC-042 §10 的一條驗收。
 */
function opEnqueue(op, ent, label, before, detail, options) {
  if (!OP_LIVE || !before) return;
  const flush = !(options && options.flush === false);

  // 比對的起點是滾動基準線，不是 commit() 傳進來的那份「之前」。
  //
  // 「之前」只涵蓋 apply() 這一段；在它之前就改好的列（先改資料才呼叫 commit、
  // 看過就標已讀、還沒輪到自動保存的打字）不在這段差異裡。而佇列一推進，下面就把
  // 基準線設成現況 —— 那些列於是落進基準線，之後再也比不出來，永遠不會被保存。
  // 2026-10-07 正式站的決策卡就是這樣：選了選項，送出的「請求回覆」命令裡只有
  // stampAuthors() 順手改到的 projects／txns，請求那一列不在裡面，重新整理後決定不見。
  // 從基準線比起，「推進基準線」與「送出差異」涵蓋的就是同一段，不會有列掉在中間。
  const from = OP_BASELINE || before;

  // 這一份快照同時是比對的終點與新的基準線：整份資料只序列化一次（原本比對一次、推進基準線再一次）。
  let changes, now;
  try {
    now = opSnap();
    changes = diffCollections(from, now);
  } catch (err) {
    console.error('[operating] diff failed', err);
    return;
  }

  // 有內容的一天不會被「整天刪除」：畫面上沒有這個操作（唯一的 delete 是復原剛新增的
  // 空白日期）。比對出這種變更，只可能是比對的對象錯了，送出去就是資料遺失 ——
  // 攔下來不送，其餘照常；伺服器端有同一道檢查（applyJournal）。
  const held = changes.filter(c => (c.collection === 'journal' || c.collection === 'privateJournal') && c.op === 'delete'
    && opJournalDayHasContent((from[c.collection] || {})[c.id]));
  if (held.length) {
    changes = changes.filter(c => !held.includes(c));
    console.error('[operating] refused to delete journal days that have content', held.map(c => c.id));
    OP_HELD_NOTE = '日誌有 ' + held.length + ' 天被判定為整天刪除，已攔下未送出，伺服器上的內容沒有變。請重新整理';
    // 只把被攔下的那幾天從基準線拿掉，其餘的差異照常往下走。
    if (OP_BASELINE) for (const c of held) if (OP_BASELINE[c.collection]) delete OP_BASELINE[c.collection][c.id];
    if (OP_STATUS === 'idle') opSetStatus('idle');
  }
  if (!changes.length) return;

  // 比對出錯的大量刪除／覆寫（第 26 輪補缺 26a 修正 1）：基準線錯了（載入不完整、集合換成過濾後的副本、
  // 舊分頁、合併後衍生欄位被重蓋）時，一次比對會出現一大片 delete 或 update。切批之後它們會全部送出去，
  // 所以比照上面「日誌整天刪除」只攔那幾列：不送、換回伺服器上的內容、一行寫原因；其他新增／修改照常切批送。
  // 明確的批次操作（復原一次貼上的多列這類，options.bulk）不攔；伺服器另有同一道數量上限。
  const bulk = !!(options && options.bulk);
  // apply() 前的快照：commit 包裝取的那一份；沒有時，before 若不是基準線本身（基準線還沒建立、或呼叫端自己在 apply 前取的）也是
  const pre = OP_PRE_APPLY || (before && before !== OP_BASELINE && before !== from ? before : null);
  const suspects = bulk ? null : opMassSuspects(changes, from, label, now, pre);
  if (suspects) changes = changes.filter(c => !suspects.rows.has(c));

  // 漂移欄位收斂（第 26 輪補缺 26g）：這次動作（apply）碰到的列，只送 apply 真正改到的欄位；
  // 同一列裡在動作之外被改的欄位（漂移）換回基準線的值再送，不跟著這次動作一起寫上伺服器。
  const narrowed = !bulk && pre && label !== '自動保存' ? opNarrowTouched(changes, from, pre, now) : null;
  if (narrowed) changes = changes.filter(c => !narrowed.drop.has(c));

  // 超量（第 26 輪補缺 26a · V09）：先前超過位元組或筆數上限就整包不送、也不推進基準線 ——
  // 之後每一次比對都含著那一包，於是之後所有保存都卡在「變更過大」，重新整理後全部不見。
  // 現在切成多批（每批都在上限內、依伺服器的套用順序、各自有 clientRef 冪等鍵）照常送；
  // 只有「單獨一列就超過上限」的那幾列拒絕：不送、換回伺服器上的內容，並說清楚是哪一筆。
  const { chunks, refused } = opChunkChanges(changes);
  const command0 = OP_QUEUE.length;
  chunks.forEach((part, i) => {
    const command = { clientRef: opRef(), op, ent, label, changes: part };
    // 沒有這句話就不帶欄位（自動保存就是這樣），伺服器存成 NULL 而不是空字串。
    const note = chunks.length > 1 ? '分 ' + chunks.length + ' 批保存之 ' + (i + 1) : '';
    if (detail || note) command.detail = [detail, note].filter(Boolean).join(' · ');
    if (bulk) command.bulk = true;
    OP_QUEUE.push(command);
  });
  // 已經排進佇列的內容就是新的基準線，否則下一次比對會把同樣的變更再送一次。
  // 從比對到這裡沒有改過 DB，所以 now 就是現況。被拒或被攔的那幾列也一起算進基準線：
  // 它們接著會被換回伺服器上的內容（opMergeRemote），不會一直卡在每一次比對裡。
  OP_BASELINE = now;
  const notes = [];
  if (suspects) {
    notes.push(suspects.note);
    console.warn('[operating] held suspicious mass changes', suspects.rows.size);
  }
  if (refused.length) {
    const kb = Math.round(Math.max(...refused.map(c => opChangeBytes(c))) / 1024);
    const what = refused.length === 1 ? '有 1 筆' : '有 ' + refused.length + ' 筆';
    notes.push(what + '單筆就超過上限（' + kb + ' KB，上限 ' + Math.round(OP_MAX_BYTES / 1024) + ' KB），沒有存進去、換回伺服器上的內容；檔案請用上傳，不要貼進欄位。其他變更照常保存');
    console.warn('[operating] refused oversized rows', refused.map(c => c.collection + ':' + c.id));
  }
  if (notes.length) {
    OP_REFUSED_NOTE = notes.join('；');
    // 排在這一次 commit 的成功提示之後：提示一次只留一則，「沒存進去」要蓋過「已新增」，不能反過來。
    if (typeof toast === 'function') {
      const msg = '沒存進去：' + esc(OP_REFUSED_NOTE);
      setTimeout(() => { try { toast(msg); } catch { /* 提示失敗不影響保存 */ } }, 0);
    }
    opSetStatus('error', OP_REFUSED_NOTE);
    // 換回伺服器上的內容：佇列裡還沒送的列保留本地（opMergeRemote 逐列合併）。
    if (OP_QUEUE.length > command0 || OP_SENDING) OP_ROLLBACK_AFTER_FLUSH = true;
    else opRollbackMerge();
  } else if (OP_QUEUE.length > command0 && label !== '自動保存' && !OP_ROLLBACK_AFTER_FLUSH && !OP_ROLLBACK_RETRY) OP_REFUSED_NOTE = '';
  // 漂移的欄位不是這次動作的一部分：沒有被攔（基準線看起來正常）時，交給之後的自動保存單獨比對、照自動保存的規則送。
  // 有被攔的話（notes），換回伺服器現況會連那幾列一起換掉、不再送：基準線維持現況，不讓合併前的收集（opCapture）把漂移欄位當成新的編輯送出。
  if (narrowed && narrowed.withheld && !notes.length) {
    // 收斂過的列：基準線記成「實際送出的那一份」，漂移的欄位仍是差異 —— 不跟著這次動作送，但也不會因此被當成已保存。
    for (const [col, id, json] of narrowed.base) if (now[col] && typeof now[col] === 'object' && !Array.isArray(now[col])) now[col][id] = json;
    opTouch();
  }
  if (flush && OP_QUEUE.length > command0) opFlush();
}

/** 與 snapshotCollections 的 stableStringify 同一個寫法（鍵排序、略過 undefined）。 */
function opStable(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return '[' + value.map(opStable).join(',') + ']';
  return '{' + Object.keys(value).filter(k => value[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + opStable(value[k])).join(',') + '}';
}

/**
 * 漂移欄位收斂（第 26 輪補缺 26g）：被這次動作碰到的列（apply 前後不同的 update），
 * 送出的 after＝基準線那一列＋apply 改到的欄位（以最上層欄位為單位）；apply 沒改、但和基準線不同的欄位換回基準線的值。
 * 只處理日誌以外的 update；新增整列照送、刪除照舊、apply 沒碰到的列（整列漂移）交給 opMassSuspects。
 * 回 null＝沒有要收斂的列；否則 { drop：收斂後與基準線相同、不必送的變更，base：[集合, id, 送出那一份的快照字串]，withheld：有欄位被留下 }。
 */
function opNarrowTouched(changes, from, pre, now) {
  const journal = c => c.collection === 'journal' || c.collection === 'privateJournal';
  const drop = new Set();
  const base = [];
  let withheld = false;
  for (const c of changes) {
    if (c.op !== 'update' || journal(c) || !c.after || typeof c.after !== 'object') continue;
    const b = opSnapRow(from, c.collection, c.id), p = opSnapRow(pre, c.collection, c.id), n = opSnapRow(now, c.collection, c.id);
    if (typeof b !== 'string' || typeof p !== 'string' || typeof n !== 'string' || p === n || b === p) continue;
    let B, P, N;
    try { B = JSON.parse(b); P = JSON.parse(p); N = JSON.parse(n); } catch { continue; }
    if (!B || !P || !N || typeof B !== 'object' || typeof P !== 'object' || typeof N !== 'object' || Array.isArray(N)) continue;
    const after = {};
    let held = false;
    for (const key of new Set([...Object.keys(N), ...Object.keys(B), ...Object.keys(P)])) {
      if (opStable(P[key]) === opStable(N[key])) {
        // apply 沒改這一欄：用基準線的值（基準線沒有這一欄就不送）
        if (opStable(B[key]) !== opStable(N[key])) held = true;
        if (B[key] !== undefined) after[key] = B[key];
      } else if (N[key] !== undefined) after[key] = N[key];
    }
    if (!held) continue;
    withheld = true;
    // 快照用哪一種序列化就記哪一種（真的快照是 stableStringify；測試替身可能是 JSON.stringify）
    const json = n === opStable(N) ? opStable(after) : JSON.stringify(after);
    c.after = after;
    if (json === b || opStable(after) === opStable(B)) drop.add(c);
    base.push([c.collection, c.id, json]);
  }
  return withheld ? { drop, base, withheld } : null;
}

/**
 * 一次比對裡看起來是「比對出錯」的那幾列（第 26 輪補缺 26a 修正 1），沒有就回 null。
 *   - 刪除（日誌以外）超過 OP_MAX_CHANGES 列：全部；
 *   - 某個集合一次刪掉一半以上、而且至少 20 列：那個集合的刪除；
 *   - 自動保存（不是使用者的一個動作）一次改了日誌以外超過 OP_MAX_CHANGES 列：那些修改；
 *   - 使用者的一個動作（commit）帶出的「漂移」（修正 2）：和基準線比有變更、但 apply() 前後一樣（apply 沒碰到）的
 *     修改／刪除超過 OP_MAX_CHANGES 列，或某集合漂移一半以上且至少 20 列：那些漂移列。apply() 裡做的大量修改
 *     （全部標已讀、批次改類別、帳本貼上）不算漂移，照常送。2026-10-07 前「合併後第一筆 commit 把所有專案比成變更」
 *     就是這一型。pre＝apply() 之前的快照（opPreApply 在 commit 裡取），沒有時（不是從 commit 來）不判斷漂移。
 */
const OP_MASS_MIN_ROWS = 20;
/** 快照裡一列的序列化值（快照是「集合 → { id: 字串 }」；容許陣列形狀的替身）。 */
function opSnapRow(snap, col, id) {
  const v = snap && snap[col];
  if (!v) return undefined;
  if (Array.isArray(v)) {
    const row = v.find(r => r && r.id === id);
    return row === undefined ? undefined : JSON.stringify(row);
  }
  return v[id];
}
function opMassSuspects(changes, from, label, now, pre) {
  const journal = c => c.collection === 'journal' || c.collection === 'privateJournal';
  const rows = new Set();
  const why = [];
  const deletes = changes.filter(c => c.op === 'delete' && !journal(c));
  if (deletes.length > OP_MAX_CHANGES) {
    deletes.forEach(c => rows.add(c));
    why.push('一次刪除 ' + deletes.length + ' 列');
  } else {
    const byCol = new Map();
    for (const c of deletes) byCol.set(c.collection, (byCol.get(c.collection) || []).concat(c));
    for (const [col, list] of byCol) {
      const size = from && from[col] && typeof from[col] === 'object' ? Object.keys(from[col]).length : 0;
      if (list.length >= OP_MASS_MIN_ROWS && list.length * 2 >= size) {
        list.forEach(c => rows.add(c));
        why.push('一次刪掉「' + col + '」' + list.length + ' 列（共 ' + size + ' 列）');
      }
    }
  }
  if (label === '自動保存') {
    const updates = changes.filter(c => c.op === 'update' && !journal(c));
    if (updates.length > OP_MAX_CHANGES) {
      updates.forEach(c => rows.add(c));
      why.push('自動保存一次改了 ' + updates.length + ' 列');
    } else {
      // 第 26 輪補缺 26g：與 commit 的漂移規則一致——某集合一次被自動保存改了一半以上、而且至少 20 列，也攔
      const byCol = new Map();
      for (const c of updates) byCol.set(c.collection, (byCol.get(c.collection) || []).concat(c));
      for (const [col, list] of byCol) {
        const size = from && from[col] && typeof from[col] === 'object' ? Object.keys(from[col]).length : 0;
        if (list.length >= OP_MASS_MIN_ROWS && list.length * 2 >= size) {
          list.forEach(c => rows.add(c));
          why.push('自動保存一次改了「' + col + '」' + list.length + ' 列（共 ' + size + ' 列）');
        }
      }
    }
  } else if (pre && now) {
    const same = (c) => opSnapRow(pre, c.collection, c.id) === opSnapRow(now, c.collection, c.id);
    const drift = changes.filter(c => (c.op === 'update' || c.op === 'delete') && !journal(c) && !rows.has(c) && same(c));
    if (drift.length > OP_MAX_CHANGES) {
      drift.forEach(c => rows.add(c));
      why.push('這次動作以外有 ' + drift.length + ' 列跟著變了');
    } else {
      const byCol = new Map();
      for (const c of drift) byCol.set(c.collection, (byCol.get(c.collection) || []).concat(c));
      for (const [col, list] of byCol) {
        const size = from && from[col] && typeof from[col] === 'object' ? Object.keys(from[col]).length : 0;
        if (list.length >= OP_MASS_MIN_ROWS && list.length * 2 >= size) {
          list.forEach(c => rows.add(c));
          why.push('這次動作以外「' + col + '」有 ' + list.length + ' 列跟著變了（共 ' + size + ' 列）');
        }
      }
    }
  }
  if (!rows.size) return null;
  return { rows, note: why.join('、') + '，看起來像資料沒有載入完整，已攔下沒有送出、換回伺服器上的內容；請重新整理後再確認' };
}

/**
 * 被拒或被攔的列換回伺服器上的內容。取不到伺服器現況（離線、伺服器錯誤）時那幾列還停在畫面上、
 * 而且已經算進基準線（不會再被比出來）——標成「未存」、稍後與恢復連線時再試，不能靜默留在畫面上。
 */
let OP_ROLLBACK_RETRY = 0;
let OP_ROLLBACK_TIMER = null;
function opRollbackMerge() {
  OP_ROLLBACK_AFTER_FLUSH = false;
  if (OP_ROLLBACK_TIMER) { clearTimeout(OP_ROLLBACK_TIMER); OP_ROLLBACK_TIMER = null; }
  return opMergeRemote({ quiet: true }).then(ok => {
    if (ok !== false) { OP_ROLLBACK_RETRY = 0; return ok; }
    OP_ROLLBACK_RETRY += 1;
    if (!/還沒換回/.test(OP_REFUSED_NOTE)) OP_REFUSED_NOTE = (OP_REFUSED_NOTE ? OP_REFUSED_NOTE + '；' : '') + '暫時連不上，畫面上那幾筆還沒換回（沒有存進去），連線後自動換回';
    opSetStatus(OP_QUEUE.length ? OP_STATUS : 'error', OP_REFUSED_NOTE);
    if (!(controller.signal && controller.signal.aborted)) {
      OP_ROLLBACK_TIMER = setTimeout(() => { OP_ROLLBACK_TIMER = null; opRollbackMerge(); }, Math.min(30000, 1000 * 2 ** Math.min(OP_ROLLBACK_RETRY, 5)));
    }
    return ok;
  });
}

/**
 * apply() 之前的快照（修正 2）：只在 commit() 執行期間有值，給 opMassSuspects 分辨「這次動作改的」與「漂移」。
 * commit() 傳進 opEnqueue 的 before 在有基準線時就是基準線本身，分不出來，所以在 apply 開始前另取一份。
 */
let OP_PRE_APPLY = null;
function opPreApply(apply) {
  return function () {
    if (OP_LIVE && OP_BASELINE) {
      try { OP_PRE_APPLY = opSnap(); } catch { OP_PRE_APPLY = null; }
    }
    return apply.apply(this, arguments);
  };
}
if (typeof commit === 'function') {
  const opBaseCommit = commit;
  commit = function (op, ent, label, apply, undo) {
    if (!OP_LIVE || typeof apply !== 'function') return opBaseCommit.apply(this, arguments);
    const outer = OP_PRE_APPLY;
    try {
      return opBaseCommit.call(this, op, ent, label, opPreApply(apply), undo);
    } finally {
      OP_PRE_APPLY = outer;
    }
  };
}

/**
 * 不出提示、不進「剛剛做的事」的小動作（第 26 輪補缺 26g：打開通知匣＝讀過）。存檔上和 commit() 一樣：
 * apply() 前取快照、apply() 改的列當成「這次動作」排進佇列（不是自動保存、不算漂移），所以一次標 250 則已讀
 * 不會被「自動保存一次改了 200 列以上」或「動作以外的漂移」攔下換回。沒開 database 時只執行 apply()。
 */
function opQuietCommit(ent, label, apply) {
  if (!OP_LIVE || !OP_BASELINE) return apply();
  const outer = OP_PRE_APPLY;
  try {
    try { OP_PRE_APPLY = opSnap(); } catch { OP_PRE_APPLY = null; }
    const out = apply();
    opSettle();
    opEnqueue('update', ent, label, OP_BASELINE);
    return out;
  } finally {
    OP_PRE_APPLY = outer;
  }
}

/** 一筆變更序列化後的長度（與伺服器收到的 JSON 同一個量法）。 */
function opChangeBytes(change) {
  try {
    return JSON.stringify(change).length;
  } catch {
    return Infinity;
  }
}

/**
 * 把一次比對出的變更切成多批：每批的 JSON 不超過 OP_MAX_BYTES、筆數不超過 OP_MAX_CHANGES，
 * 順序不變（伺服器依序套用；同一列不會被拆到兩批）。單獨一列就超過位元組上限的放進 refused。
 */
function opChunkChanges(changes) {
  // 要切成多批時先照伺服器的套用順序（APPLY_PRIORITY，穩定排序）：「新專案」在「它的階段」之前、
  // 「解除勾稽」在「刪交易」之前，不會被切到不同批而變成半套。一批就放得下時照原順序（伺服器在命令內會再排）。
  const prio = c => (typeof OP_APPLY_PRIORITY === 'object' && OP_APPLY_PRIORITY && OP_APPLY_PRIORITY[c.collection] != null ? OP_APPLY_PRIORITY[c.collection] : 20);
  const fits = changes.length <= OP_MAX_CHANGES && opChangeBytes(changes) <= OP_MAX_BYTES;
  if (!fits) changes = changes.map((c, i) => [c, i]).sort((a, b) => prio(a[0]) - prio(b[0]) || a[1] - b[1]).map(x => x[0]);
  const chunks = [];
  const refused = [];
  let cur = [];
  // JSON 陣列：外框 2 個字元，每兩筆之間一個逗號
  let bytes = 2;
  for (const change of changes) {
    const size = opChangeBytes(change);
    if (size + 2 > OP_MAX_BYTES) {
      refused.push(change);
      continue;
    }
    const extra = size + (cur.length ? 1 : 0);
    if (cur.length && (bytes + extra > OP_MAX_BYTES || cur.length >= OP_MAX_CHANGES)) {
      chunks.push(cur);
      cur = [];
      bytes = 2;
    }
    bytes += size + (cur.length ? 1 : 0);
    cur.push(change);
  }
  if (cur.length) chunks.push(cur);
  return { chunks, refused };
}

/**
 * 這一次要送的那幾筆命令：最多 OP_MAX_COMMANDS 筆，而且整個請求的大小在一筆命令的上限之內
 * （至少送一筆）。超量切成多批之後，佇列裡可能有好幾筆接近上限的命令；一次全送，請求本身
 * 會大到被伺服器或平台擋下（4xx 不會自動重送），佇列又卡住了。
 */
function opNextBatch() {
  const batch = [];
  let bytes = 0;
  // 修正 2：一個請求裡「不是復原」的刪除／修改也切在伺服器的上限內（MAX_UNFLAGGED_*_PER_REQUEST），
  // 多的留到下一個請求——離線累積 50 筆各刪 5 列這類正常的小動作不會被伺服器當成大量刪除整批拒絕。
  const maxDel = typeof OP_MAX_REQ_DELETES === 'number' ? OP_MAX_REQ_DELETES : 200;
  const maxUpd = typeof OP_MAX_REQ_UPDATES === 'number' ? OP_MAX_REQ_UPDATES : 2000;
  let dels = 0, upds = 0;
  for (const command of OP_QUEUE) {
    if (batch.length >= OP_MAX_COMMANDS) break;
    let size;
    try {
      size = JSON.stringify(command).length;
    } catch {
      size = OP_MAX_BYTES;
    }
    const d = command.undoOf ? 0 : command.changes.filter(c => c.op === 'delete').length;
    const u = command.undoOf ? 0 : command.changes.filter(c => c.op === 'update').length;
    if (batch.length && (bytes + size > OP_MAX_BYTES || dels + d > maxDel || upds + u > maxUpd)) break;
    batch.push(command);
    bytes += size;
    dels += d;
    upds += u;
  }
  return batch;
}

/**
 * 取一次伺服器目前的版本號。回傳有沒有取到 —— 取不到就不能當作「對齊過了」，
 * 否則第一批送出時帶著 0 過去，使用者看到的是衝突而不是「還沒連上」。
 */
function opSyncVersion() {
  OP_READY = fetch(OPERATING_COMMANDS_ENDPOINT, { signal: opSignal() })
    .then(res => (res.ok ? res.json() : null))
    .then(payload => {
      if (payload && typeof payload.version === 'number') {
        OP_VERSION = payload.version;
        return true;
      }
      return false;
    })
    .catch(() => false);
  return OP_READY;
}

async function opFlush() {
  if (!OP_LIVE || OP_SENDING || !OP_QUEUE.length) return;
  OP_SENDING = true;
  if (OP_RETRY_TIMER) { clearTimeout(OP_RETRY_TIMER); OP_RETRY_TIMER = null; }
  opSetStatus('sending');

  const batch = opNextBatch();
  OP_LAST_409_APPLIED = [];

  try {
    // 版本沒對齊就送出必定撞 409。等啟動那次，失敗就在這裡再取一次。
    if (OP_READY && (await OP_READY) === false) await opSyncVersion();
    const res = await fetch(OPERATING_COMMANDS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseVersion: OP_VERSION, commands: batch }),
      signal: opSignal()
    });

    if (res.status === 409) {
      const conflict = await res.json().catch(() => ({}));
      OP_LAST_409 = (conflict && conflict.code) || 'version_conflict';
      // 修正 2：journal_stale 時同一請求裡在它之前的命令已經套用了（伺服器附上 applied）。移出佇列、記下來，
      // 日誌那邊把它們的行記成已確認——否則之後在那一行中間改字，合併時會被當成另一行、多出一行舊內容。
      const appliedRefs = conflict && Array.isArray(conflict.applied) ? conflict.applied.filter(r => typeof r === 'string') : [];
      if (appliedRefs.length) {
        OP_LAST_409_APPLIED = appliedRefs;
        if (OP_SENT_DURING_MERGE) {
          for (const command of batch) if (appliedRefs.includes(command.clientRef)) for (const change of command.changes) OP_SENT_DURING_MERGE.add(change.collection + '\u0000' + change.id);
        }
        OP_QUEUE = OP_QUEUE.filter(c => !appliedRefs.includes(c.clientRef));
      }
      // 佇列刻意不清空：裡面是還沒被接受的編輯，丟掉等於替使用者放棄他剛打的字。
      //
      // 409 只代表「整個公司的版本號」前進了 —— 版本號是全公司共用一個，對方每一次
      // 日誌自動保存都會讓它前進，跟有沒有人在改同一列無關。所以每一次都是：併回
      // 伺服器現況（佇列裡的列保留本地版本），再用合併後的版本重送。
      //
      // 先前這裡重試一次就停在「有衝突，請重新整理」，而且重試次數成功前不歸零：
      // 兩人同時在寫的早上，之後每一筆都直接卡住，佇列裡的回覆與日誌只能靠重整
      // 「解開」—— 重整就是把它們丟掉。
      //
      // 409 帶回來的版本號也不能直接採用：那等於宣稱這一頁已經有那一版的資料，
      // 之後的輪詢比對版本相同、就再也不會把對方那段時間寫的東西併進來。
      // 版本號只跟著合併一起前進。
      OP_CONFLICT_RETRY += 1;
      OP_RESYNC_PENDING = true;
      opSetStatus('sending', OP_CONFLICT_RETRY > 2 ? '對方正在同時寫入，' + OP_QUEUE.length + ' 筆稍後自動重送' : '版本落後，正在重新對齊');
      return;
    }

    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      opSetStatus('error', payload.error || ('保存失敗（HTTP ' + res.status + '）'));
      // 5xx 是暫時的：佇列留著、自動重送。4xx 是請求本身的問題，重送也一樣，等下一次編輯。
      if (res.status >= 500 || res.status === 408 || res.status === 429) opScheduleRetry();
      return;
    }

    const payload = await res.json();
    OP_VERSION = payload.version;
    OP_QUEUE = OP_QUEUE.slice(batch.length);
    OP_CONFLICT_RETRY = 0;
    OP_ERROR_RETRY = 0;
    if (OP_SENT_DURING_MERGE) {
      for (const command of batch) {
        for (const change of command.changes) OP_SENT_DURING_MERGE.add(change.collection + '\u0000' + change.id);
      }
    }

    if (payload.rejected && payload.rejected.length) {
      const first = payload.rejected[0];
      // 被拒的列已經算進基準線，不拿出來就再也比不出差異、永遠不會重送。
      // 暫時性的失敗（apply_failed）把那些列從基準線拿掉，下一次自動保存會連同其他編輯一起重送；
      // 月結、權限這類重送也不會過的，維持原樣，只顯示原因。
      const retryable = new Set(payload.rejected.filter(r => r.code === 'apply_failed').map(r => r.clientRef));
      if (retryable.size && OP_BASELINE) {
        for (const command of batch) {
          if (!retryable.has(command.clientRef)) continue;
          for (const change of command.changes) {
            const col = OP_BASELINE[change.collection];
            if (col && typeof col === 'object') delete col[change.id];
          }
        }
      }
      // 權限、月結這類重送也不會過的拒絕：畫面上那幾列還是使用者改過的樣子，看起來像存好了。
      // 送完之後併回伺服器現況（佇列裡還沒送的列保留本地），把它們換回去。
      // 同一批裡有可以重送的就先不換：合併會把那幾列也蓋回去，等於替使用者放棄重送。
      OP_ROLLBACK_PENDING = !retryable.size;
      opSetStatus('error', (first.message || '部分變更未被接受') + (OP_ROLLBACK_PENDING ? '　已還原成伺服器上的內容。' : ''));
      return;
    }

    opSetStatus(OP_QUEUE.length ? 'sending' : 'idle');
  } catch (err) {
    // 斷線或逾時不丟掉佇列：clientRef 是冪等鍵，重送不會產生第二列。
    opSetStatus('error', '連線中斷，稍後自動重試');
    console.warn('[operating] command flush failed', err);
    opScheduleRetry();
  } finally {
    OP_SENDING = false;
    if (OP_RESYNC_PENDING) {
      OP_RESYNC_PENDING = false;
      // 合併會動到 DB 與基準線，所以要等這一輪的 OP_SENDING 放掉之後才跑。
      // 第一次立刻重來；之後逐步拉長（最多 15 秒），對方停筆的空檔就送得進去。
      const wait = OP_CONFLICT_RETRY <= 1 ? 0 : Math.min(15000, 500 * 2 ** (OP_CONFLICT_RETRY - 2));
      if (wait) setTimeout(opResyncAndFlush, wait);
      else opResyncAndFlush();
    } else if (OP_ROLLBACK_AFTER_FLUSH && !OP_QUEUE.length) {
      OP_ROLLBACK_PENDING = false;
      opRollbackMerge();
    } else if (OP_ROLLBACK_PENDING) {
      OP_ROLLBACK_PENDING = false;
      opMergeRemote({ quiet: true });
    } else if (OP_QUEUE.length && OP_STATUS !== 'conflict' && OP_STATUS !== 'error') opFlush();
  }
}

/** 撞到版本衝突之後的復原：併回伺服器現況，再用修正後的版本重送佇列。 */
async function opResyncAndFlush() {
  if (controller.signal && controller.signal.aborted) return;
  const ok = await opMergeRemote({ quiet: true });
  if (ok === false) {
    // 取不到伺服器現況就重送，只會再撞一次 409；顯示出來並稍後再試，不要安靜地無限循環。
    opSetStatus('error', '暫時取不到最新資料，稍後自動重試');
    opScheduleRetry();
    return;
  }
  if (OP_QUEUE.length) opFlush();
}

function opSetStatus(status, note) {
  if (status === 'idle' && (OP_HELD_NOTE || OP_REFUSED_NOTE)) {
    status = 'error';
    note = OP_HELD_NOTE || OP_REFUSED_NOTE;
  }
  OP_STATUS = status;
  OP_STATUS_NOTE = note || '';
  opPaintStatus();
}

/**
 * 保存狀態要看得見，否則「沒存到」只能等下次重整才發現。
 *
 * 徽章由這裡自己建立而不是改原型的 shell：shell 是凍結的生成物，
 * 為了一個狀態指示去加一條 source patch 不划算，而且那條 patch 會在原型更新時斷掉。
 */
function opStatusBadge() {
  let el = root.querySelector('#opSaveState');
  if (el) return el;

  el = doc.createElement('div');
  el.id = 'opSaveState';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.style.cssText = [
    'position:absolute', 'right:14px', 'bottom:14px', 'z-index:60',
    'display:none', 'align-items:center', 'gap:6px',
    'padding:6px 10px', 'border-radius:8px',
    'font-size:12px', 'line-height:1.4',
    'border:1px solid var(--line, #2a313b)',
    'background:var(--surface-2, #161a20)',
    'color:var(--text-2, #99a2af)',
    'box-shadow:0 2px 8px rgba(0,0,0,.25)'
  ].join(';');
  root.appendChild(el);
  return el;
}

function opPaintStatus() {
  if (!OP_LIVE) return;
  const el = opStatusBadge();

  const text = {
    idle: '已保存',
    sending: '保存中…',
    error: '未保存',
    conflict: '有衝突',
    stale: '有新變更'
  }[OP_STATUS] || '';

  el.textContent = OP_STATUS_NOTE ? text + '：' + OP_STATUS_NOTE : text;
  el.dataset.state = OP_STATUS;
  el.style.color =
    OP_STATUS === 'error' ? 'var(--st-crit, #d03b3b)' :
    OP_STATUS === 'conflict' || OP_STATUS === 'stale' ? 'var(--st-warn, #fab219)' :
    'var(--text-2, #99a2af)';
  el.style.display = OP_STATUS === 'idle' && !OP_QUEUE.length ? 'none' : 'inline-flex';
}

/**
 * 另一個席位改了東西時，這一頁不會自己知道。
 *
 * 完整的 refetch-and-merge 還沒做（會動到整個 store 的替換與未送出內容的保護），
 * 所以先做到「看得出來」：回到這個分頁時比對伺服器版本，落後就提示。
 * 這比靜靜地讓兩份資料分岔好，也比自動覆蓋安全。
 */
/** 即時輪詢間隔。兩人制、只比版本號，15 秒的成本很低，又短到「對方剛寫的結論」不必等。 */
const OP_LIVE_POLL_MS = 15000;

async function opCheckRemoteVersion() {
  if (!OP_LIVE || OP_SENDING) return;
  try {
    const res = await fetch(OPERATING_COMMANDS_ENDPOINT, { signal: opSignal() });
    if (!res.ok) return;
    const payload = await res.json();
    if (typeof payload.version === 'number' && payload.version > OP_VERSION) {
      await opMergeRemote();
    }
  } catch {
    /* 離線時不打擾；下一次回到分頁再看 */
  }
}

/**
 * 同一天兩份日誌的聯集（就地改本地那一份，編輯器手上的參照不變）。
 *
 * - 本地有的區塊：保留本地版本（同一個區塊兩邊都改了，以正在打字的這一邊為準）
 * - 只在伺服器有的區塊：插在它在伺服器上的前一個區塊之後；前面沒有共同的區塊就放最前面
 * - 伺服器刪掉、本地還在的區塊：留著 —— 多一行可以再刪，少一段字找不回來
 */
function opUnionJournalDay(local, remote) {
  if (!local || !remote || !Array.isArray(local.blocks) || !Array.isArray(remote.blocks)) return local;
  const have = new Set(local.blocks.map(b => b && b.id).filter(Boolean));
  let prevId = null;
  for (const block of remote.blocks) {
    const id = block && block.id;
    if (!id) continue;
    if (!have.has(id)) {
      const at = prevId ? local.blocks.findIndex(b => b && b.id === prevId) + 1 : 0;
      local.blocks.splice(at, 0, block);
      have.add(id);
    }
    prevId = id;
  }
  return local;
}

/**
 * 伺服器讀回來的工作、專案、交易…沒有 author，畫面靠它判斷能不能編輯（editable()）。
 * 載入時 extensions.source.js 用「負責人，沒有就 yz」補上；合併換進來的列要用同一條。
 * 交給 opSettle() 的 stampAuthors() 會把每一列都蓋成目前的人 —— 成員於是對每一列
 * 都看得到編輯入口，送出去才被伺服器擋下（SSOT-10）。
 */
const OP_AUTHOR_FROM_OWNER = ['issues', 'projects', 'events', 'txns', 'threads', 'decisions'];
function opSeedAuthor(collection, row) {
  if (row && typeof row === 'object' && !row.author && OP_AUTHOR_FROM_OWNER.includes(collection)) row.author = row.owner || 'yz';
  return row;
}

/** 佇列裡還沒被接受的列：合併時這些一律以本地為準。 */
function opPendingKeys() {
  const pending = new Set();
  for (const command of OP_QUEUE) {
    for (const change of command.changes) pending.add(change.collection + '\u0000' + change.id);
  }
  return pending;
}

/**
 * 逐列合併，而不是整份替換。
 *
 * 整份替換會把「已經打了但還沒送出」的編輯連同舊資料一起蓋掉 —— 那是使用者
 * 最無法接受的一種資料遺失，因為他明明看著畫面上有。所以：佇列裡有的那幾列
 * 保留本地版本，其餘採用伺服器版本。粒度是列，不是集合，也不是整個 store。
 */
let OP_MERGE_PROMISE = null;

/* ------------------------------------------------------------------
   輸入法組字中不併回遠端（第 26 輪補缺 26a · V05）

   合併會改寫記憶體裡的列、接著各模組會重畫（工作台、抽屜、日誌卡片）。組字（compositionstart～
   compositionend）中途被重畫，焦點會掉出輸入格，注音／拼音組好的字就沒有寫進去 —— 間歇性的資料遺失。
   所以組字中任何來源的合併（輪詢、回到分頁、撞版本後的重送、被拒後的換回）一律延到組字結束之後再做，
   呼叫的人拿到的 promise 也等到那時才完成；佇列照常保留、不會被丟掉。
   安全網：焦點已經不在輸入格、或延後超過 OP_IME_MAX_MS（輸入法卡住沒有送出 compositionend），就照常合併，
   不讓保存永遠卡住。
   ------------------------------------------------------------------ */
let OP_IME = false;
const OP_IME_MAX_MS = 60000;
/** 正在等組字結束的那一次合併：{ promise, resolve, quiet, since } */
let OP_MERGE_WAIT = null;

function opImeHold(since) {
  if (!OP_IME && !opComposing()) return false;
  if (since && Date.now() - since > OP_IME_MAX_MS) return false;
  const a = typeof shadow !== 'undefined' && shadow ? shadow.activeElement : null;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName || ''))) return true;
  // 焦點已經離開輸入格：組字一定結束了（有些情況瀏覽器不送 compositionend）
  OP_IME = false;
  return false;
}

function opMergeAfterIme(options) {
  if (!OP_MERGE_WAIT) {
    let resolve;
    const promise = new Promise(r => (resolve = r));
    OP_MERGE_WAIT = { promise, resolve, quiet: true, since: Date.now() };
    const tick = () => {
      if (!OP_MERGE_WAIT) return;
      if (controller.signal && controller.signal.aborted) return;
      if (opImeHold(OP_MERGE_WAIT.since)) setTimeout(tick, 500);
      else opImeRelease();
    };
    setTimeout(tick, 500);
  }
  // 等的期間有任何一個呼叫要顯示狀態，補做的那一次就顯示
  if (!(options && options.quiet)) OP_MERGE_WAIT.quiet = false;
  return OP_MERGE_WAIT.promise;
}

/** 組字結束（或安全網到期）：補做那一次合併。排在 compositionend 的其他處理之後（字先寫回資料）。 */
function opImeRelease() {
  const wait = OP_MERGE_WAIT;
  if (!wait || opImeHold(wait.since)) return;
  OP_MERGE_WAIT = null;
  opMergeRemote({ quiet: wait.quiet }).then(wait.resolve, () => wait.resolve(false));
}

/** 同一時間只跑一次合併；輪詢、回到分頁、撞版本可能同時想要合併。 */
function opMergeRemote(options) {
  if (OP_MERGE_PROMISE) return OP_MERGE_PROMISE;
  if (OP_MERGE_WAIT || opImeHold()) return opMergeAfterIme(options);
  OP_MERGING = true;
  OP_SENT_DURING_MERGE = new Set();
  OP_MERGE_PROMISE = opMergeRemoteOnce(options).finally(() => {
    OP_MERGING = false;
    OP_SENT_DURING_MERGE = null;
    OP_MERGE_PROMISE = null;
  });
  return OP_MERGE_PROMISE;
}

async function opMergeRemoteOnce(options) {
  // 重送前的那次合併不畫狀態：這一刻「有未送出的列」是正常的中間狀態，
  // 畫成衝突會讓使用者看到一個下一秒就會消失的警告。
  const quiet = !!(options && options.quiet);
  let payload;
  try {
    const res = await fetch('/api/company/operating/store', { signal: opSignal() });
    if (!res.ok) return false;
    payload = await res.json();
  } catch {
    return false;
  }
  if (!payload || !payload.store) return false;
  if (controller.signal && controller.signal.aborted) return;

  // 「哪些列以本地為準」要在 store 回來之後才算，不是發出請求之前：
  // store 是一次較慢的請求，這段時間裡使用者可能又打了字、送出了回覆。先前在請求之前
  // 就算好，路上送出的回覆會被這份較舊的快照整列換掉 —— 伺服器其實有存，畫面上卻
  // 消失，要重新整理才回來；路上打的字則是真的不見。
  opCapture();
  const pending = opPendingKeys();
  const sentMeanwhile = OP_SENT_DURING_MERGE ? new Set(OP_SENT_DURING_MERGE) : new Set();
  for (const key of sentMeanwhile) pending.add(key);

  let merged = 0;
  let kept = 0;
  /** 合併時補進了別處段落的日誌天：佇列裡那一天的待送內容要換成合併後的，否則重送會把它們蓋掉。 */
  const unioned = [];

  for (const [collection, incoming] of Object.entries(payload.store)) {
    if (!OP_WRITE_ENABLED.includes(collection)) continue;

    if (Array.isArray(incoming)) {
      const local = Array.isArray(opRead(collection)) ? opRead(collection) : [];
      const localById = new Map();
      for (const row of local) {
        const id = identifyRow(collection, row);
        if (id) localById.set(id, row);
      }
      const next = [];
      for (const row of incoming) {
        const id = identifyRow(collection, row);
        const key = collection + '\u0000' + id;
        if (id && pending.has(key)) { next.push(localById.get(id) ?? opSeedAuthor(collection, row)); kept += 1; }
        else { next.push(opSeedAuthor(collection, row)); merged += 1; }
      }
      // 伺服器沒有、但本地還沒送出的列要留著，否則它會在眼前消失。
      for (const [id, row] of localById) {
        const key = collection + '\u0000' + id;
        if (pending.has(key) && !incoming.some(r => identifyRow(collection, r) === id)) {
          next.push(row); kept += 1;
        }
      }
      opWrite(collection, next);
      continue;
    }

    if (incoming && typeof incoming === 'object') {
      const own = opRead(collection);
      const local = own && typeof own === 'object' ? own : {};
      const next = {};
      for (const [key, row] of Object.entries(incoming)) {
        const pendingKey = collection + '\u0000' + key;
        if (pending.has(pendingKey) && local[key] !== undefined) {
          // 日誌是一整天一列：本地還沒送出時，整列以本地為準會把另一個分頁／裝置同一天寫的段落蓋掉。
          // 改成把伺服器上本地沒有的區塊補進來（依 id），本地的編輯仍然優先。
          if (collection === 'journal' || collection === 'privateJournal') {
            const before = JSON.stringify(local[key].blocks || []);
            opUnionJournalDay(local[key], row);
            if (JSON.stringify(local[key].blocks || []) !== before) unioned.push([collection, key]);
          }
          next[key] = local[key]; kept += 1;
        }
        else { next[key] = row; merged += 1; }
      }
      for (const [key, row] of Object.entries(local)) {
        if (pending.has(collection + '\u0000' + key) && next[key] === undefined) { next[key] = row; kept += 1; }
      }
      opWrite(collection, next);
    }
  }

  // 路上有送出成功的話，本地版本號已經比這份快照新；不能倒退，否則下一次送出必撞 409。
  if (typeof payload.version === 'number') OP_VERSION = Math.max(OP_VERSION, payload.version);
  // 剛換進來的列是伺服器的原樣，沒有衍生欄位；先補齊再當基準線（見 opSettle）。
  opSettle();
  OP_BASELINE = opSnap();
  for (const [collection, key] of unioned) {
    // 快照的值是 stableStringify 過的字串
    const fresh = OP_BASELINE[collection] && OP_BASELINE[collection][key];
    if (typeof fresh !== 'string') continue;
    for (const command of OP_QUEUE) {
      for (const change of command.changes) {
        if (change.collection === collection && change.id === key && change.op !== 'delete') change.after = JSON.parse(fresh);
      }
    }
  }
  if (opComposing()) OP_RENDER_DEFERRED = true;
  else opRenderKeepingFocus();

  // 路上送出的那幾列保留了本地版本；伺服器那一頭是合併後的（例如對方同時的回覆），
  // 快照裡沒有。再取一次，讓對方那一份也進來。
  if (sentMeanwhile.size && !(options && options.followUp)) {
    setTimeout(() => opMergeRemote({ quiet: true, followUp: true }), 0);
  }

  // 保留下來的列只是還沒送出的編輯（包括 opCapture 剛收進來的打字），接著就送；
  // 不是衝突，不必叫人重新整理。安靜的合併也要送 —— 否則收進佇列的字停在那裡，
  // 而輪詢看到佇列非空就一直跳過，等於又卡住。
  if (!quiet) opSetStatus(OP_QUEUE.length ? 'sending' : 'idle', merged ? '已同步其他裝置的更新' : '');
  if (OP_QUEUE.length) opFlush();
}

// 先取一次伺服器版本，否則第一次送出就會撞 409（本地從 0 起算，伺服器不一定）。
// 取不到就維持 0：那樣第一次送出會收到 409 並顯示衝突，比靜默覆寫安全。
if (OP_LIVE) {
  opSettle();
  OP_BASELINE = opSnapshot();
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') opCheckRemoteVersion();
    // 切到別的 App／分頁時立刻存，不等 1.5 秒：手機上切走之後頁面可能被凍結，
    // 等到回來時那段打字還沒排進佇列。
    else if (OP_BASELINE) {
      opCapture();
      opFlush();
    }
  }, { signal: controller.signal });
  if (typeof initialState.storeVersion === 'number') {
    // 這一頁的資料對應的是讀取前的那個版本；之後若伺服器更新了，立刻合併。
    OP_VERSION = initialState.storeVersion;
    OP_READY = Promise.resolve(true);
    opCheckRemoteVersion();
  } else opSyncVersion();
  // 上一頁關掉時用 keepalive 送出的最後一段字，可能比這一頁的初始資料晚一步落地。
  // 載入後再對一次版本，把它併進來，免得這一頁接著打字時整天的那一列蓋掉它。
  if (controller.signal) {
    const opLateCheck = setTimeout(() => { if (!OP_SENDING && !OP_QUEUE.length) opCheckRemoteVersion(); }, 2500);
    controller.signal.addEventListener('abort', () => clearTimeout(opLateCheck));
  }

  // 組字開始／結束（任何輸入格：日誌書寫區、回覆框、議題討論、搜尋…）。捕獲階段先記，
  // 結束時延到這一輪事件處理完（docComposeEnd 先把組好的字寫回資料）才補做延後的合併。
  if (typeof root.addEventListener === 'function') {
    root.addEventListener('compositionstart', () => { OP_IME = true; }, { capture: true, signal: controller.signal });
    root.addEventListener('compositionend', () => {
      OP_IME = false;
      if (OP_MERGE_WAIT) setTimeout(opImeRelease, 0);
    }, { capture: true, signal: controller.signal });
  }

  const opWin = doc.defaultView && typeof doc.defaultView.addEventListener === 'function' ? doc.defaultView : null;
  if (opWin) {
  // 關分頁、重新整理、手機把背景分頁收掉：一般的 fetch 會被取消，最後那一段字就沒了。
  // 收一次畫面上的字，用 keepalive 送出（每次上限約 64 KB，所以一筆一筆送）。
  // clientRef 是冪等鍵：正在路上的那一批再送一次也不會重複。
  opWin.addEventListener('pagehide', () => {
    if (!OP_BASELINE) return;
    try { if (typeof syncAll === 'function') syncAll(); saveJournalDraft(); } catch {}
    opEnqueue('update', '日誌', '自動保存', OP_BASELINE, undefined, { flush: false });
    let budget = 60000;
    for (const command of OP_QUEUE) {
      const body = JSON.stringify({ baseVersion: OP_VERSION, commands: [command] });
      if (body.length > budget) break;
      budget -= body.length;
      try { fetch(OPERATING_COMMANDS_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }); } catch {}
    }
  }, { signal: controller.signal });
  // 一般情況交給上面的 keepalive；只有已經送不出去（離線、伺服器錯誤）時才問一聲，避免手滑關掉。
  opWin.addEventListener('beforeunload', event => {
    if (OP_STATUS !== 'error' || !OP_QUEUE.length) return;
    event.preventDefault();
    event.returnValue = '';
  }, { signal: controller.signal });
  opWin.addEventListener('online', () => {
    if (OP_QUEUE.length) opFlush();
    // 被拒／被攔的列還沒換回（上一次取不到伺服器現況）：連線一回來就換回
    else if (OP_ROLLBACK_RETRY || OP_ROLLBACK_AFTER_FLUSH) opRollbackMerge();
  }, { signal: controller.signal });
  }

  /* 即時：分頁開著的時候也要看得到另一個席位的變更（議題狀態、結論提案、通知徽章）。
   * 只比對版本號，落後才合併；合併本身是逐列、保留未送出的編輯（opMergeRemote）。
   * 正在輸入、組字、或佇列裡還有沒送出的東西時跳過這一輪 —— render() 會重畫書寫區，
   * 打到一半的字與游標不能被輪詢打斷。 */
  // 只在有生命週期（abort signal）可以收掉計時器的環境啟動，卸載時一起清掉。
  if (controller.signal) {
    const opLiveTimer = setInterval(async () => {
      if (doc.visibilityState !== 'visible' || OP_SENDING || OP_QUEUE.length) return;
      const a = shadow.activeElement;
      if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
      const before = OP_VERSION;
      await opCheckRemoteVersion();
      if (OP_VERSION !== before && typeof agLiveRepaint === 'function') agLiveRepaint();
    }, OP_LIVE_POLL_MS);
    controller.signal.addEventListener('abort', () => clearInterval(opLiveTimer));
  }
}

/* ==================================================================
   稽核軌跡抽屜的資料來源

   原型的抽屜讀 DB.audit —— commit() 順手塞進記憶體的一個陣列。那在示例模式夠用，
   在正式模式是錯的：重新整理就清空、看不到另一個席位做了什麼、上限 400 筆，
   而抽屜自己寫著「不可刪除」。伺服器其實每一筆命令都有留（operating_command_logs），
   只是沒有人讀。database 模式下抽屜改讀那一份；示例模式維持原樣，並且照實說它不持久。

   開抽屜才取、每次開都重取：稽核要看的是「現在伺服器上有什麼」，不是這一頁記得什麼。
   ================================================================== */

const OP_AUDIT_ENDPOINT = '/api/company/operating/audit';
/** idle | loading | ready | error */
let OP_AUDIT = { state: 'idle', rows: [], total: 0, autosaveTotal: 0, nextBefore: null, autosave: false, note: '' };
let OP_AUDIT_SEQ = 0;

function opAuditOpen() {
  const top = S.stack[S.stack.length - 1];
  return !!top && top.type === 'audit' && root.querySelector('#drawer.on');
}

async function opAuditLoad(more) {
  if (!OP_LIVE) return;
  const seq = ++OP_AUDIT_SEQ;
  const before = more ? OP_AUDIT.nextBefore : null;
  OP_AUDIT = more
    ? { ...OP_AUDIT, state: 'loading', note: '' }
    : { ...OP_AUDIT, state: 'loading', rows: [], nextBefore: null, note: '' };
  if (opAuditOpen()) paintDrawer();

  let next;
  try {
    const query = [];
    if (OP_AUDIT.autosave) query.push('autosave=1');
    if (before) query.push('before=' + encodeURIComponent(before));
    const res = await fetch(OP_AUDIT_ENDPOINT + (query.length ? '?' + query.join('&') : ''));
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || ('讀取失敗（HTTP ' + res.status + '）'));
    next = {
      ...OP_AUDIT,
      state: 'ready',
      rows: more ? OP_AUDIT.rows.concat(payload.rows || []) : (payload.rows || []),
      total: payload.total || 0,
      autosaveTotal: payload.autosaveTotal || 0,
      nextBefore: payload.nextBefore || null,
      note: ''
    };
  } catch (err) {
    next = { ...OP_AUDIT, state: 'error', note: (err && err.message) || '讀取失敗' };
  }
  // 連按「顯示自動保存」時，較早的那一次回來得比較晚 —— 只認最後發出的那一次。
  if (seq !== OP_AUDIT_SEQ) return;
  OP_AUDIT = next;
  if (opAuditOpen()) paintDrawer();
}

/** 失敗的是「載入更早的」就接著往下取；失敗的是第一頁就從頭來。 */
function opAuditRetry() {
  opAuditLoad(OP_AUDIT.rows.length > 0 && !!OP_AUDIT.nextBefore);
}

function opAuditToggleAutosave() {
  OP_AUDIT.autosave = !OP_AUDIT.autosave;
  opAuditLoad(false);
}

/** 伺服器給的是 UTC；稽核要對得上使用者記得的時刻，所以顯示成這台裝置的當地時間。 */
function opAuditStamp(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = n => String(n).padStart(2, '0');
  return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

const OP_AUDIT_VERB = { create: '新增', update: '更新', delete: '刪除' };

function opAuditRowHtml(x) {
  // 2026-10-07 之前的列沒有「改了什麼」，退回動作本身，不留一行空白也不編內容。
  const what = x.detail || (OP_AUDIT_VERB[x.op] || x.op);
  return `<div class="aud"><span class="who">${esc(x.actor ? person(x.actor) : '—')}</span>
    <div class="bd"><div>${esc(x.entity)}　<b style="color:var(--text)">${esc(x.label)}</b></div>
      <div class="df"><span class="n">${esc(what)}</span></div></div>
    <span class="ts">${esc(opAuditStamp(x.at))}</span></div>`;
}

const opAuditPrototypeDrawer = DRAWERS.audit;
DRAWERS.audit = () => {
  if (!OP_LIVE) {
    // 示例模式：內容照舊，但不再宣稱它是不可刪除的紀錄。
    const base = opAuditPrototypeDrawer();
    return {
      ...base,
      sub: `${DB.audit.length} 筆 · 僅本頁`,
      foot: `<div class="note" style="padding:0 2px">這是介面示例：稽核紀錄只存在這次瀏覽的記憶體裡，<b>重新整理就會清空</b>。正式模式下每一筆變更都會留在伺服器，不能清空。</div>`
    };
  }

  const a = OP_AUDIT;
  const loading = a.state === 'loading';
  const failed = a.state === 'error'
    ? `<div class="empty">${esc(a.note)}　<button class="btn sm" onclick="opAuditRetry()">重試</button></div>`
    : '';
  const more = a.nextBefore
    ? `<div style="padding:12px 14px;text-align:center"><button class="btn sm" ${loading ? 'disabled' : ''} onclick="opAuditLoad(true)">${loading ? '讀取中…' : '載入更早的紀錄'}</button></div>`
    : '';
  const list = a.rows.length
    ? a.rows.map(opAuditRowHtml).join('') + (failed || more)
    : failed || (a.state === 'ready' ? '<div class="empty">尚無稽核紀錄</div>' : '<div class="empty">讀取中…</div>');
  const autosave = a.autosaveTotal
    ? `<div style="padding:10px 14px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:8px;color:var(--text-3);font-size:12px">
        <span>${a.autosave ? '含' : '另有'} ${a.autosaveTotal} 筆日誌自動保存</span>
        <button class="btn sm" style="margin-left:auto" onclick="opAuditToggleAutosave()">${a.autosave ? '收起自動保存' : '顯示自動保存'}</button></div>`
    : '';

  return {
    crumb: '稽核',
    title: '稽核軌跡',
    sub: a.state === 'ready' || a.rows.length ? `${a.total} 筆 · 不可刪除` : '不可刪除',
    body: `<div style="margin:-14px -14px 0">${autosave}${list}</div>`,
    foot: `<div class="note" style="padding:0 2px">稽核軌跡與「資料流」不同：資料流說明<b>這次操作串到哪裡</b>，稽核記錄<b>誰在何時改了什麼</b>，存在伺服器上，重新整理、換裝置都在，而且不能清空。契約 §9.6 的獎金明細一旦有爭議，需要的是這一份。<br>「改了什麼」那一行自 2026-10-07 起才有留；更早的紀錄只有動作與對象。</div>`
  };
};

const opAuditPrototypeOpen = openAudit;
openAudit = function () {
  opAuditPrototypeOpen();
  // 沒有權限時原型已經擋下並提示；有權限才去取。每次開都重取。
  if (OP_LIVE && can('audit')) opAuditLoad(false);
};
