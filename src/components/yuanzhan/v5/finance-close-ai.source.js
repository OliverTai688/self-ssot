/* ==================================================================
   RES-044 FIN-11：月結助理（帳務 · 月結最上方）
   負責人只做兩件事：回答問題、把必要的檔案拖進來（銀行對帳單、Simpany 匯出檔、401 表 PDF）。
   系統負責匯入、配對、填 401、寫異常說明、建議用途，最後整理成一張清單；
   負責人按一次「確認並完成」才寫進帳裡並鎖帳（金流是高風險模組，AI 不直接寫帳）。
   盤點（finAiState）由程式算，模型只負責問與整理（/api/company/operating/ai/close）。
   ================================================================== */
const FIN_AI = {};
function finAi(m) { return (FIN_AI[m] ||= { msgs: [], reply: null, plan: {}, busy: false, started: false }); }

/* ---------- 盤點：給模型看的資料，全部由程式算 ---------- */
function finAiState(m) {
  const mailed = finMailed(m);
  const purchase = DB.invoices.filter(i => i.d.slice(0, 7) === m && i.dir === 'purchase' && i.st !== 'void');
  const invSug = finInvSuggest(m);
  const sugTxn = Object.fromEntries(invSug.map(s => [s.i.id, s.t]));
  const usage = purchase.filter(i => !i.usage).map(i => {
    const t = TX(i.m) || sugTxn[i.id];
    const suggest = t ? [t.cat, t.p && t.p !== '公司層級' ? cfProjLabel(t.p) : '公司營運'].filter(Boolean).join('・') : '';
    return { invoiceId: i.id, label: `${i.no} ${i.party || ''} ${nt(i.total)}`, suggest };
  });
  const vatRec = finPeriodRec(m)?.vat || {};
  return {
    month: m,
    today: TODAY,
    locked: cfLocked(m),
    checks: cfChecks(m).map(c => ({ l: c.l, n: c.n, of: c.of, ok: !!c.ok })),
    findings: finFindings(m).slice(0, 20).map(f => ({ id: f.id, rule: f.rule, sev: f.sev, title: f.title, amount: f.amount, answer: f.answer })),
    paper: finPaperTx(m).filter(t => !mailed.has(t.id)).map(t => ({ id: t.id, d: t.d, t: t.t, amt: t.amt })),
    uploads: { bank: DB.bank.filter(b => b.d.slice(0, 7) === m).length, purchase: purchase.length, sales: DB.invoices.filter(i => i.d.slice(0, 7) === m && i.dir === 'sales').length, monthEnded: m < TODAY.slice(0, 7) },
    bankSuggest: cfLocked(m) ? [] : cfSuggest(m).map(s => ({ bankId: s.b.id, txnId: s.t.id, label: `${s.b.t} ↔ ${s.t.t}`, amount: s.b.amt })),
    invoiceSuggest: invSug.map(s => ({ invoiceId: s.i.id, txnId: s.t.id, label: `${s.i.no} ${s.i.party || ''} ↔ ${s.t.t}`, amount: s.i.total })),
    usage,
    vat: finIsVatMonth(m) ? { months: finVatMonths(m), filled: vatRec.sales != null || vatRec.purchase != null, rows: (finVatRows(m) || []).filter(r => r.diff).map(r => ({ key: r.key, l: r.l, diff: r.diff, note: r.note })) } : null,
    lateMilestones: (Array.isArray(DB.milestones) ? DB.milestones : []).filter(x => (x.dueOn || '').slice(0, 7) === m && x.dueOn < TODAY && x.state !== 'done').map(x => ({ id: x.id, title: x.title, dueOn: x.dueOn })),
    bankOnly: (() => { const sug = new Set(cfSuggest(m).map(s => s.b.id)); return cfLocked(m) ? [] : DB.bank.filter(b => b.d.slice(0, 7) === m && !b.m && !sug.has(b.id)).map(b => ({ bankId: b.id, d: b.d, t: b.t, amt: b.amt })); })(),
    planned: Object.keys(finAi(m).plan).map(k => k.startsWith('adopt_bank:') ? 'adopt:' + k.slice(11) : k)
  };
}

/* ---------- 清單：模型提的動作，按「確認並完成」才寫入 ---------- */
function finAiKey(a) {
  return a.type === 'answer' ? 'answer:' + a.findingId : a.type === 'vat_note' ? 'vat_note:' + a.key : a.type === 'accept_bank' ? 'bank:' + a.bankId
    : a.type === 'accept_invoice' ? 'inv:' + a.invoiceId : a.type === 'usage' ? 'usage:' + a.invoiceId : a.type === 'adopt_bank' ? 'adopt_bank:' + a.bankId : a.type;
}
function finAiLabel(m, a) {
  const f = id => finFindings(m).find(x => x.id === id);
  switch (a.type) {
    case 'answer': return `說明「${f(a.findingId)?.title || a.findingId}」：${a.text}`;
    case 'mail': return `${a.txnIds.length} 張紙本憑證標記為 ${a.sentOn.slice(5).replace('-', '/')} 寄給 Simpany`;
    case 'vat': return `記下 401 表數字（銷售額 ${a.sales == null ? '—' : nt(a.sales)}、進項 ${a.purchase == null ? '—' : nt(a.purchase)}）`;
    case 'vat_note': return `401 差異原因：${a.text}`;
    case 'accept_bank': { const b = DB.bank.find(x => x.id === a.bankId), t = TX(a.txnId); return `銀行勾稽：${b?.t || a.bankId} ↔ ${t?.t || a.txnId}`; }
    case 'accept_invoice': { const i = DB.invoices.find(x => x.id === a.invoiceId), t = TX(a.txnId); return `發票勾稽：${i?.no || a.invoiceId} ↔ ${t?.t || a.txnId}`; }
    case 'usage': { const i = DB.invoices.find(x => x.id === a.invoiceId); return `發票用途：${i?.no || a.invoiceId} → ${a.text}`; }
    case 'adopt_bank': { const b = DB.bank.find(x => x.id === a.bankId); return `補入帳：${b?.t || a.title} ${b ? nt(b.amt) : ''}（類別 ${a.category}，憑證用銀行對帳單）`; }
    case 'lock': return `存一份月結報告，鎖定 ${Number(m.slice(5))} 月`;
    default: return a.type;
  }
}
function finAiMerge(m, actions) {
  const st = finAi(m);
  (actions || []).forEach(a => { st.plan[finAiKey(a)] = a; });
}

/* ---------- 和伺服器來回 ---------- */
async function finAiSend(m, input) {
  const st = finAi(m);
  if (st.busy) return;
  st.busy = true;
  st.started = true;
  if (input.text) st.msgs.push({ who: 'me', text: input.text });
  if (input.uploaded) st.msgs.push({ who: 'me', text: '上傳了：' + input.uploaded });
  render();
  try {
    if (!OP_LIVE) throw Error('預覽模式沒有連到伺服器，月結助理需要真實資料');
    const res = await fetch('/api/company/operating/ai/close', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state: finAiState(m), ...input }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Error(body.error || '月結助理沒有回應');
    st.reply = body.reply;
    st.msgs.push({ who: 'ai', text: body.reply.say || '' });
    finAiMerge(m, body.reply.actions);
  } catch (e) {
    st.msgs.push({ who: 'ai', text: '（' + e.message + '）' });
  } finally {
    st.busy = false;
    render();
  }
}
function finAiStart(m) { finAiSend(m, { text: '' }); }
const finAiQid = q => String(q.id).replace(/[^\w-]/g, '_');
function finAiAnswer(m, qid) {
  const st = finAi(m), q = (st.reply?.questions || []).find(x => finAiQid(x) === qid);
  const el = getById('finAiQ_' + qid);
  const text = (el?.value || '').trim();
  if (!q || !text) return toast('請先回答');
  finAiSend(m, { text, questionId: q.id, findingId: q.findingId, kind: q.kind });
}
function finAiQuick(m, qid, text) {
  const el = getById('finAiQ_' + qid);
  if (el) el.value = text;
  finAiAnswer(m, qid);
}

/* ---------- 上傳：銀行 CSV、Simpany 匯出檔（CSV／XLSX）、401 表 PDF ---------- */
function finAiPick(m) {
  const input = doc.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = '.csv,.xlsx,.txt,.pdf';
  input.style.display = 'none';
  root.append(input);
  input.onchange = async () => {
    const files = [...(input.files || [])];
    input.remove();
    if (files.length) await finAiFiles(m, files);
  };
  input.click();
}
function finAiImportInvoices(parsed) {
  const key = i => i.dir + '|' + i.no;
  const existing = new Map(DB.invoices.map(i => [key(i), i]));
  const rows = parsed.filter(i => !existing.has(key(i)) || ['st', 'net', 'tax', 'total'].some(k => existing.get(key(i))[k] !== i[k]));
  if (!rows.length) return 0;
  finPendingInv = rows;
  finCommitInvoices();
  return rows.length;
}
function finAiImportBank(parsed) {
  const seen = new Set(DB.bank.map(b => b.d + '|' + b.amt + '|' + b.t));
  const rows = parsed.filter(r => !seen.has(r.d + '|' + r.amt + '|' + r.t) && !cfLocked(r.d.slice(0, 7))).map(r => ({ id: nid('BK'), d: r.d, t: r.t, amt: r.amt, m: '' }));
  if (!rows.length) return 0;
  commit('create', '銀行明細', '月結助理匯入 ' + rows.length + ' 列', () => { DB.bank.push(...rows); return ['匯入 ' + rows.length + ' 列']; }, () => { DB.bank = DB.bank.filter(b => !rows.includes(b)); });
  return rows.length;
}
async function finAiFiles(m, files) {
  if (!isOwner()) return deny();
  const done = [];
  let pdf = null;
  for (const file of files) {
    try {
      if (file.size > 20 * 1024 * 1024) throw Error(`${file.name} 超過 20 MB`);
      if (/\.pdf$/i.test(file.name)) {
        if (!OP_LIVE) throw Error('預覽模式不能上傳 PDF');
        const signed = await presignUpload(file, { origin: 'library', space: 'team' });
        try { await putToR2(signed.uploadUrl, file); await finalizeUpload(signed.assetId); }
        catch (e) { await finalizeUpload(signed.assetId, 'failed').catch(() => {}); throw e; }
        (DB.assets ||= []).push({ id: signed.refCode, assetId: signed.assetId, name: file.name, status: 'ready', day: TODAY, bornAt: Date.now(), credit: '' });
        await finTagCredit(signed.assetId, 'tax');
        pdf = { ref: signed.refCode, title: file.name };
        done.push(`401 表 ${file.name}（也放進信用檔案室 · 稅務）`);
        continue;
      }
      const rows = await finReadInvoiceFile(file);
      if (rows.some(r => r.some(c => /發票號碼/.test(c)))) {
        const parsed = finParseInvoices(rows);
        const n = finAiImportInvoices(parsed);
        done.push(`${parsed[0]?.dir === 'sales' ? '銷項' : '進項'}發票 ${n} 張${parsed.length - n ? `（${parsed.length - n} 張已存在）` : ''}`);
      } else {
        const parsed = cfParseBank(await file.text());
        const n = finAiImportBank(parsed);
        done.push(`銀行明細 ${n} 列${parsed.length - n ? `（${parsed.length - n} 列已存在或在已結帳月份）` : ''}`);
      }
    } catch (e) { toast(esc(e.message)); }
  }
  if (done.length || pdf) await finAiSend(m, { text: '', uploaded: done.join('、'), ...(pdf ? { fileRef: pdf.ref, fileTitle: pdf.title } : {}) });
}

/* ---------- 確認並完成：把清單寫進帳裡 ---------- */
function finAiApply(m) {
  if (!isOwner()) return deny();
  const st = finAi(m), acts = Object.values(st.plan);
  if (!acts.length) return toast('清單是空的');
  const by = t => acts.filter(a => a.type === t);
  const done = [];
  const finds = Object.fromEntries(finFindings(m).map(f => [f.id, f]));
  const answers = by('answer').filter(a => finds[a.findingId]);
  const mail = by('mail')[0];
  const vat = by('vat')[0], notes = by('vat_note');
  if (answers.length || mail || vat || notes.length) {
    finEditPeriod(m, '月結助理：說明、寄件與 401', rec => {
      answers.forEach(a => {
        const f = finds[a.findingId];
        rec.findings = rec.findings.filter(x => x.id !== a.findingId);
        rec.findings.push({ id: f.id, rule: f.rule, ref: f.ref, title: f.title, amount: f.amount, sev: f.sev, answer: a.text.slice(0, 300), by: DB.me, at: Date.now() });
      });
      if (mail) {
        const paper = new Set(finPaperTx(m).map(t => t.id)), ids = mail.txnIds.filter(id => paper.has(id));
        if (ids.length) rec.mailing = { ...rec.mailing, batches: [...(rec.mailing.batches || []), { sentOn: mail.sentOn, txns: ids, by: DB.me, at: Date.now() }] };
      }
      if (vat && finIsVatMonth(m)) {
        const keep = (k, v) => v == null ? rec.vat[k] ?? null : v;
        rec.vat = { ...rec.vat, sales: keep('sales', vat.sales), salesTax: keep('salesTax', vat.salesTax), purchase: keep('purchase', vat.purchase), purchaseTax: keep('purchaseTax', vat.purchaseTax), payable: keep('payable', vat.payable), by: DB.me, at: Date.now() };
      }
      if (notes.length) rec.vat = { ...rec.vat, notes: { ...(rec.vat.notes || {}), ...Object.fromEntries(notes.map(n => [n.key, n.text.slice(0, 200)])) } };
    }, ['月結助理整理的說明、寄件與 401 已寫入']);
    if (answers.length) done.push(`${answers.length} 則異常說明`);
    if (mail) done.push('紙本寄件');
    if (vat || notes.length) done.push('401 勾稽');
  }
  const banks = by('accept_bank').map(a => ({ b: DB.bank.find(x => x.id === a.bankId), t: TX(a.txnId) }))
    .filter(x => x.b && x.t && !x.b.m && !cfLocked(x.b.d.slice(0, 7)) && !DB.bank.some(y => y.m === x.t.id));
  if (banks.length) {
    commit('update', '對帳', `月結助理勾稽 ${banks.length} 筆`, () => { banks.forEach(x => { x.b.m = x.t.id; }); return [`銀行與內帳勾稽 ${banks.length} 筆`]; }, () => banks.forEach(x => { x.b.m = ''; }));
    done.push(`${banks.length} 筆銀行勾稽`);
  }
  const invs = by('accept_invoice').map(a => ({ i: DB.invoices.find(x => x.id === a.invoiceId), t: TX(a.txnId) }))
    .filter(x => x.i && x.t && !x.i.m && !DB.invoices.some(y => y.m === x.t.id));
  const uses = by('usage').map(a => ({ i: DB.invoices.find(x => x.id === a.invoiceId), text: a.text })).filter(x => x.i);
  if (invs.length || uses.length) {
    const was = invs.map(x => x.t.tax), wasUse = uses.map(x => x.i.usage);
    commit('update', '發票勾稽', `月結助理：發票 ${invs.length} 張、用途 ${uses.length} 張`, () => {
      invs.forEach(x => { x.i.m = x.t.id; x.t.tax = x.i.tax; });
      uses.forEach(x => { x.i.usage = x.text.slice(0, 60); });
      return [`發票勾稽 ${invs.length} 張`, `發票用途 ${uses.length} 張`];
    }, () => { invs.forEach((x, k) => { x.i.m = ''; x.t.tax = was[k]; }); uses.forEach((x, k) => { x.i.usage = wasUse[k]; }); });
    if (invs.length) done.push(`${invs.length} 張發票勾稽`);
    if (uses.length) done.push(`${uses.length} 張發票用途`);
  }
  const adopts = by('adopt_bank').map(a => ({ a, b: DB.bank.find(x => x.id === a.bankId) })).filter(x => x.b && !x.b.m && !cfLocked(x.b.d.slice(0, 7)));
  if (adopts.length) {
    const made = adopts.map(x => ({ b: x.b, t: { id: nid('TXN'), d: x.b.d, t: (x.a.title || x.b.t).slice(0, 60), p: '公司層級', cat: x.a.category.slice(0, 30), amt: x.b.amt, pass: false, v: ['銀行對帳單'], files: [], note: '月結助理依銀行明細補入帳' + (finds['A1:' + x.b.id] && answers.find(y => y.findingId === 'A1:' + x.b.id) ? '：' + answers.find(y => y.findingId === 'A1:' + x.b.id).text : '') } }));
    commit('create', '交易', `月結助理補入帳 ${made.length} 筆`, () => { made.forEach(x => { DB.txns.push(x.t); x.b.m = x.t.id; }); return [`依銀行明細補入帳 ${made.length} 筆`, '已和銀行明細勾稽']; },
      () => { const ids = new Set(made.map(x => x.t.id)); DB.txns = DB.txns.filter(t => !ids.has(t.id)); made.forEach(x => { x.b.m = ''; }); });
    done.push(`${made.length} 筆補入帳`);
  }
  let locked = false;
  if (by('lock').length && !cfLocked(m)) {
    const left = cfChecks(m).filter(c => !c.ok);
    if (left.length) st.msgs.push({ who: 'ai', text: `還不能鎖帳：${left.map(c => c.l).join('、')}。` });
    else { S.cfMonth = m; cfLock(); locked = cfLocked(m); if (locked) done.push(`鎖定 ${Number(m.slice(5))} 月並存了月結報告`); }
  }
  st.plan = {};
  st.msgs.push({ who: 'ai', text: done.length ? `完成：${done.join('、')}。` : '沒有需要寫入的項目。' });
  if (st.reply) st.reply = { ...st.reply, actions: [], done: false };
  render();
  if (!locked && !cfLocked(m)) finAiSend(m, { text: '', uploaded: '（剛套用完清單）' });
}

/* ---------- 畫面 ---------- */
function finAiPanel(m) {
  const st = finAi(m);
  const plan = Object.values(st.plan);
  const fid = finAiQid;
  const msgs = st.msgs.slice(-8).map(x => `<div class="row cf-li" style="${x.who === 'me' ? 'justify-content:flex-end' : ''}"><span class="t" style="white-space:pre-wrap;${x.who === 'me' ? 'text-align:right;color:var(--text-2)' : ''}">${x.who === 'ai' ? svg('bolt', 12) + ' ' : ''}${esc(x.text)}</span></div>`).join('');
  const qs = (st.reply?.questions || []).map(q => `<div class="row cf-li" style="flex-wrap:wrap;gap:6px;align-items:flex-start"><span class="t" style="flex:1 1 100%"><b>${esc(q.text)}</b></span>
    <span style="display:flex;gap:6px;flex:1 1 100%"><input id="finAiQ_${fid(q)}" placeholder="${q.kind === 'mail' ? '例如：12/3 寄出' : q.kind === 'vat' ? '例如：115000, 5750, 40000, 2000' : '一句話回答'}" aria-label="${esc(q.text)}" style="flex:1">
    ${q.kind === 'mail' ? `<button class="btn sm" onclick="finAiQuick('${m}','${fid(q)}','今天寄出')">今天寄出</button><button class="btn sm" onclick="finAiQuick('${m}','${fid(q)}','還沒寄')">還沒寄</button>` : ''}
    ${q.kind === 'yesno' ? `<button class="btn sm" onclick="finAiQuick('${m}','${fid(q)}','是')">是</button><button class="btn sm" onclick="finAiQuick('${m}','${fid(q)}','否')">否</button>` : ''}
    <button class="btn sm pri" onclick="finAiAnswer('${m}','${fid(q)}')" ${st.busy ? 'disabled' : ''}>回答</button></span></div>`).join('');
  const ups = (st.reply?.uploads || []);
  const upBox = `<div class="cf-close-foot" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${ups.length ? `<span class="t" style="flex:1 1 100%">${svg('download', 12)} 需要你上傳：${ups.map(u => esc(u.text)).join('；')}</span>` : ''}<button class="btn sm" onclick="finAiPick('${m}')" ${st.busy ? 'disabled' : ''}>選擇檔案</button><span class="cf-muted">銀行對帳單 CSV、Simpany 匯出檔（CSV／XLSX）、401 表 PDF，一次可以選好幾個</span></div>`;
  const planBox = plan.length ? `<div class="rows">${plan.map(a => `<div class="row cf-li"><span class="ic">${svg('check', 11)}</span><span class="t">${esc(finAiLabel(m, a))}</span></div>`).join('')}</div>
    <div class="cf-close-foot" style="display:flex;gap:8px;align-items:center"><button class="btn pri" onclick="finAiApply('${m}')" ${st.busy ? 'disabled' : ''}>${svg('check', 12)} 確認並完成（${plan.length} 項）</button><span class="cf-muted">按下去之前不會寫進帳裡</span></div>` : '';
  const body = !st.started
    ? `<div class="cf-close-foot" style="display:flex;gap:8px;align-items:center"><button class="btn pri" onclick="finAiStart('${m}')">${svg('bolt', 12)} 讓 AI 帶我結 ${Number(m.slice(5))} 月</button><span class="cf-muted">它會問你問題、告訴你要上傳什麼，其他它來做；最後你按一次確認</span></div>`
    : `${msgs ? `<div class="rows">${msgs}</div>` : ''}${st.busy ? '<div class="empty">整理中…</div>' : ''}${qs ? `<div class="rows">${qs}</div>` : ''}${planBox}${cfLocked(m) ? '' : upBox}`;
  return panel('月結助理', plan.length ? `清單 ${plan.length} 項，等你確認` : cfLocked(m) ? '這個月已鎖帳' : 'AI 問、你答', body, '', true) + '<div style="height:12px"></div>';
}
