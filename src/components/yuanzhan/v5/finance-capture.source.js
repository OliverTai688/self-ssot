/* ==================================================================
   金流 › 收單：多檔批次上傳、連拍、拍完一次處理（新版介面第 12 輪 · F-03／F-04／F-05）
   PLN-077 §5 Owner 決定 #23：先修「拍照、選檔、拖放都只收第一個檔」；
   自己寫的相機頁（getUserMedia）要 iOS 實測後再上，這一輪的連拍用系統相機（input capture）。

   F-03 隨時入口＋連拍不中斷
     手機寬度的成員打開收件匣＝拍照首頁：正中央拍照鍵、「從相簿選多張（一次最多 30 張）」、我的收單。
     按拍照：連拍面板蓋在畫面上，同時直接開系統相機；拍一張回來顯示「已存第 N 張」，
     再按快門拍下一張，不問金額、不跳表單；左下縮圖堆點一下刪掉剛拍的那張；按「完成」看這一批。
   F-04 拍完一次處理
     「處理 N 張」：勾選＝可送出（有金額才能勾），歸屬一次套用，「送出 N 筆」；
     「逐張確認」：金額、日期、是什麼、歸屬一張卡片一次填，「確認，下一張」；
     送出結果：只留下要補的那幾張（重拍或手填），並顯示送出的單現在在哪一步。
   F-05 桌面批次處理表
     頂部上傳條「剛加入 N 張 · 上傳 k / N」，邊傳邊處理；超過 5 MB 或格式不對的在條上標紅說明；
     點一列開右側檢查器（照片＋欄位＋「確認，下一筆」），J／K 上下、Enter 確認、Space 看大圖；
     批次列主按鈕改成「送出 N 筆」。

   上傳沿用 cfReadFile（R2 presign → PUT → finalize，失敗標 failed；prototype 模式讀成 data URL），
   改成背景佇列逐張上傳；每張存好才建一筆收件（DB.intake，命令管線 create），權限照舊（applyIntakeItem）。
   AI 讀取（金額、日期、品名）：目前沒有讀收據的伺服器路徑。這裡只做畫面契約——收件上有 x.ai
   = { amt, d, t, raw } 時顯示紫色「AI 讀取・待確認」；沒有就不顯示，不假裝讀過。
   ================================================================== */

const FC_MAX = 30;
S.fc = S.fc || { cam: false, sheet: '', sel: '', pick: null, proj: '', card: null, cardKey: '', cardAt: 0, sent: [], done: null };
/** 這一批正在上傳的檔：只存在這一頁的記憶體（File 物件不能持久化）；存好的會變成收件。 */
let fcBatch = [];
/** 這一次連拍拍下的那幾張（縮圖堆、「已存第 N 張」）。 */
let fcShots = [];
let fcSeq = 0;
let fcBusy = false;
let fcFlushTimer = 0;
let fcLastFlush = 0;

const fcArr = files => Array.from(files || []).filter(Boolean);
/** 手機寬度。jsdom 沒有 matchMedia，視為桌面。 */
function fcNarrow() {
  const w = typeof window !== 'undefined' ? window : null;
  return !!(w && typeof w.matchMedia === 'function' && w.matchMedia('(max-width: 760px)').matches);
}
function fcMode() { return S.cfInboxMode || (isOwner() ? 'table' : fcNarrow() ? 'cap' : 'focus'); }
function fcOnInbox() { return S.wb === 'money' && cfKey() === 'inbox'; }
function fcTyping() {
  const a = shadow.activeElement || doc.activeElement;
  if (!a || a === doc.body) return false;
  if (a.isContentEditable) return true;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !/^(file|checkbox|radio|button)$/.test(a.type || '');
}
/** 焦點（或按鍵目標）在任何控制項上：按鈕、chip、勾選框、連結、輸入框⋯⋯的 Enter／Space 照原生行為，不接管。 */
const FC_CONTROLS = 'input,textarea,select,button,a[href],label,[role=button],[role=checkbox],[role=menuitem],[role=tab],[contenteditable],[data-fc-proj],[tabindex]:not([tabindex="-1"])';
function fcOnControl(e) {
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
  const t = path[0];
  if (t && t.closest && t.closest(FC_CONTROLS)) return true;
  const a = shadow.activeElement;
  return !!(a && a.closest && a.closest(FC_CONTROLS));
}
function fcBad(file) {
  if ((file.size || 0) > CF_MAX_BYTES) return '超過 5 MB，請壓縮或改拍一張';
  if (!CF_FILE_TYPES.test(file.name || '')) return '格式不支援，只收 JPG、PNG、WEBP、PDF';
  return '';
}
/** 系統相機拍的檔名都一樣（image.jpg），給它一個看得出順序的名字。 */
function fcTitle(file, n) {
  const base = (file.name || '').replace(/\.[^.]+$/, '').slice(0, 40);
  if (!base || /^(image|photo|img)(\s*\(\d+\))?$/i.test(base)) return `拍照 ${Number(TODAY.slice(5, 7))}/${Number(TODAY.slice(8, 10))} 第 ${n} 張`;
  return base;
}
/** 上傳條只給上傳的人看：共用帳號切換視角時，別人的檔名不會出現在這個席位。 */
const fcLive = () => fcBatch.filter(i => i.st !== 'rm' && i.by === DB.me);
const fcPending = () => fcLive().filter(i => i.st === 'queue' || i.st === 'up' || i.st === 'saved');

/* ------------------------------------------------------------------ */
/* 收檔：拍照、相簿多選、拖放全部走這裡                                  */
/* ------------------------------------------------------------------ */
function fcAdd(files, src) {
  const list = fcArr(files);
  if (!list.length) return [];
  let n = fcLive().filter(i => i.src === src).length;
  const items = list.map((file, k) => {
    const bad = k >= FC_MAX ? `一次最多 ${FC_MAX} 張，這張沒有收，請再選一次` : fcBad(file);
    const it = { key: 'fc' + ++fcSeq, by: DB.me, name: file.name || '收據', bytes: file.size || 0, file: bad ? null : file, st: bad ? 'bad' : 'queue', err: bad, src, intake: '', thumb: '', t: fcTitle(file, ++n) };
    if (!bad && /^image\//.test(file.type || '')) {
      try { it.thumb = URL.createObjectURL(file); } catch { it.thumb = ''; }
    }
    return it;
  });
  if (!fcBatch.some(i => i.st === 'queue' || i.st === 'up')) fcLastFlush = Date.now();
  fcBatch.push(...items);
  if (src === 'cam') fcShots.push(...items.filter(i => i.st !== 'bad').map(i => i.key));
  const bad = items.filter(i => i.st === 'bad').length;
  if (bad) toast(`${bad} 張沒有收：${esc(items.find(i => i.st === 'bad').err)}`);
  if (src === 'pick' && (fcNarrow() || fcMode() === 'cap')) S.fc.sheet = 'list';
  if (!fcOnInbox()) cfGo('inbox');
  else if (fcTyping()) fcPaintLive();
  else render();
  fcCamPaint();
  fcPump();
  return items;
}
/** 背景佇列：一次傳一張，傳完一張就收進收件匣，不必等整批。 */
async function fcPump() {
  if (fcBusy) return;
  fcBusy = true;
  try {
    for (;;) {
      const it = fcBatch.find(i => i.st === 'queue');
      if (!it || !active) break;
      it.st = 'up';
      fcPaintLive();
      try {
        it.f = await cfReadFile(it.file);
        if (it.st === 'up') it.st = 'saved';
      } catch (e) {
        if (it.st === 'up') { it.st = 'fail'; it.err = (e && e.message) || '上傳失敗'; }
      }
      if (!active) return;
      // 一批還在傳：每 1.5 秒收一次（邊傳邊處理），不要每張各跳一次重畫與提示；傳完最後一張立刻收。
      if (!fcBatch.some(i => i.st === 'queue') || Date.now() - fcLastFlush > 1500) fcFlush();
      else fcPaintLive();
    }
  } finally {
    fcBusy = false;
  }
  if (active && fcBatch.some(i => i.st === 'saved')) fcFlush();
}
/**
 * 存好的檔變成收件。使用者正在某一格打字時先不整頁重畫（會吃掉輸入），等他離開那一格再收。
 */
function fcFlush() {
  const ready = fcBatch.filter(i => i.st === 'saved');
  if (!ready.length) { fcPaintLive(); fcCamPaint(); return; }
  if (fcTyping()) {
    clearTimeout(fcFlushTimer);
    fcFlushTimer = setTimeout(fcFlush, 700);
    fcPaintLive();
    return;
  }
  const xs = ready.map(i => {
    const x = { id: nid('INT'), who: i.by, t: i.t, amt: null, d: TODAY, p: '', st: 'draft', file: i.f, reimb: '', txn: '', at: Date.now() };
    i.intake = x.id;
    i.st = 'ok';
    S.cfDraft[x.id] = S.cfDraft[x.id] || {};
    return x;
  });
  const ids = xs.map(x => x.id);
  fcLastFlush = Date.now();
  commit('create', '收件', xs.length === 1 ? xs[0].t : xs.length + ' 張收據', () => {
    DB.intake.unshift(...xs.slice().reverse());
    return [`收件匣 +${xs.length} · 補上金額與歸屬就能送出`];
  }, () => { DB.intake = DB.intake.filter(y => !ids.includes(y.id)); });
  // 連拍時不每張跳一次提示：面板上的「已存第 N 張」就是回饋。
  if (S.fc.cam) $('#toasts')?.lastElementChild?.remove();
  fcCamPaint();
}
function fcRetry(key) {
  const it = fcBatch.find(i => i.key === key);
  if (!it || it.st !== 'fail' || !it.file) return;
  it.st = 'queue';
  it.err = '';
  fcPaintLive();
  fcPump();
}
/** 收起上傳條：只拿掉已經結束的（存好、沒收、失敗），還在傳的留著。 */
function fcDismiss() {
  fcBatch = fcBatch.filter(i => {
    const keep = i.by !== DB.me || i.st === 'queue' || i.st === 'up' || i.st === 'saved';
    if (!keep && i.thumb) { try { URL.revokeObjectURL(i.thumb); } catch { /* 已釋放 */ } }
    return keep;
  });
  render();
}

/* 檔案選擇器：相簿／檔案多選；系統相機一次一張 */
function fcInput(accept, multiple, capture, onFiles) {
  const input = doc.createElement('input');
  input.type = 'file';
  input.accept = accept;
  if (multiple) input.multiple = true;
  if (capture) input.setAttribute('capture', 'environment');
  input.setAttribute('aria-label', capture ? '拍收據' : '選收據（可多選）');
  input.style.display = 'none';
  root.append(input);
  input.onchange = () => {
    const files = fcArr(input.files);
    input.remove();
    if (files.length) onFiles(files);
  };
  input.click();
}
function fcPickMany() { fcInput('.png,.jpg,.jpeg,.webp,.pdf', true, false, files => fcAdd(files, 'pick')); }
function fcShoot() { fcInput('image/*', false, true, files => fcAdd(files, 'cam')); }

/* 既有入口全部改走多檔：cfIngest 吃一個或多個檔；cfPick 遇到 cfIngest 就開多選或連拍 */
cfIngest = Object.assign(files => fcAdd(files && files.length != null ? files : [files], 'pick'), { many: true });
const fcBasePick = cfPick;
cfPick = function (camera, onFile) {
  if (onFile && onFile.many) return camera ? fcCamOpen(true) : fcPickMany();
  return fcBasePick(camera, onFile);
};
cfDrop = function (e, el) {
  e.preventDefault();
  el.classList.remove('over');
  fcAdd(e.dataTransfer && e.dataTransfer.files, 'drop');
};
cfAddButtons = function () {
  return `<button class="btn" type="button" ${bind('click', () => fcCamOpen(true))}>${svg('camera', 13)} 拍照</button><button class="btn" type="button" ${bind('click', () => fcPickMany())}>${svg('upload', 13)} 上傳多張</button>`;
};

/* ------------------------------------------------------------------ */
/* AI 讀取的畫面契約（x.ai = { amt, d, t, raw }）                       */
/* ------------------------------------------------------------------ */
const fcBaseAmtOf = cfAmtOf;
cfAmtOf = function (x) {
  const v = fcBaseAmtOf(x);
  if (v != null) return v;
  const a = x && x.ai ? Number(x.ai.amt) : NaN;
  return a > 0 ? Math.round(a) : null;
};
const fcDraftOf = x => S.cfDraft[x.id] || {};
const fcAiAmt = x => !!(x && x.ai && Number(x.ai.amt) > 0 && x.amt == null && !(fcDraftOf(x).amt != null && fcDraftOf(x).amt !== ''));
const fcAiTitle = x => !!(x && x.ai && x.ai.t && !(fcDraftOf(x).t != null && fcDraftOf(x).t !== ''));
const fcAiDate = x => !!(x && x.ai && fcIso(x.ai.d) && !fcDraftOf(x).d);
const fcTitleOf = x => (fcAiTitle(x) ? String(x.ai.t) : cfTitleOf(x));
function fcIso(d) { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d); }
const fcDateOf = x => { const d = fcDraftOf(x).d; return fcIso(d) ? d : fcAiDate(x) ? x.ai.d : x.d || TODAY; };
const fcAiTip = x => 'AI 讀取・待確認' + (x.ai && x.ai.raw ? '・原文：' + x.ai.raw : '');
const fcAiMark = (x, html) => `<span class="fc-ai" title="${esc(fcAiTip(x))}">${svg('sparkles', 11)}${html}</span>`;

/** 送出：沿用原本的規則，多帶日期與 AI 讀到的品名；回傳有沒有送出去。 */
cfSubmit = function (id, opts) {
  const quiet = !!(opts && typeof opts === 'object' && opts.quiet);
  const x = DB.intake.find(y => y.id === id);
  if (!x || x.who !== DB.me) return deny();
  if (x.st !== 'draft') return false;
  const d = cfReadDraft(id);
  const amt = cfAmtOf(x);
  const p = d.p || x.p;
  const t = (fcTitleOf(x) || '').trim() || x.t;
  const day = fcDateOf(x);
  const miss = [];
  if (!amt) miss.push('金額');
  if (!p) miss.push('歸屬');
  if (miss.length) { S.cfErr = '還差' + miss.join('與') + '。'; render(); return false; }
  const before = { ...x };
  const selfApproved = isOwner();
  // 每一步誰、何時（報帳進度的狀態軸 F-07）。被退回補件的那一張重送時沿用同一筆報帳，退回紀錄留著。
  const stamp = { at: TODAY + ' ' + nowts().slice(0, 5), by: DB.me, amt };
  const back = x.reimb ? DB.reimb.find(y => y.id === x.reimb && y.st === '待送' && y.steps && y.steps.returned) : null;
  const backBefore = back ? { ...back } : null;
  // 歷程只追加（伺服器擋改寫）：這次送出一筆；負責人自己的單同時記核准。
  const adds = [{ act: 'sent', ...stamp }, ...(selfApproved ? [{ act: 'approved', ...stamp }] : [])];
  const r = back || { id: nid('RMB'), who: DB.me, t, amt, st: selfApproved ? '已核' : '已送', d: day, steps: { sent: stamp, ...(selfApproved ? { approved: stamp } : {}), log: adds } };
  S.cfErr = '';
  S.cfChecked = S.cfChecked.filter(i => i !== id);
  S.cfQueueTail = S.cfQueueTail.filter(i => i !== id);
  commit('update', '收件', t + ' 送出', () => {
    Object.assign(x, { amt, p, t, d: day, st: 'unfiled' });
    if (back) Object.assign(back, { t, amt, d: day, st: selfApproved ? '已核' : '已送', steps: { ...back.steps, sent: stamp, ...(selfApproved ? { approved: stamp } : {}), log: [...((back.steps && back.steps.log) || []), ...adds] } });
    else DB.reimb.unshift(r);
    x.reimb = r.id;
    // 退回補件後重送：第一句就是金額前後值（進命令紀錄的 detail），伺服器另外再記一次。
    if (back) return [`退回補件後重送：金額 ${cfAmtChain(back, backBefore.amt)}`, selfApproved ? '已送出 → 帳本的<b>待歸帳</b>' : '已送出，等負責人再核准一次'];
    return selfApproved
      ? ['已送出 → 帳本的<b>待歸帳</b>', '同時記進<b>報帳</b>，等付款']
      : ['已送出，等負責人核准代墊', '核准後進入帳本的待歸帳'];
  }, () => {
    Object.assign(x, before);
    if (back) Object.assign(back, backBefore);
    else DB.reimb = DB.reimb.filter(y => y.id !== r.id);
  });
  if (!quiet) toast(selfApproved ? '已送出，出現在帳本的待歸帳' : '已送出，等負責人核准');
  return true;
};

/* ------------------------------------------------------------------ */
/* 連拍面板（F-03 ②）：蓋在畫面上，不跟著頁面重畫                       */
/* ------------------------------------------------------------------ */
function fcCamOpen(shoot) {
  S.fc.cam = true;
  fcShots = [];
  if (!fcOnInbox()) cfGo('inbox');
  fcCamPaint();
  if (shoot) fcShoot();
}
function fcCamDone() {
  const had = fcShots.some(k => fcBatch.some(i => i.key === k && i.st !== 'rm'));
  S.fc.cam = false;
  fcShots = [];
  fcCamPaint();
  if (had) { S.fc.sheet = 'list'; S.fc.pick = null; }
  render();
}
/** 縮圖堆點一下：刪掉剛拍的那張（還在傳就不收；已經收進收件匣就丟棄那一筆草稿）。 */
function fcCamUndo() {
  const key = fcShots.pop();
  const it = fcBatch.find(i => i.key === key);
  if (!it) return fcCamPaint();
  const was = it.st;
  it.st = 'rm';
  it.file = null;
  if (it.thumb) { try { URL.revokeObjectURL(it.thumb); } catch { /* 已釋放 */ } it.thumb = ''; }
  if (was === 'ok' && it.intake) cfDiscard(it.intake);
  else fcPaintLive();
  toast('刪掉剛拍的那張');
  fcCamPaint();
}
function fcCamPaint() {
  fcDockPaint();
  let el = root.querySelector('#fcCam');
  if (!S.fc.cam || !active) { if (el) el.remove(); return; }
  if (!el) {
    el = doc.createElement('div');
    el.id = 'fcCam';
    el.className = 'fc-cam';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '連拍收據');
    root.append(el);
  }
  const shots = fcShots.map(k => fcBatch.find(i => i.key === k)).filter(i => i && i.st !== 'rm' && i.by === DB.me);
  const n = shots.length, last = shots[n - 1];
  const busy = shots.some(i => i.st === 'queue' || i.st === 'up' || i.st === 'saved');
  const failed = shots.filter(i => i.st === 'fail').length;
  const pic = it => (it && it.thumb ? `<img src="${esc(it.thumb)}" alt="">` : svg('file', 20));
  el.innerHTML = `<div class="fc-cam-top"><b>連拍 · 第 ${n + 1} 張</b></div>
    <div class="fc-cam-frame"><i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i>${last && last.thumb ? `<img src="${esc(last.thumb)}" alt="剛拍的那張">` : `<span class="fc-cam-tip">${svg('camera', 26)}<b>對準收據，按下快門</b><small>用手機的相機拍，拍完回到這裡繼續拍下一張</small></span>`}</div>
    <div class="fc-cam-pill" role="status">${n ? `已存第 ${n} 張${busy ? ' · 背景上傳中' : ''}${failed ? ` · ${failed} 張沒傳上去` : ''}` : '不問金額、不跳表單，拍完再一次處理'}</div>
    <div class="fc-cam-bar">
      <button class="fc-cam-stack" type="button" aria-label="${n ? '刪掉剛拍的那張' : '還沒有拍'}" ${n ? '' : 'disabled'} ${bind('click', () => fcCamUndo())}>${pic(last)}${n ? `<i class="fc-cam-n">${n}</i>` : ''}</button>
      <button class="fc-cam-shutter" type="button" aria-label="${n ? '拍下一張' : '拍照'}" ${bind('click', () => fcShoot())}><i></i></button>
      <button class="fc-cam-done" type="button" ${bind('click', () => fcCamDone())}>完成</button>
    </div>`;
  wire();
}

/* ------------------------------------------------------------------ */
/* 上傳條（F-05 ①）與「已收進收件匣」清單（F-03 ③）：進度就地更新       */
/* ------------------------------------------------------------------ */
const FC_ST = {
  queue: ['排隊', 'muted', 4], up: ['上傳中', 'pri', 50], saved: ['已存', 'ok', 100], ok: ['已存', 'ok', 100],
  fail: ['沒傳上去', 'danger', 100], bad: ['沒有收', 'danger', 0]
};
function fcStrip() {
  const live = fcLive();
  if (!live.length) return '';
  const good = live.filter(i => i.st !== 'bad');
  const done = good.filter(i => i.st === 'ok' || i.st === 'saved').length;
  const pending = fcPending().length;
  const off = live.filter(i => i.st === 'bad' || i.st === 'fail');
  const pct = good.length ? Math.round((done / good.length) * 100) : 0;
  return `<div class="fc-strip" data-fc-live="strip" role="status">
    <div class="fc-strip-h">${svg('upload', 14)}<b>剛加入 ${live.length} 張 · 上傳 ${done} / ${good.length}</b>
      <span class="fc-bar"><i style="width:${pct}%"></i></span>
      <span class="fc-dim">${pending ? '可以邊傳邊處理' : '都傳完了'}</span>
      ${pending ? '' : `<button class="btn sm" type="button" ${bind('click', () => fcDismiss())}>收起</button>`}</div>
    ${off.map(i => `<div class="fc-strip-bad">${svg('warn', 12)}<span>${esc(i.name)}：${esc(i.err || '沒傳上去')}</span>${i.st === 'fail' ? `<button class="btn sm" type="button" ${bind('click', () => fcRetry(i.key))}>${svg('refresh', 11)} 重試</button>` : ''}</div>`).join('')}
  </div>`;
}
function fcListRow(i) {
  const [label, tone, pct] = FC_ST[i.st] || FC_ST.queue;
  const x = i.intake ? DB.intake.find(y => y.id === i.intake) : null;
  const read = x && fcAiAmt(x) ? fcAiMark(x, '已讀 ' + nt(cfAmtOf(x))) : '';
  return `<div class="fc-li ${i.st}" data-fc-item="${esc(i.key)}">
    <span class="fc-li-pic">${i.thumb ? `<img src="${esc(i.thumb)}" alt="">` : svg('file', 16)}</span>
    <span class="fc-li-m"><b>${esc(i.t)}</b>${i.st === 'bad' || i.st === 'fail' ? `<small class="fc-bad">${esc(i.err)}</small>` : `<span class="fc-bar sm ${tone}"><i style="width:${pct}%"></i></span>`}</span>
    ${read || `<span class="ssot-st ${tone}">${label}</span>`}${i.st === 'fail' ? `<button class="btn sm" type="button" ${bind('click', () => fcRetry(i.key))}>重試</button>` : ''}</div>`;
}
function fcListSheet() {
  const live = fcLive();
  const good = live.filter(i => i.st !== 'bad');
  const pending = fcPending().length;
  return `<div class="fc-sheet" data-fc-sheet="list">
    <div class="fc-sheet-h"><h3>${good.length} 張已收進收件匣</h3><p>${pending ? '背景上傳中，可以先離開' : live.length ? '都存好了，可以一次處理' : '這一批已經收起來了'}</p></div>
    <div class="fc-list" data-fc-live="list">${live.map(fcListRow).join('') || '<div class="fc-dim">沒有上傳中的檔</div>'}</div>
    <div class="fc-foot"><button class="btn" type="button" ${bind('click', () => fcCamOpen(true))}>${svg('camera', 13)} 繼續拍</button><span class="sp"></span>
      <button class="btn" type="button" ${bind('click', () => fcSheet(''))}>收起</button>
      <button class="btn pri" type="button" ${bind('click', () => fcSheet('proc'))}>現在處理</button></div>
  </div>`;
}
/** 上傳進度不整頁重畫：只換上傳條與清單那兩塊。 */
function fcPaintLive() {
  if (!active) return;
  // 上傳條還沒畫出來（例如打字中丟進第一批）：插在收件匣標題列下面，不整頁重畫。
  if (fcOnInbox() && !S.fc.sheet && fcMode() !== 'cap' && !root.querySelector('[data-fc-live="strip"]')) {
    const head = root.querySelector('#inner .cf-deck > .cf-deck-h');
    const html = fcStrip();
    if (head && html) head.insertAdjacentHTML('afterend', html);
  }
  root.querySelectorAll('[data-fc-live]').forEach(el => {
    const kind = el.getAttribute('data-fc-live');
    if (kind === 'strip') {
      const html = fcStrip();
      if (!html) { el.remove(); return; }
      el.outerHTML = html;
    } else if (kind === 'list') {
      el.innerHTML = fcLive().map(fcListRow).join('');
    }
  });
  wire();
  fcCamPaint();
}
function fcSheet(k) {
  S.fc.sheet = k;
  S.cfErr = '';
  if (k === 'proc') S.fc.pick = null;
  render();
  const surface = $('#surface');
  if (surface) surface.scrollTop = 0;
}

/* ------------------------------------------------------------------ */
/* 歸屬 chip：超過 5 個改成可以打字篩選（CASH-19），篩選不整頁重畫       */
/* ------------------------------------------------------------------ */
function fcProjChips(cur, onPick, label) {
  const opts = cfProjOptions();
  const filter = opts.length > 5
    ? `<input class="om-in fc-pq" type="search" placeholder="打字篩選" aria-label="${esc(label)}篩選" ${bind('input', (e, el) => {
      const q = el.value.trim().toLowerCase();
      el.parentElement.querySelectorAll('[data-fc-proj]').forEach(b => { b.hidden = !!q && !b.getAttribute('data-fc-proj').toLowerCase().includes(q) && !b.classList.contains('on'); });
    })}>`
    : '';
  return `<span class="fc-projs" role="group" aria-label="${esc(label)}">${filter}${opts.map(o => `<button type="button" class="fc-pj ${cur === o ? 'on' : ''}" aria-pressed="${cur === o}" data-fc-proj="${esc(cfProjLabel(o))}" ${bind('click', () => onPick(o))}>${esc(cfProjLabel(o))}</button>`).join('')}</span>`;
}

/* ------------------------------------------------------------------ */
/* 拍完一次處理（F-04 ①）                                              */
/* ------------------------------------------------------------------ */
const fcHasAmt = x => cfAmtOf(x) != null;
function fcPicked() {
  const drafts = cfDrafts();
  if (!Array.isArray(S.fc.pick)) S.fc.pick = drafts.filter(fcHasAmt).map(x => x.id);
  S.fc.pick = S.fc.pick.filter(id => drafts.some(x => x.id === id && fcHasAmt(x)));
  return S.fc.pick;
}
function fcToggle(id) {
  const p = fcPicked();
  S.fc.pick = p.includes(id) ? p.filter(i => i !== id) : [...p, id];
  S.cfErr = '';
  render();
}
/** 列內手填金額：存進草稿，有金額就自動勾起來。 */
function fcSaveAmt(id, v) {
  const raw = String(v || '').replace(/[^\d]/g, '');
  (S.cfDraft[id] || (S.cfDraft[id] = {})).amt = raw;
  S.cfCell = '';
  const p = fcPicked();
  if (raw && !p.includes(id)) S.fc.pick = [...p, id];
  // blur 可能是重畫本身拿掉輸入框時觸發的：同一輪再重畫會撞到正在進行的 innerHTML。
  setTimeout(() => { if (active) render(); }, 0);
}
const fcEnter = fn => bind('keydown', (e, el) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); fn(el); } });
function fcAmtCell(x, editable) {
  if (S.cfCell === 'fc:' + x.id) {
    return `<input id="fcIn-${x.id}" class="cf-cellin" inputmode="numeric" aria-label="${esc(fcTitleOf(x))} 的金額" value="${esc(cfAmtOf(x) ?? '')}" ${bind('blur', (e, el) => fcSaveAmt(x.id, el.value))} ${fcEnter(el => el.blur())}>`;
  }
  const amt = cfAmtOf(x);
  const open = bind('click', () => { S.cfCell = 'fc:' + x.id; render(); setTimeout(() => getById('fcIn-' + x.id)?.focus(), 0); });
  if (amt == null) return editable ? `<button type="button" class="ssot-st warn fc-gap" ${open}>缺金額</button>` : '<span class="ssot-st warn">缺金額</span>';
  const body = fcAiAmt(x) ? fcAiMark(x, nt(amt)) : nt(amt);
  return editable ? `<button type="button" class="fc-amt" aria-label="改金額" ${open}>${body}</button>` : `<span class="fc-amt">${body}</span>`;
}
function fcProcSheet() {
  const drafts = cfDrafts();
  if (!drafts.length) {
    return `<div class="fc-sheet" data-fc-sheet="proc"><div class="cf-zero"><span class="ic">${svg('check', 20)}</span><h4>沒有要處理的收據</h4><p>拍照或從相簿選多張，收進來之後在這裡一次處理。</p>
      <div class="cf-cleared-a">${cfAddButtons()}<button class="btn" type="button" ${bind('click', () => fcSheet(''))}>回收件匣</button></div></div></div>`;
  }
  const picked = fcPicked();
  const ai = drafts.filter(x => fcAiAmt(x)).length;
  const need = drafts.filter(x => !fcHasAmt(x)).length;
  const rows = drafts.map(x => {
    const on = picked.includes(x.id), can = fcHasAmt(x);
    const noProj = !cfProjOf(x) && !S.fc.proj;
    const title = fcAiTitle(x) ? fcAiMark(x, esc(fcTitleOf(x))) : esc(fcTitleOf(x));
    const day = fcAiDate(x) ? fcAiMark(x, ssotMd(fcDateOf(x))) : esc(ssotMd(fcDateOf(x)));
    return `<div class="fc-pr ${on ? 'on' : ''}" data-fc-pr="${esc(x.id)}">
      <button type="button" class="cf-ck ${on ? 'on' : ''}" role="checkbox" aria-checked="${on}" aria-label="選取 ${esc(fcTitleOf(x))}" ${can ? '' : 'disabled title="先補金額才能勾"'} ${bind('click', () => fcToggle(x.id))}>${on ? svg('check', 11) : ''}</button>
      <button type="button" class="fc-pr-pic" aria-label="看 ${esc(fcTitleOf(x))} 的照片" ${bind('click', () => cfOpenIntakeFile(x.id))}>${x.file ? cfFileTile(x.file, 'fcp-' + x.id) : `<span class="cf-thumb cf-doc">${svg('file', 15)}</span>`}</button>
      <span class="fc-pr-m"><b>${title}</b><small>${day}${noProj ? ' · <span class="cf-need">缺歸屬</span>' : cfProjOf(x) ? ' · ' + esc(cfProjLabel(cfProjOf(x))) : ''}</small></span>
      <span class="fc-pr-n">${fcAmtCell(x, true)}</span></div>`;
  }).join('');
  return `<div class="fc-sheet" data-fc-sheet="proc">
    <div class="fc-sheet-h"><h3>處理 ${drafts.length} 張</h3><p>${ai ? `AI 已讀 ${ai} 張 · ` : ''}${drafts.length - need} 張有金額${need ? ` · ${need} 張要你補` : ''}</p></div>
    <div class="fc-list">${rows}</div>
    ${S.cfErr ? `<div class="cf-err" role="alert">${S.cfErr}</div>` : ''}
    <div class="fc-foot fc-foot-col">
      <div class="fc-apply"><span class="fc-dim">歸屬一次套用</span>${fcProjChips(S.fc.proj, o => { S.fc.proj = S.fc.proj === o ? '' : o; S.cfErr = ''; render(); }, '歸屬一次套用')}</div>
      <div class="fc-foot-a"><button class="btn pri" type="button" ${picked.length ? '' : 'disabled'} ${bind('click', () => fcProcSubmit())}>${svg('check', 13)} 送出 ${picked.length} 筆</button>
        <button class="btn" type="button" ${bind('click', () => fcCardStart(drafts.map(x => x.id)))}>逐張確認</button><span class="sp"></span>
        <button class="btn" type="button" ${bind('click', () => fcSheet(''))}>收起</button></div>
    </div></div>`;
}
function fcProcSubmit() {
  const ids = fcPicked().slice();
  if (!ids.length) return;
  const xs = ids.map(id => DB.intake.find(y => y.id === id)).filter(Boolean);
  const noProj = xs.filter(x => !cfProjOf(x) && !S.fc.proj);
  if (noProj.length) { S.cfErr = `還差歸屬：${noProj.length} 張沒有歸屬，先在下面選「歸屬一次套用」。`; render(); return; }
  xs.forEach(x => { if (!cfProjOf(x)) (S.cfDraft[x.id] || (S.cfDraft[x.id] = {})).p = S.fc.proj; });
  fcFinish(xs.filter(x => cfSubmit(x.id, { quiet: true })).map(x => x.id));
}
/** 送出結果（F-04 ③）。 */
function fcFinish(sent) {
  const sum = sent.reduce((a, id) => a + (Number(DB.intake.find(y => y.id === id)?.amt) || 0), 0);
  S.fc.done = { n: sent.length, sum };
  S.fc.pick = null;
  S.fc.card = null;
  S.fc.sent = [];
  S.cfErr = '';
  S.fc.sheet = 'done';
  render();
  if (sent.length) toast(`已送出 ${sent.length} 筆`);
}

/* ------------------------------------------------------------------ */
/* 逐張卡片（F-04 ②）：收件匣唯一的逐筆處理（2026-12-06 Owner：「逐筆過單收成一條」）  */
/*   隊列＝cfQueue()（負責人的待核准在前，自己的待補在後；晚點再說的排隊尾），     */
/*   或從「處理 N 張」「手填」「我的收單」開的一組指定收件（S.fc.card.ids）。      */
/*   草稿綁在那一筆的 id（S.cfDraft[id]），換張、重畫、上一張都不會吃掉剛打的字。  */
/* ------------------------------------------------------------------ */
function fcCardLive(k) { return cfDrafts().some(x => x.id === k) || (isOwner() && cfApprovals().some(r => r.id === k)); }
function fcCardKeys() {
  const c = S.fc.card;
  if (c && Array.isArray(c.ids)) return (c.ids = c.ids.filter(fcCardLive));
  return cfQueue().map(cfQueueKey);
}
function fcCardItem(k) {
  const r = isOwner() ? cfApprovals().find(y => y.id === k) : null;
  if (r) return { kind: 'appr', id: k, r, x: DB.intake.find(y => y.reimb === r.id) || null };
  const x = cfDrafts().find(y => y.id === k);
  return x ? { kind: 'draft', id: k, x } : null;
}
/** 現在這一張：記住 key；那一筆送出或丟棄了，就落在同一個位置的下一張。 */
function fcCardCur(keys) {
  let i = keys.indexOf(S.fc.cardKey);
  if (i < 0) i = Math.max(0, Math.min(S.fc.cardAt || 0, keys.length - 1));
  S.fc.cardKey = keys[i];
  S.fc.cardAt = i;
  return i;
}
function fcCardStart(ids, at) {
  const list = ids.filter(fcCardLive);
  if (!list.length) return;
  S.fc.card = { ids: list };
  S.fc.cardKey = list[Math.max(0, Math.min(at || 0, list.length - 1))];
  S.fc.cardAt = 0;
  S.fc.sent = [];
  S.fc.sheet = '';
  S.cfInboxMode = 'focus';
  S.cfErr = '';
  render();
}
/** 讀畫面上的欄位進草稿：卡片與檢查器共用，id 綁在打開時那一筆。 */
function fcReadCard(id) {
  const d = S.cfDraft[id] || (S.cfDraft[id] = {});
  const amt = getById('fcAmt-' + id), day = getById('fcDate-' + id), t = getById('fcTitle-' + id);
  if (amt) d.amt = String(amt.value).replace(/[^\d]/g, '');
  if (day && fcIso(day.value)) d.d = day.value;
  if (t) d.t = t.value;
  return d;
}
function fcFields(x, onEnter) {
  const amt = cfAmtOf(x);
  const ai = (on, html) => (on ? `<span class="fc-ai-tag" title="${esc(fcAiTip(x))}">${svg('sparkles', 11)}</span>${html}` : html);
  const enter = fcEnter(() => onEnter());
  // 打一個字就存進這一筆的草稿（不重畫）：換列、關檢查器、背景上傳重畫，回來都還在。
  const keep = () => bind('input', () => fcReadCard(x.id));
  return `<div class="fc-fields" data-fc-fields="${esc(x.id)}">
    <label class="fc-f${amt == null ? ' miss' : ''}"><span>金額</span>${ai(fcAiAmt(x), `<input id="fcAmt-${x.id}" class="om-in ${fcAiAmt(x) ? 'fc-ai-in' : ''}" inputmode="numeric" aria-label="金額（新台幣）" placeholder="缺金額" value="${esc(amt == null ? '' : amt)}" ${enter} ${keep()}>`)}</label>
    <label class="fc-f"><span>日期</span>${ai(fcAiDate(x), `<input id="fcDate-${x.id}" class="om-in ${fcAiDate(x) ? 'fc-ai-in' : ''}" type="date" aria-label="日期" value="${esc(fcDateOf(x))}" ${bind('change', () => fcReadCard(x.id))}>`)}</label>
    <label class="fc-f"><span>是什麼</span>${ai(fcAiTitle(x), `<input id="fcTitle-${x.id}" class="om-in ${fcAiTitle(x) ? 'fc-ai-in' : ''}" aria-label="這是什麼" value="${esc(fcTitleOf(x))}" ${enter} ${keep()}>`)}</label>
    <div class="fc-f${cfProjOf(x) ? '' : ' miss'}"><span>歸屬</span>${fcProjChips(cfProjOf(x), o => { fcReadCard(x.id).p = o; S.cfErr = ''; render(); }, '歸屬')}</div>
  </div>`;
}
function fcValid(x) {
  fcReadCard(x.id);
  const miss = cfMissing(x);
  if (miss.length) { S.cfErr = '還差' + miss.join('與') + '。'; render(); return false; }
  return true;
}
function fcCardMove(k) {
  const keys = fcCardKeys();
  const i = fcCardCur(keys);
  const it = fcCardItem(keys[i]);
  if (it && it.kind === 'draft') fcReadCard(it.id);
  const n = Math.max(0, Math.min(keys.length - 1, i + k));
  S.fc.cardKey = keys[n];
  S.fc.cardAt = n;
  S.cfErr = '';
  render();
}
/** 晚點再說：不是丟掉，排到隊尾，這一輪還是會回來；畫面換到原本的下一張。 */
function fcCardSkip() {
  const keys = fcCardKeys();
  if (keys.length < 2) return;
  const i = fcCardCur(keys), k = keys[i];
  const it = fcCardItem(k);
  if (it && it.kind === 'draft') fcReadCard(it.id);
  if (S.fc.card) S.fc.card.ids = [...keys.filter(x => x !== k), k];
  else S.cfQueueTail = [...S.cfQueueTail.filter(x => x !== k), k];
  const next = fcCardKeys();
  S.fc.cardKey = next[Math.min(i, next.length - 1)] === k ? next[0] : next[Math.min(i, next.length - 1)];
  S.cfErr = '';
  render();
}
/** 確認，下一張：待補＝送出（建立報帳；負責人自核）；待你核准＝核准代墊。 */
function fcCardConfirm(k) {
  const it = fcCardItem(k);
  if (!it) return;
  const keys = fcCardKeys();
  const i = keys.indexOf(k);
  const explicit = S.fc.card ? S.fc.card.ids.slice() : null;
  if (it.kind === 'appr') advReimb(it.r.id);
  else {
    if (!fcValid(it.x)) return;
    if (!cfSubmit(it.id, { quiet: true })) return;
  }
  (S.fc.sent || (S.fc.sent = [])).push(k);
  // 送出會重畫；指定的那一組要用送出前記下的名單判斷做完沒，不能用重畫後的隊列。
  const left = explicit ? explicit.filter(x => x !== k && fcCardLive(x)) : fcCardKeys();
  if (explicit && left.length) S.fc.card = { ids: left };
  S.cfErr = '';
  if (!left.length && explicit) return fcFinish(S.fc.sent.filter(id => DB.intake.some(y => y.id === id)));
  S.fc.cardKey = left[Math.max(0, Math.min(i, left.length - 1))];
  render();
  toast(it.kind === 'appr' ? '已核准，下一張' : isOwner() ? '已送出（負責人自核），下一張' : '已送出，等負責人核准；下一張');
}
function fcCardDiscard(k) {
  const keys = fcCardKeys();
  S.fc.cardAt = keys.indexOf(k);
  cfDiscard(k);
}
/** 送出的去哪了：自己的報帳現在在哪一步。 */
function fcWhere() {
  const mine = DB.reimb.filter(r => r.who === DB.me);
  const month = TODAY.slice(0, 7);
  const where = [
    ['等核准', mine.filter(r => r.st === '已送').length],
    ['已核准 · 待付款', mine.filter(r => r.st === '已核').length],
    ['已付款（本月）', mine.filter(r => r.st === '已付' && String(r.d || '').slice(0, 7) === month).length]
  ];
  return `<div class="fc-sec-h">送出的去哪了</div><div class="fc-where">${where.map(([k, v]) => `<div><span>${k}</span><b>${v} 筆</b></div>`).join('')}</div>`;
}
function fcCardBody() {
  let keys = fcCardKeys();
  // 指定的那幾張做完了，收件匣還有別的：回到整個隊列，不要誤報「清空了」。
  if (!keys.length && S.fc.card) { S.fc.card = null; keys = fcCardKeys(); }
  // 做完了：成績單（本月交件、送出金額、等核准中）＋送出的去哪了＋最近送出
  if (!keys.length) {
    return `<div class="fc-sheet fc-cleared" data-fc-cleared>${cfCleared()}${fcWhere()}</div>${cfQuiet()}`;
  }
  const i = fcCardCur(keys);
  const it = fcCardItem(keys[i]);
  const k = it.id, n = keys.length;
  let sx = null;
  const shotX = it.kind === 'appr' ? it.x : it.x;
  const shot = `<div class="fc-card-shot" ${bind('touchstart', e => { sx = e.touches && e.touches[0] ? e.touches[0].clientX : null; })} ${bind('touchend', e => {
    const t = e.changedTouches && e.changedTouches[0];
    if (sx == null || !t) return;
    const dx = t.clientX - sx;
    sx = null;
    if (Math.abs(dx) > 60) fcCardMove(dx < 0 ? 1 : -1);
  })}>${shotX ? cfShot(shotX) : `<div class="cf-shot-none">${svg('file', 26)}<span>這一筆沒有附檔</span></div>`}${shotX && shotX.file ? `<button class="btn sm fc-zoom" type="button" aria-label="看大圖" ${bind('click', () => cfOpenIntakeFile(shotX.id))}>${svg('maximize', 12)}</button>` : ''}</div>`;
  let sub, fields, act;
  if (it.kind === 'appr') {
    const r = it.r;
    sub = `需要你核准 · ${esc(person(r.who))} 代墊`;
    fields = `<div class="fc-fields"><div class="fc-f"><span>項目</span><b>${esc(r.t)}</b></div><div class="fc-f"><span>金額</span><b>${nt(r.amt)}</b></div><div class="fc-f"><span>歸屬</span><b>${it.x && it.x.p ? esc(cfProjLabel(it.x.p)) : '記帳時再選'}</b></div></div>`;
    act = `<button class="btn pri" type="button" ${bind('click', () => fcCardConfirm(k))}>${svg('checkCircle', 13)} 核准，下一張</button>`;
  } else {
    const x = it.x, miss = cfMissing(x);
    sub = miss.length ? `<span class="cf-need">缺${miss.join('、')}</span>` : '都填好了，確認就送出';
    fields = fcFields(x, () => fcCardConfirm(k));
    act = `<button class="btn dgr" type="button" ${bind('click', () => fcCardDiscard(k))}>${svg('trash', 12)} 丟棄</button><button class="btn pri" type="button" ${bind('click', () => fcCardConfirm(k))}>${svg('check', 13)} 確認，下一張</button>`;
  }
  return `<div class="fc-sheet fc-card" data-fc-card="${esc(k)}" data-fc-kind="${it.kind}">
    <div class="fc-sheet-h"><h3>${i + 1} / ${n}</h3><p class="fc-card-sub">${sub}${n > 1 ? ' · 左右滑動換張' : ''}</p></div>
    ${shot}${fields}
    ${S.cfErr ? `<div class="cf-err" role="alert">${S.cfErr}</div>` : ''}
    <div class="fc-foot"><button class="btn" type="button" ${i ? '' : 'disabled'} ${bind('click', () => fcCardMove(-1))}>上一張</button>
      <button class="btn" type="button" ${n > 1 ? '' : 'disabled'} ${bind('click', () => fcCardSkip())}>${svg('skip', 12)} 晚點再說</button><span class="sp"></span>${act}</div>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* 送出結果（F-04 ③）：只留下要補的，並顯示送出的單在哪一步              */
/* ------------------------------------------------------------------ */
function fcRetake(id) {
  const x = DB.intake.find(y => y.id === id);
  if (!x || x.who !== DB.me || x.st !== 'draft') return deny();
  fcInput('image/*', false, true, async files => {
    const file = files[0], bad = fcBad(file);
    if (bad) return toast(esc(bad));
    try {
      toast(OP_LIVE ? '上傳中…' : '讀取中…');
      const f = await cfReadFile(file);
      if (!active) return;
      const before = x.file;
      commit('update', '收件', x.t + ' 重拍', () => { x.file = f; return ['換上重拍的那張']; }, () => { x.file = before; });
    } catch (e) { toast(esc(e.message)); }
  });
}
function fcOwnerName() {
  const k = Object.keys(DB.people || {}).find(p => (DB.people[p] || {}).role === 'owner');
  return k ? person(k) : '負責人';
}
function fcDoneSheet() {
  const done = S.fc.done || { n: 0, sum: 0 };
  const left = cfDrafts().filter(x => cfMissing(x).length);
  return `<div class="fc-sheet fc-done" data-fc-sheet="done">
    <div class="fc-sheet-h"><h3>已送出 ${done.n} 筆</h3><p>${isOwner() ? '負責人自核，已核准' : `等${esc(fcOwnerName())}核准`} · 合計 ${nt(done.sum)}</p></div>
    <span class="fc-done-ic">${svg('check', 28)}</span>
    ${left.length ? `<div class="fc-sec-h">還有 ${left.length} 張要你補</div>${left.map(x => `<div class="fc-need" data-fc-need="${esc(x.id)}"><b>${svg('file', 13)} ${esc(fcTitleOf(x))}</b><span>缺${cfMissing(x).join('、')}</span>
      <span class="fc-need-a"><button class="btn sm" type="button" ${bind('click', () => fcRetake(x.id))}>${svg('camera', 12)} 重拍</button><button class="btn sm" type="button" ${bind('click', () => fcCardStart([x.id]))}>手填${cfMissing(x).includes('金額') ? '金額' : '歸屬'}</button></span></div>`).join('')}` : ''}
    ${fcWhere()}
    <div class="fc-foot"><button class="btn" type="button" ${bind('click', () => { S.fc.done = null; fcCamOpen(true); fcSheet(''); })}>${svg('camera', 13)} 回到拍照</button><span class="sp"></span>
      <button class="btn pri" type="button" ${bind('click', () => { S.fc.done = null; fcSheet(''); })}>回收件匣</button></div>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* 手機首頁（F-03 ①）：拍照鍵在正中央                                  */
/* ------------------------------------------------------------------ */
function fcDockInner() {
  return `<button type="button" class="fc-album" ${bind('click', () => fcPickMany())}>${svg('upload', 18)}<span><b>從相簿選多張</b><small>一次最多 ${FC_MAX} 張</small></span></button>
    <button type="button" class="fc-fab" aria-label="拍照收單" ${bind('click', () => fcCamOpen(true))}>${svg('camera', 26)}</button>`;
}
/**
 * 手機：從相簿選多張＋拍照鍵固定在首屏下緣正中央（F-03 ①）。
 * 主區（main）有毛玻璃 backdrop-filter，會變成 position:fixed 的定位框而且比視窗高；
 * 所以底部列跟連拍面板一樣掛在 root，不放在頁面裡。
 */
function fcDockPaint() {
  let el = root.querySelector('#fcDock');
  const want = active && fcOnInbox() && !S.fc.sheet && !S.fc.cam && fcMode() === 'cap' && fcNarrow();
  if (!want) { if (el) el.remove(); return; }
  if (!el) {
    el = doc.createElement('div');
    el.id = 'fcDock';
    el.className = 'fc-dock fixed';
    root.append(el);
  }
  el.innerHTML = fcDockInner();
  wire();
}
function fcHomeStatus(x) {
  if (x.st === 'draft') {
    const miss = cfMissing(x);
    return miss.length ? `<span class="ssot-st warn">缺${miss[0]}</span>` : '<span class="ssot-st ok">可送出</span>';
  }
  return cfSentStatus(x);
}
function fcHome() {
  const mine = cfOwnIntake().slice(0, 8);
  const drafts = cfDrafts();
  return `<div class="fc-home" data-fc-home>
    <div class="fc-home-h"><b>金流</b><small>${esc(person(DB.me))} · ${isOwner() ? '負責人' : '成員'}</small></div>
    ${fcStrip()}
    <div class="fc-sec-h">我的收單${drafts.length ? `<button class="btn sm pri" type="button" ${bind('click', () => fcSheet('proc'))}>處理 ${drafts.length} 張</button>` : ''}</div>
    <div class="fc-list">${mine.length ? mine.map(x => `<button type="button" class="fc-hr" ${bind('click', () => (x.st === 'draft' ? fcCardStart(drafts.map(y => y.id), drafts.indexOf(x)) : cfGo('mine')))}>${svg('file', 15)}<span>${esc(fcTitleOf(x))}</span>${fcHomeStatus(x)}</button>`).join('') : '<p class="fc-dim">還沒有收單。拿到收據就拍，金額之後再補。</p>'}</div>
    <span class="fc-grow"></span>
    ${fcNarrow() ? '' : `<div class="fc-dock">${fcDockInner()}</div>`}
  </div>`;
}

/* ------------------------------------------------------------------ */
/* 桌面批次處理表（F-05）：上傳條、紫色 AI 值、點列開檢查器              */
/* ------------------------------------------------------------------ */
/** J／K 的順序＝畫面上的順序（待處理：核准 → 可以送出 → 要你補）。 */
function fcRows() {
  const all = cfInRows();
  const rows = S.cfInWho ? all.filter(r => (r.kind === 'appr' ? r.r.who : r.x.who) === S.cfInWho) : all;
  if (S.cfInFilter !== 'todo') return rows;
  const dr = rows.filter(r => r.kind === 'draft');
  return [...rows.filter(r => r.kind === 'appr'), ...dr.filter(r => !cfMissing(r.x).length), ...dr.filter(r => cfMissing(r.x).length)];
}
/** 點一列＝選這一列（開檢查器）；關檢查器用檢查器右上的 ×。 */
/** 離開這一列之前先把檢查器上的欄位收進草稿（打字時已經即時存，這裡是保險）。 */
function fcKeepInsp() { if (S.fc.sel) fcReadCard(S.fc.sel); }
function fcSelect(id) {
  fcKeepInsp();
  S.fc.sel = id;
  S.cfErr = '';
  render();
}
function fcStep(k) {
  const rows = fcRows();
  if (!rows.length) return;
  const i = rows.findIndex(r => r.id === S.fc.sel);
  const next = rows[i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + k))];
  fcKeepInsp();
  S.fc.sel = next.id;
  S.cfErr = '';
  render();
  root.querySelector(`[data-fc-row="${CSS.escape(next.id)}"]`)?.scrollIntoView?.({ block: 'nearest' });
}
/** 確認這一筆，選到下一筆：自己的草稿＝送出；待你核准＝核准。 */
function fcInspConfirm(id) {
  const rows = fcRows();
  const i = rows.findIndex(r => r.id === id);
  const it = rows[i];
  if (!it) return;
  const after = rows[i + 1] || rows[i - 1];
  if (it.kind === 'appr') advReimb(it.r.id);
  else if (it.kind === 'draft' && it.x.who === DB.me) {
    if (!fcValid(it.x)) return;
    if (!cfSubmit(it.x.id)) return;
  } else return;
  S.fc.sel = after && fcRows().some(r => r.id === after.id) ? after.id : '';
  render();
}
function fcInspector(it) {
  const x = it.x;
  const own = it.kind === 'draft' && x && x.who === DB.me;
  const title = it.kind === 'appr' ? it.r.t : fcTitleOf(x);
  const who = it.kind === 'appr' ? it.r.who : x.who;
  const aiTag = x && (fcAiAmt(x) || fcAiTitle(x) || fcAiDate(x)) ? `<span class="ssot-st info fc-ai-chip" title="${esc(fcAiTip(x))}">AI 讀取・待確認</span>` : '';
  const ro = (k, v) => `<div class="fc-f"><span>${k}</span><b>${v}</b></div>`;
  const fields = own
    ? fcFields(x, () => fcInspConfirm(it.id))
    : `<div class="fc-fields">${ro('金額', it.kind === 'appr' ? nt(it.r.amt) : cfAmtOf(x) != null ? nt(cfAmtOf(x)) : '—')}${ro('日期', esc((it.kind === 'appr' ? it.r.d : x.d) || ''))}${ro('歸屬', x && x.p ? esc(cfProjLabel(x.p)) : '記帳時再選')}${it.kind === 'sent' ? ro('狀態', cfSentStatus(x)) : ''}</div>`;
  const act = it.kind === 'appr'
    ? `<button class="btn pri" type="button" ${bind('click', () => fcInspConfirm(it.id))}>${svg('checkCircle', 13)} 核准，下一筆</button>`
    : own
      ? `<button class="btn pri" type="button" ${bind('click', () => fcInspConfirm(it.id))}>${svg('check', 13)} 確認，下一筆</button>`
      : '';
  return `<aside class="ssot-insp fc-insp" aria-label="檢查器" data-fc-insp="${esc(it.id)}">
    <div class="ssot-insp-crumb">${svg('file', 12)} 檢查器<button class="btn sm" type="button" aria-label="關閉檢查器" ${bind('click', () => fcSelect(''))}>${svg('x', 13)}</button></div>
    <div class="fc-insp-shot">${x ? cfShot(x) : `<div class="cf-shot-none">${svg('file', 26)}<span>這一筆沒有附檔</span></div>`}</div>
    <h4>${esc(title)} ${aiTag}</h4>
    ${fields}
    <div class="fc-f"><span>交件</span><b>${esc(person(who))}</b></div>
    ${S.cfErr && own ? `<div class="cf-err" role="alert">${S.cfErr}</div>` : ''}
    <div class="fc-row">${act}</div>
    <div class="fc-keys"><span><kbd>J</kbd> 下一筆</span><span><kbd>K</kbd> 上一筆</span><span><kbd>Enter</kbd> 確認</span><span><kbd>Space</kbd> 看大圖</span></div>
  </aside>`;
}

/* ------------------------------------------------------------------ */
/* 收件匣外框：模式切換多一個「拍照」（手機），處理面板接在同一塊工作面   */
/* ------------------------------------------------------------------ */
const fcBaseSetMode = cfSetInboxMode;
cfSetInboxMode = function (m) { S.fc.sheet = ''; S.fc.sel = ''; S.fc.card = null; fcBaseSetMode(m); };
/* 鍵盤：J／K 上下一筆、Enter 確認、Space 看大圖（只在收件匣清單、沒有在打字時）；連拍時 Esc 收起 */
doc.addEventListener('keydown', e => {
  if (!active) return;
  if (S.fc.cam && e.key === 'Escape') { e.preventDefault(); fcCamDone(); return; }
  if (!fcOnInbox() || S.fc.sheet || fcMode() !== 'table' || S.fc.cam) return;
  if (e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey || fcTyping()) return;
  if (fcOnControl(e)) return;
  if ($('#modalWrap')?.classList.contains('on')) return;
  const k = e.key;
  if (k === 'j' || k === 'J') { e.preventDefault(); fcStep(1); }
  else if (k === 'k' || k === 'K') { e.preventDefault(); fcStep(-1); }
  else if (k === 'Enter' && S.fc.sel) { e.preventDefault(); fcInspConfirm(S.fc.sel); }
  else if (k === ' ' && S.fc.sel) {
    const it = fcRows().find(r => r.id === S.fc.sel);
    if (it && it.x && it.x.file) { e.preventDefault(); cfOpenIntakeFile(it.x.id); }
  }
}, { signal: controller.signal });

/* 離開收件匣就收起連拍面板與處理面板 */
const fcBaseEnhance = enhanceView;
enhanceView = function () {
  fcBaseEnhance();
  if (!fcOnInbox()) {
    if (S.fc.cam) { S.fc.cam = false; fcShots = []; }
    S.fc.sheet = '';
    S.fc.sel = '';
  }
  fcCamPaint();
  fcDockPaint();
};
