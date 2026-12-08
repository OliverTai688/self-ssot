/* ==================================================================
   全域外殼（新版介面第 24 輪 · docx G-01～G-06、G-12～G-14、G-16）

   最後載入，只改外框，不改各模組的畫面：
   - G-01 四區：左軌（圓展＋建立＋六模組＋搜尋＋通知＋空間＋頭像）｜左樹｜中間｜右側檢查器。
     頂列拿掉；頁頂改成「模組 › 頁」麵包屑，右上是存檔狀態＋視圖切換。
     原本的 #tabs 與 #wbName 仍留在 DOM 裡當「這個模組有哪些頁」的來源（很多模組自己會改它），
     但不顯示；左樹、麵包屑下拉、視圖切換都是點回同一顆分頁按鈕，行為完全相同。
   - G-02 模組徽章三色、hover 小卡、回到上次位置（存在個人設定 nav.last，跨裝置）、⌘1–6。
   - G-03 建立選單（小浮層，C）。G-04 ⌘K 面板（舊名稱轉址、預覽、群組、⇧Enter／⌘Enter／Tab）。
   - G-05 通知浮層。G-06 帳號選單（往上展開）。G-12 圓展｜個人（⌘⇧S）。
   - G-13 存檔狀態膠囊。G-14 頂端警示列（一次一則，+N）。G-16 右側檢查器三分頁容器。
   顏色只用 token（var(--x, fallback)），圖示只用 svg()。
   ================================================================== */

I.search ??= '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>';
I.panelRight ??= '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>';
I.repeat ??= '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>';
I.wrench ??= '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>';
I.eye ??= '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>';
I.keyboard ??= '<path d="M10 8h.01M12 12h.01M14 8h.01M16 12h.01M18 8h.01M6 8h.01M7 16h10M8 12h.01"/><rect width="20" height="16" x="2" y="4" rx="2"/>';
I.logOut ??= '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>';
I.messageSquare ??= '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>';
I.receipt ??= '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>';
I.bot ??= '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2"/>';
I.minus ??= '<path d="M5 12h14"/>';

const GS = {
  wide: true, dock: false, itab: 'insp', ihide: false,
  last: {}, pop: null, popAnchor: null, ntFilter: 'all', conflicts: [], rejected: [], rejAt: 0, paneKey: '', edits: {}, inMerge: false, flushWanted: false,
  ckGroup: 'all', recent: [], syncing: false, syncQueued: false,
  alertIdx: 0, alertOpen: '', saveAt: 0, gPending: 0
};
const GS_LAST_KEY = 'nav.last';
const gsMedia = q => { try { return doc.defaultView && doc.defaultView.matchMedia ? doc.defaultView.matchMedia(q).matches : null; } catch { return null; } };
const gsIsWide = () => gsMedia('(min-width: 1101px)') !== false;
const gsCanDock = () => gsMedia('(min-width: 1280px)') === true;
const gsHost = wb => (typeof POLISH_HOST !== 'undefined' && POLISH_HOST[wb]) || wb;
const gsModName = () => {
  if (space !== 'team') return '個人空間';
  const w = WB.find(x => x.id === gsHost(S.wb));
  return w ? w.nm : '';
};
const gsTxt = el => (el ? el.textContent : '').replace(/\s+/g, ' ').trim();
const gsLabel = el => {
  if (!el) return '';
  const b = el.querySelector(':scope > b');
  if (b) return gsTxt(b);
  const span = el.querySelector(':scope > span');
  if (span && el.classList.contains('om-ti')) return gsTxt(span);
  return gsTxt(el).replace(/\s*\d+$/, '').replace(/\s*!\d+$/, '');
};
/** 觸控裝置不開 hover 小卡（iPhone 點一下會先補一個 mouseenter，小卡就蓋住左軌）：
 *  (hover: none) 的裝置，或剛剛才有過非滑鼠的按壓，都當成觸控。 */
const gsNoHover = () => gsMedia('(hover: none)') === true || Date.now() - (GS.touchAt || 0) < 1500;
const gsTyping = t => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
const gsOrgShort = () => {
  const full = (typeof settingValue === 'function' && settingValue('org.displayName')) || '圓展 Operating System';
  return String(full).trim().split(/\s+/)[0] || '圓展';
};

/* ------------------------------------------------------------------ */
/* G-01 外框：搬動既有的元素，不重做它們的行為                           */
/* ------------------------------------------------------------------ */
(function gsMount() {
  const app = root.querySelector('.app');
  const rail = root.querySelector('#rail');
  const main = root.querySelector('.main');
  if (!app || !rail || !main) return;
  root.classList.add('gs-on');
  app.classList.add('gs-app');
  const col = doc.createElement('aside');
  col.className = 'gs-rail';
  col.setAttribute('aria-label', '全域導覽');
  app.insertBefore(col, rail);
  col.insertAdjacentHTML('afterbegin', `<div class="gs-brand" title="${esc((typeof settingValue === 'function' && settingValue('org.displayName')) || '')}">${esc(gsOrgShort())}</div>`);
  col.appendChild(rail);
  const tools = doc.createElement('div');
  tools.className = 'gs-tools';
  col.appendChild(tools);
  // ⌘K 搜尋框（.omni）→ 左軌「搜尋 ⌘K」
  const omni = root.querySelector('.omni');
  if (omni) {
    omni.classList.add('gs-tool');
    omni.setAttribute('aria-label', '搜尋（⌘K）');
    omni.innerHTML = `${svg('search', 17)}<span class="gs-tl">搜尋</span><kbd>⌘K</kbd>`;
    tools.appendChild(omni);
  }
  // 通知鈴 → 左軌「通知」
  const bell = root.querySelector('#noticeBtn');
  if (bell) {
    bell.className = 'gs-tool gs-bell';
    bell.innerHTML = `${svg('bell', 17)}<span class="gs-tl">通知</span><i class="n" id="noticeN">0</i>`;
    tools.appendChild(bell);
  }
  tools.insertAdjacentHTML('beforeend', `<div class="gs-space" role="group" aria-label="切換空間（⌘⇧S）"><button type="button" data-gs-space="team" title="圓展空間（⌘⇧S）">圓展</button><button type="button" data-gs-space="personal" title="個人空間：只有你看得到（⌘⇧S）· 打到一半的字會先存好">個人</button></div>`);
  tools.querySelectorAll('[data-gs-space]').forEach(b => {
    b.addEventListener('click', () => gsSwitchSpace(b.dataset.gsSpace));
    let t = 0;
    b.addEventListener('mouseenter', () => { clearTimeout(t); if (gsNoHover()) return; t = setTimeout(() => { if (!gsNoHover()) gsSpaceCard(b); }, 380); });
    b.addEventListener('mouseleave', () => { clearTimeout(t); if (GS.pop === 'card' && GS.popAnchor === b) gsClosePop(); });
  });
  // 使用者按鈕 → 左軌最下方頭像
  const user = root.querySelector('#userBtn');
  if (user) { user.classList.add('gs-user'); tools.appendChild(user); }
  // 左樹欄
  const tree = doc.createElement('nav');
  tree.className = 'gs-tree';
  tree.id = 'gsTree';
  tree.setAttribute('aria-label', '這個模組裡的位置');
  app.insertBefore(tree, main);
  // 中間面板頂端的警示列
  const surface = root.querySelector('#surface');
  if (surface) {
    const alert = doc.createElement('div');
    alert.className = 'gs-alert';
    alert.id = 'gsAlert';
    surface.insertBefore(alert, surface.firstChild);
  }
  // 右側檢查器：三個分頁＋空狀態
  const drawer = root.querySelector('#drawer');
  if (drawer) {
    drawer.insertAdjacentHTML('afterbegin', `<div class="gs-itabs" role="tablist" aria-label="右側檢查器"><button type="button" role="tab" data-gs-itab="insp">檢查器</button><button type="button" role="tab" data-gs-itab="ai">AI</button><button type="button" role="tab" data-gs-itab="log">紀錄</button><span class="gs-isp"></span><button type="button" class="gs-ix" data-gs-ifold title="收合（⌘\\）" aria-label="收合右側檢查器">${svg('panelRight', 15)}</button></div>`);
    drawer.insertAdjacentHTML('beforeend', `<div class="gs-ihost" id="gsIHost"></div><div class="gs-ipane" id="gsIPane"></div><div class="gs-iempty">${svg('panelRight', 26)}<b>選一列，細節會在這裡展開</b><span><kbd>J</kbd><kbd>K</kbd> 上下移動　<kbd>Enter</kbd> 前往</span></div>`);
    drawer.querySelectorAll('[data-gs-itab]').forEach(b => b.addEventListener('click', () => gsSetITab(b.dataset.gsItab)));
    // G-16 ④：左邊緣把手拖寬（300～640px），寬度只在這個分頁有效。
    // 第 26 輪 V14：把手放在檢查器最後面（絕對定位，位置不變）：打開檢查器時的第一個焦點不會落在把手上，Tab 最後才到它。
    drawer.insertAdjacentHTML('beforeend', '<div class="gs-igrip" role="separator" aria-orientation="vertical" aria-label="拖曳調整右側檢查器寬度" tabindex="0"></div>');
    const grip = drawer.querySelector('.gs-igrip');
    const setW = w => root.style.setProperty('--gs-insp-w', Math.round(Math.max(300, Math.min(640, w))) + 'px');
    grip.addEventListener('pointerdown', e => {
      e.preventDefault();
      const vw = (doc.defaultView && doc.defaultView.innerWidth) || 1440;
      const move = ev => setW(vw - ev.clientX - 12);
      const up = () => { doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerup', up); };
      doc.addEventListener('pointermove', move);
      doc.addEventListener('pointerup', up);
    });
    grip.addEventListener('keydown', e => {
      const cur = parseInt(getComputedStyle(root).getPropertyValue('--gs-insp-w'), 10) || 360;
      if (e.key === 'ArrowLeft') { e.preventDefault(); setW(cur + 24); }
      if (e.key === 'ArrowRight') { e.preventDefault(); setW(cur - 24); }
    });
    drawer.querySelector('[data-gs-ifold]')?.addEventListener('click', () => gsToggleInspector());
  }
  // ⌘K 面板：標題列（搜尋圖示＋群組）、清單＋預覽、底部快捷鍵
  const ck = root.querySelector('#cmdkWrap .cmdk'), input = root.querySelector('#cmdkInput'), list = root.querySelector('#cmdkList'), foot = root.querySelector('#cmdkWrap .cmdk-foot');
  if (ck && input && list) {
    ck.classList.add('gs-ck');
    const head = doc.createElement('div');
    head.className = 'gs-ck-h';
    head.innerHTML = svg('search', 18);
    ck.insertBefore(head, input);
    head.appendChild(input);
    head.insertAdjacentHTML('beforeend', `<span class="gs-ck-g" role="group" aria-label="群組（Tab 切換）">${[['all', '全部'], ['obj', '物件'], ['act', '動作']].map(([k, nm]) => `<button type="button" data-gs-ck="${k}">${nm}</button>`).join('')}</span>`);
    head.querySelectorAll('[data-gs-ck]').forEach(b => b.addEventListener('click', () => { GS.ckGroup = b.dataset.gsCk; cmdkSel = 0; filterCmdk(input.value); input.focus(); }));
    const body = doc.createElement('div');
    body.className = 'gs-ck-b';
    ck.insertBefore(body, list);
    body.appendChild(list);
    body.insertAdjacentHTML('beforeend', '<aside class="gs-ck-p" id="gsCkPrev" aria-live="polite"></aside>');
    body.insertAdjacentHTML('afterend', '<div class="gs-ck-hint" id="gsCkHint">輸入 &gt; 只找動作　輸入 # 只找物件</div>');
    if (foot) foot.innerHTML = '<span><kbd>↑↓</kbd> 選擇</span><span><kbd>Enter</kbd> 前往</span><span><kbd>⇧Enter</kbd> 在檢查器打開</span><span><kbd>⌘Enter</kbd> 建立</span><span><kbd>Tab</kbd> 切換群組</span><span><kbd>esc</kbd> 關閉</span>';
    input.addEventListener('keydown', gsCmdkKey);
  }
  // 頁頂：麵包屑在左、存檔狀態＋視圖切換在右
  const head = root.querySelector('.wbhead');
  if (head) head.classList.add('gs-head');
  // 上次位置：個人設定（跨裝置）
  try {
    const raw = SETTINGS && SETTINGS.personal && SETTINGS.personal[GS_LAST_KEY];
    if (typeof raw === 'string' && raw) GS.last = JSON.parse(raw) || {};
  } catch { GS.last = {}; }
  // 只有一個 #inner 的觀察者：模組自己重畫（不經過 render）時，左樹與視圖切換照樣搬到外框。
  const inner = root.querySelector('#inner');
  // 只在「版面結構」變了才對外框（換頁、左樹／檢查器／視圖切換重畫）；打字、提及清單、留言這些小更新不必
  const GS_STRUCT = 'nav.om-tree, aside.ssot-insp, .ssot-split, .op-shell, .pmd-top, .ssot-seg, .sr-head-r, .om-head';
  const structural = m => m.target === inner || [...m.addedNodes, ...m.removedNodes].some(n => n.nodeType === 1 && (n.matches?.(GS_STRUCT) || !!n.querySelector?.(GS_STRUCT)));
  if (inner) new MutationObserver(ms => { if (ms.some(structural)) gsQueueSync(); }).observe(inner, { childList: true, subtree: true });
  if (doc.defaultView) doc.defaultView.addEventListener('resize', () => {
    if (gsIsWide() !== GS.wide || gsCanDock() !== GS.dock) render();
  }, { signal: controller.signal });
})();

/* ------------------------------------------------------------------ */
/* 頁面入口：#tabs 裡每一顆分頁（金流是「面」＋目前那一面的子分頁）         */
/* ------------------------------------------------------------------ */
function gsEntries() {
  const tabs = root.querySelector('#tabs');
  if (!tabs) return [];
  const faces = [...tabs.querySelectorAll('.cf-face')];
  if (faces.length) {
    const subs = [...tabs.querySelectorAll('.cf-subtabs .tab')];
    return faces.map(f => ({
      label: gsLabel(f), el: f, on: f.classList.contains('on'), count: gsTxt(f.querySelector('.cf-bdg')),
      subs: f.classList.contains('on') && subs.length > 1 ? subs.map(s => ({ label: gsLabel(s), el: s, on: s.classList.contains('on') })) : []
    }));
  }
  return [...tabs.querySelectorAll('.tab')].map(t => ({ label: gsLabel(t), el: t, on: t.classList.contains('on'), button: t.tagName === 'BUTTON', count: '', subs: [] }));
}
/** 依序攤平：麵包屑下拉與檢查腳本都用這份（每一個能到的頁）。 */
function gsFlatEntries() {
  const out = [];
  gsEntries().forEach(e => { out.push(e); e.subs.forEach(s => out.push({ ...s, parent: e.label })); });
  return out;
}
/** 營運的總表／今天／日曆／熱力／甘特是同一份資料的不同看法：放右上視圖切換（G-01 ③）。 */
const GS_VIEW_TABS = { operating: { 總表: '表格', 今天: '今天', 日曆: '日曆', 熱力: '熱力', 甘特: '甘特' } };
function gsViewMap() { return space === 'team' ? GS_VIEW_TABS[gsHost(S.wb)] || null : null; }

function gsGo(el) {
  gsClosePop();
  if (el && typeof el.click === 'function') el.click();
}

/* ------------------------------------------------------------------ */
/* 每次畫完（render、模組自己重畫）都對一次外框                           */
/* ------------------------------------------------------------------ */
function gsQueueSync() {
  if (GS.syncing || GS.syncQueued) return;
  GS.syncQueued = true;
  Promise.resolve().then(() => { GS.syncQueued = false; gsSync(); });
}
function gsSync() {
  if (GS.syncing) return;
  GS.syncing = true;
  try {
    GS.wide = gsIsWide();
    GS.dock = gsCanDock() && S.wb !== 'journal' && !GS.ihide;
    root.classList.toggle('gs-jn', S.wb === 'journal');
    root.classList.toggle('gs-personal', space !== 'team');
    gsPaintTree();
    gsPaintHead();
    gsPaintAlert();
    gsPaintRail();
    gsPaintInspector();
    if (GS.conflicts.length || GS.rejected.length) gsMarkRows();
  } finally { GS.syncing = false; }
}

function gsPaintTree() {
  const col = root.querySelector('#gsTree');
  if (!col) return;
  let own = root.querySelector('#inner .op-shell > nav.om-tree, #inner nav.om-tree.jd-tree');
  // 已經搬出來的樹：它原本所在的那一頁還在 #inner 裡，就是同一棵。
  if (!own && GS.ownTree && GS.ownTree.parentElement === col && GS.ownFrom && GS.ownFrom.isConnected && root.querySelector('#inner')?.contains(GS.ownFrom)) own = GS.ownTree;
  const views = gsViewMap();
  const entries = gsEntries().filter(e => e.button !== false && !(views && views[e.label]));
  if (own && GS.wide) {
    if (own.parentElement !== col) {
      GS.ownFrom = own.parentElement;
      GS.ownFrom?.classList.add('gs-treeless');
      GS.ownTree = own;
      col.replaceChildren(own);
    }
    // 模組自己的左樹沒有列到的分頁，補在最後（點了等於按那顆分頁）。
    own.querySelector('.gs-tx')?.remove();
    const names = [...own.querySelectorAll('.om-ti, .om-th')].map(gsLabel);
    // 日誌的左樹本身就是完整的入口（今天／回顧／物件索引／團隊、私人空間的那一套），不補。
    let extra = S.wb === 'journal' ? [] : entries.filter(e => !names.some(n => n && (n === e.label || n.includes(e.label))));
    // 第 49b 輪（P-01，Owner #72）：專案左樹已經有「承諾」（點進去分頁列就是內部／外部承諾），「頁面」不再重複列。
    if (own.querySelector('[data-pm-tree="commit"]')) extra = extra.filter(e => !/^(內部|外部)承諾$/.test(e.label));
    if (extra.length) {
      const wrap = doc.createElement('div');
      wrap.className = 'gs-tx';
      wrap.innerHTML = `<div class="om-th">頁面</div>`;
      extra.forEach(e => wrap.appendChild(gsTreeBtn(e)));
      own.appendChild(wrap);
    }
    col.hidden = false;
    return;
  }
  if (own && !GS.wide) { col.replaceChildren(); col.hidden = true; return; }
  // 日誌有自己的左樹開關（收起時就不顯示樹，麵包屑下拉仍列出全部分頁）。
  if (S.wb === 'journal' || !GS.wide || entries.length < 2 && !entries.some(e => e.subs.length)) { col.replaceChildren(); col.hidden = true; return; }
  const nav = doc.createElement('div');
  nav.className = 'om-tree gs-gen';
  nav.innerHTML = `<div class="om-th">${esc(gsModName())}</div>`;
  entries.forEach(e => {
    nav.appendChild(gsTreeBtn(e));
    if (e.subs.length) {
      const sub = doc.createElement('div');
      sub.className = 'om-sub';
      e.subs.forEach(s => sub.appendChild(gsTreeBtn(s)));
      nav.appendChild(sub);
    }
  });
  col.replaceChildren(nav);
  col.hidden = false;
}
function gsTreeBtn(e) {
  const b = doc.createElement('button');
  b.type = 'button';
  b.className = 'om-ti' + (e.on ? ' on' : '');
  b.dataset.gsTab = e.label;
  b.innerHTML = `<span>${esc(e.label)}</span>${e.count ? `<em>${esc(e.count)}</em>` : ''}`;
  b.addEventListener('click', () => gsGo(e.el));
  return b;
}

/** 麵包屑：模組 › 左樹選中的那一項（或分頁）；最後一段可以下拉，列出這個模組的每一頁。 */
function gsCrumbParts() {
  const parts = [];
  if (space !== 'team') {
    parts.push(S.wb === 'pai' ? '個人 AI' : '私人日誌');
    if (S.wb === 'journal') parts.push(jdMDSafe(S.jday));
    return parts;
  }
  // 專案 › 檔案（pm-files）：左樹欄換成資料夾樹，位置以頁內麵包屑為準（專案 › 柏翰 › 檔案 › 雲端資料夾 › …）；
  // 頁內那一條藏起來（只留一條），段落搬到外殼麵包屑，能點的段落照樣能點（第 33 輪）。
  const pmf = gsPmfCrumb();
  if (pmf) return pmf.map(x => x.label);
  const tree = root.querySelector('#gsTree:not([hidden]) .om-tree') || root.querySelector('#inner nav.om-tree');
  const on = tree ? [...tree.querySelectorAll('.om-ti.on')].filter(b => !b.closest('.gs-tx')) : [];
  if (on.length) on.forEach(b => parts.push(gsLabel(b)));
  const flat = gsEntries();
  const tab = flat.find(e => e.on);
  if (!on.length && tab) parts.push(tab.label);
  if (tab && tab.subs.length) { const s = tab.subs.find(x => x.on); if (s && !parts.includes(s.label)) parts.push(s.label); }
  if (S.wb === 'journal' && tab) { parts.length = 0; parts.push(tab.label); }
  return parts.filter(Boolean);
}
/** pm-files 頁內麵包屑的段落（第一段「專案」是模組名，外殼自己會寫）；能點的段落帶著原本的按鈕 */
function gsPmfCrumb() {
  if (S.wb !== 'project') return null;
  const nav = root.querySelector('#inner .pmf-top .pmd-crumb');
  if (!nav) return null;
  const segs = [...nav.children].filter(c => c.getAttribute('aria-hidden') !== 'true').map(c => ({ label: gsLabel(c) || (c.textContent || '').trim(), el: c.tagName === 'BUTTON' ? c : null }));
  return segs.slice(1).filter(x => x.label);
}
function jdMDSafe(day) { return typeof jdMD === 'function' ? jdMD(day) : String(day || '').slice(5).replace('-', '/'); }

function gsPaintHead() {
  const head = root.querySelector('.wbhead');
  if (!head) return;
  // 上一次搬到右上的元件（模組的視圖切換、日誌的並排｜專注）先收回來，仍是目前畫面的就再搬一次。
  const oldHr = head.querySelector(':scope > .gs-hr');
  const borrowed = oldHr ? [...oldHr.children].filter(c => !c.classList.contains('gs-save') && !c.classList.contains('gs-views')) : [];
  head.querySelectorAll(':scope > .gs-x').forEach(e => e.remove());
  const parts = gsCrumbParts();
  const mod = gsModName();
  const entries = gsFlatEntries();
  const crumb = doc.createElement('nav');
  crumb.className = 'gs-crumb gs-x';
  crumb.setAttribute('aria-label', '你在哪裡');
  const segs = [mod, ...parts].filter((x, i, a) => x && a.indexOf(x) === i);
  crumb.innerHTML = segs.map((s, i) => {
    const last = i === segs.length - 1;
    const pick = last && entries.length > 1;
    return (i ? `<span class="gs-sep" aria-hidden="true">›</span>` : '') + (pick
      ? `<button type="button" class="gs-cpick" aria-haspopup="menu" title="這個模組的其他頁">${esc(s)}${svg('chevronDown', 13)}</button>`
      : `<span class="gs-cs${i === 0 ? ' gs-cmod' : ''}">${esc(s)}</span>`);
  }).join('');
  // 檔案頁：頁內麵包屑能點的段落（柏翰、檔案、雲端資料夾、上一層資料夾）在外殼麵包屑一樣能點
  const pmfSegs = gsPmfCrumb();
  if (pmfSegs) {
    const spans = [...crumb.querySelectorAll('.gs-cs:not(.gs-cmod)')];
    pmfSegs.forEach((x, i) => {
      const sp = spans[i];
      if (!sp || !x.el || sp.textContent !== x.label) return;
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'gs-cs gs-clink';
      b.textContent = x.label;
      b.addEventListener('click', () => x.el.click());
      sp.replaceWith(b);
    });
  }
  crumb.querySelector('.gs-cpick')?.addEventListener('click', ev => gsOpenPages(ev.currentTarget));
  if (segs.length === 1 && entries.length > 1) {
    crumb.insertAdjacentHTML('beforeend', `<button type="button" class="gs-cpick gs-conly" aria-haspopup="menu" title="這個模組的其他頁" aria-label="這個模組的其他頁">${svg('chevronDown', 13)}</button>`);
    crumb.querySelector('.gs-conly').addEventListener('click', ev => gsOpenPages(ev.currentTarget));
  }
  // 預覽模式縮成麵包屑旁的小標籤（G-14 ④、G-13-b）
  if (initialState.dataSource !== 'database') crumb.insertAdjacentHTML('beforeend', `<span class="gs-preview" title="這個工作台目前不保存資料：重新整理、換裝置或重新部署之後都會回到初始狀態">預覽模式 · 不保存</span>`);
  head.prepend(crumb);
  // 右上：存檔狀態膠囊＋視圖切換
  const right = doc.createElement('div');
  right.className = 'gs-hr gs-x';
  right.innerHTML = `<span class="gs-save" id="gsSave" role="status" aria-live="polite"></span>`;
  right.querySelector('#gsSave').addEventListener('click', ev => gsOpenSave(ev.currentTarget));
  const views = gsViewMap();
  if (views) {
    const seg = doc.createElement('span');
    seg.className = 'ssot-seg gs-views';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', '視圖');
    const ent = gsEntries().filter(e => views[e.label]);
    if (ent.some(e => e.on)) {
      ent.forEach(e => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = e.on ? 'on' : '';
        b.setAttribute('aria-pressed', String(e.on));
        b.dataset.gsView = e.label;
        b.textContent = views[e.label];
        b.addEventListener('click', () => gsGo(e.el));
        seg.appendChild(b);
      });
      right.appendChild(seg);
    }
  }
  // 模組自己畫在內容裡的視圖切換（表格／月曆、表格／依對象）搬到右上（G-01 ⑥：存檔狀態在它左邊）。
  // 檔案頁的「回到 …」（從別處跳進來時）放在右上最前面，頁內那一列藏起來之後才不會不見
  // （同視圖切換：已經搬上來的那一顆，它原本那一列還在畫面上就沿用，重畫外殼時不能弄丟）
  let back = root.querySelector('#inner .pmd-top > .pm-back');
  if (back) { GS.backFrom = back.parentElement; GS.back = back; }
  else if (GS.back && borrowed.includes(GS.back) && GS.backFrom && GS.backFrom.isConnected && root.querySelector('#inner')?.contains(GS.backFrom)) back = GS.back;
  if (back) right.insertBefore(back, right.firstChild);
  let own = [...root.querySelectorAll('#inner .pmd-top .pm-subnav, #inner .pmd-top .pmf-view, #inner .ssot-seg[aria-label="視圖"]:not(.sr-seg), #inner .ssot-seg.fr-view')].find(x => !x.closest('.drawer, .ssot-notes, .pm-side, .jd-side, .jc-side'));
  if (own) { GS.segFrom = own.parentElement; GS.seg = own; }
  else if (GS.seg && borrowed.includes(GS.seg) && GS.segFrom && GS.segFrom.isConnected && root.querySelector('#inner')?.contains(GS.segFrom)) own = GS.seg;
  if (own) right.appendChild(own);
  // 日誌的並排｜專注、回顧的視圖：已經在標題列，排到最右邊。
  head.appendChild(right);
  const fresh = [...head.querySelectorAll(':scope > .jd-seg, :scope > .js-hr')];
  const keep = borrowed.filter(c => (c.classList.contains('jd-seg') || c.classList.contains('js-hr')) && !fresh.some(f => f.className === c.className));
  [...keep, ...fresh].forEach(e => right.appendChild(e));
  gsPaintSave();
}

/* ------------------------------------------------------------------ */
/* 浮層：一次只開一個，點外面或 Esc 關掉                                 */
/* ------------------------------------------------------------------ */
function gsClosePop() {
  root.querySelectorAll('.gs-pop').forEach(e => e.remove());
  if (GS.popAnchor) GS.popAnchor.setAttribute('aria-expanded', 'false');
  GS.pop = null;
  GS.popAnchor = null;
}
/** where：'right'（從左軌往右開）、'up'（從左下往上開）、'below'（往下開） */
function gsOpenPop(kind, anchor, html, where, cls) {
  const again = GS.pop === kind;
  gsClosePop();
  if (again) return null;
  const el = doc.createElement('div');
  el.className = 'gs-pop gs-pop-' + kind + (cls ? ' ' + cls : '');
  el.setAttribute('role', kind === 'pages' || kind === 'create' || kind === 'acct' ? 'menu' : 'dialog');
  el.dataset.gsPop = kind;
  el.innerHTML = html;
  root.appendChild(el);
  GS.pop = kind;
  GS.popAnchor = anchor || null;
  if (anchor) anchor.setAttribute('aria-expanded', 'true');
  gsPlacePop(el, anchor, where);
  return el;
}
function gsPlacePop(el, anchor, where) {
  const vw = (doc.defaultView && doc.defaultView.innerWidth) || 1440, vh = (doc.defaultView && doc.defaultView.innerHeight) || 900;
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 80, right: 160, top: 80, bottom: 100, width: 80 };
  const w = Math.min(el.offsetWidth || 360, vw - 16), h = Math.min(el.offsetHeight || 300, vh - 16);
  let x, y;
  if (where === 'up') { x = r.left; y = r.top - h - 8; }
  else if (where === 'below') { x = r.left; y = r.bottom + 6; }
  else { x = r.right + 8; y = r.top - 8; }
  // 從中間面板開的浮層不蓋到右側檢查器：右緣對齊中間面板
  const main = anchor && anchor.closest ? anchor.closest('.main') : null;
  if (main && where === 'below') { const mr = main.getBoundingClientRect().right - 8; if (x + w > mr) x = mr - w; }
  if (vw <= 760) { x = 8; y = Math.max(8, Math.min(y, vh - h - 8)); }
  x = Math.max(8, Math.min(x, vw - w - 8));
  y = Math.max(8, Math.min(y, vh - h - 8));
  el.style.left = Math.round(x) + 'px';
  el.style.top = Math.round(y) + 'px';
  el.style.maxHeight = (vh - 16) + 'px';
}
listen('pointerdown', e => { if (e.pointerType && e.pointerType !== 'mouse') GS.touchAt = Date.now(); }, );
listen('touchstart', () => { GS.touchAt = Date.now(); });
listen('mousedown', e => {
  if (!GS.pop) return;
  const t = e.target;
  if (t && t.closest && (t.closest('.gs-pop') || (GS.popAnchor && GS.popAnchor.contains(t)))) return;
  gsClosePop();
});

/** 麵包屑下拉：這個模組的每一頁（含原本分頁列上的全部分頁）。 */
function gsOpenPages(anchor) {
  const flat = gsFlatEntries().filter(e => e.button !== false || e.on);
  const html = `<div class="gs-ph">${esc(gsModName())}</div>` + flat.map((e, i) => `<button type="button" role="menuitem" class="gs-pi${e.on ? ' on' : ''}${e.parent ? ' sub' : ''}" data-gs-page="${i}">${esc(e.label)}${e.on ? svg('check', 14) : ''}</button>`).join('');
  const el = gsOpenPop('pages', anchor, html, 'below');
  if (!el) return;
  el.querySelectorAll('[data-gs-page]').forEach(b => b.addEventListener('click', () => gsGo(flat[+b.dataset.gsPage].el)));
  el.querySelector('.gs-pi.on, .gs-pi')?.focus();
}

/* ------------------------------------------------------------------ */
/* G-13 存檔狀態膠囊                                                     */
/* ------------------------------------------------------------------ */
function gsSaveState() {
  if (initialState.dataSource !== 'database' || typeof OP_LIVE === 'undefined' || !OP_LIVE) return { k: 'preview', text: '' };
  const online = !(doc.defaultView && doc.defaultView.navigator && doc.defaultView.navigator.onLine === false);
  if (!online) return { k: 'offline', text: '離線 · 改動留在這台電腦' };
  const q = typeof OP_QUEUE !== 'undefined' ? OP_QUEUE.length : 0;
  // 逐筆的衝突與被拒：使用者處理之前一直留著（不會被下一次「已保存」蓋掉）
  if (GS.conflicts.length || GS.rejected.length) {
    const parts = [];
    if (GS.rejected.length) parts.push(GS.rejected.length + ' 筆沒存進去');
    if (GS.conflicts.length) parts.push(GS.conflicts.length + ' 筆衝突');
    return { k: GS.rejected.length ? 'error' : 'conflict', text: parts.join(' · ') };
  }
  const note = typeof OP_STATUS_NOTE === 'string' ? OP_STATUS_NOTE : '';
  switch (OP_STATUS) {
    case 'sending': return { k: 'sending', text: '保存中…' };
    case 'error': return { k: 'error', text: (q ? q + ' 筆沒存進去' : '沒存進去'), note };
    case 'conflict': return { k: 'conflict', text: '有衝突', note };
    case 'stale': return { k: 'stale', text: '有新變更', note };
    default: return q ? { k: 'sending', text: q + ' 筆待送出' } : { k: 'idle', text: space !== 'team' ? '已保存 · 只在你的帳號' : '已保存' };
  }
}
function gsPaintSave() {
  const el = root.querySelector('#gsSave');
  if (!el) return;
  const st = gsSaveState();
  el.dataset.state = st.k;
  if (st.k === 'preview') { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  const ic = st.k === 'idle' ? svg('check', 14) : st.k === 'sending' ? svg('refresh', 13) : svg('clock', 13);
  el.innerHTML = `${ic}<span class="gs-st">${esc(st.text)}</span>`;
  el.title = st.note ? st.text + '：' + st.note : st.text;
  el.setAttribute('tabindex', st.k === 'idle' ? '-1' : '0');
  el.setAttribute('role', 'button');
  if (st.k === 'idle') {
    const at = Date.now();
    GS.saveAt = at;
    // 日誌的日期列一直寫「✓ 已保存」（after J-01～J-16，第 27 輪）；其他頁照舊 3 秒後收成勾
    setTimeout(() => { if (GS.saveAt === at && S.wb !== 'journal') el.classList.add('gs-mini'); }, 3000);
  } else el.classList.remove('gs-mini');
}
function gsOpenSave(anchor) {
  const st = gsSaveState();
  if (st.k === 'idle' || st.k === 'preview') return;
  const q = typeof OP_QUEUE !== 'undefined' ? OP_QUEUE.length : 0;
  const n = GS.conflicts.length + GS.rejected.length;
  const rows = [];
  GS.rejected.forEach((x, i) => rows.push(`<div class="gs-sv-r bad"><b>被拒 · ${esc(x.label)}</b><span>${esc(x.reason)}${x.rolledBack ? '　已換回伺服器上的值。' : ''}</span><span class="gs-sv-a"><button type="button" class="btn pri sm" data-gs-rej-go="${i}">去處理</button><button type="button" class="btn sm" data-gs-rej-ok="${i}">知道了</button></span></div>`));
  GS.conflicts.forEach((x, i) => rows.push(`<div class="gs-sv-r warn"><b>衝突 · ${esc(x.label)}</b><span>${esc(x.who)}也改了「${esc(x.fields.map(f => GS_FIELD_NM[f] || f).join('、'))}」：${x.fields.map(f => `${esc(GS_FIELD_NM[f] || f)} ${esc(gsFmtVal(x.theirs[f]))}（你的：${esc(gsFmtVal(x.mine[f]))}）`).join('；')}</span><span class="gs-sv-a"><button type="button" class="btn sm" data-gs-cf-theirs="${i}">${x.self ? '用另一個分頁的' : '用 ' + esc(x.who) + ' 的'}</button><button type="button" class="btn sm" data-gs-cf-mine="${i}">保留我的</button></span></div>`));
  if (!n && st.k === 'error') rows.push(`<div class="gs-sv-r bad"><b>沒存進去</b><span>${esc(st.note || '連線或伺服器沒有回應。你的改動還在這台電腦上。')}</span><span class="gs-sv-a"><button type="button" class="btn pri sm" data-gs-sv="retry">重試</button></span></div>`);
  if (!n && st.k === 'conflict') rows.push(`<div class="gs-sv-r warn"><b>衝突</b><span>${esc(st.note || '有人同時改了同一筆。')}</span><span class="gs-sv-a"><button type="button" class="btn sm" data-gs-sv="merge">載入對方的版本並重送我的</button></span></div>`);
  if (st.k === 'stale') rows.push(`<div class="gs-sv-r warn"><b>有新變更</b><span>${esc(st.note || '另一個席位剛改了資料。')}</span><span class="gs-sv-a"><button type="button" class="btn sm" data-gs-sv="merge">載入最新</button></span></div>`);
  if (st.k === 'offline') rows.push(`<div class="gs-sv-r warn"><b>離線</b><span>連線回來後會自動送出。</span></div>`);
  if (st.k === 'sending' && !n) rows.push(`<div class="gs-sv-r"><b>保存中</b><span>${q} 筆正在送出；超過 15 秒會改成「沒存進去」。</span></div>`);
  const head = n ? `有 ${n} 筆變更需要你看一下` : q ? `${q} 筆還沒存進去` : esc(st.text);
  const el = gsOpenPop('save', anchor, `<div class="gs-ph">${head}</div>${rows.join('')}<div class="gs-sv-f">還有沒存進去的就關分頁，會先問你一聲。</div>`, 'below');
  if (!el) return;
  el.querySelector('[data-gs-sv="retry"]')?.addEventListener('click', () => { gsClosePop(); if (typeof opFlush === 'function') opFlush(); });
  el.querySelector('[data-gs-sv="merge"]')?.addEventListener('click', () => { gsClosePop(); if (typeof opResyncAndFlush === 'function') opResyncAndFlush(); });
  el.querySelectorAll('[data-gs-cf-theirs]').forEach(b => b.addEventListener('click', () => gsResolveConflict(+b.dataset.gsCfTheirs, 'theirs')));
  el.querySelectorAll('[data-gs-cf-mine]').forEach(b => b.addEventListener('click', () => gsResolveConflict(+b.dataset.gsCfMine, 'mine')));
  el.querySelectorAll('[data-gs-rej-ok]').forEach(b => b.addEventListener('click', () => {
    GS.rejected.splice(+b.dataset.gsRejOk, 1);
    // 被拒的都看過了、也沒有待送的：伺服器上的值已經換回來，膠囊回到「已保存」
    if (!GS.rejected.length && OP_STATUS === 'error' && !OP_QUEUE.length) opSetStatus('idle');
    gsAfterSaveChange();
  }));
  el.querySelectorAll('[data-gs-rej-go]').forEach(b => b.addEventListener('click', () => { const x = GS.rejected[+b.dataset.gsRejGo]; gsClosePop(); gsGoRow(x); }));
}
function gsAfterSaveChange() {
  gsClosePop();
  gsMarkRows();
  gsPaintSave();
  const a = root.querySelector('#gsSave');
  if (a && (GS.conflicts.length || GS.rejected.length)) gsOpenSave(a);
}
/** 「去處理」：那一列在畫面上就捲過去、閃一下；不在就打開它的檢查器。 */
function gsGoRow(x) {
  if (!x) return;
  const row = gsRowEl(x.id);
  if (row) { row.scrollIntoView?.({ block: 'center' }); row.classList.add('rq-flash'); setTimeout(() => row.classList.remove('rq-flash'), 1500); row.click(); return; }
  const type = { issues: 'issue', projects: 'project', events: 'event', txns: 'txn' }[x.c];
  if (type && typeof DRAWERS !== 'undefined' && DRAWERS[type]) openDrawer(type, x.id);
}
function gsRowEl(id) {
  if (!id) return null;
  const q = CSS.escape(String(id));
  return root.querySelector(`#inner [data-ssot-key="${q}"], #inner [data-ssot-key$=":${q}"], #inner [data-id="${q}"]`);
}
/** 表格列左邊的色線：紅＝被拒、琥珀＝衝突；hover 看原因。 */
function gsMarkRows() {
  root.querySelectorAll('#inner .gs-rej, #inner .gs-cfl').forEach(r => { r.classList.remove('gs-rej', 'gs-cfl'); if (r.dataset.gsWhy) { r.removeAttribute('title'); delete r.dataset.gsWhy; } });
  const mark = (x, cls, why) => { const r = gsRowEl(x.id); if (r) { r.classList.add(cls); if (!r.title) { r.title = why; r.dataset.gsWhy = '1'; } } };
  GS.rejected.forEach(x => (x.rows || [x]).forEach(y => mark(y, 'gs-rej', '沒存進去：' + x.reason)));
  GS.conflicts.forEach(x => mark(x, 'gs-cfl', '衝突：' + x.who + ' 也改了這一筆'));
}
/* ------------------------------------------------------------------
   G-13 逐欄的衝突與被拒（修正 2）
   - 每一筆排進佇列的修改，記下「改之前的那一列」與「我改了哪些欄位」（GS.edits）。
   - 合併伺服器現況時（409 之後），以伺服器回傳的那一列為準：
       伺服器改了、我沒改的欄位 → 直接併進我這一列（不覆蓋對方）；
       同一個欄位兩邊都改了、而且值不一樣 → 才是衝突，那幾筆命令先扣住不送，等使用者逐筆選。
   - 對方是誰：伺服器記錄的「這一列」最後寫入者（store 回傳的 editors[集合][列 id]，只含看得到的列）；是自己 → 「你在另一個分頁」。
   - 被拒：等送出的回應讀完（runtime._cmdSnapP）再記，按「知道了」才收。
   ------------------------------------------------------------------ */
/* 衝突值的顯示：物件、陣列不要印成 [object Object]（2026-12-07 Owner 回報） */
function gsFmtVal(v) {
  if (v == null || v === '') return '—';
  if (Array.isArray(v)) return v.length ? `${v.length} 段` : '—';
  if (typeof v === 'object') return String(v.st || v.status || v.title || v.t || '（已更新）');
  return String(v);
}
const GS_FIELD_NM = { secs: '內容', agenda: '議題狀態', t: '標題', st: '狀態', due: '期限', owner: '負責人', blocker: '卡點', note: '備註', amt: '金額', d: '日期', p: '專案', title: '標題', text: '內容', size: '大小', prio: '優先', outcome: '預期成果' };
/** stampAuthors／recalcLedger 自動補的欄位：兩個分頁各自算出不同的值不算衝突 */
const GS_AUTO_FIELDS = new Set(['author', 'ledgerRow', 'formulaError', 'formulaLegacy']);
const gsJson = v => JSON.stringify(v === undefined ? null : v);
const gsKey = (c, id) => c + '\u0000' + id;
function gsLocalRow(c, id) {
  const cur = opRead(c);
  if (Array.isArray(cur)) return cur.find(r => identifyRow(c, r) === id) || null;
  return cur && typeof cur === 'object' ? cur[id] || null : null;
}
function gsServerRow(store, c, id) {
  const rows = store && store[c];
  if (Array.isArray(rows)) return rows.find(r => identifyRow(c, r) === id) || null;
  return rows && typeof rows === 'object' ? rows[id] || null : null;
}
/** 這一列最後是誰寫的：store 只對檢視者看得到的列給（editors[集合][列 id]，第 33 輪 E1）；沒有就寫「對方」 */
function gsWho(snap, c, id) {
  const byId = snap && snap.body && snap.body.editors && snap.body.editors[c];
  const e = byId && typeof byId === 'object' && Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : null;
  if (!e || !e.actor) return { name: '對方', self: false };
  if (e.actor === DB.me) return { name: '你在另一個分頁', self: true };
  return { name: person(e.actor), self: false };
}
/** 佇列裡動到這一列的命令（衝突時整筆扣住，同一個動作的其他列一起等） */
function gsCmdsFor(key) { return OP_QUEUE.filter(cmd => (cmd.changes || []).some(ch => gsKey(ch.collection, ch.id) === key)); }
function gsSyncQueuedRow(c, id) {
  const row = gsLocalRow(c, id);
  if (!row) return;
  const key = gsKey(c, id);
  const fix = cmd => (cmd.changes || []).forEach(ch => { if (gsKey(ch.collection, ch.id) === key && ch.op !== 'delete') ch.after = JSON.parse(JSON.stringify(row)); });
  OP_QUEUE.forEach(fix);
  GS.conflicts.forEach(x => (x.cmds || []).forEach(fix));
  // 基準線跟著：否則下一次自動保存會把同一列當成新的修改再送一次
  try { const snap = opSnap(); if (OP_BASELINE && OP_BASELINE[c] && snap[c] && snap[c][id] !== undefined) OP_BASELINE[c][id] = snap[c][id]; } catch { /* 下次自動保存會補上 */ }
}
function gsSetLocalRow(c, id, row) {
  const cur = opRead(c);
  if (Array.isArray(cur)) { const at = cur.findIndex(r => identifyRow(c, r) === id); if (at >= 0) cur[at] = row; else cur.push(row); opWrite(c, cur); }
  else if (cur && typeof cur === 'object') { cur[id] = row; opWrite(c, cur); }
}
function gsResolveConflict(i, pick) {
  const x = GS.conflicts[i];
  if (!x) return;
  GS.conflicts.splice(i, 1);
  const key = gsKey(x.c, x.id);
  const e = GS.edits[key];
  const mineChange = (x.cmds || []).flatMap(cmd => cmd.changes || []).find(ch => gsKey(ch.collection, ch.id) === key && ch.after);
  // 扣住期間如果又合併過一次，畫面上的列可能已經是伺服器版；以扣住的那一份為我的版本
  const row = mineChange ? JSON.parse(JSON.stringify(mineChange.after)) : (gsLocalRow(x.c, x.id) || {});
  // 對方其他欄位的改動一律保留
  for (const f of Object.keys(x.theirs)) if (!(e && e.fields.has(f))) row[f] = JSON.parse(JSON.stringify(x.theirs[f]));
  if (pick === 'theirs') {
    x.fields.forEach(f => { if (x.theirs[f] === undefined) delete row[f]; else row[f] = JSON.parse(JSON.stringify(x.theirs[f])); });
    if (e) x.fields.forEach(f => e.fields.delete(f));
  }
  gsSetLocalRow(x.c, x.id, row);
  if (e) e.before = JSON.parse(JSON.stringify(x.theirs));
  gsSyncQueuedRow(x.c, x.id);
  const keepRow = pick === 'mine' || !!(e && e.fields.size);
  for (const cmd of x.cmds || []) {
    if (!keepRow) cmd.changes = (cmd.changes || []).filter(ch => gsKey(ch.collection, ch.id) !== key);
    if (cmd.changes.length && !OP_QUEUE.includes(cmd)) OP_QUEUE.push(cmd);
  }
  if (!GS.conflicts.length && OP_STATUS === 'conflict') opSetStatus(OP_QUEUE.length ? 'sending' : 'idle');
  render();
  if (OP_QUEUE.length) opFlush();
  gsAfterSaveChange();
}
/** 合併之後：逐列、逐欄位比對伺服器回傳的版本 */
function gsAfterMerge(snap) {
  const store = snap && snap.body && snap.body.store;
  if (!store) return false;
  let touched = false;
  for (const [key, e] of Object.entries(GS.edits)) {
    if (e.deleted || !e.before || !(e.c in store)) continue;
    const srv = gsServerRow(store, e.c, e.id);
    const row = gsLocalRow(e.c, e.id);
    if (!srv || !row) continue;
    const srvChanged = Object.keys(Object.assign({}, srv, e.before)).filter(f => gsJson(srv[f]) !== gsJson(e.before[f]) && f in srv);
    if (!srvChanged.length) continue;
    const clash = srvChanged.filter(f => e.fields.has(f) && gsJson(srv[f]) !== gsJson(row[f]));
    // 對方改、我沒改的欄位：併進來
    for (const f of srvChanged) if (!e.fields.has(f)) { row[f] = JSON.parse(JSON.stringify(srv[f])); touched = true; }
    gsSyncQueuedRow(e.c, e.id);
    if (!clash.length) { e.before = JSON.parse(JSON.stringify(srv)); continue; }
    if (GS.conflicts.some(x => x.c === e.c && x.id === e.id)) continue;
    // 扣住動到這一列的命令，等使用者選
    const cmds = gsCmdsFor(key);
    OP_QUEUE = OP_QUEUE.filter(cmd => !cmds.includes(cmd));
    const who = gsWho(snap, e.c, e.id);
    GS.conflicts.push({ c: e.c, id: e.id, fields: clash, who: who.name, self: who.self, label: String(row.t || row.title || row.text || row.name || e.id).slice(0, 40), theirs: JSON.parse(JSON.stringify(srv)), mine: Object.fromEntries(clash.map(f => [f, row[f]])), cmds });
  }
  return touched;
}
if (typeof opFlush === 'function') {
  const gsBaseFlush = opFlush;
  // 合併進行中先不送：等逐欄比對完、衝突的命令扣住之後才送
  opFlush = function (...a) { if (GS.inMerge) { GS.flushWanted = true; return; } return gsBaseFlush(...a); };
}
if (typeof opMergeRemoteOnce === 'function') {
  const gsBaseMergeOnce = opMergeRemoteOnce;
  opMergeRemoteOnce = async function (options) {
    const t0 = Date.now();
    GS.inMerge = true;
    GS.flushWanted = false;
    let out;
    try { out = await gsBaseMergeOnce(options); } finally { GS.inMerge = false; }
    let snap = null;
    try { snap = await (runtime._storeSnapP || null); } catch { snap = null; }
    if (snap && snap.at >= t0) {
      // 重畫時保留焦點與游標（第 26 輪補缺 26a · V05）；組字中不會走到這裡（合併整個延到組字結束後）
      try { if (gsAfterMerge(snap)) { if (typeof opRenderKeepingFocus === 'function') opRenderKeepingFocus(); else render(); } } catch (err) { console.warn('[shell] field merge failed', err); }
    }
    if (GS.conflicts.length) opSetStatus('conflict', GS.conflicts.length + ' 筆衝突');
    if ((GS.flushWanted || OP_QUEUE.length) && OP_QUEUE.length) opFlush();
    gsMarkRows();
    gsPaintSave();
    return out;
  };
}
/** 被拒：等送出的回應讀完再記，一筆命令一列 */
function gsRecordRejected(snap) {
  if (!snap || !snap.body || !Array.isArray(snap.body.rejected) || !snap.body.rejected.length || snap.at <= (GS.rejAt || 0)) return false;
  GS.rejAt = snap.at;
  const sent = (snap.sent && snap.sent.commands) || [];
  for (const r of snap.body.rejected) {
    const cmd = sent.find(c => c.clientRef === r.clientRef);
    const rows = ((cmd && cmd.changes) || []).map(ch => ({ c: ch.collection, id: ch.id }));
    if (GS.rejected.some(x => x.ref === r.clientRef)) continue;
    const main = rows.find(x => x.c !== 'objectComments') || rows[0] || { c: '', id: '' };
    GS.rejected.push({ ref: r.clientRef, c: main.c, id: main.id, rows, label: String((cmd && (cmd.label || cmd.ent)) || main.id || '這一筆').slice(0, 40), reason: r.message || r.code || '伺服器沒有接受', rolledBack: r.code !== 'apply_failed' });
  }
  return true;
}
if (typeof opSetStatus === 'function') {
  const gsBaseSetStatus = opSetStatus;
  opSetStatus = function (status, note) {
    if (status === 'error' && runtime._cmdSnapP) {
      const p = runtime._cmdSnapP;
      p.then(snap => { if (gsRecordRejected(snap)) { gsMarkRows(); gsPaintSave(); } }).catch(() => {});
    }
    // 送完了的修改不再追蹤（伺服器已經有了，或被拒而換回伺服器的值）
    if (typeof OP_QUEUE !== 'undefined') {
      const pending = opPendingKeys();
      GS.conflicts.forEach(x => (x.cmds || []).forEach(cmd => (cmd.changes || []).forEach(ch => pending.add(gsKey(ch.collection, ch.id)))));
      for (const k of Object.keys(GS.edits)) if (!pending.has(k)) delete GS.edits[k];
    }
    // 還有逐筆衝突沒選：膠囊維持「衝突」
    if (GS.conflicts.length && status === 'idle') return gsBaseSetStatus('conflict', GS.conflicts.length + ' 筆衝突');
    return gsBaseSetStatus(status, note);
  };
}
/* 每一筆排進佇列的修改：記下改之前的那一列與改了哪些欄位 */
if (typeof opEnqueue === 'function') {
  const gsBaseEnqueue = opEnqueue;
  opEnqueue = function (...a) {
    const prev = OP_BASELINE, n0 = OP_QUEUE.length;
    const out = gsBaseEnqueue(...a);
    for (const cmd of OP_QUEUE.slice(n0)) {
      for (const ch of cmd.changes || []) {
        if (ch.collection === 'journal' || ch.collection === 'privateJournal') continue;
        const key = gsKey(ch.collection, ch.id);
        const bs = prev && prev[ch.collection] && prev[ch.collection][ch.id];
        const e = GS.edits[key] || (GS.edits[key] = { c: ch.collection, id: ch.id, before: bs ? JSON.parse(bs) : null, fields: new Set() });
        if (ch.op === 'delete') { e.deleted = true; continue; }
        const after = ch.after || {}, base = e.before || {};
        for (const f of new Set([...Object.keys(after), ...Object.keys(base)])) {
          if (GS_AUTO_FIELDS.has(f) || (f === 'amt' && after.formula)) continue; // 系統自己補的欄位（作者、帳列序號、公式結果）不是「我改的」
          if (gsJson(after[f]) !== gsJson(base[f])) e.fields.add(f);
        }
      }
    }
    return out;
  };
}
if (typeof opPaintStatus === 'function') {
  const gsBasePaintStatus = opPaintStatus;
  opPaintStatus = function () { gsBasePaintStatus(); gsPaintSave(); };
}
if (doc.defaultView) {
  doc.defaultView.addEventListener('online', () => gsPaintSave(), { signal: controller.signal });
  doc.defaultView.addEventListener('offline', () => gsPaintSave(), { signal: controller.signal });
}

/* ------------------------------------------------------------------ */
/* G-14 頂端警示列：一行、一次一則，+N 看其他                            */
/* ------------------------------------------------------------------ */
function gsLateList() {
  if (space !== 'team' || typeof rqLate !== 'function') return [];
  const late = rqLate();
  return [...late.filter(r => r.to === DB.me), ...late.filter(r => r.to !== DB.me)];
}
function gsAlertLine(r) {
  const mine = r.to === DB.me;
  const over = typeof rqOver === 'function' ? rqOver(r) : '';
  return mine ? `逾期 ${over} · ${person(r.from)} 問「${rqText(r)}」` : `逾期 ${over} · 你問 ${rqName(r.to)}「${rqText(r)}」還沒回`;
}
function gsPaintAlert() {
  // Owner #62（2026-12-07）：頂端逾期橫幅照 after 拿掉。逾期改由通知鈴（「要我回」裡的逾期項，可就地回覆）
  // 與各模組列內的逾期標示呈現；#gsAlert 元素留著但一律收起（不佔頁頂，375 寬標題不被蓋住）。
  const el = root.querySelector('#gsAlert');
  if (!el) return;
  el.hidden = true;
  el.innerHTML = '';
  GS.alertIdx = 0;
}
/** G-14 ④：回覆時右側檢查器同時顯示這則請求的來源、位置、狀態、期限。 */
DRAWERS.gsreq = id => {
  const r = rqFind(id);
  if (!r) return { crumb: '請求', title: '這則請求已經不在了', sub: '', body: '', foot: '' };
  const st = rqState(r);
  const due = r.sentAt ? rqStamp(r.sentAt + REPLY_HOURS * HOUR) : '—';
  const row = (k, v) => `<div class="gs-rq-f"><span>${k}</span><b>${v}</b></div>`;
  return {
    crumb: '請求',
    title: esc(rqText(r)),
    sub: '',
    body: `<div class="gs-rq">${row('來自', `${rqAv(r.from)} ${esc(person(r.from))}`)}${row('位置', `<button type="button" class="gs-link" ${bind('click', () => rqJump(r.id))}>${esc(rqSource(r))}</button>`)}${row('狀態', st === 'late' ? `<span class="gs-rq-late">逾期 ${esc(rqOver(r))}</span>` : st === 'replied' ? '已回覆' : '剩 ' + esc(rqLeft(r)))}${row('期限', esc(due))}</div>`,
    foot: ''
  };
};
function gsOpenReply(id, anchor) {
  const r = rqFind(id);
  if (!r) return;
  if (gsCanDock() && S.wb !== 'journal') openDrawer('gsreq', id, true);
  // 打開檢查器會重畫警示列：原本那顆按鈕已經換掉，改對齊新的那一顆
  if (anchor && !anchor.isConnected) anchor = root.querySelector('#gsAlert [data-gs-al="reply"]') || root.querySelector('#noticeBtn') || anchor;
  const dec = r.kind === 'decision' && Array.isArray(r.options) && r.options.length;
  const html = `<div class="gs-ph">回覆 ${esc(person(r.from))}</div><div class="gs-rp-q">${esc(rqText(r))}</div>${dec
    ? `<div class="gs-rp-opts">${r.options.map((o, i) => `<button type="button" class="btn sm" data-gs-opt="${i}">${esc(o)}</button>`).join('')}</div>`
    : `<textarea class="gs-rp-in" rows="3" maxlength="2000" aria-label="回覆內容" placeholder="寫下回覆…">${esc(rqDrafts.get(id) || '')}</textarea><div class="gs-rp-f"><button type="button" class="gs-chip" data-gs-q="好">好</button><button type="button" class="gs-chip" data-gs-q="不用">不用</button><button type="button" class="gs-chip" data-gs-q="ack">我晚點回</button><span class="gs-isp"></span><button type="button" class="btn pri sm" data-gs-send>送出</button></div>`}<div class="gs-rp-n">送出後警示列消失，${esc(person(r.from))} 那一行同步變「已回覆」。</div>`;
  const el = gsOpenPop('reply', anchor, html, 'below');
  if (!el) return;
  const ta = el.querySelector('.gs-rp-in');
  const send = text => { const x = String(text || '').trim(); if (!x) { toast('請先輸入回覆'); return; } rqDrafts.set(id, x); gsClosePop(); rqReply(id); };
  el.querySelectorAll('[data-gs-opt]').forEach(b => b.addEventListener('click', () => { gsClosePop(); rqChoose(id, +b.dataset.gsOpt); }));
  el.querySelectorAll('[data-gs-q]').forEach(b => b.addEventListener('click', () => { if (b.dataset.gsQ === 'ack') { gsClosePop(); rqAck(id); } else send(b.dataset.gsQ); }));
  el.querySelector('[data-gs-send]')?.addEventListener('click', () => send(ta && ta.value));
  if (ta) {
    ta.addEventListener('input', () => rqDrafts.set(id, ta.value));
    ta.addEventListener('keydown', e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(ta.value); } if (e.key === 'Escape') { e.stopPropagation(); gsClosePop(); } });
    setTimeout(() => ta.focus(), 0);
  }
}
function gsOpenDefer(id, anchor) {
  const html = `<div class="gs-ph">寫延後理由</div><textarea class="gs-rp-in" rows="2" maxlength="300" aria-label="延後理由" placeholder="為什麼今天回不了？（每個請求只能延後一次）">${esc(rqDeferDrafts.get(id) || '')}</textarea><div class="gs-rp-f"><span class="gs-isp"></span><button type="button" class="btn pri sm" data-gs-defer>送出</button></div>`;
  const el = gsOpenPop('defer', anchor, html, 'below');
  if (!el) return;
  const ta = el.querySelector('textarea');
  ta.addEventListener('input', () => rqDeferDrafts.set(id, ta.value));
  el.querySelector('[data-gs-defer]').addEventListener('click', () => {
    rqDeferDrafts.set(id, ta.value);
    if (!String(ta.value).trim()) return toast('請寫下延後的理由');
    gsClosePop();
    const stay = rqDeferStay;
    rqDeferStay = true;
    try { rqDefer(id); } finally { rqDeferStay = stay; }
  });
  setTimeout(() => ta.focus(), 0);
}
function gsOpenLateList(anchor) {
  const list = gsLateList();
  const html = `<div class="gs-ph">逾期 ${list.length} 則</div>` + list.map((r, i) => `<button type="button" role="menuitem" class="gs-pi${i === GS.alertIdx ? ' on' : ''}" data-gs-late="${i}"><span class="gs-pi-t">${esc(gsAlertLine(r))}</span></button>`).join('') + `<div class="gs-sv-f"><button type="button" class="gs-link" data-gs-late-all>在 訊號 › 詢問與回覆 全部處理</button></div>`;
  const el = gsOpenPop('late', anchor, html, 'below');
  if (!el) return;
  el.querySelectorAll('[data-gs-late]').forEach(b => b.addEventListener('click', () => { GS.alertIdx = +b.dataset.gsLate; gsClosePop(); gsPaintAlert(); }));
  el.querySelector('[data-gs-late-all]')?.addEventListener('click', () => { gsClosePop(); if (typeof srGo === 'function') srGo('rq'); else nav('signal', 0); });
}
/* 逾期 toast 與警示列重複（G-14 functions_kept：移除）；「還有 N 小時要回覆」的提醒照舊。 */
if (typeof rqPing === 'function') {
  const gsBasePing = rqPing;
  rqPing = function () {
    const base = toast;
    toast = (msg, undo) => (/已逾期/.test(String(msg)) ? undefined : base(msg, undo));
    try { return gsBasePing(); } finally { toast = base; }
  };
}

/* ------------------------------------------------------------------ */
/* G-02 左軌：徽章三色、hover 小卡、上次位置、⌘1–6                       */
/* ------------------------------------------------------------------ */
const gsBaseRenderRail = renderRail;
renderRail = function () {
  gsBaseRenderRail();
  const rail = root.querySelector('#rail');
  if (!rail) return;
  // 空間切換改成左軌下方的分段按鈕（一鍵切換），原本開對話框的「圓展／個人」鈕拿掉。
  rail.querySelectorAll('.rail-i[title="切換個人／圓展空間"]').forEach(b => b.remove());
  if (space !== 'team') {
    const work = rail.querySelector('.polish-work em');
    if (work) work.textContent = '我的工作';
  } else {
    rail.querySelectorAll('.rail-i').forEach(b => { if (gsTxt(b.querySelector('em')) === '文件') b.remove(); });
  }
  rail.querySelectorAll('.rail-sp').forEach((s, i) => { if (i) s.remove(); });
  gsPaintRail();
};
function gsRailButtons() { return [...root.querySelectorAll('#rail .rail-i')].filter(b => b.tagName === 'BUTTON'); }
function gsRailWb(btn) {
  const nm = gsTxt(btn.querySelector('em'));
  const w = WB.find(x => x.nm === nm);
  return w ? w.id : '';
}
function gsSignalCounts() {
  const late = typeof rqLate === 'function' && space === 'team' ? rqLate().length : 0;
  const toMe = typeof rqToMe === 'function' && space === 'team' ? rqToMe().filter(r => rqState(r) !== 'late').length : 0;
  const unread = typeof ntItems === 'function' && space === 'team' ? ntItems().filter(i => !i.seen).length : 0;
  let cands = 0;
  try { if (space === 'team' && typeof srAllRows === 'function' && typeof SR_CHIP_TEST !== 'undefined') cands = srAllRows().filter(SR_CHIP_TEST.cand).length; } catch { cands = 0; }
  return { late, toMe, unread, cands };
}
function gsPaintRail() {
  const rail = root.querySelector('#rail');
  if (!rail) return;
  // 訊號徽章只數訊號：ssot-polish 先前把通知未讀加了進去，通知現在有自己的徽章（G-05）。
  const sig = gsRailButtons().find(b => gsRailWb(b) === 'signal');
  if (sig && typeof ntItems === 'function' && space === 'team' && !sig.dataset.gsNt) {
    const b = sig.querySelector('.bdg');
    const unread = ntItems().filter(i => !i.seen && i.kind !== 'ask').length;
    if (b && unread && !b.classList.contains('rq-bdg') && !b.title) {
      const n = (parseInt(b.textContent, 10) || 0) - unread;
      if (n > 0) b.textContent = String(n); else b.remove();
    }
    sig.dataset.gsNt = '1';
  }
  gsRailButtons().forEach((btn, i) => {
    const wb = gsRailWb(btn);
    const b = btn.querySelector('.bdg');
    if (b) {
      b.classList.remove('gs-b-red', 'gs-b-amber', 'gs-b-gray');
      const red = btn.classList.contains('rq-late') || b.classList.contains('rq-bdg');
      b.classList.add(red ? 'gs-b-red' : wb === 'money' ? 'gs-b-amber' : 'gs-b-gray');
      if (b.textContent.trim() === '0') b.remove();
    }
    if (space === 'team' && i < 6) btn.dataset.gsKey = String(i + 1);
    if (!btn.dataset.gsHover) {
      btn.dataset.gsHover = '1';
      let timer = 0;
      // 點了模組之後滑鼠停在原地：剛到的這一頁要看左樹，2 秒內不開小卡（第 33 輪：小卡會蓋住左樹）
      const fresh = () => Date.now() - (GS.railClickAt || 0) < 2000;
      btn.addEventListener('mouseenter', () => { clearTimeout(timer); if (gsNoHover() || fresh()) return; timer = setTimeout(() => { if (!gsNoHover() && !fresh()) gsOpenRailCard(btn); }, 380); });
      btn.addEventListener('click', () => { clearTimeout(timer); GS.railClickAt = Date.now(); if (GS.pop === 'card') gsClosePop(); });
      btn.addEventListener('mouseleave', () => { clearTimeout(timer); setTimeout(() => { if (GS.pop === 'card' && GS.popAnchor === btn && !root.querySelector('.gs-pop-card:hover')) gsClosePop(); }, 200); });
      // 點模組＝回到上次停的位置（Owner #29）；沒有記錄就照舊到第一頁。
      btn.addEventListener('click', ev => {
        if (space !== 'team' || !wb) return;
        gsClosePop();
        const d = GS.last[wb];
        if (!d || gsHost(S.wb) === wb) return;
        if (!gsRestore(d)) return;
        // 擋掉後面的 click（含上面那支記點擊時間的）之前先自己記：回到上次位置後小卡一樣 2 秒內不開（第 27 輪）
        clearTimeout(timer);
        GS.railClickAt = Date.now();
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }, { capture: true });
    }
  });
  // 左軌下方：空間分段、通知未讀
  root.querySelectorAll('[data-gs-space]').forEach(b => { const on = b.dataset.gsSpace === space; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  if (typeof paintNoticeBadge === 'function') paintNoticeBadge();
}
function gsOpenRailCard(btn) {
  if (!btn.isConnected || GS.pop && GS.pop !== 'card') return;
  const wb = gsRailWb(btn);
  const w = WB.find(x => x.id === wb);
  if (!w || space !== 'team') return;
  const key = btn.dataset.gsKey ? `<kbd>⌘${btn.dataset.gsKey}</kbd>` : '';
  let rows = '';
  if (wb === 'signal' && typeof sigBadgePopHtml === 'function') {
    // 訊號線（第 17 輪 S-13）的徽章資料與規則：sigBadge()／sigBadgePopHtml()。外殼只負責呈現成這一張卡
    rows = `<div class="gs-rc-sig">${sigBadgePopHtml()}</div>`;
  } else if (wb === 'signal') {
    const c = gsSignalCounts();
    rows = [['late', svg('clock', 15), '逾期未回', c.late], ['toMe', svg('messageSquare', 15), '待我回覆', c.toMe], ['unread', svg('bell', 15), '通知未讀', c.unread], ['cands', svg('sparkles', 15), 'AI 從 LINE 找到 · 待確認', c.cands]]
      .map(([k, ic, nm, n]) => `<div class="gs-rc-r ${k}">${ic}<span>${nm}</span><b>${n}</b></div>`).join('');
  } else if (wb === 'money') {
    const miss = (DB.txns || []).filter(t => !t.v || !t.v.length).filter(t => typeof canSeeTxn !== 'function' || canSeeTxn(t)).length;
    rows = `<div class="gs-rc-r amber">${svg('receipt', 15)}<span>等你補憑證</span><b>${miss}</b></div>`;
  } else {
    const n = btn.querySelector('.bdg') ? gsTxt(btn.querySelector('.bdg')) : '';
    if (n) rows = `<div class="gs-rc-r">${svg('list', 15)}<span>需要動作</span><b>${esc(n)}</b></div>`;
  }
  const d = GS.last[wb];
  const html = `<div class="gs-rc-h"><b>${esc(w.nm)}</b>${key}</div><div class="gs-rc-s">${esc(w.scn || '')}</div>${rows ? (rows.startsWith('<div class="gs-rc-sig"') ? rows : `<div class="gs-rc-rows">${rows}</div>`) : ''}${d && d.path ? `<div class="gs-rc-f">點一下：回到上次的位置<button type="button" class="gs-link" data-gs-rc>上次停在：${esc(d.path)}</button></div>` : ''}`;
  const el = gsOpenPop('card', btn, html, 'right');
  if (!el) return;
  el.addEventListener('mouseleave', () => { if (GS.pop === 'card') gsClosePop(); });
  el.querySelector('[data-gs-rc]')?.addEventListener('click', () => { gsClosePop(); if (!gsRestore(d)) nav(wb, 0); });
}
/** 記下離開時的位置（模組 → {wb, tab, 專案或總表, 路徑}）。 */
function gsRemember() {
  if (space !== 'team' || !S.wb) return;
  const host = gsHost(S.wb);
  const path = [gsModName(), ...gsCrumbParts()].filter((x, i, a) => x && a.indexOf(x) === i).join(' › ').slice(0, 60);
  const d = { wb: S.wb, tab: S.tab || 0, path };
  if (host === 'project') { d.list = !!S.pmList; d.proj = S.proj; }
  const prev = GS.last[host];
  GS.last[host] = d;
  if (!prev || prev.wb !== d.wb || prev.tab !== d.tab || prev.proj !== d.proj || prev.list !== d.list) gsSaveLast();
}
let gsLastTimer = 0;
function gsSaveLast() {
  if (!SETTINGS || !SETTINGS.personal) return;
  clearTimeout(gsLastTimer);
  gsLastTimer = setTimeout(() => {
    let value = JSON.stringify(GS.last);
    if (value.length > 600) value = JSON.stringify(Object.fromEntries(Object.entries(GS.last).map(([k, v]) => [k, { wb: v.wb, tab: v.tab, list: v.list, proj: v.proj }])));
    SETTINGS.personal[GS_LAST_KEY] = value;
    fetch('/api/company/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: GS_LAST_KEY, value }) }).catch(() => {});
  }, 800);
}
/** 回到記下的位置：模組內導覽，不經過舊索引轉址（那是給舊連結用的）。 */
function gsRestore(d) {
  if (!d || !WB.some(w => w.id === d.wb)) return false;
  gsRemember();
  const tabs = (WB.find(w => w.id === d.wb) || {}).tabs || [];
  if (d.tab >= tabs.length && d.wb !== 'project') return false;
  if (gsHost(d.wb) === 'project') {
    if (d.list || d.wb === 'commit' || !d.proj || !DB.projects.some(p => p.id === d.proj)) return false;
    S.proj = d.proj;
    if (typeof pmGo === 'function') { pmGo(d.tab); return true; }
  }
  saveJournalDraft();
  S.wb = d.wb;
  S.tab = d.tab;
  closeDrawer(true);
  renderRail();
  render();
  const sf = root.querySelector('#surface');
  if (sf) sf.scrollTop = 0;
  return true;
}
const gsBaseNav = nav;
nav = function (wb, tab) { gsRemember(); return gsBaseNav(wb, tab); };
if (typeof pmGo === 'function') { const gsBasePmGo = pmGo; pmGo = function (...a) { if (S.wb !== 'project') gsRemember(); return gsBasePmGo(...a); }; }

/* ------------------------------------------------------------------ */
/* G-12 圓展｜個人                                                      */
/* ------------------------------------------------------------------ */
function gsSwitchSpace(next) {
  if (next === space) return;
  gsClosePop();
  if (typeof toastClear === 'function') toastClear();
  switchSpace(next);
}

function gsSpaceCard(b) {
  if (b.dataset.gsSpace === space || GS.pop && GS.pop !== 'card') return;
  const to = b.dataset.gsSpace === 'team' ? '切到圓展空間' : '切到個人空間';
  gsOpenPop('card', b, `<div class="gs-rc-h"><b>${to}</b><kbd>⌘⇧S</kbd></div><div class="gs-rc-s">一鍵切換，不跳對話框；打到一半的字先存好，切回來還在原處。</div>`, 'right');
}

/* ------------------------------------------------------------------ */
/* G-03 建立選單                                                        */
/* ------------------------------------------------------------------ */
function gsCreateItems() {
  const owner = isOwner();
  const proj = space === 'team' && S.wb === 'project' && !S.pmList && P(S.proj) ? P(S.proj) : null;
  const here = [];
  // 安全線 H2：只能檢視的專案不給「新增任務」（伺服器 applyIssue 同一條）
  if (proj && (typeof pmCanLinkTo !== 'function' || pmCanLinkTo(proj))) {
    here.push({ k: 'T', ic: 'check', t: '任務', h: '自動帶入這個專案、負責人＝你', run: () => (typeof formPmTask === 'function' ? formPmTask(null, { owner: DB.me }) : formIssue(null, proj.id)) });
    if (typeof formPmMilestone === 'function') here.push({ k: 'M', ic: 'flag', t: '里程碑', h: '對外承諾的交付點', run: () => formPmMilestone() });
    if (typeof pmUploadPick === 'function') here.push({ k: 'U', ic: 'upload', t: '上傳到專案檔案', h: '拖進來也可以', run: () => pmUploadPick() });
  }
  const common = [];
  if (space !== 'team') {
    common.push({ k: 'J', ic: 'journal', t: '私人日誌一行', h: '只有你看得到', run: () => { nav('journal', 0); setTimeout(() => (typeof jdFocusDoc === 'function' ? jdFocusDoc() : null), 60); } });
    return { here, common, proj };
  }
  common.push({ k: 'J', ic: 'journal', t: '日誌一行', h: '寫進今天的日誌', run: () => { if (typeof jdGoDay === 'function') jdGoDay(TODAY); else nav('journal', 0); setTimeout(() => (typeof jdFocusDoc === 'function' ? jdFocusDoc() : null), 60); } });
  if (typeof srAsk === 'function') common.push({ k: 'I', ic: 'messageSquare', t: '議題／請人回覆', h: '@ 誰、要不要決定', run: () => srAsk() });
  common.push({ k: 'E', ic: 'calendar', t: '營運事件', h: '日曆上的一個時段', run: () => formEvent() });
  // 成員的清單沒有「交易」：帳由負責人記，成員的單據走報帳（與伺服器 SSOT-10 同一條規則）。
  if (owner) common.push({ k: '$', ic: 'receipt', t: '交易', h: '記一筆收入或支出（負責人）', run: () => formTxn() });
  common.push({ k: 'R', ic: 'camera', t: '拍單據／報帳', h: '手機連拍，之後再補', run: () => formReimb() });
  if (typeof formLink === 'function') common.push({ k: 'L', ic: 'link', t: '連結', h: '貼網址存成可 @ 的物件', run: () => formLink() });
  if (owner && typeof formProject === 'function') common.push({ k: 'P', ic: 'folder', t: '新專案', h: '從商機開始', run: () => formProject() });
  return { here, common, proj };
}
function gsOpenCreate(anchor) {
  const { here, common, proj } = gsCreateItems();
  const item = (x, i) => `<button type="button" role="menuitem" class="gs-ci" data-gs-ci="${i}" title="${esc(x.h)}">${svg(x.ic, 16)}<span><b>${esc(x.t)}</b><em>${esc(x.h)}</em></span><kbd>${esc(x.k)}</kbd></button>`;
  const all = [...here, ...common];
  const html = `<div class="gs-cf">${svg('search', 15)}<input type="text" class="gs-cf-in" aria-label="要建立什麼" placeholder="要建立什麼…（直接打字篩選）" autocomplete="off" spellcheck="false"></div>
    ${here.length ? `<div class="gs-ch">在這裡建立 · ${esc(proj ? proj.t : '')}</div>${here.map((x, i) => item(x, i)).join('')}<div class="gs-csep"></div>` : ''}
    <div class="gs-ch">常用</div>${common.map((x, i) => item(x, i + here.length)).join('')}
    <div class="gs-csep"></div><button type="button" class="gs-cmore" data-gs-cmore>其他新增在 ⌘K 輸入「新增」</button>`;
  const el = gsOpenPop('create', anchor, html, 'right');
  if (!el) return;
  const run = i => { const x = all[i]; if (!x) return; gsClosePop(); x.run(); };
  el.querySelectorAll('[data-gs-ci]').forEach(b => b.addEventListener('click', () => run(+b.dataset.gsCi)));
  el.querySelector('[data-gs-cmore]').addEventListener('click', () => { gsClosePop(); gsBasePolishCreate(); });
  const input = el.querySelector('.gs-cf-in');
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    el.querySelectorAll('[data-gs-ci]').forEach(b => { const x = all[+b.dataset.gsCi]; b.hidden = !!q && !(x.t + x.h).toLowerCase().includes(q); });
  });
  el.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); gsClosePop(); anchor?.focus?.(); return; }
    if (e.key === 'Enter' && e.target === input) { const first = [...el.querySelectorAll('[data-gs-ci]')].find(b => !b.hidden); if (first) { e.preventDefault(); run(+first.dataset.gsCi); } return; }
    if (e.target === input && input.value) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const i = all.findIndex(x => x.k.toLowerCase() === String(e.key).toLowerCase());
    if (i >= 0) { e.preventDefault(); run(i); }
  });
  setTimeout(() => input.focus(), 0);
}
const gsBasePolishCreate = typeof polishCreate === 'function' ? polishCreate : () => { openCmdk(); };
polishCreate = function () { gsOpenCreate(root.querySelector('#rail .rail-create')); };

/* ------------------------------------------------------------------ */
/* G-04 ⌘K：舊名稱 → 新位置永遠排第一；空白時列出待處理、最近、模組直達     */
/* ------------------------------------------------------------------ */
const GS_LEGACY = [
  { t: '時間線', alias: '時間線 timeline 時序', to: '營運 › 日曆', d: '舊的「時間線」三層（專案／日常／行政）現在是日曆的軌道；舊連結會自動轉過來。', run: () => nav('operating', 2) },
  { t: '工作台（舊）', alias: '工作台 desk 流程健康', to: '營運 › 總表', d: '舊的工作台（任務清單、流程健康）收進營運總表。', run: () => nav('operating', 0) },
  { t: '容量', alias: '容量 capacity 週配置', to: '營運 › 配置', d: '每週配置與出勤搬到營運左樹的「人與時間」。', run: () => nav('capacity', 0) },
  { t: '出勤紀錄', alias: '出勤 出勤紀錄', to: '營運 › 出勤', d: '出勤紀錄在營運左樹的「出勤」。', run: () => nav('capacity', 3) },
  { t: '流量指標／預測', alias: '流量指標 預測', to: '營運 › 總表', d: '這兩頁已移除（資料保留），舊連結轉到總表。', run: () => nav('operating', 0) },
  // 26i：承諾只給負責人（跟 ⌘K 頁面來源、專案左樹同一條）
  { t: '承諾', owner: true, alias: '承諾 commit 內部承諾 外部承諾', to: '專案 › 承諾', d: '承諾列與履行紀錄在專案左樹的「承諾」。', run: () => nav('commit', 0) },
  { t: '文件', alias: '文件 文件庫 檔案', to: '專案 › 文件庫', d: '公司文件庫在專案左樹的「文件庫」。', run: () => (typeof openFiles === 'function' ? openFiles() : nav('project', 0)) }
];
const GS_LEGACY_G = '舊名稱 → 新位置';
/** 群組標題照新版用字（項目本身不動）。 */
const GS_CK_GROUP_NM = { 時間線: '營運事件', Issue: '任務', 時間線事件: '營運事件' };
const gsIsAction = i => /新增|動作|空間|建立|設定|帳號/.test(i.g || '') || /^新增/.test(i.t || '');
function gsModuleJumps() {
  return gsRailButtons().slice(0, 6).map((b, i) => {
    const wb = gsRailWb(b);
    const w = WB.find(x => x.id === wb);
    return w ? { g: '跳到', t: w.nm, h: '⌘' + (i + 1), ic: w.ic || 'goto', run: () => b.click(), gsMod: true } : null;
  }).filter(Boolean).concat(typeof openSettings === 'function' ? [{ g: '跳到', t: '設定', h: '⌘,', ic: 'wrench', run: () => openSettings('basic'), gsMod: true }] : []);
}
function gsNeedNow() {
  if (space !== 'team' || typeof rqLate !== 'function') return [];
  const late = rqLate(), toMe = rqToMe().filter(r => rqState(r) !== 'late');
  return [...late, ...toMe].slice(0, 5).map(r => ({ g: '現在需要你', t: rqText(r), h: rqState(r) === 'late' ? '逾期 ' + rqOver(r) : '待你回覆', ic: 'clock', run: () => rqJump(r.id, r.to === DB.me), gsReq: r.id }));
}
const gsBaseOpenCmdk = openCmdk;
openCmdk = function () {
  gsClosePop();
  GS.ckGroup = 'all';
  gsBaseOpenCmdk();
};
function gsAccountItems() {
  const other = Object.keys(DB.people).find(k => k !== DB.me);
  const shared = VIEWER ? canSwitchActor() : true;
  const out = [{ g: '帳號', t: '設定', h: '基礎、個人' + (canSeeOrgSettings() ? '、組織' : '') + ' · ⌘,', ic: 'wrench', run: () => openSettings('basic') }, { g: '帳號', t: '身分與可見性', h: '我是誰、看得到什麼、為什麼', ic: 'eye', run: () => openAccountCard() }];
  if (shared && other) out.push({ g: '帳號', t: `用 ${person(other)} 的視角看`, h: '共用帳號限定 · ⌘⇧U', alias: '切換視角', ic: 'users', run: () => switchActorView() });
  out.push({ g: '帳號', t: '登出', h: '回到登入頁', alias: 'logout sign out', ic: 'logOut', run: () => gsSignOut() });
  return out;
}
function gsSignOut() {
  const f = doc.createElement('form');
  f.method = 'post';
  f.action = '/auth/signout';
  f.hidden = true;
  root.appendChild(f);
  if (typeof f.requestSubmit === 'function') f.requestSubmit(); else f.submit();
}
/* ------------------------------------------------------------------ */
/* 第 26i 輪 V13／V22：⌘K 頁名直達（「帳本」「月結」「訊號」「總表」）＋實況訪談入口  */
/* 只列這個人進得去的頁：模組看左軌有沒有那一顆；金流照左樹（cfNavModel，成員本來就沒有帳本、月結）；  */
/* 負責人專用的節點（承諾、LINE 官方帳號、匯入 LINE 對話）只給負責人。                               */
/* ------------------------------------------------------------------ */
function gsGoTree(wb, sel) {
  if (space !== 'team') switchSpace('team');
  const b = gsRailButtons().find(x => gsRailWb(x) === wb);
  if (S.wb !== wb) { if (b) b.click(); else nav(wb, 0); }
  const el = root.querySelector('#inner ' + sel) || root.querySelector('#gsTree ' + sel);
  if (el) el.click();
}
function gsOpTab(name) {
  const w = WB.find(x => x.id === 'operating');
  const i = w ? w.tabs.indexOf(name) : -1;
  return i >= 0 ? i : 0;
}
function gsLiveInterview() {
  if (space !== 'team') switchSpace('team');
  // 右側「實況」掛在營運「今天」（sitvSideOn）：負責人看本週實況、成員看我的實況
  if (typeof omNode === 'function') omNode('today'); else nav('operating', 0);
  if (typeof SITV === 'object' && SITV) { SITV.tab = 'live'; SITV.view = ''; }
  S.omOpen = false;
  render();
}
function gsPageItems() {
  if (space !== 'team') return [];
  const mods = new Set(gsRailButtons().map(gsRailWb).filter(Boolean));
  const out = [];
  const add = (mod, t, run, alias, ic) => { if (mods.has(mod)) out.push({ g: '頁面', t, h: (WB.find(x => x.id === mod) || {}).nm || '', alias: alias || '', ic: ic || (WB.find(x => x.id === mod) || {}).ic || 'goto', gsPage: true, d: '', run }); };
  // 模組本身
  gsRailButtons().forEach(b => { const wb = gsRailWb(b), w = WB.find(x => x.id === wb); if (w) add(wb, w.nm, () => { if (space !== 'team') switchSpace('team'); b.click(); }, '模組', w.ic); });
  // 營運
  if (typeof omNode === 'function') {
    [['總表', 'all', '營運總表'], ['今天', 'today', ''], ['我的', 'mine', '我的工作'], ['待收尾', 'wrap', ''], ['日期待補', 'nodate', '']].forEach(([t, k, a]) => add('operating', t, () => omNode(k), a));
  }
  [['日曆', '日曆'], ['甘特', '甘特'], ['節奏', '熱力']].forEach(([t, tab]) => add('operating', t, () => nav('operating', gsOpTab(tab)), tab === t ? '' : tab));
  add('operating', isOwner() ? '配置' : '我的配置', () => nav('capacity', 0), '容量 週配置');
  add('operating', isOwner() ? '出勤' : '我的出勤', () => nav('capacity', 3), '出勤紀錄');
  add('operating', '實況訪談', gsLiveInterview, '實況 每週實況 本週實況 我的實況 check-in 訪談', 'clock');
  // 專案
  add('project', '專案總表', () => gsGoTree('project', '[data-pm-tree="index"]'), '總表');
  add('project', '我的專案', () => gsGoTree('project', '[data-pm-tree="mine"]'), '');
  if (isOwner()) add('project', '承諾', () => gsGoTree('project', '[data-pm-tree="commit"]'), '內部承諾 外部承諾');
  add('project', '文件庫', () => gsGoTree('project', '[data-pm-tree="files"]'), '文件 檔案');
  // 金流：照左樹（角色由 cfNavModel 決定）
  if (typeof cfNavModel === 'function') cfNavModel().forEach(g => (g.items || []).forEach(it => add('money', it.label, () => { if (space !== 'team') switchSpace('team'); if (typeof cfGo === 'function') cfGo(it.key); else it.go(); }, g.label)));
  // 訊號
  if (typeof srGo === 'function') {
    [['詢問與回覆', 'rq'], ['提醒', 'remind'], ['系統發現', 'find'], ['通知', 'notify'], ['收工檢查', 'close'], ['我的 LINE 與推播', 'myline'], ['處理紀錄', 'handled']].forEach(([t, k]) => add('signal', t, () => srGo(k, k === 'rq' ? { src: '' } : null)));
    if (isOwner()) [['LINE 官方帳號', 'official'], ['匯入 LINE 對話', 'import']].forEach(([t, k]) => add('signal', t, () => srGo(k)));
  }
  return out;
}
/** 頁名排序：完全一樣（或去掉「我的」一樣）＝0，開頭一樣＝1，其他＝2。 */
function gsPageRank(i, lq) {
  const t = String(i.t || '').toLowerCase();
  if (t === lq || t.replace(/^我的\s*/, '') === lq) return 0;
  return t.startsWith(lq) ? 1 : 2;
}
const gsBaseBuildCmdk = buildCmdk;
buildCmdk = function () {
  // 成員不能直接記帳（伺服器 SSOT-10；建立選單同一條規則）：⌘K 不列「新增交易」
  const base = gsBaseBuildCmdk().filter(i => isOwner() || i.t !== '新增交易');
  base.push(...gsAccountItems());
  if (space !== 'team') return base;
  const legacy = GS_LEGACY.filter(x => !x.owner || isOwner()).map(x => ({ g: GS_LEGACY_G, t: x.t, h: x.to, alias: x.alias, ic: 'repeat', run: x.run, gsLegacy: x }));
  return [...legacy, ...gsPageItems(), ...base];
};
const gsBaseFilterCmdk = filterCmdk;
filterCmdk = function (q) {
  const raw = String(q || '');
  let query = raw.trim();
  let group = GS.ckGroup;
  if (/^>/.test(query)) { group = 'act'; query = query.slice(1).trim(); }
  else if (/^#/.test(query)) { group = 'obj'; query = query.slice(1).trim(); }
  const keepSel = cmdkSel;
  // 先讓前面幾層（日誌打日期、角色過濾）照舊算一次，再依群組、舊名稱、空白狀態重排。
  gsBaseFilterCmdk(query);
  const lq = query.toLowerCase();
  const pool = cmdkItems.filter(i => group === 'all' || (group === 'act' ? gsIsAction(i) : !gsIsAction(i) && !i.gsLegacy));
  let hits;
  if (lq) {
    const match = i => ((i.t || '') + (i.h || '') + (i.g || '') + (i.alias || '')).toLowerCase().includes(lq);
    const day = pool.filter(i => i.jdDay && match(i) || i.jdDay);
    const legacy = pool.filter(i => i.gsLegacy && match(i));
    // 26i：頁名完全一樣的排第一列（「帳本」→ 金流 › 帳本），其次舊名稱、其他相符的頁、其他
    const pages = pool.filter(i => i.gsPage && match(i)).sort((a, b) => gsPageRank(a, lq) - gsPageRank(b, lq));
    const exact = pages.filter(i => gsPageRank(i, lq) === 0);
    const rest = pool.filter(i => !i.gsLegacy && !i.jdDay && !i.gsPage && match(i));
    hits = [...exact, ...legacy, ...pages.filter(i => !exact.includes(i)), ...day, ...rest];
    if (group !== 'obj' && space === 'team') {
      hits.push({ g: '動作', t: `新增營運事件「${query}」`, h: '⌘Enter', ic: 'plus', gsCreate: true, run: () => gsCreateEvent(query) });
      hits.push({ g: '動作', t: `問 AI：「${query}」在新版哪裡？`, h: '', ic: 'sparkles', gsAsk: true, run: () => gsAskAi(query) });
    }
  } else {
    const base = pool.filter(i => !i.gsLegacy && !i.gsPage).slice(0, 15);
    // 空白狀態（G-04 第二張）：現在需要你、最近打開、跳到（模組直達）；新增類在 C 或打「新增」。
    hits = group === 'act' ? base : group === 'obj' ? base : [...gsNeedNow(), ...GS.recent.filter(r => cmdkItems.includes(r.src)).map(r => ({ ...r.src, g: '最近打開' })), ...gsModuleJumps()];
  }
  runtime._hits = hits;
  cmdkSel = Math.max(0, Math.min(keepSel, hits.length - 1));
  gsRenderCmdk(hits);
};
function gsRenderCmdk(hits) {
  const list = root.querySelector('#cmdkList');
  if (!list) return;
  let html = '', lg = '';
  const nm = g => GS_CK_GROUP_NM[g] || g;
  let chips = false;
  hits.slice(0, 40).forEach((i, n) => {
    if (i.g !== lg) { if (chips) { html += '</div>'; chips = false; } html += `<div class="cmdk-g">${esc(nm(i.g))}</div>`; lg = i.g; if (i.gsMod) { html += '<div class="gs-ck-chips">'; chips = true; } }
    if (i.gsMod) { html += `<div class="cmdk-i gs-ck-chip ${n === cmdkSel ? 'on' : ''}" ${bind('mouseenter', () => { cmdkSel = n; highlightCommand(); gsPaintPreview(); })} ${bind('click', () => runCmdk(n))}>${esc(i.t)}<kbd>${esc(i.h)}</kbd></div>`; return; }
    const tail = i.gsLegacy ? `<span class="gs-ck-to">${svg('chevronRight', 12)}${esc(i.h)}</span><span class="gs-ck-tag">已改名</span>` : `<span class="h">${esc(i.h || '')}</span>`;
    html += `<div class="cmdk-i ${n === cmdkSel ? 'on' : ''}${i.gsLegacy ? ' gs-ck-legacy' : ''}" title="${esc((i.g ? i.g + ' › ' : '') + (i.t || ''))}" ${bind('mouseenter', () => { cmdkSel = n; highlightCommand(); gsPaintPreview(); })} ${bind('click', () => runCmdk(n))}><span class="ic">${svg(i.ic || 'goto', 11)}</span><span class="t">${esc(i.t)}</span>${tail}</div>`;
  });
  if (chips) html += '</div>';
  list.innerHTML = html || '<div class="empty">沒有符合的物件或動作</div>';
  const hint = root.querySelector('#gsCkHint');
  if (hint) hint.hidden = !!(root.querySelector('#cmdkInput') || {}).value;
  root.querySelectorAll('[data-gs-ck]').forEach(b => { const on = b.dataset.gsCk === GS.ckGroup; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  gsPaintPreview();
}
function gsPaintPreview() {
  const box = root.querySelector('#gsCkPrev');
  if (!box) return;
  const i = (runtime._hits || [])[cmdkSel];
  if (!i) { box.innerHTML = ''; return; }
  const title = i.gsLegacy ? i.h : i.t;
  const desc = i.d ? i.d : i.gsPage ? '前往 ' + (i.h && i.h !== i.t ? i.h + ' › ' : '') + i.t + '。' : i.gsLegacy ? i.gsLegacy.d : i.gsMod ? '直接到這個模組（回到你上次停的位置）。' : i.gsCreate ? '在營運日曆新增一個事件，標題先帶入你打的字。' : i.gsAsk ? '打開 AI，把這個問題帶過去。' : i.h || '';
  box.innerHTML = `<div class="gs-ck-pk">預覽</div><b>${esc(title)}</b>${i.gsLegacy ? `<div class="gs-ck-pf">舊名稱「${esc(i.t)}」</div>` : `<div class="gs-ck-pf">${esc(i.g || '')}</div>`}<p>${esc(desc)}</p><div class="gs-ck-ph"><span><kbd>Enter</kbd> 前往</span>${i.gsLegacy || i.gsMod || i.gsPage || i.gsCreate || i.gsAsk || i.gsJLine ? '' : '<span><kbd>⇧Enter</kbd> 在右側檢查器打開</span>'}</div>`;
}
/* ------------------------------------------------------------------ */
/* 第 26 輪 V35：⌘K 也搜日誌行文字                                       */
/* 團隊空間：store 裡的團隊日誌（伺服器已依席位過濾）；私人日誌只搜本人那一本。 */
/* Enter＝跳到那一天、標出那一行（沿用 jdGoLine 的來源條與閃爍）。              */
/* ------------------------------------------------------------------ */
const GS_JL_MAX = 8;
function gsJournalLineHits(q) {
  const n = String(q || '').trim().toLowerCase();
  if (n.length < 2 || typeof journals !== 'object' || !journals) return [];
  const out = [];
  const scan = (book, who, sp) => Object.keys(book || {}).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse().forEach(day => {
    const ln = typeof jdLineMap === 'function' ? jdLineMap((book[day] || {}).blocks) : null;
    ((book[day] || {}).blocks || []).forEach((b, i0) => {
      const i = ((ln && ln.get(b && b.id)) || i0 + 1) - 1; // 26i #11：行號跟畫布同一個算法
      if (out.length >= GS_JL_MAX || !b || !b.id) return;
      const t = String(b.text || '').replace(/\s+/g, ' ').trim();
      if (!t || !t.toLowerCase().includes(n)) return;
      out.push({
        g: '日誌',
        t: t.slice(0, 80),
        h: (sp === 'personal' ? '私人日誌' : person(who)) + ' · ' + jdMDSafe(day) + ' · L' + (i + 1),
        alias: t,
        ic: 'journal',
        gsJLine: true,
        d: (sp === 'personal' ? '只有你看得到的私人日誌。' : '') + '跳到 ' + jdMDSafe(day) + ' 那一天，標出第 ' + (i + 1) + ' 行。',
        run: () => gsGoJournalLine(sp, who, day, b.id, i + 1)
      });
    });
  });
  if (space === 'team') Object.keys(journals.team || {}).forEach(w => scan(journals.team[w], w, 'team'));
  scan((journals.personal || {})[DB.me], DB.me, 'personal');
  return out;
}
function gsGoJournalLine(sp, who, day, bid, line) {
  if (sp === 'personal') {
    if (typeof saveJournalDraft === 'function') saveJournalDraft();
    if (space !== 'personal' && typeof switchSpace === 'function') switchSpace('personal');
    S.jday = day;
    nav('journal', 0);
    setTimeout(() => {
      const el = root.querySelector(`#doc .eb[data-id="${CSS.escape(bid)}"]`);
      if (el) { el.scrollIntoView?.({ block: 'center' }); el.classList.add('rq-flash'); }
    }, 60);
    return;
  }
  const back = typeof jdBackTo === 'function' ? jdBackTo() || {} : {};
  if (typeof jdGoLine === 'function') {
    if (!jdGoLine(day, who, bid, { from: '搜尋', back: back.back, backLabel: back.backLabel, what: person(who) + ' 的那一行 L' + line })) toast('已跳到 ' + jdMDSafe(day) + '；那一行已不在');
    return;
  }
  if (typeof jdGoDay === 'function') jdGoDay(day);
}
const gsJlBaseFilterCmdk = filterCmdk;
filterCmdk = function (q) {
  cmdkItems = (cmdkItems || []).filter(i => !i.gsJLine);
  const query = String(q || '').trim().replace(/^[>#]/, '').trim();
  if (query && !/^>/.test(String(q || '').trim())) cmdkItems.push(...gsJournalLineHits(query));
  return gsJlBaseFilterCmdk.apply(this, arguments);
};
const gsBaseHighlight = highlightCommand;
highlightCommand = function () { gsBaseHighlight(); gsPaintPreview(); };
const gsBaseRunCmdk = runCmdk;
runCmdk = function (n) {
  const h = (runtime._hits || [])[n];
  if (h && !h.gsMod && !h.gsCreate && !h.gsAsk && !h.gsReq) {
    GS.recent = [{ src: h }, ...GS.recent.filter(r => r.src !== h && r.src.t !== h.t)].slice(0, 4);
  }
  return gsBaseRunCmdk(n);
};
/** ⇧Enter：只在右側檢查器打開，不離開目前的頁面（物件項目的 run 會先 nav 再開抽屜；這裡把 nav 擋掉）。 */
function gsPeekCmdk(n) {
  const h = (runtime._hits || [])[n];
  if (!h) return;
  if (h.gsLegacy || h.gsMod || h.gsPage || h.gsCreate || h.gsAsk) return runCmdk(n);
  closeCmdk();
  const realNav = nav, before = S.stack.length;
  let opened = false;
  nav = () => {};
  const realOpen = openDrawer;
  openDrawer = (...a) => { opened = true; return realOpen(...a); };
  try { h.run(); } finally { nav = realNav; openDrawer = realOpen; }
  if (!opened && S.stack.length === before) h.run();
}
function gsCmdkKey(e) {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Tab') {
    e.preventDefault();
    e.stopPropagation();
    const order = ['all', 'obj', 'act'];
    GS.ckGroup = order[(order.indexOf(GS.ckGroup) + (e.shiftKey ? 2 : 1)) % 3];
    cmdkSel = 0;
    filterCmdk(e.target.value);
    return;
  }
  if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); e.stopPropagation(); gsPeekCmdk(cmdkSel); return; }
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    e.stopPropagation();
    const q = e.target.value.trim();
    if (!q) return;
    closeCmdk();
    gsCreateEvent(q);
  }
}
function gsCreateEvent(title) {
  if (!canWriteJournal || space !== 'team') return;
  formEvent();
  setTimeout(() => { const t = root.querySelector('#f_t, #formModalWrap input[type="text"], #drawer input[type="text"]'); if (t && !t.value) { t.value = title; t.dispatchEvent(new Event('input', { bubbles: true })); } }, 30);
}
function gsAskAi(q) {
  nav('ai', 0);
  setTimeout(() => {
    const box = root.querySelector('#inner textarea, #inner input[type="text"]');
    if (box) { box.value = `「${q}」在新版哪裡？`; box.dispatchEvent(new Event('input', { bubbles: true })); box.focus(); }
  }, 60);
}

/* ------------------------------------------------------------------ */
/* G-05 通知浮層（完整紀錄在 訊號 › 通知）                               */
/* ------------------------------------------------------------------ */
const GS_ASK_KINDS = new Set(['ask']);
function gsNoticeHtml() {
  const items = ntItems();
  const unread = items.filter(i => !i.seen).length;
  const ask = items.filter(i => GS_ASK_KINDS.has(i.kind));
  const at = items.filter(i => i.kind === 'notice');
  const other = items.filter(i => !GS_ASK_KINDS.has(i.kind) && i.kind !== 'notice');
  const f = GS.ntFilter;
  const show = f === 'ask' ? ask : f === 'at' ? at : f === 'other' ? other : items;
  const isNew = i => ntFresh.has(ntKey(i));
  const row = i => {
    const r = (i.kind === 'ask') ? rqFind(i.ref) : null;
    const late = i.tone === 'late';
    const acts = r && r.to === DB.me
      ? (r.kind === 'decision' && r.options && r.options.length
        ? `<div class="gs-nt-a">${r.options.map((o, k) => `<button type="button" class="gs-chip" data-gs-nt-opt="${esc(r.id)}:${k}">${esc(o)}</button>`).join('')}</div>`
        : `<div class="gs-nt-a"><button type="button" class="btn pri sm" data-gs-nt-reply="${esc(r.id)}">回覆</button><button type="button" class="gs-chip" data-gs-nt-ack="${esc(r.id)}">收到，晚點處理</button></div>`)
      : '';
    const clock = r ? `<span class="gs-nt-c${late ? ' late' : ''}">${late ? '逾期 ' + esc(rqOver(r)) : '剩 ' + esc(rqLeft(r))}</span>` : `<span class="gs-nt-c">${esc(ntTime(i.at))}</span>`;
    return `<div class="gs-nt${late ? ' late' : ''}${isNew(i) || !i.seen ? ' new' : ''}" data-gs-nt="${esc(i.kind)}:${esc(i.ref)}" tabindex="0" role="button" title="${esc(i.text || '')}"><span class="gs-nt-dot" aria-hidden="true"></span><div class="gs-nt-m"><div class="gs-nt-h"><b>${esc(i.title)}</b>${clock}</div><div class="gs-nt-x">${esc(i.text || '')}</div>${acts}</div></div>`;
  };
  const sec = (title, list) => list.length ? `<div class="gs-ch">${title}</div>${list.map(row).join('')}` : '';
  const body = f === 'all'
    ? sec('要我回 · 打開這一則才算讀過', ask) + (ask.length && (at.length || other.length) ? '<div class="gs-csep"></div>' : '') + sec('只通知 · 打開通知就算讀過', [...at, ...other].sort((a, b) => (b.at || 0) - (a.at || 0)))
    : show.map(row).join('');
  return `<div class="gs-nt-hd"><b>通知</b><span>${unread ? unread + ' 則未讀' : '都讀過了'}</span><span class="gs-isp"></span><button type="button" class="gs-link" data-gs-nt-all>全部已讀</button></div>
    <div class="ssot-seg gs-nt-f" role="group" aria-label="篩選">${[['all', '全部', items.length], ['ask', '要我回', ask.length], ['at', '@我', at.length], ['other', '其他', other.length]].map(([k, nm, n]) => `<button type="button" class="${f === k ? 'on' : ''}" aria-pressed="${f === k}" data-gs-nt-f="${k}">${nm} ${n}</button>`).join('')}</div>
    <div class="gs-nt-l">${body || '<div class="gs-empty">還沒有通知</div>'}</div>
    <div class="gs-nt-ft"><button type="button" class="gs-link" data-gs-nt-page>在 訊號 › 通知 看全部紀錄</button><kbd>G N</kbd></div>`;
}
function gsWireNotice(el) {
  el.querySelectorAll('[data-gs-nt-f]').forEach(b => b.addEventListener('click', () => { GS.ntFilter = b.dataset.gsNtF; el.innerHTML = gsNoticeHtml(); gsWireNotice(el); }));
  el.querySelector('[data-gs-nt-all]')?.addEventListener('click', () => { ntMarkAllSeen(); gsPaintRail(); el.innerHTML = gsNoticeHtml(); gsWireNotice(el); });
  el.querySelector('[data-gs-nt-page]')?.addEventListener('click', () => { gsClosePop(); gsGoNotices(); });
  el.querySelectorAll('[data-gs-nt]').forEach(n => {
    const [kind, ...rest] = n.dataset.gsNt.split(':');
    const ref = rest.join(':');
    const open = ev => { if (ev && ev.target.closest('button')) return; gsClosePop(); ntOpen(kind, ref); };
    n.addEventListener('click', open);
    n.addEventListener('keydown', ev => { if (ev.key === 'Enter') open(ev); });
  });
  el.querySelectorAll('[data-gs-nt-reply]').forEach(b => b.addEventListener('click', () => gsOpenReply(b.dataset.gsNtReply, root.querySelector('#noticeBtn'))));
  el.querySelectorAll('[data-gs-nt-ack]').forEach(b => b.addEventListener('click', () => { gsClosePop(); rqAck(b.dataset.gsNtAck); }));
  el.querySelectorAll('[data-gs-nt-opt]').forEach(b => b.addEventListener('click', () => { const [id, k] = b.dataset.gsNtOpt.split(':'); gsClosePop(); rqChoose(id, +k); }));
}
function gsGoNotices() { if (space !== 'team') switchSpace('team'); if (typeof srGo === 'function') srGo('notify'); else nav('signal', 0); }
if (typeof openNotices === 'function') {
  // 訊號線（第 16 輪 S-06）已經做了鈴鐺的小浮層（#sdPop）：有它就用它，外殼只提供左軌的入口與徽章，不再疊一個
  const gsBaseOpenNotices = openNotices;
  openNotices = function () {
    if (typeof sdBell === 'function') { gsClosePop(); return gsBaseOpenNotices(); }
    if (space !== 'team') return;
    if (GS.pop === 'notice') { gsClosePop(); return; }
    // 打開浮層＝「只通知」那一段讀過；要我回的打開那一筆才算（D1）。先記下哪幾則是新的。
    ntFresh = new Set(ntItems().filter(i => !i.seen).map(ntKey));
    ntMarkAllSeen();
    const anchor = root.querySelector('#noticeBtn');
    const el = gsOpenPop('notice', anchor, gsNoticeHtml(), anchor && anchor.closest('.gs-tools') ? 'up' : 'below');
    if (el) gsWireNotice(el);
    paintNoticeBadge();
  };
}

/* ------------------------------------------------------------------ */
/* G-06 帳號選單：左下頭像往上展開                                       */
/* ------------------------------------------------------------------ */
paintUser = (base => function () {
  base();
  const btn = root.querySelector('#userBtn');
  if (!btn) return;
  const u = ME();
  btn.innerHTML = `<span class="av ${u.cls}">${esc(u.s)}</span><span class="gs-un"><b>${esc(person(DB.me))}</b><em>${isOwner() ? '負責人' : '員工'}</em></span>`;
})(paintUser);
accountMenuHtml = function () {
  const owner = isOwner();
  const shared = VIEWER ? canSwitchActor() : true;
  const cur = settingValue('ui.theme') || 'glow';
  const dens = S.compact ? 'compact' : 'comfortable';
  const other = Object.keys(DB.people).find(k => k !== DB.me);
  return `<div class="acct-h"><span class="av ${ME().cls}">${ME().s}</span><span class="acct-id"><b>${esc(person(DB.me))}</b><em>${VIEWER ? (shared ? '共用帳號 · 可切換視角' : '綁定帳號') : '介面示例'}</em></span><span class="chip ${owner ? 'c-o' : 'c-i'}">${owner ? '負責人' : '員工'}</span></div>
  <div class="gs-am-r"><span>佈景</span><div class="seg">${THEME_CHOICES.map(([t, l]) => `<button type="button" class="${cur === t ? 'on' : ''}" ${bind('click', () => saveSetting('ui.theme', t))}>${l}</button>`).join('')}</div></div>
  <div class="gs-am-r"><span>密度</span><div class="seg"><button type="button" class="${dens === 'comfortable' ? 'on' : ''}" ${bind('click', () => saveSetting('ui.density', 'comfortable'))}>寬鬆</button><button type="button" class="${dens === 'compact' ? 'on' : ''}" ${bind('click', () => saveSetting('ui.density', 'compact'))}>密集</button></div></div>
  <div class="acct-sep"></div>
  <button class="acct-i" ${bind('click', () => openSettings('basic'))}>${svg('wrench', 15)}<span><b>設定</b><em>基礎、個人${canSeeOrgSettings() ? '、組織' : ''}</em></span><kbd>⌘,</kbd></button>
  <button class="acct-i" ${bind('click', () => { closeAccountMenu(); openAccountCard(); })}>${svg('eye', 15)}<span><b>身分與可見性</b><em>我是誰、看得到什麼、為什麼</em></span></button>
  ${shared && other ? `<button class="acct-i" ${bind('click', () => switchActorView())}>${svg('users', 15)}<span><b>用 ${esc(person(other))} 的視角看</b><em>共用帳號限定 · 隨時切回</em></span><kbd>⌘⇧U</kbd></button>` : ''}
  <button class="acct-i" ${bind('click', () => { closeAccountMenu(); gsShortcuts(); })}>${svg('keyboard', 15)}<span><b>鍵盤快捷鍵</b></span><kbd>?</kbd></button>
  <div class="acct-sep"></div>
  <form method="post" action="/auth/signout"><button class="acct-i" type="submit">${svg('logOut', 15)}<span><b>登出</b></span></button></form>`;
};
const gsBaseAcctMenu = openAccountMenu;
openAccountMenu = function () {
  gsClosePop();
  gsBaseAcctMenu();
  const m = root.querySelector('#acctMenu'), btn = root.querySelector('#userBtn');
  if (!m || !btn || !btn.closest('.gs-tools')) return;
  // 頭像在左下：選單往上展開，貼著左軌右邊。
  m.classList.add('gs-am');
  const r = btn.getBoundingClientRect();
  const vw = (doc.defaultView && doc.defaultView.innerWidth) || 1440, vh = (doc.defaultView && doc.defaultView.innerHeight) || 900;
  m.style.right = 'auto';
  m.style.top = 'auto';
  m.style.left = Math.max(8, Math.min(vw <= 760 ? 8 : r.right + 8, vw - (m.offsetWidth || 300) - 8)) + 'px';
  // 手機：頭像在最上面那一列，選單改往下開。
  if (vw <= 760) { m.style.bottom = 'auto'; m.style.top = Math.round(r.bottom + 6) + 'px'; m.style.maxHeight = Math.max(200, vh - r.bottom - 14) + 'px'; return; }
  m.style.bottom = Math.max(8, vh - r.bottom) + 'px';
  m.style.maxHeight = (vh - 16) + 'px';
};
function gsShortcuts() {
  const rows = [['⌘K', '搜尋、前往、執行動作'], ['C', '建立'], ['⌘1–6', '直接到第 1～6 個模組'], ['⌘⇧S', '切換圓展／個人空間'], ['⌘,', '設定'], ['⌘\\', '收合右側檢查器'], ['F6', '在清單與右側檢查器之間切換焦點'], ['G N', '到 訊號 › 通知'], ['Esc', '關閉浮層或檢查器'], ['?', '這張表']];
  openModal('鍵盤快捷鍵', '', `<div class="gs-kb">${rows.map(([k, d]) => `<div><kbd>${esc(k)}</kbd><span>${esc(d)}</span></div>`).join('')}</div>`, `<button class="btn pri" ${bind('click', () => closeModal())}>知道了</button>`);
}

/* ------------------------------------------------------------------ */
/* G-16 右側檢查器：檢查器／AI／紀錄                                     */
/* ------------------------------------------------------------------ */
/** 檢查器分頁：'insp'／'ai'／'log' 是容器自己的；'x:標籤' 是模組自己的分段（例如「備註」）。 */
function gsSetITab(k) {
  const opts = gsModuleOpts();
  const mod = k === 'insp' ? opts.get('檢查器') : k === 'ai' ? opts.get('AI') : k.startsWith('x:') ? opts.get(k.slice(2)) : null;
  GS.itab = k;
  if (mod) { mod.click(); return; }
  gsPaintInspector();
}
/** 停在右側容器裡的模組檢查器，自己帶的分段（檢查器｜AI、檢查器｜備註…）：收進容器的分頁列。 */
function gsModuleSegs() {
  const host = root.querySelector('#gsIHost');
  if (!host || !GS.side || GS.side.parentElement !== host) return [];
  // 只收「整個右側面板要看什麼」的分段（有「檢查器」那一排）；檢查器內的小節（屬性／子任務…）留在原處
  return [...GS.side.querySelectorAll('.aii-seg, .ssot-seg')].filter((x, i, a) => a.indexOf(x) === i && !x.closest('.gs-ipane') && [...x.querySelectorAll("button")].some(b => gsTxt(b) === "檢查器"));
}
function gsModuleOpts() {
  const m = new Map();
  gsModuleSegs().forEach(seg => seg.querySelectorAll('button').forEach(b => { const t = gsTxt(b); if (t && !m.has(t)) m.set(t, b); }));
  return m;
}
function gsToggleInspector() {
  GS.ihide = !GS.ihide;
  if (GS.ihide && S.stack.length) closeDrawer(true);
  gsSync();
}
function gsCurTitle() {
  const dr = root.querySelector('#drawer');
  if (dr && !dr.classList.contains('on') && GS.side && GS.side.isConnected) return gsTxt(GS.side.querySelector('h4, h3, .dr-h')) || '';
  return gsTxt(root.querySelector('#drBody .dr-h'));
}
/** 模組自己的檢查器（ssot-ui 的 .ssot-split > aside.ssot-insp）在寬螢幕時放進右側容器（G-16：各模組的內容不改，容器共用）。 */
function gsHostSide(dr, dock) {
  const host = dr.querySelector('#gsIHost');
  if (!host) return false;
  const inner = root.querySelector('#inner');
  let side = [...root.querySelectorAll('#inner .ssot-split > aside.ssot-insp')][0] || null;
  if (!side && GS.side && GS.side.parentElement === host && GS.sideFrom && GS.sideFrom.isConnected && inner && inner.contains(GS.sideFrom)) side = GS.side;
  if (!dock || !side) {
    if (GS.side && GS.side.parentElement === host) host.replaceChildren();
    GS.side = null;
    dr.classList.remove('gs-hosting');
    return false;
  }
  if (side.parentElement !== host) {
    GS.sideFrom = side.parentElement;
    GS.sideFrom.classList.add('gs-inspless');
    GS.side = side;
    host.replaceChildren(side);
  }
  dr.classList.add('gs-hosting');
  return true;
}
function gsPaintInspector() {
  const dr = root.querySelector('#drawer');
  if (!dr) return;
  const dock = GS.dock && !dr.classList.contains('jo-dock');
  const hosting = gsHostSide(dr, dock);
  // 沒有選任何東西時不佔寬（金額欄、表格不被擠）；選了一列或打開一筆才停靠在右側。
  const open = dr.classList.contains('on');
  const full = dock && (open || hosting);
  dr.classList.toggle('gs-docked', full);
  root.classList.toggle('gs-dock', full);
  if (full && !open) dr.inert = false;
  // 停靠時不是 modal；不停靠時交還給原本的程式（日誌的停靠檢查器自己設 aria-modal）。
  if (full) { dr.setAttribute('aria-modal', 'false'); dr.dataset.gsAm = '1'; }
  else if (dr.dataset.gsAm) { if (!dr.classList.contains('jo-dock')) dr.setAttribute('aria-modal', 'true'); delete dr.dataset.gsAm; }
  // 第 37 輪 G-18：「紀錄」分頁每個人都有——負責人看這一筆的全部改動，成員只看自己的（伺服器以列代號＋本人過濾）。
  // 模組自己的分段收進容器的分頁列：藏起模組那一排，容器的分頁代按。
  const segs = !open ? gsModuleSegs() : [];
  segs.forEach(x => x.classList.add('gs-absorbed'));
  const opts = !open ? gsModuleOpts() : new Map();
  const modOn = [...opts.entries()].find(([, b]) => b.classList.contains('on') || b.getAttribute('aria-selected') === 'true' || b.getAttribute('aria-pressed') === 'true');
  // 26i #8：模組自己有「紀錄」分段（帳本、報帳進度、確認文件、月結）時，容器的「紀錄」不再多一顆——只留模組那一個
  const modLog = opts.has('紀錄');
  if (modOn && (GS.itab !== 'log' || modLog) && !(GS.itab === 'ai' && !opts.has('AI'))) GS.itab = modOn[0] === '檢查器' ? 'insp' : modOn[0] === 'AI' ? 'ai' : 'x:' + modOn[0];
  if (GS.itab.startsWith('x:') && !opts.has(GS.itab.slice(2))) GS.itab = 'insp';
  const bar = dr.querySelector('.gs-itabs');
  if (bar) {
    bar.querySelectorAll('[data-gs-itab^="x:"]').forEach(b => b.remove());
    const logBtn = bar.querySelector('[data-gs-itab="log"]');
    [...opts.keys()].filter(t => t !== '檢查器' && t !== 'AI').forEach(t => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.dataset.gsItab = 'x:' + t;
      b.textContent = t;
      b.addEventListener('click', () => gsSetITab('x:' + t));
      bar.insertBefore(b, logBtn);
    });
    if (logBtn) logBtn.hidden = modLog;
    bar.querySelectorAll('[data-gs-itab]').forEach(b => { const on = b.dataset.gsItab === GS.itab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  }
  // 容器自己的內容：AI（模組沒有自己的 AI 分段時）與紀錄
  const own = GS.itab === 'log' || (GS.itab === 'ai' && !opts.has('AI'));
  dr.dataset.gsItab = own ? GS.itab : 'insp';
  const pane = dr.querySelector('#gsIPane');
  if (!pane) return;
  if (!own || (!open && !hosting)) { if (GS.paneKey) { pane.innerHTML = ''; GS.paneKey = ''; } return; }
  const cur = open && S.stack.length ? S.stack[S.stack.length - 1] : null;
  const title = gsCurTitle();
  if (GS.itab === 'ai') {
    const obj = gsCurObject(cur) || gsPageObject();
    const key = 'ai:' + (obj ? obj.type + ':' + obj.id : title);
    if (GS.paneKey === key && pane.childNodes.length) return;
    GS.paneKey = key;
    pane.innerHTML = `<div class="gs-ip-h">${esc(title)}</div>`;
    if (obj && typeof aiInspectorMount === 'function') {
      const host = doc.createElement('div');
      pane.appendChild(host);
      aiInspectorMount(host, { type: obj.type, id: obj.id, label: title });
      return;
    }
    const parent = !cur && GS.side ? GS.side.querySelector('[data-ssot-notes]')?.dataset.ssotNotes : '';
    const keys = cur ? [cur.id, cur.type + ':' + cur.id] : parent ? [parent] : [];
    const notes = typeof ssotNotesOf === 'function' ? keys.flatMap(k => ssotNotesOf(k)).filter(n => n.aiNote) : [];
    pane.insertAdjacentHTML('beforeend', notes.length
      ? notes.map(n => `<div class="gs-ip-r"><span class="gs-ip-ai">AI</span><span>${esc(n.x)}</span><em>${esc(n.day || n.ts || '')}</em></div>`).join('')
      : `<div class="gs-empty">這一筆還沒有 AI 備註</div>`);
    return;
  }
  const logObj = gsCurObject(cur);
  const logKey = 'log:' + (logObj ? logObj.type + ':' + logObj.id : title);
  if (GS.paneKey === logKey && pane.childNodes.length) return;
  GS.paneKey = logKey;
  // 第 37 輪 G-18：紀錄分頁讀伺服器的稽核紀錄（正式模式）；遮蔽與「成員只看自己的」在伺服器做。
  atRecordPane(pane, title, logObj);
}
/** 檢查器裡這一筆是哪個物件（給 AI 分頁）：打開的抽屜，或停靠的模組檢查器上的代號。 */
const GS_AI_TYPES = { issue: 'issue', tk: 'issue', project: 'project', occasion: 'occasion', oc: 'occasion', rhythm: 'rhythm', rh: 'rhythm', txn: 'txn', asset: 'asset', link: 'link', commitment: 'commitment', cm: 'commitment', decision: 'decision', thread: 'thread', request: 'request', gsreq: 'request' };
function gsCurObject(cur) {
  if (cur && GS_AI_TYPES[cur.type] && cur.id && cur.id !== 'x') return { type: GS_AI_TYPES[cur.type], id: String(cur.id) };
  const side = GS.side;
  if (!side) return null;
  const k = side.getAttribute('data-om-insp') || side.getAttribute('data-ssot-key') || '';
  const m = /^([a-z_]+):(.+)$/.exec(k);
  if (m && GS_AI_TYPES[m[1]]) return { type: GS_AI_TYPES[m[1]], id: m[2] };
  const iss = side.querySelector('[data-pmd-issue]');
  if (iss) return { type: 'issue', id: iss.getAttribute('data-pmd-issue') };
  return null;
}
/**
 * 沒有選物件時，這一頁本身是哪個物件（第 26 輪 V25）：專案總覽／專案頁＝那個專案。
 * 只回傳畫面上本來就看得到的專案（store 已依席位過濾，成員再看是否參與）；AI 的伺服器照樣再查一次。
 */
function gsPageObject() {
  if (S.wb !== 'project' || S.pmList || !S.proj || typeof P !== 'function') return null;
  const p = P(S.proj);
  if (!p) return null;
  if (typeof pmIsMember === 'function' && !pmIsMember(p)) return null;
  return { type: 'project', id: String(p.id) };
}
const gsBaseOpenDrawer = openDrawer;
openDrawer = function (...a) {
  gsClosePop();
  if (GS.ihide && gsCanDock()) { GS.ihide = false; }
  const out = gsBaseOpenDrawer(...a);
  gsSync();
  return out;
};
const gsBaseCloseDrawer = closeDrawer;
closeDrawer = function (...a) {
  const out = gsBaseCloseDrawer(...a);
  if (GS.itab === 'log' || GS.itab === 'ai') GS.itab = 'insp';
  if (root.classList.contains('gs-on')) gsPaintInspector();
  return out;
};
const gsBasePaintDrawer = paintDrawer;
paintDrawer = function (...a) { const out = gsBasePaintDrawer(...a); gsPaintInspector(); return out; };

/* ------------------------------------------------------------------ */
/* 鍵盤：C、⌘1–6、⌘⇧S、⌘,、⌘\、F6、G N、?                              */
/* ------------------------------------------------------------------ */
listen('keydown', e => {
  if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
  const t = e.target;
  const typing = gsTyping(t);
  const overlay = root.querySelector('#modalWrap.on, #cmdkWrap.on, #formModalWrap.on:not(.jo-dock)');
  const meta = e.metaKey || e.ctrlKey;
  if (e.key === 'Escape' && GS.pop) { e.preventDefault(); const a = GS.popAnchor; gsClosePop(); a?.focus?.(); return; }
  // 帳號選單（頭像）：Esc 關掉，焦點回到頭像
  if (e.key === 'Escape' && root.querySelector('#acctMenu')) { e.preventDefault(); closeAccountMenu(); root.querySelector('#userBtn')?.focus?.(); return; }
  if (meta && e.shiftKey && String(e.key).toLowerCase() === 's') { e.preventDefault(); gsSwitchSpace(space === 'team' ? 'personal' : 'team'); return; }
  if (meta && e.shiftKey && String(e.key).toLowerCase() === 'u') { if (VIEWER && !canSwitchActor()) return; e.preventDefault(); switchActorView(); return; }
  if (overlay) return;
  if (meta && !e.shiftKey && !e.altKey && /^[1-6]$/.test(e.key) && space === 'team') {
    const b = gsRailButtons()[+e.key - 1];
    if (b) { e.preventDefault(); b.click(); }
    return;
  }
  if (meta && e.key === ',') { e.preventDefault(); openSettings('basic'); return; }
  if (meta && e.key === '\\' && S.wb !== 'journal') { e.preventDefault(); gsToggleInspector(); return; }
  if (e.key === 'F6') {
    const dr = root.querySelector('#drawer.on');
    if (!dr) return;
    e.preventDefault();
    if (dr.contains(shadow.activeElement)) (root.querySelector('#inner tr.sel, #inner .sel, #inner [tabindex="0"], #inner button') || root.querySelector('#inner'))?.focus?.();
    else dr.querySelector('input, textarea, button:not([data-gs-itab])')?.focus();
    return;
  }
  if (typing || meta || e.altKey) return;
  if (GS.gPending && String(e.key).toLowerCase() === 'n') { GS.gPending = 0; e.preventDefault(); gsGoNotices(); return; }
  GS.gPending = String(e.key).toLowerCase() === 'g' && !e.shiftKey ? Date.now() : 0;
  if (GS.gPending) { setTimeout(() => { if (Date.now() - GS.gPending >= 1400) GS.gPending = 0; }, 1500); return; }
  if (e.key === 'c' || e.key === 'C') { if (S.stack.length && root.querySelector('#drawer.on:not(.gs-docked)')) return; e.preventDefault(); polishCreate(); return; }
  if (e.key === '?') { e.preventDefault(); gsShortcuts(); }
});

/* ------------------------------------------------------------------ */
/* 掛勾：每次畫完對一次外框                                              */
/* ------------------------------------------------------------------ */
const gsBaseEnhance = enhanceView;
enhanceView = function () {
  gsBaseEnhance();
  gsSync();
};
const gsBaseSwitchSpace = switchSpace;
switchSpace = function (next) { gsRemember(); gsClosePop(); return gsBaseSwitchSpace(next); };

/* 回覆追蹤的「有沒有變」基準：replies 在載入時就記下簽名，但後面幾個模組（訊號的示範請求等）
   之後才補進資料，1.5 秒後第一次比對一定不一樣 → 整頁重畫，正在打的提及清單、游標都被重建。
   外殼最後載入：在這裡重新取一次基準，之後只有真的變了才重畫。 */
if (typeof rqSignature === 'function') rqSig = rqSignature();
