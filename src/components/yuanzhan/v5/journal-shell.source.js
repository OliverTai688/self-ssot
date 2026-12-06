/* ==================================================================
   日誌的外殼：回顧、物件索引、團隊、私人日誌、成員視角、手機（新版介面第 8 輪 · docx J-10～J-12、J-15～J-17）

   今天（J-01）以外的日誌頁一律三段：左樹（日誌／團隊／最近／個人）｜主內容｜右側面板（主分頁＋AI）。
   分頁列在這些頁面收起來（左樹就是導覽），標題列是「日誌 › 回顧」麵包屑、日期列、保存狀態與視圖切換。

   J-12 團隊：左樹「團隊」→ 今天大家的日誌（一張表：開始、行數、物件、等我回、我在等、最後更新、收工），
        這週格（點一格跳到那天那個人），右側預覽那個人那天（唯讀，可以點一行留言），主按鈕「並排看」。
        人變多時表就多一列；版面不用改。
   J-15 私人日誌：維持獨立的個人空間（Owner #15），日誌左樹只放入口。個人空間的左樹「個人空間 · 只有你看得到」：
        私人日誌、回顧、物件索引、個人 AI、工作 /work、文件；最下方「圓展空間（團隊）」切回。
        日期列旁紫色「私人 · 不分享」；畫布沒有同事欄與回覆追蹤；右側只有「這頁物件｜個人 AI」，沒有任何團隊或公司 AI 入口。
        資料仍走 privateJournal（visibility=private，只有作者讀得到）—— 這裡只換畫面，不動保存路徑。
   J-16 成員視角：看不到的交易不再顯示「已刪除」，改成鎖頭佔位「交易 · 你沒有權限看這筆（公司層級）」，不能點開；
        金流統計顯示「—」（看不到）。伺服器端本來就不給（operating-store-scope），這裡只是把畫面說清楚。
   J-17 手機（≤ 760）：一次一欄，底部切換「我｜同事｜今天｜回覆」；鍵盤上方一列 # @ ?@ ! / 附件；
        點日期開底部抽屜（週條、跳到、最近幾天、回到今天）。
   ================================================================== */

const JSH = {
  /** 右側面板（今天以外的頁）：main＝那天／檢查器／預覽；ai＝日誌助理；pai＝個人 AI（只在個人空間） */
  side: 'main',
  /** 團隊：今天｜本週、選中預覽的人 */
  tmSpan: 'day',
  tmSel: '',
  /** 收工分頁被叫出來（⌘K「我收工了」、膠囊、再檢查一次） */
  closeOpen: false
};

/* 團隊是日誌的第四個分頁（左樹「團隊」）。個人空間沒有團隊。 */
const jsJournalWb = WB.find(x => x.id === 'journal');
if (jsJournalWb && !jsJournalWb.tabs.includes('團隊')) jsJournalWb.tabs[3] = '團隊';

function jsPhone() {
  const w = doc.defaultView;
  return !!(w && typeof w.matchMedia === 'function' && w.matchMedia('(max-width: 760px)').matches);
}
const JS_TAB_NM = ['今天', '回顧', '物件索引', '團隊'];

/* ------------------------------------------------------------------ */
/* 外殼：左樹＋主內容＋右側面板                                         */
/* ------------------------------------------------------------------ */
function jsShell(tab, main) {
  return `<div class="jc jd js-shell jd-tree-on" data-js-tab="${tab}">${jdTreeHtml()}<div class="jd-canvas js-main">${main}</div>${jsSideHtml(tab)}</div>`;
}
function jsSideTabs(tab) {
  if (space === 'personal') return [['main', tab === 0 ? '這頁物件' : tab === 1 ? '那天' : '檢查器'], ['pai', '個人 AI']];
  const main = tab === 1 ? (jrEff() === 'task' ? '檢查器' : '那天') : tab === 2 ? '檢查器' : '預覽';
  return [['main', main], ['ai', 'AI']];
}
function jsSideHtml(tab) {
  const tabs = jsSideTabs(tab);
  let k = JSH.side;
  if (!tabs.some(t => t[0] === k)) k = 'main';
  const pane = k === 'ai' ? jsAiPane() : k === 'pai' ? jsPaiPane() : tab === 1 ? jrSidePane() : tab === 2 ? oiInspHtml() : tab === 3 ? jsTeamSide() : jsPrivObjs();
  return `<aside class="jc-side jd-side js-side" id="jsSide" data-js-side="${k}">
    <div class="jd-stabs" role="tablist" aria-label="右側面板">${tabs.map(([key, label]) => `<button type="button" role="tab" class="jd-stab${key === k ? ' on' : ''}" aria-selected="${key === k}" data-js-stab="${key}" ${jdKeep()} ${bind('click', () => jsSetSide(key))}>${esc(label)}</button>`).join('')}</div>
    <div class="jc-side-b js-side-b" data-js-pane="${k}">${pane}</div></aside>`;
}
function jsSetSide(k) {
  if (k === 'ai') jsAiPrepare();
  JSH.side = k;
  const el = root.querySelector('#jsSide');
  if (el) el.outerHTML = jsSideHtml(S.tab);
  if (k === 'pai') { const t = root.querySelector('#paiThread'); if (t) t.scrollTop = t.scrollHeight; }
}
function jsPaintSide() {
  const el = root.querySelector('#jsSide');
  if (el) el.outerHTML = jsSideHtml(S.tab);
}

/* ------------------------------------------------------------------ */
/* J-12 團隊：今天大家的日誌                                            */
/* ------------------------------------------------------------------ */
function jsLines(w, day) { return (journals.team[w]?.[day]?.blocks || []).filter(b => TEXTY(b.t) && String(b.text || '').trim()).length; }
function jsObjs(w, day) { return (journals.team[w]?.[day]?.blocks || []).filter(b => b.t === 'obj' && b.obj).length; }
function jsWeek() { const out = []; for (let i = 6; i >= 0; i--) out.push(dadd(S.jday, -i)); return out; }
function jsReqCell(list, kind) {
  if (!list.length) return '<span class="jr-dim">0</span>';
  const late = list.filter(r => rqState(r) === 'late').length;
  const tip = list.map(r => (rqState(r) === 'late' ? '逾期 · ' : '') + rqText(r)).join('\n');
  return `<span class="js-n${late ? ' bad' : ''}" title="${esc(tip)}" data-js-req="${kind}">${list.length}</span>`;
}
function jsTeamPeer() {
  const others = Object.keys(DB.people).filter(w => w !== DB.me);
  if (JSH.tmSel && DB.people[JSH.tmSel]) return JSH.tmSel;
  return others.includes(JD.peer) ? JD.peer : others[0] || DB.me;
}
function jsSideBySide(w) {
  saveJournalDraft();
  journalAuthor = DB.me;
  if (w !== DB.me && DB.people[w]) { JD.peer = w; JD.view = 'side'; }
  jcLineOpen = '';
  nav('journal', 0);
}
function jsTeamHtml() {
  const day = S.jday, week = JSH.tmSpan === 'week', days = jsWeek(), people = Object.keys(DB.people), sel = jsTeamPeer();
  const head = week
    ? '<tr><th>成員</th><th>寫了幾天</th><th>行數</th><th>物件</th><th>等我回</th><th>我在等</th><th>最後更新</th><th>收工</th><th></th></tr>'
    : '<tr><th>成員</th><th>開始</th><th>行數</th><th>物件</th><th>等我回</th><th>我在等</th><th>最後更新</th><th>收工</th><th></th></tr>';
  const rows = people.map(w => {
    const me = w === DB.me, on = w === sel;
    const toW = rqToMe(w), fromW = rqFromMe(w);
    const lines = week ? days.reduce((a, d) => a + jsLines(w, d), 0) : jsLines(w, day);
    const objs = week ? days.reduce((a, d) => a + jsObjs(w, d), 0) : jsObjs(w, day);
    const first = week ? days.filter(d => jsLines(w, d) || jsObjs(w, d)).length + ' 天' : jcStartAt(w, day) || '<span class="jr-dim">還沒開始</span>';
    const close = week ? days.filter(d => DB.dayClose?.[w]?.[d]).length + ' 天' : DB.dayClose?.[w]?.[day] || '—';
    const act = me ? '<span class="jr-dim">你</span>' : `<button type="button" class="jd-link" data-js-side-by="${esc(w)}" ${bind('click', (event) => { event.stopPropagation(); jsSideBySide(w); })}>並排看</button>`;
    return `<tr class="ssot-r${on ? ' on' : ''}" data-js-member="${esc(w)}" aria-selected="${on}" ${bind('click', () => { JSH.tmSel = w; render(); })} ${bind('dblclick', () => jsSideBySide(w))}>
      <td>${rqAv(w)} <b>${esc(person(w))}</b></td><td class="oi-mono">${first}</td><td class="oi-mono">${lines}</td><td class="oi-mono">${objs}</td>
      <td>${jsReqCell(toW, 'to')}</td><td>${jsReqCell(fromW, 'from')}</td><td class="jr-dim">${esc(jcAgo(jcTouched(w, day)))}</td><td class="oi-mono">${close}</td><td>${act}</td></tr>`;
  }).join('');
  const grid = `<div class="js-week" role="grid" aria-label="這週誰寫了"><div class="js-week-h"><span></span>${days.map(d => `<span>${jdMD(d)} ${jcWeek(d).slice(1)}</span>`).join('')}</div>
    ${people.map(w => `<div class="js-week-r"><span>${rqAv(w)} ${esc(jcShort(w))}</span>${days.map(d => { const n = jsLines(w, d) + jsObjs(w, d); return `<button type="button" class="js-wc ${DB.people[w]?.cls || ''}${n ? ' has' : ''}${d === day ? ' cur' : ''}" data-js-cell="${esc(w)}:${d}" aria-label="${esc(person(w) + ' ' + d + (n ? ' 寫了 ' + jsLines(w, d) + ' 行' : ' 沒有寫'))}" ${bind('click', () => (w === DB.me ? jdGoDay(d) : jdGoLine(d, w, '', null)))}>${n ? jsLines(w, d) + ' 行' : ''}</button>`; }).join('')}</div>`).join('')}</div>`;
  return `<div class="js-page" data-js-page="team"><div class="js-sub">${jdMD(day)} ${jcWeek(day)} · ${people.length} 人</div><h2 class="js-h">${week ? '這週大家的日誌' : day === TODAY ? '今天大家的日誌' : '那天大家的日誌'}</h2>
    <div class="ssot-tbl-wrap"><table class="ssot-tbl js-team-tbl" aria-label="團隊">${'<thead>' + head + '</thead>'}<tbody>${rows}</tbody></table></div>
    <div class="js-week-t">這週誰寫了（點一格跳到那一天、那個人）</div>${grid}</div>`;
}
function jsTeamSide() {
  const w = jsTeamPeer(), day = S.jday, d = journals.team[w]?.[day];
  const blocks = (d?.blocks || []).map(b => w === DB.me ? jrBlockHtml(b) : jcPeerBlock(w, b)).join('');
  const others = w !== DB.me;
  return `<div class="js-src">${rqAv(w)} ${esc(person(w))} · ${day === TODAY ? '今天' : jdMD(day)} · 唯讀</div>
    <div class="doc jc-doc js-pv-doc" data-js-preview="${esc(w)}">${blocks || '<div class="jr-none">' + (day === TODAY ? '還沒開始寫' : '那天沒有寫') + '</div>'}</div>
    ${others ? '<div class="js-note">點一行在下面留言</div>' : ''}
    <div class="js-foot">${others ? `<button type="button" class="btn sm pri" data-js-sbs ${bind('click', () => jsSideBySide(w))}>並排看 ${esc(jcShort(w))}</button>` : `<button type="button" class="btn sm pri" ${bind('click', () => jsSideBySide(w))}>回到畫布</button>`}<button type="button" class="jd-link" data-js-review ${bind('click', () => { jrWho = w; setTab(1); })}>只看${others ? '他' : '你'}的回顧</button></div>`;
}

/* ------------------------------------------------------------------ */
/* J-15 私人日誌：獨立個人空間                                           */
/* ------------------------------------------------------------------ */
function jsPrivTreeHtml() {
  const item = (label, on, fn, extra, attr) => `<button type="button" class="om-ti${on ? ' on' : ''}" ${attr || ''} ${bind('click', fn)}><span>${label}</span>${extra ? `<em>${extra}</em>` : ''}</button>`;
  const n = typeof oiRows === 'function' ? jsPrivRows().length : 0;
  return `<nav class="om-tree jd-tree js-priv-tree" aria-label="個人空間">
    <div class="om-th js-lock">${svg('lock', 11)} 個人空間 · 只有你看得到</div>
    ${item('私人日誌', S.wb === 'journal' && S.tab === 0, () => { if (S.tab !== 0) setTab(0); }, '', 'data-js-tree="journal"')}
    ${item('回顧', S.tab === 1, () => setTab(1), '', 'data-js-tree="review"')}
    ${item('物件索引', S.tab === 2, () => setTab(2), n ? String(n) : '', 'data-js-tree="index"')}
    <div class="js-tree-gap"></div>
    ${item('個人 AI', JSH.side === 'pai', () => { JSH.side = 'pai'; render(); }, '', 'data-js-tree="pai"')}
    <a class="om-ti" href="/work" data-js-tree="work"><span>工作 /work</span></a>
    ${item('文件', false, () => openFiles(), '', 'data-js-tree="files"')}
    <div class="om-th">切換</div>
    ${item('圓展空間（團隊）', false, () => switchSpace('team'), '', 'data-js-tree="team-space"')}
  </nav>`;
}
/** 私人日誌裡誕生的物件：來源在個人空間的那本、或建立在個人空間的文件物件。 */
function jsPrivRows() {
  const own = new Set();
  const book = journals.personal?.[DB.me] || {};
  for (const day of Object.keys(book)) for (const b of book[day]?.blocks || []) if (b.t === 'obj' && b.obj && b.obj.rid) own.add(b.obj.rid);
  for (const d of DB.docObjects || []) if (d.space === 'personal' && d.author === DB.me) own.add(d.id);
  return oiRows().filter(r => own.has(r.id));
}
function jsPrivCanvas() {
  const d = jdoc();
  const blocks = d.blocks.map(ebHtml).join('');
  return `<section class="jc-col js-priv" id="jcMine" data-author="${DB.me}" data-js-private>
    <div class="jc-col-h doc-bar">${rqAv(DB.me, 'md')}<b>${esc(jcShort(DB.me))} · 私人日誌</b><span class="js-lockic" title="只有你看得到" aria-label="只有你看得到">${svg('lock', 13)}</span><span class="sp"></span>
      <button class="btn sm jd-ico" aria-label="召喚" title="# 召喚物件" onclick="insertAt('#')">${svg('plus', 14)}</button><button class="btn sm jd-ico" aria-label="附件" title="上傳圖片、文件、音訊或影片" onclick="astOpenPicker('')">${svg('upload', 14)}</button></div>
    <div class="jc-col-b"><div class="doc" id="doc" onclick="docClick(event)" onkeydown="docKey(event)" oninput="docInput(event)" oncompositionstart="docComposeStart()" oncompositionend="docComposeEnd(event)">${blocks}</div>
      <div class="js-priv-note" data-js-priv-note>${svg('lock', 13)}<span>這一本只有你讀得到；同事、負責人與公司 AI 都看不到。這裡沒有 ?@ 詢問與回覆追蹤。</span></div>
      <details class="js-priv-cm"><summary>私人備註</summary>${journalCommentsHtml()}</details></div></section>`;
}
function jsPrivObjs() {
  const objs = (jdoc()?.blocks || []).filter(b => b.t === 'obj' && b.obj);
  if (!objs.length) return '<div class="js-src">這頁召喚出的物件</div><div class="ssot-empty">這頁還沒有物件。在私人日誌打 # 召喚。</div>';
  return `<div class="js-src">這頁召喚出的物件 · ${objs.length} 個</div>` + objs.map(b => { const [nm, cls] = jcObjChip(b.obj); return `<button type="button" class="jc-obj" ${bind('click', () => objJump(b.obj.ty, b.obj.rid))}><span class="chip ${cls}">${esc(nm)}</span><span class="jc-obj-t">${esc(jcObjName(b.obj))}</span></button>`; }).join('');
}
/** 個人 AI（只讀私人資料；對話只存在這個瀏覽器、最多 80 則）放在右側分頁。 */
function jsPaiPane() {
  if (!OP_LIVE) return `<div class="js-src">個人 AI · 只讀你的私人資料</div><div class="ssot-empty">${svg('lock', 12)} 這個環境是預覽模式，個人 AI 沒有接上。</div>`;
  return `<div class="js-src">個人 AI · 只讀你的私人資料</div>
    <div class="ja-thread js-pai-thread" id="paiThread" role="log" aria-label="和個人 AI 的對話">${paiThreadHtml()}</div>
    <div class="js-pai-meta"><span>對話只存在這個瀏覽器 · 最多 ${PAI_KEEP} 則</span>${paiLoad().length ? `<button type="button" class="jd-link js-danger" id="paiClearBtn" ${bind('click', () => paiClear())}>清除對話</button>` : ''}</div>
    <div class="ja-comp js-comp"><textarea id="paiInput" rows="1" aria-label="問你的個人 AI" placeholder="問個人 AI…" title="Enter 送出 · Shift+Enter 換行" oninput="paiInput(this)" onkeydown="paiInputKey(event)">${esc(PAI.draft)}</textarea>
      <div class="ja-comp-b"><span class="sp"></span><button type="button" class="btn sm pri" id="paiSendBtn" ${PAI.busy ? 'disabled' : ''} onclick="paiSend()">${svg('send', 12)} 送出</button></div></div>`;
}

/* ------------------------------------------------------------------ */
/* 組合：VIEWS.journal                                                  */
/* ------------------------------------------------------------------ */
const jsBaseJournal = VIEWS.journal;
VIEWS.journal = function (tab) {
  if (space === 'personal') {
    if (tab > 2) { S.tab = 0; tab = 0; }
    if (journalAuthor !== DB.me) journalAuthor = DB.me;
    const main = tab === 0 ? jsPrivCanvas() : tab === 1 ? jrPageHtml() : jsPrivIndexHtml();
    return jsShell(tab, main);
  }
  if (tab === 0) {
    const html = jsBaseJournal(0);
    // 手機：底部四段＋鍵盤上方的觸發字列（桌面寬度不顯示）
    return html.replace(/^<div class="jc jd /, `<div data-js-mob="${JD.mob || 'me'}" class="jc jd `) + jsMobileBar();
  }
  if (tab === 1) return jsShell(1, jrPageHtml());
  if (tab === 2) return jsShell(2, oiMainHtml());
  if (tab === 3) return jsShell(3, jsTeamHtml());
  return jsBaseJournal(tab);
};
/** 個人空間的物件索引：只列私人日誌誕生的物件（同一張表、同一個檢查器）。 */
function jsPrivIndexHtml() {
  const base = oiRows;
  const mine = new Set(jsPrivRows().map(r => r.id));
  oiRows = () => base().filter(r => mine.has(r.id));
  try { return oiMainHtml(); } finally { oiRows = base; }
}
const jsBaseOiInsp = oiInspHtml;
oiInspHtml = function () {
  if (space !== 'personal') return jsBaseOiInsp();
  const base = oiRows, mine = new Set(jsPrivRows().map(r => r.id));
  oiRows = () => base().filter(r => mine.has(r.id));
  try { return jsBaseOiInsp(); } finally { oiRows = base; }
};

/* ------------------------------------------------------------------ */
/* 左樹：日誌（今天、回顧、物件索引）、團隊、最近、個人                    */
/* ------------------------------------------------------------------ */
const jsBaseTree = jdTreeHtml;
jdTreeHtml = function () {
  if (space === 'personal') return jsPrivTreeHtml();
  return jsBaseTree();
};

/* ------------------------------------------------------------------ */
/* 標題列：日誌 › 回顧、日期列、保存狀態、視圖切換                        */
/* ------------------------------------------------------------------ */
function jsDateHtml() {
  return `<div class="jc-date js-head-x" id="jcDate"><button class="btn sm jc-ico" aria-label="前一天" ${bind('click', () => jcShift(-1))}>${svg('chevronLeft', 13)}</button><b>${space === 'personal' || S.tab === 0 ? S.jday + ' ' + jcWeek(S.jday) : jdMD(S.jday) + ' ' + jcWeek(S.jday)}</b><button class="btn sm jc-ico" aria-label="後一天" ${bind('click', () => jcShift(1))}>${svg('chevronRight', 13)}</button><button class="btn sm jc-ico jc-dp-btn${jcPickerOn ? ' on' : ''}" aria-label="選擇日期" aria-expanded="${jcPickerOn ? 'true' : 'false'}" title="選擇日期" ${bind('click', () => jcTogglePicker())}>${svg('calendar', 13)}</button>${S.jday !== TODAY ? `<button class="btn sm jc-today" aria-label="回到今天" ${bind('click', () => jcToday())}>${svg('rotate', 12)} 回到今天</button>` : ''}${jcPickerHtml()}</div>`;
}
function jsSegHtml(items) {
  if (!items || !items.length) return '';
  return `<div class="jd-seg js-seg" role="group" aria-label="視圖">${items.map(x => `<button type="button" class="${x.on ? 'on' : ''}" aria-pressed="${x.on}" data-js-view="${esc(x.k)}" ${bind('click', () => x.run())}>${esc(x.label)}</button>`).join('')}</div>`;
}
const jsBaseEnhance = enhanceView;
enhanceView = function () {
  jsBaseEnhance();
  root.querySelectorAll('.js-head-x').forEach(e => e.remove());
  const head = root.querySelector('.wbhead'), tabs = root.querySelector('#tabs');
  const shell = S.wb === 'journal' && (space === 'personal' || S.tab >= 1);
  if (tabs) tabs.classList.toggle('js-hide', shell);
  if (!head || S.wb !== 'journal') return;
  head.classList.add('jc-head');
  // 全站逾期橫幅在日誌裡不另佔一列（J-01、J-17）：合併進小提示與「回覆」的紅色計數。
  if (shell) { const alarm = root.querySelector('#rqAlarm'); if (alarm) alarm.innerHTML = ''; }
  const name = root.querySelector('#wbName'), rule = root.querySelector('#wbRule');
  if (!shell) return;
  if (name) name.textContent = space === 'personal' ? '日誌' : '日誌';
  if (rule) { rule.textContent = ''; rule.classList.remove('jc-started'); }
  root.querySelector('#jcDate')?.remove();
  const crumb = space === 'personal' ? (S.tab === 0 ? '' : '› ' + JS_TAB_NM[S.tab]) : '› ' + JS_TAB_NM[S.tab];
  let mid = crumb ? `<span class="js-crumb js-head-x">${esc(crumb)}</span>` : '';
  mid += jsDateHtml();
  if (space === 'personal') mid += `<span class="js-private js-head-x" title="只有你看得到；同事、負責人與公司 AI 都看不到">${svg('lock', 11)} 私人 · 不分享</span>`;
  name?.insertAdjacentHTML('afterend', mid);
  const seg = S.tab === 1 ? jrViewSeg() : S.tab === 2 ? oiViewSeg() : S.tab === 3 ? [['day', '今天'], ['week', '本週']].map(([k, label]) => ({ k, label, on: JSH.tmSpan === k, run: () => { JSH.tmSpan = k; render(); } })) : [];
  head.insertAdjacentHTML('beforeend', `<div class="js-hr js-head-x">${jrSyncBar()}${jsSegHtml(seg)}</div>`);
};
/* 日誌頁的日期抽屜（今天分頁的 #jcDate 是 journal-cockpit 畫的，這裡最後一個處理）在手機上要擺進可視範圍。 */
const jsBaseEnhance2 = enhanceView;
enhanceView = function () { jsBaseEnhance2(); jsPlacePicker(); };
/**
 * 手機的日期抽屜（J-17 ③）：整個抽屜都要在可視範圍裡、而且不被底部兩列（觸發字＋四段）蓋住，
 * 太高就抽屜裡面捲動。position:fixed 在這裡相對的是有 backdrop-filter 的主容器、不是視窗，
 * 所以先量出那個容器的上緣，再換算成要給的 top。
 */
function jsPlacePicker() {
  const el = root.querySelector('#jcPicker');
  if (!el) return;
  if (!jsPhone()) { ['top', 'max-height'].forEach(k => el.style.removeProperty(k)); return; }
  const vh = doc.defaultView?.innerHeight || 800;
  el.style.setProperty('top', '0px', 'important');
  const cbTop = el.getBoundingClientRect().top;
  const bar = root.querySelector('.js-mbar');
  const barTop = bar && bar.offsetParent !== null ? bar.getBoundingClientRect().top : vh;
  const bottom = Math.min(vh, barTop > 0 ? barTop : vh) - 8;
  const top = Math.min(56, Math.max(8, bottom - 360));
  el.style.setProperty('top', Math.round(top - cbTop) + 'px', 'important');
  el.style.setProperty('max-height', Math.max(200, Math.round(bottom - top)) + 'px', 'important');
  el.dataset.jsPlaced = top + ',' + bottom;
}
if (doc.defaultView) doc.defaultView.addEventListener('resize', () => jsPlacePicker(), { signal: controller.signal });
/* 換空間、換人時收起右側的 AI 分頁與選中的同事 */
const jsBaseSwitchUser = switchUser;
switchUser = function () { JSH.tmSel = ''; JSH.side = 'main'; JSH.closeOpen = false; return jsBaseSwitchUser(); };
const jsBaseSwitchSpace = switchSpace;
switchSpace = function (next) { JSH.side = 'main'; return jsBaseSwitchSpace(next); };

/* ------------------------------------------------------------------ */
/* J-16 成員視角：看不到的交易顯示鎖頭佔位，不是「已刪除」                 */
/* ------------------------------------------------------------------ */
function jsTxnHidden(rid) {
  if (isOwner()) return false;
  const t = TX(rid);
  return !t || (typeof canSeeTxn === 'function' && !canSeeTxn(t));
}
const jsBaseObjHtml = objHtml;
objHtml = function (b) {
  const o = (b && b.obj) || {};
  if (o.ty === 'txn' && jsTxnHidden(o.rid)) return `<div class="eb-obj js-deny" data-js-deny title="這筆屬於公司層級，請負責人提供">${svg('lock', 12)}<span>交易 · 你沒有權限看這筆（公司層級）</span></div>`;
  return jsBaseObjHtml(b);
};
const jsBaseObjName = jcObjName;
jcObjName = function (o) { return o && o.ty === 'txn' && jsTxnHidden(o.rid) ? '你沒有權限看這筆' : jsBaseObjName(o); };

/* ------------------------------------------------------------------ */
/* J-17 手機：底部四段、鍵盤上方觸發字列、日期抽屜                       */
/* ------------------------------------------------------------------ */
JD.mob = 'me';
function jsMobSet(k) {
  if (jdComposing()) return;
  JD.mob = k;
  if (k === 'peer') JD.side = 'peer';
  else if (k === 'today' || k === 'reply') JD.side = k;
  jdRender();
  const side = root.querySelector('#jdSide .jc-side-b:not([hidden])');
  if (side) side.scrollTop = 0;
}
function jsMobileBar() {
  if (space !== 'team') return '';
  const peer = jcPeer(), late = rqLate().length, pend = late + rqToMe().filter(r => rqState(r) !== 'late').length;
  const seg = [['me', '我'], ...(peer ? [['peer', jcShort(peer)]] : []), ['today', '今天'], ['reply', '回覆']];
  const keys = [['#', '#'], ['@', '@'], ['?@', '?@'], ['!', '!'], ['/', '/']];
  // 主畫面捲動區有 backdrop-filter（fixed 會跟著它跑），所以底部兩列用 sticky 貼在可視範圍底部。
  return `<div class="js-mbar" data-mob="${JD.mob || 'me'}"><div class="js-mkeys" data-js-mkeys role="toolbar" aria-label="插入觸發字">${keys.map(([k, l]) => `<button type="button" data-js-key="${esc(k)}" ${jdKeep()} ${bind('click', () => jsMobKey(k))}>${esc(l)}</button>`).join('')}<button type="button" data-js-key="file" ${jdKeep()} ${bind('click', () => astOpenPicker(''))}>附件</button></div>
    <nav class="js-mnav" data-js-mnav aria-label="切換">${seg.map(([k, l]) => `<button type="button" class="${(JD.mob || 'me') === k ? 'on' : ''}" aria-pressed="${(JD.mob || 'me') === k}" data-js-mob="${k}" ${bind('click', () => jsMobSet(k))}>${esc(l)}${k === 'reply' && pend ? ` <em class="${late ? 'warn' : ''}">${pend}</em>` : ''}</button>`).join('')}</nav></div>`;
}
/** 觸發字插在游標所在那一行的游標位置；沒有游標就接在最後一行（insertAt）。 */
function jsMobKey(k) {
  const a = shadow.activeElement;
  if (a && a.classList && a.classList.contains('eb-tx') && a.closest('#doc')) {
    const sel = selection();
    if (sel && sel.rangeCount) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(doc.createTextNode(k));
      range.collapse(false);
      a.dispatchEvent(new (doc.defaultView.Event)('input', { bubbles: true }));
      return;
    }
  }
  insertAt(k === '?@' ? '?' : k);
}
/* 手機的日期：日曆變成底部抽屜，多一條週條與最近幾天。 */
const jsBasePicker = jcPickerHtml;
jcPickerHtml = function () {
  const html = jsBasePicker();
  if (!html || !jsPhone()) return html;
  const week = [];
  for (let i = -3; i <= 3; i++) week.push(dadd(S.jday, i));
  const strip = `<div class="js-wstrip">${week.map(d => `<button type="button" class="${d === S.jday ? 'on' : ''}${jdWrittenBy(d).length ? ' has' : ''}" data-js-wday="${d}" ${bind('click', () => jcPickDay(d))}><span>${jcWeek(d).slice(1)}</span><b>${+d.slice(8, 10)}</b></button>`).join('')}</div>`;
  const recent = [1, 2, 3].map(n => dadd(TODAY, -n)).map(d => { const s = jdDaySummary(d); return `<button type="button" class="js-recent" ${bind('click', () => jcPickDay(d))}><b>${jdMD(d)} ${jcWeek(d)}</b><span>${esc(s.first ? s.first.slice(0, 24) : s.line)}</span></button>`; }).join('');
  return html.replace('<div class="jc-dp-h">', `<div class="js-sheet-h">跳到哪一天</div>${strip}<div class="js-recents">${recent}</div><div class="jc-dp-h">`);
};
