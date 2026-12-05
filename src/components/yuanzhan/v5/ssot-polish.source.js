/* ==================================================================
   SSOT 精簡層（PLN-077 · RES-045 提案 A）

   最後載入，只做減法：
   - 標題列只留「模組名＋分頁」：拿掉情境標語與「主操作面：…」設計說明。
     日誌那一格改成只在開始一天之後顯示「08:50 開始」。
   - 拿掉開發用的入口：資料流、設計說明、版本字樣、「介面示例」。
   - 只有原型資料、不會保存的分頁先收起來（容量的流量指標／預測、訊號的對話分析），
     資料與程式都還在，之後要開回來只要從 POLISH_HIDDEN_TABS 拿掉。
   ================================================================== */

/** 收起來的分頁：模組 id → 分頁名稱。分頁索引不動（其他地方用索引跳轉）。
 *  檢查腳本以 initialState.polishShowHiddenTabs 打開，讓收起來但程式還在的功能仍有回歸覆蓋。 */
const POLISH_HIDDEN_TABS = initialState?.polishShowHiddenTabs ? {} : { capacity: ['流量指標', '預測'], signal: ['對話分析'], ai: ['AI 團隊'] };

function polishHiddenTab(wb, i) {
  const w = WB.find(x => x.id === wb);
  const names = POLISH_HIDDEN_TABS[wb];
  return !!(w && names && names.includes(w.tabs[i]));
}

const polishBaseSetTab = setTab;
setTab = function (i) {
  if (polishHiddenTab(S.wb, i)) i = 0;
  return polishBaseSetTab(i);
};

const polishBaseEnhance = enhanceView;
enhanceView = function () {
  polishBaseEnhance();
  // 跳轉進來落在收起來的分頁（例如舊連結）：回到第一個分頁。
  if (polishHiddenTab(S.wb, S.tab)) { setTab(0); return; }
  const names = POLISH_HIDDEN_TABS[S.wb];
  if (names) root.querySelectorAll('#tabs .tab').forEach(b => { if (names.includes(b.textContent.trim())) b.remove(); });
  polishGroupTabs();

  polishLocalize();

  const scn = $('#wbScn');
  if (scn) scn.textContent = '';
  const rule = $('#wbRule');
  if (rule && !rule.querySelector('.header-extra')) {
    const start = S.wb === 'journal' && typeof jcStartAt === 'function' && space === 'team' ? jcStartAt(DB.me, S.jday) : '';
    rule.textContent = start ? start + ' 開始' : '';
  }
};

function polishCreate() {
  openCmdk();
  const input = $('#cmdkInput');
  if (!input) return;
  input.value = '新增';
  filterCmdk('新增');
}

/* ---------- 確定訊號的「標記已處理」要記住 ----------
   原本只放在記憶體（DB.signalDone），重新整理就全部回來。存成個人設定 signal.done（逗號分隔的訊號 id），
   不新增資料表；只保留目前還存在的訊號，避免越存越長。 */
const SIGNAL_DONE_KEY = 'signal.done';
(function polishLoadSignalDone() {
  const raw = SETTINGS && SETTINGS.personal && SETTINGS.personal[SIGNAL_DONE_KEY];
  if (typeof raw === 'string' && raw) raw.split(',').forEach(id => { if (id) DB.signalDone[id] = true; });
})();
function polishSaveSignalDone() {
  if (!SETTINGS || !SETTINGS.personal) return;
  const live = new Set(buildSignals().map(s => s.id));
  const ids = Object.keys(DB.signalDone).filter(id => DB.signalDone[id] && live.has(id));
  let value = ids.join(',');
  while (value.length > 4000 && ids.length) { ids.shift(); value = ids.join(','); }
  SETTINGS.personal[SIGNAL_DONE_KEY] = value;
  fetch('/api/company/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: SIGNAL_DONE_KEY, value }) })
    .then(res => { if (!res.ok) throw new Error(String(res.status)); })
    .catch(() => toast('「已處理」沒有存起來，重新整理後這則訊號會再出現'));
}
const polishBaseDoneSignal = doneSignal;
doneSignal = function (id) {
  polishBaseDoneSignal(id);
  polishSaveSignalDone();
};

const polishBaseRenderRail = renderRail;
renderRail = function () {
  polishBaseRenderRail();
  // 柔光佈景的「建立」（Google 式主要動作）：打開 ⌘K 並先篩出新增類的指令。其他佈景用 CSS 藏起來。
  const rail = root.querySelector('#rail');
  if (rail && !rail.querySelector('.rail-create')) rail.insertAdjacentHTML('afterbegin', `<button type="button" class="rail-create" onclick="polishCreate()">${svg('plus', 18)}<span>建立</span></button>`);
  // 正式資料下「介面示例」是錯的；示例模式由頁面上方的橫幅說明，不必在側欄再講一次。
  root.querySelectorAll('#rail .mode-label').forEach(el => el.remove());
  if (space !== 'team') {
    // 個人空間：私人日誌之後接上個人的工作專案（/work，資料庫裡的個人專案）。
    const first = root.querySelector('#rail .rail-i');
    if (first && !root.querySelector('#rail .polish-work')) first.insertAdjacentHTML('afterend', `<a class="rail-i polish-work" href="/work">${svg('project')}<em>工作</em></a>`);
    return;
  }
  const btn = nm => [...root.querySelectorAll('#rail .rail-i')].find(b => b.querySelector('em')?.textContent.trim() === nm);
  // 容量、承諾、文件不再是側欄的模組（RES-045 第 2 輪）：分頁接到營運與專案，文件庫在專案總表。
  for (const nm of ['容量', '承諾', '文件']) btn(nm)?.remove();
  const host = POLISH_HOST[S.wb];
  if (host) btn(WB.find(w => w.id === host)?.nm)?.classList.add('on');
  // 通知併進訊號：鈴鐺的未讀數加到訊號的徽章上。
  const sig = btn('訊號');
  // 「請你回覆／做決定」已經算在回覆追蹤的徽章裡，通知未讀只加其他種類，同一件事不算兩次。
  const unread = typeof ntItems === 'function' ? ntItems().filter(i => !i.seen && i.kind !== 'ask').length : 0;
  if (sig && unread) {
    const b = sig.querySelector('.bdg');
    const n = (b ? parseInt(b.textContent, 10) || 0 : 0) + unread;
    if (b) b.textContent = n; else sig.insertAdjacentHTML('beforeend', `<i class="bdg">${n}</i>`);
  }
};

/* ---------- 呈現層合併：營運＋容量、專案＋承諾 ----------
   模組 id 不變（很多地方依 S.wb 判斷），只把分頁接到另一個模組的分頁列上，標題與側欄跟著主模組。 */
const POLISH_HOST = { capacity: 'operating', commit: 'project' };
const POLISH_GUEST_TABS = {
  operating: [['capacity', 0, '配置'], ['capacity', 3, '出勤']],
  project: [['commit', 0, '內部承諾'], ['commit', 1, '外部承諾']]
};
function polishGuestBtn([wb, i, nm]) {
  const on = S.wb === wb && S.tab === i;
  return `<button type="button" class="tab ${on ? 'on' : ''}" onclick="nav('${wb}',${i})">${nm}</button>`;
}
function polishGroupTabs() {
  if (space !== 'team') return;
  const tabs = $('#tabs');
  if (!tabs) return;
  const host = POLISH_HOST[S.wb] || S.wb;
  const guests = POLISH_GUEST_TABS[host];
  if (!guests) return;
  if (host === 'operating') {
    if (S.wb === 'capacity') {
      const w = WB.find(x => x.id === 'operating');
      if (!w) return;
      $('#wbName').textContent = w.nm;
      tabs.innerHTML = w.tabs.map((t, i) => `<button type="button" class="tab" onclick="nav('operating',${i})">${t}</button>`).join('');
    }
    tabs.insertAdjacentHTML('beforeend', guests.map(polishGuestBtn).join(''));
    return;
  }
  // 專案：只在總表那一層接上承諾；進了某個專案，分頁列是那個專案自己的。
  if (S.wb === 'commit') {
    $('#wbName').textContent = '專案';
    tabs.innerHTML = `<button type="button" class="tab" onclick="nav('project',0);pmList()">所有專案</button>` + guests.map(polishGuestBtn).join('');
  } else if (S.wb === 'project' && S.pmList) {
    tabs.insertAdjacentHTML('beforeend', guests.map(polishGuestBtn).join(''));
  }
}

/* ---------- 通知併進訊號 · 待處理 ---------- */
const polishBaseSignal = VIEWS.signal;
VIEWS.signal = tab => {
  const base = polishBaseSignal(tab);
  if (tab !== 0 || space !== 'team' || typeof ntItems !== 'function') return base;
  const items = ntItems();
  if (!items.length) return base;
  const unread = items.filter(i => !i.seen).length;
  const rows = items.slice(0, 20).map(i => `<button type="button" class="row nt-row ${i.seen ? 'seen' : ''}" onclick="ntOpen('${i.kind}','${esc(i.ref)}')">
      ${i.seen ? '' : '<span class="nt-dot" aria-label="新的"></span>'}<span class="t">${esc(i.title)}</span><span class="m">${esc(i.text || '')}</span><span class="nt-at">${esc(ntTime(i.at))}</span></button>`).join('');
  const act = unread ? `<button type="button" class="btn sm" onclick="ntMarkAllSeen();render()">全部已讀</button>` : '';
  return base + `<div style="height:12px"></div>` + panel('通知', unread ? unread + ' 則未讀' : '', `<div class="nt-rows">${rows}</div>`, act, true);
};

// 版本字樣、資料流、設計說明三個入口用 CSS 收起（ssot-polish.css）：其他程式還會寫它們，元素要留著。

/** 原型留下的英文表頭與面板標題：畫面上一律中文，欄位資料不動。 */
const POLISH_TH = { Task: '工作', Project: '專案', Size: '大小', Status: '狀態', Started: '開始', Done: '完成', Age: '天數', Owner: '負責人', ID: '編號' };
function polishLocalize() {
  const inner = $('#inner');
  if (!inner) return;
  inner.querySelectorAll('th').forEach(th => {
    const t = th.textContent.trim();
    if (POLISH_TH[t] && th.children.length === 0) th.textContent = POLISH_TH[t];
  });
  if (S.wb !== 'capacity') return;
  inner.querySelectorAll('.panel-h h3').forEach(h => {
    if (h.textContent.indexOf('Weekly Capacity · ') === 0) h.textContent = h.textContent.slice('Weekly Capacity · '.length);
    else if (h.textContent === '工作項目只要六欄') {
      h.textContent = '工作項目';
      h.parentElement.querySelector('.sub')?.remove();
    }
  });
}

/* ---------- 說明句：只拿掉解釋「為什麼／怎麼運作」的段落，資料與空狀態留著 ----------
   `.note` 同時被拿來放資料（期間、未通過項數、工時），不能整類隱藏；這裡依開頭比對。
   開頭對到的整段移除；→ 右邊有字的改成那幾個字。 */
const POLISH_PROSE = [
  '日曆與清單是', '拖曳卡片改變', '表格視圖把', '「補入帳」會把', '稽核軌跡與「資料流」不同', 'B＝數量',
  '這些規則寫在 runtime', '席位目前來自環境變數', '設定的變更會記在', '這些營運資料目前仍是合成', '基礎與個人設定存在',
  '填了日期的里程碑才會進', '遷移時刻意', '這是介面示例：稽核', '也可以把檔案直接拖到', '官方帳號開通後', '連結後才會收到個人推播',
  '每日摘要尚未啟用', '五項全成立才結算', '給外包、接案者的外部報帳連結尚未開放', '補齊金額與歸屬後', '點一列開抽屜',
  '鎖定這個月時，會把', '里程碑獎金掛在里程碑上', '設定銀行帳戶與期初餘額後計算', 'Management 若長期超過'
];
const POLISH_SHORTEN = [['尚無反向連結。', '尚無反向連結'], ['尚無子任務。', '尚無子任務'], ['尚無關聯。', '尚無關聯'], ['這一次開啟後還沒有標記已處理的訊號', '沒有'], ['還沒有物件從這頁誕生', '沒有']];
function polishProse(scope) {
  if (!scope) return;
  scope.querySelectorAll('.note, .hint, .cc-note, .cf-muted, .panel-h .sub, .kpi .s, .empty').forEach(el => {
    const t = el.textContent.trim();
    if (POLISH_PROSE.some(p => t.startsWith(p))) { el.remove(); return; }
    const sh = POLISH_SHORTEN.find(([p]) => t.startsWith(p));
    if (sh) el.textContent = sh[1];
  });
}
const polishBaseEnhance2 = enhanceView;
enhanceView = function () {
  polishBaseEnhance2();
  polishProse($('#inner'));
  if (space === 'personal' && S.wb === 'journal') polishPersonalJournal();
};
/** 個人空間的日誌：自己的本子不需要「僅自己」標籤，也不需要在自己的頁面上給自己留言。 */
function polishPersonalJournal() {
  const inner = $('#inner');
  if (!inner) return;
  inner.querySelectorAll('.panel-h .chip').forEach(c => { if (c.textContent.trim() === '僅自己') c.remove(); });
  inner.querySelectorAll('.panel-h h3').forEach(h => { if (h.textContent.trim() === '私人備註') h.closest('.panel')?.remove(); });
}
const polishBasePaintDrawer = paintDrawer;
paintDrawer = function (...args) {
  const out = polishBasePaintDrawer.apply(this, args);
  polishProse($('#drBody'));
  return out;
};

/* ---------- 表單：標題就是標題，不再有重複的麵包屑與規則說明 ---------- */
const POLISH_FORM_SUB = [
  '專案類型必須在啟動前確認', '里程碑是對外承諾的交付點', '手動建立的事件可自由編輯與刪除', '五個欄位：', 'TODO 是要做的事',
  '建立後會同時出現在', '金額為負代表支出', '改名稱不會改變參考碼', '貼上網址，存成一個'
];
if (typeof paintFormModal === 'function') {
  const polishBasePaintForm = paintFormModal;
  paintFormModal = function (...args) {
    const out = polishBasePaintForm.apply(this, args);
    const crumb = $('#fmCrumb');
    if (crumb) crumb.style.display = 'none';
    const sub = $('#fmSub');
    if (sub) {
      sub.innerHTML = sub.innerHTML.replace(/　·　五欄都要填（Handbook B\.3）/, '');
      const t = sub.textContent.trim();
      if (!t || POLISH_FORM_SUB.some(p => t.startsWith(p))) sub.style.display = 'none';
    }
    return out;
  };
}

/* ------------------------------------------------------------------
   寫入權限跟伺服器同一套（PLN-077 · SSOT-10，審查決定 D19）

   伺服器（operating-commands.service.ts）會擋的寫入，畫面先不給入口，
   免得填完表單才被拒絕。真的送出去被擋，operating-persistence 會把那幾列換回伺服器上的樣子。
   ------------------------------------------------------------------ */

/** 專案負責人（帶領）；參與＝帶領，或專案裡有自己負責的工作。與伺服器的 projectAccess() 同一條。 */
function polishLeads(pid) {
  const p = P(pid);
  return isOwner() || (!!p && p.owner === DB.me);
}
function polishJoins(pid) {
  // 參與＝可以整理（PROJ-03）：負責人在「成員」設成檢視的人不行；沒設定的照舊看有沒有自己負責的工作
  if (polishLeads(pid)) return true;
  const level = pmMemberLevel(P(pid), DB.me);
  if (level) return level === 'edit';
  return DB.issues.some(t => t.p === pid && t.owner === DB.me);
}
function polishRefuse(message) {
  toast(message);
  return false;
}
const POLISH_LEDGER_ONLY = '帳本由負責人記帳；你的單據請從金流的收件匣或報帳送出。';
const POLISH_LEAD_ONLY = '期的範圍、預算與狀態只有專案負責人可以調整。';
const POLISH_JOIN_ONLY = '只有參與這個專案的人（專案負責人或有負責工作的人）可以調整。';

// 帳本：成員的 # 選單不列「交易」，召喚與「新增交易」直接說明單據該去哪裡。
const polishBaseSummonHits = summonHits;
summonHits = q => polishBaseSummonHits(q).filter(it => it.k !== 'txn' || isOwner());
const polishBaseSummonObject = summonObject;
summonObject = function (ty, ...rest) {
  if (ty === 'txn' && !isOwner()) return polishRefuse(POLISH_LEDGER_ONLY);
  return polishBaseSummonObject.call(this, ty, ...rest);
};
const polishBaseFormTxn = formTxn;
formTxn = id => (!id && !isOwner() ? polishRefuse(POLISH_LEDGER_ONLY) : polishBaseFormTxn(id));

// 期連著合約與預算：只有專案負責人；階段：參與這個專案的人。
PM_ST.cycle.guard = c => polishLeads(c.projectId) || polishRefuse(POLISH_LEAD_ONLY);
PM_ST.stage.guard = ph => polishJoins(ph.projectId) || polishRefuse(POLISH_JOIN_ONLY);
const polishBaseFormPmCycle = formPmCycle;
formPmCycle = function (id) {
  const c = id ? pmCycle(id) : null;
  if (!polishLeads(c ? c.projectId : S.proj)) return polishRefuse(POLISH_LEAD_ONLY);
  return polishBaseFormPmCycle.apply(this, arguments);
};
const polishBasePmInitForm = pmInitForm;
pmInitForm = function () {
  if (!polishLeads(S.proj)) return polishRefuse(POLISH_LEAD_ONLY);
  return polishBasePmInitForm.apply(this, arguments);
};
const polishBaseFormPmStage = formPmStage;
formPmStage = function (id) {
  const ph = id ? pmPhase(id) : null;
  if (!polishJoins(ph ? ph.projectId : S.proj)) return polishRefuse(POLISH_JOIN_ONLY);
  return polishBaseFormPmStage.apply(this, arguments);
};
const polishBasePmStageClose = pmStageClose;
pmStageClose = function (id) {
  const ph = pmPhase(id);
  if (ph && !polishJoins(ph.projectId)) return polishRefuse(POLISH_JOIN_ONLY);
  return polishBasePmStageClose.apply(this, arguments);
};

// 專案硬碟：團隊空間要參與專案、個人空間只有作者；客戶可見只有專案負責人能開。
function polishFolderWritable(f) {
  if (!f || isOwner()) return true;
  if (f.space === 'personal') return f.author === DB.me || polishRefuse('個人空間的資料夾只有建立的人可以修改。');
  return polishJoins(f.projectId) || polishRefuse('只有參與這個專案的人可以整理專案硬碟。');
}
const polishBasePmVisOptions = pmVisOptions;
pmVisOptions = function (parent) {
  const opts = polishBasePmVisOptions.apply(this, arguments);
  return parent && !polishLeads(parent.projectId) ? opts.filter(o => (Array.isArray(o) ? o[0] : o) !== 'CLIENT_VISIBLE') : opts;
};
const polishBasePmDriveEnable = pmDriveEnable;
pmDriveEnable = function (mode) {
  // 完整的預設樹會建一個客戶可見的［共用］資料夾。
  const ok = mode === 'full' ? polishLeads(S.proj) : polishJoins(S.proj);
  if (!ok) return polishRefuse(mode === 'full' ? '完整的專案硬碟含客戶可見的共用資料夾，請專案負責人建立。' : '只有參與這個專案的人可以整理專案硬碟。');
  return polishBasePmDriveEnable.apply(this, arguments);
};
const polishBaseFormPmFolder = formPmFolder;
formPmFolder = function (parentId) {
  const parent = pmFolder(parentId);
  if (parent && !isOwner() && !polishJoins(parent.projectId)) return polishRefuse('只有參與這個專案的人可以整理專案硬碟。');
  return polishBaseFormPmFolder.apply(this, arguments);
};
const polishBaseFormPmFolderEdit = formPmFolderEdit;
formPmFolderEdit = function (id) {
  return polishFolderWritable(pmFolder(id)) && polishBaseFormPmFolderEdit.apply(this, arguments);
};
const polishBaseFormPmFolderMove = formPmFolderMove;
formPmFolderMove = function (id) {
  return polishFolderWritable(pmFolder(id)) && polishBaseFormPmFolderMove.apply(this, arguments);
};
const polishBasePmFolderDelete = pmFolderDelete;
pmFolderDelete = function (id) {
  return polishFolderWritable(pmFolder(id)) && polishBasePmFolderDelete.apply(this, arguments);
};

/* ---------- 成員看「系統發現」只列自己負責或參與的（Owner 2026-12-06 決定，SIG-05） ----------
   工作類（逾期、停滯、Blocker、缺 Evidence）看負責人或審核人；承諾看負責人；討論串看是否是自己參與的專案；
   缺憑證是記帳的事，成員不記帳（SSOT-10），不列。負責人看全部。 */
const polishBaseBuildSignals = buildSignals;
buildSignals = function () {
  const all = polishBaseBuildSignals();
  if (isOwner()) return all;
  return all.filter(sg => {
    const id = String(sg.id || '');
    let m;
    if (id === 'sig-vch') return false;
    if ((m = id.match(/^sig-(?:due|age|blk|ev)-(.+)$/))) { const i = ISS(m[1]); return !!i && (i.owner === DB.me || i.reviewer === DB.me); }
    if ((m = id.match(/^sig-cmt-(.+)$/))) { const c = (DB.commitments || []).find(x => x.id === m[1]); return !!c && c.owner === DB.me; }
    if ((m = id.match(/^sig-thr-(.+)$/))) { const t = (DB.threads || []).find(x => x.id === m[1]); return !!t && myProjects().includes(t.p); }
    return true;
  });
};
