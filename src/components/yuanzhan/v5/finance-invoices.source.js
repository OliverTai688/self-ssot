/* ==================================================================
   RES-044 FIN-2：發票（帳務 · 對帳 → 發票）
   來源是 Simpany 的匯出檔：稅務申報 → 電子進項管家（進項）、電子發票 → 發票列表（銷項）。
   - 匯入：CSV 或 XLSX；用欄名辨認（發票號碼、發票日期、賣方／買受人、未稅、稅額、含稅…）
   - 勾稽：金額（未稅或含稅）相同、日期差 7 日內的交易當建議配對，人按確認
   - 用途：從帳本的類別與專案產出建議用途，匯出成 CSV 給負責人抄回 Simpany
   ================================================================== */
if (!Array.isArray(DB.invoices)) DB.invoices = [];

const FIN_INV_COLS = {
  no: ['發票號碼', '號碼'],
  d: ['發票日期', '開立日期', '日期'],
  st: ['發票狀態', '狀態'],
  taxId: ['賣方統編', '買受人統編', '買方統編', '統一編號', '統編'],
  party: ['賣方名稱', '買受人名稱', '買方名稱', '公司名稱', '名稱'],
  detail: ['明細', '品名', '品項'],
  net: ['未稅金額', '銷售額', '未稅'],
  tax: ['稅額', '營業稅'],
  total: ['含稅金額', '總金額', '發票金額', '含稅', '總計', '金額'],
  taxType: ['課稅別', '稅別'],
  usage: ['發票用途', '用途']
};
const finInvLabel = i => `${i.d.slice(5)} ${i.no} ${i.party || ''}`.trim();

/* ---------- XLSX：zip 解壓用瀏覽器內建的 DecompressionStream，不另外裝套件 ---------- */
async function finUnzip(buf) {
  const dv = new DataView(buf);
  let e = buf.byteLength - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw Error('讀不懂這個 XLSX 檔，請改存成 CSV 再匯入');
  const n = dv.getUint16(e + 10, true), files = {};
  let p = dv.getUint32(e + 16, true);
  const dec = new TextDecoder();
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    files[dec.decode(new Uint8Array(buf, p + 46, nlen))] = { method, csize, off };
    p += 46 + nlen + xlen + clen;
  }
  return async name => {
    const f = files[name];
    if (!f) return null;
    const lnl = dv.getUint16(f.off + 26, true), lxl = dv.getUint16(f.off + 28, true);
    const data = new Uint8Array(buf.slice(f.off + 30 + lnl + lxl, f.off + 30 + lnl + lxl + f.csize));
    if (f.method === 0) return dec.decode(data);
    if (typeof DecompressionStream !== 'function') throw Error('這個瀏覽器不支援解壓 XLSX，請改存成 CSV 再匯入');
    const out = await new Response(new Response(data).body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    return dec.decode(out);
  };
}
async function finXlsxRows(buf) {
  const read = await finUnzip(buf);
  const parse = xml => new DOMParser().parseFromString(xml, 'application/xml');
  const strings = [];
  const ss = await read('xl/sharedStrings.xml');
  if (ss) [...parse(ss).getElementsByTagName('si')].forEach(si => strings.push([...si.getElementsByTagName('t')].map(t => t.textContent).join('')));
  const sheet = await read('xl/worksheets/sheet1.xml');
  if (!sheet) throw Error('XLSX 裡找不到第一個工作表');
  const colIdx = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  return [...parse(sheet).getElementsByTagName('row')].map(row => {
    const out = [];
    [...row.getElementsByTagName('c')].forEach(c => {
      const t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      const val = t === 's' ? strings[Number(v)] ?? '' : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map(x => x.textContent).join('') : v;
      out[colIdx(c.getAttribute('r') || 'A1')] = String(val).trim();
    });
    return Array.from(out, x => x ?? '');
  });
}
/** Excel 存的日期可能是序號（45000 之類）。 */
function finCellDate(s) {
  const t = String(s || '').trim();
  if (/^\d{5}(\.\d+)?$/.test(t)) return new Date(Date.UTC(1899, 11, 30) + Number(t) * 864e5).toISOString().slice(0, 10);
  return cfCsvDate(t);
}
function finParseInvoices(rows, dirHint) {
  const hi = rows.findIndex(r => r.some(c => /發票號碼/.test(c)));
  if (hi < 0) throw Error('找不到「發票號碼」欄。請匯入 Simpany 電子進項管家或發票列表的匯出檔');
  const head = rows[hi];
  const col = k => FIN_INV_COLS[k].map(name => head.findIndex(h => h.replace(/\s/g, '') === name)).find(i => i >= 0) ?? FIN_INV_COLS[k].map(name => head.findIndex(h => h.includes(name))).find(i => i >= 0) ?? -1;
  const ix = Object.fromEntries(Object.keys(FIN_INV_COLS).map(k => [k, col(k)]));
  const joined = head.join(' ');
  const dir = /賣方/.test(joined) ? 'purchase' : /買受人|買方/.test(joined) ? 'sales' : dirHint;
  if (!dir) throw Error('看不出是進項還是銷項（欄名沒有「賣方」或「買受人」）');
  const out = [];
  for (const r of rows.slice(hi + 1)) {
    const no = String(r[ix.no] || '').replace(/[\s-]/g, '').toUpperCase();
    const d = finCellDate(r[ix.d]);
    if (!/^[A-Z]{2}\d{8}$/.test(no) || !d) continue;
    const st = /作廢/.test(r[ix.st] || '') ? 'void' : /折讓/.test(r[ix.st] || '') ? 'allowance' : 'valid';
    const taxType = ix.taxType >= 0 ? r[ix.taxType] : '';
    let net = ix.net >= 0 ? cfCsvNum(r[ix.net]) : NaN, tax = ix.tax >= 0 ? cfCsvNum(r[ix.tax]) : NaN, total = ix.total >= 0 ? cfCsvNum(r[ix.total]) : NaN;
    if (!Number.isFinite(total) && Number.isFinite(net)) total = net + (Number.isFinite(tax) ? tax : 0);
    if (!Number.isFinite(net) && Number.isFinite(total)) {
      // 只有含稅金額：應稅照 5% 拆，其他（零稅率、免稅）不拆
      if (/零稅|免稅/.test(taxType)) { net = total; tax = 0; } else { net = Math.round(total / 1.05); tax = total - net; }
    }
    if (!Number.isFinite(tax)) tax = Number.isFinite(total) && Number.isFinite(net) ? total - net : 0;
    if (!Number.isFinite(net) || !Number.isFinite(total)) continue;
    out.push({
      dir, no, d, st, taxType,
      taxId: ix.taxId >= 0 ? r[ix.taxId] : '', party: ix.party >= 0 ? r[ix.party] : '', detail: ix.detail >= 0 ? String(r[ix.detail] || '').slice(0, 200) : '',
      net: Math.round(net), tax: Math.round(tax), total: Math.round(total), usage: ix.usage >= 0 && !/非必填/.test(r[ix.usage]) ? r[ix.usage] : ''
    });
  }
  return out;
}
async function finReadInvoiceFile(file) {
  if (/\.xlsx$/i.test(file.name)) return finXlsxRows(await file.arrayBuffer());
  const text = (await file.text()).replace(/^﻿/, '');
  return text.split(/\r?\n/).filter(l => l.trim()).map(cfCsvCells);
}

let finPendingInv = [];
function finImportInvoices() {
  if (!isOwner()) return deny();
  const input = doc.createElement('input');
  input.type = 'file';
  input.accept = '.csv,.xlsx,.txt';
  input.style.display = 'none';
  root.append(input);
  input.onchange = async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw Error('檔案上限 5 MB');
      const parsed = finParseInvoices(await finReadInvoiceFile(file));
      if (!parsed.length) throw Error('沒有讀到任何含發票號碼與日期的列');
      const key = i => i.dir + '|' + i.no;
      const existing = new Map(DB.invoices.map(i => [key(i), i]));
      const fresh = parsed.filter(i => !existing.has(key(i)));
      const changed = parsed.filter(i => existing.has(key(i)) && ['st', 'net', 'tax', 'total'].some(k => existing.get(key(i))[k] !== i[k]));
      finPendingInv = parsed.filter(i => fresh.includes(i) || changed.includes(i));
      const dirLb = parsed[0].dir === 'sales' ? '銷項' : '進項';
      openModal(`匯入${dirLb}發票`, `讀到 ${parsed.length} 張 · 新的 ${fresh.length} 張${changed.length ? ` · 狀態或金額有變 ${changed.length} 張` : ''}${parsed.length - finPendingInv.length ? ` · 已存在 ${parsed.length - finPendingInv.length} 張略過` : ''}`,
        `<div class="rows">${finPendingInv.slice(0, 8).map(i => `<div class="row"><span class="m">${i.d}</span><span class="t">${esc(i.no)} ${esc(i.party)}${i.st !== 'valid' ? ` <span class="chip c-w">${i.st === 'void' ? '作廢' : '折讓'}</span>` : ''}</span><span class="n">${nt(i.total)}</span></div>`).join('')}${finPendingInv.length > 8 ? `<div class="empty">⋯ 另 ${finPendingInv.length - 8} 張</div>` : ''}</div>`,
        `<button class="btn" onclick="closeModal()">取消</button>${finPendingInv.length ? `<button class="btn pri" onclick="finCommitInvoices()">匯入 ${finPendingInv.length} 張</button>` : ''}`);
    } catch (e) { toast(esc(e.message)); }
  };
  input.click();
}
function finCommitInvoices() {
  // 已結帳月份的發票不動（伺服器同樣擋）：略過並說清楚
  const blocked = finPendingInv.filter(r => cfLocked(r.d.slice(0, 7)));
  const rows = finPendingInv.filter(r => !cfLocked(r.d.slice(0, 7)));
  if (blocked.length) toast(`${blocked.length} 張發票在已結帳月份，略過；要改先到月結解鎖`);
  finPendingInv = [];
  closeModal();
  if (!rows.length) return;
  const key = i => i.dir + '|' + i.no;
  const byKey = new Map(DB.invoices.map(i => [key(i), i]));
  const before = JSON.parse(JSON.stringify(DB.invoices));
  // 寫入管線一個指令最多 200 列；分批送
  for (let i = 0; i < rows.length; i += 150) {
    const chunk = rows.slice(i, i + 150);
    commit('create', '發票', `匯入 ${chunk.length} 張`, () => {
      chunk.forEach(r => {
        const old = byKey.get(key(r));
        // 既有的發票保留勾稽與用途，只更新狀態與金額
        if (old) Object.assign(old, { st: r.st, net: r.net, tax: r.tax, total: r.total, taxType: r.taxType, detail: r.detail || old.detail });
        else { const row = { id: nid('INV'), ...r, m: '' }; DB.invoices.push(row); byKey.set(key(r), row); }
      });
      return [`${chunk.length} 張發票`, '系統會找金額相同、日期差 7 日內的交易當作建議配對'];
    }, i === 0 ? () => { DB.invoices = before; } : undefined);
  }
  const months = [...new Set(rows.map(r => r.d.slice(0, 7)))].sort();
  if (!months.includes(cfMonth())) S.cfMonth = months[months.length - 1];
  render();
}

/* ---------- 勾稽 ---------- */
function finInvSuggest(m) {
  const used = new Set(DB.invoices.filter(i => i.m).map(i => i.m));
  const out = [];
  DB.invoices.filter(i => !i.m && i.st !== 'void' && i.d.slice(0, 7) === m).forEach(i => {
    const sign = i.dir === 'sales' ? 1 : -1, id = new Date(i.d).getTime();
    const cands = DB.txns.filter(t => !used.has(t.id) && Math.sign(t.amt) === sign && [i.net, i.total].includes(Math.abs(t.amt)) && Math.abs(new Date(t.d).getTime() - id) <= 7 * 864e5)
      .sort((x, y) => Math.abs(new Date(x.d).getTime() - id) - Math.abs(new Date(y.d).getTime() - id));
    if (cands[0]) {
      used.add(cands[0].id);
      out.push({ i, t: cands[0], why: (Math.abs(cands[0].amt) === i.net ? '未稅金額相同' : '含稅金額相同') + ' · ' + (cands[0].d === i.d ? '同日' : '差 ' + Math.round(Math.abs(new Date(cands[0].d) - id) / 864e5) + ' 日') });
    }
  });
  return out;
}
function finInvAccept(iid, tid) {
  const i = DB.invoices.find(x => x.id === iid), t = TX(tid);
  if (!isOwner() || !i || !t) return deny();
  if (cfLocked(i.d.slice(0, 7))) return toast(cfMonthLabel(i.d.slice(0, 7)) + ' 已結帳');
  const wasTax = t.tax;
  commit('update', '發票勾稽', `${i.no} ↔ ${t.t}`, () => { i.m = tid; t.tax = i.tax; return ['發票與內帳勾稽', `稅額 ${nt(i.tax)} 記到這筆交易`]; }, () => { i.m = ''; t.tax = wasTax; });
}
function finInvAcceptAll() {
  const list = finInvSuggest(cfMonth());
  if (!isOwner() || !list.length) return;
  const was = list.map(s => s.t.tax);
  commit('update', '發票勾稽', `確認 ${list.length} 筆建議配對`, () => { list.forEach(s => { s.i.m = s.t.id; s.t.tax = s.i.tax; }); return [`${list.length} 張發票勾稽`]; },
    () => list.forEach((s, k) => { s.i.m = ''; s.t.tax = was[k]; }));
}
function finInvUnmatch(iid) {
  const i = DB.invoices.find(x => x.id === iid);
  if (!isOwner() || !i) return deny();
  if (cfLocked(i.d.slice(0, 7))) return toast(cfMonthLabel(i.d.slice(0, 7)) + ' 已結帳');
  const t = TX(i.m), was = i.m, wasTax = t?.tax;
  commit('update', '發票勾稽', '解除 ' + i.no, () => { i.m = ''; if (t) delete t.tax; return ['回到未勾稽']; }, () => { i.m = was; if (t) t.tax = wasTax; });
}
function finInvMatchForm(iid) {
  const i = DB.invoices.find(x => x.id === iid);
  const used = new Set(DB.invoices.filter(x => x.m).map(x => x.m));
  const sign = i.dir === 'sales' ? 1 : -1;
  const cands = DB.txns.filter(t => !used.has(t.id) && Math.sign(t.amt) === sign).sort((x, y) => Math.abs(Math.abs(x.amt) - i.net) - Math.abs(Math.abs(y.amt) - i.net)).slice(0, 30);
  if (!cands.length) return toast('帳本裡沒有可配對的交易');
  openForm({
    crumb: '發票', title: '找內帳配對', sub: `${i.d} · ${esc(i.no)} · ${esc(i.party)} · 未稅 ${nt(i.net)}／含稅 ${nt(i.total)}`,
    fields: [{ k: 't', label: '內帳交易', type: 'select', opts: cands.map(t => [t.id, `${t.d.slice(5)} ${t.t} ${nt(t.amt)}`]), req: true }],
    values: { t: cands[0].id },
    onSave: v => finInvAccept(iid, v.t)
  });
}

/* ---------- 用途 ---------- */
function finSuggestUsage(i) {
  const t = TX(i.m);
  if (!t) return '';
  return [t.cat, t.p && t.p !== '公司層級' ? cfProjLabel(t.p) : '公司營運'].filter(Boolean).join('・');
}
function finSetUsage(iid) {
  const i = DB.invoices.find(x => x.id === iid);
  const v = (getById('finUse_' + iid)?.value || '').trim().slice(0, 60);
  if (!isOwner() || !i) return deny();
  const was = i.usage;
  commit('update', '發票用途', i.no, () => { i.usage = v; return ['記下用途，可以匯出後抄回 Simpany']; }, () => { i.usage = was; });
}
function finExportUsage() {
  const m = cfMonth();
  const list = DB.invoices.filter(i => i.dir === 'purchase' && i.d.slice(0, 7) === m && i.st !== 'void');
  if (!list.length) return toast('這個月沒有進項發票');
  const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const csv = '﻿' + [['發票日期', '發票號碼', '賣方名稱', '含稅金額', '發票用途'], ...list.map(i => [i.d, i.no, i.party, i.total, i.usage || finSuggestUsage(i) || (i.m ? '' : '（尚未入帳）')])].map(r => r.map(q).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = doc.createElement('a');
  a.href = url; a.download = `發票用途_${m}.csv`;
  root.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* ---------- 畫面：對帳分頁上方加一個「銀行／發票」切換 ---------- */
function finReconSeg() {
  return `<div class="seg" style="margin-bottom:12px" role="tablist" aria-label="對帳對象"><button class="${S.finRecon === 'inv' ? '' : 'on'}" onclick="finSetRecon('bank')">銀行</button><button class="${S.finRecon === 'inv' ? 'on' : ''}" onclick="finSetRecon('inv')">發票</button></div>`;
}
function finSetRecon(k) { S.finRecon = k; render(); }
function finInvoiceView() {
  if (!isOwner()) return cfBoundary('發票由負責人匯入與勾稽', '同事拍的收據會從收件匣進帳本。');
  const m = cfMonth();
  const list = DB.invoices.filter(i => i.d.slice(0, 7) === m).sort((a, b) => a.d < b.d ? -1 : 1);
  const bar = `<div class="cf-bar">${cfPeriodBar()}<span class="cf-bar-act" style="display:flex;gap:6px;margin-left:auto"><button class="btn sm" onclick="finImportInvoices()">${svg('download', 12)} 匯入 Simpany 匯出檔</button>${list.some(i => i.dir === 'purchase') ? `<button class="btn sm" onclick="finExportUsage()">匯出發票用途</button>` : ''}</span></div>`;
  if (!list.length) return bar + cfEmpty(`${cfMonthLabel(m)} 還沒有發票`, '在 Simpany「稅務申報 → 電子進項管家」或「電子發票 → 發票列表」按匯出，把檔案（CSV 或 XLSX）匯進來。紙本發票、收據不在 Simpany 的清單裡，照樣從收件匣入帳。', `<button class="btn pri" onclick="finImportInvoices()">匯入匯出檔</button>`);
  const sug = finInvSuggest(m);
  let h = bar + `<div class="cf-progress"><b>${list.filter(i => i.m).length} / ${list.filter(i => i.st !== 'void').length}</b> 張發票已勾稽</div>`;
  if (sug.length) h += panel('建議配對', '金額相同（未稅或含稅）、日期差 7 日內', `<div class="rows">${sug.map(s => `<div class="row cf-li"><span class="m">${s.i.d.slice(5)}</span><span class="t">${esc(s.i.no)} ${esc(s.i.party)}<small class="cf-why">↔ ${esc(s.t.t)}（${s.t.d.slice(5)}） · ${s.why}</small></span><span class="n">${nt(s.i.total)}</span><button class="btn sm" onclick="finInvAccept('${s.i.id}','${s.t.id}')">確認</button></div>`).join('')}</div>`,
    sug.length > 1 ? `<button class="btn sm pri" onclick="finInvAcceptAll()">${svg('check', 12)} 確認全部 ${sug.length} 筆</button>` : '', true) + '<div style="height:12px"></div>';
  const row = i => `<tr${i.st === 'void' ? ' style="opacity:.55"' : ''}><td class="m">${i.d.slice(5)}</td><td>${i.dir === 'sales' ? '<span class="chip c-o">銷項</span>' : '<span class="chip c-n">進項</span>'}</td><td class="k">${esc(i.no)}${i.st !== 'valid' ? ` <span class="chip c-w">${i.st === 'void' ? '作廢' : '折讓'}</span>` : ''}</td><td>${esc(i.party)}</td>
    <td class="num">${nt(i.net)}</td><td class="num">${nt(i.tax)}</td><td class="num">${nt(i.total)}</td>
    <td>${i.m ? `<span class="cf-muted">${esc(TX(i.m)?.t || i.m)}</span> <button class="btn sm" onclick="finInvUnmatch('${i.id}')">解除</button>` : i.st === 'void' ? '—' : `<button class="btn sm" onclick="finInvMatchForm('${i.id}')">找配對</button>`}</td>
    <td>${i.dir === 'purchase' && i.st !== 'void' ? `<span style="display:flex;gap:4px"><input id="finUse_${i.id}" value="${esc(i.usage)}" placeholder="${esc(finSuggestUsage(i) || '用途')}" aria-label="用途 ${esc(i.no)}" style="min-width:120px"><button class="btn sm" onclick="finSetUsage('${i.id}')">記下</button></span>` : ''}</td></tr>`;
  h += panel('發票', `進項 ${list.filter(i => i.dir === 'purchase').length} 張 · 銷項 ${list.filter(i => i.dir === 'sales').length} 張`, `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>日期</th><th>方向</th><th>號碼</th><th>對象</th><th class="num">未稅</th><th class="num">稅額</th><th class="num">含稅</th><th>內帳</th><th>用途</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>`, '', true);
  return h;
}
const finPrevRecon = cfReconView;
cfReconView = function () { return finReconSeg() + (S.finRecon === 'inv' ? finInvoiceView() : finPrevRecon()); };
