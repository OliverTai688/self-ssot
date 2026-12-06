/* ==================================================================
   金流 › 對帳、匯入、發票、月結、月結助理、401（新版介面第 14 輪 · docx F-13～F-18）
   PLN-077 §5 Owner 決定 #25、#26、#44、#47；§5.1 #33、#34、#49

   一、F-13 銀行對帳：一張表（待處理／已勾稽／全部＋搜尋），「對到的帳本列」欄：
       建議（同額、日期差 3 日內，規則判斷）、已勾稽、帳本沒有這筆；三色進度條；
       差異列在右側就地「補入帳」（類別只能選清單內）；右側常駐調節表（數字可下鑽）；
       帳本有、銀行沒有的另一小表（判斷：在途存款／未兌現／現金付款）；最後一列新增銀行明細。
   二、F-14 匯入：整頁預覽。欄位對應 chip（點一下改對應）、記住這家銀行的格式
       （個人設定 finance.bankFormats：只記欄名對應與銀行名，不存帳號）；每列 新增／重複（日期＋金額＋餘額）／
       被擋（已結帳月份）並說明；新增列附上建議配對；每批最多 150 列，一次 commit（撤銷整次回復）。
       餘額存進銀行明細（只新增的可空欄位 bal），調節表的「銀行帳面餘額」就是對帳單最後一列的餘額。
   三、F-15 發票：建議配對（同額、日期差 7 日內，藍色連結＝規則）；用途建議（紫色，規則：
       同供應商上次的用途 → 對到的帳本列類別＋專案；不呼叫模型），確認時一起寫入；
       右側檢查器（未稅、稅額、含稅、來源、建議對到、用途）；「匯出用途 CSV」在更多選單。
   四、F-16 月結：鎖帳前要成立的 8 項（進度、狀態、去處理）、異常說明表（就地寫，高嚴重度沒寫不能鎖）；
       右側「紀錄｜月結助理」：鎖定之後、月結紀錄、月結報告（快照只新增，可列印）。
       紙本寄件移到財務節奏（F-02-b）；401 移到 F-18。
   五、F-17 月結助理：沿用 finance-close-ai（/api/company/operating/ai/close，伺服器不改）；
       題卡一次兩張、其餘「還有 N 題排隊」（CASH-20）；需要上傳的檔（必要／選填）；
       「確認後會做的事」；補入帳類別只能是清單內（CASH-12：模型給的類別先對應到清單，可改）。
       預覽模式不連伺服器：用盤點結果排一份示範題卡（不呼叫模型）。
   六、F-18 401 勾稽：五列（銷售額、銷項稅額、進項、進項稅額、應納）＝401 表 vs 我們的帳；
       差異原因 chip（開票時間差／代收付／其他…）就地選或寫；右側 401 表（紫框＝AI 讀取位置，
       位置不可信時改顯示頁碼＋原文引句，#49）。AI 讀數字屬 AI 線：介接點 fin401SetReader(fn)。

   寫入一律走 commit() → 既有命令管線；伺服器守門在 operating-commands.service.ts
   （銀行明細、發票、月結只有負責人；已結帳月份擋寫入；封帳快照只新增）。
   ================================================================== */

S.fx = Object.assign({
  bF: 'todo', bQ: '', bSel: '', bAll: false, side: 'adj', add: null, unAsk: '', adopt: {},
  imp: null, impMore: false,
  iF: 'todo', iDir: '', iSel: '', iSide: 'insp', iUse: {}, iUnAsk: '',
  cSide: 'log', cEdit: '', cAsk: '', view: '',
  vM: '', vSide: 'pdf', vD: {}, vOther: '', vHi: ''
}, S.fx || {});

const fxSigned = n => (n > 0 ? '+' : '') + nt(n);
const fxRef = t => (t ? (t.ledgerRow ? t.ledgerRow + ' ' : '') + t.t : '');
const fxDays = (a, b) => Math.round(Math.abs(Date.parse(String(a).slice(0, 10)) - Date.parse(String(b).slice(0, 10))) / 864e5);
const fxSum = list => list.reduce((s, x) => s + (Number(x.amt) || 0), 0);
function fxOwnerOnly(base) { return !isOwner() ? base() : null; }

/* 面內導覽：從樹點「月結」回到月結本頁（不停在 401）。 */
const fxBaseCfGo = cfGo;
cfGo = function (k, extra) {
  if (!(extra && 'fx' in extra)) S.fx.view = '';
  return fxBaseCfGo(k, extra);
};
/** 401 勾稽（從節奏表進入）。 */
function finGoVat(m) {
  const vm = /^\d{4}-\d{2}$/.test(m || '') ? (Number(m.slice(5)) % 2 === 0 ? m : frMonthAdd(m, -1)) : fxVatLatest();
  S.cfMonth = vm;
  fxBaseCfGo('close');
  S.fx.view = 'vat';
  S.fx.vM = vm;
  render();
}

/* ==================================================================
   一、F-13 銀行對帳
   ================================================================== */
/** 帳本有、銀行沒有：規則判斷，不是 AI。 */
function fxLedgerJudge(t) {
  const cash = /現金/.test(String(t.t || '') + ' ' + String(t.note || '')) || (t.v || []).includes('現金');
  if (cash) return { kind: 'cash', text: '現金付款 → 改記到現金帳戶' };
  if (t.amt > 0) return { kind: 'transit', text: '在途存款：銀行還沒入帳' };
  return { kind: 'out', text: '未兌現：銀行還沒扣款' };
}
function fxBankParts(m) {
  const locked = cfLocked(m);
  const bank = DB.bank.filter(b => b.d && b.d.slice(0, 7) === m).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  const sug = locked ? [] : cfSuggest(m);
  const sugBy = new Map(sug.map(s => [s.b.id, s]));
  const sugTx = new Set(sug.map(s => s.t.id));
  const matchedTx = new Set(DB.bank.filter(b => b.m).map(b => b.m));
  const done = bank.filter(b => b.m);
  const only = bank.filter(b => !b.m && !sugBy.has(b.id));
  const lonly = DB.txns.filter(t => t.d && t.d.slice(0, 7) === m && t.amt && !matchedTx.has(t.id) && !sugTx.has(t.id)).map(t => ({ t, j: fxLedgerJudge(t) }));
  return { m, locked, bank, sug, sugBy, done, only, lonly };
}
/** 調節表：銀行餘額 ± 在途 ± 未兌現 ± 帳本沒有的銀行項目 ＝ 調節後；與帳本餘額比較。 */
function fxAdjust(p) {
  const withBal = p.bank.filter(b => Number.isFinite(b.bal));
  const hasBal = withBal.length > 0;
  const last = hasBal ? withBal[withBal.length - 1] : null;
  const first = hasBal ? withBal[0] : null;
  const opening = hasBal ? first.bal - first.amt : 0;
  const bankBal = hasBal ? last.bal : fxSum(p.bank);
  const nonCash = p.lonly.filter(x => x.j.kind !== 'cash');
  const transit = nonCash.filter(x => x.t.amt > 0).reduce((s, x) => s + x.t.amt, 0);
  const out = nonCash.filter(x => x.t.amt < 0).reduce((s, x) => s + x.t.amt, 0);
  const onlySum = fxSum(p.only);
  const cashIds = new Set(p.lonly.filter(x => x.j.kind === 'cash').map(x => x.t.id));
  const ledger = DB.txns.filter(t => t.d && t.d.slice(0, 7) === p.m && !cashIds.has(t.id)).reduce((s, t) => s + (Number(t.amt) || 0), 0);
  const ledgerBal = opening + ledger;
  const adjusted = bankBal + transit + out - onlySum;
  return { hasBal, at: last ? last.d : '', bankBal, transit, out, onlySum, adjusted, ledgerBal, diff: adjusted - ledgerBal };
}
function fxPickTxPop(anchor, b) {
  const used = new Set(DB.bank.filter(x => x.m).map(x => x.m));
  const cands = DB.txns.filter(t => !used.has(t.id) && Math.sign(t.amt) === Math.sign(b.amt)).sort((x, y) => Math.abs(x.amt - b.amt) - Math.abs(y.amt - b.amt) || fxDays(x.d, b.d) - fxDays(y.d, b.d)).slice(0, 12);
  if (!cands.length) return toast('帳本裡沒有可配對的交易，可以用「補入帳」');
  fbPopOpen(anchor, `<div class="fb-pop-h">對到哪一列？（${esc(fbMd(b.d))} ${esc(b.t)} ${fxSigned(b.amt)}）</div><div class="fb-menu" role="menu">${cands.map((t, i) => `<button type="button" role="menuitem" data-fx-pick="${esc(t.id)}" ${i ? '' : 'data-fb-first'} ${bind('click', () => { fbPopClose(); cfAccept(b.id, t.id); })}>${svg('link', 12)} ${esc(fxRef(t))} <small>${esc(fbMd(t.d))} · ${nt(t.amt)}${t.amt === b.amt ? ' · 同額' : ''}</small></button>`).join('')}</div>`, 320);
}
function fxBankSel(id) { S.fx.bSel = S.fx.bSel === id ? '' : id; S.fx.unAsk = ''; render(); }
/** 補入帳：建一筆交易並和這筆銀行明細勾稽（類別只能是清單內）。 */
function fxAdopt(bid) {
  const b = DB.bank.find(x => x.id === bid);
  if (!isOwner() || !b) return deny();
  if (cfLocked(b.d.slice(0, 7))) return toast(cfMonthLabel(b.d.slice(0, 7)) + ' 已結帳');
  if (b.m) return toast('這筆已經勾稽了');
  const dr = fxAdoptDraft(b);
  if (!CATS.includes(dr.cat)) return toast('類別要從清單選');
  const t = { id: nid('TXN'), d: b.d, t: dr.t, p: dr.p, cat: dr.cat, amt: b.amt, pass: false, v: [], files: [], note: '由銀行對帳補入', author: DB.me, ledgerRow: (DB.seq.ledger || 0) + 1 };
  delete S.fx.adopt[bid];
  S.fx.bSel = '';
  commit('create', '交易（銀行未達帳）', t.t, () => {
    DB.seq.ledger = t.ledgerRow;
    DB.txns.push(t);
    b.m = t.id;
    return ['內帳 +1 筆並完成勾稽', '這筆還沒有原始憑證 → 缺憑證清單', ...(String(t.p).startsWith('PRJ') ? effProject(t.p) : [])];
  }, () => { DB.txns = DB.txns.filter(x => x.id !== t.id); b.m = ''; });
}
function fxAdoptDraft(b) {
  const d = S.fx.adopt[b.id] || {};
  const sug = typeof fbSuggestCat === 'function' ? fbSuggestCat(b.t, b.d) : null;
  return { t: d.t || b.t, cat: d.cat || (sug && sug.cat) || (b.amt > 0 ? '收入' : '金流'), p: d.p || '公司層級', sug };
}
function fxBankAddSave() {
  const a = S.fx.add;
  if (!a || !isOwner()) return deny();
  const amt = cfCsvNum(a.amt);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.d || '')) return toast('日期格式：2026-09-12');
  if (!String(a.t || '').trim()) return toast('寫一下摘要');
  if (!Number.isFinite(amt) || !amt) return toast('金額要是數字（支出寫負數）');
  if (cfLocked(a.d.slice(0, 7))) return toast(cfMonthLabel(a.d.slice(0, 7)) + ' 已結帳，不能新增');
  const row = { id: nid('BK'), d: a.d, t: fxMask(String(a.t).trim()).slice(0, 60), amt: Math.round(amt), m: '' };
  S.fx.add = { d: a.d, t: '', amt: '' };
  commit('create', '銀行明細', row.t, () => { DB.bank.push(row); return ['加入對帳（待處理）', '系統會找同額、日期差 3 日內的帳本列當作建議']; }, () => { DB.bank = DB.bank.filter(x => x !== row); });
  setTimeout(() => { const el = root.querySelector('[data-fx-add="t"]'); if (el) el.focus(); }, 0);
}
function fxBankAddRow(m) {
  const a = S.fx.add;
  if (!a) return `<tr class="fx-addrow"><td colspan="5"><button type="button" class="fx-addbtn" data-fx-addbank ${bind('click', () => { S.fx.add = { d: TODAY.slice(0, 7) === m ? TODAY : m + '-01', t: '', amt: '' }; render(); setTimeout(() => { const el = root.querySelector('[data-fx-add="t"]'); if (el) el.focus(); }, 0); })}>${svg('plus', 12)} 新增一筆銀行明細</button></td></tr>`;
  const inp = (k, type, ph, cls) => `<input class="om-in ${cls || ''}" type="${type}" data-fx-add="${k}" value="${esc(String(a[k] || ''))}" placeholder="${esc(ph)}" aria-label="${esc(ph)}" ${bind('input', (event, el) => { a[k] = el.value; })} ${bind('keydown', event => { if (event.isComposing) return; if (event.key === 'Enter') { event.preventDefault(); fxBankAddSave(); } else if (event.key === 'Escape') { event.preventDefault(); S.fx.add = null; render(); } })}>`;
  return `<tr class="fx-addrow on"><td>${inp('d', 'date', '日期')}</td><td>${inp('t', 'text', '銀行摘要')}</td><td class="num">${inp('amt', 'text', '金額（支出寫負數）', 'num')}</td><td colspan="2"><span class="fx-addacts"><button class="btn sm" type="button" ${bind('click', () => { S.fx.add = null; render(); })}>取消</button><button class="btn sm pri" type="button" ${bind('click', () => fxBankAddSave())}>新增</button></span></td></tr>`;
}
function fxBankRow(p, b) {
  const s = p.sugBy.get(b.id);
  const t = b.m ? TX(b.m) : null;
  const on = S.fx.bSel === b.id;
  let led, st;
  if (b.m) {
    led = `<span class="fx-led done" title="${esc(fxRef(t) || b.m)}">${esc(fxRef(t) || b.m)}</span>`;
    st = '<span class="fx-chip ok">已勾稽</span>';
  } else if (s) {
    const days = fxDays(s.t.d, b.d);
    led = `<button type="button" class="fx-led sug" data-fx-ledcell="${esc(b.id)}" title="${esc(`規則：金額相同、日期差 ${days} 天（3 天內）· 不是 AI`)}" ${bind('click', (event, el) => { event.stopPropagation(); if (!p.locked) fxPickTxPop(el, b); })}>${svg('link', 12)} ${esc(fxRef(s.t))}</button>`;
    st = `<span class="fx-chip sug" tabindex="0" title="${esc(`規則：同額、日期差 ${days} 天`)}">建議 · 同額 ${days} 天</span>`;
  } else {
    led = `<button type="button" class="fx-led miss" data-fx-ledcell="${esc(b.id)}" title="帳本沒有同額、日期差 3 日內的列：補入帳，或點一下自己選一列" ${bind('click', (event, el) => { event.stopPropagation(); if (p.locked) return; fxPickTxPop(el, b); })}>帳本沒有這筆</button>`;
    st = p.locked ? '<span class="fx-chip miss">差異</span>' : `<button type="button" class="fx-chip miss act" data-fx-adopt="${esc(b.id)}" ${bind('click', event => { event.stopPropagation(); S.fx.bSel = b.id; render(); })}>補入帳</button>`;
  }
  return `<tr class="ssot-r fx-br${on ? ' on' : ''}${b.m ? ' done' : ''}" data-fx-bank="${esc(b.id)}" ${bind('click', event => { if (event.target.closest('button,input')) return; fxBankSel(b.id); })}><td>${esc(fbDay(b.d))}</td><td class="k" title="${esc(b.t)}">${esc(b.t)}</td><td class="num ${b.amt > 0 ? 'fx-pos' : ''}">${fxSigned(b.amt)}</td><td>${led}</td><td>${st}</td></tr>`;
}
function fxReconTable(p) {
  const q = S.fx.bQ.trim().toLowerCase();
  const hit = b => !q || (b.t + ' ' + b.amt + ' ' + Math.abs(b.amt)).toLowerCase().includes(q) || String(nt(b.amt)).includes(q);
  const todo = [...p.sug.map(s => s.b), ...p.only].filter(hit).sort((a, b) => (a.d < b.d ? 1 : -1));
  const done = p.done.filter(hit).sort((a, b) => (a.d < b.d ? 1 : -1));
  const f = S.fx.bF;
  const g = (label, n, extra) => `<tr class="ssot-g fx-g"><td colspan="5"><span>${esc(label)} · ${n}${extra || ''}</span></td></tr>`;
  let body = '';
  if (f !== 'done') body += todo.length ? g('待處理', todo.length) + todo.map(b => fxBankRow(p, b)).join('') : (f === 'todo' ? `<tr><td colspan="5"><div class="ssot-empty">${p.bank.length ? '這個月的銀行明細都勾稽了' : ''}</div></td></tr>` : '');
  if (f !== 'todo' || done.length) {
    const cut = f === 'todo' && !S.fx.bAll ? 4 : done.length;
    if (done.length) body += g('已勾稽', done.length, cut < done.length ? `（顯示 ${cut}）` : '') + done.slice(0, cut).map(b => fxBankRow(p, b)).join('') + (cut < done.length ? `<tr class="fx-more"><td colspan="5"><button type="button" class="fr-link" ${bind('click', () => { S.fx.bAll = true; render(); })}>顯示全部 ${done.length}</button></td></tr>` : '');
  }
  if (!p.locked) body += fxBankAddRow(p.m);
  return `<div class="ssot-tbl-wrap"><table class="tbl ssot-tbl fx-tbl fx-fixed" data-fx-recon aria-label="銀行明細對帳"><colgroup><col style="width:62px"><col><col style="width:88px"><col style="width:33%"><col style="width:122px"></colgroup><thead><tr><th>日期</th><th>銀行摘要</th><th class="num">金額</th><th>對到的帳本列</th><th>狀態</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
function fxLedgerOnly(p) {
  if (!p.lonly.length) return '';
  return `<div class="fx-sub" data-fx-lonly><div class="fx-sub-h">帳本有、銀行沒有 · ${p.lonly.length}</div><table class="tbl ssot-tbl fx-tbl"><thead><tr><th>列</th><th>帳本</th><th class="num">金額</th><th>判斷</th></tr></thead><tbody>${p.lonly.map(({ t, j }) => `<tr class="ssot-r" data-fx-ltx="${esc(t.id)}" ${bind('click', () => { S.selTxn = t.id; S.fb.selOpen = true; cfGo('ledger'); })}><td class="fb-rn">${esc(String(t.ledgerRow || ''))}</td><td class="k" title="${esc(t.t)}">${esc(t.t)}</td><td class="num">${fxSigned(t.amt)}</td><td class="fx-judge" title="規則判斷，不是 AI">${svg('file', 12)} ${esc(j.text)}</td></tr>`).join('')}</tbody></table></div>`;
}
function fxAdjustPanel(p) {
  const a = fxAdjust(p);
  const rowBtn = (lb, v, k, go, cls) => `<button type="button" class="fx-adj-r${cls ? ' ' + cls : ''}" data-fx-adj="${k}" ${bind('click', go)}><span>${lb}</span><b class="${v && k === 'only' ? 'neg' : ''}">${k === 'base' ? nt(v) : fxSigned(v)}</b></button>`;
  const toTodo = () => { S.fx.bF = 'todo'; render(); };
  const toLonly = () => { const el = root.querySelector('[data-fx-lonly]'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); };
  let card = '';
  const b = S.fx.bSel ? DB.bank.find(x => x.id === S.fx.bSel && x.d.slice(0, 7) === p.m) : null;
  if (b) {
    const s = p.sugBy.get(b.id), t = b.m ? TX(b.m) : null;
    if (!b.m && !s && !p.locked) {
      const dr = fxAdoptDraft(b);
      const set = (k, v) => { S.fx.adopt[b.id] = Object.assign({}, S.fx.adopt[b.id] || {}, { [k]: v }); render(); };
      card = `<div class="fx-card" data-fx-adoptcard="${esc(b.id)}"><div class="fx-card-h">補入帳：${esc(b.t)} ${fxSigned(b.amt)}</div>
        <dl class="ssot-kv fx-kv"><dt>類別</dt><dd><button type="button" class="fx-pill" data-fx-cat="${esc(b.id)}" ${bind('click', (event, el) => fbCatPop(el, { current: dr.cat, suggest: dr.sug, onPick: v => set('cat', v) }))}>${esc(dr.cat)}</button></dd>
        <dt>歸屬</dt><dd><button type="button" class="fx-pill" data-fx-proj="${esc(b.id)}" ${bind('click', (event, el) => fbMenu(el, cfProjOptions().map(o => ({ label: cfProjLabel(o), run: () => set('p', o) }))))}>${esc(cfProjLabel(dr.p))}</button></dd></dl>
        <div class="fx-card-f"><button type="button" class="fr-link" ${bind('click', (event, el) => fxPickTxPop(el, b))}>另找一列</button><span class="sp"></span><button class="btn sm pri" type="button" data-fx-adoptgo ${bind('click', () => fxAdopt(b.id))}>補入帳</button></div></div>`;
    } else if (s && !p.locked) {
      card = `<div class="fx-card"><div class="fx-card-h">建議：${esc(b.t)} ${fxSigned(b.amt)}</div><div class="fx-rule">${svg('link', 12)} ${esc(fxRef(s.t))} · ${esc(fbMd(s.t.d))}<br><small>同額、日期差 ${fxDays(s.t.d, b.d)} 天 · 規則判斷（不是猜）</small></div>
        <div class="fx-card-f"><button type="button" class="fr-link" ${bind('click', (event, el) => fxPickTxPop(el, b))}>另找一列</button><span class="sp"></span><button class="btn sm pri" type="button" ${bind('click', () => cfAccept(b.id, s.t.id))}>${svg('check', 12)} 確認</button></div></div>`;
    } else if (b.m) {
      const ask = S.fx.unAsk === b.id;
      card = `<div class="fx-card" data-fx-matched="${esc(b.id)}"><div class="fx-card-h">已勾稽：${esc(b.t)} ${fxSigned(b.amt)}</div><div class="fx-rule">${svg('link', 12)} ${esc(fxRef(t) || b.m)}${t && t.amt !== b.amt ? `<br><small class="neg">金額不同：帳本 ${nt(t.amt)}，差額留在調節表</small>` : ''}</div>
        ${p.locked ? `<div class="ssot-dim">${esc(cfMonthLabel(p.m))}已結帳，勾稽不能動</div>` : ask ? `<div class="fb-confirm" role="alertdialog" aria-label="確認解除勾稽"><p>解除後這筆回到待處理，帳本那一列的金額可以改。</p><div class="fr-row"><button class="btn sm" type="button" ${bind('click', () => { S.fx.unAsk = ''; render(); })}>取消</button><button class="btn sm dgr" type="button" data-fx-unok ${bind('click', () => { S.fx.unAsk = ''; cfUnmatch(b.id, true); })}>確認解除</button></div></div>` : `<div class="fx-card-f"><span class="sp"></span><button class="btn sm" type="button" data-fx-unmatch ${bind('click', () => { S.fx.unAsk = b.id; render(); })}>解除勾稽</button></div>`}</div>`;
    }
  }
  return `<div class="fx-adj" data-fx-adjust><h4>銀行往來調節表 · ${Number(p.m.slice(5))} 月</h4>
    ${rowBtn(`銀行帳面餘額${a.hasBal ? `（${esc(fbMd(a.at))}）` : '（本月明細合計）'}`, a.bankBal, 'base', toTodo, 'base')}
    ${rowBtn('＋ 在途存款', a.transit, 'transit', toLonly)}
    ${rowBtn('－ 未兌現支出', a.out, 'out', toLonly)}
    ${rowBtn('± 帳本沒有的銀行項目', -a.onlySum, 'only', toTodo)}
    <div class="fx-adj-r tot"><span>＝ 調節後餘額</span><b>${nt(a.adjusted)}</b></div>
    <div class="fx-adj-r"><span>${a.hasBal ? '帳本餘額' : '帳本本月合計'}</span><b>${nt(a.ledgerBal)}</b></div>
    <div class="fx-adj-r" data-fx-diff="${a.diff}"><span>差額</span><b class="${a.diff ? 'neg' : 'ok'}">${nt(a.diff)}</b></div>
    <div class="fx-tagline"><span class="ssot-tag">系統試算</span> 由程式算，數字可下鑽</div></div>${card}`;
}
function fxFinAiSide() {
  return `<div class="aii"><div class="aii-note" data-aii-state="fin-owner">${svg('lock', 12)} 金流的事用月結助理問；金流對話不釘在物件上、也不能分享。</div><div class="fr-row"><button class="btn sm pri" type="button" ${bind('click', () => { S.fx.cSide = 'ai'; cfGo('close'); })}>${svg('sparkles', 12)} 開 ${esc(cfMonthLabel(cfMonth()))} 月結助理</button></div></div>`;
}
function fxSideSeg(key, opts) { return `<span class="ssot-seg fb-seg fx-sideseg" role="tablist" aria-label="右側面板">${opts.map(([k, nm]) => `<button type="button" role="tab" data-fx-side="${esc(key)}:${esc(k)}" aria-selected="${S.fx[key] === k}" class="${S.fx[key] === k ? 'on' : ''}" ${bind('click', () => { S.fx[key] = k; render(); })}>${nm}</button>`).join('')}</span>`; }
function fxViewSeg() {
  const cur = S.finRecon === 'inv' ? 'inv' : 'bank';
  return `<span class="ssot-seg fb-seg" role="tablist" aria-label="對帳對象" data-fx-recon-seg>${[['bank', '銀行'], ['inv', '發票']].map(([k, nm]) => `<button type="button" role="tab" aria-selected="${cur === k}" class="${cur === k ? 'on' : ''}" ${bind('click', () => { S.finRecon = k; render(); })}>${nm}</button>`).join('')}</span>`;
}
function fxBankView() {
  const m = cfMonth();
  const p = fxBankParts(m);
  const left = p.sug.length + p.only.length;
  const n = p.bank.length;
  const pct = k => (n ? Math.round(k / n * 1000) / 10 : 0);
  const bar = n ? `<div class="fx-bar" data-fx-bar aria-label="勾稽進度"><i class="ok" style="width:${pct(p.done.length)}%"></i><i class="sug" style="width:${pct(p.sug.length)}%"></i><i class="miss" style="width:${pct(p.only.length)}%"></i></div><span class="fx-chip ok">已勾稽 ${p.done.length}</span>${p.sug.length ? `<span class="fx-chip sug">建議 ${p.sug.length}</span>` : ''}${p.only.length ? `<span class="fx-chip miss">差異 ${p.only.length}</span>` : ''}` : '';
  const acts = `<div class="fb-acts">${fxViewSeg()}${p.locked ? '' : `<button class="btn sm" type="button" data-fx-import ${bind('click', () => fxImportPick())}>${svg('upload', 12)} 匯入銀行明細</button>${p.sug.length ? `<button class="btn sm pri" type="button" data-fx-acceptall ${bind('click', () => cfAcceptAll())}>${svg('check', 12)} 確認 ${p.sug.length} 筆建議</button>` : ''}`}</div>`;
  const cap = `${cfPeriodBar()}${p.locked ? ' · 已結帳，唯讀' : ''}`;
  const title = n ? `${n} 筆銀行明細，${left ? `還差 ${left} 筆` : '全部勾稽'}` : '還沒有銀行明細';
  const filters = ssotFilters({
    id: 'fxRecon',
    chips: [['todo', '待處理', left], ['done', '已勾稽', p.done.length], ['all', '全部', null]].map(([k, nm, c]) => ({ label: nm, count: c, on: S.fx.bF === k, onClick: () => { S.fx.bF = k; render(); } })),
    search: { value: S.fx.bQ, placeholder: '搜尋摘要或金額', onInput: v => { S.fx.bQ = v; render(); } }
  });
  const empty = n ? '' : `<div class="ssot-empty">先匯入 ${esc(cfMonthLabel(m))} 的銀行明細（CSV），系統會找出對得上的帳本列。${p.locked ? '' : `<div class="fr-row"><button class="btn sm pri" type="button" ${bind('click', () => fxImportPick())}>匯入銀行明細</button></div>`}</div>`;
  const side = `<aside class="ssot-insp fb-insp fx-side" aria-label="調節表" data-fx-side-recon>${fxSideSeg('side', [['adj', '調節表'], ['ai', svg('sparkles', 12) + ' AI']])}${S.fx.side === 'ai' ? fxFinAiSide() : fxAdjustPanel(p)}</aside>`;
  return `<div class="ssot-split open fb-page fx-page" data-fb-page="recon" data-fx-page="bank"><div class="ssot-main">
    <div class="om-head"><div><div class="ssot-cap">${cap}</div><h3 class="om-title">${esc(title)}</h3></div>${acts}</div>
    ${bar ? `<div class="fx-prog">${bar}</div>` : ''}${n ? filters + fxReconTable(p) : empty}${n ? fxLedgerOnly(p) : ''}
  </div>${side}</div>`;
}

/* ==================================================================
   二、F-14 銀行明細匯入（整頁預覽）＋欄位對應記憶
   ================================================================== */
const FX_IMP_MAX = 150;
const FX_FMT_KEY = 'finance.bankFormats';
const FX_ROLES = [
  ['d', '日期', /交易日|帳務日|記帳日|日期|date/i],
  ['t', '摘要', /摘要|說明|備註|附言|交易內容|description|memo/i],
  ['out', '支出', /支出|提款|支領|轉出金額|debit|withdraw/i],
  ['in', '存入', /存入|存款|轉入金額|收入|credit|deposit/i],
  ['amt', '金額', /^金額$|交易金額|amount/i],
  ['bal', '餘額', /餘額|結餘|balance/i]
];
const FX_BANKS = ['玉山', '國泰', '中信', '台新', '富邦', '第一', '合庫', '華南', '彰銀', '兆豐', '永豐', '土銀', '臺銀', '台銀', '郵局', '星展', '渣打', '元大', '凱基', '聯邦', '遠東', '新光', '上海', '王道', '將來', '樂天'];
/** 欄名只留文字：去掉 4 位以上的數字（帳號、卡號不會跟著被記住）。 */
const fxCleanName = s => String(s || '').replace(/\d[\d\s-]{3,}\d|\d{4,}/g, '').replace(/[*＊]+/g, '').trim().slice(0, 20);
const fxSig = header => header.map(h => fxCleanName(h).replace(/\s+/g, '')).join('|').slice(0, 300);
let FX_FMT_MEM = null;
function fxFormats() {
  const raw = FX_FMT_MEM != null ? FX_FMT_MEM : (typeof SETTINGS !== 'undefined' && SETTINGS && SETTINGS.personal && typeof SETTINGS.personal[FX_FMT_KEY] === 'string' ? SETTINGS.personal[FX_FMT_KEY] : '');
  try { const v = raw ? JSON.parse(raw) : []; return Array.isArray(v) ? v.filter(x => x && typeof x.sig === 'string' && x.map && typeof x.map === 'object') : []; } catch { return []; }
}
/** 記住這家銀行的格式：存個人設定（只影響自己、跨裝置）；只存欄名對應與銀行名。 */
async function fxSaveFormat(entry) {
  const clean = { sig: String(entry.sig).slice(0, 300), bank: fxCleanName(entry.bank).slice(0, 12), map: {} };
  FX_ROLES.forEach(([k]) => { if (entry.map[k]) clean.map[k] = fxCleanName(entry.map[k]); });
  const list = [clean, ...fxFormats().filter(x => x.sig !== clean.sig)].slice(0, 6);
  let value = JSON.stringify(list);
  while (value.length > 2000 && list.length > 1) { list.pop(); value = JSON.stringify(list); }
  if (typeof SETTINGS === 'undefined' || !SETTINGS || !SETTINGS.personal) { FX_FMT_MEM = value; return; }
  const prev = SETTINGS.personal[FX_FMT_KEY];
  SETTINGS.personal[FX_FMT_KEY] = value;
  try {
    const res = await fetch('/api/company/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: FX_FMT_KEY, value }) });
    if (!res.ok) throw new Error(String(res.status));
  } catch {
    SETTINGS.personal[FX_FMT_KEY] = prev;
    toast('銀行格式沒有記住（匯入的明細已存好）');
  }
}
async function fxReadText(file) {
  const buf = typeof file.arrayBuffer === 'function' ? await file.arrayBuffer() : await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(Error('讀不到這個檔案')); r.readAsArrayBuffer(file); });
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { /* 台灣網銀常見 Big5 */ }
  try { return new TextDecoder('big5').decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}
function fxImportPick() {
  if (!isOwner()) return deny();
  const input = doc.createElement('input');
  input.type = 'file';
  input.accept = '.csv,.txt';
  input.style.display = 'none';
  input.setAttribute('data-fx-file', '');
  root.append(input);
  input.onchange = async () => {
    const file = input.files && input.files[0];
    input.remove();
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw Error('檔案上限 2 MB');
      fxImportText(await fxReadText(file), file.name);
    } catch (e) { toast(esc(e.message)); }
  };
  input.click();
}
function fxImportText(text, fileName) {
  const rows = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim()).map(cfCsvCells);
  const hi = rows.findIndex(r => r.some(c => /交易日|帳務日|記帳日|日期|date/i.test(c)) && r.some(c => /金額|支出|存入|提款|amount|debit|credit/i.test(c)));
  if (hi < 0) throw Error('找不到欄名列。第一列需要欄名，例如：交易日,摘要,支出,存入,餘額');
  const header = rows[hi];
  const pre = rows.slice(0, hi).flat().join(' ') + ' ' + String(fileName || '');
  const sig = fxSig(header);
  const known = fxFormats().find(x => x.sig === sig) || null;
  const bank = (known && known.bank) || FX_BANKS.find(b => pre.includes(b)) || '';
  const acct = (pre.match(/(\d[\d-]{6,}\d)/) || [])[1];
  const map = {};
  if (known) FX_ROLES.forEach(([k]) => { const i = header.findIndex(h => fxCleanName(h) === known.map[k]); map[k] = i; });
  else {
    const used = new Set();
    FX_ROLES.forEach(([k, , re]) => { const i = header.findIndex((h, j) => !used.has(j) && re.test(h)); map[k] = i; if (i >= 0) used.add(i); });
    if (map.out >= 0 || map.in >= 0) map.amt = -1;
  }
  S.fx.imp = { file: fxMask(String(fileName || '銀行明細.csv')).slice(0, 60), bank, acct: acct ? '****' + acct.replace(/\D/g, '').slice(-4) : '', header, sig, known: !!known, map, raw: rows.slice(hi + 1) };
  S.fx.impMore = false;
  fxImportCompute();
  if (!S.fx.imp.rows.length) { S.fx.imp = null; throw Error('沒有讀到任何含日期與金額的列'); }
  render();
}
/** 帳號、卡號這類連續 6 位以上的數字，落庫或進紀錄前一律遮成 ****末四碼。 */
const fxMask = v => String(v ?? '').replace(/\d[\d\s-]{4,}\d/g, m => {
  const dd = m.replace(/\D/g, '');
  // 日期（2026-09、2026-09-12）不是帳號；連續 6 位以上數字、或帶分隔的 8 位以上數字才遮
  if (/^\d{4}-\d{1,2}(-\d{1,2})?$/.test(m.trim())) return m;
  return /\d{6,}/.test(m) || dd.length >= 8 ? '****' + dd.slice(-4) : m;
});
/**
 * 重複判斷用「多重集合」：資料庫裡同一筆舊列只能抵掉匯入檔的一列。
 * 有餘額時以「日期＋金額＋餘額」對；舊列沒有餘額（或檔案沒有餘額欄）時退回「日期＋金額＋摘要」。
 * 同一個檔案裡兩列一模一樣不自動判重複（同一天兩筆一樣的手續費是真的）。每列都可以手動改判。
 */
function fxImportCompute() {
  const imp = S.fx.imp;
  const { map, raw } = imp;
  imp.over = imp.over || {};
  const out = [];
  const used = new Set(DB.bank.filter(b => b.m).map(b => b.m));
  const taken = new Set();
  const pick = test => { const b = DB.bank.find(x => !taken.has(x.id) && test(x)); if (b) taken.add(b.id); return b || null; };
  raw.forEach(r => {
    const d = map.d >= 0 ? cfCsvDate(r[map.d]) : r.map(cfCsvDate).find(Boolean);
    if (!d) return;
    const amt = map.amt >= 0 ? cfCsvNum(r[map.amt]) : (map.in >= 0 ? cfCsvNum(r[map.in]) || 0 : 0) - (map.out >= 0 ? cfCsvNum(r[map.out]) || 0 : 0);
    if (!Number.isFinite(amt) || !amt) return;
    const t = fxMask(String((map.t >= 0 ? r[map.t] : '') || '銀行明細')).slice(0, 60);
    const balN = map.bal >= 0 ? cfCsvNum(r[map.bal]) : NaN;
    const bal = Number.isFinite(balN) && String(r[map.bal] || '').trim() !== '' ? Math.round(balN) : null;
    const i = out.length;
    const row = { i, d, t, amt: Math.round(amt), bal, st: 'new', why: '', ref: '', auto: 'new' };
    const same = x => x.d === d && x.amt === row.amt;
    const dup = bal != null ? pick(x => same(x) && Number.isFinite(x.bal) && x.bal === bal) || pick(x => same(x) && !Number.isFinite(x.bal) && x.t === t) : pick(x => same(x) && x.t === t);
    if (cfLocked(d.slice(0, 7))) { row.st = row.auto = 'block'; row.why = `${Number(d.slice(5, 7))} 月已結帳，這列不匯入`; }
    else if (dup) { row.st = row.auto = 'dup'; row.why = bal != null && Number.isFinite(dup.bal) ? '上次匯入已有（日期＋金額＋餘額相同）' : '上次匯入已有（日期＋金額＋摘要相同）'; row.ref = `${fbMd(dup.d)} ${dup.t} ${fxSigned(dup.amt)}`; }
    if (row.st !== 'block' && imp.over[i]) { row.st = imp.over[i]; row.why = row.st === 'new' ? '你改成要匯入' : '你改成略過'; }
    if (row.st === 'new') {
      const bd = Date.parse(d);
      const c = DB.txns.filter(x => !used.has(x.id) && x.amt === row.amt && Math.abs(Date.parse(x.d) - bd) <= 3 * 864e5).sort((a, b) => Math.abs(Date.parse(a.d) - bd) - Math.abs(Date.parse(b.d) - bd))[0];
      if (c) { used.add(c.id); row.sug = c.id; row.why = (imp.over[i] ? row.why + ' · ' : '') + '建議對到 ' + fxRef(c); }
    }
    out.push(row);
  });
  imp.rows = out;
}
/** 手動改判：重複 ↔ 要匯入（被擋的不能改：那個月已結帳）。 */
function fxImportFlip(i) {
  const imp = S.fx.imp, r = imp && imp.rows.find(x => x.i === i);
  if (!r || r.st === 'block') return;
  const next = r.st === 'new' ? 'dup' : 'new';
  if (next === r.auto) delete imp.over[i]; else imp.over[i] = next;
  fxImportCompute();
  render();
}
function fxImportMapPop(anchor, k) {
  const imp = S.fx.imp;
  const role = FX_ROLES.find(r => r[0] === k);
  fbPopOpen(anchor, `<div class="fb-pop-h">「${esc(role[1])}」用哪一欄？</div><div class="fb-menu" role="menu">${imp.header.map((h, i) => `<button type="button" role="menuitem" data-fx-mapto="${i}" class="${imp.map[k] === i ? 'on' : ''}" ${imp.map[k] === i ? 'data-fb-first' : ''} ${bind('click', () => { fbPopClose(); imp.map[k] = i; if ((k === 'out' || k === 'in') && i >= 0) imp.map.amt = -1; if (k === 'amt') { imp.map.out = -1; imp.map.in = -1; } imp.known = false; imp.over = {}; fxImportCompute(); render(); })}>${esc(fxCleanName(h) || '（第 ' + (i + 1) + ' 欄）')}</button>`).join('')}<button type="button" role="menuitem" ${bind('click', () => { fbPopClose(); imp.map[k] = -1; imp.known = false; imp.over = {}; fxImportCompute(); render(); })}>不用這一欄</button></div>`, 240);
}
function fxImportCommit() {
  const imp = S.fx.imp;
  if (!imp || !isOwner()) return deny();
  const fresh = imp.rows.filter(r => r.st === 'new');
  if (!fresh.length) return toast('沒有要新增的列');
  if (fresh.length > FX_IMP_MAX) return toast(`一次最多 ${FX_IMP_MAX} 列：請把檔案分成兩段匯入`);
  if (fresh.some(r => cfLocked(r.d.slice(0, 7)))) return toast('有列落在已結帳月份');
  const rows = fresh.map(r => ({ id: nid('BK'), d: r.d, t: fxMask(r.t), amt: r.amt, m: '', ...(r.bal != null ? { bal: r.bal } : {}) }));
  const months = [...new Set(rows.map(r => r.d.slice(0, 7)))].sort();
  const names = {};
  FX_ROLES.forEach(([k]) => { if (imp.map[k] >= 0) names[k] = imp.header[imp.map[k]]; });
  const fmt = { sig: imp.sig, bank: imp.bank, map: names };
  S.fx.imp = null;
  if (!months.includes(cfMonth())) S.cfMonth = months[months.length - 1];
  // 紀錄標題不用原始檔名（檔名常帶帳號）：寫「銀行 月份 匯入 N 列」。
  const label = `${imp.bank || '銀行'} ${months.map(x => Number(x.slice(5)) + ' 月').join('、')} 匯入 ${rows.length} 列`;
  commit('create', '銀行明細', fxMask(label), () => {
    DB.bank.push(...rows);
    return [`匯入 ${rows.length} 列（撤銷時整次一起回復）`, '同額、日期差 3 日內的帳本列會出現在「建議」'];
  }, () => { const ids = new Set(rows.map(r => r.id)); DB.bank = DB.bank.filter(b => !ids.has(b.id)); });
  fxSaveFormat(fmt);
}
function fxImportView() {
  const imp = S.fx.imp;
  const n = k => imp.rows.filter(r => r.st === k).length;
  const fresh = n('new'), tooMany = fresh > FX_IMP_MAX;
  const chip = ([k, lb]) => {
    const i = imp.map[k];
    if (i == null || i < 0) return '';
    return `<button type="button" class="fx-map" data-fx-map="${k}" title="點一下改對應" ${bind('click', (event, el) => fxImportMapPop(el, k))}>${esc(fxCleanName(imp.header[i]) || '第 ' + (i + 1) + ' 欄')} → ${esc(k === 'out' || k === 'in' || k === 'amt' ? '金額' + (k === 'amt' ? '' : k === 'out' ? '（支出為負）' : '（存入為正）') : k === 'bal' ? '對帳用餘額' : lb)}</button>`;
  };
  const unmapped = FX_ROLES.filter(([k]) => !(imp.map[k] >= 0) && !(k === 'amt' && (imp.map.out >= 0 || imp.map.in >= 0)) && !((k === 'out' || k === 'in') && imp.map.amt >= 0));
  const label = [imp.bank ? imp.bank : '這家銀行', imp.acct].filter(Boolean).join(' ');
  const shown = S.fx.impMore ? imp.rows : (() => { const keep = []; let news = 0; imp.rows.forEach(r => { if (r.st !== 'new' || news < 6) { keep.push(r); if (r.st === 'new') news++; } }); return keep; })();
  const rest = imp.rows.length - shown.length;
  const st = { new: ['新增', 'ok'], dup: ['重複', 'mute'], block: ['被擋', 'miss'] };
  const rowHtml = r => `<tr class="ssot-r fx-imp-${r.st}" data-fx-imp="${r.st}" data-fx-impi="${r.i}"><td>${r.st === 'block' ? `<span class="fx-chip ${st[r.st][1]}">${st[r.st][0]}</span>` : `<button type="button" class="fx-chip act2 ${st[r.st][1]}" data-fx-flip="${r.i}" title="${r.st === 'new' ? '點一下改成略過' : '點一下改成要匯入'}" ${bind('click', () => fxImportFlip(r.i))}>${st[r.st][0]}</button>`}</td><td>${esc(fbDay(r.d))}</td><td class="k" title="${esc(r.t)}">${esc(r.t)}</td><td class="num">${fxSigned(r.amt)}</td><td class="num">${r.bal == null ? '<span class="ssot-dim">—</span>' : nt(r.bal)}</td><td class="fx-why${r.st === 'block' ? ' neg' : ''}"${r.ref ? ` title="${esc('對到：' + r.ref)}"` : ''}>${r.sug ? svg('link', 12) + ' ' : ''}${esc(r.why)}</td></tr>`;
  return `<div class="fb-page fx-page" data-fb-page="recon" data-fx-page="import"><div class="om-head"><div><div class="ssot-cap">匯入銀行明細</div><h3 class="om-title">${esc(imp.file)} · ${esc(label)} · ${imp.rows.length} 列</h3></div>
    <div class="fb-acts"><button class="btn sm" type="button" data-fx-impcancel ${bind('click', () => { S.fx.imp = null; render(); })}>取消</button><button class="btn sm pri" type="button" data-fx-impgo ${fresh && !tooMany ? '' : 'disabled'} ${bind('click', () => fxImportCommit())}>匯入 ${fresh} 筆</button></div></div>
    <div class="fx-mapbar" data-fx-mapbar><span class="ssot-dim">欄位對應：</span>${FX_ROLES.map(chip).join('')}${unmapped.length ? `<span class="fx-unmap">${unmapped.map(([k, lb]) => `<button type="button" class="fx-map off" data-fx-map="${k}" ${bind('click', (event, el) => fxImportMapPop(el, k))}>${esc(lb)}：未對應</button>`).join('')}</span>` : ''}<span class="sp"></span><span class="fx-fmt" data-fx-fmt="${imp.known ? 'known' : 'new'}">${esc(imp.bank || '這家銀行')}格式 · ${imp.known ? '已記住' : '匯入時記住'}</span></div>
    <div class="fx-impsum"><span class="fx-chip ok">新增 ${fresh}</span><span class="fx-chip mute">重複，略過 ${n('dup')}</span>${n('block') ? `<span class="fx-chip miss">被擋 ${n('block')}</span>` : ''}<span class="sp"></span><span class="ssot-dim${tooMany ? ' neg' : ''}">${tooMany ? `這批新增 ${fresh} 列，超過每批 ${FX_IMP_MAX} 列：請分兩段匯入` : `每批最多 ${FX_IMP_MAX} 列；撤銷時整次匯入一起回復`}</span></div>
    <div class="ssot-tbl-wrap"><table class="tbl ssot-tbl fx-tbl" data-fx-imptbl aria-label="匯入預覽"><thead><tr><th>結果</th><th>日期</th><th>摘要</th><th class="num">金額</th><th class="num">餘額</th><th>說明</th></tr></thead><tbody>${shown.map(rowHtml).join('')}${rest > 0 ? `<tr class="fx-more"><td colspan="6"><button type="button" class="fr-link" ${bind('click', () => { S.fx.impMore = true; render(); })}>… 另外 ${rest} 列${imp.rows.slice(shown.length).every(r => r.st === 'new') ? '（都是新增）' : ''}</button></td></tr>` : ''}</tbody></table></div></div>`;
}

/* ==================================================================
   三、F-15 發票：建議配對（規則）＋用途建議（規則，紫色）＋檢查器
   ================================================================== */
const fxInvKey = x => String(x.taxId || '').trim() || String(x.party || '').trim();
/** 用途建議（規則，不呼叫模型）：同供應商上次的用途 → 對到（或建議對到）的帳本列：類別＋專案。 */
function fxUseSuggest(i, sugT) {
  if (!i || i.dir !== 'purchase' || i.st === 'void') return null;
  const k = fxInvKey(i);
  const prev = k ? DB.invoices.filter(x => x !== i && x.id !== i.id && x.usage && fxInvKey(x) === k && x.d <= i.d).sort((a, b) => (a.d < b.d ? 1 : -1))[0] : null;
  if (prev) return { text: prev.usage, why: `同供應商上次的用途（${fbMd(prev.d)} …${String(prev.no).slice(-4)}）` };
  const t = TX(i.m) || sugT || null;
  if (t) return { text: [t.cat, String(t.p || '').startsWith('PRJ') ? fbProjShort(t.p) : '公司'].filter(Boolean).join('・'), why: '依對到的帳本列：類別＋專案' };
  return null;
}
finSuggestUsage = function (i) { const s = fxUseSuggest(i); return s ? s.text : ''; };
/* 匯出用途 CSV：已確認與建議分開標，抄回 Simpany 前看得出哪些還沒確認。 */
finExportUsage = function () {
  const m = cfMonth();
  const list = DB.invoices.filter(i => i.dir === 'purchase' && i.d.slice(0, 7) === m && i.st !== 'void');
  if (!list.length) return toast('這個月沒有進項發票');
  const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const sugBy = Object.fromEntries(finInvSuggest(m).map(s => [s.i.id, s.t]));
  const csv = '﻿' + [['發票日期', '發票號碼', '賣方名稱', '含稅金額', '發票用途', '狀態'], ...list.map(i => { const s = fxUseSuggest(i, sugBy[i.id]); return [i.d, i.no, i.party, i.total, i.usage || (s ? s.text : ''), i.usage ? '已確認' : s ? '建議（未確認）' : '尚未填']; })].map(r => r.map(q).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = doc.createElement('a');
  a.href = url; a.download = `發票用途_${m}.csv`;
  root.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
/** 確認建議配對（含用途）：一次 commit。 */
function fxInvAccept(ids) {
  if (!isOwner()) return deny();
  const m = cfMonth();
  if (cfLocked(m)) return toast(cfMonthLabel(m) + ' 已結帳');
  const list = finInvSuggest(m).filter(s => !ids || ids.includes(s.i.id));
  if (!list.length) return toast('沒有可以確認的建議');
  const uses = list.map(s => { const d = S.fx.iUse[s.i.id]; const sg = fxUseSuggest(s.i, s.t); return s.i.dir === 'purchase' && !s.i.usage ? String(d != null ? d : sg ? sg.text : '').trim().slice(0, 60) : null; });
  const was = list.map(s => ({ tax: s.t.tax, usage: s.i.usage }));
  list.forEach(s => delete S.fx.iUse[s.i.id]);
  commit('update', '發票勾稽', `確認 ${list.length} 筆配對`, () => {
    list.forEach((s, k) => { s.i.m = s.t.id; s.t.tax = s.i.tax; if (uses[k]) s.i.usage = uses[k]; });
    return [`${list.length} 張發票勾稽`, uses.filter(Boolean).length ? `用途 ${uses.filter(Boolean).length} 張一起記下（抄回 Simpany 用）` : '稅額記到對應的交易'];
  }, () => list.forEach((s, k) => { s.i.m = ''; s.t.tax = was[k].tax; s.i.usage = was[k].usage; }));
}
function fxInvSaveUse(id) {
  const i = DB.invoices.find(x => x.id === id);
  if (!isOwner() || !i) return deny();
  const el = root.querySelector(`[data-fx-use="${CSS.escape(id)}"]`);
  const v = String(el ? el.value : S.fx.iUse[id] || '').trim().slice(0, 60);
  const was = i.usage;
  delete S.fx.iUse[id];
  commit('update', '發票用途', i.no, () => { i.usage = v; return ['記下用途，可以匯出後抄回 Simpany']; }, () => { i.usage = was; });
}
function fxInvPickPop(anchor, i) {
  const used = new Set(DB.invoices.filter(x => x.m).map(x => x.m));
  const sign = i.dir === 'sales' ? 1 : -1;
  const cands = DB.txns.filter(t => !used.has(t.id) && Math.sign(t.amt) === sign).sort((x, y) => Math.min(Math.abs(Math.abs(x.amt) - i.net), Math.abs(Math.abs(x.amt) - i.total)) - Math.min(Math.abs(Math.abs(y.amt) - i.net), Math.abs(Math.abs(y.amt) - i.total))).slice(0, 12);
  if (!cands.length) return toast('帳本裡沒有可配對的交易');
  fbPopOpen(anchor, `<div class="fb-pop-h">對到哪一列？（${esc(i.party || i.no)} 含稅 ${nt(i.total)}）</div><div class="fb-menu" role="menu">${cands.map((t, k) => `<button type="button" role="menuitem" data-fx-ipick="${esc(t.id)}" ${k ? '' : 'data-fb-first'} ${bind('click', () => { fbPopClose(); finInvAccept(i.id, t.id); })}>${svg('link', 12)} ${esc(fxRef(t))} <small>${esc(fbMd(t.d))} · ${nt(t.amt)}</small></button>`).join('')}</div>`, 320);
}
const FX_INV_TABS = [['todo', '待處理'], ['done', '已勾稽'], ['purchase', '進項'], ['sales', '銷項'], ['void', '作廢']];
function fxInvView() {
  const m = cfMonth();
  const all = DB.invoices.filter(i => i.d && i.d.slice(0, 7) === m).sort((a, b) => (a.d < b.d ? 1 : -1));
  const sug = finInvSuggest(m);
  const sugBy = new Map(sug.map(s => [s.i.id, s]));
  const valid = all.filter(i => i.st !== 'void');
  const matched = valid.filter(i => i.m);
  const pend = valid.filter(i => !i.m);
  const f = S.fx.iF, dir = S.fx.iDir;
  const pick = list => list.filter(i => !dir || i.dir === dir);
  const groups = [];
  const sugL = pick(pend.filter(i => sugBy.has(i.id))), noL = pick(pend.filter(i => !sugBy.has(i.id))), doneL = pick(matched), voidL = pick(all.filter(i => i.st === 'void'));
  if (f === 'todo') { if (sugL.length) groups.push(['建議配對', sugL, '（金額相同、日期差 7 日內）']); if (noL.length) groups.push(['待配對', noL, '（找不到同額的帳本列）']); if (doneL.length) groups.push(['已勾稽', doneL, '']); if (voidL.length) groups.push(['作廢', voidL, '']); }
  else if (f === 'done') groups.push(['已勾稽', doneL, '']);
  else if (f === 'void') groups.push(['作廢', voidL, '']);
  else { const ds = all.filter(i => i.dir === f); groups.push([f === 'sales' ? '銷項' : '進項', ds, '']); }
  const sel = S.fx.iSel ? all.find(i => i.id === S.fx.iSel) : null;
  const row = i => {
    const s = sugBy.get(i.id), t = i.m ? TX(i.m) : null, v = i.st === 'void';
    const us = !v && i.dir === 'purchase' ? fxUseSuggest(i, s && s.t) : null;
    const led = v ? '<span class="ssot-dim">—</span>' : t ? `<span class="fx-led done">${esc(fxRef(t))}</span>` : s ? `<button type="button" class="fx-led rule" title="${esc('規則：' + s.why + ' · 不是 AI')}" ${bind('click', (event, el) => { event.stopPropagation(); fxInvPickPop(el, i); })}>${svg('link', 12)} ${esc(fxRef(s.t))}</button>` : `<button type="button" class="fx-led miss" ${bind('click', (event, el) => { event.stopPropagation(); fxInvPickPop(el, i); })}>找配對</button>`;
    const use = v || i.dir !== 'purchase' ? '<span class="ssot-dim">—</span>' : i.usage ? `<span class="fx-use done" title="${esc(i.usage)}">${esc(i.usage)}</span>` : us ? `<span class="fx-use sug" data-fx-usesug="${esc(i.id)}" title="${esc('建議（' + us.why + '）· 確認時一起寫入')}">${svg('sparkles', 12)} ${esc(us.text)}</span>` : '<span class="ssot-dim">—</span>';
    return `<tr class="ssot-r fx-ir${S.fx.iSel === i.id ? ' on' : ''}${v ? ' void' : ''}" data-fx-inv="${esc(i.id)}" ${bind('click', event => { if (event.target.closest('button,input')) return; S.fx.iSel = S.fx.iSel === i.id ? '' : i.id; S.fx.iUnAsk = ''; render(); })}><td>${esc(fbDay(i.d))}</td><td><span class="fx-dir ${v ? 'void' : i.dir}">${v ? '作廢' : i.dir === 'sales' ? '銷' : '進'}</span></td><td class="fx-no" title="${esc(i.no)}">…${esc(String(i.no).slice(-4))}</td><td class="k" title="${esc(i.party || '')}">${esc(i.party || '')}</td><td class="num">${nt(i.total)}</td><td>${led}</td><td>${use}</td></tr>`;
  };
  const body = groups.map(([lb, list, ex]) => `<tr class="ssot-g fx-g"><td colspan="7"><span>${esc(lb)} · ${list.length}${esc(ex)}</span></td></tr>${list.map(row).join('')}`).join('') || `<tr><td colspan="7"><div class="ssot-empty">沒有符合的發票</div></td></tr>`;
  const tabs = ssotFilters({
    id: 'fxInv',
    chips: FX_INV_TABS.map(([k, nm]) => ({ label: nm, count: k === 'todo' ? pend.length : k === 'done' ? matched.length : null, on: f === k, onClick: () => { S.fx.iF = k; render(); } })),
    drops: [{ label: '方向', value: dir, valueLabel: dir === 'sales' ? '銷項' : dir === 'purchase' ? '進項' : '', options: [{ v: '', label: '全部' }, { v: 'purchase', label: '進項' }, { v: 'sales', label: '銷項' }], onPick: v => { S.fx.iDir = v; render(); } }]
  });
  const pc = all.filter(i => i.dir === 'purchase').length, sc = all.filter(i => i.dir === 'sales').length;
  const invLocked = cfLocked(m);
  const acts = `<div class="fb-acts">${fxViewSeg()}<button class="btn sm" type="button" data-fx-invimport ${bind('click', () => finImportInvoices())}>${svg('download', 12)} 匯入 Simpany 匯出檔</button>${sug.length && !invLocked ? `<button class="btn sm pri" type="button" data-fx-invall ${bind('click', () => fxInvAccept())}>${svg('check', 12)} 確認 ${sug.length} 筆配對</button>` : ''}<button class="btn sm" type="button" aria-label="更多" data-fx-invmore ${bind('click', (event, el) => fbMenu(el, [{ label: '匯出用途 CSV', ic: 'download', run: () => finExportUsage() }]))}>${svg('list', 13)}</button></div>`;
  const title = all.length ? `發票：${valid.length} 張中 ${matched.length} 張已對到帳本` : '還沒有發票';
  const empty = all.length ? '' : `<div class="ssot-empty">在 Simpany「稅務申報 → 電子進項管家」或「電子發票 → 發票列表」按匯出，把檔案（CSV 或 XLSX）匯進來。<div class="fr-row"><button class="btn sm pri" type="button" ${bind('click', () => finImportInvoices())}>匯入 Simpany 匯出檔</button></div></div>`;
  const side = `<aside class="ssot-insp fb-insp fx-side" aria-label="發票檢查器" data-fx-side-inv>${fxSideSeg('iSide', [['insp', '檢查器'], ['ai', svg('sparkles', 12) + ' AI']])}${S.fx.iSide === 'ai' ? fxFinAiSide() : sel ? fxInvInsp(sel, sugBy.get(sel.id)) : '<div class="ssot-dim">點一張發票看稅額明細、建議對到哪一列與用途</div>'}</aside>`;
  return `<div class="ssot-split open fb-page fx-page" data-fb-page="recon" data-fx-page="inv"><div class="ssot-main">
    <div class="om-head"><div><div class="ssot-cap">${cfPeriodBar()} · 進項 ${pc} 張 · 銷項 ${sc} 張</div><h3 class="om-title">${esc(title)}</h3></div>${acts}</div>
    ${all.length ? tabs + `<div class="ssot-tbl-wrap"><table class="tbl ssot-tbl fx-tbl fx-fixed" data-fx-invtbl aria-label="發票"><colgroup><col style="width:62px"><col style="width:50px"><col style="width:66px"><col><col style="width:80px"><col style="width:25%"><col style="width:21%"></colgroup><thead><tr><th>日期</th><th>方向</th><th>號碼</th><th>對象</th><th class="num">含稅</th><th>對到帳本</th><th>用途</th></tr></thead><tbody>${body}</tbody></table></div>` : empty}
  </div>${side}</div>`;
}
function fxInvInsp(i, s) {
  const t = i.m ? TX(i.m) : null, v = i.st === 'void', ro = v || cfLocked(String(i.d).slice(0, 7));
  const us = fxUseSuggest(i, s && s.t);
  const kv = (l, h) => `<dt>${esc(l)}</dt><dd>${h}</dd>`;
  const draft = S.fx.iUse[i.id];
  const val = draft != null ? draft : i.usage || (us ? us.text : '');
  const isSug = draft == null && !i.usage && !!us;
  const ask = S.fx.iUnAsk === i.id;
  const match = v ? '' : t
    ? `<div class="fb-sec"><div class="fb-sec-h">已對到</div><div class="fx-rule">${svg('link', 12)} ${esc(fxRef(t))} · ${esc(fbMd(t.d))} ${nt(t.amt)}</div>${ro ? '' : ask ? `<div class="fb-confirm" role="alertdialog" aria-label="確認解除"><p>解除後這張回到待處理，交易上的稅額一起拿掉。</p><div class="fr-row"><button class="btn sm" type="button" ${bind('click', () => { S.fx.iUnAsk = ''; render(); })}>取消</button><button class="btn sm dgr" type="button" ${bind('click', () => { S.fx.iUnAsk = ''; finInvUnmatch(i.id); })}>確認解除</button></div></div>` : `<div class="fr-row"><button class="btn sm" type="button" data-fx-iunmatch ${bind('click', () => { S.fx.iUnAsk = i.id; render(); })}>解除</button></div>`}</div>`
    : `<div class="fb-sec"><div class="fb-sec-h">建議對到</div>${s ? `<div class="fx-rule sugbox">${esc(fxRef(s.t))} · ${esc(fbMd(s.t.d))} ${nt(s.t.amt)}<br><small>${esc(s.why)} · 規則判斷（不是猜）</small></div>` : '<div class="ssot-dim">找不到同額、日期差 7 日內的帳本列</div>'}</div>`;
  const use = i.dir === 'purchase' && !ro ? `<div class="fb-sec"><div class="fb-sec-h">用途（抄回 Simpany）</div><label class="fx-usein${isSug ? ' sug' : ''}">${isSug ? svg('sparkles', 12) : ''}<input class="om-in" data-fx-use="${esc(i.id)}" value="${esc(val)}" maxlength="60" aria-label="用途" ${isSug ? `title="${esc('建議（' + us.why + '）')}"` : ''} ${bind('input', (event, el) => { S.fx.iUse[i.id] = el.value; el.parentElement.classList.remove('sug'); })} ${bind('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); if (t || !s) fxInvSaveUse(i.id); else fxInvAccept([i.id]); } })}></label></div>` : '';
  const btns = ro ? (v ? '' : `<div class="ssot-dim">${esc(cfMonthLabel(String(i.d).slice(0, 7)))}已結帳：發票的勾稽與用途唯讀</div>`) : `<div class="fr-row fx-ibtns">${!t && s ? `<button class="btn sm pri" type="button" data-fx-iconfirm ${bind('click', () => fxInvAccept([i.id]))}>${svg('check', 12)} 確認這張</button>` : i.dir === 'purchase' ? `<button class="btn sm pri" type="button" data-fx-isave ${bind('click', () => fxInvSaveUse(i.id))}>${svg('check', 12)} 記下用途</button>` : ''}${t ? '' : `<button type="button" class="fr-link" ${bind('click', (event, el) => fxInvPickPop(el, i))}>另找一列</button>`}</div>`;
  return `<div class="fb-ih"><h4>${esc(i.no)}</h4><span class="fx-dir ${v ? 'void' : i.dir}">${v ? '作廢' : i.dir === 'sales' ? '銷項' : '進項'}</span></div>
    <dl class="ssot-kv fb-kv">${kv('對象', `${esc(i.party || '—')}${i.taxId ? `<span class="ssot-dim">（統編 ${String(i.taxId).replace(/\D/g, '').length} 碼）</span>` : ''}`)}${kv('未稅', nt(i.net))}${kv('稅額', nt(i.tax))}${kv('含稅', nt(i.total))}${kv('來源', i.dir === 'sales' ? 'Simpany 發票列表 匯出' : 'Simpany 電子進項管家 匯出')}</dl>
    ${match}${use}${btns}<div class="ssot-dim fx-foot">「匯出用途 CSV」在表頭的更多選單</div>`;
}
/* 對帳頁路由：銀行／發票；匯入預覽整頁。 */
cfReconView = function () {
  if (!isOwner()) return cfBoundary('對帳由負責人處理', '對帳涉及公司整體現金部位，依契約 §18 僅負責人可檢視。');
  if (S.fx.imp) return fxImportView();
  return S.finRecon === 'inv' ? fxInvView() : fxBankView();
};

/* ==================================================================
   四、F-16 月結：條件表＋異常說明＋右側紀錄／月結助理
   ================================================================== */
/* CASH-13：收件、代墊、待歸帳 同一件事只算一次（核准前的報帳與它的收件是同一張單）。 */
const fxBaseChecks = cfChecks;
cfChecks = function (m) {
  const list = fxBaseChecks(m);
  const intake = DB.intake.filter(x => (x.d || '').slice(0, 7) === m && (x.st === 'draft' || x.st === 'unfiled'));
  const ids = new Set(intake.map(x => x.reimb).filter(Boolean));
  const pending = DB.reimb.filter(r => (r.d || '').slice(0, 7) === m && r.st === '已送' && !ids.has(r.id));
  const n = intake.length + pending.length;
  return list.map(c => (c.l === '收件與代墊都已處理' ? { ...c, l: '收件、代墊、待歸帳都處理完', n: 0, of: n, go: 'inbox', ok: n === 0, items: [...intake.map(x => x.t), ...pending.map(r => r.t)] } : c));
};
function fxCheckGo(c) {
  const l = c.l;
  if (/歸屬/.test(l)) return ['帳本', () => cfGo('ledger')];
  if (/憑證/.test(l) && /附/.test(l)) return ['憑證庫 · 缺憑證', () => { S.fb.vF = 'miss'; cfGo('vault'); }];
  if (/銀行/.test(l)) return ['對帳', () => { S.finRecon = 'bank'; cfGo('recon'); }];
  if (/收件/.test(l)) return ['收件匣', () => cfGo('inbox')];
  if (/發票/.test(l)) return ['對帳 · 發票', () => { S.finRecon = 'inv'; cfGo('recon'); }];
  if (/異常/.test(l)) return ['下方異常', () => { const el = root.querySelector('[data-fx-finds]'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }];
  if (/里程碑/.test(l)) return ['專案', () => cfGo('project')];
  if (/紙本/.test(l)) return ['財務節奏', () => cfGo('rhythm')];
  return ['前往', () => cfGo(c.go || 'ledger')];
}
function fxCheckTip(m, c) {
  const l = c.l;
  const tx = DB.txns.filter(t => t.d && t.d.slice(0, 7) === m);
  let items = [];
  if (/歸屬/.test(l)) items = tx.filter(t => !t.p).map(t => t.t);
  else if (/憑證/.test(l) && /附/.test(l)) items = tx.filter(t => !(t.v || []).length).map(t => t.t);
  else if (/銀行/.test(l)) items = DB.bank.filter(b => b.d.slice(0, 7) === m && !b.m).map(b => b.t);
  else if (/異常/.test(l)) items = finFindings(m).filter(f => f.sev === 'high' && !f.answer).map(f => f.title);
  else if (c.items) items = c.items;
  return items.length ? '還差：' + items.slice(0, 6).join('、') + (items.length > 6 ? ` 等 ${items.length} 筆` : '') : '';
}
function fxCheckRow(m, c, locked) {
  const optional = c.ok && /發票/.test(c.l) && !c.of;
  const left = c.inverse || /收件/.test(c.l) ? c.of : Math.max(0, (c.of || 0) - (c.n || 0));
  const high = /高嚴重度/.test(c.l);
  const chip = c.ok ? (optional ? '<span class="fx-chip mute">選填</span>' : '<span class="fx-chip ok">完成</span>') : `<span class="fx-chip ${high ? 'miss' : /發票/.test(c.l) ? 'mute' : 'warn'}">還差 ${left}</span>`;
  const prog = c.inverse || /收件/.test(c.l) ? (c.of ? `還有 ${c.of} 筆` : '—') : c.of ? `${c.n} / ${c.of}` : esc(c.empty || '—');
  const [lb, go] = fxCheckGo(c);
  const tip = c.ok ? '' : fxCheckTip(m, c);
  return `<tr class="ssot-r fx-ck${c.ok ? ' ok' : ''}" data-fx-check="${esc(c.l)}"${tip ? ` title="${esc(tip)}"` : ''}><td class="fx-box">${c.ok ? svg('checkCircle', 16) : '<span class="fx-empty"></span>'}</td><td class="k" title="${esc(c.l)}">${esc(c.l)}${/發票/.test(c.l) ? '（選填）' : ''}</td><td class="num">${prog}</td><td>${chip}</td><td>${locked && c.ok ? '' : `<button type="button" class="fx-go" ${bind('click', go)}>${svg('chevronRight', 12)} ${esc(lb)}</button>`}</td></tr>`;
}
function fxFindRows(m, locked) {
  // 未說明的先列（最多 FIN_MAX_Q 項），已說明的全部留在下面：寫過的說明不會被擠出畫面。
  const all = finFindings(m), open = all.filter(f => !f.answer), shown = [...open.slice(0, FIN_MAX_Q), ...all.filter(f => f.answer)];
  const fid = id => id.replace(/[^\w-]/g, '_');
  const firstOpen = (open[0] || {}).id;
  const sev = { high: ['高', 'miss'], mid: ['中', 'warn'], low: ['低', 'mute'] };
  const save = (f, el) => {
    const v = String(el.value || '').trim();
    if (v === String(f.answer || '').trim()) { S.fx.cEdit = ''; return render(); }
    S.fx.cEdit = '';
    finAnswer(m, f.id);
  };
  const cell = f => {
    if (locked) return f.answer ? `<span class="fx-ans">${svg('file', 12)} ${esc(f.answer)}</span>` : '<span class="ssot-dim">（未說明）</span>';
    if (f.answer && S.fx.cEdit !== f.id) return `<button type="button" class="fx-ans" data-fx-ans="${esc(f.id)}" title="${esc(person(f.by) + ' 已說明 · 點一下改')}" ${bind('click', () => { S.fx.cEdit = f.id; render(); setTimeout(() => { const el = getById('finAns_' + fid(f.id)); if (el) el.focus(); }, 0); })}>${svg('file', 12)} ${esc(f.answer)}</button>`;
    return `<input class="om-in fx-ansin" id="finAns_${fid(f.id)}" data-fx-ansin="${esc(f.id)}" value="${esc(f.answer)}" maxlength="300" placeholder="${f.id === firstOpen ? '例如：利息收入，補入帳' : '寫一句…'}" aria-label="說明 ${esc(f.title)}" ${bind('keydown', (event, el) => { if (event.isComposing) return; if (event.key === 'Enter') { event.preventDefault(); save(f, el); } else if (event.key === 'Escape') { event.preventDefault(); S.fx.cEdit = ''; render(); } })} ${bind('change', (event, el) => save(f, el))}>`;
  };
  return `<div class="fx-sub" data-fx-finds><div class="fx-sub-h">異常說明 · 高嚴重度要說明才能鎖</div>${all.length ? `<div class="ssot-tbl-wrap"><table class="tbl ssot-tbl fx-tbl fx-finds fx-fixed"><colgroup><col style="width:40px"><col><col style="width:86px"><col style="width:40%"></colgroup><thead><tr><th></th><th>規則挑到的異常</th><th class="num">金額</th><th>一句話說明（就地寫）</th></tr></thead><tbody>${shown.map(f => `<tr class="ssot-r${f.sev === 'high' && !f.answer ? ' fx-need' : ''}" data-fx-find="${esc(f.id)}"><td><span class="fx-chip ${sev[f.sev][1]}">${sev[f.sev][0]}</span></td><td class="k" title="${esc(f.rule + '：' + f.title)}">${esc(f.title)}</td><td class="num">${f.amount ? fxSigned(f.amount) : '—'}</td><td>${cell(f)}</td></tr>`).join('')}</tbody></table></div>${all.length > shown.length ? `<div class="ssot-dim">另有 ${all.length - shown.length} 項，先處理上面這些</div>` : ''}` : '<div class="ssot-empty">這個月沒有挑到異常</div>'}</div>`;
}
function fxCloseLog() {
  const items = [];
  DB.periods.forEach(p => {
    let closes = 0, reopened = false;
    (p.log || []).forEach(l => {
      const at = typeof l.at === 'number' ? l.at : Date.parse(l.at);
      if (l.action === 'close') { closes++; items.push({ id: p.id, at, kind: reopened ? 'reclose' : 'close', v: closes, by: l.by }); }
      else if (l.action === 'reopen') { reopened = true; items.push({ id: p.id, at, kind: 'reopen', reason: l.reason || '', by: l.by }); }
    });
  });
  // 時間壞掉的紀錄不丟掉：排在最後、標「時間不明」
  return items.sort((a, b) => (Number.isFinite(b.at) ? b.at : -Infinity) - (Number.isFinite(a.at) ? a.at : -Infinity)).slice(0, 12);
}
function fxStamp(ms) { if (!Number.isFinite(ms)) return '時間不明'; const d = new Date(ms + 8 * 3600e3); return `${d.getUTCMonth() + 1}/${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; }
function fxRecordsSide(m) {
  const log = fxCloseLog();
  const snaps = DB.periods.flatMap(p => (p.snapshots || []).map(s => ({ id: p.id, s }))).sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : b.s.v - a.s.v)).slice(0, 8);
  const lb = { close: '鎖定', reclose: '再鎖定', reopen: '解鎖' };
  return `<div class="fx-sec"><h4>鎖定之後</h4><p class="ssot-dim">日期、摘要、專案、類別、金額、代收付六欄唯讀；仍可加註、補憑證。解鎖要寫原因。</p></div>
    <div class="fx-sec" data-fx-log><div class="fb-sec-h">月結紀錄</div>${log.length ? log.map(x => `<div class="fx-tl ${x.kind}"><i></i><div><b>${Number(x.id.slice(5))} 月 ${lb[x.kind]}</b><small>${x.kind === 'reopen' ? '原因：' + esc(x.reason) : (() => { const s = (DB.periods.find(p => p.id === x.id)?.snapshots || [])[x.v - 1]; return s ? `快照 v${s.v}${s.v > 1 ? '（已更正）' : ''}` : '—'; })()}</small></div><em>${esc(fxStamp(x.at))}</em></div>`).join('') : '<div class="ssot-dim">還沒有月結紀錄</div>'}</div>
    <div class="fx-sec" data-fx-reports><div class="fb-sec-h">月結報告（快照只新增）</div>${snaps.length ? snaps.map(({ id, s }) => `<div class="fx-rep">${svg('file', 13)}<span>${Number(id.slice(5))} 月${s.v > 1 ? '（更正）' : ''} · v${s.v}</span><button type="button" class="fr-link" data-fx-report="${esc(id)}:${s.v}" ${bind('click', () => finOpenReport(id, s.v))}>列印 / PDF</button></div>`).join('') : `<div class="ssot-dim">鎖定 ${Number(m.slice(5))} 月時，會把當下的數字、異常說明與紀律指標存成第 1 版報告。</div>`}</div>`;
}
cfCloseView = function () {
  if (!isOwner()) return cfBoundary('月結由負責人處理', '月結會把整個月的帳鎖起來交給會計師。');
  if (S.fx.view === 'vat') return fxVatView();
  const m = cfMonth(), locked = cfLocked(m);
  const checks = cfChecks(m), left = checks.filter(c => !c.ok).length;
  const mo = Number(m.slice(5));
  const due = frMonthAdd(m, 1);
  const cap = `${cfPeriodBar()} · ${locked ? '已鎖定' : `${Number(due.slice(5))}/${FIN_CLOSE_DAY} 前鎖定`}`;
  const title = locked ? `${mo} 月已鎖定` : left ? `鎖帳前還差 ${left} 項` : '可以鎖定了';
  const st = finAi(m);
  const startAi = () => { S.fx.cSide = 'ai'; if (!st.started && !locked) finAiStart(m); else render(); };
  let acts;
  if (locked) acts = `<div class="fb-acts"><button class="btn sm" type="button" data-fx-reopen ${bind('click', () => { if (S.fx.cAsk === 'reopen') { cfReopen(); if (!cfLocked(m)) S.fx.cAsk = ''; return; } S.fx.cAsk = 'reopen'; render(); setTimeout(() => { const el = getById('cfReopenWhy'); if (el) el.focus(); }, 0); })}>${svg('lock', 12)} 解鎖 ${mo} 月</button></div>`;
  else acts = `<div class="fb-acts"><button class="btn sm" type="button" data-fx-lock ${left ? `disabled title="先完成條件表的 ${left} 項"` : ''} ${bind('click', () => { S.fx.cAsk = 'lock'; render(); })}>${svg('lock', 12)} 鎖定 ${mo} 月${left ? `（還差 ${left}）` : ''}</button><button class="btn sm pri" type="button" data-fx-aistart ${bind('click', startAi)}>${svg('sparkles', 12)} 讓 AI 帶我結</button></div>`;
  let ask = '';
  if (!locked && S.fx.cAsk === 'lock' && !left) ask = `<div class="cf-confirm fx-ask" role="alertdialog" aria-label="確認鎖定">${svg('warn', 13)}<span>鎖定後 ${esc(cfMonthLabel(m))} 的交易六欄唯讀，解鎖需要填原因並留下紀錄；同時存一份月結報告快照。</span><button class="btn sm" type="button" ${bind('click', () => { S.fx.cAsk = ''; render(); })}>取消</button><button class="btn sm pri" type="button" data-fx-lockok ${bind('click', () => { S.fx.cAsk = ''; cfLock(); })}>確認鎖定</button></div>`;
  if (locked && S.fx.cAsk === 'reopen') ask = `<div class="cf-reopen fx-ask" role="alertdialog" aria-label="解鎖">${svg('warn', 13)}<input id="cfReopenWhy" class="om-in" maxlength="200" placeholder="解鎖原因（必填，會留在月結紀錄）" aria-label="解鎖原因"><button class="btn sm" type="button" ${bind('click', () => { S.fx.cAsk = ''; render(); })}>取消</button><button class="btn sm pri" type="button" data-fx-reopenok ${bind('click', () => { cfReopen(); if (!cfLocked(m)) S.fx.cAsk = ''; })}>確認解鎖</button></div>`;
  const hasData = DB.txns.some(t => t.d && t.d.slice(0, 7) === m) || DB.bank.some(b => b.d.slice(0, 7) === m) || cfPeriod(m);
  const table = `<div class="ssot-tbl-wrap"><table class="tbl ssot-tbl fx-tbl fx-checks fx-fixed" data-fx-checks aria-label="鎖帳前要成立"><colgroup><col style="width:36px"><col><col style="width:88px"><col style="width:78px"><col style="width:128px"></colgroup><thead><tr><th></th><th>鎖帳前要成立</th><th class="num">進度</th><th></th><th>去處理</th></tr></thead><tbody>${checks.map(c => fxCheckRow(m, c, locked)).join('')}</tbody></table></div>`;
  const side = `<aside class="ssot-insp fb-insp fx-side" aria-label="月結" data-fx-side-close>${fxSideSeg('cSide', [['log', '紀錄'], ['ai', '月結助理']])}${S.fx.cSide === 'ai' ? fxAiTab(m) : fxRecordsSide(m)}</aside>`;
  return `<div class="ssot-split open fb-page fx-page" data-fb-page="close" data-fx-page="close"><div class="ssot-main">
    <div class="om-head"><div><div class="ssot-cap">${cap}</div><h3 class="om-title">${esc(title)}</h3></div>${acts}</div>${ask}
    ${hasData ? table + fxFindRows(m, locked) : `<div class="ssot-empty">${esc(cfMonthLabel(m))} 還沒有可結帳的項目：帳本有交易之後，這裡會列出鎖帳前要完成的事。</div>`}
  </div>${side}</div>`;
};

/* ==================================================================
   五、F-17 月結助理（右側分頁；伺服器路徑與預算沿用 finance-close-ai）
   ================================================================== */
/** CASH-12：補入帳的類別只能是清單內。模型給的字先對應到清單。 */
function fxCatOf(c) {
  const s = String(c || '');
  if (CATS.includes(s)) return s;
  if (/利息|收入|退稅|入帳/.test(s)) return '收入';
  if (/手續費|金流|匯費|轉帳/.test(s)) return '金流';
  if (/工具|訂閱|軟體|雲端|主機/.test(s)) return '工具';
  if (/外包/.test(s)) return '外包';
  if (/素材|授權/.test(s)) return '素材';
  if (/廣告|媒體/.test(s)) return '媒體';
  if (/場地|租/.test(s)) return '場地';
  return '其他';
}
const fxBaseMerge = finAiMerge;
finAiMerge = function (m, actions) {
  return fxBaseMerge(m, (actions || []).map(a => (a && a.type === 'adopt_bank' ? { ...a, category: fxCatOf(a.category) } : a)));
};
const fxBaseApply = finAiApply;
finAiApply = function (m) {
  const st = finAi(m);
  Object.values(st.plan).forEach(a => { if (a.type === 'adopt_bank') a.category = fxCatOf(a.category); });
  return fxBaseApply(m);
};
/** 預覽模式不連伺服器：用盤點排一份示範題卡（不呼叫模型、不寫帳）。 */
function fxDemoReply(m, input) {
  const s = finAiState(m), st = finAi(m);
  const asked = st.demoAsked || (st.demoAsked = {});
  if (input && input.questionId) asked[input.questionId] = input.text || '是';
  const qs = [], acts = [];
  s.bankSuggest.forEach(x => acts.push({ type: 'accept_bank', bankId: x.bankId, txnId: x.txnId }));
  s.bankOnly.forEach(b => {
    const id = 'adopt-' + b.bankId;
    if (asked[id] === '是') acts.push({ type: 'adopt_bank', bankId: b.bankId, category: b.amt > 0 ? '收入' : '金流', title: b.t });
    else if (!asked[id]) qs.push({ id, kind: 'yesno', text: `${fbMd(b.d)} ${b.t} ${fxSigned(b.amt)} 帳本沒有｜要補一筆「${b.amt > 0 ? '收入' : '金流'} · 公司層級」嗎？` });
  });
  if (s.paper.length && !asked.mail) qs.push({ id: 'mail', kind: 'mail', text: `${Number(m.slice(5))} 月紙本憑證 ${s.paper.length} 張寄了嗎？` });
  else if (asked.mail === '今天寄出') acts.push({ type: 'mail', txnIds: s.paper.map(p => p.id), sentOn: TODAY });
  s.findings.filter(f => !f.answer && f.sev === 'high' && !/^A1:/.test(f.id)).forEach(f => {
    const id = 'f-' + f.id;
    if (asked[id]) acts.push({ type: 'answer', findingId: f.id, text: asked[id] });
    else qs.push({ id, kind: 'text', findingId: f.id, text: `${f.title}——這是什麼？一句話說明就好。` });
  });
  const uploads = [];
  if (s.uploads.monthEnded && !s.uploads.bank) uploads.push({ kind: 'bank', text: `${Number(m.slice(5))} 月銀行對帳單 CSV` });
  if (!s.uploads.purchase && !s.uploads.sales) uploads.push({ kind: 'invoice', text: '（選填）Simpany 匯出檔' });
  if (s.vat && !s.vat.filled) uploads.push({ kind: 'vat401', text: '（選填）401 PDF' });
  const left = s.checks.filter(c => !c.ok).length;
  if (!qs.length && !s.locked) acts.push({ type: 'lock' });
  return { say: `${Number(m.slice(5))} 月還差 ${left} 項。我先把能做的排進清單${qs.length ? `，有 ${Math.min(2, qs.length)} 題要問你${qs.length > 2 ? `（還有 ${qs.length - 2} 題排隊）` : ''}` : ''}。`, questions: qs, uploads, actions: acts, done: false };
}
const fxBaseSend = finAiSend;
finAiSend = async function (m, input) {
  if (typeof OP_LIVE !== 'undefined' && OP_LIVE) return fxBaseSend(m, input);
  const st = finAi(m);
  st.started = true;
  if (input && input.text) st.msgs.push({ who: 'me', text: input.text });
  st.reply = fxDemoReply(m, input);
  st.msgs.push({ who: 'ai', text: st.reply.say });
  finAiMerge(m, st.reply.actions);
  st.demo = true;
  render();
};
function fxAiBasis(m, a) {
  if (a.type === 'accept_bank' || a.type === 'adopt_bank') { const b = DB.bank.find(x => x.id === a.bankId); return b ? `依據：銀行明細 ${fbMd(b.d)} ${b.t} ${fxSigned(b.amt)}${a.type === 'accept_bank' ? ' · 規則：同額、日期差 3 日內' : ''}` : ''; }
  if (a.type === 'accept_invoice') return '依據：規則（同額、日期差 7 日內）';
  if (a.type === 'answer') return '依據：你剛回答的';
  if (a.type === 'lock') return '全部條件成立才會鎖';
  return '';
}
function fxAiTab(m) {
  const st = finAi(m), locked = cfLocked(m);
  const qs = (st.reply && st.reply.questions) || [];
  const shown = qs.slice(0, 2);
  const plan = Object.values(st.plan);
  const lastAi = [...st.msgs].reverse().find(x => x.who === 'ai');
  const fid = finAiQid;
  const quick = (q, labels) => labels.map((t, k) => `<button class="btn sm${k ? '' : ' pri-soft'}" type="button" data-fx-quick="${esc(t)}" ${st.busy ? 'disabled' : ''} ${bind('click', () => finAiQuick(m, fid(q), t))}>${esc(t)}</button>`).join('');
  const card = (q, k) => `<div class="fx-q" data-fx-q="${esc(q.id)}"><b>第 ${k + 1} 題 · ${esc(q.text)}</b>${q.kind === 'yesno' ? `<div class="fr-row">${quick(q, ['是', '否'])}</div><input type="hidden" id="finAiQ_${fid(q)}">` : q.kind === 'mail' ? `<div class="fr-row">${quick(q, ['今天寄出', '還沒寄'])}</div><input type="hidden" id="finAiQ_${fid(q)}">` : `<div class="fx-qin"><input class="om-in" id="finAiQ_${fid(q)}" placeholder="${q.kind === 'vat' ? '例如：115000, 5750, 40000, 2000' : '一句話回答'}" aria-label="${esc(q.text)}" ${bind('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); finAiAnswer(m, fid(q)); } })}><button class="btn sm pri" type="button" ${st.busy ? 'disabled' : ''} ${bind('click', () => finAiAnswer(m, fid(q)))}>回答</button></div>`}${k === shown.length - 1 && qs.length > shown.length ? `<small class="ssot-dim" data-fx-queue>還有 ${qs.length - shown.length} 題排隊</small>` : ''}</div>`;
  const ups = (st.reply && st.reply.uploads) || [];
  const must = ups.filter(u => u.kind === 'bank' && !/選填/.test(u.text)), opt = ups.filter(u => !must.includes(u));
  const upBox = locked ? '' : `<button type="button" class="fx-up" data-fx-up ${bind('click', () => finAiPick(m))}>${svg('upload', 14)}<span>${must.length ? `<b>需要你上傳：${esc(must.map(u => u.text).join('、'))}（必要）</b>` : '<b>上傳檔案</b>'}<small>${opt.length ? esc(opt.map(u => u.text.replace(/^（選填[^）]*）/, '')).join('、')) + '（選填）' : '銀行對帳單 CSV、Simpany 匯出檔、401 PDF'}</small></span></button>`;
  const planBox = plan.length ? `<div class="fx-plan" data-fx-plan><div class="fb-sec-h">確認後會做的事 · ${plan.length} 項（現在還沒寫進帳）</div>${plan.map(a => `<div class="fx-pi" title="${esc(fxAiBasis(m, a))}">${svg('check', 13)}<span>${esc(finAiLabel(m, a))}</span>${a.type === 'adopt_bank' ? `<button type="button" class="fx-pill sm" data-fx-plancat="${esc(a.bankId)}" ${bind('click', (event, el) => fbCatPop(el, { current: a.category, title: '補入帳類別（清單固定）', onPick: v => { a.category = v; render(); } }))}>${esc(a.category)}</button>` : ''}</div>`).join('')}
    <button class="btn pri fx-apply" type="button" data-fx-apply ${st.busy ? 'disabled' : ''} ${bind('click', () => finAiApply(m))}>${svg('check', 13)} 確認並完成（${plan.length} 項）</button></div>` : '';
  const intro = `<p class="ssot-dim fx-aiintro">AI 問、你答；最後你按一次確認</p>`;
  if (!st.started) return intro + `<div class="fx-aistart">${locked ? `<div class="ssot-dim">${esc(cfMonthLabel(m))}已鎖定</div>` : `<button class="btn sm pri" type="button" data-fx-aigo ${bind('click', () => finAiStart(m))}>${svg('sparkles', 12)} 讓 AI 帶我結 ${Number(m.slice(5))} 月</button>`}</div>`;
  return intro + `${lastAi ? `<div class="fx-say"><span class="fx-av">AI</span><p>${esc(lastAi.text)}${st.demo ? ' <span class="ssot-tag">示範</span>' : ''}</p></div>` : ''}${st.busy ? '<div class="ssot-dim">整理中…</div>' : ''}${shown.map(card).join('')}${upBox}${planBox}`;
}

/* ==================================================================
   六、F-18 401 勾稽（雙月；從節奏表進入）
   ================================================================== */
/* AI 線（第 18 輪）介接點：fin401SetReader(async ({ month, file }) => ({ values, cites }))
   values：{ sales, salesTax, purchase, purchaseTax, payable, credit }；
   cites：{ <key>: { page, quote, box:[x,y,w,h]|null } }（#49：box 不可信就給 null，畫面改顯示頁碼＋原文引句）。
   讀到的數字先存成「待確認」（月結紀錄 vat.ai），負責人按「確認 401 數字」才成為 401 表的數字。 */
let FIN_401_READER = null;
function fin401SetReader(fn) { FIN_401_READER = typeof fn === 'function' ? fn : null; }
const FX_VAT_ROWS = [['sales', '銷售額（未稅）', '銷售額'], ['salesTax', '銷項稅額', '銷項稅額'], ['purchase', '進項（未稅）', '進項'], ['purchaseTax', '進項稅額', '進項稅額'], ['payable', '應納（退）稅額', '應納稅額']];
const FX_VAT_REASONS = ['開票時間差', '代收付'];
/* 401 對照改成 after 的五列；差異原因沿用舊鍵（sales-inv 等）讀回來，不會不見。 */
finVatRows = function (m) {
  if (!finIsVatMonth(m)) return null;
  const vat = finPeriodRec(m)?.vat || {};
  if (vat.sales == null && vat.purchase == null) return null;
  const ours = fxVatOurs(m), notes = vat.notes || {};
  const old = { sales: ['sales-inv', 'sales-ledger'], salesTax: ['salesTax-inv'], purchase: ['purchase-inv'], purchaseTax: ['purchaseTax-inv'], payable: [] };
  return FX_VAT_ROWS.map(([key, l]) => {
    const filed = vat[key] == null || vat[key] === '' ? null : Number(vat[key]);
    const o = ours[key];
    const diff = filed == null || o == null ? 0 : filed - o;
    return { key, l, filed, ours: o, diff, note: notes[key] || old[key].map(k => notes[k]).find(Boolean) || '' };
  });
};
function fxVatOurs(m) {
  const ms = finVatMonths(m), inMs = d => ms.includes(String(d || '').slice(0, 7));
  const inv = dir => DB.invoices.filter(i => inMs(i.d) && i.dir === dir && i.st !== 'void');
  const sum = (list, k) => (list.length ? list.reduce((a, i) => a + (Number(i[k]) || 0), 0) : null);
  const s = inv('sales'), p = inv('purchase');
  const income = DB.txns.filter(t => inMs(t.d) && t.amt > 0 && !t.pass).reduce((a, t) => a + t.amt, 0);
  const salesTax = sum(s, 'tax'), purchaseTax = sum(p, 'tax');
  return { sales: s.length ? sum(s, 'net') : income, salesTax, purchase: sum(p, 'net'), purchaseTax, payable: salesTax == null && purchaseTax == null ? null : (salesTax || 0) - (purchaseTax || 0), src: { sales: s.length ? `銷項發票 ${s.length} 張` : '帳本收入（不含代收代付）', salesTax: `銷項發票 ${s.length} 張`, purchase: `進項發票 ${p.length} 張`, purchaseTax: `進項發票 ${p.length} 張`, payable: '銷項稅額 − 進項稅額' } };
}
const fxRawNum = v => String(v ?? '').replace(/[,\s]/g, '').replace(/[−–]/g, '-');
const fxFmtNum = v => { const r = fxRawNum(v); return r !== '' && Number.isFinite(Number(r)) ? Math.round(Number(r)).toLocaleString('en-US') : r; };
function fxVatLatest() { const m = TODAY.slice(0, 7); return Number(m.slice(5)) % 2 === 0 ? frMonthAdd(m, -2) : frMonthAdd(m, -1); }
function fxVatRun(m) { return (DB.finRuns || []).find(r => r.rule === 'FR-vat' && r.period === m) || null; }
function fxVatNote(m, key, text) {
  finEditPeriod(m, '401 差異原因', rec => { rec.vat = { ...rec.vat, notes: { ...(rec.vat.notes || {}), [key]: String(text || '').trim().slice(0, 200) } }; }, ['差異原因已記下']);
}
/** 確認 401 數字：草稿（手改）＞ AI 待確認 ＞ 原本的數字；節奏那一期有上傳檔就一起標完成（同一筆命令）。 */
function fxVatConfirm(m) {
  if (!isOwner()) return deny();
  const rec0 = finPeriodRec(m), vat0 = (rec0 && rec0.vat) || {}, ai = vat0.ai && !vat0.ai.confirmed ? vat0.ai.values || {} : {};
  const num = v => (v == null || String(v).trim() === '' ? null : Math.round(Number(fxRawNum(v))));
  const next = {};
  FX_VAT_ROWS.forEach(([k]) => { const d = S.fx.vD[m + ':' + k]; next[k] = num(d !== undefined ? d : ai[k] !== undefined ? ai[k] : vat0[k]); });
  if (Object.values(next).some(v => v != null && !Number.isFinite(v))) return toast('請填數字');
  if (next.sales == null && next.purchase == null) return toast('至少填銷售額或進項');
  const run = fxVatRun(m);
  const runPrev = run ? JSON.parse(JSON.stringify(run)) : null;
  const before = rec0 ? JSON.parse(JSON.stringify(rec0)) : null;
  FX_VAT_ROWS.forEach(([k]) => delete S.fx.vD[m + ':' + k]);
  commit('update', '月結', `401 數字 · ${Number(finVatMonths(m)[0].slice(5))}–${Number(m.slice(5))} 月`, () => {
    const rec = finEnsurePeriod(m);
    rec.vat = { ...rec.vat, ...next, by: DB.me, at: Date.now(), ...(rec.vat.ai ? { ai: { ...rec.vat.ai, confirmed: true } } : {}) };
    if (run && run.file && run.st !== 'done') DB.finRuns = DB.finRuns.map(r => (r.id === run.id ? { ...r, st: 'done', on: TODAY, at: Date.now(), by: DB.me } : r));
    return ['401 數字已確認', '差異列要寫原因，封帳時一起定版'];
  }, () => {
    if (before) Object.assign(finPeriodRec(m), before); else DB.periods = DB.periods.filter(p => p.id !== m);
    if (runPrev) DB.finRuns = DB.finRuns.map(r => (r.id === runPrev.id ? runPrev : r));
  });
}
async function fxVatRead(m) {
  if (!isOwner()) return deny();
  if (!FIN_401_READER) return toast('AI 讀 401 還沒開放：先照 401 表填數字');
  const run = fxVatRun(m);
  if (!run || !run.file) return toast('先在財務節奏上傳這一期的 401 表');
  try {
    S.fx.vBusy = true; render();
    const r = await FIN_401_READER({ month: m, file: run.file });
    const values = {};
    FX_VAT_ROWS.concat([['credit']]).forEach(([k]) => { const v = r && r.values ? Number(r.values[k]) : NaN; if (Number.isFinite(v)) values[k] = Math.round(v); });
    const cites = {};
    Object.entries((r && r.cites) || {}).forEach(([k, c]) => { if (c && typeof c === 'object') cites[k] = { page: Number(c.page) || null, quote: String(c.quote || '').slice(0, 120), box: Array.isArray(c.box) && c.box.length === 4 && c.box.every(Number.isFinite) ? c.box : null }; });
    finEditPeriod(m, 'AI 讀 401 表（待確認）', rec => { rec.vat = { ...rec.vat, ai: { values, cites, at: Date.now(), confirmed: false, file: run.file } }; }, ['AI 讀到的數字標紫色，確認後才算數']);
  } catch (e) { toast(esc((e && e.message) || 'AI 沒有讀出來')); } finally { S.fx.vBusy = false; render(); }
}
function fxVatView() {
  const m = S.fx.vM && Number(S.fx.vM.slice(5)) % 2 === 0 ? S.fx.vM : fxVatLatest();
  S.fx.vM = m;
  const ms = finVatMonths(m);
  const rec = finPeriodRec(m), vat = (rec && rec.vat) || {};
  const ai = vat.ai && !vat.ai.confirmed ? vat.ai : null;
  const ours = fxVatOurs(m), notes = vat.notes || {};
  const old = { sales: ['sales-inv', 'sales-ledger'], salesTax: ['salesTax-inv'], purchase: ['purchase-inv'], purchaseTax: ['purchaseTax-inv'], payable: [] };
  const valOf = k => { const d = S.fx.vD[m + ':' + k]; if (d !== undefined) return { v: d, src: 'draft' }; if (ai && ai.values && ai.values[k] != null) return { v: ai.values[k], src: 'ai' }; return { v: vat[k] == null ? '' : vat[k], src: 'filed' }; };
  const diffOf = (v, o) => { const r = fxRawNum(v); return r === '' || o == null || !Number.isFinite(Number(r)) ? null : Number(r) - o; };
  const periods = [0, 1, 2].map(k => frMonthAdd(fxVatLatest(), -2 * k)).filter(x => x >= '2020-01');
  const label = x => `${Number(finVatMonths(x)[0].slice(5))}–${Number(x.slice(5))} 月`;
  const seg = `<span class="ssot-seg fb-seg" role="tablist" aria-label="申報期" data-fx-vatseg>${periods.map(x => `<button type="button" role="tab" aria-selected="${x === m}" class="${x === m ? 'on' : ''}" ${bind('click', () => { S.fx.vM = x; S.fx.vOther = ''; render(); })}>${label(x)}</button>`).join('')}</span>`;
  const rows = FX_VAT_ROWS.map(([k, l]) => {
    const { v, src } = valOf(k), o = ours[k], d = diffOf(v, o);
    const note = notes[k] || old[k].map(x => notes[x]).find(Boolean) || '';
    const cite = ai && ai.cites && ai.cites[k];
    const reason = d ? (S.fx.vOther === k
      ? `<input class="om-in fx-vother" data-fx-vother="${k}" maxlength="200" value="${esc(FX_VAT_REASONS.includes(note) ? '' : note)}" placeholder="寫原因，Enter 記下" aria-label="差異原因" ${bind('keydown', (event, el) => { if (event.isComposing) return; if (event.key === 'Enter') { event.preventDefault(); S.fx.vOther = ''; fxVatNote(m, k, el.value); } else if (event.key === 'Escape') { S.fx.vOther = ''; render(); } })}>`
      : note && !FX_VAT_REASONS.includes(note) ? `<button type="button" class="fx-ans" data-fx-vnote="${k}" title="點一下改" ${bind('click', () => { S.fx.vOther = k; render(); setTimeout(() => { const el = root.querySelector('[data-fx-vother]'); if (el) el.focus(); }, 0); })}>${svg('file', 12)} ${esc(note)}</button>` : `<span class="fx-reasons">${FX_VAT_REASONS.map(r => `<button type="button" class="fx-rc${note === r ? ' on' : ''}" data-fx-reason="${k}:${esc(r)}" ${bind('click', () => fxVatNote(m, k, r))}>${esc(r)}</button>`).join('')}${note && !FX_VAT_REASONS.includes(note) ? `<button type="button" class="fx-rc on txt" title="${esc(note)}" ${bind('click', () => { S.fx.vOther = k; render(); })}>${svg('file', 11)} ${esc(note)}</button>` : `<button type="button" class="fx-rc" data-fx-reason="${k}:other" ${bind('click', () => { S.fx.vOther = k; render(); setTimeout(() => { const el = root.querySelector('[data-fx-vother]'); if (el) el.focus(); }, 0); })}>其他…</button>`}</span>`) : '';
    const goOurs = k === 'sales' && !DB.invoices.some(i => finVatMonths(m).includes(i.d.slice(0, 7)) && i.dir === 'sales') ? () => { S.cfMonth = m; S.fb.lF = 'income'; cfGo('ledger'); } : () => { S.cfMonth = m; S.finRecon = 'inv'; cfGo('recon'); };
    return `<tr class="ssot-r fx-vr${S.fx.vHi === k ? ' on' : ''}${d ? ' diff' : ''}" data-fx-vat="${k}"><td class="k">${esc(l)}</td><td class="num"><label class="fx-vin ${src}"${cite ? ` title="${esc(`AI 讀取：第 ${cite.page || '?'} 頁「${cite.quote}」· 待確認`)}"` : ''}>${src === 'ai' ? svg('sparkles', 12) : ''}<input class="om-in num" inputmode="numeric" data-fx-vatin="${k}" value="${esc(fxFmtNum(v))}" size="${Math.max(6, fxFmtNum(v).length + 1)}" aria-label="401 表 ${esc(l)}" ${bind('input', (event, el) => { S.fx.vD[m + ':' + k] = fxRawNum(el.value); el.parentElement.className = 'fx-vin draft'; const ok = root.querySelector('[data-fx-vatok]'); if (ok) { ok.disabled = false; ok.removeAttribute('title'); } const td = el.closest('tr').querySelector('[data-fx-vdiff]'); const dd = diffOf(fxRawNum(el.value), o); if (td) { td.textContent = dd == null ? '—' : dd ? fxSigned(dd) : '一致'; td.classList.toggle('neg', !!dd); } })}></label></td>
      <td class="num"><button type="button" class="fx-ours" title="${esc(ours.src[k] + ' · 點一下看是哪幾列')}" ${bind('click', goOurs)}>${o == null ? '<span class="ssot-dim">未匯入</span>' : nt(o)}</button></td><td class="num ${d ? 'neg' : ''}" data-fx-vdiff>${d == null ? '—' : d ? fxSigned(d) : '一致'}</td><td>${reason}</td></tr>`;
  }).join('');
  const diffN = FX_VAT_ROWS.filter(([k]) => diffOf(valOf(k).v, ours[k])).length;
  const unexplained = FX_VAT_ROWS.filter(([k]) => diffOf(valOf(k).v, ours[k]) && !(notes[k] || old[k].map(x => notes[x]).find(Boolean))).length;
  const anyVal = FX_VAT_ROWS.some(([k]) => String(valOf(k).v ?? '').trim() !== '');
  const pending = !!ai || FX_VAT_ROWS.some(([k]) => S.fx.vD[m + ':' + k] !== undefined);
  const title = !anyVal ? '401 勾稽：還沒有 401 表的數字' : diffN ? `401 勾稽：${diffN} 列有差異${unexplained ? '要寫原因' : '，原因都寫了'}` : '401 勾稽：和我們的帳一致';
  const acts = `<div class="fb-acts">${seg}<button class="btn sm pri" type="button" data-fx-vatok ${pending && anyVal ? '' : 'disabled title="改了數字或 AI 讀到數字之後才需要確認"'} ${bind('click', () => fxVatConfirm(m))}>${svg('check', 12)} 確認 401 數字</button></div>`;
  const run = fxVatRun(m);
  const srcFile = (run && run.file) || (vat.ai && vat.ai.file) || null;
  const roc = Number(m.slice(0, 4)) - 1911;
  const form = FX_VAT_ROWS.concat([['credit', '留抵稅額', '留抵稅額']]).map(([k, , short]) => {
    const { v, src } = k === 'credit' ? { v: ai && ai.values && ai.values.credit != null ? ai.values.credit : vat.credit, src: ai ? 'ai' : 'filed' } : valOf(k);
    const cite = ai && ai.cites && ai.cites[k];
    const boxed = src === 'ai' && cite && cite.box;
    return `<button type="button" class="fx-pdf-r${S.fx.vHi === k ? ' on' : ''}" data-fx-pdf="${k}" ${bind('click', () => { S.fx.vHi = k; render(); const tr = root.querySelector(`[data-fx-vat="${k}"]`); if (tr && tr.scrollIntoView) tr.scrollIntoView({ block: 'center' }); })}><span>${esc(short)}</span><b class="${boxed ? 'box' : src === 'ai' ? 'ai' : ''}">${v == null || v === '' ? '—' : nt(Number(v))}</b>${src === 'ai' && cite && !cite.box && cite.quote ? `<small class="fx-cite">第 ${esc(String(cite.page || '?'))} 頁：「${esc(cite.quote)}」</small>` : ''}</button>`;
  }).join('');
  const side = S.fx.vSide === 'ai'
    ? `<div class="aii"><div class="aii-note" data-aii-state="fin-owner">${svg('lock', 12)} 金流對話不釘在物件上、也不能分享。</div><div class="fr-row"><button class="btn sm pri" type="button" data-fx-vatread ${FIN_401_READER && run && run.file && !S.fx.vBusy ? '' : 'disabled'} ${bind('click', () => fxVatRead(m))}>${svg('sparkles', 12)} 讓 AI 讀 401 表</button></div><div class="ssot-dim">${FIN_401_READER ? (run && run.file ? '讀到的數字先標紫色待確認，按「確認 401 數字」才算數' : '先在財務節奏上傳這一期的 401 表') : 'AI 讀 401 還沒開放：先照 401 表填數字'}</div></div>`
    : `<div class="fx-pdf" data-fx-pdfform><div class="fx-pdf-h"><b>營業人銷售額與稅額申報書（401）</b><small>所屬年月：${roc} 年 ${label(m)}</small></div>${form}</div>
      <div class="ssot-dim fx-foot">${ai ? '紫框＝AI 讀取位置（附原文），點一下跳到那一列' : '點一格跳到那一列'}</div>
      <div class="ssot-dim fx-foot">${srcFile ? `來源：Simpany 稅務申報 → 檔案管理（${esc(fbMd((run && run.file ? run.on : '') || String(srcFile.at || TODAY).slice(0, 10)))} 上傳）<button type="button" class="fr-link" ${bind('click', () => cfOpenFile(srcFile))}>看原檔</button>` : `還沒上傳這一期的 401 表 <button type="button" class="fr-link" ${bind('click', () => cfGo('rhythm'))}>去財務節奏上傳</button>`}</div>`;
  return `<div class="ssot-split open fb-page fx-page" data-fb-page="close" data-fx-page="vat"><div class="ssot-main">
    <div class="om-head"><div><div class="ssot-cap">雙月 · Simpany 申報 · 我們對帳（${label(m)}）</div><h3 class="om-title">${esc(title)}</h3></div>${acts}</div>
    <div class="ssot-tbl-wrap"><table class="tbl ssot-tbl fx-tbl fx-vat" data-fx-vattbl aria-label="401 勾稽"><thead><tr><th>項目</th><th class="num">401 表</th><th class="num">我們的帳</th><th class="num">差異</th><th>原因（就地選或寫）</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="ssot-dim fx-foot">「我們的帳」由帳本與已匯入的發票算出，點數字看是哪幾列</div>${ai ? '<div class="fx-legend"><span class="fx-chip ai">AI 讀取 · 待確認</span><span class="ssot-dim">＝從 401 PDF 讀到、你還沒確認</span></div>' : ''}
  </div><aside class="ssot-insp fb-insp fx-side" aria-label="401 表" data-fx-side-vat>${fxSideSeg('vSide', [['pdf', '401 表'], ['ai', svg('sparkles', 12) + ' AI']])}${side}</aside></div>`;
}
