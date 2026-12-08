/* ==================================================================
   金流 › 洞察：公司、專案、人事、合約與期款（新版介面第 15 輪 · docx F-19～F-22）
   ＋ 確認層（RES-048 ART-1～4 · PLN-077 Owner #2、#3、#9、#31、#49）

   一、讀取規則（與 src/lib/finance/confirmation-layer.ts 同一條）：
       有效值＝最新一筆未被取代的確認值；沒有 → 系統試算（標「試算」）；也沒有 → 「沒有資料」。
       差額小於容差（1%）只顯示確認值；確認後系統試算又變了 → 標「確認後有變動」，絕不自動改確認值。
       獎金、預算的數字以確認過的文件為準（Owner #2、#3）；沒確認的照舊顯示「試算」。
   二、確認文件（DB.artifacts，只有負責人拿得到）：產生 Word（系統預設範本，docxtemplater）→ 上傳定稿 →
       伺服器讀回欄位（內容控制項；讀不到才 AI，附頁碼＋原文引句 #49）→ 逐欄確認（可自核，上傳的人自己確認要勾）→
       commit() 寫 DB.facts（命令管線；伺服器 applyConfirmedFact 再檢查一次）。
   三、成員：伺服器只給自己的獎金確認值、參與專案的預算確認值；確認文件一份都不給。畫面另外不放確認入口。

   F-19 公司：一列五個數字（可點下鑽、hover 看計算方式）、支出構成（hover 筆數、點開帳本篩選）、近 6 月淨額（鎖頭＝已結帳，取快照）、數字從哪來。
   F-20 專案：表格（預算欄 已確認 vN／試算／沒有資料）、選列看三條線、右側瀑布＋預算與專案獎金的確認值對照；視圖「產品線」。
   F-21 人事：薪資試算表（每格標來源、專案獎金 hover 看試算｜讀到｜差）、里程碑獎金表（就地改金額）、
        右側「獎金閘門｜確認文件」（上傳定稿、去確認 N 欄、產生 N 月獎金單）。
   F-22 合約與期款：期款表（依合約分組、推演到帳、逾期紅）、右側「檢查器｜催款」（標記收款、記一次催款）；視圖「看板｜時間軸」。
   ================================================================== */

if (!Array.isArray(DB.artifacts)) DB.artifacts = [];
if (!Array.isArray(DB.facts)) DB.facts = [];
S.fl = Object.assign({
  cSpan: 'month',
  pF: 'active', pSel: '', pSide: 'insp', pLine: '',
  hM: '', hSel: '', hSide: 'gate', cf: null,
  kF: 'open', kView: 'table', kSel: '', kSide: 'insp', kClient: '', dun: ''
}, S.fl || {});

/* 示範站：after 圖上的狀態（逾期 7 天的第 2 期、Lily 記的一次往來）。資料庫模式一個字都不注入（ARC-042 §8）。 */
if (demoInjectAllowed()) {
  const t72 = (DB.terms || []).find(t => t.id === 'TM-007-2');
  if (t72 && !t72.dunning) { t72.expectedOn = '2026-09-05'; t72.dunning = [{ at: '2026-09-10T10:00:00.000Z', by: 'lily', text: '9/10 已寄驗收紀錄給對方窗口，等簽回。' }]; }
}

/* ---------- 讀取規則（JS 版；與 confirmation-layer.ts 同規則） ---------- */
const FL_TOL = 1;
const FL_FACTS = {
  'bonus.amount': { kind: 'bonus', key: 'amount', label: '專案獎金' },
  'budget.projectBudget': { kind: 'budget', key: 'projectBudget', label: '專案預算' },
  'budget.period': { kind: 'budget', key: 'period', label: '本期預算' },
  // 第 43 輪（Owner #65／#67）：報價、驗收的確認值只有負責人看得到（伺服器 store 不給成員）
  'quote.subtotal': { kind: 'quote', key: 'subtotal', label: '報價（未稅）' },
  'acceptance.amount': { kind: 'acceptance', key: 'amount', label: '驗收金額' }
};
const FL_KINDS = {
  bonus: { label: '獎金單', fields: [['base', '獎金基數'], ['rate', '分配比例（%）'], ['amount', '獎金'], ['note', '說明']], seat: true },
  budget: { label: '預算單', fields: [['projectBudget', '專案預算'], ['labor', '人力'], ['outsource', '外包'], ['misc', '雜支上限'], ['period', '本期預算']], seat: false },
  quote: { label: '報價單', fields: [['subtotal', '未稅總價'], ['tax', '營業稅（5%）'], ['total', '含稅總價'], ['deposit', '簽約款'], ['final', '驗收款'], ['terms', '付款條件']], seat: false },
  acceptance: { label: '驗收單', fields: [['acceptedOn', '驗收日期'], ['result', '驗收結果'], ['amount', '驗收金額'], ['note', '說明']], seat: false, item: true }
};
/** 系統試算（與伺服器 confirmation-system-values.ts 同規則）：報價＝專案合約未稅總額；驗收＝這個里程碑的期款合計。 */
function flContractTotal(pid) { const cs = (DB.contracts || []).filter(c => c.p === pid); return cs.length ? cs.reduce((a, c) => a + (Number(c.total) || 0), 0) : null; }
function flMsTerms(pid, ms) { const cs = new Set((DB.contracts || []).filter(c => c.p === pid).map(c => c.id)); return (DB.terms || []).filter(t => cs.has(t.c) && t.ms === ms); }
function flMsTermSum(pid, ms) { const ts = flMsTerms(pid, ms); return ts.length ? ts.reduce((a, t) => a + (Number(t.amount) || 0), 0) : null; }
function flSysOf(a, f) {
  if (f === 'bonus.amount') return P(a.p)?.owner === a.seat ? bonus(a.p) : null;
  if (f === 'budget.projectBudget') return Number(P(a.p)?.budget) > 0 ? Number(P(a.p).budget) : null;
  if (f === 'quote.subtotal') return flContractTotal(a.p);
  if (f === 'acceptance.amount') return a.item ? flMsTermSum(a.p, a.item) : null;
  return null;
}
const flMsOf = id => ccMilestones().find(m => m.id === id) || null;
/** 部分確認（Owner #64）：這一版已確認的欄位（伺服器給 ck；本機剛確認的也算）。 */
function flDone(a) { return new Set([...(a.ck || [])]); }
const flFactOf = (kind, key) => Object.keys(FL_FACTS).find(f => FL_FACTS[f].kind === kind && FL_FACTS[f].key === key) || '';
function flWithin(a, b, pct) { const d = Math.abs(a - b); return d <= 1 || d <= Math.abs(b) * pct / 100; }
function flActive(f, p, seat, period, item) {
  const hits = (DB.facts || []).filter(x => x && !x.sup && x.f === f && x.p === p && (seat == null || (x.seat || '') === (seat || '')) && (item == null || (x.item || '') === (item || '')) && (!period || x.period === period));
  return hits.sort((a, b) => (a.period === b.period ? String(b.at || '').localeCompare(String(a.at || '')) : String(b.period).localeCompare(String(a.period))))[0] || null;
}
function flEff(f, p, seat, period, system, item) {
  const fact = flActive(f, p, seat, period, item);
  const sys = system == null || !isFinite(system) ? null : Math.round(system);
  if (fact) {
    const diff = sys == null ? null : fact.value - sys;
    return { value: fact.value, source: 'confirmed', fact, system: sys, diff, showDiff: diff != null && !flWithin(fact.value, sys, FL_TOL), drift: sys != null && fact.sys != null && !flWithin(sys, fact.sys, 0) };
  }
  if (sys != null) return { value: sys, source: 'system', fact: null, system: sys, diff: null, showDiff: false, drift: false };
  return { value: null, source: 'none', fact: null, system: null, diff: null, showDiff: false, drift: false };
}
/** 已上傳、還沒確認的那一版讀到的值（只有負責人有確認文件）。 */
function flPending(kind, p, seat, period) {
  const a = (DB.artifacts || []).find(x => x.kind === kind && x.p === p && (x.seat || '') === (seat || '') && (!period || x.period === period) && (x.st === 'extracted' || x.st === 'in_review'));
  if (!a || !a.ext) return null;
  return a;
}
function flExtVal(a, key) { const f = a && a.ext && (a.ext.fields || []).find(x => x.key === key); return f ? f.value : null; }
const flSigned = n => (n > 0 ? '+' : '') + nt(n);
const flMd = iso => (iso ? Number(String(iso).slice(5, 7)) + '/' + String(iso).slice(8, 10) : '');
function flSrcChip(eff, pend, opts) {
  const o = opts || {};
  const drift = eff.drift ? '<span class="fl-src warn" title="確認之後系統試算又變了；確認值不會被自動改掉">確認後有變動</span>' : '';
  if (eff.source === 'confirmed') {
    const f = eff.fact;
    const lb = f.src === 'artifact' ? `已確認${f.v ? ' v' + f.v : ''}` : f.src === 'system' ? '已確認 · 採用試算' : '已確認 · 人工';
    return `<span class="fl-src ok" title="${esc((f.label || '') + ' · ' + (f.by ? person(f.by).replace(/<[^>]+>/g, '') : '') + ' ' + flMd(f.at) + (f.self ? ' · 自核' : ''))}">${esc(lb)}${f.self ? ' · 自核' : ''}</span>${drift}`;
  }
  if (pend) return `<span class="fl-src pend">${o.short ? '' : '試算 · '}v${pend.v || 0} 待確認</span>`;
  if (eff.source === 'system') return '<span class="fl-src sys">試算</span>';
  return '<span class="fl-src none">沒有資料</span>';
}

/* ---------- 浮在旁邊的提示（hover／focus；表格會捲動，不能用 absolute） ---------- */
function flTipOpen(el, html) {
  let tip = root.querySelector('.fl-tip');
  if (!tip) { tip = document.createElement('div'); tip.className = 'fl-tip'; tip.setAttribute('role', 'tooltip'); root.appendChild(tip); }
  tip.innerHTML = html;
  tip.classList.add('on');
  const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { left: 100, right: 300, top: 100, bottom: 120 };
  const vw = window.innerWidth || 1200, vh = window.innerHeight || 800, w = Math.min(340, vw - 24), h = tip.offsetHeight || 120;
  tip.style.width = w + 'px';
  fbFixAt(tip, Math.max(12, Math.min(r.left, vw - w - 12)), r.bottom + 6 + h > vh - 12 ? Math.max(12, r.top - h - 6) : r.bottom + 6);
}
function flTipClose() { const tip = root.querySelector('.fl-tip'); if (tip) tip.classList.remove('on'); }
const flTip = html => `${bind('mouseenter', (event, el) => flTipOpen(el, html))} ${bind('mouseleave', () => flTipClose())} ${bind('focus', (event, el) => flTipOpen(el, html))} ${bind('blur', () => flTipClose())}`;

function flSeg(key, opts, label) {
  return `<span class="ssot-seg fb-seg fl-seg" role="tablist" aria-label="${esc(label)}">${opts.map(([k, nm]) => `<button type="button" role="tab" data-fl-seg="${esc(key)}:${esc(k)}" aria-selected="${S.fl[key] === k}" class="${S.fl[key] === k ? 'on' : ''}" ${bind('click', () => { S.fl[key] = k; flTipClose(); render(); })}>${nm}</button>`).join('')}</span>`;
}
const flPage = (id, main, side) => (flTipClose(), `<div class="ssot-split${side ? ' open' : ''} fb-page fl-page" data-fl-page="${id}"><div class="ssot-main">${main}</div>${side || ''}</div>`);
const flHead = (cap, title, acts) => `<div class="om-head"><div><div class="ssot-cap">${cap}</div><h3 class="om-title">${title}</h3></div>${acts ? `<div class="fb-acts">${acts}</div>` : ''}</div>`;

/* ==================================================================
   F-19 公司
   ================================================================== */
function flSpanMonths(m) {
  if (S.fl.cSpan === 'six') { const out = []; for (let i = 5; i >= 0; i--) out.push(frMonthAdd(m, -i)); return out; }
  if (S.fl.cSpan === 'year') { const out = []; for (let k = 1; k <= Number(m.slice(5)); k++) out.push(m.slice(0, 5) + String(k).padStart(2, '0')); return out; }
  return [m];
}
/** 已結帳月份的淨額取封帳快照（只新增的快照，最新一版）。 */
function flMonthNet(x) {
  if (cfLocked(x) && typeof finLatestSnap === 'function') { const s = finLatestSnap(x); if (s && s.data && s.data.kpi) return { v: s.data.kpi.net, snap: true }; }
  return { v: DB.txns.filter(t => t.d && t.d.slice(0, 7) === x && !t.pass).reduce((a, t) => a + t.amt, 0), snap: false };
}
function flReceivable() {
  const open = (DB.terms || []).filter(t => !t.settledOn && CT(t.c) && !P(CT(t.c).p)?.internal);
  const od = open.filter(t => ccOverdue(t) > 0);
  return { sum: open.reduce((a, t) => a + (t.amount || 0), 0), n: open.length, od, worst: od.reduce((a, t) => Math.max(a, ccOverdue(t)), 0) };
}
function flCompanyView() {
  if (!isOwner()) return cfBoundary('公司整體數字只有負責人看得到', '你可以在「我的專案」看參與專案的預算與毛利，在「我的薪資」看自己的薪資試算。');
  const m = cfMonth(), months = flSpanMonths(m);
  const rows = DB.txns.filter(t => t.d && months.includes(t.d.slice(0, 7)) && !t.pass);
  const inc = rows.filter(t => t.amt > 0), exp = rows.filter(t => t.amt < 0);
  const incSum = inc.reduce((a, t) => a + t.amt, 0), expSum = exp.reduce((a, t) => a + t.amt, 0), net = incSum + expSum;
  const unrec = rows.filter(t => !cfMatched(t)).length;
  const spanLb = S.fl.cSpan === 'six' ? '近 6 月' : S.fl.cSpan === 'year' ? m.slice(0, 4) + ' 年' : Number(m.slice(5)) + ' 月';
  const L = typeof ccAccountLight === 'function' ? ccAccountLight() : { unset: true };
  const R = flReceivable();
  const topClient = (() => { const by = {}; inc.forEach(t => { const nm = P(t.p) ? P(t.p).client || P(t.p).t : '公司層級'; by[nm] = (by[nm] || 0) + t.amt; }); return Object.keys(by).sort((a, b) => by[b] - by[a])[0] || ''; })();
  const title = `${spanLb}淨額 ${flSigned(net)}${L.unset ? '' : `，現金可撐 ${L.v} 個月`}`;
  const cap = `${cfMonthLabel(m)} · 只讀帳本${unrec ? ` · ${unrec} 筆尚未勾稽` : ' · 全部已勾稽'}`;
  const kpi = (key, lb, val, sub, how, go, tone) => `<button type="button" class="fl-kpi cf-kpi" data-fl-kpi="${key}" ${flTip(`<b>${esc(lb)}</b><div class="fl-tip-s">${esc(how)}</div>`)} ${bind('click', () => { flTipClose(); go(); })}><span class="lb">${esc(lb)}</span><b class="v ${tone || ''}">${val}</b><span class="s">${sub}</span></button>`;
  const ledger = (f, cat) => () => { S.fb.lF = 'all'; S.fb.lCat = cat || ''; S.cfMonth = m; cfGo('ledger', { cfFilter: f }); };
  const kpis = `<div class="fl-kpis" role="group" aria-label="五個數字">
    ${kpi('net', spanLb + '淨額', flSigned(net), unrec ? `含 ${unrec} 筆未勾稽` : '全部已勾稽', '收入 − 支出（不含代收代付），來源：帳本', ledger('all'), net < 0 ? 'neg' : 'pos')}
    ${kpi('income', '收入', nt(incSum), `${inc.length} 筆${topClient ? ' · ' + esc(topClient) : ''}`, '帳本裡金額為正、不是代收代付的交易合計', ledger('income'))}
    ${kpi('expense', '支出', nt(expSum), `${exp.length} 筆（不含代收付）`, '帳本裡金額為負、不是代收代付的交易合計', ledger('expense'))}
    ${L.unset ? kpi('cash', '現金 · 可撐', '尚未設定', esc((L.why || ['設定帳戶與期初餘額後計算'])[0]), '可動用現金 ÷ 每月支出估值；只認已勾稽的交易', () => cfGo(cfIdx('cash') >= 0 ? 'cash' : 'contract'), 'mute')
      : kpi('cash', '現金 · 可撐', `${esc(L.v)} 個月`, `帳戶燈 ${ccWord(L.tone)} · 只認已勾稽`, (L.why || []).join('；'), () => cfGo(cfIdx('cash') >= 0 ? 'cash' : 'contract'), L.tone === 'g' ? 'pos' : L.tone === 'a' ? 'warn' : 'neg')}
    ${kpi('ar', '應收未收', R.n ? nt(R.sum) : '—', R.od.length ? `${R.od.length} 筆逾期 ${R.worst} 天` : R.n ? `${R.n} 期未收、沒有逾期` : '沒有未收的期款', '合約期款裡還沒收的金額；逾期＝過了預計收款日還沒收', () => { S.fl.kF = R.od.length ? 'overdue' : 'open'; S.fl.kView = 'table'; cfGo('contract'); }, R.od.length ? 'warn' : '')}
  </div>`;
  // 支出構成
  const byCat = {};
  exp.forEach(t => { const c = t.cat || '未分類'; (byCat[c] = byCat[c] || { v: 0, n: 0 }); byCat[c].v -= t.amt; byCat[c].n += 1; });
  const cats = Object.entries(byCat).sort((a, b) => b[1].v - a[1].v);
  const max = cats.length ? cats[0][1].v : 1;
  const catHtml = cats.length ? cats.map(([c, x]) => `<button type="button" class="fl-cat" data-fl-cat="${esc(c)}" aria-label="${esc(c)} ${nt(x.v)}，${x.n} 筆，開帳本" ${flTip(`${esc(c)} ${nt(x.v)} · ${x.n} 筆 → 開帳本（${esc(spanLb)}、${esc(c)}）`)} ${bind('click', () => { flTipClose(); ledger('expense', CATS.includes(c) ? c : '')(); })}><span class="nm">${esc(c)}</span><span class="tr"><i style="width:${Math.max(1, x.v / max * 100)}%"></i></span><span class="num">${nt(x.v)}</span></button>`).join('') : '<div class="ssot-empty">這段期間沒有支出</div>';
  // 近 6 月淨額
  const six = []; for (let i = 5; i >= 0; i--) six.push(frMonthAdd(m, -i));
  const nets = six.map(x => ({ m: x, ...flMonthNet(x), lock: cfLocked(x) }));
  const nmax = Math.max(1, ...nets.map(n => Math.abs(n.v)));
  const hasNeg = nets.some(n => n.v < 0);
  const colH = 150, zero = hasNeg ? colH * 0.72 : colH;
  const netHtml = `<div class="fl-cols" style="--fl-h:${colH}px;--fl-zero:${zero}px" role="img" aria-label="近 6 月淨額">${nets.map(n => {
    const h = Math.max(2, Math.abs(n.v) / nmax * (n.v < 0 ? colH - zero : zero) * 0.95);
    return `<div class="fl-col" ${flTip(`${Number(n.m.slice(5))} 月淨額 ${flSigned(n.v)}${n.lock ? ' · 已結帳（封帳快照）' : ''}`)} tabindex="0" data-fl-month="${n.m}"><div class="bar ${n.v < 0 ? 'neg' : 'pos'}" style="height:${h}px;${n.v < 0 ? `top:${zero}px` : `top:${zero - h}px`}"></div><span class="mlb">${Number(n.m.slice(5))} 月${n.lock ? `<span class="fl-lock" aria-label="已結帳">${svg('lock', 10)}</span>` : ''}</span></div>`;
  }).join('')}</div>`;
  const src = `<div class="fl-srcs" data-fl-sources><h4>數字從哪來</h4><div class="fl-srcs-r"><span><span class="fl-src sys">系統試算</span> 淨額、收入、支出</span><span><span class="fl-src sys">系統試算</span> 可撐月數</span><span><span class="fl-src sys">系統試算</span> 應收未收</span></div></div>`;
  const acts = flSeg('cSpan', [['month', '本月'], ['six', '近 6 月'], ['year', '今年']], '期間範圍') + cfPeriodBar();
  const body = rows.length || nets.some(n => n.v)
    ? `${kpis}<div class="fl-two"><section class="fl-sec"><h4>${esc(spanLb)}支出構成 · 點一條開帳本篩選</h4><div class="fl-cats">${catHtml}</div></section><section class="fl-sec"><h4>近 6 月淨額（不含代收付）</h4>${netHtml}<div class="fl-note">鎖頭＝已結帳月份，數字取自封帳快照</div></section></div>${src}`
    : cfEmpty('建立交易後計算', `洞察只讀帳本；${cfMonthLabel(m)} 還沒有交易。`, `<button class="btn pri" type="button" ${bind('click', () => cfGo('ledger'))}>前往帳本</button>`);
  return flPage('company', flHead(cap, esc(title), acts) + body, '');
}

/* ==================================================================
   F-20 專案金流
   ================================================================== */
function flProjIds() { return (isOwner() ? DB.projects.map(p => p.id) : myFinanceProjects()).filter(id => P(id)); }
function flProjRow(id) {
  const p = P(id), b = finProjectBars(id), c = ccContractOf(id);
  const ts = c ? ccTermsOf(c.id) : [];
  const collected = c ? ts.filter(t => t.settledOn).reduce((a, t) => a + (t.amount || 0), 0) : b.rev;
  const sysBudget = Number(p.budget) > 0 ? Number(p.budget) : null;
  const eff = flEff('budget.projectBudget', id, null, null, sysBudget);
  const pend = isOwner() ? flPending('budget', id, '', '') : null;
  return { key: id, p, b, c, ts, collected, eff, pend, closed: finIsClosedProject(p) };
}
function flBudgetChip(r) { return flSrcChip(r.eff, r.pend && r.eff.source !== 'confirmed' ? r.pend : null, { short: true }); }
function flWaterfall(id) {
  const b = finProjectBars(id);
  const pass = projTxns(id).filter(t => t.pass).reduce((a, t) => a + t.amt, 0);
  const steps = [['已收', b.rev, 'in'], ['直接成本', -b.direct, 'out'], ['人力成本', -b.labor, 'out'], ['代收付', 0, 'pass'], ['可分配毛利', b.margin, 'sum']];
  const top = Math.max(1, b.rev, b.margin);
  const H = 150;
  let run = 0;
  const cols = steps.map(([lb, v, k]) => {
    let from, to;
    if (k === 'in') { from = 0; to = v; run = v; } else if (k === 'out') { from = run + v; to = run; run += v; } else if (k === 'pass') { from = run; to = run; } else { from = 0; to = v; }
    const lo = Math.min(from, to), hi = Math.max(from, to);
    const y = H - Math.max(0, hi) / top * H, h = Math.max(k === 'pass' ? 3 : 2, (Math.max(0, hi) - Math.max(0, lo)) / top * H);
    const tipTxt = k === 'pass' ? `代收付 ${nt(pass)}：不計入可分配毛利` : k === 'out' && lb === '人力成本' && b.laborUnsetHours ? `人力成本 ${nt(-v)}（${b.laborUnsetHours} 小時尚未設定費率）` : `${lb} ${nt(v)}`;
    const sub = lb === '人力成本' ? (b.laborHours ? `${b.laborHours} 小時${b.laborUnsetHours ? '・部分未設定' : ''}` : '出勤未分配') : '';
    return `<div class="fl-wf-c" tabindex="0" ${flTip(esc(tipTxt))}><span class="fl-wf-v">${k === 'out' && v ? '−' + nt(-v) : nt(k === 'pass' ? 0 : v)}</span><div class="fl-wf-t" style="height:${H}px"><i class="${k}" style="top:${y}px;height:${h}px"></i></div><span class="fl-wf-l">${esc(lb)}</span>${sub ? `<small class="fl-wf-s">${esc(sub)}</small>` : ''}</div>`;
  }).join('');
  return `<div class="fl-wf" role="img" aria-label="可分配毛利怎麼來">${cols}</div>`;
}
function flProjInsp(r) {
  const p = r.p, b = r.b;
  const seg = flSeg('pSide', [['insp', '檢查器'], ['ai', svg('sparkles', 12) + ' AI']], '右側面板');
  if (S.fl.pSide === 'ai') return `<aside class="ssot-insp fb-insp fl-insp" aria-label="檢查器" data-fl-insp="${esc(p.id)}">${seg}${typeof fxFinAiSide === 'function' && isOwner() ? fxFinAiSide() : `<div class="aii"><div class="aii-note">${svg('lock', 12)} 金流資料只有負責人能問 AI。</div></div>`}</aside>`;
  const sysB = Number(p.budget) > 0 ? Number(p.budget) : null;
  const e = r.eff, pend = r.pend;
  const budgetRows = [
    e.source === 'confirmed' ? `<div class="fl-cmp" data-fl-budget="confirmed"><span class="fl-src ok">已確認</span><b>${nt(e.value)}</b><span class="fl-cmp-s">${esc(e.fact.label || '')}${e.fact.at ? ' · ' + flMd(e.fact.at) : ''}${e.fact.self ? ' · 自核' : ''}</span></div>` : '',
    `<div class="fl-cmp" data-fl-budget="system"><span class="fl-src sys">系統試算</span><b class="${e.source === 'confirmed' ? 'dim' : ''}">${sysB == null ? '—' : nt(sysB)}</b><span class="fl-cmp-s">（專案設定）${e.source !== 'confirmed' && sysB != null ? ' 現在顯示' : ''}</span>${e.showDiff ? `<span class="fl-diff">差 ${flSigned(e.diff)}</span>` : ''}</div>`,
    pend && flExtVal(pend, 'projectBudget') != null ? `<div class="fl-cmp" data-fl-budget="pending"><span class="fl-src pend">待確認</span><b class="warn">${nt(flExtVal(pend, 'projectBudget'))}</b><span class="fl-cmp-s">${esc(FL_KINDS.budget.label)} v${pend.v} 讀到的值 → <button type="button" class="link" ${bind('click', () => flOpenConfirm(pend.id))}>確認文件</button></span></div>` : '',
    e.drift ? `<div class="fl-cmp"><span class="fl-src warn">確認後有變動</span><span class="fl-cmp-s">確認時試算 ${nt(e.fact.sys)}，現在 ${nt(sysB || 0)}；確認值不自動改</span></div>` : ''
  ].join('');
  let bonusRows = '';
  const showBonus = isOwner() || p.owner === DB.me;
  if (showBonus && p.owner) {
    const sys = bonus(p.id), m = cfMonth();
    const be = flEff('bonus.amount', p.id, p.owner, m, sys);
    const bp = isOwner() ? flPending('bonus', p.id, p.owner, m) : null;
    bonusRows = `<h4 class="fl-h4">專案獎金 <small>${esc(person(p.owner).replace(/<[^>]+>/g, ''))} · ${Number(m.slice(5))} 月</small></h4>
      ${be.source === 'confirmed' ? `<div class="fl-cmp" data-fl-bonus="confirmed"><span class="fl-src ok">已確認</span><b>${nt(be.value)}</b><span class="fl-cmp-s">${esc(be.fact.label || '')}${be.fact.self ? ' · 自核' : ''}</span></div>` : ''}
      <div class="fl-cmp" data-fl-bonus="system"><span class="fl-src sys">系統試算</span><b class="${be.source === 'confirmed' ? 'dim' : ''}">${nt(sys)}</b><span class="fl-cmp-s">${be.source === 'confirmed' ? '' : '現在顯示'}</span>${be.showDiff ? `<span class="fl-diff">差 ${flSigned(be.diff)}</span>` : ''}</div>
      ${bp && flExtVal(bp, 'amount') != null ? `<div class="fl-cmp" data-fl-bonus="pending"><span class="fl-src pend">待確認</span><b class="warn">${nt(flExtVal(bp, 'amount'))}</b><span class="fl-cmp-s">獎金單 v${bp.v} 讀到的值 → <button type="button" class="link" ${bind('click', () => flOpenConfirm(bp.id))}>確認文件</button></span></div>` : ''}`;
  }
  return `<aside class="ssot-insp fb-insp fl-insp" aria-label="檢查器" data-fl-insp="${esc(p.id)}">${seg}<h4 class="fl-it">${esc(p.t)}</h4><div class="fl-is">可分配毛利怎麼來</div>${flWaterfall(p.id)}
    <h4 class="fl-h4">預算</h4>${budgetRows}${bonusRows}
    <div class="fl-note">差額小於 1% 只顯示確認值；確認後試算再變動會標「確認後有變動」</div></aside>`;
}
function flProjectView() {
  const own = isOwner();
  const acts = own ? flSeg('pView', [['project', '專案'], ['line', '產品線']], '視圖') : '';
  if (own && S.fl.pView === 'line') return flPage('project-line', flHead('同一產品線少於 3 個已結案專案時只列個案', '產品線', acts) + finProductView(), '');
  const ids = flProjIds();
  // 26h（Owner #84）：「檢視」的專案看不到金額，但要列出來、寫「限參與者」，不讓它像是沒參與
  const viewOnly = own ? [] : myProjects().filter(id => P(id) && !ids.includes(id));
  const viewList = viewOnly.length
    ? `<section class="fl-sec fl-viewonly" data-fl-viewonly><h4>你是「檢視」的專案 · ${viewOnly.length} 個</h4><div class="ssot-dim">看得到進度、任務與文件；金額只給編輯以上的參與者與負責人。</div><ul class="fl-vo-list">${viewOnly
        .map(id => `<li data-fl-vo="${esc(id)}"><b>${esc(P(id).t)}</b>${MASK('限參與者')}</li>`)
        .join('')}</ul></section>`
    : '';
  if (!ids.length) return flPage('project', flHead('', own ? '專案金流' : '我的專案', acts) + cfEmpty('還沒有專案', own ? '建立專案後，這裡會顯示每個專案的收入、成本與可分配毛利。' : viewOnly.length ? '你參與的專案都是「檢視」：看得到進度、任務與文件，金額只給編輯以上的參與者與負責人。' : '你目前沒有參與的專案。', own ? newProjectAction() : '') + viewList, '');
  const all = ids.map(flProjRow);
  const active = all.filter(r => !r.closed), closed = all.filter(r => r.closed);
  let rows = S.fl.pF === 'closed' ? closed : S.fl.pF === 'all' ? all : active;
  if (S.fl.pLine) rows = rows.filter(r => (r.p.line || '') === S.fl.pLine);
  if (!rows.some(r => r.key === S.fl.pSel)) S.fl.pSel = rows[0] ? rows[0].key : '';
  const sel = all.find(r => r.key === S.fl.pSel) || null;
  const filters = ssotFilters({
    id: 'flProj',
    chips: [['active', '進行中', active.length], ['closed', '已結案', closed.length || null], ['all', '全部', null]].map(([k, nm, c]) => ({ label: nm, count: c, on: S.fl.pF === k, onClick: () => { S.fl.pF = k; render(); } })),
    drops: [{ label: '產品線', value: S.fl.pLine, valueLabel: S.fl.pLine, options: [{ v: '', label: '全部' }, ...finLines().map(l => ({ v: l, label: l }))], onPick: v => { S.fl.pLine = v; render(); } }]
  });
  const pct = v => (v == null ? '—' : v + '%');
  const table = ssotTable({
    id: 'flProj', label: '專案金流', selected: S.fl.pSel, compact: false,
    rows: rows.map(r => ({ ...r, title: r.p.t })),
    cols: [
      { k: 't', label: '專案', type: 'text', get: r => r.p.t, sub: r => (r.p.client || '') + (r.p.line ? ' · ' + r.p.line : '') },
      { k: 'contract', label: '合約', type: 'money', get: r => (r.c ? Number(r.c.total) || r.ts.reduce((a, t) => a + (t.amount || 0), 0) : null) },
      { k: 'got', label: '已收', type: 'money', get: r => r.collected },
      { k: 'cost', label: '成本', type: 'money', get: r => r.b.cost },
      { k: 'margin', label: '毛利率', type: 'html', get: r => `<span class="fl-num">${pct(r.b.marginPct)}</span>` },
      { k: 'budget', label: '預算', type: 'html', get: r => `<span class="fl-bchip" tabindex="0" ${flTip(r.eff.source === 'confirmed' ? `${esc(r.eff.fact.label || '')} · ${esc(person(r.eff.fact.by || '').replace(/<[^>]+>/g, ''))} 確認${r.eff.fact.self ? '（自核）' : ''} · ${nt(r.eff.value)}` : r.eff.source === 'system' ? `系統試算 ${nt(r.eff.value)}（專案設定的預算）${r.pend ? ` · 預算單 v${r.pend.v} 待確認` : ''}` : '沒有預算資料')}>${flBudgetChip(r)}</span>` }
    ],
    onRow: (row) => { S.fl.pSel = row.key; S.proj = row.key; render(); },
    empty: '沒有符合篩選的專案'
  });
  const bars = sel ? (() => {
    const b = sel.b, budget = sel.eff.value;
    const costPct = budget ? Math.round(b.cost / budget * 100) : null;
    const settledN = sel.ts.filter(t => t.settledOn).length;
    const ms = (DB.milestones || []).filter(x => x.projectId === sel.key);
    const bar = (lb, v, sub, tone) => `<div class="fl-line"><span class="lb">${lb}</span><span class="tr"><i class="${tone}" style="width:${v == null ? 0 : Math.max(0, Math.min(100, v))}%"></i></span><b>${v == null ? '—' : v + '%'}</b><span class="s">${sub}</span></div>`;
    return `<section class="fl-sec fl-lines" data-fl-lines="${esc(sel.key)}"><h4>${esc(sel.p.t)} · 三條線一起看（完成度 vs 成本 vs 收款）</h4>
      ${bar('完成度', b.completion, ms.length ? `${ms.filter(x => x.state === 'done').length} / ${ms.length} 里程碑完成` : '沒有里程碑', 'info')}
      ${bar('成本用掉', costPct, budget ? `${nt(b.cost)} / 預算 ${nt(budget)}${sel.eff.source === 'confirmed' ? '（已確認）' : '（試算）'}` : '沒有預算', costPct != null && b.completion != null && costPct - b.completion > 15 ? 'warn' : 'cost')}
      ${bar('收款', b.collectPct, sel.ts.length ? `${settledN} / ${sel.ts.length} 期已收` : '沒有合約或期款', 'ok')}</section>`;
  })() : '';
  const cap = `${own ? '進行中 ' + active.length + ' 個專案' : '只顯示你參與的專案'} · 數字只讀帳本與確認文件`;
  return flPage('project', flHead(esc(cap), own ? '專案金流' : '我的專案', acts) + filters + table + bars + viewList, sel ? flProjInsp(sel) : '');
}

/* ==================================================================
   F-21 人事（薪資試算與獎金）＋確認文件
   ================================================================== */
function flHM() { return S.fl.hM || cfMonth(); }
function flPersonBonus(who, m) {
  // 專案獎金的系統試算只歸專案負責人（bonus() 的歸屬）；確認文件或確認值指名給這個人的專案也算進來（沒有試算）
  const named = new Set([...(DB.facts || []).filter(f => f.f === 'bonus.amount' && f.seat === who && f.period === m).map(f => f.p), ...(DB.artifacts || []).filter(a => a.kind === 'bonus' && a.seat === who && a.period === m && a.st !== 'voided').map(a => a.p)]);
  const ps = DB.projects.filter(x => x.owner === who || named.has(x.id));
  let value = 0, sys = 0, src = 'none', pend = null, conf = null, drift = false;
  ps.forEach(p => {
    const s = p.owner === who ? bonus(p.id) : null;
    const e = flEff('bonus.amount', p.id, who, m, s);
    value += e.value || 0; sys += s || 0;
    if (e.source === 'confirmed') { conf = conf || e.fact; src = 'confirmed'; if (e.drift) drift = true; } else if (src !== 'confirmed' && e.source === 'system') src = 'system';
    const pa = isOwner() ? flPending('bonus', p.id, who, m) : null;
    if (pa && !pend) pend = { a: pa, p, value: flExtVal(pa, 'amount') };
  });
  return { ps, value, sys, src, pend, conf, drift };
}
function flBonusTip(who, x) {
  const name = esc(person(who).replace(/<[^>]+>/g, ''));
  const rows = [`<div class="fl-tip-r"><span class="fl-src sys">系統試算</span><b>${nt(x.sys)}</b>${x.src === 'confirmed' ? '' : '<span>現在顯示</span>'}</div>`];
  if (x.conf) rows.unshift(`<div class="fl-tip-r"><span class="fl-src ok">已確認</span><b>${nt(x.value)}</b><span>${esc(x.conf.label || '')}${x.conf.self ? ' · 自核' : ''}</span></div>`);
  if (x.pend && x.pend.value != null) rows.push(`<div class="fl-tip-r"><span class="fl-src pend">待確認</span><b class="warn">${nt(x.pend.value)}</b><span>獎金單 v${x.pend.a.v} · 差 ${flSigned(x.pend.value - x.sys)}</span></div>`);
  if (x.drift) rows.push('<div class="fl-tip-r"><span class="fl-src warn">確認後有變動</span><span>系統試算和確認時不同；確認值不自動改</span></div>');
  const foot = x.pend ? `確認 v${x.pend.a.v} 之後這格改顯示 ${nt(x.pend.value)}（標「已確認」）` : x.src === 'confirmed' ? '以確認的獎金單為準' : '還沒有獎金單；系統數字只是參考';
  return `<b>${name} · 專案獎金</b>${rows.join('')}<div class="fl-tip-s">${esc(foot)}</div>`;
}
function flPeopleView() {
  const own = isOwner(), m = flHM();
  const list = DB.payroll.filter(p => own || p.who === DB.me);
  const prev = frMonthAdd(cfMonth(), -1);
  const acts = (own ? `<button class="btn sm pri" type="button" data-fl-gen ${bind('click', () => flGenerateFor())}>${svg('file', 12)} 產生 ${Number(m.slice(5))} 月獎金單</button>` : '')
    + `<span class="ssot-seg fb-seg fl-seg" role="tablist" aria-label="月份">${[cfMonth(), prev].map(x => `<button type="button" role="tab" data-fl-month="${x}" aria-selected="${m === x}" class="${m === x ? 'on' : ''}" ${bind('click', () => { S.fl.hM = x; S.fl.cf = null; render(); })}>${Number(x.slice(5))} 月</button>`).join('')}</span>`;
  const rows = list.map(p => {
    if (p.separate) return { key: p.who, p, sep: true };
    const x = flPersonBonus(p.who, m);
    const ms = ccBonusMilestones().length ? ccMilestoneBonus(p.who) : p.milestone;
    return { key: p.who, p, x, ms, total: p.base + p.overtime + x.value + ms };
  });
  if (!rows.some(r => r.key === S.fl.hSel)) S.fl.hSel = (rows.find(r => !r.sep) || rows[0] || {}).key || '';
  const sel = rows.find(r => r.key === S.fl.hSel) || null;
  const c3 = (r, k, lb) => (r.sep ? '<span class="ssot-dim">另計</span>' : tcCell({ kind: 'payroll', id: r.p.who, k, type: 'num', lb, val: r.p[k], text: nt(r.p[k]) }));
  const table = list.length ? ssotTable({
    // 欄寬（表格欄寬統一）：人員是主要欄；金額欄保底 80px、獎金來源 100px，1440 側欄開著（外框約 636px）也放得下七欄
    id: 'flPeople', label: '薪資試算', selected: S.fl.hSel,
    rows: rows.map(r => ({ ...r, title: person(r.key).replace(/<[^>]+>/g, '') })),
    cols: [
      { k: 'who', label: '人員', type: 'person', primary: true, minWidth: 120, get: r => r.key },
      { k: 'base', label: '固定', type: 'html', minWidth: 80, get: r => c3(r, 'base', '固定薪資') },
      { k: 'ot', label: '加班', type: 'html', minWidth: 80, get: r => c3(r, 'overtime', '加班試算') },
      { k: 'bonus', label: '專案獎金', type: 'html', minWidth: 80, get: r => (r.sep ? '' : `<span class="fl-num fl-bonus ${r.x.src === 'confirmed' ? 'conf' : ''}" tabindex="0" data-fl-bonus-cell="${esc(r.key)}" ${flTip(flBonusTip(r.key, r.x))}>${nt(r.x.value)}</span>`) },
      { k: 'ms', label: '里程碑', type: 'html', minWidth: 80, get: r => (r.sep ? '' : `<span class="fl-num">${nt(r.ms)}</span>`) },
      { k: 'pay', label: '應付', type: 'html', minWidth: 80, get: r => (r.sep ? '' : `<b class="fl-num">${nt(r.total)}</b>`) },
      { k: 'src', label: '獎金來源', type: 'html', minWidth: 100, get: r => (r.sep ? '<span class="ssot-dim">負責人報酬另計</span>' : r.x.src === 'confirmed' ? flSrcChip({ source: 'confirmed', fact: r.x.conf, drift: r.x.drift }, null) : r.x.pend ? `<span class="fl-src pend">試算 · v${r.x.pend.a.v} 待確認</span>` : r.x.ps.length ? '<span class="fl-src sys">試算</span>' : '<span class="fl-src none">沒有資料</span>') }
    ],
    onRow: row => { S.fl.hSel = row.key; S.fl.cf = null; render(); },
    after: (row, span) => (own && row.key === rows[rows.length - 1].key ? `<tr class="fl-addr"><td colspan="${span}"><button type="button" class="fx-addbtn" data-fl-addpay ${bind('click', () => formPayroll())}>${svg('plus', 12)} 新增或調整試算</button></td></tr>` : '')
  }) : cfEmpty('薪資與獎金試算', '固定薪與加班由負責人填；專案獎金以確認的獎金單為準，沒有時顯示系統試算。', own ? `<button class="btn pri" type="button" ${bind('click', () => formPayroll())}>${svg('plus', 12)} 新增試算</button>` : '');
  // 里程碑獎金：達成才計入
  const bm = ccMilestones().filter(x => own ? Number(x.bonus) > 0 || true : Number(x.bonus) > 0 && P(x.projectId)?.owner === DB.me).filter(x => Number(x.bonus) > 0);
  const msTable = bm.length ? `<section class="fl-sec" data-fl-ms><h4>里程碑獎金 · 達成才計入（確認以獎金單為準）</h4>${ssotTable({
    id: 'flMs', label: '里程碑獎金', keyNav: false,
    rows: bm.map(x => ({ key: x.id, x, title: x.title })),
    cols: [
      { k: 't', label: '里程碑', type: 'text', get: r => r.x.title },
      { k: 'p', label: '專案', type: 'text', get: r => (P(r.x.projectId)?.t || '—') },
      { k: 'st', label: '狀態', type: 'html', minWidth: 100, get: r => (r.x.state === 'done' ? '<span class="fl-src ok">已達成 · 計入</span>' : '<span class="fl-src none">未達成 · 不計入</span>') },
      { k: 'b', label: '獎金', type: 'html', minWidth: 90, get: r => `<span class="fl-num">${own ? tcCell({ kind: 'msbonus', id: r.x.id, k: 'bonus', type: 'num', lb: '里程碑獎金', val: r.x.bonus, text: nt(r.x.bonus) }) : nt(r.x.bonus)}</span>` }
    ],
    onRow: row => own && ccMsBonusForm(row.key)
  })}<div class="fl-note">里程碑獎金由里程碑算出來（${bm.length} 個里程碑帶獎金，只計已達成的）；薪資草稿裡手填的值不再採用</div></section>` : own ? `<section class="fl-sec"><h4>里程碑獎金</h4><div class="ssot-empty">還沒有里程碑帶獎金。<button type="button" class="link" ${bind('click', () => ccMsBonusForm())}>設定</button></div></section>` : '';
  const head = sel && !sel.sep
    ? `${esc(person(sel.key).replace(/<[^>]+>/g, ''))} 應付 ${nt(sel.total)}${sel.x.pend ? ' · 專案獎金待確認' : sel.x.src === 'confirmed' ? ' · 專案獎金已確認' : ''}`
    : '薪資試算';
  const cap = `${cfMonthLabel(m)} · 薪資試算（不付款）`;
  return flPage('people', flHead(esc(cap), head, acts) + table + msTable, flPeopleSide(sel, m));
}
function flPeopleSide(sel, m) {
  const own = isOwner();
  const seg = own ? flSeg('hSide', [['gate', '獎金閘門'], ['docs', '確認文件']], '右側面板') : '';
  const pid = sel && !sel.sep ? flPersonProject(sel.key, m) : '';
  if (!own || S.fl.hSide !== 'docs') {
    const g = pid ? ccGate(pid) : [];
    const ok = g.filter(x => x[1]).length;
    const docs = own && sel && !sel.sep ? flArtsFor(sel.key, m) : [];
    return `<aside class="ssot-insp fb-insp fl-insp" aria-label="獎金閘門" data-fl-side="gate">${seg}${pid ? `<h4 class="fl-it">${esc(P(pid).t.split(' · ')[0])} · 獎金結算閘門</h4><div class="fl-is">§13.1 五項全成立才結算 · 目前 ${ok} / 5</div>
      <div class="fl-gate">${g.map(r => `<div class="fl-gr ${r[1] ? 'y' : 'n'}">${svg(r[1] ? 'check' : 'clock', 13)}<span>${esc(r[0].replace(/^[①②③④⑤]\s*/, ''))}</span><em>${esc(r[2])}</em></div>`).join('')}</div>` : '<div class="ssot-empty">這個人沒有帶專案，沒有獎金閘門。</div>'}
      ${docs.length ? `<h4 class="fl-h4">確認文件</h4>${docs.map(flDocCard).join('')}${flConfirmBtn(docs)}` : ''}</aside>`;
  }
  return `<aside class="ssot-insp fb-insp fl-insp" aria-label="確認文件" data-fl-side="docs">${seg}${flDocsPanel(sel, m, pid)}</aside>`;
}
/** 這個人要看閘門與確認文件的專案：已有確認文件的優先，其次他帶的進行中專案。 */
function flPersonProject(who, m) {
  const a = (DB.artifacts || []).find(x => x.kind === 'bonus' && x.seat === who && x.period === m && x.st !== 'voided');
  if (a && P(a.p)) return a.p;
  // 這個人沒有帶專案時沿用原本的閘門：目前專案或第一個已接案的專案（RES-032 A-4）
  return (DB.projects.find(p => p.owner === who && ccStageOf(p) === 'WON') || DB.projects.find(p => p.owner === who) || P(S.proj) || DB.projects.find(p => ccStageOf(p) === 'WON') || DB.projects[0] || {}).id || '';
}
function flArtsFor(who, m) { return (DB.artifacts || []).filter(a => a.kind === 'bonus' && a.seat === who && a.period === m && a.st !== 'voided'); }
function flDocCard(a) {
  const n = a.ext ? (a.ext.fields || []).length : 0;
  const st = a.st === 'confirmed' ? `已確認 v${a.confirmedV}${a.self ? ' · 自核' : ''}` : a.st === 'in_review' ? '審閱中 · 等定稿上傳' : a.st === 'extracted' ? `${n} 欄已抽出 · 待你逐欄確認` : a.st;
  const name = a.file ? a.file.name : a.title;
  return `<button type="button" class="fl-doc" data-fl-doc="${esc(a.id)}" ${bind('click', () => flOpenConfirm(a.id))}>${svg('file', 16)}<span><b>${esc(name)}</b><small>${P(a.p) ? esc(P(a.p).t.split(' · ')[0]) + ' · ' : ''}${a.file ? flMd(a.file.at) + ' 上傳 · ' : ''}${esc(st)}</small></span></button>`;
}
function flConfirmBtn(docs) {
  const a = docs.find(x => x.st === 'extracted');
  if (!a) return '';
  const n = (a.ext.fields || []).length;
  return `<div class="fl-row"><button type="button" class="btn sm pri" data-fl-goconfirm ${bind('click', () => flOpenConfirm(a.id))}>去確認 ${n} 欄</button></div>`;
}
function flOpenConfirm(ref) {
  const a = (DB.artifacts || []).find(x => x.id === ref);
  if (!a) return;
  if (a.kind === 'bonus') { S.fl.hSel = a.seat; S.fl.hM = a.period; S.fl.hSide = 'docs'; S.fl.cf = { ref, ticks: {}, self: false, src: {}, manual: {} }; cfGo('people'); return; }
  S.fl.pSel = a.p; S.fl.pSide = 'insp'; S.fl.cf = { ref, ticks: {}, self: false, src: {}, manual: {} }; S.fl.hSide = 'docs'; S.fl.hSel = (P(a.p) || {}).owner || S.fl.hSel; cfGo('people');
}
function flDocsPanel(sel, m, pid) {
  const who = sel && !sel.sep ? sel.key : '';
  const cf = S.fl.cf && (DB.artifacts || []).find(x => x.id === S.fl.cf.ref);
  if (cf) return flConfirmPanel(cf);
  const docs = who ? flArtsFor(who, m) : [];
  const budgetDocs = (DB.artifacts || []).filter(a => a.kind === 'budget' && a.st !== 'voided' && (!pid || a.p === pid));
  const up = pid ? `<label class="btn sm fl-upl" data-fl-upload>${svg('upload', 12)} 上傳定稿（.docx）<input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden ${bind('change', (event, el) => { const f = el.files && el.files[0]; el.value = ''; if (f) flUpload({ kind: 'bonus', p: pid, seat: who, period: m }, f); })}></label>` : '';
  return `<h4 class="fl-it">${who ? esc(person(who).replace(/<[^>]+>/g, '')) + ' · ' : ''}${Number(m.slice(5))} 月確認文件</h4>
    <div class="fl-is">獎金以確認的獎金單為準；系統數字只是參考</div>
    ${docs.length ? docs.map(flDocCard).join('') + flConfirmBtn(docs) : `<div class="ssot-empty">還沒有 ${Number(m.slice(5))} 月的獎金單。先「產生 ${Number(m.slice(5))} 月獎金單」，在 Word 改好後上傳定稿。</div>`}
    <div class="fl-row">${up}${pid ? `<button type="button" class="btn sm" data-fl-gen2 ${bind('click', () => flGenerate('bonus', pid, who, m, docs[0] ? docs[0].id : ''))}>${svg('download', 12)} 下載 Word</button>` : ''}</div>
    ${budgetDocs.length ? `<h4 class="fl-h4">預算單</h4>${budgetDocs.map(flDocCard).join('')}` : ''}
    ${pid ? `<div class="fl-row"><label class="btn sm fl-upl" data-fl-upload-budget>${svg('upload', 12)} 上傳預算單<input type="file" accept=".docx" hidden ${bind('change', (event, el) => { const f = el.files && el.files[0]; el.value = ''; if (f) flUpload({ kind: 'budget', p: pid, seat: '', period: m }, f); })}></label><button type="button" class="btn sm" ${bind('click', () => flGenerate('budget', pid, '', m, budgetDocs[0] ? budgetDocs[0].id : ''))}>${svg('download', 12)} 預算單 Word</button></div>` : ''}`;
}
/** 逐欄確認：每一欄打勾才可以確認；綁到確認層的欄位可選「文件值／採用試算／人工值（寫原因）」。 */
function flConfirmPanel(a) {
  const cf = S.fl.cf;
  const kind = FL_KINDS[a.kind];
  const fields = (a.ext && a.ext.fields) || [];
  const locked = cfLocked(a.period);
  const canConfirm = (a.st === 'extracted' || a.st === 'partial') && a.ext && a.ext.method !== 'draft';
  const mine = a.file && a.file.by === DB.me;
  const done = flDone(a);
  const sysOf = f => flSysOf(a, f);
  const rowHtml = fx => {
    if (done.has(fx.key)) return `<div class="fl-cf-r on" data-fl-field="${esc(fx.key)}" data-fl-done><label class="fl-cf-h"><input type="checkbox" checked disabled aria-label="${esc(fx.label)} 已確認"><span>${esc(fx.label)}</span><b>${typeof fx.value === 'number' ? nt(fx.value) : esc(String(fx.value == null ? '—' : fx.value))}</b></label><div class="fl-cf-m"><span class="fl-src ok">已確認</span></div></div>`;
    const f = flFactOf(a.kind, fx.key);
    const sys = f ? sysOf(f) : null;
    const how = fx.method === 'sdt' ? '內容控制項讀回' : fx.method === 'ai' ? `AI · p.${fx.page || '?'}` : '草稿';
    const quote = fx.method === 'ai' && fx.quote ? `<q class="fl-quote">${esc(fx.quote)}</q>` : '';
    const src = cf.src[fx.key] || 'doc';
    const diff = f && sys != null && typeof fx.value === 'number' && !flWithin(fx.value, sys, FL_TOL) ? `<span class="fl-diff">試算 ${nt(sys)} · 差 ${flSigned(fx.value - sys)}</span>` : f && sys != null ? `<span class="fl-cmp-s">試算 ${nt(sys)}</span>` : '';
    const choose = f ? `<span class="ssot-seg fl-srcseg" role="radiogroup" aria-label="${esc(fx.label)} 用哪個值">${[['doc', '文件值'], ...(sys != null ? [['sys', '採用試算']] : []), ['manual', '人工值']].map(([k, nm]) => `<button type="button" role="radio" aria-checked="${src === k}" class="${src === k ? 'on' : ''}" data-fl-src="${esc(fx.key)}:${k}" ${bind('click', () => { cf.src[fx.key] = k; render(); })}>${nm}</button>`).join('')}</span>` : '';
    const man = f && src === 'manual' ? `<div class="fl-man"><input type="text" inputmode="numeric" aria-label="${esc(fx.label)} 人工值" placeholder="金額" value="${esc(cf.manual[fx.key]?.value || '')}" ${bind('change', (event, el) => { cf.manual[fx.key] = { ...(cf.manual[fx.key] || {}), value: el.value }; })}><input type="text" aria-label="${esc(fx.label)} 原因" placeholder="原因（必填）" value="${esc(cf.manual[fx.key]?.note || '')}" ${bind('change', (event, el) => { cf.manual[fx.key] = { ...(cf.manual[fx.key] || {}), note: el.value }; })}></div>` : '';
    return `<div class="fl-cf-r${cf.ticks[fx.key] ? ' on' : ''}" data-fl-field="${esc(fx.key)}"><label class="fl-cf-h"><input type="checkbox" ${cf.ticks[fx.key] ? 'checked' : ''} ${canConfirm && !locked ? '' : 'disabled'} aria-label="確認 ${esc(fx.label)}" ${bind('change', (event, el) => { cf.ticks[fx.key] = el.checked; render(); })}><span>${esc(fx.label)}</span><b>${typeof fx.value === 'number' ? nt(fx.value) : esc(String(fx.value == null ? '—' : fx.value))}</b></label>
      <div class="fl-cf-m"><span class="fl-src ${fx.method === 'ai' ? 'ai' : 'sys'}">${esc(how)}</span>${quote}${diff}</div>${canConfirm ? `${choose ? `<div class="fl-cf-c">${choose}</div>` : ''}${man}` : ''}</div>`;
  };
  const ticked = fields.filter(fx => cf.ticks[fx.key] && !done.has(fx.key)).length;
  const left = fields.filter(fx => !done.has(fx.key)).length;
  const status = a.st === 'in_review' ? `審閱中：AI 草稿送來的值（v0），要先在 Word 定稿、上傳後才能確認。` : a.st === 'confirmed' ? `已確認 v${a.confirmedV}${a.self ? '（自核）' : ''}；上傳新版本會再進入待確認，已確認的值不會被自動改掉。` : a.st === 'partial' ? `部分確認：${fields.length - left} / ${fields.length} 欄已確認，其餘欄位確認完才標「已確認」。` : '';
  const history = factHistoryHtml(a);
  return `<div class="fl-cf" data-fl-confirm="${esc(a.id)}"><button type="button" class="link fl-back" ${bind('click', () => { S.fl.cf = null; render(); })}>← 確認文件</button>
    <h4 class="fl-it">${esc(a.file ? a.file.name : a.title)}</h4>
    <div class="fl-is">${esc(a.id)} · ${esc(kind.label)} v${a.v}${a.file ? ' · ' + flMd(a.file.at) + ' 上傳' : ''}${locked ? ' · ' + esc(cfMonthLabel(a.period)) + ' 已結帳，不能確認' : ''}</div>
    ${status ? `<div class="fl-note">${esc(status)}</div>` : ''}
    ${fields.map(rowHtml).join('')}
    ${canConfirm && !locked ? `${mine ? `<label class="fl-self"><input type="checkbox" data-fl-self ${cf.self ? 'checked' : ''} ${bind('change', (event, el) => { cf.self = el.checked; render(); })}> 自核（這份是我上傳的，由我自己確認）</label>` : ''}
      <div class="fl-row"><button type="button" class="btn sm pri" data-fl-doconfirm ${ticked > 0 && (!mine || cf.self) ? '' : 'disabled'} ${bind('click', () => flConfirm(a.id))}>${svg('check', 12)} 確認 ${ticked} 欄</button>
      <span class="fl-cmp-s">${ticked} / ${left} 欄已勾</span></div><div class="fl-note">有「文件值／採用試算／人工值」的欄位確認後寫進確認層；其他欄只核對</div>` : ''}
    <div class="fl-row">${a.st !== 'voided' ? `<button type="button" class="btn sm" ${bind('click', () => flGenerate(a.kind, a.p, a.seat, a.period, a.id, a.item))}>${svg('download', 12)} 下載 Word</button><label class="btn sm fl-upl">${svg('upload', 12)} 上傳新版本<input type="file" accept=".docx" hidden ${bind('change', (event, el) => { const f = el.files && el.files[0]; el.value = ''; if (f) flUpload({ kind: a.kind, p: a.p, seat: a.seat, item: a.item, period: a.period, ref: a.id }, f); })}></label>` : ''}</div>
    ${history}</div>`;
}
/** 確認歷程：被取代的值也列出來（誰、何時、來源、取代）。 */
function factHistoryHtml(a) {
  const keys = FL_KINDS[a.kind].fields.map(([k]) => flFactOf(a.kind, k)).filter(Boolean);
  const list = (DB.facts || []).filter(f => keys.includes(f.f) && f.p === a.p && (f.seat || '') === (a.seat || '') && f.period === a.period).sort((x, y) => String(y.at).localeCompare(String(x.at)));
  if (!list.length) return '';
  return `<h4 class="fl-h4">確認紀錄</h4><div class="fl-hist">${list.map(f => `<div class="fl-hr${f.sup ? ' sup' : ''}"><span>${esc(FL_FACTS[f.f].label)}</span><b>${nt(f.value)}</b><small>${esc(f.label || '')}${f.self ? ' · 自核' : ''} · ${esc(person(f.by || '').replace(/<[^>]+>/g, ''))} ${flMd(f.at)}${f.note ? ' · ' + esc(f.note) : ''}${f.sup ? ' · 已被取代' : ''}</small></div>`).join('')}</div>`;
}
function flConfirm(ref) {
  if (!isOwner()) return deny();
  const a = (DB.artifacts || []).find(x => x.id === ref);
  const cf = S.fl.cf;
  if (!a || !cf || cf.ref !== ref) return;
  if (cfLocked(a.period)) return toast(cfMonthLabel(a.period) + ' 已結帳，不能確認');
  if ((a.st !== 'extracted' && a.st !== 'partial') || !a.ext || a.ext.method === 'draft') return toast('要先上傳定稿、讀回欄位');
  const fields = a.ext.fields || [];
  const done = flDone(a);
  // 部分確認（Owner #64）：勾幾欄確認幾欄；已確認的欄位不再送
  const picked = fields.filter(fx => cf.ticks[fx.key] && !done.has(fx.key));
  if (!picked.length) return toast('先勾要確認的欄位');
  const mine = a.file && a.file.by === DB.me;
  if (mine && !cf.self) return toast('這份是你上傳的：自己確認要勾「自核」');
  const at = new Date().toISOString();
  const facts = [];
  const plain = [];
  for (const fx of picked) {
    const f = flFactOf(a.kind, fx.key);
    if (!f) { plain.push(fx.key); continue; }
    const src = cf.src[fx.key] || 'doc';
    const sys = flSysOf(a, f);
    let value = fx.value, note = '';
    if (src === 'sys') { if (sys == null) return toast(`${fx.label} 沒有系統試算`); value = sys; }
    if (src === 'manual') {
      const raw = cf.manual[fx.key] || {};
      value = Math.round(Number(String(raw.value || '').replace(/[,，\s元]/g, '')));
      note = String(raw.note || '').trim();
      if (!isFinite(value) || value < 0) return toast(`${fx.label} 的人工值要是 0 以上的數字`);
      if (note.length < 2) return toast(`${fx.label} 的人工值要寫原因`);
    }
    if (typeof value !== 'number' || !isFinite(value)) return toast(`${fx.label} 讀到的不是數字：改用人工值並寫原因`);
    facts.push({ id: nid('CF'), f, p: a.p, seat: a.seat || '', item: a.item || '', period: a.period, value: Math.round(value), src: src === 'doc' ? 'artifact' : src === 'sys' ? 'system' : 'manual', label: src === 'doc' ? `${FL_KINDS[a.kind].label} v${a.v}` : src === 'sys' ? '採用系統試算' : '人工', a: a.id, v: a.v, method: src === 'doc' ? fx.method : '', sys, by: DB.me, at, self: mine ? true : !!cf.self, note, sup: '' });
  }
  const before = { st: a.st, confirmedV: a.confirmedV, confirmedBy: a.confirmedBy, confirmedAt: a.confirmedAt, self: a.self, ck: a.ck, confirmReq: a.confirmReq, history: a.history };
  const supd = [];
  const all = fields.every(fx => done.has(fx.key) || picked.includes(fx));
  S.fl.cf = null;
  commit(facts.length ? 'create' : 'update', facts.length ? '確認值' : '確認文件', `${a.title} · 確認 ${picked.length} 欄${mine || cf.self ? ' · 自核' : ''}`, () => {
    facts.forEach(x => {
      (DB.facts || []).filter(o => !o.sup && o.f === x.f && o.p === x.p && (o.seat || '') === x.seat && (o.item || '') === x.item && o.period === x.period).forEach(o => { o.sup = at; supd.push(o); });
      DB.facts.push(x);
    });
    // 不進確認層的欄位：交給伺服器記在文件歷程（confirmReq；伺服器重算部分確認／已確認）
    if (plain.length) a.confirmReq = { v: a.v, keys: plain, self: mine ? true : !!cf.self };
    a.ck = [...done, ...picked.map(fx => fx.key)];
    a.history = [...(a.history || []), { at, by: DB.me, status: all ? 'confirmed' : 'partial', versionSeq: a.v, keys: picked.map(fx => fx.key), note: `確認 ${picked.length} 欄` }];
    Object.assign(a, all ? { st: 'confirmed', confirmedV: a.v, confirmedBy: DB.me, confirmedAt: at } : { st: 'partial' }, { self: a.self || mine || !!cf.self });
    return [facts.length ? `確認層寫入 ${facts.length} 欄：${facts.map(x => FL_FACTS[x.f].label + ' ' + nt(x.value)).join('、')}` : `核對 ${plain.length} 欄（不進確認層）`, all ? '全部欄位確認完：這份文件標「已確認」' : `部分確認：還有 ${fields.length - a.ck.length} 欄`];
  }, () => { DB.facts = DB.facts.filter(x => !facts.includes(x)); supd.forEach(o => { o.sup = ''; }); Object.assign(a, before); });
}
/* ---------- 產生 Word／上傳定稿（伺服器做；預覽模式不打伺服器） ---------- */
function flGenerateFor() {
  const m = flHM();
  const who = S.fl.hSel;
  const pid = flPersonProject(who, m);
  if (!pid) return toast('選一個有帶專案的人，才能產生他的獎金單');
  const docs = flArtsFor(who, m);
  flGenerate('bonus', pid, who, m, docs[0] ? docs[0].id : '');
}
async function flGenerate(kind, p, seat, period, ref, item) {
  if (!isOwner()) return deny();
  if (!OP_LIVE) return toast('預覽模式不產生檔案；資料庫模式會下載系統預設範本（已填好知道的數字）');
  if (FL_KINDS[kind] && FL_KINDS[kind].item && !item) return toast('驗收單要先選里程碑');
  const q = new URLSearchParams({ kind, project: p, period });
  if (seat) q.set('seat', seat);
  if (item) q.set('item', item);
  if (ref) q.set('ref', ref);
  try {
    const res = await fetch('/api/company/operating/artifacts?' + q.toString());
    if (!res.ok) { const j = await res.json().catch(() => ({})); return toast(esc(j.error || '產生失敗')); }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const name = decodeURIComponent((cd.match(/filename\*=UTF-8''([^;]+)/) || [])[1] || 'artifact.docx');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = name; link.rel = 'noopener';
    root.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`已下載 ${esc(name)}`);
  } catch { toast('產生失敗，請重試'); }
}
async function flUpload(t, file) {
  if (!isOwner()) return deny();
  if (!OP_LIVE) return toast('預覽模式不上傳檔案；資料庫模式會讀回欄位');
  if (!/\.docx$/i.test(file.name || '')) return toast('只收 Word 檔（.docx）');
  if (file.size > 2 * 1024 * 1024) return toast('檔案太大（上限 2 MB）');
  if (cfLocked(t.period)) return toast(cfMonthLabel(t.period) + ' 已結帳，不能上傳新版本');
  const fd = new FormData();
  fd.append('file', file);
  fd.append('kind', t.kind); fd.append('project', t.p); fd.append('period', t.period);
  if (t.seat) fd.append('seat', t.seat);
  if (t.item) fd.append('item', t.item);
  if (FL_KINDS[t.kind] && FL_KINDS[t.kind].item && !t.item) return toast('驗收單要先選里程碑');
  if (t.ref) fd.append('ref', t.ref);
  fd.append('clientRef', 'art-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));
  toast('上傳中…');
  try {
    const res = await fetch('/api/company/operating/artifacts', { method: 'POST', body: fd });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return toast(esc(j.error || '上傳失敗'));
    toast(`已讀回 ${(j.fields || []).length} 欄（${j.method === 'sdt' ? '內容控制項' : 'AI，附頁碼與原文'}）`);
    if (typeof opMergeRemote === 'function') await opMergeRemote({ quiet: true });
    S.fl.cf = { ref: j.refCode, ticks: {}, self: false, src: {}, manual: {} };
    S.fl.hSide = 'docs';
    render();
  } catch { toast('上傳失敗，請重試'); }
}

/* 里程碑獎金就地改金額（負責人；達成才計入） */
tcReg('msbonus', {
  nm: '里程碑獎金', ent: '里程碑獎金',
  find: id => ccMilestones().find(x => x.id === id),
  can: m => !!m && isOwner(),
  why: () => '里程碑獎金由負責人設定',
  label: m => m.title,
  save: (m, k, v) => {
    const n = Number(String(v).replace(/[,\s]/g, ''));
    if (!Number.isFinite(n) || n < 0) throw Error('金額須為 0 以上的數字');
    m.bonus = Math.round(n);
    return [m.state === 'done' ? '已達成，立即計入薪資試算' : '達成後才會計入薪資試算'];
  }
});

/* ==================================================================
   F-22 合約與期款
   ================================================================== */
function flTermRows() {
  return (DB.contracts || []).filter(c => P(c.p) && ccVisibleProjects().some(p => p.id === c.p)).flatMap(c => ccTermsOf(c.id).map(t => ({ key: t.id, t, c, p: P(c.p), group: c.id })));
}
function flQuarterEnd() { const m = Number(TODAY.slice(5, 7)), q = Math.ceil(m / 3) * 3; return TODAY.slice(0, 5) + String(q).padStart(2, '0') + '-31'; }
function flTermState(t) {
  const st = ccTermState(t);
  if (st === 'settled') return { tone: 'ok', label: '已收 ' + flMd(t.settledOn) };
  if (st === 'overdue') return { tone: 'danger', label: '逾期 ' + ccOverdue(t) + ' 天' };
  if (st === 'invoiced') return { tone: 'muted', label: '已開票 ' + flMd(t.invoicedOn) };
  return { tone: 'muted', label: '未開票' };
}
function flProjLabel(t, c) {
  if (t.settledOn) return { text: '—', tip: '已收的期款不進推演' };
  if (ccOverdue(t) > 0) return { text: '逾期', tip: '逾期不平移進未來（只進燈號與催款）', od: true };
  const pr = ccProjected(t);
  if (!pr) return { text: '—', tip: '不進推演（內部專案或商機階段機率為 0）' };
  const lag = ccLag(c.p);
  return { text: (pr.land.slice(0, 4) !== TODAY.slice(0, 4) ? '’' + pr.land.slice(2, 4) + ' ' : '') + pr.land.slice(5).replace('-', '–'), tip: `預計 ${t.expectedOn} ＋ ${lag.lag} 天（${lag.house ? `全公司中位數；這個客戶自己的紀錄 ${lag.n} 筆，不到 3 筆` : `這個客戶自己的 ${lag.n} 筆紀錄中位數`}）` };
}
function flContractView() {
  if (!isOwner()) return flBaseCcPane();
  const views = flSeg('kView', [['table', '期款表'], ['board', '看板'], ['time', '時間軸']], '視圖');
  const acts = `<button class="btn sm" type="button" data-fl-newct ${bind('click', () => ccContractForm())}>${svg('plus', 12)} 建立合約</button>` + views;
  const all = flTermRows();
  const open = all.filter(r => !r.t.settledOn), od = all.filter(r => ccOverdue(r.t) > 0);
  const worst = od.reduce((a, r) => Math.max(a, ccOverdue(r.t)), 0);
  const cap = `${(DB.contracts || []).length} 份合約 · ${all.length} 期 · 未收 ${nt(open.reduce((a, r) => a + (r.t.amount || 0), 0))}`;
  const title = od.length ? `期款：${od.length} 期逾期${worst ? ' ' + worst + ' 天' : ''}` : all.length ? '期款：沒有逾期' : '合約與期款';
  if (S.fl.kView === 'board') return flPage('contract-board', flHead(esc(cap), esc(title), acts) + flBaseCcPane(), '');
  if (!all.length) return flPage('contract', flHead('', '合約與期款', acts) + cfEmpty('還沒有合約期款', '合約拆成期款之後，這裡會列出每一期收了沒、哪一期逾期要追。', `<button class="btn pri" type="button" ${bind('click', () => ccContractForm())}>${svg('plus', 12)} 建立合約</button>`), '');
  if (S.fl.kView === 'time') return flPage('contract-time', flHead(esc(cap), esc(title), acts) + flTimeline(all), '');
  const qEnd = flQuarterEnd();
  let rows = S.fl.kF === 'overdue' ? od : S.fl.kF === 'quarter' ? open.filter(r => r.t.expectedOn <= qEnd) : S.fl.kF === 'all' ? all : open;
  if (S.fl.kClient) rows = rows.filter(r => (r.p.client || '') === S.fl.kClient);
  if (!rows.some(r => r.key === S.fl.kSel)) S.fl.kSel = (rows.find(r => ccOverdue(r.t) > 0) || rows[0] || {}).key || '';
  const sel = all.find(r => r.key === S.fl.kSel) || null;
  const clients = [...new Set(all.map(r => r.p.client).filter(Boolean))];
  const filters = ssotFilters({
    id: 'flTerms',
    chips: [['open', '未收', open.length], ['overdue', '逾期', od.length], ['quarter', '本季到期', null], ['all', '全部', null]].map(([k, nm, c]) => ({ label: nm, count: c, on: S.fl.kF === k, onClick: () => { S.fl.kF = k; render(); } })),
    drops: [{ label: '客戶', value: S.fl.kClient, valueLabel: S.fl.kClient, options: [{ v: '', label: '全部' }, ...clients.map(c => ({ v: c, label: c }))], onPick: v => { S.fl.kClient = v; render(); } }]
  });
  const groups = [...new Set(rows.map(r => r.group))].map(cid => { const c = CT(cid); return { k: cid, label: `${P(c.p).t} · ${nt(Number(c.total) || 0)} · 月結 ${c.termsDays || 30} 天` }; });
  const lastOf = new Map(); rows.forEach(r => lastOf.set(r.group, r.key));
  const cell = (r, k, o) => tcCell(Object.assign({ kind: 'ccterm', id: r.t.id, k }, o));
  const table = ssotTable({
    id: 'flTerms', label: '期款表', selected: S.fl.kSel, groups,
    rows: rows.map(r => ({ ...r, title: r.t.label })),
    cols: [
      { k: 'seq', label: '期', type: 'html', w: '44px', get: r => `<span class="fl-num">${r.t.seq}</span>` },
      { k: 'label', label: '條件', type: 'html', get: r => cell(r, 'label', { type: 'text', lb: '收款條件', val: r.t.label }) },
      { k: 'amount', label: '金額', type: 'html', get: r => `<span class="fl-num">${cell(r, 'amount', { type: 'num', lb: '金額', val: r.t.amount, text: nt(r.t.amount) })}</span>` },
      { k: 'exp', label: '預計', type: 'html', get: r => cell(r, 'expectedOn', { type: 'date', lb: '預計收款日', val: r.t.expectedOn, text: r.t.expectedOn ? r.t.expectedOn.slice(5).replace('-', '–') : '' }) },
      { k: 'land', label: '推演到帳', type: 'html', get: r => { const x = flProjLabel(r.t, r.c); return `<span class="fl-land${x.od ? ' od' : ''}" tabindex="0" ${flTip(esc(x.tip))}>${esc(x.text)}</span>`; } },
      { k: 'st', label: '狀態', type: 'status', get: r => flTermState(r.t) }
    ],
    onRow: row => { S.fl.kSel = row.key; render(); },
    after: (row, span) => (lastOf.get(row.group) === row.key ? `<tr class="fl-addr"><td colspan="${span}"><button type="button" class="fx-addbtn" data-fl-addterm="${esc(row.group)}" ${bind('click', () => ccTermForm(row.group))}>${svg('plus', 12)} 新增第 ${ccTermsOf(row.group).length + 1} 期</button></td></tr>` : ''),
    empty: '沒有符合篩選的期款'
  });
  const foot = '<div class="fl-note">條件、金額、預計日期點一格就改（已收的期款鎖定）；狀態由收款紀錄算出</div>';
  return flPage('contract', flHead(esc(cap), esc(title), acts) + filters + table + foot, sel ? flTermInsp(sel) : '');
}
function flTermInsp(r) {
  const t = r.t, c = r.c, p = r.p;
  const seg = flSeg('kSide', [['insp', '檢查器'], ['dun', '催款']], '右側面板');
  const st = flTermState(t);
  const head = `<h4 class="fl-it">${esc(p.t.split(' · ').pop())} 第 ${t.seq} 期 · ${esc(t.label)}</h4><div class="fl-chips"><span class="ssot-st ${st.tone}">${esc(st.label)}</span>${t.invoicedOn && !t.settledOn ? `<span class="ssot-st muted">已開票 ${flMd(t.invoicedOn)}</span>` : ''}</div>`;
  const dun = Array.isArray(t.dunning) ? t.dunning : [];
  const btns = `<div class="fl-row">${t.settledOn ? '' : `<button type="button" class="btn sm pri" data-fl-settle ${bind('click', () => ccSettleForm(t.id))}>${svg('check', 12)} 標記收款</button><button type="button" class="btn sm" data-fl-dunbtn ${bind('click', () => { S.fl.kSide = 'dun'; render(); setTimeout(() => { const el = root.querySelector('[data-fl-dun-input]'); if (el) el.focus(); }, 0); })}>記一次催款</button>`}</div>`;
  if (S.fl.kSide === 'dun') {
    return `<aside class="ssot-insp fb-insp fl-insp" aria-label="催款" data-fl-insp="${esc(t.id)}">${seg}${head}
      <div class="fl-hist">${dun.length ? dun.slice().reverse().map(d => `<div class="fl-hr"><span>${esc(person(d.by || '').replace(/<[^>]+>/g, ''))}</span><small>${flMd(d.at)}</small><p>${esc(d.text)}</p></div>`).join('') : '<div class="ssot-empty">還沒有催款紀錄</div>'}</div>
      ${t.settledOn ? '' : `<textarea class="fl-dun" data-fl-dun-input rows="3" placeholder="這次怎麼聯絡、對方怎麼說（只新增，不能改）" aria-label="催款內容" ${bind('input', (event, el) => { if (!event.isComposing) S.fl.dun = el.value; })} ${bind('compositionend', (event, el) => { S.fl.dun = el.value; })}>${esc(S.fl.dun || '')}</textarea>
      <div class="fl-row"><button type="button" class="btn sm pri" data-fl-dunsave ${bind('click', () => flDun(t.id))}>記一次催款</button></div>`}</aside>`;
  }
  const c3 = c ? ccTermsOf(c.id).length : 0;
  const lag = ccLag(c.p);
  const pct = Number(c.total) ? Math.round((t.amount || 0) / Number(c.total) * 100) : t.pct;
  const notes = (typeof ssotNotesOf === 'function' ? ssotNotesOf(p.id) : []).slice(-2);
  const recent = [...dun.map(d => ({ who: d.by, at: d.at, text: d.text, ai: false })), ...notes.map(n => ({ who: n.w, at: n.day || '', text: n.x, ai: !!n.aiNote }))].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 3);
  return `<aside class="ssot-insp fb-insp fl-insp" aria-label="檢查器" data-fl-insp="${esc(t.id)}">${seg}${head}
    <dl class="fl-kv"><dt>金額</dt><dd>${nt(t.amount || 0)}${pct ? `（占 ${pct}%）` : ''}</dd><dt>預計</dt><dd>${esc(t.expectedOn || '—')}</dd>
    <dt>客戶習慣</dt><dd>${lag.house ? `全公司中位數晚 ${lag.lag} 天（自己的紀錄 ${lag.n} 筆，不到 3 筆）` : `中位數晚 ${lag.lag} 天（自己的 ${lag.n} 次紀錄）`}</dd>
    <dt>合約條文</dt><dd>${esc(c.clause || '—')}${c.termsDays ? ` · 月結 ${c.termsDays} 天` : ''}</dd><dt>期數</dt><dd>${t.seq} / ${c3}</dd></dl>
    <h4 class="fl-h4">最近往來</h4>${recent.length ? `<div class="fl-hist">${recent.map(x => `<div class="fl-hr">${x.ai ? `<span class="fl-src ai">${svg('sparkles', 11)} AI 備註</span>` : `<span>${esc(person(x.who || '').replace(/<[^>]+>/g, ''))}</span>`}<small>${flMd(x.at)}</small><p>${esc(x.text)}</p></div>`).join('')}</div>` : '<div class="ssot-empty">還沒有往來紀錄</div>'}
    ${btns}</aside>`;
}
function flDun(tid) {
  if (!isOwner()) return deny();
  const t = (DB.terms || []).find(x => x.id === tid);
  const text = String(S.fl.dun || '').trim().slice(0, 200);
  if (!t) return;
  if (t.settledOn) return toast('已收的期款不用催款');
  if (text.length < 2) return toast('寫一下這次怎麼聯絡、對方怎麼說');
  const entry = { at: new Date().toISOString(), by: DB.me, text };
  const before = Array.isArray(t.dunning) ? t.dunning.slice() : [];
  S.fl.dun = '';
  commit('update', '期款催款', `第 ${t.seq} 期 ${t.label}`, () => { t.dunning = [...before, entry]; return ['催款紀錄只新增，不能改', '逾期仍在燈號與獎金閘門①']; }, () => { t.dunning = before; });
}
function flTimeline(all) {
  const by = {};
  all.forEach(r => { const pr = !r.t.settledOn && ccOverdue(r.t) <= 0 ? ccProjected(r.t) : null; const d = r.t.settledOn || (pr ? pr.land : r.t.expectedOn) || ''; const m = d.slice(0, 7); (by[m] = by[m] || []).push({ ...r, d, pr }); });
  const months = Object.keys(by).filter(Boolean).sort();
  return `<div class="fl-time" data-fl-time>${months.map(m => `<section><h4>${esc(cfMonthLabel(m))} <small>${nt(by[m].reduce((a, r) => a + (r.t.amount || 0), 0))}</small></h4>${by[m].sort((a, b) => a.d.localeCompare(b.d)).map(r => { const s = flTermState(r.t); return `<button type="button" class="fl-ti ${s.tone}" ${bind('click', () => { S.fl.kSel = r.key; S.fl.kView = 'table'; S.fl.kF = 'all'; render(); })}><span class="d">${esc(flMd(r.d))}</span><span class="t">${esc(r.p.t.split(' · ').pop())} 第 ${r.t.seq} 期 · ${esc(r.t.label)}</span><b>${nt(r.t.amount || 0)}</b><span class="ssot-st ${s.tone}">${esc(s.label)}</span></button>`; }).join('')}</section>`).join('')}</div>`;
}

/* ---------- 樹：合約與期款的逾期數（!1） ---------- */
{
  const g = CF_NAV.find(x => x.id === 'insight');
  const it = g && g.items.find(x => x.k === 'contract');
  if (it) { it.n = () => (isOwner() ? ccOverdueTerms().length : 0); it.warn = true; }
}

/* ---------- 路由：洞察四頁換成新版 ----------
   不包 VIEWS.money：外層（finance-books 的左樹外殼、成員的交易可見性收斂）照舊，只換掉四個頁面函式。 */
const flBaseCcPane = ccPane;
cfCompanyView = flCompanyView;
cfProjectView = flProjectView;
ccPeoplePane = flPeopleView;
ccPane = flContractView;
