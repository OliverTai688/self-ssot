/* ==================================================================
   RES-044：洞察面擴充
   - FIN-5 專案：三條進度條（完成度、成本、收款）與人力成本
   - FIN-6 產品線：專案分類、按產品線彙總（少於 3 個已結案專案不顯示平均）
   - FIN-8 信用檔案室：公司、稅務、銀行、合約、報告五類文件與更新提醒
   - FIN-7 對外報告：銀行版（資金面，每季）、政府版（非資金資產，每半年）；核准後才能匯出
   ================================================================== */
const FIN_LINES = ['AI SSOT 導入', '行銷服務', '課程', '顧問'];
const FIN_CREDIT = [
  { id: 'company', nm: '公司', hint: '登記表、章程、股東名冊', staleDays: 0 },
  { id: 'tax', nm: '稅務', hint: '401 表、繳款書、營所稅（Simpany 檔案管理）', staleDays: 75 },
  { id: 'bank', nm: '銀行', hint: '每月銀行對帳單', staleDays: 40 },
  { id: 'contract', nm: '合約', hint: '重要合約、驗收證明', staleDays: 0 },
  { id: 'report', nm: '報告', hint: '核准過的對外報告', staleDays: 0 }
];

/* ---------- FIN-5：專案三條進度條與人力成本 ---------- */
/** 每個人每小時的人力成本：薪資試算的月薪 ÷ 約定月工時。缺一個就是「尚未設定」，不推測。 */
function finHourlyRate(who) {
  const pay = (DB.payroll || []).find(p => p.who === who);
  const normal = typeof tsNormal === 'function' ? tsNormal(who) : 0;
  return pay && pay.base > 0 && normal > 0 ? pay.base / (normal / 60) : null;
}
function finProjectMinutes(pid) {
  const out = {};
  Object.keys(DB.timesheet || {}).filter(k => !k.startsWith('__') && Array.isArray(DB.timesheet[k])).forEach(who => {
    DB.timesheet[who].forEach(w => { const m = Number((w.alloc || {})[pid]) || 0; if (m) out[who] = (out[who] || 0) + m; });
  });
  return out;
}
function finProjectBars(pid) {
  const p = P(pid) || {};
  const tx = (typeof projTxns === 'function' ? projTxns(pid) : DB.txns.filter(t => t.p === pid)).filter(t => !t.pass);
  const rev = tx.filter(t => t.amt > 0).reduce((a, t) => a + t.amt, 0);
  const direct = -tx.filter(t => t.amt < 0).reduce((a, t) => a + t.amt, 0);
  let labor = 0, laborMin = 0, unsetMin = 0;
  Object.entries(finProjectMinutes(pid)).forEach(([who, min]) => {
    laborMin += min;
    const rate = finHourlyRate(who);
    if (rate == null) unsetMin += min; else labor += Math.round(min / 60 * rate);
  });
  const cost = direct + labor, budget = Number(p.budget) || 0;
  const contract = (DB.contracts || []).find(c => c.p === pid);
  const terms = contract ? (DB.terms || []).filter(t => t.c === contract.id) : [];
  const ms = (Array.isArray(DB.milestones) ? DB.milestones : []).filter(m => m.projectId === pid);
  let completion = null;
  const linked = terms.filter(t => t.ms);
  if (linked.length) {
    const all = linked.reduce((a, t) => a + (t.amount || 0), 0);
    const done = linked.filter(t => ms.find(m => m.id === t.ms)?.state === 'done').reduce((a, t) => a + (t.amount || 0), 0);
    completion = all ? Math.round(done / all * 100) : null;
  } else if (ms.length) completion = Math.round(ms.filter(m => m.state === 'done').length / ms.length * 100);
  const total = contract ? (Number(contract.total) || terms.reduce((a, t) => a + (t.amount || 0), 0)) : 0;
  const settled = terms.filter(t => t.settledOn).reduce((a, t) => a + (t.amount || 0), 0);
  return {
    rev, direct, labor, laborHours: Math.round(laborMin / 6) / 10, laborUnsetHours: Math.round(unsetMin / 6) / 10,
    cost, margin: rev - cost, marginPct: rev ? Math.round((rev - cost) / rev * 100) : null, budget,
    completion, costPct: budget > 0 ? Math.round(cost / budget * 100) : null, collectPct: total > 0 ? Math.round(settled / total * 100) : null
  };
}
function finBar(lb, pct, sub, tone) {
  const w = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  return `<div class="cf-bar-r" style="grid-template-columns:72px 1fr 64px"><span>${lb}</span><span class="tr"><i style="width:${w}%;background:var(${tone || '--info'})"></i></span><span class="num">${pct == null ? '—' : pct + '%'}</span></div><div class="cf-muted" style="font-size:11px;margin:-2px 0 8px 80px">${sub}</div>`;
}
function finBarsPanel(pid) {
  const b = finProjectBars(pid);
  const warn = b.costPct != null && b.completion != null && b.costPct - b.completion > 15;
  const flags = [];
  if (warn) flags.push(`<span class="chip c-w">成本跑在完成度前面 ${b.costPct - b.completion} 個百分點</span>`);
  if (b.collectPct != null && b.completion != null && b.collectPct > b.completion) flags.push('<span class="chip c-n">收款多於完成度：多出來的是預收，帳上是負債</span>');
  if (b.collectPct != null && b.completion != null && b.completion - b.collectPct >= 20) flags.push('<span class="chip c-w">做得多收得少：該催款了</span>');
  const bars = finBar('完成度', b.completion, b.completion == null ? '沒有里程碑' : '已完成的里程碑（有對應期款時依期款金額加權）', '--ok')
    + finBar('成本', b.costPct, b.budget ? `${nt(b.cost)} ÷ 預算 ${nt(b.budget)}` : '專案沒有設定預算', warn ? '--warn' : '--info')
    + finBar('收款', b.collectPct, b.collectPct == null ? '沒有合約或期款' : '已收期款 ÷ 合約總額', '--info');
  const nums = `<div class="kpis" style="margin-top:8px">
    <div class="kpi"><div class="lb">收入（不含代收代付）</div><div class="v">${nt(b.rev)}</div></div>
    <div class="kpi"><div class="lb">直接成本</div><div class="v">${nt(b.direct)}</div><div class="s">外包、材料、專案歸屬的支出</div></div>
    <div class="kpi"><div class="lb">人力成本</div><div class="v">${b.laborHours ? nt(b.labor) : '—'}</div><div class="s">${b.laborHours ? `${b.laborHours} 小時${b.laborUnsetHours ? `，其中 ${b.laborUnsetHours} 小時尚未設定費率` : ''}` : '出勤還沒有分配到這個專案'}</div></div>
    <div class="kpi"><div class="lb">毛利</div><div class="v" style="color:${b.margin < 0 ? 'var(--danger)' : 'var(--ok)'}">${nt(b.margin)}</div><div class="s">${b.marginPct == null ? '尚無收入' : '毛利率 ' + b.marginPct + '%'}</div></div></div>`;
  return panel('錢跟實際做的事', flags.join(' ') || '三條進度條', `<div style="padding:12px 16px">${bars}${nums}</div>`, '', true);
}

/* ---------- FIN-6：產品線 ---------- */
function finLines() { return [...new Set([...FIN_LINES, ...DB.projects.map(p => p.line).filter(Boolean)])]; }
function finSetLine(pid) {
  const p = P(pid), v = getById('finLine_' + pid)?.value ?? '';
  if (!isOwner() || !p) return deny();
  const was = p.line || '';
  if (v === '__new') {
    openForm({ crumb: '產品線', title: '新增產品線', fields: [{ k: 'nm', label: '名稱', req: true }], values: { nm: '' }, onSave: x => { const nm = x.nm.trim().slice(0, 30); if (!nm) throw Error('請填名稱'); commit('update', '產品線', `${p.t} → ${nm}`, () => { p.line = nm; return ['產品線彙總重算']; }, () => { p.line = was; }); } });
    return;
  }
  commit('update', '產品線', `${p.t} → ${v || '未分類'}`, () => { p.line = v; return ['產品線彙總重算']; }, () => { p.line = was; });
}
function finIsClosedProject(p) { return (typeof ccStageOf === 'function' ? ccStageOf(p) === 'CLOSED' : false) || p.status === '已結案'; }
function finLineRollup() {
  return finLines().map(line => {
    const ps = DB.projects.filter(p => (p.line || '') === line);
    const closed = ps.filter(finIsClosedProject);
    const bars = closed.map(p => ({ p, b: finProjectBars(p.id) }));
    const rates = bars.map(x => x.b.marginPct).filter(v => v != null);
    const dev = bars.filter(x => x.b.budget > 0).map(x => Math.round((x.b.cost - x.b.budget) / x.b.budget * 100));
    const hours = bars.reduce((a, x) => a + x.b.laborHours, 0), margin = bars.reduce((a, x) => a + x.b.margin, 0);
    const clients = ps.map(p => p.client).filter(Boolean), repeat = new Set(clients.filter((c, i) => clients.indexOf(c) !== i));
    const enough = closed.length >= 3;
    return {
      line, n: ps.length, closed: closed.length, enough,
      avg: enough && rates.length ? Math.round(rates.reduce((a, v) => a + v, 0) / rates.length) : null,
      min: rates.length ? Math.min(...rates) : null, max: rates.length ? Math.max(...rates) : null,
      dev: enough && dev.length ? Math.round(dev.reduce((a, v) => a + v, 0) / dev.length) : null,
      perHour: hours ? Math.round(margin / hours) : null,
      repeat: new Set(clients).size ? Math.round(repeat.size / new Set(clients).size * 100) : null,
      cases: bars
    };
  });
}
function finProductView() {
  const opts = p => `<select id="finLine_${p.id}" aria-label="產品線 ${esc(p.t)}" onchange="finSetLine('${p.id}')"><option value="">未分類</option>${finLines().map(l => `<option ${p.line === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}<option value="__new">＋ 新增產品線…</option></select>`;
  const roll = finLineRollup();
  const pct = v => v == null ? '—' : v + '%';
  const table = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>產品線</th><th class="num">專案</th><th class="num">已結案</th><th class="num">平均毛利率</th><th class="num">最低／最高</th><th class="num">成本對預算</th><th class="num">每小時毛利</th><th class="num">回購客戶</th></tr></thead><tbody>${roll.map(r => `<tr><td class="k">${esc(r.line)}</td><td class="num">${r.n}</td><td class="num">${r.closed}</td>
    <td class="num">${r.enough ? pct(r.avg) : `<span class="cf-muted">${r.closed < 3 ? '少於 3 案' : '—'}</span>`}</td><td class="num">${r.min == null ? '—' : r.min + '%／' + r.max + '%'}</td><td class="num">${r.dev == null ? '—' : (r.dev > 0 ? '+' : '') + r.dev + '%'}</td><td class="num">${r.perHour == null ? '—' : nt(r.perHour)}</td><td class="num">${pct(r.repeat)}</td></tr>`).join('')}</tbody></table></div>`;
  const assign = DB.projects.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>專案</th><th>客戶</th><th>產品線</th><th class="num">毛利率</th></tr></thead><tbody>${DB.projects.map(p => { const b = finProjectBars(p.id); return `<tr><td class="k">${esc(p.t)}${finIsClosedProject(p) ? ' <span class="chip c-n">已結案</span>' : ''}</td><td>${esc(p.client || '—')}</td><td>${opts(p)}</td><td class="num">${pct(b.marginPct)}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">還沒有專案</div>';
  return panel('產品線彙總', '同一產品線少於 3 個已結案專案時只列個案、不算平均', table, '', true) + '<div style="height:12px"></div>' + panel('專案分類', '報價時參考同產品線的實際成本', assign, '', true);
}
function finSetProjMode(k) { S.finProjMode = k; render(); }
cfProjectView = function () {
  const seg = isOwner() ? `<div class="seg" style="margin-bottom:12px"><button class="${S.finProjMode === 'line' ? '' : 'on'}" onclick="finSetProjMode('proj')">專案</button><button class="${S.finProjMode === 'line' ? 'on' : ''}" onclick="finSetProjMode('line')">產品線</button></div>` : '';
  if (isOwner() && S.finProjMode === 'line') return seg + finProductView();
  const ids = (isOwner() ? DB.projects.map(p => p.id) : myFinanceProjects()).filter(id => P(id));
  if (!ids.length) return seg + cfEmpty('還沒有專案', isOwner() ? '建立專案後，這裡會顯示每個專案的收入、成本與可分配毛利。' : myProjects().length ? '你參與的專案都是「檢視」：看得到進度、任務與文件，金額只給編輯以上的參與者與負責人。' : '你目前沒有參與的專案。', isOwner() ? newProjectAction() : '');
  if (!ids.includes(S.proj)) S.proj = ids[0];
  const bar = `<div class="cf-bar"><div class="seg">${ids.map(id => `<button class="${S.proj === id ? 'on' : ''}" onclick="cfSetProj('${id}')">${esc(P(id).t)}</button>`).join('')}</div>${isOwner() ? '' : '<span class="cf-muted">只顯示你參與的專案</span>'}</div>`;
  return seg + bar + finBarsPanel(S.proj) + '<div style="height:12px"></div>' + vWaterfall(S.proj) + '<div style="height:12px"></div>' + cfPrev(5);
};

/* ---------- FIN-8：信用檔案室 ---------- */
function finCreditDocs(cat) { return (DB.assets || []).filter(a => a.credit === cat && a.status !== 'failed').sort((a, b) => (b.bornAt || 0) - (a.bornAt || 0)); }
function finCreditStale() {
  return FIN_CREDIT.filter(c => c.staleDays).map(c => {
    const last = finCreditDocs(c.id)[0];
    const age = last ? Math.floor((new Date(TODAY) - new Date(last.day || new Date(last.bornAt).toISOString().slice(0, 10))) / 864e5) : null;
    return { ...c, last, age, stale: !last || age > c.staleDays };
  }).filter(c => c.stale);
}
async function finTagCredit(assetRef, cat) {
  const a = (DB.assets || []).find(x => x.id === assetRef || x.assetId === assetRef);
  if (!isOwner() || !a) return deny();
  try {
    if (typeof OP_LIVE !== 'undefined' && OP_LIVE && a.assetId) {
      const res = await fetch('/api/company/operating/uploads', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assetId: a.assetId, creditCategory: cat }) });
      if (!res.ok) throw Error((await res.json().catch(() => ({}))).error || '沒有存成功');
    }
    a.credit = cat;
    audit('信用檔案', a.name, 'category', '', cat || '移出');
    toast(cat ? `已放進信用檔案室 · ${FIN_CREDIT.find(c => c.id === cat)?.nm}` : '已移出信用檔案室');
    render();
  } catch (e) { toast(esc(e.message)); }
}
function finCreditForm() {
  if (!isOwner()) return deny();
  const cands = (DB.assets || []).filter(a => a.status === 'ready' && !a.credit).sort((a, b) => (b.bornAt || 0) - (a.bornAt || 0)).slice(0, 80);
  if (!cands.length) return toast('沒有可以加入的檔案；先到「文件」上傳，或用「上傳新檔」');
  openForm({
    crumb: '信用檔案室', title: '加入信用檔案',
    fields: [{ k: 'a', label: '檔案', type: 'select', opts: cands.map(a => [a.id, `${a.day || ''} ${a.name}`]), req: true }, { k: 'c', label: '分類', type: 'select', opts: FIN_CREDIT.map(c => [c.id, `${c.nm} · ${c.hint}`]), req: true }],
    values: { a: cands[0].id, c: 'tax' },
    onSave: v => { finTagCredit(v.a, v.c); }
  });
}
function finCreditUpload(cat) {
  if (!isOwner()) return deny();
  if (typeof uploadFile !== 'function') return toast('這個環境不能上傳');
  uploadFile(null, rec => {
    const v = rec.versions[rec.versions.length - 1];
    if (v?.assetId) {
      if (!(DB.assets || []).some(a => a.assetId === v.assetId)) (DB.assets ||= []).push({ id: v.refCode || v.assetId, assetId: v.assetId, name: v.name, status: 'ready', day: TODAY, bornAt: Date.now(), credit: '' });
      finTagCredit(v.assetId, cat);
    } else toast('檔案存在本頁記憶體，沒有上傳到 R2，所以不能放進信用檔案室');
  });
}
function finCreditView() {
  const stale = new Set(finCreditStale().map(c => c.id));
  return panel('信用檔案室', '盡職調查時要拿得出來的文件', `<div class="rows">${FIN_CREDIT.map(c => {
    const docs = finCreditDocs(c.id);
    return `<div class="row cf-li" style="align-items:flex-start;flex-wrap:wrap"><span class="t" style="flex:1;min-width:220px"><b>${c.nm}</b>${stale.has(c.id) ? ` <span class="chip c-w">${docs.length ? '該更新了' : '還沒有文件'}</span>` : ''}<small class="cf-why">${c.hint}${c.staleDays ? ` · 超過 ${c.staleDays} 天沒更新會提醒` : ''}</small>
      ${docs.length ? `<span style="display:block;margin-top:4px">${docs.slice(0, 6).map(a => `<span class="chip c-n" style="margin:2px 4px 2px 0">${esc(a.name)} · ${esc(a.day || '')} <button class="link" aria-label="移出 ${esc(a.name)}" onclick="finTagCredit('${a.id}','')">${svg('x', 10)}</button></span>`).join('')}${docs.length > 6 ? `<span class="cf-muted">⋯ 另 ${docs.length - 6} 份</span>` : ''}</span>` : ''}</span>
      <button class="btn sm" onclick="finCreditUpload('${c.id}')">上傳新檔</button></div>`;
  }).join('')}</div>`, `<button class="btn sm" onclick="finCreditForm()">${svg('plus', 12)} 從既有檔案加入</button>`, true);
}

/* ---------- FIN-7：對外報告（銀行版、政府版） ---------- */
function finRanges(kind) {
  const months = DB.periods.filter(p => (p.snapshots || []).length).map(p => p.id).sort();
  const key = m => kind === 'bank' ? `${m.slice(0, 4)} Q${Math.ceil(Number(m.slice(5)) / 3)}` : `${m.slice(0, 4)} ${Number(m.slice(5)) <= 6 ? '上半年' : '下半年'}`;
  const out = {};
  months.forEach(m => { (out[key(m)] ||= []).push(m); });
  return Object.entries(out).map(([range, ms]) => ({ range, months: ms })).reverse();
}
function finRangeMonths(kind, range) {
  const [y, part] = range.split(' ');
  const q = kind === 'bank' ? Number(part.slice(1)) : null;
  const start = kind === 'bank' ? (q - 1) * 3 + 1 : part === '上半年' ? 1 : 7, len = kind === 'bank' ? 3 : 6;
  return Array.from({ length: len }, (_, i) => `${y}-${String(start + i).padStart(2, '0')}`);
}
function finLatestSnap(m) { const s = finSnapshots(m); return s[s.length - 1] || null; }
function finAllReports() { return DB.periods.flatMap(p => (p.reports || []).map(r => ({ ...r, host: p.id }))).sort((a, b) => b.at - a.at); }
function finNewReport(kind) {
  if (!isOwner()) return deny();
  const ranges = finRanges(kind);
  if (!ranges.length) return toast('還沒有封帳過的月份；報告只用封帳快照的數字');
  openForm({
    crumb: '報告', title: kind === 'bank' ? '新增銀行版報告（資金面）' : '新增政府版報告（非資金資產）',
    fields: [{ k: 'r', label: '期間', type: 'select', opts: ranges.map(r => [r.range, `${r.range}（已封帳 ${r.months.length} 個月）`]), req: true },
      { k: 'text', label: '負責人說明', type: 'textarea', rows: 5, ph: kind === 'bank' ? '例如：本季營收成長的來源、應收款的催收狀況、資金規劃' : '例如：本期產品進度、交付成果、團隊投入與下一階段計畫' }],
    values: { r: ranges[0].range, text: '' },
    effects: ['數字全部取自封帳快照，不會因為之後改帳而變', '核准前只能預覽，不能匯出'],
    onSave: v => {
      const months = finRangeMonths(kind, v.r), host = months[months.length - 1];
      finEditPeriod(host, `${kind === 'bank' ? '銀行版' : '政府版'}報告 ${v.r}`, rec => {
        rec.reports.push({ id: nid('RPT'), kind, range: v.r, at: Date.now(), by: DB.me, text: String(v.text || '').slice(0, 4000), approvedAt: 0, approvedBy: '' });
      }, ['報告草稿已建立，核准後才能匯出']);
    }
  });
}
function finApproveReport(host, id) {
  if (!isOwner()) return deny();
  finEditPeriod(host, '核准對外報告', rec => {
    const r = rec.reports.find(x => x.id === id);
    if (r) { r.approvedAt = Date.now(); r.approvedBy = DB.me; }
  }, ['報告已核准，可以匯出 PDF']);
}
function finReportData(r) {
  const months = finRangeMonths(r.kind, r.range);
  const snaps = months.map(m => ({ m, s: finLatestSnap(m) }));
  const last = [...snaps].reverse().find(x => x.s)?.s?.data || null;
  return { months, snaps, last };
}
function finExternalHtml(r) {
  const { snaps, last } = finReportData(r);
  const money = v => v == null ? '—' : nt(v);
  const draft = !r.approvedAt;
  const css = 'body{font:14px/1.6 -apple-system,"PingFang TC","Noto Sans TC",sans-serif;color:CanvasText;background:Canvas;max-width:860px;margin:32px auto;padding:0 24px}h1{font-size:22px;margin:0}h2{font-size:15px;margin:28px 0 8px;border-bottom:1px solid GrayText;padding-bottom:4px}table{width:100%;border-collapse:collapse}td,th{padding:5px 6px;border-bottom:1px solid color-mix(in srgb,GrayText 30%,transparent);text-align:left;vertical-align:top}.n{text-align:right;font-variant-numeric:tabular-nums}.meta{color:GrayText;font-size:12px}.draft{border:2px dashed GrayText;padding:8px 12px;margin:12px 0;font-weight:600}p{white-space:pre-wrap}';
  const head = `<h1>${r.kind === 'bank' ? '資金與營運報告' : '營運成果與資產報告'} · ${esc(r.range)}</h1><div class="meta">${new Date(r.at).toISOString().slice(0, 10)} 產出${r.approvedAt ? ` · ${new Date(r.approvedAt).toISOString().slice(0, 10)} 由負責人核准` : ''} · 管理報表，非經會計師查核</div>${draft ? '<div class="draft">草稿 · 尚未核准，請勿對外提供</div>' : ''}${r.text ? `<h2>負責人說明</h2><p>${esc(r.text)}</p>` : ''}`;
  let body = '';
  if (r.kind === 'bank') {
    body += `<h2>每月收支（不含代收代付）</h2><table><tr><th>月份</th><th class="n">收入</th><th class="n">支出</th><th class="n">淨額</th><th>狀態</th></tr>${snaps.map(({ m, s }) => `<tr><td>${cfMonthLabel(m)}</td><td class="n">${s ? money(s.data.kpi.income) : '—'}</td><td class="n">${s ? money(s.data.kpi.expense) : '—'}</td><td class="n">${s ? money(s.data.kpi.net) : '—'}</td><td>${s ? `已封帳（v${s.v}）` : '缺快照（未封帳）'}</td></tr>`).join('')}</table>`;
    body += `<h2>資金狀況（${last && last.month ? cfMonthLabel(last.month) : '—'} 封帳時）</h2><table>${last?.cash ? `<tr><td>現金</td><td class="n">${money(last.cash.cash)}</td></tr><tr><td>每月支出</td><td class="n">${money(last.cash.burn)}</td></tr><tr><td>可撐月數</td><td class="n">${last.cash.runway}</td></tr>` : '<tr><td colspan="2">現金帳戶尚未設定</td></tr>'}<tr><td>未收期款</td><td class="n">${money(last?.receivables?.open)}</td></tr><tr><td>其中逾期</td><td class="n">${money(last?.receivables?.overdue)}</td></tr></table>`;
    const vat = snaps.filter(x => x.s?.data?.vat);
    body += `<h2>401 申報勾稽</h2>${vat.length ? `<table><tr><th>期別</th><th>項目</th><th class="n">401 表</th><th class="n">我們的帳</th><th class="n">差異</th><th>原因</th></tr>${vat.flatMap(({ m, s }) => s.data.vat.filter(v => v.filed != null).map(v => `<tr><td>${cfMonthLabel(m)}</td><td>${esc(v.l)}</td><td class="n">${money(v.filed)}</td><td class="n">${money(v.ours)}</td><td class="n">${money(v.diff)}</td><td>${esc(v.note || '')}</td></tr>`)).join('')}</table>` : '<div class="meta">本期沒有填入 401 表數字</div>'}`;
    const d = last?.discipline || {};
    body += `<h2>財務紀律</h2><table><tr><td>封帳準時率</td><td class="n">${d.onTimeRate == null ? '—' : d.onTimeRate + '%'}</td></tr><tr><td>憑證完整率</td><td class="n">${d.voucherRate == null ? '—' : d.voucherRate + '%'}</td></tr><tr><td>銀行對帳差異率</td><td class="n">${d.reconDiffRate == null ? '—' : d.reconDiffRate + '%'}</td></tr><tr><td>401 差異說明率</td><td class="n">${d.vatExplainedRate == null ? '—' : d.vatExplainedRate + '%'}</td></tr><tr><td>平均收款天數</td><td class="n">${d.collectDays == null ? '—' : d.collectDays + ' 天'}</td></tr></table>`;
    body += `<h2>可提供的文件</h2><table>${['tax', 'bank'].flatMap(c => finCreditDocs(c).slice(0, 8).map(a => `<tr><td>${esc(FIN_CREDIT.find(x => x.id === c).nm)}</td><td>${esc(a.name)}</td><td>${esc(a.day || '')}</td></tr>`)).join('') || '<tr><td>信用檔案室還沒有稅務或銀行文件</td></tr>'}</table>`;
  } else {
    const roll = finLineRollup().filter(x => x.n);
    body += `<h2>產品線</h2>${roll.length ? `<table><tr><th>產品線</th><th class="n">專案</th><th class="n">已結案</th><th class="n">平均毛利率</th></tr>${roll.map(x => `<tr><td>${esc(x.line)}</td><td class="n">${x.n}</td><td class="n">${x.closed}</td><td class="n">${x.avg == null ? '少於 3 案' : x.avg + '%'}</td></tr>`).join('')}</table>` : '<div class="meta">專案還沒有分產品線</div>'}`;
    const months = finRangeMonths(r.kind, r.range);
    const inRange = d => months.includes(String(d || '').slice(0, 7));
    body += `<h2>專案實績</h2><table><tr><th>專案</th><th>客戶</th><th class="n">完成度</th><th class="n">期內完成的里程碑</th><th class="n">投入工時</th></tr>${DB.projects.map(p => { const b = finProjectBars(p.id); const ms = (DB.milestones || []).filter(m => m.projectId === p.id && m.state === 'done' && inRange(m.dueOn)); return `<tr><td>${esc(p.t)}</td><td>${esc(p.client || '')}</td><td class="n">${b.completion == null ? '—' : b.completion + '%'}</td><td class="n">${ms.length}</td><td class="n">${b.laborHours} 小時</td></tr>`; }).join('')}</table>`;
    const hours = {};
    Object.keys(DB.timesheet || {}).filter(k => !k.startsWith('__') && Array.isArray(DB.timesheet[k])).forEach(who => months.forEach(m => { const v = typeof tsProjectMinutes === 'function' ? tsProjectMinutes(who, m) : {}; Object.entries(v).forEach(([pid, min]) => { hours[pid] = (hours[pid] || 0) + min; }); }));
    body += `<h2>期內人力投入（本人確認的出勤，按專案）</h2><table>${Object.entries(hours).map(([pid, min]) => `<tr><td>${esc(pid === '公司層級' ? '公司層級' : (P(pid)?.t || pid))}</td><td class="n">${Math.round(min / 6) / 10} 小時</td></tr>`).join('') || '<tr><td>期內沒有出勤紀錄</td></tr>'}</table>`;
    body += `<h2>團隊與合約</h2><table><tr><td>成員</td><td class="n">${Object.keys(DB.people).length} 人</td></tr><tr><td>進行中與已簽的合約</td><td class="n">${(DB.contracts || []).length} 份</td></tr></table>`;
    body += `<h2>可提供的文件</h2><table>${['company', 'contract', 'report'].flatMap(c => finCreditDocs(c).slice(0, 8).map(a => `<tr><td>${esc(FIN_CREDIT.find(x => x.id === c).nm)}</td><td>${esc(a.name)}</td><td>${esc(a.day || '')}</td></tr>`)).join('') || '<tr><td>信用檔案室還沒有公司或合約文件</td></tr>'}</table>`;
  }
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(r.range)} ${r.kind === 'bank' ? '銀行版' : '政府版'}</title><style>${css}</style></head><body>${head}${body}</body></html>`;
}
function finOpenExternal(host, id) {
  const r = finAllReports().find(x => x.id === id && x.host === host);
  if (r) finOpenHtml(finExternalHtml(r));
}
function finReportView() {
  if (!isOwner()) return cfBoundary('對外報告由負責人處理', '報告會給銀行與政府看，需要負責人核准。');
  const reps = finAllReports();
  const row = r => `<div class="row cf-li"><span class="chip ${r.kind === 'bank' ? 'c-o' : 'c-p'}">${r.kind === 'bank' ? '銀行版' : '政府版'}</span><span class="t">${esc(r.range)}<small class="cf-why">${new Date(r.at).toISOString().slice(0, 10)} 建立${r.approvedAt ? ` · ${new Date(r.approvedAt).toISOString().slice(0, 10)} 核准` : ' · 草稿'}</small></span>
    ${r.approvedAt ? `<span class="chip c-o">${svg('check', 10)} 已核准</span>` : `<button class="btn sm pri" onclick="finApproveReport('${r.host}','${r.id}')">核准</button>`}<button class="btn sm" onclick="finOpenExternal('${r.host}','${r.id}')">${r.approvedAt ? '匯出 PDF' : '預覽'}</button></div>`;
  const stale = finCreditStale();
  return `<div class="kpis" style="margin-bottom:12px">
      <div class="kpi"><div class="lb">銀行版 · 資金面</div><div class="v">${reps.filter(r => r.kind === 'bank').length}</div><div class="s">每季一份：營收、現金、應收、401、紀律</div></div>
      <div class="kpi"><div class="lb">政府版 · 非資金資產</div><div class="v">${reps.filter(r => r.kind === 'gov').length}</div><div class="s">每半年一份：產品、專案實績、人力投入、文件</div></div>
      <div class="kpi"><div class="lb">信用檔案</div><div class="v" style="${stale.length ? 'color:var(--warn)' : ''}">${stale.length ? stale.length + ' 類待更新' : '齊全'}</div><div class="s">${stale.map(c => c.nm).join('、') || '稅務與銀行文件都在期限內'}</div></div></div>`
    + panel('對外報告', '數字取自封帳快照 · 核准後才能匯出', reps.length ? `<div class="rows">${reps.map(row).join('')}</div>` : '<div class="empty">還沒有報告。先封帳，再從封帳的月份產出報告。</div>',
      `<span style="display:flex;gap:6px"><button class="btn sm" onclick="finNewReport('bank')">${svg('plus', 12)} 銀行版</button><button class="btn sm" onclick="finNewReport('gov')">${svg('plus', 12)} 政府版</button></span>`, true)
    + '<div style="height:12px"></div>' + finCreditView();
}
