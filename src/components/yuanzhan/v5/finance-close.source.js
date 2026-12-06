/* ==================================================================
   RES-044：月結擴充（帳務 · 月結）
   - FIN-1 異常問答：固定規則挑出異常，負責人逐題說明；高嚴重度沒說明就不能鎖帳
   - FIN-3 封帳快照：每次鎖帳存一份報告快照（只新增不改寫），可開成可列印的月結報告
   - 紙本憑證寄件：紙本收據要寄給記帳士（Simpany），月結時記下寄出了哪些
   - FIN-4 401 勾稽：雙數月填入 Simpany 401 表的數字，和帳本、發票做差異表
   規則只用看得懂的條件；數字由程式算，AI 不碰。
   ================================================================== */
if (!Array.isArray(DB.invoices)) DB.invoices = [];

const FIN_SEV_RANK = { high: 3, mid: 2, low: 1 };
const FIN_SEV_LB = { high: '高', mid: '中', low: '低' };
const FIN_SEV_CHIP = { high: 'c-d', mid: 'c-w', low: 'c-n' };
const FIN_MAX_Q = 10;
/** 紙本憑證的種類。電子發票由 Simpany 自動同步，不必寄。 */
const FIN_PAPER = ['收據', '紙本發票', '紙本'];
const FIN_CLOSE_DAY = 10; // Owner 2026-12-04：每月 10 日前封上個月的帳

function finMonthOf(d) { return String(d || '').slice(0, 7); }
function finPrevMonths(m, n) {
  const [y, mo] = m.split('-').map(Number), out = [];
  for (let i = 1; i <= n; i++) { const t = new Date(Date.UTC(y, mo - 1 - i, 1)); out.push(t.toISOString().slice(0, 7)); }
  return out;
}
/** 紀錄上的時間（毫秒或 ISO 字串）→ YYYY-MM-DD；壞掉的回空字串，不讓整個鎖帳或報告失敗。 */
function finDayOf(at) {
  const t = typeof at === 'number' ? at : Date.parse(String(at || ''));
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : '';
}
function finNextMonth(m) { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7); }
function finTx(m) { return DB.txns.filter(t => finMonthOf(t.d) === m); }
function finInv(m, dir) { return DB.invoices.filter(i => finMonthOf(i.d) === m && i.st !== 'void' && (!dir || i.dir === dir)); }
function finIsPaper(t) { return (t.v || []).some(v => FIN_PAPER.includes(v)); }
function finPeriodRec(m) { return DB.periods.find(p => p.id === m); }
function finEnsurePeriod(m) {
  let rec = finPeriodRec(m);
  if (!rec) { rec = { id: m, st: 'open', by: '', at: 0, checklist: [], log: [], findings: [], snapshots: [], mailing: {}, vat: {}, reports: [] }; DB.periods.push(rec); }
  if (!Array.isArray(rec.findings)) rec.findings = [];
  if (!Array.isArray(rec.snapshots)) rec.snapshots = [];
  if (!rec.mailing || typeof rec.mailing !== 'object') rec.mailing = {};
  if (!rec.vat || typeof rec.vat !== 'object') rec.vat = {};
  if (!Array.isArray(rec.reports)) rec.reports = [];
  return rec;
}
/** 改月結紀錄的共用入口：沒有紀錄就建一筆 open 的，撤銷時整筆還原。 */
function finEditPeriod(m, label, mutate, effects) {
  if (!isOwner()) return deny();
  const existed = !!finPeriodRec(m);
  const before = existed ? JSON.parse(JSON.stringify(finPeriodRec(m))) : null;
  commit('update', '月結', label, () => { mutate(finEnsurePeriod(m)); return effects; }, () => {
    if (before) Object.assign(finPeriodRec(m), before); else DB.periods = DB.periods.filter(p => p.id !== m);
  });
}

/* ---------- FIN-1：異常規則 A1～A10 ---------- */
function finFindings(m) {
  const out = [], push = f => out.push({ ...f, id: f.rule + ':' + f.ref });
  const tx = finTx(m), bank = DB.bank.filter(b => finMonthOf(b.d) === m);
  const amber = typeof ccCfg === 'function' ? ccCfg('overdueAmber') : 14, red = typeof ccCfg === 'function' ? ccCfg('overdueRed') : 30;
  // A1：銀行與內帳對不上（有匯入銀行明細的月份才問）
  if (bank.length) {
    // 第 14 輪：已有規則建議配對（同額、日期差 3 日內）的只是還沒按確認，不算高嚴重度；說明 id 不變。
    const sugB = new Set(cfLocked(m) ? [] : cfSuggest(m).map(x => x.b.id));
    bank.filter(b => !b.m).forEach(b => push({ rule: 'A1', ref: b.id, sev: sugB.has(b.id) ? 'low' : 'high', title: sugB.has(b.id) ? `銀行有建議配對還沒確認：${b.t}` : `銀行有、內帳無：${b.t}`, amount: b.amt, go: 'recon' }));
    const matched = new Set(DB.bank.filter(b => b.m).map(b => b.m));
    tx.filter(t => !t.pass && t.amt && !matched.has(t.id)).forEach(t => push({ rule: 'A1', ref: t.id, sev: 'mid', title: `內帳有、銀行無：${t.t}`, amount: t.amt, go: 'recon' }));
  }
  // A2：發票與內帳對不上（有匯入發票的月份才問）
  const inv = finInv(m);
  if (inv.length) {
    const sugI = new Set(finInvSuggest(m).map(x => x.i.id));
    inv.filter(i => !i.m).forEach(i => push({ rule: 'A2', ref: i.id, sev: sugI.has(i.id) ? 'low' : 'high', title: sugI.has(i.id) ? `發票有建議配對還沒確認：${i.party || i.no}` : `發票有、內帳無：${i.party || i.no}`, amount: i.dir === 'sales' ? i.total : -i.total, go: 'recon' }));
    const hit = new Set(DB.invoices.filter(i => i.m).map(i => i.m));
    tx.filter(t => (t.v || []).includes('發票') && !hit.has(t.id)).forEach(t => push({ rule: 'A2', ref: t.id, sev: 'mid', title: `標了發票但沒對到發票：${t.t}`, amount: t.amt, go: 'recon' }));
  }
  // A3：單筆支出超過同類別前 3 個月平均的 2 倍，而且至少 1 萬元
  const prev = finPrevMonths(m, 3);
  tx.filter(t => t.amt < 0 && !t.pass).forEach(t => {
    const hist = DB.txns.filter(x => x.amt < 0 && !x.pass && x.cat === t.cat && prev.includes(finMonthOf(x.d)));
    if (!hist.length) return;
    const avg = hist.reduce((a, x) => a - x.amt, 0) / hist.length;
    if (-t.amt >= Math.max(2 * avg, 10000)) push({ rule: 'A3', ref: t.id, sev: 'mid', title: `${t.cat || '未分類'}支出偏高：${t.t}（前 3 月平均 ${nt(Math.round(avg))}）`, amount: t.amt, go: 'ledger' });
  });
  // A4：同一摘要、同一金額，7 天內出現兩次
  const exp = tx.filter(t => t.amt < 0);
  exp.forEach((t, i) => exp.slice(i + 1).forEach(u => {
    const same = u.amt === t.amt && String(u.t).trim() === String(t.t).trim();
    if (same && Math.abs(new Date(u.d) - new Date(t.d)) <= 7 * 864e5) push({ rule: 'A4', ref: t.id + '+' + u.id, sev: 'high', title: `可能重複付款：${t.t}（${t.d.slice(5)}、${u.d.slice(5)}）`, amount: t.amt, go: 'ledger' });
  }));
  // A5：支出沒有憑證
  tx.filter(t => t.amt < 0 && !(t.v || []).length && !(t.files || []).length).forEach(t => push({ rule: 'A5', ref: t.id, sev: 'mid', title: `支出沒有憑證：${t.t}`, amount: t.amt, go: 'vault' }));
  // A6：應收款逾期（看今天的狀態）
  if (typeof ccOverdue === 'function') DB.terms.forEach(t => {
    const days = ccOverdue(t);
    if (days >= amber) push({ rule: 'A6', ref: t.id, sev: days >= red ? 'high' : 'mid', title: `期款逾期 ${days} 天：${(CT(t.c) && P(CT(t.c).p)?.t) || ''} ${t.label}`, amount: t.amount, go: 'contract' });
  });
  // A7：現金能撐的月數低於門檻
  if (typeof ccHasAccount === 'function' && ccHasAccount()) {
    const runway = ccCashNow() / ccBurn();
    if (runway < ccCfg('runwayGreen')) push({ rule: 'A7', ref: 'runway', sev: runway < ccCfg('runwayAmber') ? 'high' : 'mid', title: `現金只夠撐 ${runway.toFixed(1)} 個月`, amount: ccCashNow(), go: 'contract' });
  }
  // A8／A9：專案成本超過預算、成本跑得比完成度快
  if (typeof finProjectBars === 'function') DB.projects.forEach(p => {
    const b = finProjectBars(p.id);
    if (b.budget > 0 && b.cost > b.budget) push({ rule: 'A8', ref: p.id, sev: 'mid', title: `專案成本超過預算：${p.t}`, amount: -(b.cost - b.budget), go: 'project' });
    if (b.costPct != null && b.completion != null && b.costPct - b.completion > 15) push({ rule: 'A9', ref: p.id, sev: 'mid', title: `成本 ${b.costPct}% 跑在完成度 ${b.completion}% 前面：${p.t}`, amount: -b.cost, go: 'project' });
  });
  // A10：本月收入或支出和前 3 個月平均相差超過 40%
  const sum = (mm, sign) => DB.txns.filter(t => finMonthOf(t.d) === mm && !t.pass && Math.sign(t.amt) === sign).reduce((a, t) => a + Math.abs(t.amt), 0);
  [[1, '收入'], [-1, '支出']].forEach(([sign, lb]) => {
    const hist = prev.map(x => sum(x, sign)).filter(v => v > 0);
    if (hist.length < 3) return;
    const avg = hist.reduce((a, v) => a + v, 0) / hist.length, cur = sum(m, sign);
    if (avg && Math.abs(cur - avg) / avg > 0.4) push({ rule: 'A10', ref: lb, sev: 'low', title: `本月${lb}和前 3 個月平均相差 ${Math.round((cur - avg) / avg * 100)}%`, amount: sign * cur, go: 'company' });
  });
  // A11：信用檔案室的稅務、銀行文件太久沒更新（只在目前月份問）
  if (typeof finCreditStale === 'function' && m === TODAY.slice(0, 7)) finCreditStale().forEach(c => push({ rule: 'A11', ref: c.id, sev: 'low', title: `信用檔案「${c.nm}」${c.last ? `已 ${c.age} 天沒更新` : '還沒有文件'}`, amount: 0, go: 'report' }));
  const answers = Object.fromEntries((finPeriodRec(m)?.findings || []).map(f => [f.id, f]));
  return out.map(f => ({ ...f, answer: answers[f.id]?.answer || '', by: answers[f.id]?.by || '', at: answers[f.id]?.at || 0 }))
    .sort((a, b) => (!!a.answer - !!b.answer) || FIN_SEV_RANK[b.sev] - FIN_SEV_RANK[a.sev]);
}
function finAnswer(m, id) {
  const el = getById('finAns_' + id.replace(/[^\w-]/g, '_'));
  const text = (el?.value || '').trim();
  const f = finFindings(m).find(x => x.id === id);
  if (!f) return;
  finEditPeriod(m, '說明異常 · ' + f.rule, rec => {
    rec.findings = rec.findings.filter(x => x.id !== id);
    if (text) rec.findings.push({ id, rule: f.rule, ref: f.ref, title: f.title, amount: f.amount, sev: f.sev, answer: text.slice(0, 300), by: DB.me, at: Date.now() });
  }, [text ? '說明已記下，封帳時一起定版' : '說明已清除']);
}

/* ---------- 紙本憑證寄給 Simpany ---------- */
function finMailed(m) { return new Set((finPeriodRec(m)?.mailing?.batches || []).flatMap(b => b.txns || [])); }
function finPaperTx(m) { return finTx(m).filter(finIsPaper); }
function finMarkMailed(m) {
  const picked = [...root.querySelectorAll('input[data-fin-mail]:checked')].map(x => x.dataset.finMail);
  if (!picked.length) return toast('請勾選要標記的憑證');
  const sentOn = getById('finMailDate')?.value || TODAY;
  finEditPeriod(m, `紙本憑證寄出 ${picked.length} 張`, rec => {
    const batches = Array.isArray(rec.mailing.batches) ? rec.mailing.batches : [];
    rec.mailing = { ...rec.mailing, batches: [...batches, { sentOn, txns: picked, by: DB.me, at: Date.now() }] };
  }, [`${picked.length} 張紙本憑證標記為 ${sentOn} 寄出`, '月結檢查會讀這份紀錄']);
}

/* ---------- 月結檢查第 5～8 項 ---------- */
function finExtraChecks(m) {
  const inv = finInv(m);
  const high = finFindings(m).filter(f => f.sev === 'high');
  const lateMs = (Array.isArray(DB.milestones) ? DB.milestones : []).filter(x => finMonthOf(x.dueOn) === m && x.dueOn < TODAY && x.state !== 'done');
  const paper = finPaperTx(m), mailed = finMailed(m);
  return [
    inv.length
      ? { l: '發票已匯入且全數勾稽', n: inv.filter(i => i.m).length, of: inv.length, go: 'recon' }
      : { l: '發票已匯入且全數勾稽', n: 0, of: 0, go: 'recon', empty: '本月未匯入（選填）', ok: true },
    { l: '高嚴重度異常都已說明', n: high.filter(f => f.answer).length, of: high.length, go: 'close', empty: '沒有高嚴重度異常', ok: high.every(f => f.answer) },
    { l: '本月到期的里程碑已完成或改期', n: 0, of: lateMs.length, go: 'close', inverse: true },
    { l: '紙本憑證已寄給 Simpany', n: paper.filter(t => mailed.has(t.id)).length, of: paper.length, go: 'close', empty: '本月沒有紙本憑證', ok: paper.every(t => mailed.has(t.id)) }
  ];
}

/* ---------- FIN-3：封帳快照 ---------- */
function finDiscipline(m) {
  const closed = DB.periods.filter(p => (p.log || []).some(l => l.action === 'close'));
  // 第一次結帳的時間壞掉（舊資料、手改過）的月份不算進準時率，也不讓鎖帳失敗。
  const dated = closed.filter(p => finDayOf(((p.log || []).find(l => l.action === 'close') || {}).at));
  const onTime = dated.filter(p => {
    const first = (p.log || []).find(l => l.action === 'close');
    const due = finNextMonth(p.id) + '-' + String(FIN_CLOSE_DAY).padStart(2, '0');
    return finDayOf(first.at) <= due;
  }).length;
  const exp = finTx(m).filter(t => t.amt < 0);
  const bank = DB.bank.filter(b => finMonthOf(b.d) === m);
  const bankAbs = bank.reduce((a, b) => a + Math.abs(b.amt), 0), unrec = bank.filter(b => !b.m).reduce((a, b) => a + Math.abs(b.amt), 0);
  const collected = DB.terms.filter(t => t.invoicedOn && t.settledOn);
  const vat = finVatRows(m);
  const vatDiff = vat ? vat.filter(r => r.diff) : [];
  return {
    onTimeRate: dated.length ? Math.round(onTime / dated.length * 100) : null,
    voucherRate: exp.length ? Math.round(exp.filter(t => (t.v || []).length || (t.files || []).length).length / exp.length * 100) : null,
    reconDiffRate: bankAbs ? Math.round(unrec / bankAbs * 1000) / 10 : null,
    vatExplainedRate: vatDiff.length ? Math.round(vatDiff.filter(r => r.note).length / vatDiff.length * 100) : null,
    collectDays: collected.length ? Math.round(collected.reduce((a, t) => a + ccDays(t.invoicedOn, t.settledOn), 0) / collected.length) : null,
    reopenCount: DB.periods.reduce((a, p) => a + (p.log || []).filter(l => l.action === 'reopen').length, 0)
  };
}
function finSnapshot(m, checks) {
  const rows = finTx(m);
  const inc = rows.filter(t => t.amt > 0 && !t.pass).reduce((a, t) => a + t.amt, 0);
  const exp = rows.filter(t => t.amt < 0 && !t.pass).reduce((a, t) => a + t.amt, 0);
  const pass = rows.filter(t => t.pass).reduce((a, t) => a + t.amt, 0);
  const cash = typeof ccHasAccount === 'function' && ccHasAccount() ? { cash: ccCashNow(), burn: ccBurn(), runway: Math.round(ccCashNow() / ccBurn() * 10) / 10 } : null;
  const open = DB.terms.filter(t => !t.settledOn);
  return {
    month: m,
    kpi: { income: inc, expense: exp, net: inc + exp, passThrough: pass, txCount: rows.length },
    cash,
    receivables: { open: open.reduce((a, t) => a + (t.amount || 0), 0), overdue: open.filter(t => typeof ccOverdue === 'function' && ccOverdue(t) > 0).reduce((a, t) => a + (t.amount || 0), 0) },
    projects: DB.projects.map(p => ({ id: p.id, t: p.t, line: p.line || '', ...(typeof finProjectBars === 'function' ? finProjectBars(p.id) : {}) })),
    findings: finFindings(m).map(f => ({ id: f.id, rule: f.rule, sev: f.sev, title: f.title, amount: f.amount, answer: f.answer })),
    checks: (checks || []).map(c => ({ l: c.l, n: c.n, of: c.of, ok: c.ok })),
    discipline: finDiscipline(m),
    vat: finVatRows(m)
  };
}
function finSnapshots(m) { return (finPeriodRec(m)?.snapshots || []).slice().sort((a, b) => a.v - b.v); }

/* 月結報告：可列印的獨立頁面（瀏覽器「列印 → 存成 PDF」）。數字全部來自快照。 */
function finReportHtml(snap, meta) {
  const d = snap.data, money = v => v == null ? '—' : nt(v), pct = v => v == null ? '—' : v + '%';
  const rows = (list, cols) => list.map(r => `<tr>${cols.map(c => `<td${c[2] ? ' class="n"' : ''}>${c[1](r)}</td>`).join('')}</tr>`).join('');
  const css = 'body{font:14px/1.6 -apple-system,"PingFang TC","Noto Sans TC",sans-serif;color:CanvasText;background:Canvas;max-width:860px;margin:32px auto;padding:0 24px}h1{font-size:22px;margin:0}h2{font-size:15px;margin:28px 0 8px;border-bottom:1px solid GrayText;padding-bottom:4px}table{width:100%;border-collapse:collapse}td,th{padding:5px 6px;border-bottom:1px solid color-mix(in srgb,GrayText 30%,transparent);text-align:left;vertical-align:top}.n{text-align:right;font-variant-numeric:tabular-nums}.meta{color:GrayText;font-size:12px}.k{display:inline-block;margin:0 24px 8px 0}.k b{display:block;font-size:18px}@media print{body{margin:0}}';
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(meta.title)}</title><style>${css}</style></head><body>
<h1>${esc(meta.title)}</h1><div class="meta">第 ${snap.v} 版 · ${finDayOf(snap.at) || '時間不明'} 由 ${esc(person(snap.by).replace(/<[^>]+>/g, ''))} 封帳${snap.v > 1 ? ' · 已更正（重新封帳）' : ''} · 管理報表，非經會計師查核</div>
<h2>本月數字</h2><div><span class="k">收入<b>${money(d.kpi.income)}</b></span><span class="k">支出<b>${money(d.kpi.expense)}</b></span><span class="k">淨額<b>${money(d.kpi.net)}</b></span><span class="k">代收代付<b>${money(d.kpi.passThrough)}</b></span></div>
<div>${d.cash ? `<span class="k">現金<b>${money(d.cash.cash)}</b></span><span class="k">每月支出<b>${money(d.cash.burn)}</b></span><span class="k">可撐月數<b>${d.cash.runway}</b></span>` : '<span class="meta">現金帳戶尚未設定，不推算可撐月數</span>'}
<span class="k">未收期款<b>${money(d.receivables.open)}</b></span><span class="k">其中逾期<b>${money(d.receivables.overdue)}</b></span></div>
<h2>專案</h2>${d.projects.length ? `<table><tr><th>專案</th><th>產品線</th><th class="n">收入</th><th class="n">成本</th><th class="n">毛利</th><th class="n">完成度</th><th class="n">成本消耗</th><th class="n">收款</th></tr>${rows(d.projects, [['', r => esc(r.t)], ['', r => esc(r.line || '未分類')], ['', r => money(r.rev), 1], ['', r => money(r.cost), 1], ['', r => money(r.margin), 1], ['', r => pct(r.completion), 1], ['', r => pct(r.costPct), 1], ['', r => pct(r.collectPct), 1]])}</table>` : '<div class="meta">沒有專案</div>'}
<h2>異常與說明</h2>${d.findings.length ? `<table><tr><th>嚴重度</th><th>項目</th><th class="n">金額</th><th>說明</th></tr>${rows(d.findings, [['', r => FIN_SEV_LB[r.sev]], ['', r => esc(r.title)], ['', r => money(r.amount), 1], ['', r => esc(r.answer || '（未說明）')]])}</table>` : '<div class="meta">本月沒有異常</div>'}
${d.vat ? `<h2>401 勾稽</h2><table><tr><th>項目</th><th class="n">401 表</th><th class="n">我們的帳</th><th class="n">差異</th><th>原因</th></tr>${rows(d.vat, [['', r => esc(r.l)], ['', r => money(r.filed), 1], ['', r => money(r.ours), 1], ['', r => money(r.diff), 1], ['', r => esc(r.note || (r.diff ? '（未說明）' : ''))]])}</table>` : ''}
<h2>紀律指標</h2><table>
<tr><td>封帳準時率（每月 ${FIN_CLOSE_DAY} 日前）</td><td class="n">${pct(d.discipline.onTimeRate)}</td></tr>
<tr><td>憑證完整率</td><td class="n">${pct(d.discipline.voucherRate)}</td></tr>
<tr><td>銀行對帳差異率</td><td class="n">${pct(d.discipline.reconDiffRate)}</td></tr>
<tr><td>401 差異說明率</td><td class="n">${pct(d.discipline.vatExplainedRate)}</td></tr>
<tr><td>平均收款天數</td><td class="n">${d.discipline.collectDays == null ? '—' : d.discipline.collectDays + ' 天'}</td></tr>
<tr><td>重新封帳次數（累計）</td><td class="n">${d.discipline.reopenCount}</td></tr></table>
</body></html>`;
}
function finOpenHtml(html) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const w = window.open(url, '_blank');
  if (!w) toast('瀏覽器擋下了新分頁；請允許彈出視窗後再試');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function finOpenReport(m, v) {
  const snap = finSnapshots(m).find(s => s.v === v);
  if (!snap) return;
  finOpenHtml(finReportHtml(snap, { title: `${cfMonthLabel(m)} 月結報告` }));
}

/* ---------- FIN-4：401 勾稽（雙數月） ---------- */
function finIsVatMonth(m) { return Number(m.slice(5)) % 2 === 0; }
function finVatMonths(m) { return [finPrevMonths(m, 1)[0], m]; }
function finVatRows(m) {
  if (!finIsVatMonth(m)) return null;
  const vat = finPeriodRec(m)?.vat || {};
  if (vat.sales == null && vat.purchase == null) return null;
  const ms = finVatMonths(m), inMs = d => ms.includes(finMonthOf(d));
  const income = DB.txns.filter(t => inMs(t.d) && t.amt > 0 && !t.pass).reduce((a, t) => a + t.amt, 0);
  const salesInv = DB.invoices.filter(i => inMs(i.d) && i.dir === 'sales' && i.st !== 'void');
  const purInv = DB.invoices.filter(i => inMs(i.d) && i.dir === 'purchase' && i.st !== 'void');
  const sum = (list, k) => list.reduce((a, i) => a + (Number(i[k]) || 0), 0);
  const notes = vat.notes || {};
  const row = (key, l, filed, ours) => {
    const f = filed == null || filed === '' ? null : Number(filed);
    const diff = f == null || ours == null ? 0 : f - ours;
    return { key, l, filed: f, ours, diff, note: notes[key] || '' };
  };
  return [
    row('sales-ledger', '銷售額 ↔ 帳本收入（不含代收代付）', vat.sales, income),
    row('sales-inv', '銷售額 ↔ 銷項發票', vat.sales, salesInv.length ? sum(salesInv, 'net') : null),
    row('salesTax-inv', '銷項稅額 ↔ 銷項發票稅額', vat.salesTax, salesInv.length ? sum(salesInv, 'tax') : null),
    row('purchase-inv', '進項金額 ↔ 進項發票', vat.purchase, purInv.length ? sum(purInv, 'net') : null),
    row('purchaseTax-inv', '進項稅額 ↔ 進項發票稅額', vat.purchaseTax, purInv.length ? sum(purInv, 'tax') : null)
  ];
}
function finVatForm(m) {
  if (!isOwner()) return deny();
  const vat = finPeriodRec(m)?.vat || {};
  const ms = finVatMonths(m);
  openForm({
    crumb: '月結', title: `401 表數字 · ${Number(ms[0].slice(5))}–${Number(ms[1].slice(5))} 月`,
    sub: '照 Simpany 檔案管理裡這一期的 401 表填；空白的欄位不比對',
    fields: [
      { k: 'sales', label: '銷售額（未稅）', type: 'number', half: true }, { k: 'salesTax', label: '銷項稅額', type: 'number', half: true },
      { k: 'purchase', label: '進項金額（未稅）', type: 'number', half: true }, { k: 'purchaseTax', label: '進項稅額', type: 'number', half: true },
      { k: 'payable', label: '本期應納（退）稅額', type: 'number' }
    ],
    values: { sales: vat.sales ?? '', salesTax: vat.salesTax ?? '', purchase: vat.purchase ?? '', purchaseTax: vat.purchaseTax ?? '', payable: vat.payable ?? '' },
    effects: ['和帳本、匯入的發票做差異表', '每一筆差異都要寫原因，封帳時一起定版'],
    onSave: v => {
      const num = x => String(x ?? '').trim() === '' ? null : Math.round(Number(x));
      const next = { sales: num(v.sales), salesTax: num(v.salesTax), purchase: num(v.purchase), purchaseTax: num(v.purchaseTax), payable: num(v.payable) };
      if (Object.values(next).some(x => x != null && !Number.isFinite(x))) throw Error('請填數字');
      finEditPeriod(m, '401 表數字', rec => { rec.vat = { ...rec.vat, ...next, by: DB.me, at: Date.now() }; }, ['401 勾稽差異表已更新']);
    }
  });
}
function finVatNote(m, key) {
  const el = getById('finVat_' + key);
  const text = (el?.value || '').trim().slice(0, 200);
  finEditPeriod(m, '401 差異原因', rec => { rec.vat = { ...rec.vat, notes: { ...(rec.vat.notes || {}), [key]: text } }; }, ['差異原因已記下']);
}

/* ---------- 月結頁的四個面板 ---------- */
function finClosePanels(m) {
  const locked = cfLocked(m);
  let h = '';
  // 異常問答
  const all = finFindings(m), shown = all.slice(0, FIN_MAX_Q), hidden = all.length - shown.length;
  const fid = id => id.replace(/[^\w-]/g, '_');
  const body = all.length ? `<div class="rows">${shown.map(f => `<div class="row cf-li" style="align-items:flex-start;flex-wrap:wrap;gap:6px">
      <span class="chip ${FIN_SEV_CHIP[f.sev]}">${FIN_SEV_LB[f.sev]}</span>
      <span class="t" style="min-width:220px;flex:1">${esc(f.title)}<small class="cf-why">${f.rule}${f.answer ? ` · ${person(f.by)} 已說明` : ''}</small></span>
      <span class="n">${nt(f.amount)}</span>
      <span style="display:flex;gap:6px;flex:1 1 100%"><input id="finAns_${fid(f.id)}" value="${esc(f.answer)}" placeholder="一句話說明，例如：客戶預付、已和銀行確認" aria-label="說明 ${esc(f.title)}" style="flex:1">
      <button class="btn sm" onclick="finAnswer('${m}','${esc(f.id)}')">${f.answer ? '更新' : '記下'}</button><button class="btn sm" onclick="cfGo('${f.go}')">前往</button></span></div>`).join('')}</div>${hidden > 0 ? `<div class="empty">另有 ${hidden} 項，先處理上面這些</div>` : ''}`
    : '<div class="empty">本月沒有挑到異常</div>';
  h += '<div style="height:12px"></div>' + panel('異常問答', `${all.filter(f => !f.answer).length} 項待說明 · 高嚴重度要說明才能鎖帳`, body, '', true);
  // 紙本寄件
  const paper = finPaperTx(m), mailed = finMailed(m), todo = paper.filter(t => !mailed.has(t.id));
  const batches = finPeriodRec(m)?.mailing?.batches || [];
  h += '<div style="height:12px"></div>' + panel('紙本憑證寄給 Simpany', paper.length ? `${paper.length - todo.length}/${paper.length} 已寄出` : '本月沒有紙本憑證',
    (todo.length ? `<div class="rows">${todo.map(t => `<label class="row cf-li"><input type="checkbox" checked data-fin-mail="${t.id}" aria-label="${esc(t.t)}"><span class="m">${t.d.slice(5)}</span><span class="t">${esc(t.t)}<small class="cf-why">${(t.v || []).join('、')}</small></span><span class="n">${nt(t.amt)}</span></label>`).join('')}</div>
      <div class="cf-close-foot" style="display:flex;gap:8px;align-items:center"><input type="date" id="finMailDate" value="${TODAY}" aria-label="寄出日期"><button class="btn pri" onclick="finMarkMailed('${m}')">標記已寄出</button></div>` : '')
    + (batches.length ? `<div class="rows">${batches.map(b => `<div class="row cf-li"><span class="m">${esc(b.sentOn)}</span><span class="t">寄出 ${b.txns.length} 張</span><span class="chip c-n">${person(b.by)}</span><span></span></div>`).join('')}</div>` : (todo.length ? '' : '<div class="empty">沒有要寄的紙本憑證</div>')), '', true);
  // 401 勾稽
  if (finIsVatMonth(m)) {
    const rows = finVatRows(m), ms = finVatMonths(m);
    const vb = rows ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>項目</th><th class="num">401 表</th><th class="num">我們的帳</th><th class="num">差異</th><th>原因</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.l)}</td><td class="num">${r.filed == null ? '—' : nt(r.filed)}</td><td class="num">${r.ours == null ? '未匯入' : nt(r.ours)}</td><td class="num" style="${r.diff ? 'color:var(--warn)' : ''}">${r.filed == null || r.ours == null ? '—' : nt(r.diff)}</td>
        <td>${r.diff ? `<span style="display:flex;gap:6px"><input id="finVat_${r.key}" value="${esc(r.note)}" placeholder="代收代付／預收／開票時間差／不需開票…" aria-label="差異原因 ${esc(r.l)}" style="flex:1"><button class="btn sm" onclick="finVatNote('${m}','${r.key}')">記下</button></span>` : '<span class="cf-muted">一致</span>'}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty">還沒有填這一期 401 表的數字。401 由 Simpany 申報，申報後的 401 表在 Simpany「稅務申報 → 檔案管理」。</div>`;
    h += '<div style="height:12px"></div>' + panel(`401 勾稽 · ${Number(ms[0].slice(5))}–${Number(ms[1].slice(5))} 月`, 'Simpany 申報、我們對帳', vb, `<button class="btn sm" onclick="finVatForm('${m}')">${svg('pen', 12)} 填 401 表數字</button>`, true);
  }
  // 月結報告
  const snaps = finSnapshots(m);
  h += '<div style="height:12px"></div>' + panel('月結報告', snaps.length ? `${snaps.length} 個版本 · 只新增不改寫` : '鎖帳時自動產出',
    snaps.length ? `<div class="rows">${snaps.slice().reverse().map(s => `<div class="row cf-li"><span class="m">v${s.v}</span><span class="t">${finDayOf(s.at) || '時間不明'} 封帳${s.v > 1 ? '<small class="cf-why">已更正（重新封帳）</small>' : ''}</span><span class="chip c-n">${person(s.by)}</span><button class="btn sm" onclick="finOpenReport('${m}',${s.v})">開啟報告</button></div>`).join('')}</div>`
      : `<div class="empty">${locked ? '這個月是在報告功能上線前封帳的；解鎖再鎖一次就會產出。' : '鎖定這個月時，會把當下的數字、異常說明與紀律指標存成第 1 版報告。'}</div>`, '', true);
  return h;
}
