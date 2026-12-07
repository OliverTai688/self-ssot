/* ==================================================================
   專案 · 第 42 輪（PLN-077 · Owner 2026-12-07 專案頁回報＋#63、#72、#73）
     - 專案總表每一列帶專案狀態：健康（帶領人就地改）、下一個里程碑、進度（里程碑達成數）；里程碑本身收在專案裡。
     - 里程碑負責人（#63）：可空＝沿用專案帶領人；只有專案帶領人或負責人能改（伺服器 applyMilestone 同一條）。
     - 需求書出處（#73）：里程碑的達成條件可以對應同一個專案裡已上傳文件的一段原文；段落文字由這裡從檔案
       抽出的文字讀回（不手打、不讓 AI 改）。看不到那份檔案的成員，伺服器連這一欄都不給。沒有文件時欄位旁直接上傳。
   段落規則與伺服器 src/lib/services/milestone-source.ts 同一條：依換行切開、去空白、空行不算；第 0 段＝整份文件。
   圖示只用 svg()、顏色只用 token。
   ================================================================== */

var PMA = PMA || { srcOpen: '' };
/** Owner #79：沒權限看金額的人，對每個里程碑都只看到這一句（不透露有沒有獎金）。 */
const PMA_BONUS_HIDDEN = '里程碑獎金只有本人與負責人看得到';

/* ---------- 共用：段落與雜湊（與 milestone-source.ts 同一份規則） ---------- */
function pmaParas(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);
}
function pmaHash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/* ================================================================== */
/* 專案總表：健康、下一個里程碑、進度                                    */
/* ================================================================== */
const PMA_HEALTH = [
  ['good', '正常', 'ok'],
  ['watch', '注意', 'warn'],
  ['risk', '有風險', 'danger']
];
/** 健康：沒有值（舊資料、沒參與的成員）回 null，畫面顯示「—」。 */
function pmaHealth(p) {
  const h = p && PMA_HEALTH.find(x => x[0] === p.health);
  return h ? { v: h[0], label: h[1], tone: h[2] } : null;
}
function pmaHealthCell(p) {
  const h = pmaHealth(p);
  return h ? { label: h.label, tone: h.tone } : { label: '—', tone: 'muted' };
}
function pmaHealthPop(p) {
  if (!p || !pmCanEditProject(p) || !pmIsMember(p)) return null;
  return {
    open: el =>
      ssotStatusPop(el, {
        title: '專案健康 · ' + pmCut(p.t, 14),
        options: PMA_HEALTH.map(([v, label, tone]) => ({ v, label, tone })),
        current: (pmaHealth(p) || {}).v || '',
        reasonField: true,
        onPick: (v, reason) => pmaSetHealth(p, v, reason)
      })
  };
}
function pmaSetHealth(p, v, reason) {
  if (!pmCanEditProject(p)) return deny();
  if (!PMA_HEALTH.some(x => x[0] === v) || p.health === v) return;
  const before = p.health;
  const label = PMA_HEALTH.find(x => x[0] === v)[1];
  commit(
    'update',
    '專案',
    p.t + ' 健康 → ' + label,
    () => {
      p.health = v;
      if (reason && typeof ssotAddNote === 'function') ssotAddNote(p.id, '健康改為「' + label + '」：' + reason);
      return [`健康 → <b>${esc(label)}</b>`];
    },
    () => (p.health = before)
  );
}

/** 下一個沒達成的里程碑：有日期的依日期，日期待補的排最後。 */
function pmaNextMs(p) {
  return (
    pmMilestones(p.id)
      .filter(m => m.state !== 'done')
      .slice()
      .sort((a, b) => String(a.dueOn || '9999').localeCompare(String(b.dueOn || '9999')) || String(a.title).localeCompare(String(b.title), 'zh-Hant'))[0] || null
  );
}
function pmaOpenMs(p, m) {
  S.pmd.ms.sel = m.id;
  S.pmd.ms.confirm = '';
  pmmGo(p.id, 'plan', null, 'milestone');
}
function pmaNextMsCell(p) {
  // 沒參與的專案（成員總表第 37 輪 #77 的外加列）：只有名稱與狀態，不顯示里程碑（伺服器本來就不送；示範站資料沒過濾，畫面也守這一條）
  if (!isOwner() && !pmIsMember(p)) return '';
  const m = pmaNextMs(p);
  if (!m) return pmMilestones(p.id).length ? '<span class="pma-ms-none ssot-dim">里程碑都已達成</span>' : '';
  const late = m.dueOn && m.dueOn < TODAY;
  const when = m.dueOn ? (late ? '逾期 ' + pmmLateDays(m.dueOn) + ' 天' : pmmMd(m.dueOn)) : '日期待補';
  return `<button type="button" class="pma-ms" data-pma-next-ms="${esc(m.id)}" data-obj-ty="milestone" data-obj-id="${esc(m.id)}" title="${esc(m.title + ' · ' + (m.dueOn || '日期待補') + ' · 負責 ' + person(pmaMsOwner(m) || ''))}" ${bind('click', event => {
    event.stopPropagation();
    pmaOpenMs(p, m);
  })}><span class="pma-ms-t">${svg('diamond', 11)}${esc(pmCut(m.title, 16))}</span><em class="${late ? 'late' : m.dueOn ? '' : 'none'}">${esc(when)}</em></button>`;
}

/** 進度：里程碑達成數＋細條。沒有里程碑時看任務完成數。 */
function pmaProgress(p) {
  const ms = pmMilestones(p.id);
  if (ms.length) {
    const done = ms.filter(m => m.state === 'done').length;
    return { done, all: ms.length, unit: '里程碑' };
  }
  const tk = pmTasks(p.id);
  if (tk.length) return { done: tk.filter(t => t.st === 'Done').length, all: tk.length, unit: '任務' };
  return null;
}
function pmaProgressCell(p) {
  if (!isOwner() && !pmIsMember(p)) return '';
  const g = pmaProgress(p);
  if (!g) return '';
  const pct = Math.round((g.done / g.all) * 100);
  return `<span class="pma-prog" data-pma-prog="${esc(p.id)}" title="${esc(g.unit + ' ' + g.done + ' / ' + g.all + ' 完成')}"><i><b style="width:${pct}%"></b></i><em>${g.done}/${g.all}</em></span>`;
}

/**
 * 欄位照 after P-01 不增加（專案 · 客戶、狀態、期 · 階段、負責、重要度、待處理、下一步、最新備註），
 * Owner 要的專案狀態收進既有兩欄的第二行：
 *   狀態欄：狀態 chip ＋ 下一行「● 健康」（帶領人點了就地改，會一起寫一則備註＝理由）；
 *   期 · 階段欄：期 · 階段 ＋ 里程碑進度 n/m 細條，下一行「◇ 下一個里程碑 · 日期」（點了進專案那個里程碑）。
 * 這樣 1440 寬也放得下 after 的最新備註欄（加欄會把它擠掉）。
 */
function pmaHealthLine(p) {
  // 健康只給參與的人（伺服器 operating-store-scope 同一條；示範站切成員視角時畫面也照這條）
  if (!isOwner() && !pmIsMember(p)) return '';
  const h = pmaHealth(p);
  if (!h) return '';
  const pop = pmaHealthPop(p);
  const inner = `<i class="pma-dot ${h.tone}" aria-hidden="true"></i>${esc(h.label)}`;
  if (!pop) return `<span class="pma-hl" data-pma-health="${esc(p.id)}" title="專案健康">${inner}</span>`;
  return `<button type="button" class="pma-hl ed" data-pma-health="${esc(p.id)}" aria-label="${esc('專案健康：' + h.label + '，點一下改')}" ${bind('click', (event, element) => {
    event.stopPropagation();
    pop.open(element);
  })}>${inner}</button>`;
}
function pmaStatusCol() {
  return {
    k: 'st',
    label: '狀態',
    type: 'html',
    w: '100px',
    get: r =>
      `<span class="pma-stcell">${ssotCell(
        { type: 'status', get: () => ({ label: r.p.status || '商機', tone: PM_ST_TONE[r.p.status] || 'muted' }), pop: () => (pmCanEditProject(r.p) ? { open: el => pmStatusOpen(el, 'project', r.p.id) } : null) },
        r,
        'pmMt'
      )}${pmaHealthLine(r.p)}<span class="pma-st-m">${pmaNextMsCell(r.p)}</span></span>`
  };
}
function pmaStageCell(p) {
  // 成員總表裡沒參與的專案（第 37 輪 #77）：伺服器不送期、階段與里程碑，這裡不寫「未分期」以免誤會
  if (!isOwner() && !pmIsMember(p)) return '<span class="ssot-dim">—</span>';
  const line = pmStageLine(p);
  return `<span class="pma-stage"><span class="pma-stage-h"><span class="${line ? '' : 'ssot-dim'}">${esc(line || '未分期')}</span>${pmaProgressCell(p)}</span>${pmaNextMsCell(p)}</span>`;
}
function pmaStageCol(member) {
  // 成員總表：第 37 輪 G-20 的兩欄金額（鎖格）優先，期 · 階段放不下先收（下一個里程碑改跟著狀態欄）
  return { k: 'stage', label: '期 · 階段', type: 'html', w: '148px', opt: true, priority: member ? -1 : 4, get: r => pmaStageCell(r.p) };
}

/* ================================================================== */
/* 里程碑負責人（Owner #63）                                           */
/* ================================================================== */
/** 里程碑的負責人：自己的欄位，沒有就沿用專案帶領人。 */
function pmaMsOwner(m) {
  if (!m) return '';
  return m.owner || ((P(m.projectId) || {}).owner || '');
}
/** 改里程碑負責人：專案帶領人或負責人（與伺服器 applyMilestone 同一條）。 */
function pmaCanMsOwner(m) {
  const p = m && P(m.projectId);
  return !!p && (isOwner() || p.owner === DB.me);
}
function pmaSetMsOwner(m, who) {
  if (!pmaCanMsOwner(m)) return deny();
  const p = P(m.projectId) || {};
  const next = who && who !== p.owner ? who : '';
  if ((m.owner || '') === next) return;
  const before = m.owner || '';
  commit(
    'update',
    '里程碑',
    m.title + ' 負責 → ' + person(next || p.owner || ''),
    () => {
      m.owner = next;
      if (typeof omChangeNote === 'function') omChangeNote({ parent: m.id }, '負責改為 ' + person(next || p.owner || '') + (next ? '' : '（帶領人）'));
      return [`負責 <b>${esc(person(next || p.owner || ''))}</b>`, '營運總表「我的」跟著換'];
    },
    () => (m.owner = before)
  );
}
function pmaMsOwnerPick(el, m) {
  if (!pmaCanMsOwner(m)) return deny();
  const p = P(m.projectId) || {};
  const people = Object.keys(DB.people || {});
  ssotStatusPop(el, {
    title: '里程碑負責人',
    options: people.map(k => ({ v: k, label: person(k), tone: 'muted', hint: k === p.owner ? '專案帶領人（預設）' : '' })),
    current: pmaMsOwner(m),
    onPick: v => pmaSetMsOwner(m, v)
  });
}
/** 一格：頭像＋名字；預設帶領人時多一行淡字。能改的人點了開選單。 */
function pmaMsOwnerCell(m, opts) {
  const who = pmaMsOwner(m);
  const dflt = !m.owner;
  const inner = `${who ? av(who) : ''}<span>${esc(who ? person(who) : '未指定')}</span>${dflt && who && !(opts && opts.compact) ? '<em class="ssot-dim">帶領人</em>' : ''}`;
  if (!pmaCanMsOwner(m)) return `<span class="pma-own" data-pma-ms-owner="${esc(m.id)}" data-obj-ty="milestone" data-obj-id="${esc(m.id)}" title="${esc(dflt ? '沿用專案帶領人；只有帶領人或負責人能改' : '只有帶領人或負責人能改')}">${inner}</span>`;
  return `<button type="button" class="pma-own ed" data-pma-ms-owner="${esc(m.id)}" data-obj-ty="milestone" data-obj-id="${esc(m.id)}" aria-label="${esc('改 ' + m.title + ' 的負責人')}" ${bind('click', (event, element) => {
    event.stopPropagation();
    pmaMsOwnerPick(element, m);
  })}>${inner}${svg('chevronDown', 11)}</button>`;
}

/* ================================================================== */
/* 需求書出處（Owner #73）                                             */
/* ================================================================== */
/** 這個專案可以拿來對應的文件：同一專案、讀得到、已完成上傳。 */
function pmaSrcDocs(m) {
  // 抽得出文字的文件排前面（需求書、確認文件），錄音、影片、圖片排後面；同一級新的在前
  const rank = a => (pmaParas(a.text).length ? 0 : /^(pdf|doc|sheet|slide)$/.test(a.kind || '') ? 1 : 2);
  return (DB.assets || [])
    .filter(a => a && a.projectId === m.projectId && a.status !== 'failed' && a.status !== 'uploading')
    .sort((a, b) => rank(a) - rank(b) || (Number(b.bornAt) || 0) - (Number(a.bornAt) || 0));
}
/** 讀回：檔案、段落、原文、有沒有改過。檔案不在（看不到或已刪）回 null。 */
function pmaSrcRead(m) {
  const src = m && m.src;
  if (!src || !src.asset) return null;
  const a = astOf(src.asset);
  // 原文段落連結只在同一個專案裡（伺服器也只收同一專案的檔案）
  if (!a || a.projectId !== m.projectId) return { missing: true };
  const paras = pmaParas(a.text);
  const para = Number(src.para) || 0;
  const text = para ? paras[para - 1] || '' : '';
  const drift = para > 0 && (!text || (src.h && pmaHash(text) !== src.h));
  return { a, para, text, paras, drift };
}
function pmaCanSrc(m) {
  const p = m && P(m.projectId);
  return !!p && (isOwner() || polishJoins(p.id));
}
/** 變更紀錄與存檔回報只寫段落、不寫檔名（第 42 輪安全驗證 B2：變更備註掛在里程碑上，看不到那份檔的參與者也讀得到）。 */
function pmaSrcWhat(para) {
  return '已對應需求書出處' + (para ? ' 第 ' + para + ' 段' : '（整份）');
}
function pmaSetSrc(m, src, what) {
  if (!pmaCanSrc(m)) return polishRefuse(POLISH_JOIN_ONLY);
  const before = m.src || null;
  commit(
    'update',
    '里程碑',
    m.title + ' 需求書出處',
    () => {
      if (src) {
        const a = astOf(src.asset);
        const paras = pmaParas(a && a.text);
        m.src = { asset: src.asset, para: src.para, h: src.para && paras[src.para - 1] ? pmaHash(paras[src.para - 1]) : '' };
      } else delete m.src;
      if (typeof omChangeNote === 'function') omChangeNote({ parent: m.id }, what);
      return [esc(what)];
    },
    () => {
      if (before) m.src = before;
      else delete m.src;
    }
  );
}
/** 對應文件：先選文件，再選段落（或整份）。 */
function pmaSrcPick(el, m) {
  if (!pmaCanSrc(m)) return polishRefuse(POLISH_JOIN_ONLY);
  const docs = pmaSrcDocs(m);
  if (!docs.length) return toast('這個專案還沒有上傳文件，按旁邊的「上傳」先放一份需求書或確認文件');
  ssotStatusPop(el, {
    title: '對應哪一份文件',
    options: docs.slice(0, 9).map(a => ({ v: a.id, label: pmCut(a.name, 18), tone: 'muted', hint: pmaParas(a.text).length ? pmaParas(a.text).length + ' 段' : '無文字' })),
    current: (m.src || {}).asset || '',
    onPick: rid => setTimeout(() => pmaSrcParaPick(el, m, rid), 0)
  });
  pmaPopOneLine();
}
/** 對應文件的兩層選單：每個選項一行（名稱不換行、右邊說明省略），選單高度跟著選項數，不會被擠成一字一行。 */
function pmaPopOneLine() {
  const pop = getById('ssotPop');
  if (!pop) return;
  pop.querySelectorAll('.ssot-po').forEach(b => b.classList.add('pma-po'));
  pop.classList.add('pma-pop-wide');
  const r = pop.getBoundingClientRect();
  const vw = window.innerWidth || 1200;
  if (r.width && r.right > vw - 12) pop.style.left = Math.max(12, vw - 12 - r.width) + 'px';
  // 別的浮層換掉內容（沒有 pma-po 了）就把寬度改回共用的 260
  const obs = new MutationObserver(() => {
    if (pop.querySelector('.pma-po')) return;
    pop.classList.remove('pma-pop-wide');
    obs.disconnect();
  });
  obs.observe(pop, { childList: true });
}
function pmaSrcParaPick(el, m, rid) {
  const a = astOf(rid);
  if (!a) return;
  const paras = pmaParas(a.text);
  const opts = [{ v: '0', label: '整份文件', tone: 'muted', hint: paras.length ? '' : '文字還沒抽出來，先對應整份' }].concat(
    paras.slice(0, 8).map((t, i) => ({ v: String(i + 1), label: '第 ' + (i + 1) + ' 段', tone: 'pri', hint: pmCut(t, 40) }))
  );
  ssotStatusPop(el, {
    title: pmCut(a.name, 20) + ' · 哪一段',
    options: opts,
    current: m.src && m.src.asset === rid ? String(m.src.para || 0) : '',
    onPick: v => {
      const para = Number(v) || 0;
      pmaSetSrc(m, { asset: rid, para }, pmaSrcWhat(para));
    }
  });
  pmaPopOneLine();
}
/** 沒有文件時欄位旁直接上傳：先進專案收件匣，上傳完就對應整份（文字抽出後可以再選段落）。 */
function pmaSrcUpload(m) {
  if (!pmaCanSrc(m)) return polishRefuse(POLISH_JOIN_ONLY);
  const p = P(m.projectId);
  if (!p) return;
  if (S.proj !== p.id) S.proj = p.id;
  if (!pmInbox(p.id)) return toast('這個專案還沒有啟用系統上傳；到專案「檔案」先啟用');
  pmUploadPick('', done => {
    const a = done && done[0];
    if (a) pmaSetSrc(m, { asset: a.id, para: 0 }, pmaSrcWhat(0));
  });
}
/** 檢查器裡的一格。 */
function pmaSrcField(m) {
  const r = pmaSrcRead(m);
  const can = pmaCanSrc(m);
  const acts = can
    ? `<span class="pma-src-a">${pmdBtn(svg('link', 12) + (r ? ' 換' : ' 對應文件'), el => pmaSrcPick(el, m), 'pmd-link', 'data-pma-src-pick')}${pmdBtn(svg('upload', 12) + ' 上傳', () => pmaSrcUpload(m), 'pmd-link', 'data-pma-src-up')}${
        r ? pmdBtn(svg('x', 12), () => pmaSetSrc(m, null, '移除需求書出處'), 'pmd-link', 'aria-label="移除需求書出處" data-pma-src-del') : ''
      }</span>`
    : '';
  if (!r) return `<div class="pma-src" data-pma-src="${esc(m.id)}"><span class="ssot-dim">還沒有對應文件</span>${acts}</div>`;
  if (r.missing) return `<div class="pma-src" data-pma-src="${esc(m.id)}"><span class="ssot-dim">原文件已不在這個專案</span>${acts}</div>`;
  const open = PMA.srcOpen === m.id;
  const head = `<button type="button" class="pma-src-c" data-pma-src-open="${esc(m.id)}" aria-expanded="${open}" ${bind('click', event => {
    event.stopPropagation();
    PMA.srcOpen = open ? '' : m.id;
    render();
  })}>${svg('file', 12)}<b>${esc(pmCut(r.a.name, 24))}</b><span>${esc(r.para ? '第 ' + r.para + ' 段' : '整份')}</span>${r.drift ? '<em class="ssot-chip warn">原文已改過</em>' : ''}</button>`;
  const quote = r.para && r.text && !open ? `<q class="pma-src-q">${esc(pmCut(r.text, 90))}</q>` : '';
  const ctx =
    open && r.para
      ? `<div class="pma-src-ctx" data-pma-src-ctx>${[r.para - 1, r.para, r.para + 1]
          .filter(n => n >= 1 && n <= r.paras.length)
          .map(n => `<p class="${n === r.para ? 'on' : ''}"><span>${n}</span>${esc(r.paras[n - 1])}</p>`)
          .join('')}${pmdBtn(svg('goto', 12) + ' 開原文', () => pmaSrcOpenFile(m), 'pmd-link', 'data-pma-src-file')}</div>`
      : open
        ? `<div class="pma-src-ctx">${pmdBtn(svg('goto', 12) + ' 開原文', () => pmaSrcOpenFile(m), 'pmd-link', 'data-pma-src-file')}</div>`
        : '';
  return `<div class="pma-src" data-pma-src="${esc(m.id)}">${head}${acts}${quote}${ctx}</div>`;
}
function pmaSrcOpenFile(m) {
  const r = pmaSrcRead(m);
  if (!r || r.missing) return toast('原文件已不在這個專案');
  if (r.a.projectId !== m.projectId) return deny();
  pmAssetDrawer(r.a.id);
}

/* ---------- 示範資料（只在示範站，demoInjectAllowed）：健康、柏翰的需求書與一個里程碑的出處 ---------- */
if (demoInjectAllowed() && !DB.__pmaR42) {
  DB.__pmaR42 = true;
  (DB.projects || []).forEach(p => {
    if (!p.health) p.health = /柏翰/.test(p.t || '') ? 'watch' : 'good';
  });
  const bo = (DB.projects || []).find(p => /柏翰/.test(p.t || ''));
  // 放在「合約」資料夾（已整理），不動收件匣的待整理數
  const inbox = bo ? (DB.folders || []).find(f => f.projectId === bo.id && /合約/.test(f.name || '') && f.kind !== 'INBOX') || null : null;
  if (bo && inbox && !(DB.assets || []).some(a => a.id === 'AST-DEMO-R42-REQ')) {
    DB.assets = DB.assets || [];
    DB.assets.push({
      id: 'AST-DEMO-R42-REQ', assetId: '', name: '柏翰_導入需求書_v2.pdf', kind: 'pdf', objectKey: '', bytes: 182000, mime: 'application/pdf', status: 'ready', space: 'team', author: bo.owner || DB.me,
      day: dadd(TODAY, -40), bornAt: Date.parse(dadd(TODAY, -40) + 'T10:00:00+08:00'), local: true,
      text: ['柏翰印刷 Google Workspace 導入需求書 v2', '一、專案目標：全公司 18 個帳號移轉到 Google Workspace，舊信件與共用檔案完整搬移。', '二、驗收條件：所有帳號可登入、舊信件可搜尋、共用雲端資料夾權限與舊系統一致，並由客戶簽回驗收單。', '三、教育訓練：上線後兩週內完成兩場教育訓練，簡報與錄影交付客戶。', '四、成效追蹤：導入後 30 日回收使用問卷，回收率達八成。'].join('\n'),
      projectId: bo.id, folderId: inbox.id, filedAt: Date.parse(dadd(TODAY, -40) + 'T10:05:00+08:00'), credit: '', sensitivity: ''
    });
    const ms = (DB.milestones || []).filter(m => m.projectId === bo.id && m.state !== 'done' && !m.derivedFrom).sort((a, b) => String(a.dueOn || '9999').localeCompare(String(b.dueOn || '9999')))[0];
    if (ms && !ms.src) ms.src = { asset: 'AST-DEMO-R42-REQ', para: 3, h: pmaHash('二、驗收條件：所有帳號可登入、舊信件可搜尋、共用雲端資料夾權限與舊系統一致，並由客戶簽回驗收單。') };
  }
}

/* ================================================================== */
/* P-a（第 49 輪盤點）：專案狀態改用營運同一個 ssotStatusPop                */
/*   數字鍵 1～4 直選；選了先列出「會一起發生」，可寫理由（往回走要寫，     */
/*   規則同 pmStatusMust）；Enter 或再點一次才改。寫入照舊走 pmStatusApply。 */
/* ================================================================== */
const PMA_PROJECT_ORDER = ['商機', '進行中', '驗收中', '已結案'];
function pmaProjectFx(p, to) {
  const box = getById('ssotPop');
  if (!box) return;
  let fx = box.querySelector('[data-pma-fx]');
  const eff = to && to !== (p.status || '商機') ? pmmProjectEffects(p, to) : [];
  const html = eff.length ? `<span class="pm-eyebrow">會一起發生</span>${eff.map(t => `<div>${esc(t)}</div>`).join('')}` : '';
  if (!fx) {
    fx = doc.createElement('div');
    fx.className = 'pma-fx';
    fx.setAttribute('data-pma-fx', p.id);
    fx.setAttribute('aria-live', 'polite');
    box.append(fx);
  }
  fx.innerHTML = html;
  fx.hidden = !html;
  // after P-01-b 的「取消｜更新」：更新＝送出選起來的那一個（同 Enter）；取消＝關掉、不寫入
  if (!box.querySelector('[data-pma-pop-acts]')) {
    const acts = doc.createElement('div');
    acts.className = 'pma-pop-acts';
    acts.setAttribute('data-pma-pop-acts', '');
    acts.innerHTML = '<button type="button" class="btn sm" data-pma-pop-cancel>取消</button><button type="button" class="btn sm pri" data-pma-pop-ok>更新</button>';
    acts.querySelector('[data-pma-pop-cancel]').addEventListener('click', () => ssotPopClose());
    acts.querySelector('[data-pma-pop-ok]').addEventListener('click', () => {
      const cfg = SSOT.pop;
      if (!cfg) return;
      ssotPopPick(cfg.pending != null ? cfg.pending : cfg.current, true);
    });
    box.append(acts);
  } else box.append(box.querySelector('[data-pma-pop-acts]'));
  // 內容變長（會一起發生）之後，下面放不下就往上收，整個浮層留在視窗內
  const r = box.getBoundingClientRect();
  const vh = window.innerHeight || 800;
  if (r.height && r.bottom > vh - 12) box.style.top = Math.max(12, vh - 12 - r.height) + 'px';
}
const pmaBaseStatusOpen = pmStatusOpen;
pmStatusOpen = function (el, ent, id) {
  if (ent !== 'project') return pmaBaseStatusOpen.apply(this, arguments);
  const cfg = PM_ST.project;
  const p = cfg.get(id);
  if (!p) return;
  if (cfg.guard && !cfg.guard(p)) return;
  const cur = cfg.cur(p);
  const tones = { 商機: 'muted', 進行中: 'pri', 驗收中: 'warn', 已結案: 'ok' };
  ssotStatusPop(el, {
    title: '改專案狀態',
    options: PMA_PROJECT_ORDER.map(v => ({ v, label: v, tone: tones[v] })),
    current: cur,
    reasonField: true,
    pmaProject: p.id,
    onPick: (to, reason) => {
      if (to === cur) return;
      // 往回走要寫理由（數字鍵直選時也一樣）：沒寫就回到原本的狀態視窗把理由補上
      if (pmStatusMust(cfg, p, to) && !reason) {
        toast('改回「' + esc(to) + '」要寫理由');
        pmaBaseStatusOpen(el && el.isConnected ? el : null, 'project', id);
        if (PM.pop) {
          PM.pop.to = to;
          pmPopPaint();
        }
        return;
      }
      pmStatusApply('project', id, to, reason);
    }
  });
  pmaProjectFx(p, '');
};
// 選項被選起來（還沒送出）時，「會一起發生」跟著換；同一個浮層只掛一次監聽
{
  const box = getById('ssotPop');
  const repaint = () =>
    setTimeout(() => {
      const cfg = SSOT.pop;
      if (!cfg || !cfg.pmaProject) return;
      const p = P(cfg.pmaProject);
      if (p) pmaProjectFx(p, cfg.pending != null ? cfg.pending : '');
    }, 0);
  if (box) {
    box.addEventListener('click', repaint, { signal: controller.signal });
    box.addEventListener('keyup', repaint, { signal: controller.signal });
    // 數字鍵直選（畫面驗證第一次修正）：會連動多處的狀態（「會一起發生」不只狀態紀錄與分組兩件，例如已結案）
    // 先選起來、列出會一起發生，再按 Enter／更新才寫；沒有其他連動的直接套用（照共用浮層的行為）。
    box.addEventListener(
      'keydown',
      e => {
        const cfg = SSOT.pop;
        if (!cfg || !cfg.pmaProject || !/^[1-9]$/.test(e.key) || (e.target && e.target.id === 'ssotPopReason')) return;
        const o = cfg.options[Number(e.key) - 1];
        const p = P(cfg.pmaProject);
        if (!o || !p || o.v === cfg.current || pmmProjectEffects(p, o.v).length <= 2) return;
        e.preventDefault();
        e.stopPropagation();
        cfg.pending = o.v;
        box.querySelectorAll('.ssot-po').forEach(b => b.classList.toggle('pick', b.getAttribute('data-v') === o.v));
        pmaProjectFx(p, o.v);
        const reason = getById('ssotPopReason');
        if (reason) reason.focus();
      },
      { capture: true, signal: controller.signal }
    );
  }
}

/* ================================================================== */
/* evidenceSlot（P-e，第 49 輪會收編）：佐證上傳位                          */
/*   上傳 → 讀回（檔案抽出的文字第一段）→ 附出處（檔名 · 第 1 段，點了開原文）。 */
/*   只放到指定的資料夾；檔名不像這一格的，上傳時在前面補上格名，之後自動歸位。 */
/* ================================================================== */
/**
 * cfg: { key, label, files:[asset], can, project, folderId, match(name)→bool, hint }
 * 讀回的那一段只來自畫面已經拿到的檔（伺服器依權限給的 assets），不另外打 API。
 */
function evidenceSlot(cfg) {
  const files = cfg.files || [];
  const read = a => {
    const first = pmaParas(a.text)[0] || '';
    return first
      ? `<q class="pma-ev-q" title="${esc(a.name + ' · 第 1 段')}">${esc(pmCut(first, 60))}</q><em class="pma-ev-s">${svg('file', 11)}${esc(pmCut(a.name, 22))} · 第 1 段</em>`
      : `<em class="pma-ev-s">${svg('file', 11)}${esc(pmCut(a.name, 22))} · 文字抽出後在這裡讀回</em>`;
  };
  const drop = cfg.can && cfg.folderId ? evidenceDrop(cfg) : '';
  const can = cfg.can && cfg.folderId;
  const up = can && files.length ? `<button type="button" class="pma-ev-up" data-ev-up="${esc(cfg.key)}" title="${esc(cfg.hint || '上傳到這一格')}" ${bind('click', () => evidencePick(cfg))}>${svg('upload', 12)}再上傳</button>` : '';
  const empty = can
    ? `<button type="button" class="pma-ev-none pmt-kit-drop" title="${esc(cfg.hint || '或點一下選檔')}" ${bind('click', () => evidencePick(cfg))}>拖檔到這格</button>`
    : '<span class="ssot-dim pma-ev-none">還沒有</span>';
  return `<div class="pma-ev${files.length ? ' has' : ''}" data-ev-slot="${esc(cfg.key)}" data-obj-ty="evidence" data-obj-id="${esc(cfg.key)}" ${cfg.attrs || ''} ${drop}>
    <div class="pma-ev-h">${svg(files.length ? 'check' : 'upload', 13)}<b>${esc(cfg.label)}</b>${up}</div>
    ${files.map(a => `<button type="button" class="pma-ev-f" data-ev-file="${esc(a.id)}" ${bind('click', () => pmAssetDrawer(a.id))}>${read(a)}</button>`).join('') || empty}
  </div>`;
}
/** 上傳時檔名不像這一格（例如「0911.m4a」放進「摘要」）：前面補格名，之後依檔名歸位。 */
function evidenceName(cfg, file) {
  if (!cfg.match || cfg.match(file.name)) return file;
  try {
    return new File([file], cfg.label + '_' + file.name, { type: file.type, lastModified: file.lastModified });
  } catch {
    return file;
  }
}
function evidenceDrop(cfg) {
  return `${bind('dragover', event => {
    event.preventDefault();
    event.currentTarget.classList.add('drag');
  })} ${bind('dragleave', event => event.currentTarget.classList.remove('drag'))} ${bind('drop', event => {
    event.preventDefault();
    event.currentTarget.classList.remove('drag');
    const files = event.dataTransfer && event.dataTransfer.files ? [...event.dataTransfer.files] : [];
    if (files.length) evidenceUpload(cfg, files);
  })}`;
}
function evidencePick(cfg) {
  const input = doc.createElement('input');
  input.type = 'file';
  input.setAttribute('aria-label', '選擇要上傳到「' + cfg.label + '」的檔案');
  input.style.display = 'none';
  root.append(input);
  input.onchange = () => {
    const files = [...(input.files || [])];
    input.remove();
    if (files.length) evidenceUpload(cfg, files);
  };
  input.click();
}
async function evidenceUpload(cfg, files) {
  if (!cfg.can) return deny();
  const p = cfg.project;
  if (!p || !cfg.folderId) return;
  const done = await pmUploadFiles(p, cfg.folderId, files.map(f => evidenceName(cfg, f)));
  if (!active) return;
  if (done.length) toast(`已上傳 <b>${done.length}</b> 個檔案到「${esc(cfg.label)}」` + (OP_LIVE ? '' : '　<span style="color:var(--text-3)">· 預覽模式不保存</span>'));
  render();
}
