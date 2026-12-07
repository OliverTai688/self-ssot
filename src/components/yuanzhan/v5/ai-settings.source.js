/* ==================================================================
   AI › 分享前確認／用量與預算／模型與連線／所有對話／月結對話（新版介面 A-09～A-13，PLN-077 第 20 輪）

   A-09  分享前確認：標題列「分享」浮層。私人資料 N 項（鎖頭）、金流資料 N 項（紅色）、
         「分享前把金流數字從答案裡遮掉」預設勾；研究訪談一律不出現；金流對話不出現分享、改一行「金流對話不能分享」。
   A-10  設定 › 用量與預算：指標列、席位表（hover 最常用的對話：只給自己的或已分享的標題）、訪談 AI 另計、
         額度設定（每月上限、負責人保留：點值出浮層就地改，只有負責人；送出前預留、提醒唯讀）。
   A-11  設定 › 模型與連線：供應者表（登入方式、最後檢查只給負責人）、模型表（新對話預設只有負責人能換）；
         A-11-b 標題列模型膠囊浮層（目前模型反白、沒接上的灰掉並寫原因；非建立者唯讀、回答中不能換）。
   A-12  聊天 › 所有對話：篩選、搜尋、列 hover 動作（只有建立者）、勾選後底部批次列（釘選、封存、移到工作、刪除；Esc 取消）。
   A-13  月結對話（金流助理）：紅色說明列、「到金流繼續」、月結清單唯讀副本、輸入框停用（點一下開新的金流助理對話）。

   伺服器：/api/company/operating/ai/{usage,settings,sessions,sessions/batch,sessions/:id/share}。
   權限都在伺服器（負責人才改得到額度與預設、建立者才動得了對話、成員讀共享對話時金流數字一律遮）；畫面只是不顯示按不到的動作。
   樣板事件一律 bind()；顏色只用 token；圖示走 svg()。
   ================================================================== */

const AS = {
  /** 用量頁右上：本月｜近 6 個月 */
  period: 'month',
  /** 額度設定的就地浮層：{ key, value, busy, err } */
  pop: null,
  /** 所有對話（A-12） */
  f: 'all', q: '', mode: '', agent: '', view: 'table', picked: new Set(), menu: '', confirmDel: false, renaming: '',
  /** 標題列模型浮層（A-11-b） */
  modelPop: false,
  busy: ''
};

function asUsd(v) { const n = Number(v) || 0; return 'US$' + (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, ''); }
function asUsd2(v) { return 'US$' + (Number(v) || 0).toFixed(2); }
function asMonthLabel(m) { const [y, mm] = String(m || '').split('-'); return y && mm ? `${y} 年 ${Number(mm)} 月` : ''; }
const AS_AGENT = { journal: ['日誌', 'info'], project: ['專案', 'ok'], cashflow: ['金流', 'danger'] };
function asAgentName(a) { return ({ journal: '日誌助理', project: '專案助理', cashflow: '金流助理' })[a || 'journal'] || '日誌助理'; }
function asBar(pct, hot) { return `<div class="as-bar${hot ? ' hot' : ''}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>`; }

/* ---------- 版面路由：在 ai-work 的 awView 之前接三個新頁 ---------- */

const asBaseView = awView;
awView = function () {
  if (OP_LIVE && (AW.page === 'all' || AW.page === 'models' || AW.page === 'usage')) {
    if (JA.sessions === null) jaLoadSessions();
    if (!JA.usage && !AS.usageAsked) { AS.usageAsked = true; jaLoadUsage(); }
    const body = AW.page === 'all' ? asAllPage() : AW.page === 'models' ? asModelsPage() : asUsagePage();
    return `<div class="ja aw aw-p2 ${JA.drawer ? 'drawer' : ''}">${awTree()}<section class="ja-main aw-main">${body}</section></div>`;
  }
  return asBaseView();
};

/* 用量讀到之後：這幾頁與標題列的模型膠囊都要重畫（原本只補 #jaModelSlot 的原生選單）。 */
const asBaseLoadUsage = jaLoadUsage;
jaLoadUsage = async function () {
  await asBaseLoadUsage();
  if (typeof jaOnPage === 'function' && jaOnPage() && typeof AW !== 'undefined') render();
};

/* Esc：關浮層、取消勾選（A-12 ③）。 */
/* 掛在 document 的 capture：重畫後焦點常掉到 body，掛在 shadow root 上會收不到（畫面驗證第 20 輪）。
   只處理「事件在這個工作台裡」或「焦點不在任何地方（body）」的 Esc；焦點在頁面其他地方的輸入框不攔。 */
function asEscHere(e) {
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  if (path.includes(root)) return true;
  const t = path[0] || e.target;
  return !t || t === doc || t === doc.body || t === doc.documentElement;
}
doc.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.isComposing || !jaOnPage() || !asEscHere(e)) return;
  let hit = true;
  if (AS.pop) AS.pop = null;
  else if (AS.modelPop) AS.modelPop = false;
  else if (JA.share) JA.share = null;
  else if (AW.page === 'all' && (AS.picked.size || AS.menu || AS.confirmDel)) { AS.picked.clear(); AS.menu = ''; AS.confirmDel = false; }
  else hit = false;
  if (!hit) return;
  e.stopPropagation();
  render();
}, { capture: true, signal: controller.signal });

/* ==================================================================
   A-09 分享前確認
   ================================================================== */

/** 這個引用出現在哪一則答案（hover 用）。 */
function asCiteWhere(cite) {
  const msgs = (JA.active && JA.msgs[JA.active]) || [];
  let n = 0;
  for (const m of msgs) {
    if (m.role !== 'assistant') continue;
    n++;
    if ((m.sentRefs || []).some(r => r.cite === cite) || (m.citations || []).some(c => c.cite === cite)) return `出現在第 ${n} 則答案`;
  }
  if (msgs.some(m => (m.pins || []).some(p => (p.ty === 'line' ? 'line:' + p.rid : p.ty + ':' + p.rid) === cite))) return '你在提問時釘選的';
  if (String(cite).startsWith('memory:')) return '答案用過的記憶';
  return '這個對話讀過的資料';
}

jaShareOpen = async function () {
  const s = jaSession(JA.active);
  if (!s || !s.isOwner || s.unshareable) return;
  AS.modelPop = false;
  JA.share = { sid: s.id, loading: true, items: [], finance: [], mask: true, err: '' };
  render();
  try {
    const data = await jaFetch(JA_API + '/' + encodeURIComponent(s.id) + '/share');
    JA.share = { sid: s.id, loading: false, items: data.privateItems || [], finance: data.financeItems || [], mask: data.maskFinance !== false, err: '' };
  } catch (e) { JA.share = { sid: s.id, loading: false, items: [], finance: [], mask: true, err: e.message }; }
  render();
};
jaShareSet = async function (on) {
  const s = jaSession(JA.active);
  if (!s) return;
  const sh = JA.share || {};
  if (AS.busy === 'share') return;
  AS.busy = 'share';
  try {
    const { session } = await jaFetch(JA_API + '/' + encodeURIComponent(s.id) + '/share', { method: 'POST', body: JSON.stringify({ shared: on, confirm: true, maskFinance: sh.mask !== false }) });
    jaPatchSession(session);
    JA.share = null;
    toast(on ? '已分享給公司：同事可以讀，也可以接著問' : '已取消分享');
  } catch (e) { toast(esc(e.message)); }
  AS.busy = '';
  render();
};
jaSharePanel = function (s) {
  const sh = JA.share;
  if (!s || !sh || sh.sid !== s.id) return '';
  const close = `<button type="button" class="aw-link" data-as-share-cancel ${bind('click', () => { JA.share = null; render(); })}>${s.shared ? '關閉' : '取消'}</button>`;
  let body;
  if (sh.loading) body = '<div class="ja-empty-l">檢查這個對話用過的資料…</div>';
  else if (sh.err) body = `<div class="sg-warn">${esc(sh.err)}</div><div class="as-share-a">${close}</div>`;
  else if (s.shared) {
    body = `<div class="as-share-d">同事可以讀、可以接著問；取消分享後他們就看不到了。${s.maskFinance === false ? '分享時沒有遮金流數字（成員讀的時候仍一律遮掉）。' : '答案裡的金流數字已經遮掉。'}</div>
      <div class="as-share-a"><span class="sp"></span>${close}<button type="button" class="btn sm" data-as-unshare ${bind('click', () => jaShareSet(false))}>取消分享</button></div>`;
  } else {
    const item = (x, fin) => `<li class="${fin ? 'fin' : ''}" ${awTip(`<div class="aw-tip-h">${esc(x.label)}</div><div>${esc(asCiteWhere(x.cite))}</div>`)}>${svg(fin ? 'receipt' : 'lock', 12)}<span>${esc(x.label)}</span></li>`;
    const priv = sh.items.length ? `<div class="as-share-g"><b>私人資料 · ${sh.items.length} 項</b><ul>${sh.items.slice(0, 30).map(x => item(x, false)).join('')}</ul></div>` : '';
    const fin = sh.finance.length ? `<div class="as-share-g fin" data-as-fin><b>金流資料 · ${sh.finance.length} 項</b><ul>${sh.finance.slice(0, 30).map(x => item(x, true)).join('')}</ul></div>` : '';
    const sample = '<div class="aw-tip-h">遮掉之後的樣子</div><div>交易 · 柏翰簽約款 ▇▇ 元（11/20）</div><div class="aw-dim aw-tip-f">日期、百分比與代號不動；只遮像金額的數字</div>';
    const mask = `<label class="as-share-m" ${awTip(sample)}><input type="checkbox" data-as-mask ${sh.mask !== false ? 'checked' : ''} ${bind('change', (event, element) => { JA.share.mask = !!element.checked; })}> 分享前把金流數字從答案裡遮掉</label>`;
    const none = !sh.items.length && !sh.finance.length ? '<div class="as-share-d">這個對話沒有用到你的私人資料或金流資料。</div>' : '<div class="as-share-d">下面是同事原本看不到、可能已經出現在答案裡的資料：</div>';
    body = `<div class="as-share-d">同事看得到、可以接著問；之後的新提問只用公司看得到的資料。</div>${none}${priv}${fin}${mask}
      <div class="as-share-a"><span class="aw-dim">研究訪談的內容一律不會出現</span><span class="sp"></span>${close}<button type="button" class="btn sm pri" data-as-share-ok ${AS.busy === 'share' ? 'disabled' : ''} ${bind('click', () => jaShareSet(true))}>${sh.items.length || sh.finance.length ? '我確認，分享' : '分享'}</button></div>`;
  }
  // 錨點是一個 0 高的區塊、緊接在標題列下面：浮層跟著標題列換行後的高度走，不會蓋住標題列的按鈕
  return `<div class="as-share-anchor"><div class="as-share" role="dialog" aria-label="${s.shared ? '這個對話已分享給公司' : '分享給公司'}"><div class="as-share-h">${s.shared ? '這個對話已分享給公司' : '分享給公司'}</div>${body}</div></div>`;
};

/** 標題列的分享入口：建立者才有；金流對話改成一行說明（A-09／A-13）。 */
function asShareEntry(s, msgs) {
  if (!s || !s.isOwner) return '';
  if (s.unshareable) return `<span class="as-noshare" data-as-noshare>${svg('lock', 11)} 金流對話不能分享</span>`;
  if (!msgs.length) return '';
  return `<button type="button" class="btn sm as-share-btn" data-as-share ${bind('click', () => (JA.share ? (JA.share = null, render()) : jaShareOpen()))}>${svg('users', 12)} ${s.shared ? '共享中' : '分享'}</button>`;
}

/* ==================================================================
   A-11-b 標題列模型膠囊
   ================================================================== */

function asModelShort(label) { return String(label || '').replace(/^Claude\s+/, ''); }
function asModelCapsule(s) {
  const u = JA.usage;
  if (!u) return '';
  const models = u.allModels || (u.models || []).map(m => Object.assign({ connected: true }, m));
  if (!(u.models || []).length) return '<span class="chip c-w ja-model-x" title="伺服器還沒接上 Claude（金鑰或身份聯合）或 OpenAI">示範模式</span>';
  const cur = s ? s.model : (JA.pickModel || u.defaultModel);
  const info = models.find(m => m.id === cur);
  const label = (s && s.modelLabel) || (info && info.label) || cur;
  if (!s || !s.isOwner) return `<span class="as-cap ro" data-as-cap title="建立者選的模型">${svg('sparkles', 12)} ${esc(asModelShort(label))}</span>`;
  const pop = AS.modelPop ? `<div class="as-mpop" role="listbox" aria-label="這個對話用的模型">
      <div class="as-mpop-h">這個對話用的模型（換了從下一則開始）</div>
      ${models.map(m => {
        const note = m.id === u.defaultModel ? '預設 · ' + (m.provider === 'anthropic' && /sonnet/i.test(m.id) ? '一般工作' : m.note) : (/opus/i.test(m.id) ? '深入 · 長文件' : /haiku/i.test(m.id) ? '快、省' : m.note);
        const dis = !m.connected;
        return `<button type="button" role="option" aria-selected="${m.id === cur}" class="${m.id === cur ? 'on' : ''}" data-as-model="${esc(m.id)}" ${dis ? 'disabled' : ''} ${bind('click', () => { AS.modelPop = false; if (m.id !== cur) jaSetModel(m.id); else render(); })}><span>${esc(m.label)}${dis ? '（沒有接上）' : ''}</span><em>${esc(dis ? '負責人接上後才能選' : note)}</em></button>`;
      }).join('')}
      ${cur && !info ? `<div class="as-mpop-x">${esc(label)}（沒有接上）：請換一個模型</div>` : ''}
    </div>` : '';
  return `<span class="as-capwrap"><button type="button" class="as-cap" data-as-cap aria-haspopup="listbox" aria-expanded="${AS.modelPop}" ${JA.live ? 'disabled title="回答中不能換模型"' : 'title="這個對話用的模型，換了從下一則開始"'} ${bind('click', () => { AS.modelPop = !AS.modelPop; JA.share = null; render(); })}>${svg('sparkles', 12)} ${esc(asModelShort(label))}${info ? '' : '（沒有接上）'}</button>${pop}</span>`;
}

/* ==================================================================
   A-10 用量與預算
   ================================================================== */

function asPopOpen(key, value) { AS.pop = { key, value: String(value), busy: false, err: '' }; render(); setTimeout(() => { const el = root.querySelector('[data-as-pop-in]'); if (el) { const pop = el.closest('.as-pop'); if (pop && pop.scrollIntoView) pop.scrollIntoView({ block: 'nearest' }); el.focus({ preventScroll: true }); el.select(); } }, 0); }
async function asPopSave() {
  const p = AS.pop;
  if (!p || p.busy) return;
  const n = Number(String(p.value).replace(/[,\s$]|US/gi, ''));
  if (!isFinite(n) || n < 0) { p.err = '請輸入金額'; return render(); }
  p.busy = true; render();
  try {
    JA.usage = await awFetch(AW_API + '/settings', { method: 'PATCH', body: JSON.stringify(p.key === 'cap' ? { capUsd: n } : { ownerReserveUsd: n }) });
    AS.pop = null;
    toast(p.key === 'cap' ? '每月上限改成 ' + asUsd(n) + '，下一則起生效' : '負責人保留改成 ' + asUsd(n));
  } catch (e) { if (AS.pop) { AS.pop.busy = false; AS.pop.err = e.message; } }
  render();
}
function asPopHtml(key, title) {
  const p = AS.pop;
  if (!p || p.key !== key) return '';
  return `<div class="as-pop" data-as-pop="${key}" role="dialog" aria-label="${esc(title)}"><div class="as-pop-h">${esc(title)}</div>
    <div class="as-pop-r"><label class="as-pop-in"><span>US$</span><input type="text" inputmode="decimal" data-as-pop-in value="${esc(p.value)}" aria-label="${esc(title)}" ${bind('input', (event, element) => { if (AS.pop) AS.pop.value = element.value; })} ${bind('keydown', (event) => { if (event.isComposing) return; if (event.key === 'Enter') { event.preventDefault(); asPopSave(); } if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); AS.pop = null; render(); } })}></label>
    <button type="button" class="btn sm pri" data-as-pop-save ${p.busy ? 'disabled' : ''} ${bind('click', () => asPopSave())}>${p.busy ? '存檔中…' : '存檔'}</button></div>
    ${p.err ? `<div class="sg-warn">${esc(p.err)}</div>` : ''}</div>`;
}

function asSeatTip(x) {
  const top = x.top || [];
  if (!top.length) return '<div class="aw-tip-h">本月還沒有對話</div>';
  return `<div class="aw-tip-h">${esc(person(x.seat) || x.seat)} 最常用的對話</div>${top.map(t => `<div class="as-tip-r"><span>${t.title ? esc(t.title) : `<span class="aw-dim">${t.mode === 'work' ? '一個工作對話' : '一個聊天'}（沒分享）</span>`}</span><em>${t.n} 則</em></div>`).join('')}<div class="aw-dim aw-tip-f">只列你自己的或已分享的標題；其他只給模式與則數</div>`;
}

function asUsagePage() {
  const u = JA.usage;
  const owner = !!(u && u.ownerReserveUsd != null);
  const seg = owner ? awSeg([['month', '本月'], ['6m', '近 6 個月']], AS.period, k => { AS.period = k; render(); }, '期間') : '';
  const top = awTop(['AI', '設定', '用量與預算'], seg);
  if (!u) return `${top}<div class="aw-pad"><div class="ja-empty-l">讀取中…</div></div>`;
  const pct = u.capUsd ? Math.round(u.spentUsd / u.capUsd * 100) : 0;
  const teamPct = u.teamCapUsd ? Math.round(u.teamSpentUsd / u.teamCapUsd * 100) : 0;
  const hist = u.history || [];
  const prev3 = hist.slice(-4, -1).reverse();
  const lastTip = prev3.length ? `<div class="aw-tip-h">前三個月</div>${prev3.map(h => `<div class="as-tip-r"><span>${esc(asMonthLabel(h.month))}</span><em>${esc(asUsd2(h.usd))}</em></div>`).join('')}` : '';
  const metric = (label, value, bar, extra) => `<div class="as-m"><span class="as-ml">${esc(label)}</span><b ${extra || ''}>${value}</b>${bar || ''}</div>`;
  const metrics = `<div class="as-ms" data-as-metrics>
    ${metric('全公司本月', `${esc(asUsd2(u.spentUsd))} / ${esc(asUsd(u.capUsd))}`, asBar(pct, pct >= 90 || !!u.blocked))}
    ${metric('同事那一份', `${esc(asUsd2(u.teamSpentUsd))} / ${esc(asUsd(u.teamCapUsd))}`, asBar(teamPct, teamPct >= 90))}
    ${owner ? metric('負責人保留', `${esc(asUsd(u.ownerReserveUsd))}（同事用不到）`) + metric('上個月', esc(asUsd2(u.lastMonthUsd)), '', lastTip ? awTip(lastTip) + ' tabindex="0"' : '') : metric('你本月', `${esc(asUsd2(u.mineUsd))}（${Number(u.mineAnswers) || 0} 則）`)}
  </div>`;
  const blocked = u.blocked ? `<div class="sg-warn as-blocked">${svg('warn', 12)} ${esc(u.blocked)}</div>` : '';
  let table = '';
  if (owner && AS.period === '6m') {
    const max = Math.max(1, ...hist.map(h => h.usd));
    table = `<div class="as-tbl-wrap"><table class="ssot-tbl as-tbl" data-as-months><thead><tr><th>月份</th><th class="as-num">全公司</th><th>相對上限</th></tr></thead><tbody>${hist.slice().reverse().map(h => `<tr><td>${esc(asMonthLabel(h.month))}</td><td class="as-num">${esc(asUsd2(h.usd))}</td><td>${asBar(Math.round(h.usd / Math.max(u.capUsd || max, 0.01) * 100), h.usd >= (u.capUsd || Infinity) * 0.9)}</td></tr>`).join('')}</tbody></table></div>`;
  } else if (owner) {
    const seats = (u.bySeat || []).slice().sort((a, b) => b.usd - a.usd);
    const tags = x => (x.agents || []).map(a => AS_AGENT[a] || AS_AGENT.journal).map(([l, t]) => `<span class="ssot-tag ${t}">${esc(l)}</span>`).join('');
    const rows = seats.map(x => `<tr class="as-seat" data-as-seat="${esc(x.seat)}" tabindex="0" ${awTip(asSeatTip(x))}><td>${awWho(x.seat)}</td><td class="as-num">${esc(asUsd2(x.usd))}</td><td class="as-num">${Number(x.answers) || 0}</td><td class="as-num" data-col="avg">${esc(asUsd2(x.avgUsd))}</td><td class="as-tags" data-col="tags">${tags(x) || '<span class="aw-dim">—</span>'}</td><td class="as-num">${esc(asUsd2(x.lastMonthUsd))}</td></tr>`).join('');
    const iv = `<tr class="as-iv" data-as-interview ${awTip('<div class="aw-tip-h">訪談 AI（外部）</div><div>問答花的是訪談 AI 自己的額度（RES-042 Q6），不算進上面的金額；這裡只記本月全公司的次數。研究訪談一律不開放。</div>')}><td>${svg('message', 13)} 訪談 AI（外部）</td><td class="as-num aw-dim">另計</td><td class="as-num">${Number(u.interviewAsks) || 0} 問</td><td class="as-num aw-dim" data-col="avg">—</td><td class="aw-dim" data-col="tags">讀取 ${Number(u.interviewReads) || 0} 次</td><td class="as-num aw-dim">另計</td></tr>`;
    table = `<div class="as-tbl-wrap"><table class="ssot-tbl as-tbl" data-as-seats><thead><tr><th>席位</th><th class="as-num">本月</th><th class="as-num">則</th><th class="as-num" data-col="avg">每則平均</th><th data-col="tags">用到的預設</th><th class="as-num">上個月</th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="aw-dim">本月還沒有人用</td></tr>'}${iv}</tbody></table></div>`;
  }
  const near = u.nearCap ? `<div class="sg-warn as-near" data-as-near>${svg('warn', 12)} 這個月和上個月都超過上限的 ${Math.round((u.warnRatio || 0.8) * 100)}%：考慮調高上限，或把常用的對話換成 Haiku</div>` : '';
  const setting = (key, label, value, note, editable) => `<tr class="as-set${AS.pop && AS.pop.key === key ? ' on' : ''}" data-as-set="${key}"><td>${esc(label)}</td><td class="as-setv">${editable ? `<button type="button" class="as-val" data-as-edit="${key}" ${bind('click', () => (AS.pop && AS.pop.key === key ? (AS.pop = null, render()) : asPopOpen(key, key === 'cap' ? u.capUsd : u.ownerReserveUsd)))}>${value}</button>` : `<b>${value}</b>`}${asPopHtml(key, key === 'cap' ? '改每月上限' : '改負責人保留')}</td><td class="aw-dim">${note}</td></tr>`;
  const settings = owner ? `<div class="as-sh">額度設定${u.budgetSource === 'env' ? '<span class="aw-dim">（目前沿用部署時的設定；改了就存進組織設定）</span>' : ''}</div>
    <div class="as-tbl-plain"><table class="ssot-tbl as-tbl as-sets" data-as-settings><thead><tr><th>項目</th><th>值</th><th>說明</th></tr></thead><tbody>
      ${setting('cap', '每月上限', esc(asUsd(u.capUsd)), '到了全公司都停，等下個月 1 號（台灣時間）', true)}
      ${setting('reserve', '負責人保留', esc(asUsd(u.ownerReserveUsd)), `同事那一份＝上限 − 保留 = ${esc(asUsd(u.teamCapUsd))}`, true)}
      ${setting('headroom', '送出前預留', esc(asUsd2(u.headroomUsd != null ? u.headroomUsd : 0.5)), '一則的費用做完才知道，離上限還剩這麼多就先停、做完再結算', false)}
      ${setting('warn', '提醒', `兩個月都超過 ${Math.round((u.warnRatio || 0.8) * 100)}%`, '只提醒負責人：調高上限或常用對話改 Haiku', false)}
    </tbody></table></div>` : `<div class="aw-lock as-foot">${svg('lock', 12)} 上限與保留由負責人設定；你用的是同事那一份。</div>`;
  return `${top}<div class="aw-pad as-page" data-as-usage>
    <div class="aw-ph"><button type="button" class="btn sm ja-mob" aria-label="對話清單" onclick="jaToggleDrawer()">${svg('list', 12)}</button><div><div class="aw-dim">${esc(asMonthLabel(u.month))} · 台灣時間</div><h2>公司 AI 用量 ${esc(asUsd2(u.spentUsd))} / ${esc(asUsd(u.capUsd))}</h2></div></div>
    ${metrics}${blocked}${near}${table}${settings}
  </div>`;
}

/* ==================================================================
   A-11 模型與連線
   ================================================================== */

async function asSetDefault(id) {
  if (AS.busy) return;
  AS.busy = 'default'; render();
  try { JA.usage = await awFetch(AW_API + '/settings', { method: 'PATCH', body: JSON.stringify({ defaultModel: id }) }); toast('新對話改用 ' + esc(((JA.usage.allModels || []).find(m => m.id === id) || {}).label || id) + '；舊對話不變'); }
  catch (e) { toast(esc(e.message)); }
  AS.busy = ''; render();
}
function asModelsPage() {
  const u = JA.usage;
  const top = awTop(['AI', '設定', '模型與連線'], awSeg([['table', '表格']], 'table', () => {}, '檢視'));
  if (!u) return `${top}<div class="aw-pad"><div class="ja-empty-l">讀取中…</div></div>`;
  const owner = isOwner();
  const checks = Object.fromEntries((u.providerChecks || []).map(c => [c.id, c]));
  const connected = new Set((u.providers || []).map(p => p.id));
  const prov = [['anthropic', 'Claude（Anthropic）'], ['openai', 'OpenAI']].map(([id, label]) => {
    const on = connected.has(id);
    const auth = id === 'anthropic' ? (on ? (u.claudeAuth || '') + (/身份聯合|OIDC/.test(u.claudeAuth || '') ? '，伺服器不放金鑰' : '') : '正式站沒有設定 Claude 的登入方式') : (on ? 'API 金鑰' : '正式站沒有設定金鑰，選單不出現');
    const c = checks[id];
    const last = c && c.lastOkAt ? `${awMd(c.lastOkAt)} 回答成功` : '—';
    return `<tr data-as-provider="${id}" ${owner && c ? awTip(`<div class="aw-tip-h">最後一次驗證</div><div>${c.lastOkAt ? esc(new Date(c.lastOkAt).toLocaleString('zh-TW', { hour12: false })) + ' 有一則回答成功' : '還沒有成功的回答'}</div>`) : ''}><td><b>${esc(label)}</b></td><td><span class="ssot-tag ${on ? 'ok' : 'muted'}">${on ? '已接上' : '沒有接上'}</span></td>${owner ? `<td>${esc(auth)}</td><td class="aw-dim">${esc(last)}</td>` : ''}</tr>`;
  }).join('');
  const counts = {};
  (JA.sessions || []).forEach(s => { counts[s.model] = (counts[s.model] || 0) + 1; });
  const fit = m => /sonnet/i.test(m.id) ? '一般工作、日誌、專案' : /opus/i.test(m.id) ? '月結、長文件、文件生成' : /haiku/i.test(m.id) ? '簡單查詢、額度吃緊時' : m.connected ? m.note : '接上後才能選';
  const tag = m => m.id === u.defaultModel ? '<span class="ssot-tag pri">預設</span>' : /opus/i.test(m.id) ? '<span class="ssot-tag info">深入</span>' : /haiku/i.test(m.id) ? '<span class="ssot-tag ok">快、省</span>' : !m.connected ? '<span class="ssot-tag muted">沒有接上</span>' : '';
  const models = (u.allModels || []).map(m => {
    const isDef = m.id === u.defaultModel;
    const def = isDef ? `<span class="as-def" data-as-default="${esc(m.id)}">${svg('check', 13)} 新對話預設</span>`
      : owner && m.connected ? `<button type="button" class="aw-link as-setdef" data-as-setdef="${esc(m.id)}" ${AS.busy ? 'disabled' : ''} ${bind('click', () => asSetDefault(m.id))}>設成新對話預設</button>` : '<span class="aw-dim">—</span>';
    const n = counts[m.id] || 0;
    return `<tr class="${m.connected ? '' : 'as-off'}" data-as-modelrow="${esc(m.id)}" ${n ? awTip(`<div class="aw-tip-h">使用中的對話</div>${(JA.sessions || []).filter(s => s.model === m.id).slice(0, 5).map(s => `<div>${esc(s.title)}</div>`).join('')}<div class="aw-dim aw-tip-f">只列你看得到的對話</div>`) : ''}><td><b>${esc(m.label)}</b> ${tag(m)}</td><td>${esc(fit(m))}</td><td class="as-num">${m.connected ? n + ' 個對話' : '—'}</td><td>${def}</td></tr>`;
  }).join('');
  const demo = !(u.models || []).length ? `<div class="sg-warn">${svg('warn', 12)} 示範模式：伺服器還沒接上任何一家，回答是示範內容，不花錢</div>` : '';
  return `${top}<div class="aw-pad as-page" data-as-models>
    <div class="aw-ph"><button type="button" class="btn sm ja-mob" aria-label="對話清單" onclick="jaToggleDrawer()">${svg('list', 12)}</button><div><div class="aw-dim">模型與連線</div><h2>接上了哪些模型、怎麼登入、新對話預設用誰</h2></div></div>${demo}
    <div class="as-sh">供應者</div>
    <div class="as-tbl-wrap"><table class="ssot-tbl as-tbl" data-as-providers><thead><tr><th>供應者</th><th>狀態</th>${owner ? '<th>登入方式</th><th>最後檢查</th>' : ''}</tr></thead><tbody>${prov}</tbody></table></div>
    <div class="as-sh">模型</div>
    <div class="as-tbl-wrap"><table class="ssot-tbl as-tbl" data-as-modeltbl><thead><tr><th>模型</th><th>適合</th><th class="as-num">使用中</th><th>新對話預設</th></tr></thead><tbody>${models}</tbody></table></div>
    <div class="aw-lock as-foot">${svg('lock', 12)} 每個對話自己選模型，換了從下一則開始；只有建立者能換，同事只看得到用的是哪個。${owner ? '新對話預設只有負責人能改。' : ''}成員看不到登入方式與驗證紀錄。</div>
  </div>`;
}

/* ==================================================================
   A-12 所有對話
   ================================================================== */

function asGroupOf(s) {
  if (!s.isOwner) return 'shared';
  if (s.pinned) return 'pinned';
  const t = Date.parse(s.lastMessageAt || s.createdAt) || 0;
  const start = new Date(); start.setHours(0, 0, 0, 0);
  if (t >= start.getTime()) return 'today';
  if (Date.now() - t < 7 * 86400000) return 'week';
  return 'older';
}
function asRows() {
  const q = AS.q.trim().toLowerCase();
  const f = AS.f;
  return (JA.sessions || [])
    .filter(s => (f === 'archived' ? s.archived && s.isOwner : !(s.archived && s.isOwner)))
    .filter(s => f === 'all' || f === 'archived' || (f === 'mine' ? s.isOwner : f === 'shared' ? !s.isOwner : f === 'pinned' ? s.pinned && s.isOwner : f === 'pending' ? (s.pending || 0) > 0 : true))
    .filter(s => (!AS.mode || (s.mode || 'chat') === AS.mode) && (!AS.agent || (s.agent || 'journal') === AS.agent))
    .filter(s => !q || String(s.title).toLowerCase().includes(q) || String(s.firstQuestion || '').toLowerCase().includes(q))
    .sort((a, b) => (b.pinned - a.pinned) || String(b.lastMessageAt || b.createdAt).localeCompare(String(a.lastMessageAt || a.createdAt)))
    .map(s => ({ key: s.id, s, title: s.title, group: asGroupOf(s) }));
}
async function asBatch(action, ids) {
  ids = ids || [...AS.picked];
  if (!ids.length || AS.busy) return;
  AS.busy = action; render();
  try {
    const r = await awFetch(AW_API + '/sessions/batch', { method: 'POST', body: JSON.stringify({ ids, action }) });
    if (action === 'delete') {
      JA.sessions = (JA.sessions || []).filter(s => !r.done.includes(s.id));
      r.done.forEach(id => { delete JA.msgs[id]; if (JA.active === id) JA.active = null; });
    } else (r.sessions || []).forEach(s => jaPatchSession(Object.assign({}, jaSession(s.id) || {}, s)));
    AS.picked.clear(); AS.confirmDel = false; AS.menu = '';
    const verb = { pin: '釘選', unpin: '取消釘選', archive: '封存', unarchive: '取消封存', work: '移到工作', delete: '刪除' }[action];
    toast(`${verb}了 ${r.done.length} 個對話${r.skipped ? `；${r.skipped} 個不是你建立的或不能這樣做，沒有動` : ''}`);
  } catch (e) { toast(esc(e.message)); }
  AS.busy = ''; render();
}
function asRenameStart(id) { AS.renaming = id; AS.menu = ''; render(); runtime._afterRender = () => { const el = root.querySelector('[data-as-rename]'); if (el) { el.focus(); el.select(); } }; }
function asRenameDone(id, value) {
  if (AS.renaming !== id) return;
  AS.renaming = '';
  const t = String(value || '').trim();
  if (t && t !== (jaSession(id) || {}).title) jaPatch(id, { title: t }); else render();
}
function asRowActs(s) {
  if (!s.isOwner) return '';
  const more = AS.menu === s.id ? `<span class="as-menu" role="menu">
      ${s.unshareable ? '<span class="as-menu-x">金流對話不能分享</span>' : `<button type="button" role="menuitem" data-as-row-share ${bind('click', event => { event.stopPropagation(); AS.menu = ''; awOpenSession(s.id); setTimeout(() => jaShareOpen(), 0); })}>${svg('users', 12)} ${s.shared ? '取消分享…' : '分享…'}</button>`}
      <button type="button" role="menuitem" class="am-del" data-as-row-del ${bind('click', event => { event.stopPropagation(); if (AS.confirmDel !== s.id) { AS.confirmDel = s.id; return render(); } asBatch('delete', [s.id]); })}>${svg('trash', 12)} ${AS.confirmDel === s.id ? '再按一次刪除（內容保留在系統）' : '刪除'}</button></span>` : '';
  return `<span class="as-acts" ${awTip('改名 · 釘選 · 封存 · 更多（刪除、分享）')}>
    <button type="button" aria-label="改名" title="改名" data-as-row-rename ${bind('click', event => { event.stopPropagation(); asRenameStart(s.id); })} ${s.monthClose ? 'disabled' : ''}>${svg('pen', 12)}</button>
    <button type="button" aria-label="${s.pinned ? '取消釘選' : '釘選'}" title="${s.pinned ? '取消釘選' : '釘選'}" data-as-row-pin ${bind('click', event => { event.stopPropagation(); jaPatch(s.id, { pinned: !s.pinned }); })}>${svg('flag', 12)}</button>
    <button type="button" aria-label="${s.archived ? '取消封存' : '封存'}" title="${s.archived ? '取消封存' : '封存'}" data-as-row-arch ${bind('click', event => { event.stopPropagation(); jaPatch(s.id, { archived: !s.archived }); })}>${svg(s.archived ? 'undo' : 'folder', 12)}</button>
    <button type="button" aria-label="更多" title="更多" data-as-row-more ${bind('click', event => { event.stopPropagation(); AS.menu = AS.menu === s.id ? '' : s.id; AS.confirmDel = false; render(); })}>${svg('more', 12)}</button>${more}</span>`;
}
function asAllPage() {
  const all = JA.sessions || [];
  const rows = asRows();
  for (const k of [...AS.picked]) if (!rows.some(r => r.key === k && r.s.isOwner)) AS.picked.delete(k);
  const n = k => asRowsCount(k);
  const chips = [['all', '全部'], ['mine', '我的'], ['shared', '同事分享的'], ['pinned', '釘選'], ['pending', '有待確認'], ['archived', '封存']]
    .map(([k, l]) => ({ label: l, count: k === 'all' ? null : n(k) || null, on: AS.f === k, onClick: () => { AS.f = k; AS.picked.clear(); render(); } }));
  const filters = ssotFilters({
    id: 'asf', chips,
    drops: [
      { label: '模式', value: AS.mode, valueLabel: { chat: '聊天', work: '工作' }[AS.mode], options: [{ v: '', label: '全部' }, { v: 'chat', label: '聊天' }, { v: 'work', label: '工作' }], onPick: v => { AS.mode = v; render(); } },
      { label: '預設', value: AS.agent, valueLabel: asAgentName(AS.agent), options: [{ v: '', label: '全部' }, { v: 'journal', label: '日誌助理' }, { v: 'project', label: '專案助理' }].concat(isOwner() ? [{ v: 'cashflow', label: '金流助理' }] : []), onPick: v => { AS.agent = v; render(); } }
    ],
    search: { value: AS.q, placeholder: '搜尋', onInput: q => { AS.q = q; render(); } }
  });
  const groups = AS.view === 'list' ? [{ k: 'pinned', label: '釘選' }, { k: 'today', label: '今天' }, { k: 'week', label: '這週' }, { k: 'older', label: '更早' }, { k: 'shared', label: '同事分享的' }] : null;
  const share = s => s.unshareable ? '<span class="ssot-tag danger" data-as-noshare-cell>不能分享</span>' : s.shared ? '<span class="ssot-tag pri">共享</span>' : '<span class="aw-dim">—</span>';
  const pend = s => s.pending ? `<button type="button" class="as-pend" data-as-pend="${esc(s.id)}" ${bind('click', event => { event.stopPropagation(); awGo('pending', { ptab: 'all', pFrom: s.id }); })}>${s.pending} 待確認</button>` : '';
  const titleCell = s => AS.renaming === s.id
    ? `<input class="ja-rn as-rn" data-as-rename value="${esc(s.title)}" aria-label="對話名稱" ${bind('click', event => event.stopPropagation())} ${bind('keydown', (event, element) => { event.stopPropagation(); if (event.isComposing) return; if (event.key === 'Enter') { event.preventDefault(); asRenameDone(s.id, element.value); } if (event.key === 'Escape') { event.preventDefault(); AS.renaming = ''; render(); } })} ${bind('blur', (event, element) => asRenameDone(s.id, element.value))}>`
    : `<span class="as-tt" ${s.firstQuestion ? awTip(`<div class="aw-tip-h">第一個問題</div><div>${esc(s.firstQuestion)}</div>`) : ''} ${s.isOwner && !s.monthClose ? bind('dblclick', event => { event.stopPropagation(); asRenameStart(s.id); }) : ''}>${s.pinned ? svg('flag', 12) : ''}<span>${esc(s.title)}</span></span>`;
  const table = ssotTable({
    id: 'asAll', label: '所有對話', rows, groups, selected: JA.active,
    pick: { has: k => AS.picked.has(k), toggle: (k, on) => { const r = rows.find(x => x.key === k); if (r && !r.s.isOwner) return toast('只有建立者能整理這個對話'); if (on) AS.picked.add(k); else AS.picked.delete(k); AS.confirmDel = false; render(); }, all: (keys, on) => { keys.forEach(k => { const r = rows.find(x => x.key === k); if (r && r.s.isOwner) { if (on) AS.picked.add(k); else AS.picked.delete(k); } }); AS.confirmDel = false; render(); } },
    cols: [
      { k: 'title', label: '標題', type: 'html', get: r => titleCell(r.s) },
      { k: 'mode', label: '模式', type: 'html', w: '72px', get: r => `<span class="ssot-tag ${r.s.mode === 'work' ? 'ok' : 'pri'}">${r.s.mode === 'work' ? '工作' : '聊天'}</span>` },
      { k: 'agent', label: '預設', type: 'html', w: '96px', opt: true, get: r => esc(asAgentName(r.s.agent)) },
      { k: 'owner', label: '建立者', type: 'html', w: '110px', get: r => awWho(r.s.ownerKey) },
      { k: 'share', label: '分享', type: 'html', w: '84px', get: r => share(r.s) },
      { k: 'pend', label: '待確認', type: 'html', w: '92px', opt: true, get: r => pend(r.s) },
      { k: 'last', label: '最後', type: 'html', w: '80px', get: r => `<span class="aw-dim">${esc(awAgo(r.s.lastMessageAt || r.s.createdAt))}</span>` },
      { k: 'act', label: '', type: 'html', w: '112px', get: r => asRowActs(r.s) }
    ],
    onRow: (r, how) => { if (how.open) awOpenSession(r.key); },
    empty: all.length ? '沒有符合篩選的對話' : '還沒有對話：按右上「新對話」'
  });
  const picked = AS.picked.size;
  const bar = picked ? `<div class="as-bulk" data-as-bulk role="toolbar" aria-label="批次操作"><b>已選 ${picked} 個</b>
      <button type="button" data-as-bulk-pin ${bind('click', () => asBatch('pin'))}>釘選</button>
      <button type="button" data-as-bulk-arch ${bind('click', () => asBatch(AS.f === 'archived' ? 'unarchive' : 'archive'))}>${AS.f === 'archived' ? '取消封存' : '封存'}</button>
      <button type="button" data-as-bulk-work ${bind('click', () => asBatch('work'))}>移到工作</button>
      <button type="button" class="as-bulk-del" data-as-bulk-del title="${AS.confirmDel === 'bulk' ? `刪除 ${picked} 個對話：清單裡看不到，內容保留在系統` : '刪除選取的對話'}" ${bind('click', () => { if (!AS.confirmDel || AS.confirmDel !== 'bulk') { AS.confirmDel = 'bulk'; return render(); } asBatch('delete'); })}>${AS.confirmDel === 'bulk' ? `<span class="as-wide">再按一次刪除 ${picked} 個（內容保留在系統）</span><span class="as-narrow">再按一次刪除</span>` : '刪除'}</button>
      <span class="sp"></span><button type="button" class="as-bulk-x" data-as-bulk-cancel title="Esc 取消" ${bind('click', () => { AS.picked.clear(); AS.confirmDel = false; render(); })}><span class="as-wide">Esc 取消</span><span class="as-narrow">取消</span></button></div>` : '';
  return `${awTop(['AI', '聊天', '所有對話'], awSeg([['table', '表格'], ['list', '清單']], AS.view, v => { AS.view = v; render(); }, '檢視'))}
    <div class="aw-pad as-page as-allpg" data-as-all>
      <div class="aw-ph"><button type="button" class="btn sm ja-mob" aria-label="對話清單" onclick="jaToggleDrawer()">${svg('list', 12)}</button><div><div class="aw-dim">所有對話 · ${all.length}</div><h2>你的對話與同事分享的</h2></div><span class="sp"></span>
        <button type="button" class="btn pri" data-as-new ${bind('click', () => awNewChat())}>${svg('plus', 13)} 新對話</button></div>
      ${filters}${JA.sessions === null ? '<div class="ja-empty-l">讀取中…</div>' : table}
    </div>${bar}`;
}
function asRowsCount(k) {
  const list = JA.sessions || [];
  if (k === 'archived') return list.filter(s => s.archived && s.isOwner).length;
  const live = list.filter(s => !(s.archived && s.isOwner));
  return k === 'mine' ? live.filter(s => s.isOwner).length : k === 'shared' ? live.filter(s => !s.isOwner).length : k === 'pinned' ? live.filter(s => s.pinned && s.isOwner).length : k === 'pending' ? live.filter(s => (s.pending || 0) > 0).length : live.length;
}

/* ==================================================================
   A-13 月結對話（金流助理）：AI 模組裡只能讀
   ================================================================== */

function asCloseGo(month) {
  if (typeof cfGo !== 'function') return toast('金流模組還沒載入');
  S.cfMonth = month;
  cfGo('close');
}
function asCloseNew() {
  if (JA.live) return toast('上一則還在回答中');
  if (!isOwner()) return toast('金流助理只有負責人能用');
  AW.page = 'chat'; JA.active = null; JA.fresh = true; JA.draft = '';
  AW.pick = { mode: 'chat', agent: 'cashflow' };
  jaNew('cashflow');
}
function asMonthClosePage(s, msgs) {
  const lastList = [...msgs].reverse().find(m => m.role === 'assistant' && (m.steps || []).some(st => st.tool === 'close_checklist'));
  const items = lastList ? lastList.steps.filter(st => st.tool === 'close_checklist') : [];
  // 唯讀：只有問答本身，沒有「存進日誌」「記住這件事」這類答案下方動作（金流對話不能變成記憶，也不從這裡寫出去）
  const thread = msgs.map(m => m.role === 'user'
    ? `<div class="as-cm u" data-as-close-msg><span>${esc(m.text)}</span></div>`
    : `<div class="as-cm a" data-as-close-msg><span class="as-cm-ai">AI</span><span>${esc(m.text)}</span></div>`).join('');
  const list = `<div class="as-close-l" data-as-close-list><div class="as-tbl-wrap"><table class="ssot-tbl as-tbl"><thead><tr><th>月結清單（唯讀副本）</th><th>狀態</th></tr></thead><tbody>${items.length ? items.map(st => `<tr ${awTip('<div class="aw-tip-h">' + esc(st.label) + '</div><div>對應的交易與明細在金流 › 帳務 › 月結；在那裡按「確認並完成」才會寫進帳裡。</div>')}><td>${esc(st.label)}</td><td class="aw-dim">等你在金流確認</td></tr>`).join('') : '<tr><td colspan="2" class="aw-dim">這個月還沒有整理出清單</td></tr>'}</tbody></table></div></div>`;
  return `<div class="ja aw ${JA.drawer ? 'drawer' : ''} ${JA.sheet ? 'sheet' : ''}">${awTree()}
    <section class="ja-main aw-main" data-as-close="${esc(s.monthClose)}">
      ${awTop(['AI', '工作', s.title], awSeg([['chat', '聊天'], ['work', '工作']], 'work', () => toast('月結對話在金流繼續'), '模式'))}
      <div class="ja-head aw-head"><button class="btn sm ja-mob" aria-label="對話清單" onclick="jaToggleDrawer()">${svg('list', 12)}</button>
        <b title="${esc(s.title)}">${esc(s.title)}</b><span class="ssot-tag ok">工作</span><span class="ssot-tag info">金流助理</span><span class="ssot-tag danger">只有負責人</span><span class="sp"></span>
        <span id="awModelSlot" class="ja-model-slot">${asModelCapsule(Object.assign({}, s, { isOwner: false }))}</span>
        <button type="button" class="btn sm pri" data-as-close-go ${bind('click', () => asCloseGo(s.monthClose))}>到金流繼續</button>
        <button class="btn sm ja-mob" onclick="jaToggleSheet()">${svg('layers', 12)} 記憶</button></div>
      <div class="as-close-w" data-as-close-warn>${svg('lock', 13)} 金流對話不能分享，也不能變成公司記憶；這裡只能讀，清單要到金流 › 帳務 › 月結處理</div>
      <div class="ja-thread" id="jaThread">${JA.loadingMsgs === JA.active && !msgs.length ? '<div class="ja-empty-l">讀取中…</div>' : thread + list}</div>
      <div class="ja-comp as-close-c"><button type="button" class="as-close-in" data-as-close-new ${bind('click', () => asCloseNew())}>${svg('lock', 12)} 這個對話在金流繼續；在這裡輸入會開新的金流助理對話</button></div>
    </section>${awSide(s)}</div>`;
}

/* 讀訊息、改名、換模型時伺服器回的是一般的對話欄位：併進清單裡那一筆，不要把所有對話表多帶的欄（第一個問題、待確認）洗掉。 */
jaPatchSession = function (s) {
  if (!s || !JA.sessions) return;
  const i = JA.sessions.findIndex(x => x.id === s.id);
  if (i >= 0) JA.sessions[i] = Object.assign({}, JA.sessions[i], s); else JA.sessions.unshift(s);
};

/* ==================================================================
   第 35 輪（新版介面 A-16～A-18，PLN-077 · Owner 預檢 35-4～35-6）

   A-16 成員視角：左樹沒有模型與連線、工具庫，設定只有「我的用量」；成員點到那兩頁一律回到我的用量。
        用量（A-16-b）：全公司本月、你本月、同事那一份＋只有「你」一列的席位表（主要預設的比例）＋一行說明。
   A-17 狀態：答案位置的狀態列同一種寫法——回答中（離開也會在伺服器跑完）＋停止；已停止／先停在這裡＋「繼續」
        （伺服器存下了做到一半的內容，POST /sessions/:id/continue 接著做完；不是自己問的、或不能續寫的退回「再問一次」）；
        沒有完成寫原因；本月額度用完時輸入框先停用並寫幾號恢復。
   A-18 手機：標題列只留返回、標題、大腦（底部抽屜：記憶／技能／習慣），其他收進「更多」；清單抽屜分釘選、今天、同事分享的、
        待確認、設定，頂端聊天／工作切換，底部「新對話」。
   ================================================================== */

I.brain ??= '<path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/><path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4"/><path d="M17.599 6.5a3 3 0 0 0 .399-1.375"/><path d="M6.003 5.125A3 3 0 0 0 6.401 6.5"/><path d="M3.477 10.896a4 4 0 0 1 .585-.396"/><path d="M19.938 10.5a4 4 0 0 1 .585.396"/><path d="M6 18a4 4 0 0 1-1.967-.516"/><path d="M19.967 17.484A4 4 0 0 1 18 18"/>';
I.repeat ??= '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>';
I.moreH ??= '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>';

/** 與伺服器 CONTINUE_TEXT 一致：「繼續」在對話裡留下的那一則問題。 */
const AS_CONTINUE_TEXT = '繼續';
const asPhone = () => (typeof awVw === 'function' ? awVw() : 1280) <= 760;

/* ---------- A-16：成員的左樹與頁面 ---------- */

const asBaseTree = awTree;
awTree = function () {
  if (asPhone()) return asPhoneTree();
  const html = asBaseTree();
  if (isOwner()) return html;
  // 成員：沒有模型與連線、工具庫；「用量與預算」叫「我的用量」（只看自己能用多少）
  return html
    .replace(/<button type="button" class="aw-tr[^"]*"[^>]*><span>(?:模型與連線|工具庫)<\/span>(?:<em>[^<]*<\/em>)?<\/button>/g, '')
    .replace('<span>用量與預算</span>', '<span>我的用量</span>');
};
const asBaseView35 = awView;
awView = function () {
  if (!isOwner() && (AW.page === 'models' || AW.page === 'toolbox')) AW.page = 'usage';
  return asBaseView35();
};

/** A-18 ①：手機的清單抽屜——頂端聊天／工作，分釘選、今天、同事分享的、待確認、設定，底部「新對話」。 */
function asPhoneTree() {
  const mode = AS.phoneMode || 'chat';
  const list = (JA.sessions || []).filter(s => !s.archived && (mode === 'work' ? s.mode === 'work' : s.mode !== 'work'));
  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const day = s => { const t = Date.parse(s.lastMessageAt || s.createdAt || ''); return isFinite(t) ? new Date(t + 8 * 3600 * 1000).toISOString().slice(0, 10) : ''; };
  const row = s => awTreeRow(s.title + (!s.isOwner ? ' · ' + (person(s.ownerKey) || s.ownerKey) : ''), AW.page === 'chat' && JA.active === s.id, () => awOpenSession(s.id), null, `title="${esc(s.title)}"`);
  const pinned = list.filter(s => s.pinned && s.isOwner);
  const todays = list.filter(s => !s.pinned && s.isOwner && day(s) === today);
  const shared = list.filter(s => !s.isOwner);
  const rest = list.filter(s => s.isOwner && !s.pinned && day(s) !== today);
  const c = AW.pending ? AW.pending.counts : null;
  const pend = c ? (Number(c.proposals) || 0) + (Number(c.drafts) || 0) : null;
  const grp = (label, arr) => arr.length ? `<div class="aw-tg">${esc(label)}</div>${arr.slice(0, 8).map(row).join('')}` : '';
  return `<aside class="ja-list aw-tree as-ptree" aria-label="AI">
    <div class="as-ptop"><b>AI</b><span class="sp"></span>${awSeg([['chat', '聊天'], ['work', '工作']], mode, k => { AS.phoneMode = k; render(); }, '聊天或工作')}</div>
    <button type="button" class="btn pri as-pnew" data-as-pnew ${bind('click', () => awNewChat())}>${svg('plus', 13)} 新對話</button>
    ${grp('釘選', pinned)}${grp('今天', todays)}${grp('同事分享的', shared)}${grp('更早', rest)}
    ${!pinned.length && !todays.length && !shared.length && !rest.length ? '<div class="ja-empty-l">還沒有對話</div>' : ''}
    ${awTreeRow('所有對話', AW.page === 'all', () => awGo('all'), (JA.sessions || []).length)}
    <button type="button" class="aw-tr as-ppend" data-as-ppend ${bind('click', () => awGo('pending', { ptab: 'all' }))}><span>待確認 ${pend == null ? '…' : pend}</span></button>
    ${awTreeRow(isOwner() ? '設定' : '我的用量', AW.page === 'usage', () => awGo('usage'))}
  </aside>`;
}

/* A-18 ②③：手機的標題列只留返回、標題、大腦；分享、模型收進「更多」 */
const asBaseChatPage = awChatPage;
awChatPage = function () {
  let html = asBaseChatPage();
  html = html.replace(`${svg('layers', 12)} 記憶與技能</button>`, `${svg('brain', 14)}<span class="as-sr">記憶、技能與習慣</span></button>`).replace(`${svg('layers', 12)} 技能</button>`, `${svg('brain', 14)}<span class="as-sr">技能</span></button>`);
  const s = jaSession(JA.active);
  if (!s || !asPhone()) return html;
  const msgs = JA.msgs[JA.active] || [];
  const canShare = s.isOwner && !s.unshareable && msgs.length;
  const menu = AS.phoneMore ? `<div class="as-pmore" role="menu" data-as-pmore>
      <div class="as-pmore-r aw-dim">${svg('sparkles', 12)} ${esc(asModelShort(s.modelLabel || s.model))}${s.isOwner ? '' : ' · 建立者選的'}</div>
      ${canShare ? `<button type="button" role="menuitem" ${bind('click', () => { AS.phoneMore = false; jaShareOpen(); })}>${svg('users', 12)} ${s.shared ? '共享中' : '分享'}</button>` : s.unshareable ? `<div class="as-pmore-r as-noshare">${svg('lock', 11)} 金流對話不能分享</div>` : ''}
    </div>` : '';
  const more = `<button type="button" class="btn sm ja-mob as-pmore-b" aria-label="更多" aria-expanded="${!!AS.phoneMore}" data-as-pmore-b ${bind('click', () => { AS.phoneMore = !AS.phoneMore; render(); })}>${svg('moreH', 14)}</button>${menu}`;
  // 大腦那一顆（上面換過圖示）：加上 as-brain，前面插「更多」。產生器會把 onclick 換成 data-v5-click，所以用內容找
  return html.replace(/<button class="btn sm ja-mob"((?:(?!<button)[^>])*)>(<svg(?:(?!<\/button>)[\s\S])*?<span class="as-sr">記憶、技能與習慣<\/span><\/button>)/, (_a, attrs, rest) => more + '<button class="btn sm ja-mob as-brain"' + attrs + '>' + rest);
};

/* ---------- A-16-b：成員的用量頁 ---------- */

const asBaseUsagePage = asUsagePage;
asUsagePage = function () {
  const u = JA.usage;
  if (isOwner() || (u && u.ownerReserveUsd != null)) return asBaseUsagePage();
  const top = awTop(['AI', '設定', '我的用量']);
  if (!u) return `${top}<div class="aw-pad"><div class="ja-empty-l">讀取中…</div></div>`;
  const pct = u.capUsd ? Math.round(u.spentUsd / u.capUsd * 100) : 0;
  const teamPct = u.teamCapUsd ? Math.round(u.teamSpentUsd / u.teamCapUsd * 100) : 0;
  const metric = (label, value, bar) => `<div class="as-m"><span class="as-ml">${esc(label)}</span><b>${value}</b>${bar || ''}</div>`;
  const agents = (u.mineAgents || []).slice(0, 3);
  const row = `<tr data-as-mine><td>你</td><td>${awWho(DB.me)}</td><td class="as-num">${esc(asUsd2(u.mineUsd))}</td><td class="as-num">${Number(u.mineAnswers) || 0}</td>${[0, 1].map(k => `<td>${agents[k] ? esc(asAgentName(agents[k].agent) + ' ' + agents[k].pct + '%') : ''}</td>`).join('')}</tr>`;
  return `${top}<div class="aw-pad as-page" data-as-usage data-as-member-usage>
    <div class="aw-ph"><button type="button" class="btn sm ja-mob" aria-label="對話清單" onclick="jaToggleDrawer()">${svg('list', 12)}</button><div><div class="aw-dim">${esc(asMonthLabel(u.month))} · 台灣時間</div><h2>公司 AI 用量 ${esc(asUsd2(u.spentUsd))} / ${esc(asUsd(u.capUsd))}</h2></div></div>
    <div class="as-ms" data-as-metrics>
      ${metric('全公司本月', `${esc(asUsd2(u.spentUsd))} / ${esc(asUsd(u.capUsd))}`, asBar(pct, pct >= 90 || !!u.blocked))}
      ${metric('你本月', `${esc(asUsd2(u.mineUsd))} · ${Number(u.mineAnswers) || 0} 則`)}
      ${metric('同事那一份', `${esc(asUsd2(u.teamSpentUsd))} / ${esc(asUsd(u.teamCapUsd))}`, asBar(teamPct, teamPct >= 90))}
    </div>
    ${u.blocked ? `<div class="sg-warn as-blocked">${svg('warn', 12)} ${esc(u.blocked)}</div>` : ''}
    <div class="as-tbl-wrap"><table class="ssot-tbl as-tbl" data-as-seats><thead><tr><th>席位</th><th></th><th class="as-num">本月</th><th class="as-num">則</th><th colspan="2">主要預設</th></tr></thead><tbody>${row}</tbody></table></div>
    <div class="aw-lock as-foot" data-as-member-note>${svg('lock', 12)} 你看得到全公司總額、同事那一份與你自己的；負責人的用量、保留額度與上個月只有負責人看得到。到上限時所有人都停，等下個月 1 號。</div>
  </div>`;
};

/* ---------- A-17：狀態列、繼續、再問一次、額度用完停用輸入框 ---------- */

function asNextMonthDay(month) {
  const m = String(month || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return '下個月 1 號';
  const next = Number(m[2]) === 12 ? 1 : Number(m[2]) + 1;
  return next + '/1';
}
/** 這一則是不是看的人自己問的（舊列沒有 authorKey＝建立者）。 */
function asOwnRow(m) { const s = jaSession(JA.active); return m.authorKey ? m.authorKey === DB.me : !!(s && s.isOwner); }
function asStatusRow(m, i) {
  if (!m || m.role !== 'assistant' || m.status === 'done') return '';
  const list = JA.msgs[JA.active] || [];
  const last = i >= 0 && list[list.length - 1] === m;
  const s = jaSession(JA.active);
  if (m.status === 'streaming' || m.status === 'stopping') {
    return `<div class="ai-st run" data-ai-st="running"><span class="ja-think"><i></i><i></i><i></i></span><span>${m.status === 'stopping' ? '停止中…' : '還在回答中（離開這頁也會在伺服器上跑完）'}</span><span class="sp"></span>${m.status === 'streaming' ? `<button type="button" class="aw-link" data-ai-stop ${bind('click', () => jaStop())}>停止</button>` : ''}</div>`;
  }
  const own = asOwnRow(m);
  const kind = m.continueKind || null;
  const canCont = !!kind && last && own && !JA.live && !(s && s.monthClose);
  const canAgain = last && own && !JA.live && m.status !== 'refused' && !(s && s.monthClose);
  const btn = canCont
    ? `<button type="button" class="ai-again" data-ai-continue ${bind('click', () => asContinue())}>${svg('repeat', 12)} 繼續</button>`
    : canAgain ? `<button type="button" class="ai-again" data-ai-retry ${bind('click', () => asRetry(i))}>${svg('repeat', 12)} 再問一次</button>` : '';
  const why = !own && kind ? `<span class="aw-dim">提問者可以按繼續</span>` : '';
  const err = String(m.error || '');
  if (m.status === 'stopped') return `<div class="ai-st stop" data-ai-st="stopped" title="${esc(err)}">${svg('clock', 13)}<span>已停止 · ${esc(err || '你按了停止，答案只到這裡')}</span><span class="sp"></span>${why}${btn}</div>`;
  if (kind === 'steps') return `<div class="ai-st pause" data-ai-st="steps" title="${esc(err)}">${svg('clock', 13)}<span>先停在這裡 · 工具用了 8 步還沒答完</span><span class="sp"></span>${why}${btn}</div>`;
  if (kind === 'overtime') return `<div class="ai-st pause" data-ai-st="overtime" title="${esc(err)}">${svg('clock', 13)}<span>先停在這裡 · ${esc(err)}</span><span class="sp"></span>${why}${btn}</div>`;
  if (m.status === 'refused') return `<div class="ai-st bad" data-ai-st="refused">${svg('flag', 13)}<span>這一題模型沒有回答；換個問法再問</span></div>`;
  return `<div class="ai-st bad" data-ai-st="error" title="${esc(err)}">${svg('flag', 13)}<span>沒有完成：${esc(err || '這一則沒有完成')}</span><span class="sp"></span>${btn}</div>`;
}
const asBaseMsgHtml35 = jaMsgHtml;
jaMsgHtml = function (m, i) {
  const html = asBaseMsgHtml35(m, i);
  if (!m || m.role !== 'assistant' || m.status === 'done' || !OP_LIVE) return html;
  const row = asStatusRow(m, i);
  // 原本的一行狀態（ja-st）換成 A-17 的狀態列：同一個位置、同一種寫法
  return html.replace(/<div class="ja-st[^"]*">[\s\S]*?<\/div>/, row);
};
/** 再問一次：把那一則前面的問題連同釘選重送（不能續寫的、或不是自己的那一輪）。 */
function asRetry(i) {
  const list = JA.msgs[JA.active] || [];
  const q = list.slice(0, i).reverse().find(x => x.role === 'user');
  if (!q) return;
  if (q.text === AS_CONTINUE_TEXT) return asContinue();
  const pins = q.pins || [];
  JA.lines = pins.filter(p => p.ty === 'line').map(p => { const [day, author, bid] = String(p.rid).split(':'); return { day, author, bid, text: '' }; });
  orClear(JA_KEY);
  const objs = pins.filter(p => p.ty !== 'line').slice(0, 10);
  if (objs.length) orRefs.set(JA_KEY, objs.map(p => ({ ty: p.ty, rid: p.rid })));
  jaSend(q.text);
}
/** 繼續（A-17）：伺服器接著上一則做完（同一個 SSE 契約；費用記在新的一則，進同一本帳）。 */
async function asContinue() {
  const id = JA.active;
  if (!id) return;
  if (JA.live) return toast('上一則還在回答中');
  const ctl = new AbortController();
  const live0 = JA.live = { sessionId: id, assistantId: '', text: '', steps: [], ctl, user: null };
  render(); jaScrollEnd();
  let idle = setTimeout(() => ctl.abort(), JA_IDLE_MS);
  const touch = () => { clearTimeout(idle); idle = setTimeout(() => ctl.abort(), JA_IDLE_MS); };
  let res;
  try {
    res = await fetch(JA_API + '/' + encodeURIComponent(id) + '/continue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: ctl.signal });
  } catch {
    clearTimeout(idle);
    if (JA.live !== live0) return;
    JA.live = null; jaLoadMsgs(id);
    return toast('連不上伺服器；回來後再按一次繼續');
  }
  if (!res.ok || !res.body) {
    clearTimeout(idle);
    const data = await res.json().catch(() => ({}));
    if (JA.live !== live0) return;
    JA.live = null;
    if (res.status === 429) jaLoadUsage();
    render();
    return toast(esc(data.error || '沒有接上，請再問一次'));
  }
  try { await jaReadStream(res.body, id, touch); } catch { /* 串流中斷：伺服器仍在跑，改用輪詢接回來 */ }
  clearTimeout(idle);
  if (JA.live !== live0) return;
  JA.live = null;
  if (!live0.done) jaLoadMsgs(id); else render();
  jaScrollEnd();
}
/** 額度用完（A-17 ⑤）：輸入框先停用，寫幾號恢復、誰可以調高；不讓人打完一大段才被拒。 */
const asBaseComposer = jaComposer;
jaComposer = function () {
  const u = JA.usage;
  if (OP_LIVE && u && u.blocked && !JA.live) {
    const where = isOwner()
      ? `你可以到 <button type="button" class="aw-link" data-ai-raise ${bind('click', () => awGo('usage'))}>設定 › 用量與預算</button> 調高上限`
      : '負責人可到 設定 › 用量與預算 調高上限';
    return `<div class="ja-comp ai-comp-off" data-ai-blocked title="${esc(u.blocked)}">${svg('lock', 13)}<span>本月額度用完，${esc(asNextMonthDay(u.month))} 恢復；${where}</span></div>`;
  }
  return asBaseComposer();
};
/** 送出被額度擋下時，伺服器的那一句照樣跳出；接著重讀用量，輸入框就會停用。 */
const asBaseSend = jaSend;
jaSend = async function (text) {
  if (JA.usage && JA.usage.blocked) return toast(esc(JA.usage.blocked));
  await asBaseSend(text);
  // 沒送出去（問題放回輸入框）才重讀：可能是額度用完（429），送出成功的那一條在 done 時已經讀過
  if (!JA.live && JA.draft) jaLoadUsage();
};

/* 個人空間的側欄順序照 A-15：私人日誌、個人 AI、工作、文件（別的檔案後來插在第一項後面，這裡最後再排一次） */
const asBaseRenderRail = renderRail;
renderRail = function () {
  asBaseRenderRail();
  if (space === 'team') return;
  const rail = root.querySelector('#rail');
  const first = rail && rail.querySelector('.rail-i');
  const pai = rail && rail.querySelector('.pai-rail');
  if (first && pai && first.nextElementSibling !== pai && first !== pai) first.insertAdjacentElement('afterend', pai);
};

/* 手機：開大腦（底部抽屜）時關掉「更多」浮層（第 35 輪第一次修正） */
const asBaseToggleSheet = jaToggleSheet;
jaToggleSheet = function (on) { AS.phoneMore = false; return asBaseToggleSheet(on); };
