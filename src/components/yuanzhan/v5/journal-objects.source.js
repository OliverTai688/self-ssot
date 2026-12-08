/* ==================================================================
   日誌 › 今天：物件、留言與回覆（新版介面第 7 輪 · docx J-04～J-09）

   黃金原則：畫布只放日誌，物件細節在右側；建立物件不開大視窗；畫布永遠在、游標不跳。

   J-04 行內留言與回覆追蹤
        ① 行內對話串掛在那一行下面（左側細線、作者、時間、內文、回覆此行、刪自己的）。
        ② 對方問我的請求：回覆框直接長在「對方那一行」下面（主按鈕「回覆並結案」、次要「只回覆」、
           文字鈕「收到，晚點處理」）；不再在我畫布底部重複一張。看不到那一行時（專注、那一行不在
           今天）才退回原本的卡片。
        ③ 決策卡：A／B 直接點。
        ④ 右側「回覆」分頁：逾期、待我回覆、等對方、今日議題、今天別人在我的行留言，一列一件、動作在列上。
        ⑤ 整頁留言：分頁底部一行輸入（兩人都看得到），補回畫面入口。
   J-05 行內觸發選單：# 選單分組（物件 → 文件模板 → 格式），右邊預覽「家在哪、按 Enter 會怎樣、
        會帶進表單的值、成員限制」；觸發字在那一行上標出來（瀏覽器支援 CSS Highlight 時）。
   J-06 召喚建立表單：不再置中變暗。那一行先變「交易 · 建立中 · 右側填表」，右側「檢查器」分頁
        開新建表單（新建 · 從 9/12 L12 召喚）；⌘Enter 建立、Esc 取消並回到原本那一行；
        成員的歸屬專案只列參與的；交易多一個日期欄。建立仍走原本的 commit。
   J-07 物件檢查器：點畫布裡的物件，右側「檢查器」分頁就是原本的抽屜（不變暗、不遮畫布），
        狀態膠囊點一下就地改；hover 物件看摘要卡，Space 開檢查器；返回箭頭走原本的堆疊。
   J-08 文件物件的專屬畫布：Standup、1:1、會議紀錄…的獨立頁面改成「中間畫布切換」，麵包屑
        「回到日誌 L1」；右側檢查器放作者、更新、同步、完成章、嵌在哪一行、段落留言與
        「完成並回到日誌、複製全文、刪除物件」。段落裡 ⌘Z 只還原那一段（JRN-13）。
   J-09 貼紙：右側「正在做的事」兩人合併、標頭像與「從 9/10 帶來 · 第 3 天」；「完成的小事」
        時間排序、可收合。

   做法：抽屜與表單視窗本身不搬家（原本幾十處程式認得 #drBody、#fmBody），只是在日誌裡把它們
   「停靠」到右側面板的檢查器格子（或中間畫布）上 —— 位置跟著格子走，所有既有的動作、權限、
   commit 全部沿用。手機寬度（≤ 760）照舊用抽屜與視窗。
   ================================================================== */

const JO = {
  /** 召喚中的那一行：{ ty, bid, day, line, who } */
  pending: null,
  canceling: false,
  /** 檢查器從哪一行打開：Esc 回到這一行 */
  origin: null,
  /** 檢查器打開前右側在哪個分頁 */
  prevSide: 'today',
  /** 最近一次在畫布上點或按的那一行 */
  last: null,
  /** Esc 這一次按在哪裡（停靠的檢查器只被「在檢查器裡」的 Esc 關掉） */
  esc: null,
  /** hover 中的物件膠囊 */
  hover: null,
  hoverTimer: 0,
  doneOpen: true,
  defer: '',
  /** 文件物件段落的復原堆疊（JRN-13）：key＝docId:段落 */
  secUndo: new Map()
};

/* ------------------------------------------------------------------ */
/* 共用                                                                 */
/* ------------------------------------------------------------------ */
function joOn() { return S.wb === 'journal' && S.tab === 0 && space === 'team'; }
/** 手機寬度：右側面板疊到畫布下面，停靠沒有意義，照舊用抽屜與視窗。jsdom 沒有 matchMedia，視為桌面。 */
function joPhone() {
  const w = doc.defaultView;
  return !!(w && typeof w.matchMedia === 'function' && w.matchMedia('(max-width: 760px)').matches);
}
function joDockable() { return joOn() && !joPhone(); }
function joLineOf(who, day, bid) {
  // 26i #11：跟畫布行號同一個算法（jdLineMap）
  return jdLineOf(journals.team[who]?.[day]?.blocks || [], bid);
}
function joWhere(o) {
  if (!o) return '';
  return jcShort(o.who) + ' ' + jdMD(o.day) + (o.line ? ' L' + o.line : '');
}
function joLineFromEl(el) {
  if (!el) return null;
  const peer = el.closest('#jcPeer');
  const bid = el.getAttribute('data-id') || el.getAttribute('data-jc-bid') || '';
  if (!bid) return null;
  const who = peer ? peer.getAttribute('data-author') || jcPeer() : DB.me;
  return { who, day: S.jday, bid, line: joLineOf(who, S.jday, bid) };
}
function joRecentLine() {
  const l = JO.last;
  return l && Date.now() - l.at < 2000 && l.el.isConnected ? joLineFromEl(l.el) : null;
}
/** 回到某一行：自己的文字行放游標到行尾；其他（物件卡、對方的行）捲過去閃一下。 */
function joReturn(o) {
  if (!o || !joOn()) return;
  if (o.day !== S.jday) return;
  const q = CSS.escape(o.bid);
  if (o.who === DB.me) {
    const tx = root.querySelector(`#doc .eb[data-id="${q}"] .eb-tx`) || root.querySelector(`.eb[data-id="${q}"] .eb-tx`);
    if (tx) {
      try { setCaret(tx, (tx.innerText || tx.textContent || '').length); } catch { tx.focus(); }
      S.curBlock = o.bid;
      return;
    }
  }
  const el = root.querySelector(`#doc .eb[data-id="${q}"], #jcPeer [data-jc-bid="${q}"]`);
  if (el) { el.scrollIntoView?.({ block: 'nearest' }); el.classList.add('rq-flash'); }
}

/* 記下最近在畫布上點或按的那一行：檢查器、表單從哪一行打開，Esc 就回到哪一行。 */
function joNote(e) {
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  const el = t && t.closest ? t.closest('.jd-canvas .eb[data-id], .jd-canvas [data-jc-bid]') : null;
  if (el) JO.last = { el, at: Date.now() };
  else if (t && t.closest && !t.closest('#drawer, #formModalWrap, #summon, #jdPop')) JO.last = null;
}
root.addEventListener('mousedown', joNote, { capture: true, signal: controller.signal });
/* 第 26 輪 V02：記下自己日誌上游標最後停的那一行（文件頁 Esc 回來時把游標放回去） */
root.addEventListener('focusin', e => {
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  const tx = t && t.closest ? t.closest('#doc .eb[data-id] .eb-tx') : null;
  if (tx && !(t.closest && t.closest('#jcPeer'))) JO.caretLine = joLineFromEl(tx.closest('.eb[data-id]'));
}, { capture: true, signal: controller.signal });
root.addEventListener('click', joNote, { capture: true, signal: controller.signal });
root.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') joNote(e); }, { capture: true, signal: controller.signal });

/* ------------------------------------------------------------------ */
/* 停靠：抽屜與表單視窗貼到右側「檢查器」格子（文件頁貼到中間畫布）        */
/* ------------------------------------------------------------------ */
function joDrawerTop() { return S.stack[S.stack.length - 1] || null; }
function joDrawerOn() { const d = $('#drawer'); return !!d && d.classList.contains('on') && S.stack.length > 0; }
/** 停靠到檢查器的只有物件；通知匣、稽核這類清單照舊是抽屜。 */
const JO_DOCK = { issue: 1, txn: 1, event: 1, decision: 1, project: 1, asset: 1, link: 1, doc_object: 1 };
function joDrawerDockable() { const t = joDrawerTop(); return joDrawerOn() && !!t && !!JO_DOCK[t.type]; }
function joDocPageOpen() { const t = joDrawerTop(); return joDrawerOn() && !!t && t.type === 'doc_object'; }
/** 檢查器分頁現在顯示什麼：form＝新建／編輯表單、drawer＝物件檢查器、doc＝文件頁的資訊、empty。 */
function joInspState() {
  if (!joDockable()) return 'empty';
  if (formModalOpen()) return 'form';
  if (joDrawerDockable()) return joDocPageOpen() ? 'doc' : 'drawer';
  return 'empty';
}
function joDockSync() {
  const drawer = $('#drawer'), wrap = $('#formModalWrap'), scrim = $('#scrim');
  if (!drawer || !wrap) return;
  const can = joDockable();
  const formOn = formModalOpen(), drawerOn = joDrawerOn(), docPage = joDocPageOpen();
  const slotShown = JD.side === 'insp' && !!root.querySelector('#jdSide');
  const formDock = can && formOn;
  wrap.classList.toggle('jo-dock', formDock);
  wrap.classList.toggle('jo-off', formDock && !slotShown);
  wrap.querySelector('.fm')?.setAttribute('aria-modal', formDock ? 'false' : 'true');
  const drawerDock = can && joDrawerDockable();
  drawer.classList.toggle('jo-dock', drawerDock);
  drawer.classList.toggle('jo-canvas', drawerDock && docPage);
  drawer.classList.toggle('jo-off', drawerDock && !docPage && (!slotShown || formDock));
  drawer.setAttribute('aria-modal', drawerDock ? 'false' : 'true');
  if (scrim) scrim.classList.toggle('on', drawerOn && !drawerDock);
  joPlace();
}
/** 停靠內容能用的可視範圍：視窗與頁面捲動區（#surface）的交集，上緣不高於頁首（.wbhead）下緣。
    平板寬度（761～1199）整頁在 #surface 裡捲，右側面板比可視區高：不夾住的話，底部的
    「推進到 Review／編輯／刪除」會跑到畫面外。 */
function joClip() {
  const vh = (typeof innerHeight === 'number' && innerHeight) || doc.defaultView?.innerHeight || 800;
  let top = 0, bottom = vh;
  const surface = root.querySelector('#surface');
  if (surface) { const s = surface.getBoundingClientRect(); if (s.height > 0) { top = Math.max(top, s.top); bottom = Math.min(bottom, s.bottom); } }
  const head = root.querySelector('.wbhead');
  if (head) { const h = head.getBoundingClientRect(); if (h.height > 0) top = Math.max(top, h.bottom); }
  return { top, bottom };
}
function joPut(el, target) {
  if (!el) return;
  if (!target) { ['left', 'top', 'width', 'height'].forEach(k => el.style.removeProperty(k)); return; }
  const r = target.getBoundingClientRect(), clip = joClip();
  // 格子露出來的那一段：上緣不蓋頁首、下緣不超出可視區；內容在裡面自己捲，底部動作一直看得到。
  const top = Math.max(r.top, clip.top);
  const bottom = Math.min(r.bottom, clip.bottom);
  const height = Math.max(0, bottom - top);
  // 抽屜在別的樣式表裡有寬度規則（含 !important 的版面修正）：停靠時以格子為準。
  el.style.setProperty('left', Math.round(r.left) + 'px', 'important');
  el.style.setProperty('top', Math.round(top) + 'px', 'important');
  el.style.setProperty('width', Math.round(r.width) + 'px', 'important');
  el.style.setProperty('height', Math.round(height) + 'px', 'important');
}
function joPlace() {
  const drawer = $('#drawer'), wrap = $('#formModalWrap');
  const slot = root.querySelector('#joSlot'), canvas = root.querySelector('.jd-canvas');
  joPut(drawer, drawer && drawer.classList.contains('jo-dock') ? (drawer.classList.contains('jo-canvas') ? canvas : slot) : null);
  joPut(wrap && wrap.querySelector('.fm'), wrap && wrap.classList.contains('jo-dock') ? slot : null);
}
if (doc.defaultView) doc.defaultView.addEventListener('resize', () => { if (active) joPlace(); }, { signal: controller.signal });
/* 面板或整頁捲動時，停靠的抽屜與表單跟著格子走（捲動事件不冒泡，用捕獲階段收）。 */
function joOnScroll() {
  if (!active) return;
  if ($('#drawer')?.classList.contains('jo-dock') || $('#formModalWrap')?.classList.contains('jo-dock')) joPlace();
}
root.addEventListener('scroll', joOnScroll, { capture: true, passive: true, signal: controller.signal });
if (doc.defaultView) doc.defaultView.addEventListener('scroll', joOnScroll, { passive: true, signal: controller.signal });
/** 切到檢查器分頁（記下原本在哪一頁，關掉時回去）。 */
function joShowInsp() {
  if (JD.side !== 'insp') { JO.prevSide = JD.side; JD.side = 'insp'; }
}
function joLeaveInsp() {
  if (JD.side === 'insp' && joInspState() === 'empty') JD.side = JO.prevSide && JO.prevSide !== 'insp' ? JO.prevSide : 'today';
}

/* ---- 右側「檢查器」分頁的內容 ---- */
const JO_TRIGGERS = [
  ['#', '召喚／建立物件', '這一行就是新物件的家'],
  ['@', '引用或通知', '既有物件，或叫對方看到'],
  ['?@', '請對方回覆', '24 小時計時、進回覆追蹤'],
  ['!', '議題', '今天要處理、收工前檢查'],
  ['/', '貼紙', '完成章、進行中，不產生義務']
];
function joInspPane() {
  const st = joInspState();
  if (st === 'form' || st === 'drawer') return `<div class="jo-slot" id="joSlot" data-jo-slot="${st}"></div>`;
  if (st === 'doc') return joDocInfoHtml();
  return `<div class="jo-empty" data-jo-empty>
    <p>點畫布裡的物件，這裡就是它的檢查器：欄位就地改、看活動、前往它的家。打 # 建立物件時，表單也開在這裡。</p>
    <div class="jd-sec-h"><span>行內觸發字</span></div>
    ${JO_TRIGGERS.map(([k, nm, ds]) => `<div class="jo-trig"><span class="jo-trig-k">${esc(k)}</span><span><b>${esc(nm)}</b><em>${esc(ds)}</em></span></div>`).join('')}
  </div>`;
}

/* ------------------------------------------------------------------ */
/* J-07 物件檢查器：openDrawer／closeDrawer／paintDrawer                */
/* ------------------------------------------------------------------ */
const joBaseOpenDrawer = openDrawer;
openDrawer = function (type, id, replace) {
  if (type === 'form' || !joDockable() || !JO_DOCK[type]) return joBaseOpenDrawer.apply(this, arguments);
  const prev = shadow.activeElement;
  const fresh = !joDrawerOn();
  if (fresh) JO.origin = JO.hover && JO.hover.origin ? JO.hover.origin : joRecentLine();
  // 第 26 輪 V02：從日誌打開文件頁時記下游標原本在哪一行，Esc／回到日誌就回那一行的游標
  if (fresh && type === 'doc_object') JO.docCaret = JO.caretLine && JO.caretLine.day === S.jday ? JO.caretLine : null;
  joShowInsp();
  joHoverHide();
  const out = joBaseOpenDrawer.apply(this, arguments);
  // 原本的 openDrawer 先畫內容、才把抽屜標成開著：裝飾要等它開了才做。
  if (joDrawerDockable()) joDecorateDrawer();
  jdPaintSide();
  // 游標在日誌的某一行上（例如 Space 開檢查器）：檢查器打開不搶走游標。
  if (prev && prev.isContentEditable && prev.closest && prev.closest('#doc') && type !== 'doc_object') {
    setTimeout(() => { if (prev.isConnected) prev.focus(); }, 0);
  }
  return out;
};
const joBaseCloseDrawer = closeDrawer;
closeDrawer = function (...args) {
  const drawer = $('#drawer');
  const docked = !!drawer && drawer.classList.contains('jo-dock');
  // Esc 按在畫布上（或注音選字中）：不關停靠在旁邊的檢查器，讓 Esc 留給書寫區自己用。
  if (docked && JO.esc && (!JO.esc.inside || JO.esc.composing)) return;
  const a = shadow.activeElement;
  const wasInside = !!(a && drawer && drawer.contains(a));
  const wasDoc = joDocPageOpen(), top = joDrawerTop(), origin = JO.origin;
  const out = joBaseCloseDrawer.apply(this, args);
  if (!docked) return out;
  JO.origin = null;
  joLeaveInsp();
  jdPaintSide();
  const caret = JO.docCaret;
  JO.docCaret = null;
  if (wasDoc && top) {
    // 卡片那一行照舊閃一下（看得出從哪張卡片回來）；游標放回打開文件頁前停的那一行行尾
    joReturnToDoc(top.id);
    if (caret && caret.day === S.jday && root.querySelector(`#doc .eb[data-id="${CSS.escape(caret.bid)}"] .eb-tx`)) joReturn(caret);
  } else if (wasInside || !a || a === doc.body) joReturn(origin);
  return out;
};
/** 從文件頁回到日誌：那張卡片所在的那一行閃一下。 */
function joReturnToDoc(docId) {
  const b = (jdoc()?.blocks || []).find(x => x.t === 'obj' && x.obj && x.obj.rid === docId);
  const el = b && root.querySelector(`#doc .eb[data-id="${CSS.escape(b.id)}"]`);
  if (el) {
    el.scrollIntoView?.({ block: 'nearest' });
    el.classList.add('rq-flash');
    el.querySelector('.eb-doc-toggle-btn')?.focus();
  }
}
const joBasePaintDrawer = paintDrawer;
paintDrawer = function () {
  const out = joBasePaintDrawer.apply(this, arguments);
  if (joDockable() && joDrawerDockable()) joDecorateDrawer();
  if (joDockable()) joDecorateForm();
  joDockSync();
  return out;
};

const JO_FLD = { Project: '專案', Owner: '負責', Status: '狀態', '優先級': '優先', Started: '開始', Done: '完成', Expected: '預期' };
const JO_ST = [['Todo', 'Todo', 'neutral'], ['Doing', 'Doing', 'info'], ['Review', 'Review', 'warn'], ['Done', 'Done', 'ok']];
const JO_TY = {
  issue: ['工作', '家在專案'], txn: ['交易', '家在帳本'], event: ['時間線事件', '家在時間線'], decision: ['決策', '家在決策帳本'],
  project: ['專案', '專案本身'], link: ['連結', '可以被 @ 引用'], asset: ['檔案', '家在文件庫'], doc_object: ['文件', '嵌在日誌']
};
/** 停靠在右側時的檢查器：來源行、中文欄名、狀態就地改、看不到的交易給佔位。 */
function joDecorateDrawer() {
  const top = joDrawerTop(), body = $('#drBody'), drawer = $('#drawer');
  if (!top || !body || !joDrawerOn()) return;
  if (top.type === 'doc_object') return joDecorateDocPage(top.id);
  // 成員看不到的交易：不顯示「已刪除」，說清楚是權限。
  if (top.type === 'txn') {
    const t = TX(top.id);
    if (t && typeof canSeeTxn === 'function' && !canSeeTxn(t)) {
      body.innerHTML = `<div class="jo-deny" data-jo-deny>${svg('lock', 14)}<span>你沒有權限看這筆</span></div>`;
      $('#drFoot').innerHTML = '';
      return;
    }
  }
  // 來源：物件誕生的那一行（物件索引的來源），沒有就用打開它的那一行。
  const src = typeof oiSourceIndex === 'function' ? oiSourceIndex()[top.id] : null;
  const from = src && src.day ? { who: src.who, day: src.day, line: src.line } : JO.origin;
  const ty = JO_TY[top.type];
  const head = [ty ? ty[0] : '', top.id, from ? '來源 ' + joWhere(from) : ''].filter(Boolean).join(' · ');
  body.querySelector('.jo-src')?.remove();
  body.insertAdjacentHTML('afterbegin', `<div class="jo-src" data-jo-src>${esc(head)}</div>`);
  body.querySelectorAll('.fld .k').forEach(k => { const zh = JO_FLD[k.textContent.trim()]; if (zh) k.textContent = zh; });
  if (top.type === 'issue') joStatusInPlace(top.id, body);
  drawer.querySelector('#drBack')?.setAttribute('aria-label', '返回上一個物件');
}
/** 狀態膠囊：點一下彈出 Todo／Doing／Review／Done，就地改（只有作者或負責人，跟推進鈕同一條規則）。 */
function joStatusInPlace(id, body) {
  const i = ISS(id);
  const fld = [...body.querySelectorAll('.fld')].find(f => (f.querySelector('.k')?.textContent || '').trim() === '狀態');
  const v = fld && fld.querySelector('.v');
  if (!i || !v) return;
  const can = typeof progressable === 'function' ? progressable(i) : true;
  if (!can) { v.title = '僅作者或負責人更新進度'; return; }
  v.innerHTML = `<button type="button" class="jo-stbtn" data-jo-status="${esc(id)}" aria-haspopup="listbox" title="改狀態（就地）" ${bind('click', (event, element) => joStatusPop(id, element))}>${v.innerHTML}${svg('chevronDown', 11)}</button>`;
}
function joStatusPop(id, anchor) {
  const i = ISS(id);
  if (!i) return;
  ssotStatusPop(anchor, {
    title: '改狀態（就地）', current: i.st,
    options: JO_ST.map(([v, label, tone]) => ({ v, label, tone })),
    onPick: st => { if (st === i.st) return; setIssueStatus(id, st); if (joDrawerOn()) paintDrawer(); }
  });
}

/* ------------------------------------------------------------------ */
/* J-08 文件物件的專屬畫布                                               */
/* ------------------------------------------------------------------ */
function joDocOf(id) { return (DB.docObjects || []).find(d => d.id === id) || null; }
function joDocHome(d) {
  const src = typeof oiSourceIndex === 'function' ? oiSourceIndex()[d.id] : null;
  if (src && src.day && !src.docId) return { who: src.who, day: src.day, line: src.line, bid: src.bid };
  for (const w of Object.keys(DB.people)) {
    const book = journals.team[w] || {};
    for (const day of Object.keys(book)) {
      const i = (book[day]?.blocks || []).findIndex(b => b.t === 'obj' && b.obj && b.obj.rid === d.id);
      if (i >= 0) return { who: w, day, line: jdLineOf(book[day].blocks, book[day].blocks[i].id), bid: book[day].blocks[i].id };
    }
  }
  return null;
}
function joDocWords(d) { return (d.secs || []).reduce((a, sec) => a + (typeof secWordCount === 'function' ? secWordCount(sec) : 0), 0); }
function joDocComments(d) {
  const ids = new Set();
  (d.secs || []).forEach(sec => (typeof ensureSecBlocks === 'function' ? ensureSecBlocks(sec) : sec.blocks || []).forEach(b => ids.add(b.id)));
  return DB.lineComments.filter(c => ids.has(c.blockId));
}
/** 標題照伺服器規則（JRN-12，operating-commands.service）：作者，或負責人席位（OWNER）。
    議題被指派的人可以參與討論、改負責與到期，但標題與內容仍是作者的。 */
function joDocTitleEditable(d) {
  if (!d) return false;
  if (docWritable(d)) return true;
  return isOwner() && canWriteJournal();
}
function joDocInfoHtml() {
  const top = joDrawerTop(), d = top && joDocOf(top.id);
  if (!d) return '<div class="jo-empty">這份文件已刪除或不存在</div>';
  const meta = metaOf(d), home = joDocHome(d), stamps = typeof stkDocLines === 'function' ? stkDocLines(d).length : 0;
  const words = joDocWords(d), upd = d.updatedAt ? jdHM(d.updatedAt) : '';
  const lcs = joDocComments(d);
  const row = (k, v) => `<div class="jo-f"><span class="k">${k}</span><span class="v">${v}</span></div>`;
  const writable = docWritable(d);
  return `<div class="jo-doc" data-jo-doc="${esc(d.id)}">
    <div class="jo-src">${esc(meta.nm + ' · ' + d.id)}</div>
    <h3 class="jo-h">${esc(docObjectName(d))}</h3>
    <div class="jo-fs">
      ${row('作者', `${rqAv(d.author)} ${esc(person(d.author))}`)}
      ${row('日期', esc(/^\d{4}-\d{2}-\d{2}$/.test(d.day || '') ? d.day + ' ' + jcWeek(d.day) : d.day || '—'))}
      ${row('更新', esc([upd, words ? words + ' 字' : ''].filter(Boolean).join(' · ') || '—'))}
      ${row('同步', `<span class="jo-sync" title="${esc(upd ? '最後更新 ' + upd : '')}">與日誌即時雙向</span>`)}
      ${row('完成章', stamps + ' 個')}
      ${row('嵌在', home ? `<button type="button" class="jd-link" data-jo-home ${bind('click', () => closeDrawer())}>${esc(joWhere(home))}</button>` : '—')}
      ${writable ? '' : row('權限', joDocTitleEditable(d) ? '你是負責人席位：可以改標題；內容只有作者能改' : typeof agIs === 'function' && agIs(d) ? '標題與內容只有作者能改；你可以參與討論' : '唯讀 · 點任一行留言')}
    </div>
    <div class="jd-sec-h"><span>段落留言 · ${lcs.length}</span></div>
    ${lcs.map(c => `<div class="jo-lc">${rqAv(c.w)}<div><b>${esc(person(c.w))}</b> <span class="rq-meta">${esc(c.ts || '')}</span><div>${esc(c.x || '')}</div></div></div>`).join('') || '<div class="rq-empty">沒有</div>'}
    <div class="jo-doc-f">
      <button type="button" class="btn sm pri" data-jo-doc-done ${bind('click', () => closeDrawer())}>${writable ? '完成並回到日誌' : '回到日誌'}</button>
      <button type="button" class="btn sm" data-jo-doc-copy ${bind('click', () => copyDocMarkdown(d.id))}>複製全文</button>
      <span class="sp"></span>
      ${writable ? `<button type="button" class="btn sm jo-dgr" data-jo-doc-del ${bind('click', () => deleteDocObject(d.id))}>刪除物件</button>` : ''}
    </div>
  </div>`;
}
/** 中間畫布上的文件頁：上方麵包屑「回到日誌 L1 · 日誌 › 9/12 › Standup」，底部按鈕搬到右側。 */
function joDecorateDocPage(id) {
  const d = joDocOf(id), crumb = $('#crumb');
  if (!d || !crumb) return;
  const home = joDocHome(d), meta = metaOf(d);
  crumb.innerHTML = `<button type="button" class="jo-back" data-jo-back ${bind('click', () => closeDrawer())}>${svg('chevronLeft', 13)} 回到日誌${home && home.line ? ' L' + home.line : ''}</button><span class="jo-bc">日誌 › ${esc(jdMD(home && home.day ? home.day : /^\d{4}-\d{2}-\d{2}$/.test(d.day || '') ? d.day : S.jday))} › ${esc(meta.nm)}</span>`;
}
/* 標題能不能改照伺服器規則（作者或負責人席位，JRN-12）：其餘照原本的獨立頁面。 */
const joBaseDocDrawer = DRAWERS.doc_object;
DRAWERS.doc_object = function (id) {
  const out = joBaseDocDrawer(id);
  const d = joDocOf(id);
  if (!d || !out) return out;
  const can = joDocTitleEditable(d), ed = /doc-page-title ed/.test(out.title || '');
  if (can && !ed) out.title = `<span class="doc-page-title ed" contenteditable="true" data-doc-id="${d.id}" data-ph="輸入標題...">${esc(docObjectName(d))}</span>`;
  // 議題頁原本人人都能改標題，但伺服器只收作者或負責人席位的改名：改了也存不進去，所以不給改。
  if (!can && ed) out.title = `<span class="doc-page-title" title="標題只有作者或負責人席位能改">${esc(docObjectName(d))}</span>`;
  return out;
};

/* JRN-13：在文件物件的段落裡 ⌘Z 只還原那一段（原本還原的是日誌）。 */
function joSecRef() {
  const a = shadow.activeElement;
  const host = a && a.closest ? a.closest('[data-doc-sec]') : null;
  if (!host) return null;
  const d = joDocOf(host.dataset.docId), sec = d && d.secs && d.secs[Number(host.dataset.secIdx)];
  return d && sec && docWritable(d) ? { d, sec, key: d.id + ':' + host.dataset.secIdx } : null;
}
function joSecStack(key) {
  let s = JO.secUndo.get(key);
  if (!s) { s = { undo: [], redo: [] }; JO.secUndo.set(key, s); }
  return s;
}
const joBaseSnap = snap;
snap = function () {
  if (!canWriteJournal()) return;
  const ref = typeof BLKS_OVERRIDE !== 'undefined' && BLKS_OVERRIDE ? joSecRef() : null;
  if (!ref) return joBaseSnap.apply(this, arguments);
  const s = joSecStack(ref.key);
  s.undo.push(JSON.stringify(ensureSecBlocks(ref.sec)));
  if (s.undo.length > 50) s.undo.shift();
  s.redo = [];
};
function joSecSwap(from, to, word) {
  const ref = joSecRef();
  if (!ref) return false;
  const s = joSecStack(ref.key);
  if (!s[from].length) { toast('這一段沒有可' + word + '的編輯'); return true; }
  s[to].push(JSON.stringify(ensureSecBlocks(ref.sec)));
  ref.sec.blocks = JSON.parse(s[from].pop());
  ref.d.updatedAt = Date.now();
  const id = S.curBlock;
  render();
  if (id) {
    const el = root.querySelector(`[data-doc-sec][data-doc-id="${CSS.escape(ref.d.id)}"] .eb[data-id="${CSS.escape(id)}"] .eb-tx`);
    if (el) try { setCaret(el, (el.innerText || '').length); } catch { el.focus(); }
  }
  toast(word === '復原' ? '已復原這一段　<b>⌘⇧Z</b> 重做' : '已重做這一段');
  return true;
}
const joBaseUndo = undo;
undo = function () { if (!canWriteJournal()) return; if (!joSecSwap('undo', 'redo', '復原')) return joBaseUndo.apply(this, arguments); };
const joBaseRedo = redo;
redo = function () { if (!canWriteJournal()) return; if (!joSecSwap('redo', 'undo', '重做')) return joBaseRedo.apply(this, arguments); };

/* ------------------------------------------------------------------ */
/* J-06 召喚建立表單：右側檢查器的新建狀態                                */
/* ------------------------------------------------------------------ */
const joBaseSummonObject = summonObject;
summonObject = function (ty, blockId, seed) {
  if (!joDockable()) return joBaseSummonObject.apply(this, arguments);
  const i = blks().findIndex(b => b.id === blockId);
  // override：在文件物件的段落裡召喚時，那一行在段落的 blocks 裡，不在日誌（存檔時要接回同一處）。
  JO.pending = { ty, bid: blockId, day: S.jday, who: DB.me, line: i >= 0 ? i + 1 : 0, override: typeof BLKS_OVERRIDE !== 'undefined' ? BLKS_OVERRIDE : null };
  let out;
  try { out = joBaseSummonObject.apply(this, arguments); } finally {
    // 圖片、引用、議題這些不開表單：沒有「建立中」這回事。
    if (!formModalOpen()) JO.pending = null;
  }
  return out;
};
/** 表單長相：新建 · 從哪一行召喚、型別與它的家、主按鈕「建立交易」、成員只列參與的專案、交易多日期。 */
/** 「引用」類（引用專案）：不是建立新資料，是把既有的放進這一行。 */
const JO_REF = { project: '引用專案' };
function joShapeForm(cfg) {
  const p = JO.pending, ty = JO_TY[p.ty];
  if (JO_REF[p.ty]) cfg.saveLabel = JO_REF[p.ty];
  else if (ty) cfg.saveLabel = '建立' + ty[0];
  cfg.joSummon = { ...p };
  const fields = cfg.fields || [];
  for (const f of fields) {
    if (f.k !== 'p' || f.type !== 'select' || isOwner()) continue;
    f.opts = (f.opts || []).filter(o => { const v = Array.isArray(o) ? o[0] : o; return v !== '公司層級' && typeof polishJoins === 'function' && polishJoins(v); });
    f.hint = f.opts.length ? '成員只列出參與的專案（公司層級不出現）' : '你還沒有參與任何專案；請負責人把你加進專案';
    const vals = cfg.values || (cfg.values = {});
    const ok = f.opts.map(o => (Array.isArray(o) ? o[0] : o));
    if (!ok.includes(vals.p)) vals.p = ok[0] || '';
  }
  if (p.ty === 'txn' && !fields.some(f => f.k === 'd')) {
    const at = fields.findIndex(f => f.k === 'p');
    fields.splice(at < 0 ? fields.length : at + 1, 0, { k: 'd', label: '日期', type: 'date', req: true, half: true });
    (cfg.values || (cfg.values = {})).d = cfg.values.d || p.day;
    const save = cfg.onSave;
    // 原本的交易表單把日期寫死成這一頁：在同一筆 commit 裡把日期改成表單上的值（不另開一筆命令）。
    cfg.onSave = v => {
      const base = commit;
      commit = function (op, ent, label, apply, undoFn) {
        return base.call(this, op, ent, label, () => {
          const r = apply();
          const t = DB.txns[0];
          if (t && /^\d{4}-\d{2}-\d{2}$/.test(v.d || '')) t.d = v.d;
          return r;
        }, undoFn);
      };
      try { return save(v); } finally { commit = base; }
    };
  }
}
/* 存檔一律落在「召喚的那一天、那一行」（B3）：表單停靠在旁邊時可以換日，換了日再按建立，
   以前物件寫進帳本、日誌兩天都沒有它。那一行已經不在時不建立，表單留著並說明。 */
function joBindSave(cfg) {
  const inner = cfg.onSave;
  cfg.onSave = v => {
    const p = cfg.joSummon, day0 = S.jday, o0 = BLKS_OVERRIDE;
    if (!p) return inner(v);
    const moved = p.day !== day0;
    if (moved) saveJournalDraft();
    S.jday = p.day;
    BLKS_OVERRIDE = p.override || null;
    try {
      if (!bOf(p.bid)) {
        cfg.keepOpen = true;
        const err = getById('fErr');
        if (err) { err.textContent = `召喚的那一行（${jdMD(p.day)} L${p.line || '?'}）已經不在，沒有建立；請取消後重新召喚`; err.classList.add('on'); err.setAttribute('role', 'alert'); }
        return;
      }
      cfg.keepOpen = false;
      const out = inner(v);
      saveJournalDraft();
      return out;
    } finally {
      S.jday = day0;
      BLKS_OVERRIDE = o0;
      if (moved) { render(); toast(`已建在 ${jdMD(p.day)} 召喚的那一行（L${p.line || '?'}）`); }
    }
  };
}
const joBaseOpenForm = openForm;
openForm = function (cfg) {
  if (cfg && JO.pending && joDockable() && !cfg.joSummon) { joShapeForm(cfg); joBindSave(cfg); }
  const out = joBaseOpenForm.apply(this, arguments);
  if (joDockable() && formModalOpen()) {
    joShowInsp();
    jdPaintSide();
    joDecorateForm();
    joPaintPending();
    // 先到第一個還沒填的必填欄（例如交易的金額）；摘要已經帶進這一行的字。
    setTimeout(() => {
      if (!formModalOpen() || !FORM) return;
      const first = (FORM.fields || []).find(f => f.req && (fVal(f.k) == null || String(fVal(f.k)).trim() === ''));
      const el = first && getById('f_' + first.k);
      if (el && typeof el.focus === 'function') el.focus();
    }, 0);
  }
  return out;
};
function joDecorateForm() {
  if (!formModalOpen() || !FORM) return;
  const s = FORM.joSummon, wrap = $('#formModalWrap');
  wrap.querySelector('.jo-fhead')?.remove();
  wrap.querySelector('.jo-fkeys')?.remove();
  if (!wrap.classList.contains('jo-dock') && !joDockable()) return;
  if (s) {
    const ref = JO_REF[s.ty];
    const ty = ref ? [ref, '只放名稱，點了看專案'] : JO_TY[s.ty] || [FORM.title || '', ''];
    $('#fmCrumb').textContent = `${ref ? '引用' : '新建'} · 從 ${jdMD(s.day)} L${s.line || '?'} 召喚`;
    $('#fmTitle').innerHTML = `${esc(ty[0])}${ty[1] ? ` <span class="jo-home">${esc(ty[1])}</span>` : ''}`;
  }
  const foot = $('#fmFoot');
  const verb = s && JO_REF[s.ty] ? '引用' : s ? '建立' : '儲存';
  if (foot && !foot.querySelector('.jo-fkeys')) foot.insertAdjacentHTML('beforeend', `<span class="jo-fkeys"><kbd>⌘ Enter</kbd> ${verb} · <kbd>Esc</kbd> 取消</span>`);
}
/** 那一行先變「交易 · 建立中 · 右側填表」（字不動，只在行尾加一個不可編輯的標記）。 */
function joPaintPending() {
  root.querySelectorAll('.eb.jo-pending').forEach(el => { el.classList.remove('jo-pending'); el.querySelector('.jo-pend')?.remove(); });
  const p = JO.pending;
  if (!p || !formModalOpen() || (!p.override && p.day !== S.jday)) return;
  const el = root.querySelector(`.eb[data-id="${CSS.escape(p.bid)}"]`);
  if (!el) return;
  el.classList.add('jo-pending');
  const ty = JO_TY[p.ty], ref = JO_REF[p.ty];
  el.insertAdjacentHTML('beforeend', `<span class="jo-pend" contenteditable="false" data-jo-pend>${ty ? `<span class="chip c-p">${esc(ty[0])}</span>` : ''}${ref ? '引用中 · 右側選擇' : '建立中 · 右側填表'}</span>`);
}
const joBaseCancelForm = cancelFormModal;
cancelFormModal = function () {
  JO.canceling = true;
  try { return joBaseCancelForm.apply(this, arguments); } finally { JO.canceling = false; }
};
const joBaseCloseForm = closeFormModal;
closeFormModal = function () {
  const wasOpen = formModalOpen(), docked = wasOpen && $('#formModalWrap').classList.contains('jo-dock');
  const p = JO.pending, cancel = JO.canceling;
  // 建立成功：游標已經在新物件的下一行（replaceWithObj 放的），不要被送回表單打開前的那一個節點。
  if (docked && !cancel) fmReturn = null;
  const out = joBaseCloseForm.apply(this, arguments);
  if (!wasOpen) return out;
  JO.pending = null;
  joPaintPending();
  joLeaveInsp();
  jdPaintSide();
  if (docked && cancel && p) joReturn(p);
  return out;
};
/* ⌘Enter 建立；注音選字中的 Enter 不算。 */
root.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || e.isComposing || !formModalOpen()) return;
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  if (!t || !t.closest || !t.closest('#formModalWrap')) return;
  e.preventDefault();
  e.stopPropagation();
  saveForm();
}, { capture: true, signal: controller.signal });
/* Esc：記下這一次按在哪裡（給 closeDrawer 判斷）；注音選字中的 Esc 只取消選字。 */
doc.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  // 文件頁（中間畫布）也算在檢查器裡：Esc＝回到日誌（第 26 輪 V02）；注音選字中的 Esc 照舊只取消選字
  JO.esc = { inside: !!(t && t.closest && t.closest('#drawer, #formModalWrap, #ssotPopWrap')) || joDocPageOpen(), composing: !!e.isComposing };
  setTimeout(() => { JO.esc = null; }, 0);
}, { capture: true, signal: controller.signal });

/* ------------------------------------------------------------------ */
/* J-05 # 選單：分組＋右側預覽                                           */
/* ------------------------------------------------------------------ */
(function joSummonGroups() {
  const tpl = SUMMON.find(g => g.items.some(it => it.k === 'standup'));
  const obj = SUMMON.find(g => g.items.some(it => it.k === 'txn' || it.k === 'issue'));
  if (tpl) tpl.g = '文件模板 · 有自己的畫布';
  if (obj) obj.g = '物件 · 建立真正的資料並嵌在這一行';
  const fmt = SUMMON.find(g => g.items.some(it => it.k === 'h1'));
  if (fmt) fmt.g = '格式';
  // 物件 → 文件模板 → 格式（眼睛先看到「這一行能變成什麼東西」）
  const order = [obj, tpl, fmt].filter(Boolean);
  const rest = SUMMON.filter(g => !order.includes(g));
  SUMMON.splice(0, SUMMON.length, ...order, ...rest);
})();
const JO_PV = {
  issue: ['家在專案', '工作項目'], txn: ['家在帳本', '交易'], event: ['專案／日常／行政時間線', '時間線事件'], decision: ['家在決策帳本', '決策'],
  link: ['存成可以被 @ 引用的物件', '連結'], image: ['直接開選檔', '圖片'], video: ['直接開選檔', '影片'], audio: ['直接開選檔', '音訊'],
  project: ['只放名稱，點了看專案', '引用專案'], ref: ['只放名稱，點了彈出來看', '引用物件'], agenda: ['指派負責人就叫任務', '議題／任務']
};
const JO_FMT = { h1: '大標題', h2: '中標題', h3: '小標題', bullet: '項目符號', todo: '待辦', quote: '引言', code: '程式碼', divider: '分隔線', p: '一般文字' };
function joPreviewHtml(h) {
  if (!h) return '';
  const p = SM.blockId ? blks().findIndex(b => b.id === SM.blockId) + 1 : 0;
  const src = `${jcShort(DB.me)} ${jdMD(S.jday)}${p ? ' L' + p : ''}`;
  const b = SM.blockId ? bOf(SM.blockId) : null;
  const seed = b ? (b.text.slice(0, SM.start) + b.text.slice(SM.start + 1 + (SM.q || '').length)).trim() : '';
  const row = (k, v) => `<div class="jo-pv-r"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
  if (typeof TPL !== 'undefined' && TPL[h.k]) {
    return `<div class="jo-pv-h"><b>${esc(h.nm)}</b><span class="jo-home">有自己的畫布</span></div>
      <p>按 Enter：這一行變成一張「${esc(TPL[h.k].h)}」文件卡，嵌在日誌裡；要專心寫就按卡片的 ↗，中間畫布切成它自己的頁面。</p>
      <div class="jo-pv-s">段落</div><p>${esc(TPL[h.k].secs.join(' / '))}</p>`;
  }
  if (JO_FMT[h.k]) return `<div class="jo-pv-h"><b>${esc(h.nm)}</b></div><p>按 Enter：這一行改成「${esc(JO_FMT[h.k])}」，字不變。</p>`;
  const pv = JO_PV[h.k] || ['', h.nm];
  const form = ['issue', 'txn', 'event', 'decision'].includes(h.k);
  const what = form
    ? `這一行先變成「${pv[1]} · 建立中」，右側檢查器開新建表單；存好後游標回到下一行。`
    : h.k === 'project' ? '右側檢查器開「引用專案」，挑一個既有專案；按「引用專案」後這一行變成專案卡片（不建立新資料）。'
      : h.k === 'ref' ? '換成 @ 選單，挑一個既有的物件放進這一行。'
      : ['image', 'video', 'audio'].includes(h.k) ? '直接打開選檔；上傳中、失敗、完成都畫在這一行上。'
        : h.k === 'link' ? '貼上網址，存成連結物件嵌在這一行。'
          : h.k === 'agenda' ? '直接建立一張空白議題，嵌在這一行；指派負責人之後就是任務。' : h.ds;
  const carry = form ? `<div class="jo-pv-s">會帶進表單</div>${row(h.k === 'issue' || h.k === 'event' ? '標題' : h.k === 'decision' ? '決定了什麼' : '摘要', seed || '（這一行的字）')}${h.k === 'txn' ? row('日期', jdMD(S.jday) + '（這頁）') : ''}${row('來源', src)}` : '';
  const member = h.k === 'txn' ? '帳本只有負責人記帳；成員的單據從金流的收件匣送出'
    : h.k === 'issue' ? '成員只看得到參與的專案' : '';
  return `<div class="jo-pv-h"><b>${esc(pv[1] || h.nm)}</b>${pv[0] ? `<span class="jo-home">${esc(pv[0])}</span>` : ''}</div>
    <p>按 Enter：${esc(what)}</p>${carry}${member ? `<div class="jo-pv-m">${esc(member)}</div>` : ''}`;
}
const joBasePaintSummon = paintSummon;
paintSummon = function () {
  const out = joBasePaintSummon.apply(this, arguments);
  const el = $('#summon');
  if (!el) return out;
  const on = SM.open && SM.mode === 'hash' && SM.hits.length > 0 && !SM.hits.some(h => h.mention);
  el.classList.toggle('jo-wide', on);
  let pv = el.querySelector('.jo-pv');
  if (!on) { pv?.remove(); joTriggerMark(false); return out; }
  if (!pv) { el.insertAdjacentHTML('beforeend', '<div class="jo-pv" data-jo-pv aria-live="polite"></div>'); pv = el.querySelector('.jo-pv'); }
  pv.innerHTML = joPreviewHtml(SM.hits[SM.sel]);
  joTriggerMark(true);
  return out;
};
/* hover 換選取只重畫高亮（extensions 的 highlightSummon）：預覽跟著換。 */
const joBaseHighlightSummon = highlightSummon;
highlightSummon = function () {
  const out = joBaseHighlightSummon.apply(this, arguments);
  const pv = root.querySelector('#summon.jo-wide .jo-pv');
  if (pv) pv.innerHTML = joPreviewHtml(SM.hits[SM.sel]);
  return out;
};
const joBaseCloseSummon = closeSummon;
closeSummon = function () { joTriggerMark(false); return joBaseCloseSummon.apply(this, arguments); };
/** 游標位置的觸發字（#交）標出來：用 CSS Highlight，不碰可編輯區的 DOM（注音、游標都不受影響）。 */
function joTriggerMark(on) {
  const hl = typeof CSS !== 'undefined' && CSS.highlights;
  const H = doc.defaultView && doc.defaultView.Highlight;
  if (!hl || !H) return;
  if (!on) { hl.delete('jo-trigger'); return; }
  try {
    const tx = root.querySelector(`.eb[data-id="${CSS.escape(SM.blockId)}"] .eb-tx`);
    const node = tx && tx.firstChild;
    if (!node || node.nodeType !== 3) return hl.delete('jo-trigger');
    const r = doc.createRange();
    const end = Math.min(node.length, SM.start + 1 + (SM.q || '').length);
    r.setStart(node, Math.min(SM.start, node.length));
    r.setEnd(node, end);
    hl.set('jo-trigger', new H(r));
  } catch { hl.delete('jo-trigger'); }
}

/* ------------------------------------------------------------------ */
/* J-04 ② 對方問我：回覆框長在對方那一行下面                              */
/* ------------------------------------------------------------------ */
/** 同事那一欄現在看得到嗎（並排，或窄螢幕時在右側分頁）。 */
/** 對方那一欄現在真的在畫面上嗎：寬螢幕並排時在畫布；窄螢幕只有右側「同事」分頁開著的時候才算。
    看不到就把回覆卡片留在我的畫布底部，「回覆 Lily」一定落在看得到、打得了字的回覆框。 */
function joPeerVisible() {
  const peer = jcPeer();
  if (!peer) return false;
  if (jdNarrow()) return JD.side === 'peer';
  return JD.view === 'side';
}
/** 這一筆請求是不是直接在對方那一行下面回（不再在我畫布底部重複）。 */
function joInlineReq(r) {
  if (!r || !joPeerVisible() || r.from !== jcPeer() || !rqCanAnswer(r) || r.resolvedAt) return false;
  const blocks = journals.team[r.from]?.[S.jday]?.blocks || [];
  return blocks.some(b => b.id === r.blockId && b.req === r.id);
}
function joReplyAndClose(id) {
  const x = (rqDrafts.get(id) || '').trim(), refs = orRefsOf(rqRefKey(id));
  if (!x && !refs.length) return toast('請先輸入回覆或引用一個物件');
  rqReply(id);
  const r = rqFind(id);
  if (r && r.firstReplyAt && !r.resolvedAt) rqResolve(id);
}
function joPeerThread(r, b) {
  const indent = `margin-left:${Math.min(5, b.ind || 0) * 24 + 28}px`;
  const st = rqState(r), late = st === 'late';
  const head = rqMsgs(r);
  // 決策卡：A／B 直接點；回覆過的一般請求：照原本的動作列（標記已解決、撤回…）。
  if (r.kind === 'decision' || !rqPending(r) || r.kind === 'discuss') {
    // data-rq-in 只標「還在等我回」的那一張（訊號、跳轉、檢查都認它）；回過的只是對話串。
    if (rqDecided(r)) return '';
    return `<div class="rq-wrap jo-ask" ${rqPending(r) ? `data-rq-in="${r.id}"` : `data-jo-thread="${r.id}"`} contenteditable="false" style="${indent}" ${bind('focusin', () => rqSeenId(r.id))}><div class="rq-thread ${late ? 'late' : st}">${head}${rqReplyBox(r)}${rqActions(r, { incoming: true })}</div></div>`;
  }
  const key = rqRefKey(r.id);
  orBind(key, { get: () => rqDrafts.get(r.id) || '', set: v => rqDrafts.set(r.id, v), focus: () => root.querySelector('[data-rq-input="' + r.id + '"]') });
  return `<div class="rq-wrap jo-ask" data-rq-in="${r.id}" contenteditable="false" style="${indent}" ${bind('focusin', () => rqSeenId(r.id))}>
    <div class="rq-thread jo-reply ${late ? 'late' : st}">${head}
      <textarea rows="1" class="rq-ta" data-rq-input="${r.id}" aria-label="回覆：${esc(rqText(r))}" placeholder="回覆 ${esc(person(r.from))}…" title="Enter 只回覆 · ⌘Enter 回覆並結案 · Shift+Enter 換行"
        ${bind('input', (event, element) => { rqDrafts.set(r.id, element.value); orInput(key, element.value); element.style.height = 'auto'; element.style.height = Math.min(element.scrollHeight, 160) + 'px'; })}
        ${bind('keydown', event => { if (orKey(event, key)) return; if (event.key === 'Enter') { event.stopPropagation(); if (!event.shiftKey && !event.isComposing) { event.preventDefault(); if (event.metaKey || event.ctrlKey) joReplyAndClose(r.id); else rqReply(r.id); } } })}>${esc(rqDrafts.get(r.id) || '')}</textarea>
      ${orTray(key)}
      <div class="jo-reply-a">
        <button type="button" class="btn sm pri" data-jo-reply-close ${bind('click', () => joReplyAndClose(r.id))}>回覆並結案</button>
        <button type="button" class="btn sm" data-jo-reply-only ${bind('click', () => rqReply(r.id))}>只回覆</button>
        ${orButton(key)}
        <button type="button" class="jd-link" data-jo-ack title="停止計時，議題仍待解決" ${bind('click', () => rqAck(r.id))}>收到，晚點處理</button>
      </div>
    </div></div>`;
}
const joBasePeerBlock = jcPeerBlock;
jcPeerBlock = function (author, b) {
  const html = joBasePeerBlock(author, b);
  const r = b && b.req && rqFind(b.req);
  return r && author === jcPeer() && joInlineReq(r) ? html + joPeerThread(r, b) : html;
};
const joBaseIncoming = rqIncomingHtml;
rqIncomingHtml = function () {
  // 只把「已經在對方那一行下面」的那幾筆拿掉；其他（前幾天的、找不到那一行的）照原本的卡片。
  // 做過的決定（決策紀錄）不受影響：只動「待我回覆」那份清單。
  const base = rqToMe;
  rqToMe = function () { return base.apply(this, arguments).filter(r => !joInlineReq(r)); };
  try { return joBaseIncoming.apply(this, arguments); } finally { rqToMe = base; }
};

/* ------------------------------------------------------------------ */
/* J-04 ④⑤ 右側「回覆」分頁                                             */
/* ------------------------------------------------------------------ */
function joCap(r) {
  if (!rqPending(r)) return '';
  const late = rqState(r) === 'late', mine = r.to === DB.me;
  const rule = `規則：${WARN_HOURS}h 提醒、${REPLY_HOURS}h 逾期；逾期後每 ${REPING_HOURS}h 提醒雙方` + (r.seenAt ? ` · 已讀 ${jdHM(r.seenAt)}` : ' · 未讀');
  return `<span class="rq-pill ${late ? 'late' : mine ? 'ask' : 'wait'} jo-cap" title="${esc(rule)}">${late ? '逾期 ' + rqOver(r) : '剩 ' + rqLeft(r)}</span>`;
}
function joReqRow(r) {
  const mine = r.to === DB.me, late = rqState(r) === 'late';
  const s = rqFindLine(r), where = s.day ? jdMD(s.day) + ' ' + rqLine(r) : rqLine(r);
  const dir = mine ? `${esc(jcShort(r.from))} → 你` : `你 → ${esc(rqName(r.to))}`;
  const meta = [dir, esc(r.kind === 'decision' ? jcShort(r.from) + ' 的決策卡' : where), mine ? '' : (r.seenAt ? '已讀 ' + jdHM(r.seenAt) : '未讀')].filter(Boolean).join(' · ');
  const btn = (label, fn, attr, cls) => `<button type="button" class="btn sm${cls ? ' ' + cls : ''}" ${attr || ''} ${bind('click', fn)}>${label}</button>`;
  const acts = [];
  if (mine) {
    acts.push(btn('回覆', () => rqJump(r.id, true), 'data-jo-rr-reply', late ? 'red' : 'pri'));
    acts.push(btn('跳到那一行', () => rqJump(r.id), 'data-jo-rr-jump'));
    if (late && !r.deferReason) acts.push(btn('延後（寫理由）', () => { JO.defer = JO.defer === r.id ? '' : r.id; jdPaintSide(); setTimeout(() => root.querySelector(`[data-jo-defer-in="${r.id}"]`)?.focus(), 0); }, 'data-jo-rr-defer'));
  } else {
    acts.push(btn(late ? '追蹤' : '輕推', () => rqNudge(r.id), 'data-jo-rr-nudge', late ? 'red' : ''));
    acts.push(btn('跳到那一行', () => rqJump(r.id), 'data-jo-rr-jump'));
  }
  const defer = JO.defer === r.id ? `<div class="jo-defer"><input class="om-in" type="text" maxlength="200" data-jo-defer-in="${r.id}" placeholder="為什麼延後？（只能延一次）" value="${esc(rqDeferDrafts.get(r.id) || '')}"
      ${bind('input', (event, element) => rqDeferDrafts.set(r.id, element.value))}
      ${bind('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); joDefer(r.id); } if (event.key === 'Escape') { event.preventDefault(); JO.defer = ''; jdPaintSide(); } })}>
      <button type="button" class="btn sm pri" data-jo-defer-ok ${bind('click', () => joDefer(r.id))}>送出</button></div>` : '';
  return `<div class="rq-card jo-rr ${late ? 'late' : rqState(r)}" data-jo-rr="${esc(r.id)}">
    <div class="jo-rr-h"><button type="button" class="jo-rr-t" title="捲到那一行" ${bind('click', () => rqJump(r.id))}>${esc(rqText(r))}</button>${joCap(r)}</div>
    <div class="jo-rr-m">${meta}</div>
    <div class="jo-rr-a">${acts.join('')}</div>${defer}</div>`;
}
function joDefer(id) {
  rqDeferStay = true;
  try { rqDefer(id); } finally { rqDeferStay = false; }
  const r = rqFind(id);
  if (r && r.deferReason) { JO.defer = ''; jdPaintSide(); }
}
/** 今天別人在我的行下面留的言。 */
function joLineNotes() {
  const mine = journals.team[DB.me]?.[S.jday]?.blocks || [];
  return DB.lineComments.filter(c => c.author === DB.me && c.day === S.jday && c.w !== DB.me).map(c => ({ c, line: mine.findIndex(b => b.id === c.blockId) + 1 }));
}
function joJumpMine(bid) {
  const el = root.querySelector(`#doc .eb[data-id="${CSS.escape(bid)}"]`);
  if (el) { el.scrollIntoView?.({ block: 'center' }); el.classList.add('rq-flash'); }
}
rqSideBody = function () {
  const late = rqLate(), wait = rqFromMe().filter(r => rqState(r) !== 'late'), mine = rqToMe().filter(r => rqState(r) !== 'late');
  const today = rqTodayOpen(), agendas = agOpenToday(), notes = joLineNotes();
  const peers = [...new Set(wait.map(r => rqName(r.to)))].join('、') || '對方';
  const sec = (title, cls, n, body, key) => `<section class="rq-side-sec jo-rg" data-jo-rg="${key}"><div class="rq-side-t jo-rg-h ${cls}"><span>${title}</span><span>${n}</span></div>${body}</section>`;
  const body = (late.length ? sec('逾期 · 有逾期不能收工', 'late', late.length, late.map(joReqRow).join(''), 'late') : '')
    + sec('待我回覆', 'ask', mine.length, mine.map(joReqRow).join('') || '<div class="rq-empty">沒有</div>', 'ask')
    + sec(`等 ${esc(peers)} 回覆`, '', wait.length, wait.map(joReqRow).join('') || '<div class="rq-empty">沒有</div>', 'wait')
    + sec('今日議題', 'today', today.length + agendas.length, agTodayBody(today, agendas), 'today')
    + (notes.length ? sec('今天在你的行下留言', '', notes.length, notes.map(({ c, line }) => `<button type="button" class="jo-note" data-jo-note="${esc(c.id)}" ${bind('click', () => joJumpMine(c.blockId))}><b>${esc(jcShort(c.w))} 在你的${line ? ' L' + line : '行'}：${esc((c.x || '').slice(0, 40))}</b><em>${esc(c.ts || '')} · 點一下捲到那一行</em></button>`).join(''), 'notes') : '')
    + `<button class="rq-more" ${bind('click', () => nav('signal', 0))}>完整清單在訊號頁 ${svg('goto', 11)}</button>`;
  return `<div class="rq-side">${body}</div>${joPageHtml()}`;
};
/* ⑤ 整頁留言：給今天整頁留言，兩人都看得到。 */
function joPageHtml() {
  if (space !== 'team') return '';
  const key = jcPageKey(), list = jcPageComments();
  return `<section class="jo-page" data-jo-page>
    ${list ? `<div class="jd-sec-h"><span>整頁留言</span></div><div class="jo-page-l">${list}</div>` : ''}
    <div class="jo-page-in">${svg('message', 13)}<textarea id="journalReply" rows="1" class="rq-ta" aria-label="給今天整頁留言" placeholder="給今天整頁留言…（兩人都看得到）"
      ${bind('input', (event, element) => textDrafts.set(key, element.value))}
      ${bind('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); jcSendPage(); } })}>${esc(textDrafts.get(key) || '')}</textarea>
      <button type="button" class="btn sm" data-jo-page-send ${bind('click', () => jcSendPage())}>送出</button></div>
  </section>`;
}

/* ------------------------------------------------------------------ */
/* J-09 正在做的事（兩人）與完成的小事                                    */
/* ------------------------------------------------------------------ */
function joDaysSince(day) { return Math.round((Date.parse(TODAY + 'T00:00:00Z') - Date.parse(day + 'T00:00:00Z')) / 864e5); }
stkCockpitHtml = function () {
  const doing = stkDoingLines(), done = stkDayLines().slice().sort((a, z) => (a.b.stk.at || 0) - (z.b.stk.at || 0));
  const doingRow = ({ who, b, day }) => {
    const s = STK_BY[b.stk.k], carried = day !== S.jday;
    const sub = carried ? `從 ${jdMD(day)} 帶來 · 第 ${joDaysSince(day) + 1} 天` : S.jday === TODAY ? '今天' : jdMD(day);
    return `<button class="jc-obj stk-row jo-doing" title="${esc(person(b.stk.by))} ${stkWhen(b.stk.at)} 貼上「${esc(s.nm)}」 · 點一下跳到那一行" ${bind('click', () => stkJump(b.id, day))}><img class="stk-row-img" src="${s.src}" alt=""><span class="jo-doing-x"><span class="jc-obj-t">${esc(b.text.trim())}</span><em class="${carried ? 'jo-carry' : ''}">${esc(sub)}</em></span>${rqAv(who)}</button>`;
  };
  const doneRow = ({ who, b, day, where }) => {
    const s = STK_BY[b.stk.k];
    return `<button class="jc-obj stk-row" title="${esc(person(b.stk.by))} ${stkWhen(b.stk.at)} 貼上「${esc(s.nm)}」 · 點一下跳到那一行" ${bind('click', () => stkJump(b.id, day))}><img class="stk-row-img" src="${s.src}" alt=""><span class="jc-obj-t">${esc(b.text.trim())}</span><span class="jc-obj-s">${esc(jcShort(who))} ${esc(where)} · ${esc(stkWhen(b.stk.at))}</span></button>`;
  };
  return `<div class="jc-sec" id="stkDoing"><div class="jc-sec-t stk-sec-t"><span>正在做的事${doing.length ? ' · ' : ''}${doing.length ? `<b>${doing.length}</b>` : ''}</span><em class="jo-both">兩人</em></div>${doing.map(doingRow).join('') || '<div class="rq-empty">沒有</div>'}</div>
    <div class="jc-sec" id="stkDone"><div class="jc-sec-t stk-sec-t"><span>完成的小事${done.length ? ' · ' : ''}${done.length ? `<b>${done.length}</b>` : ''}</span>${done.length ? `<button type="button" class="jd-link" data-jo-done-toggle ${jdKeep()} ${bind('click', () => { JO.doneOpen = !JO.doneOpen; jdPaintSide(); })}>${JO.doneOpen ? '收合' : '展開'}</button>` : ''}</div>${JO.doneOpen ? (done.map(doneRow).join('') || '<div class="rq-empty">沒有</div>') : ''}
    <div class="jo-stk-note">貼紙只是標註：不計時、不進回覆追蹤、不擋收工；完成章數也顯示在文件物件的標題列。</div></div>`;
};

/* ------------------------------------------------------------------ */
/* J-07 ④ hover 物件看摘要卡；Space 開檢查器                             */
/* ------------------------------------------------------------------ */
const JO_HOVER_TY = { issue: 1, txn: 1, event: 1, decision: 1, project: 1, link: 1 };
function joHoverRows(ty, rid) {
  const r = (k, v) => `<div class="jd-pop-l"><span>${esc(k)}</span><span>${v}</span></div>`;
  if (ty === 'txn') {
    const t = TX(rid);
    if (!t) return '<div class="jd-pop-e">物件已刪除</div>';
    if (typeof canSeeTxn === 'function' && !canSeeTxn(t)) return '<div class="jd-pop-e">你沒有權限看這筆</div>';
    const v = Array.isArray(t.v) ? t.v.length : Number(t.v) || 0;
    return r('金額', esc(nt(t.amt))) + r('類別', esc(t.cat || '—')) + r('歸屬', esc(String(t.p || '').startsWith('PRJ') ? (P(t.p)?.t || t.p) : '公司層級')) + r('憑證', v ? `<span class="ok">${v} 張</span>` : '缺憑證');
  }
  if (ty === 'issue') {
    const i = ISS(rid);
    if (!i) return '<div class="jd-pop-e">物件已刪除</div>';
    return r('狀態', esc(i.st)) + r('負責', esc(person(i.owner))) + r('專案', esc(P(i.p)?.t || i.p || '—')) + (i.blocker ? r('Blocker', esc(i.blocker)) : '');
  }
  if (ty === 'event') { const e = EVT(rid); return e ? r('日期', esc(e.d)) + r('層級', esc(e.layer || '—')) : '<div class="jd-pop-e">物件已刪除</div>'; }
  if (ty === 'decision') { const d = DB.decisions.find(x => x.id === rid); return d ? r('狀態', esc(d.st)) + r('日期', esc(d.date || '—')) : '<div class="jd-pop-e">物件已刪除</div>'; }
  if (ty === 'project') { const p = P(rid); return p ? r('狀態', esc(p.status || '—')) + r('負責', esc(person(p.owner))) : '<div class="jd-pop-e">物件已刪除</div>'; }
  if (ty === 'link') { const l = typeof objFind === 'function' ? objFind('link', rid) : null; return l ? r('網址', esc(typeof lkShort === 'function' ? lkShort(l.url, 36) : l.url)) : '<div class="jd-pop-e">物件已刪除</div>'; }
  return '';
}
function joHoverShow(el) {
  const o = joBlockObj(el);
  if (!o || !JO_HOVER_TY[o.ty]) return;
  const name = jcObjName(o), ty = JO_TY[o.ty];
  JO.hover = { ty: o.ty, rid: o.rid, origin: joLineFromEl(el), el };
  jdPopShow('obj:' + o.rid, `<div class="jd-pop-h"><b>${ty ? `<span class="chip c-p">${esc(ty[0])}</span> ` : ''}${esc(name)}</b><span>${esc(o.rid)}</span></div>${joHoverRows(o.ty, o.rid)}<div class="jd-pop-e jo-pop-f">Space 開檢查器 · 點物件也可以</div>`, el, 'right');
}
function joHoverHide() { clearTimeout(JO.hoverTimer); if (JO.hover) { JO.hover = null; if (root.querySelector('#jdPop')?.dataset.for?.startsWith('obj:')) jdPopHide(); } }
function joBlockObj(el) {
  const bid = el.getAttribute('data-id') || el.getAttribute('data-jc-bid');
  const peer = el.closest('#jcPeer');
  const who = peer ? peer.getAttribute('data-author') : DB.me;
  const b = (journals.team[who]?.[S.jday]?.blocks || []).find(x => x.id === bid);
  return b && b.t === 'obj' && b.obj ? b.obj : null;
}
root.addEventListener('mouseover', e => {
  if (!joOn()) return;
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  const el = t && t.closest ? t.closest('.jd-canvas .eb[data-t="obj"]') : null;
  if (!el) { if (JO.hover && !(t && t.closest && t.closest('#jdPop'))) { clearTimeout(JO.hoverTimer); JO.hoverTimer = setTimeout(joHoverHide, 160); } return; }
  if (JO.hover && JO.hover.el === el) { clearTimeout(JO.hoverTimer); return; }
  clearTimeout(JO.hoverTimer);
  JO.hoverTimer = setTimeout(() => joHoverShow(el), 220);
}, { signal: controller.signal });
/** 打開物件的檢查器：文件物件到中間畫布，其他到右側。 */
function joInspect(ty, rid) {
  if (ty === 'doc_object') return openDocPage(rid);
  if (DRAWERS[ty]) return openDrawer(ty, rid);
  return objJump(ty, rid);
}
// 掛在 document：沒有焦點時（只是滑鼠停在物件上）按鍵的目標是 body，不會經過 root。
doc.addEventListener('keydown', e => {
  if (e.key !== ' ' || !JO.hover || !joOn() || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || jdBusy()) return;
  // 焦點在按鈕、連結上時，空白鍵是按那顆按鈕。
  const a = shadow.activeElement;
  if (a && a !== doc.body && a.matches && a.matches('button, a[href], [role="button"], [tabindex]')) return;
  e.preventDefault();
  const h = JO.hover;
  joInspect(h.ty, h.rid);
}, { capture: true, signal: controller.signal });
/* 日誌裡點物件（右側物件清單、膠囊）一律開檢查器，不跳離這一天（交易原本會跳去金流）。 */
const joBaseObjJump = objJump;
objJump = function (ty, rid) {
  if (joDockable() && DRAWERS[ty] && ty !== 'doc_object') return openDrawer(ty, rid);
  return joBaseObjJump.apply(this, arguments);
};

/* ------------------------------------------------------------------ */
/* 組合                                                                 */
/* ------------------------------------------------------------------ */
const joBasePaintSide = jdPaintSide;
jdPaintSide = function () {
  const out = joBasePaintSide.apply(this, arguments);
  joDockSync();
  return out;
};
const joBaseEnhance = enhanceView;
enhanceView = function () {
  joBaseEnhance();
  JO.hover = null;
  if (!joOn()) {
    // 離開日誌：停靠解除，抽屜與表單回到原本的樣子。
    joDockSync();
    return;
  }
  joPaintPending();
  joDockSync();
};
const joBaseSwitchUser = switchUser;
switchUser = function () { JO.pending = null; JO.origin = null; JO.docCaret = null; JO.caretLine = null; JO.defer = ''; JO.secUndo.clear(); return joBaseSwitchUser.apply(this, arguments); };
