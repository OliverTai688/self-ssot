/* ==================================================================
   營運 · 人與時間（新版介面第 22 輪 · PLN-077 · docx 第 7 章 O-13～O-16）
     O-13 配置：每人一段比例條（主題色階）＋類別表（約定｜目前｜差距｜來源）；本人的「目前」格就地改，
          合計 100% 才存；別人的段落帶鎖（SSOT-9，伺服器 applyCapacity 也擋）。右側選取的偏離：依據條文、
          本月工時讀「那個人自己」的出勤（修 OP-07）、「帶到 X 月營運會議」＝建一個議題物件掛到下一次
          月營運會議（payload.agenda.meeting，不改承諾狀態、不新增資料表，預檢 B3）。週歷史不做（預檢 B2）。
          成員只看得到自己的配置＋負責人那一列（組織設定 §20.4；伺服器 viewer-gate 同一條，預檢 B1）。
     O-14 出勤（負責人）：一張表依人分組；自己的週可以填，別人的週唯讀（淡字、鎖）；發布膠囊、工時設定與
          鎖定都是浮層（不開大視窗）；右側週檢查器：只有本人能改、更正紀錄（理由與更正前後）、專案分配、鎖定紀錄。
     O-15 出勤（本人）：逐日格子就地填、Tab 下一天；一個主按鈕「確認 Wxx」；更正浮層（理由必填、退回填寫中）；
          右側分配到專案（沒分配的算公司層級），AI 只讀本人的圓展空間日誌建議分配（附來源），人改過按「存分配」才寫。
          當週是畫面上的空白列，本人填第一格才建立（不背景寫入）；負責人不能代填（伺服器 applyTimesheet 也擋）。
          未發布：左樹「我的出勤」淡化，點進來是空狀態（O-15-c）。
     O-16 成員視角：總表「我負責或參與」在前、「別人的（只能看、加備註）」在後；別人的工作狀態帶鎖與 hover 說明；
          右側「我的實況」由第 23 輪（status-interview.source.js）提供；左樹是「我的配置」「我的出勤」。

   寫入一律走 commit()（命令管線），伺服器守門照舊（applyCapacity／applyTimesheet／applyComment）。
   事件：按鈕 click、欄位 change、鍵盤 keydown；Esc 掛在 document capture（重畫後焦點會掉到 body）。
   顏色只用 token；圖示只用 svg()。
   ================================================================== */

/* ---------- 畫面狀態（不進 DB） ---------- */
S.oplCapSel = '';
S.oplCapDraft = {};
S.oplTsSel = '';
S.oplPop = null;
S.oplAlloc = {};
S.oplAi = {};
S.oplHelp = false;
S.oplGroup = 'mine';
const OPL_FOCUS = { key: '', at: 0 };

const OPL_OWNER = 'yz';
const oplName = k => (DB.people && DB.people[k] ? person(k) : k);
const oplMd = d => (/^\d{4}-\d{2}-\d{2}/.test(d || '') ? Number(d.slice(5, 7)) + '/' + d.slice(8, 10) : '');
const oplH = m => ((+m || 0) / 60).toFixed(1);

/** ISO 週次（W37）。 */
function oplIsoWeek(from) {
  const d = new Date(from + 'T00:00:00Z');
  if (isNaN(d)) return 0;
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const y = d.getUTCFullYear();
  const jan4 = new Date(Date.UTC(y, 0, 4));
  return 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
}
const oplWkOf = from => 'W' + oplIsoWeek(from);
const oplRange = from => oplMd(from) + '–' + oplMd(dadd(from, 6));
/** H:MM 或小時數 → 分鐘；空白＝0；格式不對或超過 24 小時回 null。 */
function oplParse(raw) {
  const v = String(raw == null ? '' : raw).trim();
  if (!v) return 0;
  let m;
  if (/^\d{1,2}:[0-5]\d$/.test(v)) {
    const [a, b] = v.split(':');
    m = +a * 60 + +b;
  } else if (/^\d+(\.\d+)?$/.test(v)) m = Math.round(parseFloat(v) * 60);
  else return null;
  return m >= 0 && m <= 1440 ? m : null;
}

/* ================================================================== */
/* 左樹「人與時間」（operating-master 的 omTree 呼叫）                  */
/* ================================================================== */
function oplTreeNodes() {
  const own = isOwner();
  const pub = own || tsPublished();
  const pending = own || !pub ? 0 : tsWeeks(DB.me).filter(w => w.st === 'draft' && tsTotal(w) > 0).length;
  const b = (label, tab, extra, dim) =>
    `<button type="button" class="om-ti${S.wb === 'capacity' && S.tab === tab ? ' on' : ''}${dim ? ' opl-dim' : ''}" data-opl-node="${tab}"${dim ? ' title="負責人還沒開放出勤紀錄"' : ''} ${bind('click', () => nav('capacity', tab))}><span>${esc(label)}</span>${extra || ''}</button>`;
  return b(own ? '配置' : '我的配置', 0) + b(own ? '出勤' : '我的出勤', 3, pending ? `<em>${pending}</em>` : '', !pub);
}

/* ================================================================== */
/* O-13 配置                                                           */
/* ================================================================== */
/** 這個檢視者看得到誰的配置：負責人全部；成員只有自己＋負責人那一列（§20.4 開著、伺服器也給了）。 */
function oplCapSeats() {
  const seats = Object.keys(DB.people || {});
  if (isOwner()) return [DB.me, ...seats.filter(k => k !== DB.me)];
  const ownerOk = typeof settingValue === 'function' ? settingValue('org.memberSeesOwnerCapacity') !== false : true;
  return [DB.me, ...seats.filter(k => k === OPL_OWNER && k !== DB.me && ownerOk && ((DB.capacity || {})[k] || []).length)];
}
const oplCapRows = seat => ((DB.capacity || {})[seat] || []).filter(r => Array.isArray(r));
const oplCapColor = (r, i) => (/buffer/i.test(String(r[0])) ? 'g' : String(i % 4));
/** 約定的來源：容量配置的承諾（C-014）與它的條文。 */
function oplCapClause() {
  const c = (DB.commitments || []).find(x => x.id === 'C-014') || (DB.commitments || []).find(x => /容量配置/.test(x.t || ''));
  if (!c) return null;
  const d = (DB.docs || []).find(x => x.id === c.doc);
  const cl = d && (d.clauses || []).find(x => x.id === c.clause);
  return { id: c.id, title: c.t, label: `${d ? d.t + ' ' : ''}${c.clause || ''}（${c.id}）`.trim(), text: cl ? cl.text : '', docTitle: d ? d.t : '' };
}
const oplDiff = r => (r[2] == null || r[2] === '' ? null : (+r[1] || 0) - (+r[2] || 0));
const oplPt = d => (d == null ? '—' : (d > 0 ? '+' : d < 0 ? '−' : '+') + Math.abs(d) + ' pt');
/** 預設選取：看得到的列裡偏離最大（≥10 pt）的那一格。 */
function oplCapAuto() {
  let best = null;
  oplCapSeats().forEach(seat =>
    oplCapRows(seat).forEach(r => {
      const d = oplDiff(r);
      if (d != null && Math.abs(d) >= 10 && (!best || Math.abs(d) > best.d)) best = { key: seat + '|' + r[0], d: Math.abs(d) };
    })
  );
  return best ? best.key : '';
}
function oplCapSelected() {
  if (S.oplCapSel === '-') return null;
  const key = S.oplCapSel || oplCapAuto();
  if (!key) return null;
  const at = key.indexOf('|');
  const seat = key.slice(0, at);
  const cat = key.slice(at + 1);
  if (!oplCapSeats().includes(seat)) return null;
  const row = oplCapRows(seat).find(r => r[0] === cat);
  return row ? { seat, cat, row, key } : null;
}
/** 本月工時讀「那個人自己」的出勤與他的約定（OP-07）。讀不到別人的出勤就不顯示。 */
function oplMonthHours(seat) {
  const ws = tsWeeks(seat);
  if (seat !== DB.me && !isOwner()) return '';
  const ym = TODAY.slice(0, 7);
  const mo = tsMonth(seat, ym);
  const last = ws.filter(w => tsWeekInMonth(w, ym) && w.st !== 'draft').sort((a, b) => (a.from < b.from ? 1 : -1))[0];
  return { mo, last };
}

function oplCapSave(seat, values, label) {
  if (seat !== DB.me) return deny();
  const rows = oplCapRows(seat);
  const before = rows.map(r => r.slice());
  commit('update', '週配置', person(seat) + (label ? ' · ' + label : ''), () => {
    DB.capacity[seat] = values.map(v => v.slice());
    const ef = [`合計 <b>${values.reduce((a, r) => a + (+r[1] || 0), 0)}%</b>`];
    values.forEach(r => {
      const d = oplDiff(r);
      if (d != null && Math.abs(d) >= 10) ef.push(`<b>${esc(r[0])}</b> 偏離約定 ${Math.abs(d)} pt`);
    });
    return ef;
  }, () => {
    DB.capacity[seat] = before;
  });
}
/** 本人改「目前」格：先記在畫面上，合計 100% 才存（一次存整列，伺服器只認本人）。 */
function oplCapEdit(seat, i, raw) {
  if (seat !== DB.me) return deny();
  const rows = oplCapRows(seat);
  const draft = (S.oplCapDraft[seat] || rows.map(r => +r[1] || 0)).slice();
  const v = String(raw).trim() === '' ? 0 : Number(String(raw).replace('%', ''));
  if (!Number.isFinite(v) || v < 0 || v > 100 || Math.round(v) !== v) {
    toast('比例請填 0–100 的整數');
    render();
    return;
  }
  draft[i] = v;
  const sum = draft.reduce((a, b) => a + b, 0);
  if (sum === 100) {
    delete S.oplCapDraft[seat];
    oplCapSave(seat, rows.map((r, k) => [r[0], draft[k], r[2] == null ? null : r[2]]), rows[i][0] + ' → ' + v + '%');
    return;
  }
  S.oplCapDraft[seat] = draft;
  render();
}
function oplCapAdd(seat, name) {
  if (seat !== DB.me) return deny();
  const nm = String(name || '').trim().slice(0, 40);
  if (!nm) return;
  const rows = oplCapRows(seat);
  if (rows.some(r => r[0] === nm)) return toast('已經有這個類別');
  const draft = S.oplCapDraft[seat];
  if (draft) {
    // 還沒存的調整：一起帶著（新類別從 0% 開始）
    S.oplCapDraft[seat] = draft.concat(0);
  }
  oplCapSave(seat, rows.map((r, k) => [r[0], draft ? +r[1] || 0 : +r[1] || 0, r[2] == null ? null : r[2]]).concat([[nm, 0, null]]), '新增類別「' + nm + '」');
}
function oplCapRemove(seat, i) {
  if (seat !== DB.me) return deny();
  const rows = oplCapRows(seat);
  const r = rows[i];
  if (!r || (+r[1] || 0) !== 0 || r[2] != null) return toast('只有 0% 而且沒有約定的類別能拿掉');
  delete S.oplCapDraft[seat];
  oplCapSave(seat, rows.filter((x, k) => k !== i).map(x => [x[0], +x[1] || 0, x[2] == null ? null : x[2]]), '拿掉類別「' + r[0] + '」');
}

function oplBar(seat) {
  const rows = oplCapRows(seat);
  const draft = S.oplCapDraft[seat];
  const total = Math.max(100, rows.reduce((a, r, i) => a + (draft ? draft[i] : +r[1] || 0), 0));
  return `<div class="opl-bar" role="img" aria-label="${esc(person(seat))} 的配置比例">${rows
    .map((r, i) => {
      const v = draft ? draft[i] : +r[1] || 0;
      if (!v) return '';
      return `<i class="opl-c${oplCapColor(r, i)}" style="flex:${v / total}" title="${esc(r[0])} ${v}%${r[2] != null ? ' · 約定 ' + r[2] + '%' : ''}"></i>`;
    })
    .join('')}</div>`;
}
function oplCapSection(seat, clause) {
  const mine = seat === DB.me;
  const rows = oplCapRows(seat);
  const draft = S.oplCapDraft[seat];
  const mh = oplMonthHours(seat);
  const normal = tsNormal(seat);
  const sub = [mh ? `本月 ${oplH(mh.mo)} h` : '', seat === OPL_OWNER && !normal ? '無約定上限' : normal ? `約定月工時 ${oplH(normal)} h` : '約定月工時未設定'].filter(Boolean).join(' · ');
  const sel = oplCapSelected();
  const lockTip = `配置是注意力比例，只能由 ${person(seat)} 本人調整（SSOT-9）；你可以在右側加備註`;
  const tag = mine
    ? '<span class="ssot-tag pri opl-you">你可以改</span>'
    : `<span class="opl-lockn" title="${esc(lockTip)}">${svg('lock', 12)} 只有 ${esc(person(seat))} 能調整</span>`;
  const body = rows
    .map((r, i) => {
      const cur = draft ? draft[i] : +r[1] || 0;
      const d = r[2] == null ? null : cur - (+r[2] || 0);
      const key = seat + '|' + r[0];
      const on = sel && sel.key === key;
      const src = r[2] != null && clause ? `<span class="opl-src">${esc(clause.label)}</span>` : '<span class="ssot-dim">—</span>';
      const curCell = mine
        ? `<input class="opl-pct" type="text" inputmode="numeric" maxlength="3" data-opl-f="cap:${esc(seat)}:${i}" aria-label="${esc(r[0])} 目前比例" value="${cur}" ${bind('click', e => e.stopPropagation())} ${bind('change', (e, el) => oplCapEdit(seat, i, el.value))}><span class="opl-pu">%</span>`
        : `<span class="opl-ro">${cur}%</span>`;
      const rm = mine && !cur && r[2] == null ? `<button type="button" class="opl-x" aria-label="拿掉類別 ${esc(r[0])}" title="拿掉這個類別" ${bind('click', e => { e.stopPropagation(); oplCapRemove(seat, i); })}>${svg('x', 11)}</button>` : '';
      return `<tr class="opl-r${on ? ' on' : ''}" data-opl-cap="${esc(key)}" ${bind('click', () => {
        S.oplCapSel = key;
        render();
      })}><td><div class="opl-cat"><span class="opl-sw opl-c${oplCapColor(r, i)}"></span><span>${esc(r[0])}</span>${rm}</div></td>
        <td class="opl-n">${r[2] == null ? '<span class="ssot-dim">—</span>' : esc(String(r[2])) + '%'}</td>
        <td class="opl-n opl-cur">${curCell}</td>
        <td class="opl-n opl-d${d != null && Math.abs(d) >= 10 ? ' danger' : ''}"${d != null && clause ? ` title="${esc('約定來源：' + clause.label + (clause.text ? '\n' + clause.text : ''))}"` : ''}>${esc(oplPt(d))}</td>
        <td class="opl-s"${r[2] != null && clause ? ` title="${esc(clause.label + (clause.text ? '：' + clause.text : ''))}"` : ''}>${src}</td></tr>`;
    })
    .join('');
  const sum = rows.reduce((a, r, i) => a + (draft ? draft[i] : +r[1] || 0), 0);
  const warn = mine && draft ? `<div class="opl-sum warn" role="status">合計 ${sum}%：再調 ${Math.abs(100 - sum)}% 讓合計是 100%，才會存</div>` : '';
  const add = mine
    ? `<tr class="opl-add"><td colspan="5"><label class="opl-addl">${svg('plus', 12)}<input type="text" maxlength="40" data-opl-f="cap:${esc(seat)}:add" placeholder="新增類別" aria-label="新增類別" ${bind('keydown', (e, el) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          oplCapAdd(seat, el.value);
        }
      })}></label></td></tr>`
    : '';
  return `<section class="opl-cap${mine ? ' mine' : ' other'}" data-opl-seat="${esc(seat)}">
    <div class="opl-ph">${av(seat)}<b>${esc(person(seat))}</b><span class="opl-psub">${esc(sub)}</span><span class="ssot-fsp"></span>${tag}</div>
    ${rows.length ? oplBar(seat) : ''}
    ${rows.length ? `<div class="opl-tw"><table class="opl-t"><thead><tr><th>類別</th><th class="opl-n">約定</th><th class="opl-n">目前</th><th class="opl-n">差距</th><th class="opl-s">來源</th></tr></thead><tbody>${body}${add}</tbody></table></div>` : mine ? `<div class="opl-tw"><table class="opl-t"><tbody>${add}</tbody></table></div><div class="ssot-dim opl-empty">還沒有配置：新增一個類別開始（合計要是 100%）</div>` : `<div class="ssot-dim opl-empty">${esc(person(seat))} 還沒有設定配置</div>`}
    ${warn}
  </section>`;
}
function oplCapView() {
  const clause = oplCapClause();
  const seats = oplCapSeats();
  const sel = oplCapSelected();
  const main = `<div class="ssot-main opl-main">
    <div class="om-head"><div><div class="ssot-cap">人與時間 · 注意力比例（不是工時）· 只能本人調整</div><h3 class="om-title">${isOwner() ? '配置' : '我的配置'}</h3></div></div>
    ${seats.map(s => oplCapSection(s, clause)).join('')}
    <div class="ssot-hint">合計必須是 100%；改了就存，變更記在稽核紀錄</div>
  </div>`;
  const side = sel ? oplCapInsp(sel, clause) : '';
  return `<div class="ssot-split${side ? ' open' : ''}">${main}${side}</div>`;
}

/* ---------- 帶到月營運會議（議題物件，預檢 B3） ---------- */
function oplNextMeeting() {
  const r = (DB.rhythms || []).find(x => /月營運會議/.test(x.title || '') && x.active !== false);
  if (!r) return null;
  const next = typeof omNextOcc === 'function' ? omNextOcc(r, 1)[0] : '';
  return next ? { id: r.id, title: r.title, date: next } : null;
}
function oplBroughtDoc(key, date) {
  return (DB.docObjects || []).find(d => d.type === 'agenda' && d.agenda && d.agenda.from && d.agenda.from.key === key && d.agenda.meeting && d.agenda.meeting.date === date && !d.agenda.doneAt);
}
function oplBring(sel, clause, meet) {
  if (!meet) return toast('找不到下一次月營運會議（營運 › 節奏）');
  const key = 'cap:' + sel.seat + ':' + sel.cat;
  if (oplBroughtDoc(key, meet.date)) return toast('已經帶到這次會議');
  if (typeof createDocObject !== 'function' || typeof agState !== 'function') return toast('議題物件還沒載入');
  const d = oplDiff(sel.row);
  commit('create', '議題物件', `配置偏離約定 · ${person(sel.seat)} · ${sel.cat}`, () => {
    const doc = createDocObject('agenda', TODAY, TPL.agenda, null);
    doc.space = 'team';
    // 標題與內文不寫比例數字：議題物件全公司看得到，配置數字只有本人與負責人看得到（預檢 B1）
    doc.title = `配置偏離約定 · ${person(sel.seat)} · ${sel.cat}`;
    doc.titleAuto = false;
    const st = agState(doc);
    st.bornDay = TODAY;
    st.due = meet.date;
    st.meeting = { rhythmId: meet.id, date: meet.date, title: meet.title };
    st.from = { kind: 'capacity', key, seat: sel.seat, cat: sel.cat, commitment: clause ? clause.id : '' };
    const body = ensureSecBlocks(doc.secs[0]);
    body.length = 0;
    body.push({ id: newBid(), t: 'p', ind: 0, text: `${person(sel.seat)} 的「${sel.cat}」偏離約定${clause ? '（' + clause.label + '）' : ''}，帶到 ${oplMd(meet.date)} ${meet.title}討論。` });
    body.push({ id: newBid(), t: 'p', ind: 0, text: '比例細節在 營運 › 配置（只有本人與負責人看得到）；這個議題不會自動改承諾狀態。' });
    if (typeof DOC_OPEN !== 'undefined') DOC_OPEN.delete(doc.id);
    return [`已掛到 ${oplMd(meet.date)} ${esc(meet.title)}`, d != null ? `差距 ${Math.abs(d)} pt 留在配置頁` : '', '承諾狀態不變'].filter(Boolean);
  });
}
/** 這個人本人確認過的實況觀察（第 23 輪）：負責人看團隊的、本人看自己的；別人沒確認的不會出現。 */
function oplLiveNotes(seat) {
  if (typeof sitvData !== 'function') return [];
  let d = null;
  try {
    d = sitvData();
  } catch {
    d = null;
  }
  if (!d) return [];
  const ok = o => o.personState === 'confirmed' || o.personState === 'edited';
  const list = seat === DB.me ? ((d.me && d.me.observations) || []).filter(ok) : isOwner() ? ((d.team || []).find(t => t.seat === seat) || {}).observations || [] : [];
  return list.filter(o => o.code === 'doing' || o.code === 'confidence').slice(0, 2).map(o => ({ o, wk: d.label || '' }));
}
function oplCapInsp(sel, clause) {
  const { seat, cat, row } = sel;
  const draft = S.oplCapDraft[seat];
  const i = oplCapRows(seat).findIndex(r => r[0] === cat);
  const cur = draft ? draft[i] : +row[1] || 0;
  const d = row[2] == null ? null : cur - (+row[2] || 0);
  const title = d == null ? `${cat} · 沒有約定` : d === 0 ? `${cat} 符合約定` : `${cat} 偏離約定 ${Math.abs(d)} pt`;
  const mh = oplMonthHours(seat);
  const normal = tsNormal(seat);
  const last = (DB.audit || []).find(a => a.ent === '週配置' && String(a.label || '').indexOf(person(seat)) === 0);
  const meet = oplNextMeeting();
  const key = 'cap:' + seat + ':' + cat;
  const brought = meet ? oplBroughtDoc(key, meet.date) : null;
  const hours = mh
    ? `${oplH(mh.mo)} h${normal ? ' / ' + oplH(normal) + ' h' : ''}（出勤${mh.last ? `，${oplWkOf(mh.last.from)} ${mh.last.st === 'confirmed' ? '本人已確認' : '已鎖定'}` : ''}）`
    : '';
  const kv = (label, html) => (html ? `<dt>${esc(label)}</dt><dd>${html}</dd>` : '');
  const live = oplLiveNotes(seat)
    .map(
      ({ o, wk }) => `<div class="opl-ai"><div class="opl-aih"><span class="opl-aiav">AI</span><b>AI 備註</b><span class="ssot-fsp"></span><span class="ssot-chip ok">本人已確認</span></div>
        <div class="opl-aix">${esc(wk)} 實況訪談：${esc(o.itemLabel)}——${esc(o.value)}</div>${typeof sitvSourceLine === 'function' ? sitvSourceLine(o) : ''}</div>`
    )
    .join('');
  const act =
    d != null && d !== 0
      ? brought
        ? `<div class="opl-brought"><span class="ssot-chip ok">${svg('check', 11)} 已帶到 ${esc(oplMd(meet.date))} ${esc(meet.title)}</span><button type="button" class="btn sm" ${bind('click', () => openDocPage(brought.id))}>${svg('goto', 11)} 開議題</button></div>`
        : `<button type="button" class="btn sm opl-bring" data-opl-bring ${meet ? '' : 'disabled'} ${bind('click', () => oplBring(sel, clause, meet))}>${svg('calendar', 12)} 帶到 ${meet ? esc(oplMd(meet.date)) + ' ' : ''}月營運會議</button>`
      : '';
  return `<aside class="ssot-insp om-insp opl-insp" aria-label="配置檢查器" data-opl-insp="cap:${esc(seat)}">
    <div class="ssot-insp-crumb">${svg('users', 12)} 配置 · ${esc(person(seat))}<span class="ssot-fsp"></span><button class="btn sm" type="button" aria-label="關閉檢查器" ${bind('click', () => {
      S.oplCapSel = '-';
      render();
    })}>${svg('x', 13)}</button></div>
    <h4>${esc(title)}</h4>
    <dl class="ssot-kv">
      ${kv('依據', clause && row[2] != null ? `<span title="${esc(clause.text)}">${esc(clause.id + ' ' + clause.title)}</span>` : '')}
      ${kv('約定／目前', `${row[2] == null ? '—' : esc(String(row[2])) + '%'} → ${cur}%`)}
      ${kv('上次改', last ? esc(String(last.ts).slice(5, 10).replace('-', '/') + ' · ' + person(last.actor)) : '')}
      ${kv('本月工時', esc(hours))}
    </dl>
    ${d != null && d !== 0 ? `<div class="ssot-dim opl-note">這是月營運會議的議題，不會自動改承諾狀態</div>` : ''}
    ${act}
    ${live}
    ${ssotNotes({ parent: 'cap:' + seat }, { placeholder: '加備註…　@ 提及' })}
  </aside>`;
}

/* ================================================================== */
/* O-14／O-15 出勤                                                       */
/* ================================================================== */
const oplTsKey = (seat, from) => seat + '|' + from;
/** 這個月要畫的週：已建立的、加上本人當週的空白列（填第一格才建立）。 */
function oplTsWeeks(seat, ym) {
  const list = tsWeeks(seat)
    .map((w, wi) => ({ w, wi }))
    .filter(x => tsWeekInMonth(x.w, ym))
    .sort((a, b) => (a.w.from < b.w.from ? -1 : 1));
  if (seat === DB.me) {
    const mon = omMonday(TODAY);
    const blank = { from: mon, wk: oplWkOf(mon), days: [0, 0, 0, 0, 0, 0, 0], st: 'draft', conf: '', alloc: {}, blank: true };
    if (!tsWeeks(seat).some(w => w.from === mon) && tsWeekInMonth(blank, ym)) list.push({ w: blank, wi: -1 });
    list.sort((a, b) => (a.w.from < b.w.from ? -1 : 1));
  }
  return list;
}
function oplWeekOf(seat, from) {
  const w = tsWeeks(seat).find(x => x.from === from);
  if (w) return w;
  if (seat === DB.me && from === omMonday(TODAY)) return { from, wk: oplWkOf(from), days: [0, 0, 0, 0, 0, 0, 0], st: 'draft', conf: '', alloc: {}, blank: true };
  return null;
}
const oplDayLockedFrom = (from, di) => tsMonthLocked(dadd(from, di).slice(0, 7));
const oplFullyLocked = w => w.st === 'locked' || [0, 1, 2, 3, 4, 5, 6].every(di => oplDayLockedFrom(w.from, di));
const oplTouchesLock = w => [0, 1, 2, 3, 4, 5, 6].some(di => oplDayLockedFrom(w.from, di));

/** 本人填一格。空白列：填了才建立這一週（不背景寫入）。 */
function oplSetDay(seat, from, di, raw) {
  if (seat !== DB.me) return deny();
  const m = oplParse(raw);
  if (m == null) {
    toast('請填 H:MM 或小時數（例如 6:15 或 6.25），每天 0–24 小時');
    render();
    return;
  }
  if (oplDayLockedFrom(from, di)) {
    toast(TS_LOCKED_NOTE);
    render();
    return;
  }
  const w = tsWeeks(seat).find(x => x.from === from);
  if (!w) {
    if (!m) return;
    if (from !== omMonday(TODAY)) return toast('補過去的週請按表尾「補一週」');
    commit('create', '出勤週次', `${oplWkOf(from)} 週${WDAY[di]}`, () => {
      if (!Array.isArray(DB.timesheet[seat])) DB.timesheet[seat] = [];
      const days = [0, 0, 0, 0, 0, 0, 0];
      days[di] = m;
      DB.timesheet[seat].push({ wk: from.slice(0, 4) + '-' + oplWkOf(from), from, days, est: [0, 0, 0, 0, 0, 0, 0], st: 'draft', conf: '', alloc: {} });
      DB.timesheet[seat].sort((a, b) => (a.from < b.from ? 1 : -1));
      return [`${oplWkOf(from)} 開始填寫`, '本人填完按「確認」才算數'];
    });
    return;
  }
  if (w.st !== 'draft') {
    toast('已確認的週要先按「更正」');
    render();
    return;
  }
  if ((+w.days[di] || 0) === m) return;
  const before = w.days[di];
  commit('update', '出勤紀錄', `${oplWkOf(w.from)} 週${WDAY[di]} ${m ? hm(m) : '清空'}`, () => {
    w.days[di] = m;
    return [];
  }, () => {
    w.days[di] = before;
  });
}
function oplConfirm(seat, from) {
  if (seat !== DB.me) return deny();
  const wi = tsWeeks(seat).findIndex(w => w.from === from);
  const w = tsWeeks(seat)[wi];
  if (!w || w.st !== 'draft') return;
  if (!tsTotal(w)) return toast('這週還沒有時間，先填再確認');
  if (oplFullyLocked(w)) return toast(TS_LOCKED_NOTE);
  // 與畫面其他地方同一種週次寫法（W38），不用資料裡的 2026-W38
  const ym = w.from.slice(0, 7);
  commit('update', '出勤紀錄', oplWkOf(w.from) + ' 已確認', () => {
    w.st = 'confirmed';
    w.conf = TODAY;
    const mo = tsMonth(seat, ym), normal = tsNormal(seat);
    const ef = [`${oplWkOf(w.from)} 標記為本人已確認`, `${tsYmLabel(ym)}累計 → <b>${(mo / 60).toFixed(1)} h</b>`];
    if (normal && mo > normal * 1.1) ef.push(`<b style="color:var(--warn)">已超過約定工時的 110%</b>（${(normal * 1.1 / 60).toFixed(1)} h）`);
    else if (normal && mo > normal) ef.push(`超過約定工時 ${((mo - normal) / 60).toFixed(1)} h`);
    return ef;
  }, () => {
    w.st = 'draft';
    w.conf = '';
  });
}
function oplAmend(seat, from, why) {
  if (seat !== DB.me) return deny();
  const w = tsWeeks(seat).find(x => x.from === from);
  if (!w) return;
  if (oplFullyLocked(w)) return toast(TS_LOCKED_NOTE);
  const reason = String(why || '').trim();
  if (reason.length < 2) return toast('請寫更正理由');
  const before = { st: w.st, amends: (w.amends || []).slice() };
  S.oplPop = null;
  commit('update', '出勤紀錄', oplWkOf(w.from) + ' 更正', () => {
    w.amends = [...before.amends, { at: new Date().toISOString(), by: DB.me, why: reason.slice(0, 200), days: w.days.slice() }];
    w.st = 'draft';
    return ['退回填寫中，改完再確認一次', '更正理由與更正前的時間已保存'];
  }, () => {
    w.st = before.st;
    w.amends = before.amends;
  });
}
function oplLock(ym) {
  if (!isOwner()) return deny();
  S.oplPop = null;
  tsSaveCfg(`鎖定${tsYmLabel(ym)}`, c => {
    c.locks = { ...(c.locks || {}), [ym]: { at: TODAY, by: DB.me } };
    c.lockLog = [...(c.lockLog || []), { month: ym, action: 'lock', at: new Date().toISOString(), by: DB.me }];
  }, [`${tsYmLabel(ym)}出勤改為唯讀`, '解鎖要填原因，會留下紀錄']);
}
function oplUnlock(ym, why) {
  if (!isOwner()) return deny();
  const reason = String(why || '').trim();
  if (reason.length < 2) return toast('請寫解鎖原因');
  S.oplPop = null;
  tsSaveCfg(`解鎖${tsYmLabel(ym)}`, c => {
    const locks = { ...(c.locks || {}) };
    delete locks[ym];
    c.locks = locks;
    c.lockLog = [...(c.lockLog || []), { month: ym, action: 'unlock', at: new Date().toISOString(), by: DB.me, why: reason.slice(0, 200) }];
  }, [`${tsYmLabel(ym)}出勤可以再更正`, '解鎖原因已記錄']);
}
function oplSetNormal(seat, raw) {
  if (!isOwner()) return deny();
  const h = String(raw == null ? '' : raw).trim();
  let n = 0;
  if (h) {
    n = Number(h);
    if (!(n > 0 && n <= 400)) {
      toast('約定月工時請填 0–400 小時，空白表示不設上限');
      render();
      return;
    }
  }
  if (+((tsCfg().normal || {})[seat] || 0) === n) return;
  tsSaveCfg(`約定月工時 · ${person(seat)}`, c => {
    const normal = { ...(c.normal || {}) };
    if (n) normal[seat] = n;
    else delete normal[seat];
    c.normal = normal;
  }, ['累計比例與 110% 警戒改用新的約定工時']);
}

/* ---------- 分配到專案（右側）＋ AI 依日誌建議 ---------- */
function oplAllocDraft(seat, w) {
  const k = oplTsKey(seat, w.from);
  return S.oplAlloc[k] || null;
}
function oplAllocSave(seat, from) {
  if (seat !== DB.me) return deny();
  const w = tsWeeks(seat).find(x => x.from === from);
  const k = oplTsKey(seat, from);
  const draft = S.oplAlloc[k];
  if (!w || !draft) return;
  if (w.st === 'locked' || oplTouchesLock(w)) return toast(TS_LOCKED_NOTE);
  const total = tsTotal(w);
  const alloc = {};
  let sum = 0;
  for (const [p, m] of Object.entries(draft.values)) {
    if (!myProjects().includes(p)) continue;
    if (m > 0) {
      alloc[p] = m;
      sum += m;
    }
  }
  if (sum > total) return toast(`分配合計 ${hm(sum)} 超過這週的 ${hm(total)}`);
  const before = JSON.parse(JSON.stringify(w.alloc || {}));
  delete S.oplAlloc[k];
  commit('update', '出勤紀錄', oplWkOf(w.from) + ' 專案分配', () => {
    w.alloc = alloc;
    return [`${Object.keys(alloc).length} 個專案、公司層級 ${hm(total - sum)}`, '專案的人力成本讀這份分配'];
  }, () => {
    w.alloc = before;
  });
}
function oplAllocEdit(seat, from, p, raw) {
  if (seat !== DB.me) return deny();
  const w = tsWeeks(seat).find(x => x.from === from);
  if (!w) return;
  const m = oplParse(raw);
  if (m == null) {
    toast('請填 H:MM 或小時數');
    render();
    return;
  }
  const k = oplTsKey(seat, from);
  const cur = S.oplAlloc[k] || { values: { ...(w.alloc || {}) }, ai: false };
  cur.values = { ...cur.values, [p]: m };
  S.oplAlloc[k] = cur;
  render();
}
/** 示範模式（不打伺服器）：只讀本人那一週的圓展空間日誌，提到專案名稱的行數決定比例。 */
function oplMockAlloc(seat, w) {
  const book = (typeof journals !== 'undefined' && journals.team && journals.team[seat]) || {};
  const lines = [];
  for (let di = 0; di < 7; di++) {
    const day = dadd(w.from, di);
    const e = book[day];
    (e && Array.isArray(e.blocks) ? e.blocks : []).forEach((b, i) => {
      const t = String(b.text || '').trim();
      if (t && !/^h[1-3]$/.test(b.t) && b.t !== 'obj') lines.push({ day, line: i + 1, text: t });
    });
  }
  const total = tsTotal(w);
  const projects = myProjects().map(id => P(id)).filter(Boolean);
  const alias = p => String(p.t || '').split(/[·・\s]+/).filter(x => x.length >= 2);
  const hits = projects.map(p => ({ p, lines: lines.filter(l => alias(p).some(a => l.text.includes(a))) })).filter(x => x.lines.length);
  const n = Math.max(lines.length, hits.reduce((a, x) => a + x.lines.length, 0));
  const out = hits.map(x => ({ projectId: x.p.id, minutes: Math.floor((total * x.lines.length) / Math.max(1, n) / 15) * 15, source: { kind: 'journal', ref: seat, day: x.lines[0].day, line: x.lines[0].line, quote: x.lines[0].text.slice(0, 80) } })).filter(x => x.minutes > 0);
  const days = [...new Set(hits.flatMap(x => x.lines.map(l => l.day)))].sort();
  const note = out.length ? `日誌 ${days.map(oplMd).join('、')} 提到${out.map(x => '「' + (P(x.projectId) || {}).t + '」').join('、')}，建議${out.map(x => ((P(x.projectId) || {}).t || '').split(/[·・]/)[0].trim() + ' ' + hm(x.minutes)).join('、')}。` : lines.length ? '這週的日誌沒有提到你參與的專案，先不建議。' : '這週還沒有圓展空間日誌可以讀。';
  return { suggestions: out, note, lines: lines.length, mock: true };
}
async function oplAskAlloc(seat, from) {
  if (seat !== DB.me) return deny();
  const w = tsWeeks(seat).find(x => x.from === from);
  if (!w || !tsTotal(w)) return toast('先填這週每天的時間，再請 AI 建議分配');
  const k = oplTsKey(seat, from);
  if (S.oplAi[k] && S.oplAi[k].busy) return;
  S.oplAi[k] = { busy: true };
  render();
  try {
    if (!OP_LIVE) {
      S.oplAi[k] = oplMockAlloc(seat, w);
      return;
    }
    const res = await fetch('/api/company/operating/ai/attendance-alloc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      S.oplAi[k] = null;
      toast(esc((body && body.error) || 'AI 沒有完成，請再試一次'));
      return;
    }
    S.oplAi[k] = { suggestions: Array.isArray(body.suggestions) ? body.suggestions : [], note: String(body.note || ''), lines: body.lines || 0, mock: !!body.mock };
  } catch {
    S.oplAi[k] = null;
    toast('連不上伺服器，AI 沒有完成');
  } finally {
    if (root.isConnected) render();
  }
}
/** 套用 AI 建議：只填進右側欄位（草稿），人按「存分配」才寫。 */
function oplApplyAi(seat, from) {
  const k = oplTsKey(seat, from);
  const ai = S.oplAi[k];
  const w = tsWeeks(seat).find(x => x.from === from);
  if (!ai || !w) return;
  const values = { ...(w.alloc || {}) };
  ai.suggestions.forEach(s => {
    if (myProjects().includes(s.projectId)) values[s.projectId] = s.minutes;
  });
  S.oplAlloc[k] = { values, ai: true };
  render();
}

function oplSrcLink(src) {
  if (!src) return '';
  const label = src.kind === 'journal' ? `日誌 ${oplMd(src.day)} · ${person(src.ref)} · 第 ${src.line} 行` : String(src.label || '');
  return `<button type="button" class="ssot-src" title="${esc(src.quote || '')}" ${bind('click', () => (typeof ssotOpenSource === 'function' ? ssotOpenSource(src) : null))}>${svg('link', 12)} ${esc(label)}</button>`;
}
function oplAllocBlock(seat, w) {
  const mine = seat === DB.me;
  const total = tsTotal(w);
  const editable = mine && !w.blank && w.st !== 'locked' && !oplTouchesLock(w);
  const k = oplTsKey(seat, w.from);
  const draft = oplAllocDraft(seat, w);
  const values = draft ? draft.values : w.alloc || {};
  if (!editable) {
    const e = Object.entries(w.alloc || {}).filter(([, m]) => +m > 0);
    const used = e.reduce((a, [, m]) => a + +m, 0);
    return `<div class="opl-sec"><div class="opl-sh">專案分配</div>${
      e.length || total
        ? `${e.map(([p, m]) => `<div class="opl-ar"><span>${esc((P(p) || {}).t || p)}</span><b>${hm(+m)}</b></div>`).join('')}<div class="opl-ar opl-co"><span>公司層級</span><b>${hm(Math.max(0, total - used))}</b></div>`
        : '<div class="ssot-dim">這週還沒有時間</div>'
    }</div>`;
  }
  const ids = myProjects();
  const used = ids.reduce((a, p) => a + (+values[p] || 0), 0);
  const over = used > total;
  const rows = ids
    .map(
      p => `<label class="opl-ar"><span>${esc((P(p) || {}).t || p)}</span><input type="text" inputmode="decimal" data-opl-f="al:${esc(w.from)}:${esc(p)}" value="${+values[p] ? hm(+values[p]) : ''}" placeholder="0:00" aria-label="${esc((P(p) || {}).t || p)} 分配時間" ${bind('change', (e, el) => oplAllocEdit(seat, w.from, p, el.value))}></label>`
    )
    .join('');
  const ai = S.oplAi[k];
  const aiCard = ai && ai.busy
    ? '<div class="opl-ai"><div class="ssot-dim">AI 正在讀你這週的日誌…</div></div>'
    : ai
      ? `<div class="opl-ai" data-opl-ai><div class="opl-aih"><span class="opl-aiav">AI</span><b>AI 備註</b>${ai.mock ? '<span class="ssot-chip">示範</span>' : ''}<span class="ssot-fsp"></span><em>${esc(oplMd(TODAY))}</em></div>
          <div class="opl-aix">${esc(ai.note || '')}</div>${(ai.suggestions || []).map(s => oplSrcLink(s.source)).join('')}
          ${(ai.suggestions || []).length ? `<button type="button" class="btn sm" data-opl-ai-apply title="只填進上面的欄位；按「存分配」才會寫" ${bind('click', () => oplApplyAi(seat, w.from))}>套用到分配</button>` : ''}</div>`
      : `<button type="button" class="btn sm opl-aib" data-opl-ai-ask title="只讀你自己這一週的圓展空間日誌" ${total ? '' : 'disabled'} ${bind('click', () => oplAskAlloc(seat, w.from))}>${svg('sparkles', 12)} 請 AI 依日誌建議</button>`;
  return `<div class="opl-sec" data-opl-alloc>
    <div class="opl-sh">分配到專案（沒分配的算公司層級）</div>
    ${ids.length ? rows : '<div class="ssot-dim">你目前沒有參與的專案；這週的時間都算公司層級</div>'}
    <div class="opl-ar opl-co"><span>公司層級</span><b>${hm(Math.max(0, total - used))}</b></div>
    ${over ? `<div class="opl-sum warn">分配合計 ${hm(used)} 超過這週的 ${hm(total)}</div>` : ''}
    ${draft ? `<div class="opl-acts"><button type="button" class="btn sm" data-opl-alloc-save ${over ? 'disabled' : ''} ${bind('click', () => oplAllocSave(seat, w.from))}>存分配</button><button type="button" class="btn sm" ${bind('click', () => {
      delete S.oplAlloc[k];
      render();
    })}>取消</button></div>` : ''}
    ${ids.length ? aiCard : ''}
  </div>`;
}
function oplAmendLog(seat, w) {
  const list = w.amends || [];
  if (!list.length) return `<div class="opl-sec"><div class="opl-sh">更正紀錄</div><div class="ssot-dim">還沒有</div></div>`;
  return `<div class="opl-sec"><div class="opl-sh">更正紀錄 ${list.length}</div>${list
    .slice()
    .reverse()
    .map((a, ri) => {
      const idx = list.length - 1 - ri;
      const after = idx + 1 < list.length ? list[idx + 1].days || [] : w.days || [];
      const diffs = [0, 1, 2, 3, 4, 5, 6]
        .filter(di => (+((a.days || [])[di]) || 0) !== (+after[di] || 0))
        .map(di => `週${WDAY[di]} ${(a.days || [])[di] ? hm(+a.days[di]) : '—'} → ${after[di] ? hm(+after[di]) : '—'}`);
      return `<div class="opl-am"><b>${esc(oplMd(String(a.at || '').slice(0, 10)))} · ${esc(oplName(a.by || seat))}</b><span>「${esc(a.why || '')}」${diffs.length ? ' ' + esc(diffs.join('、')) : ''}</span></div>`;
    })
    .join('')}</div>`;
}
function oplLockLog() {
  const cfg = tsCfg();
  const log = (cfg.lockLog || []).slice().reverse();
  const items = log.length
    ? log.slice(0, 8).map(
        l => `<div class="opl-lk">${svg(l.action === 'lock' ? 'lock' : 'refresh', 12)}<b>${esc(String(+String(l.month).slice(5)))} 月</b><span>${esc(oplMd(String(l.at || '').slice(0, 10)))} ${esc(oplName(l.by))}${l.action === 'lock' ? '鎖定' : '解鎖'}${l.action === 'unlock' && isOwner() && l.why ? '（' + esc(l.why) + '）' : ''}</span></div>`
      )
    : Object.entries(tsLocks())
        .sort((a, b) => (a[0] < b[0] ? 1 : -1))
        .map(([ym, x]) => `<div class="opl-lk">${svg('lock', 12)}<b>${esc(String(+ym.slice(5)))} 月</b><span>${esc(oplMd((x && x.at) || ''))} ${esc(oplName((x && x.by) || OPL_OWNER))}鎖定</span></div>`);
  return `<div class="opl-sec"><div class="opl-sh">鎖定紀錄</div>${items.length ? items.join('') : '<div class="ssot-dim">還沒有鎖定過</div>'}<div class="ssot-dim opl-note">解鎖要寫原因；成員看得到鎖定，看不到解鎖原因</div></div>`;
}
function oplTsInsp(seat, w) {
  const mine = seat === DB.me;
  const total = tsTotal(w);
  const shut = oplFullyLocked(w);
  const st = shut ? '已鎖定' : w.blank ? '還沒開始' : w.st === 'draft' ? '填寫中' : '本人已確認';
  const owner = isOwner();
  const can = mine && !w.blank && !shut;
  const acts = can
    ? w.st === 'draft'
      ? owner && total
        ? `<div class="opl-acts"><button type="button" class="btn sm pri" data-opl-confirm ${bind('click', () => oplConfirm(seat, w.from))}>確認 ${esc(oplWkOf(w.from))}</button></div>`
        : ''
      : `<div class="opl-acts"><button type="button" class="btn sm" data-opl-amend ${bind('click', () => {
          S.oplPop = { kind: 'amend', seat, from: w.from };
          render();
        })}>更正</button></div>`
    : '';
  return `<aside class="ssot-insp om-insp opl-insp" aria-label="出勤週檢查器" data-opl-insp="ts:${esc(seat)}:${esc(w.from)}">
    <div class="ssot-insp-crumb">${svg('calendar', 12)} ${mine ? '' : esc(person(seat)) + ' · '}${esc(oplWkOf(w.from))} · ${esc(oplRange(w.from))}<span class="ssot-fsp"></span><button class="btn sm" type="button" aria-label="關閉檢查器" ${bind('click', () => {
      S.oplTsSel = '-';
      render();
    })}>${svg('x', 13)}</button></div>
    <h4>${oplH(total)} h · ${st}</h4>
    ${mine ? '' : `<div class="opl-lockline">${svg('lock', 12)} 只有 ${esc(person(seat))} 能填寫、確認、更正、分配</div>`}
    ${w.conf ? `<dl class="ssot-kv"><dt>確認</dt><dd>${esc(oplMd(w.conf))} · ${esc(person(seat))}</dd></dl>` : ''}
    ${acts}
    ${oplAllocBlock(seat, w)}
    ${oplAmendLog(seat, w)}
    ${owner ? oplLockLog() : Object.keys(tsLocks()).length ? oplLockLog() : ''}
  </aside>`;
}

/** 格子提示（O-15 ①）：寫在表尾一行，不重畫（打字中的格子不會被吃掉）。 */
function oplTip(t) {
  const el = root.querySelector('[data-opl-tip]');
  if (el) el.textContent = t || '';
}

/* ---------- 浮層（鎖定、解鎖、工時設定、更正）—— 不開大視窗 ---------- */
function oplPopClose() {
  if (!S.oplPop) return;
  S.oplPop = null;
  render();
}
function oplLockPop(ym) {
  const open = [];
  tsSeats().forEach(k =>
    tsWeeks(k)
      .filter(w => tsWeekInMonth(w, ym) && w.st === 'draft')
      .forEach(w => open.push(`${person(k)} ${oplWkOf(w.from)}`))
  );
  return `<div class="opl-pop" role="dialog" aria-label="鎖定${esc(tsYmLabel(ym))}出勤" data-opl-pop="lock">
    <b class="opl-pt">鎖定 ${+ym.slice(5)} 月出勤？</b>
    <p>鎖定後 ${+ym.slice(5)} 月每一天都不能再改、也不能更正。請在發薪後再鎖。</p>
    ${open.length ? `<div class="opl-warnbox">${svg('flag', 13)}<div><b>還有 ${open.length} 週沒確認</b><span>${esc(open.join('、'))} 會一起凍結</span></div></div>` : ''}
    <div class="opl-acts"><button type="button" class="btn sm pri" data-opl-lock-go ${bind('click', () => oplLock(ym))}>${open.length ? '仍然鎖定' : '鎖定'}</button><button type="button" class="btn sm" ${bind('click', oplPopClose)}>取消</button></div>
  </div>`;
}
function oplUnlockPop(ym) {
  return `<div class="opl-pop" role="dialog" aria-label="解鎖${esc(tsYmLabel(ym))}出勤" data-opl-pop="unlock">
    <b class="opl-pt">解鎖 ${+ym.slice(5)} 月出勤</b>
    <p>解鎖原因會和鎖定紀錄一起保存；成員看得到鎖定狀態，看不到原因。</p>
    <textarea class="opl-ta" rows="2" maxlength="200" data-opl-why placeholder="例如：發薪後發現 9/23 漏登加班，需要本人更正" aria-label="解鎖原因"></textarea>
    <div class="opl-acts"><button type="button" class="btn sm pri" ${bind('click', (e, el) => oplUnlock(ym, (el.closest('.opl-pop').querySelector('[data-opl-why]') || {}).value))}>解鎖</button><button type="button" class="btn sm" ${bind('click', oplPopClose)}>取消</button></div>
  </div>`;
}
function oplHoursPop() {
  const cfg = tsCfg();
  return `<div class="opl-pop opl-pop-l" role="dialog" aria-label="工時設定" data-opl-pop="hours">
    <b class="opl-pt">工時設定</b>
    ${tsSeats()
      .map(
        k => `<label class="opl-hr"><span>${esc(person(k))} · 約定月工時</span><span class="opl-hin"><input type="text" inputmode="decimal" maxlength="5" data-opl-f="hr:${esc(k)}" value="${esc(String((cfg.normal || {})[k] || ''))}" placeholder="不設上限" ${bind('change', (e, el) => oplSetNormal(k, el.value))}><em>小時</em></span></label>`
      )
      .join('')}
    <div class="ssot-dim">超過 110% 時提醒本人與負責人；空白表示不設上限</div>
    <div class="opl-acts"><button type="button" class="btn sm" ${bind('click', oplPopClose)}>完成</button></div>
  </div>`;
}
function oplAmendPop(seat, w) {
  return `<div class="opl-pop" role="dialog" aria-label="更正 ${esc(oplWkOf(w.from))}" data-opl-pop="amend">
    <b class="opl-pt">更正 ${esc(oplWkOf(w.from))}</b>
    <p>更正前的時間和理由會一起保存，退回「填寫中」，改完再確認一次。</p>
    <label class="opl-lb">更正理由（必填）</label>
    <textarea class="opl-ta" rows="2" maxlength="200" data-opl-why placeholder="例如：週三實際到 19:30，原紀錄漏登" aria-label="更正理由"></textarea>
    <div class="opl-acts"><button type="button" class="btn sm pri" data-opl-amend-go ${bind('click', (e, el) => oplAmend(seat, w.from, (el.closest('.opl-pop').querySelector('[data-opl-why]') || {}).value))}>退回填寫中</button><button type="button" class="btn sm" ${bind('click', oplPopClose)}>取消</button></div>
  </div>`;
}

/* ---------- 表格 ---------- */
function oplTsRow(seat, x, cols, ownerView) {
  const { w } = x;
  const mine = seat === DB.me;
  const total = tsTotal(w);
  const shut = oplFullyLocked(w);
  const edit = mine && w.st === 'draft';
  const key = oplTsKey(seat, w.from);
  const on = S.oplTsSel === key;
  const amends = w.amends || [];
  const cells = w.days
    .map((m, di) => {
      const locked = oplDayLockedFrom(w.from, di);
      if (edit && !locked) {
        const tip = `週${WDAY[di]} · 填 H:MM 或小時數（6.25）· Tab 下一天`;
        return `<td class="opl-n opl-d opl-cell" data-tip="${tip}"><input type="text" inputmode="decimal" maxlength="5" data-opl-f="d:${esc(w.from)}:${di}" aria-label="${esc(oplWkOf(w.from))} 週${WDAY[di]}" title="${tip}" value="${m ? hm(m) : ''}" placeholder="—" ${bind('click', e => e.stopPropagation())} ${bind('focus', () => oplTip(tip))} ${bind('blur', () => oplTip(''))} ${bind('change', (e, el) => oplSetDay(seat, w.from, di, el.value))}></td>`;
      }
      return `<td class="opl-n opl-d${mine ? '' : ' opl-ro'}${locked ? ' opl-lkd' : ''}"${locked ? ' title="這一天的月份已鎖定（發薪後）"' : ''}>${m ? hm(m) : '<span class="ssot-dim">—</span>'}</td>`;
    })
    .join('');
  const chip = shut
    ? `<span class="opl-st lock">${svg('lock', 11)} 已鎖定</span>`
    : w.blank
      ? '<span class="ssot-dim">—</span>'
      : w.st === 'draft'
        ? '<span class="opl-st warn">填寫中</span>'
        : '<span class="opl-st ok">本人已確認</span>';
  const sub = [w.conf && !shut ? oplMd(w.conf) : '', amends.length ? `更正 ${amends.length} 次` : ''].filter(Boolean).join(' · ');
  const subHtml = sub ? `<span class="opl-sub"${amends.length ? ` title="${esc('最近一次更正：' + (amends[amends.length - 1].why || ''))}"` : ''}>${esc(sub)}</span>` : '';
  const allocText = (() => {
    const e = Object.entries(w.alloc || {}).filter(([, m]) => +m > 0);
    if (!e.length) return '<span class="ssot-dim">—</span>';
    const t = e.map(([p, m]) => `${((P(p) || {}).t || p).split(/[·・]/)[0].trim()} ${oplH(+m).replace(/\.0$/, '')}h`).join('、');
    return `<span class="opl-at" title="${esc(t)}">${esc(t)}</span>`;
  })();
  const tail = ownerView
    ? `<td class="opl-al">${allocText}</td>`
    : `<td class="opl-acts-c">${
        mine && !w.blank && w.st !== 'locked' && !oplTouchesLock(w) && total
          ? `<button type="button" class="btn sm opl-lnk" ${bind('click', e => {
              e.stopPropagation();
              S.oplTsSel = key;
              OPL_FOCUS.key = 'al-first';
              OPL_FOCUS.at = Date.now();
              render();
            })}>分配</button>`
          : ''
      }${
        mine && !w.blank && w.st !== 'draft' && !shut
          ? `<button type="button" class="btn sm opl-lnk" data-opl-row-amend ${bind('click', e => {
              e.stopPropagation();
              S.oplTsSel = key;
              S.oplPop = { kind: 'amend', seat, from: w.from };
              render();
            })}>更正</button>`
          : ''
      }</td>`;
  const pop = S.oplPop && S.oplPop.kind === 'amend' && S.oplPop.seat === seat && S.oplPop.from === w.from ? `<tr class="opl-poprow"><td colspan="${cols}">${oplAmendPop(seat, w)}</td></tr>` : '';
  return `<tr class="opl-r${on ? ' on' : ''}${mine ? ' mine' : ' other'}${w.blank ? ' blank' : ''}${shut ? ' shut' : ''}" data-opl-week="${esc(key)}" ${bind('click', () => {
    S.oplTsSel = key;
    render();
  })}><td class="opl-wk"><b>${esc(oplWkOf(w.from))}</b><span>${esc(oplMd(w.from))} 起</span></td>${cells}<td class="opl-n opl-tot">${oplH(total)}h</td><td class="opl-stc">${chip}${subHtml}</td>${tail}</tr>${pop}`;
}
function oplTsHead(ownerView) {
  return `<thead><tr><th>週次</th>${WDAY.map(d => `<th class="opl-n opl-d">${d}</th>`).join('')}<th class="opl-n">合計</th><th>狀態</th>${ownerView ? '<th>專案分配</th>' : '<th><span class="opl-sr">動作</span></th>'}</tr></thead>`;
}
/** 跨月的週：上一個月已鎖、這個月沒鎖（after O-14 表尾那一行）。 */
function oplCrossNote(ym, lists) {
  const notes = [];
  lists.forEach(({ seat, list }) =>
    list.forEach(({ w }) => {
      const months = [...new Set([0, 1, 2, 3, 4, 5, 6].map(di => dadd(w.from, di).slice(0, 7)))];
      if (months.length < 2 || tsMonthLocked(ym)) return;
      const other = months.find(m => m !== ym);
      if (!other || !tsMonthLocked(other)) return;
      const days = [0, 1, 2, 3, 4, 5, 6].filter(di => dadd(w.from, di).slice(0, 7) === other).map(di => oplMd(dadd(w.from, di)));
      notes.push(`${oplWkOf(w.from)} 跨 ${+other.slice(5)}／${+ym.slice(5)} 月：${+other.slice(5)} 月已鎖定，所以 ${days.join('、')} 唯讀；${+ym.slice(5)} 月的天數仍可由本人更正`);
    })
  );
  return [...new Set(notes)].slice(0, 2).join('<br>');
}
function oplMonthNav(ym) {
  return `<span class="opl-mnav"><button type="button" class="btn sm" aria-label="上個月" ${bind('click', () => tsShiftYm(-1))}>${svg('chevronLeft', 13)}</button><button type="button" class="btn sm" aria-label="下個月" ${bind('click', () => tsShiftYm(1))}>${svg('chevronRight', 13)}</button>${
    tsMonthLocked(ym) ? `<span class="opl-st lock">${svg('lock', 11)} 已鎖定 · ${esc(oplMd(tsLocks()[ym].at || ''))}</span>` : ''
  }</span>`;
}
function oplSelWeek(lists) {
  if (S.oplTsSel === '-') return null;
  if (S.oplTsSel) {
    const at = S.oplTsSel.indexOf('|');
    const seat = S.oplTsSel.slice(0, at);
    const from = S.oplTsSel.slice(at + 1);
    const w = oplWeekOf(seat, from);
    if (w && (isOwner() || seat === DB.me)) return { seat, w };
  }
  // 預設：自己這個月第一個填寫中、有時間的週；沒有就是當週（含空白列）；都沒有就不開
  for (const { seat, list } of lists) {
    if (seat !== DB.me) continue;
    const x = list.find(y => y.w.st === 'draft' && !y.w.blank && tsTotal(y.w)) || list.find(y => y.w.from === omMonday(TODAY)) || list.find(y => y.w.st === 'draft') || null;
    if (x) return { seat, w: x.w };
  }
  return null;
}
function oplTsView() {
  if (!isOwner() && !tsPublished()) return oplTsEmpty();
  const ym = tsYm();
  const owner = isOwner();
  const seats = owner ? [DB.me, ...tsSeats().filter(k => k !== DB.me)] : [DB.me];
  const lists = seats.map(seat => ({ seat, list: oplTsWeeks(seat, ym) }));
  const cols = 11;
  const sel = oplSelWeek(lists);
  const m = +ym.slice(5);
  let head;
  let kpis = '';
  let body;
  if (owner) {
    const cfg = tsCfg();
    const pop = S.oplPop && S.oplPop.kind !== 'amend' ? (S.oplPop.kind === 'lock' ? oplLockPop(ym) : S.oplPop.kind === 'unlock' ? oplUnlockPop(ym) : oplHoursPop()) : '';
    head = `<div class="om-head opl-head"><div><div class="ssot-cap">人與時間 · 逐日填到分鐘，本人確認才算數</div><h3 class="om-title">出勤 · ${esc(tsYmLabel(ym))}${oplMonthNav(ym)}</h3></div>
      <div class="opl-hacts"><button type="button" class="btn sm" data-opl-hours ${bind('click', () => {
        S.oplPop = S.oplPop && S.oplPop.kind === 'hours' ? null : { kind: 'hours' };
        render();
      })}>工時設定</button>${
        tsMonthLocked(ym)
          ? `<button type="button" class="btn sm pri" data-opl-unlock ${bind('click', () => {
              S.oplPop = { kind: 'unlock' };
              render();
            })}>${svg('lock', 12)} 解鎖 ${m} 月</button>`
          : `<button type="button" class="btn sm pri" data-opl-lock ${bind('click', () => {
              S.oplPop = { kind: 'lock' };
              render();
            })}>${svg('lock', 12)} 鎖定 ${m} 月</button>`
      }</div>${pop}</div>
      <div class="opl-pubrow">${
        tsPublished()
          ? `<span class="opl-pub ok">${svg('check', 12)} 已發布給成員${cfg.publishedAt ? ' · ' + esc(oplMd(cfg.publishedAt)) : ''} · <button type="button" class="opl-plk" data-opl-unpublish ${bind('click', () => tsPublish(false))}>撤回</button></span>`
          : `<span class="opl-pub">${svg('lock', 12)} 尚未發布：成員看不到出勤 · <button type="button" class="opl-plk" data-opl-publish ${bind('click', () => tsPublish(true))}>發布給成員</button></span>`
      }<span class="ssot-dim">負責人只能看別人的紀錄，不能代填（伺服器也擋）</span></div>`;
    body = lists
      .map(({ seat, list }) => {
        const mo = tsMonth(seat, ym);
        const normal = tsNormal(seat);
        const pend = list.filter(x => x.w.st === 'draft' && !x.w.blank && tsTotal(x.w)).length;
        const alloc = tsProjectMinutes(seat, ym);
        const allocated = Object.entries(alloc).filter(([k]) => k !== '公司層級').reduce((a, [, v]) => a + v, 0);
        const bits = [
          `${m} 月累計 ${oplH(mo)} h`,
          normal ? `約定 ${oplH(normal)} h${mo > normal * 1.1 ? '（已超過 110%）' : ''}` : seat === OPL_OWNER ? '無約定' : '約定未設定',
          pend ? `待確認 ${pend} 週` : '',
          mo ? `已分配 ${Math.round((allocated / mo) * 100)}%` : '',
          seat === DB.me ? '你可以填自己的' : '只能由本人填寫與確認'
        ].filter(Boolean);
        const g = `<tr class="opl-g"><td colspan="${cols}"><b>${esc(person(seat))}</b><span class="${normal && mo > normal * 1.1 ? 'warn' : ''}">${esc(bits.join(' · '))}</span></td></tr>`;
        return g + (list.length ? list.map(x => oplTsRow(seat, x, cols, true)).join('') : `<tr class="opl-none"><td colspan="${cols}" class="ssot-dim">${esc(tsYmLabel(ym))}還沒有出勤週次</td></tr>`);
      })
      .join('');
  } else {
    const mine = lists[0].list;
    const mo = tsMonth(DB.me, ym);
    const normal = tsNormal(DB.me);
    const pend = mine.filter(x => x.w.st === 'draft' && !x.w.blank && tsTotal(x.w));
    const target = pend.find(x => !oplFullyLocked(x.w));
    const alloc = tsProjectMinutes(DB.me, ym);
    const allocated = Object.entries(alloc).filter(([k]) => k !== '公司層級').reduce((a, [, v]) => a + v, 0);
    head = `<div class="om-head opl-head"><div><div class="ssot-cap">人與時間 · 只有你能填、能確認；確認後要改請按更正</div><h3 class="om-title">我的出勤 · ${esc(tsYmLabel(ym))}${oplMonthNav(ym)}</h3></div>
      ${target ? `<div class="opl-hacts"><button type="button" class="btn sm pri" data-opl-confirm ${bind('click', () => oplConfirm(DB.me, target.w.from))}>確認 ${esc(oplWkOf(target.w.from))}</button></div>` : ''}</div>`;
    kpis = `<div class="opl-kpis">
      <div><span>${m} 月累計</span><b>${oplH(mo)} h</b></div>
      <div><span>約定</span><b class="${normal ? '' : 'muted'}">${normal ? oplH(normal) + ' h' : '未設定'}</b>${normal && mo > normal * 1.1 ? '<em class="warn">已超過 110%</em>' : ''}</div>
      <div><span>待確認</span><b class="${pend.length ? 'warn' : ''}">${pend.length} 週</b></div>
      <div><span>已分配到專案</span><b>${mo ? Math.round((allocated / mo) * 100) : 0}%</b></div>
    </div>`;
    body = mine.length ? mine.map(x => oplTsRow(DB.me, x, cols, false)).join('') : `<tr class="opl-none"><td colspan="${cols}" class="ssot-dim">${esc(tsYmLabel(ym))}還沒有出勤週次</td></tr>`;
  }
  const add = `<button type="button" class="btn sm opl-addw" data-opl-addweek ${bind('click', () => newAttendanceWeek(DB.me))}>${svg('plus', 12)} 補一週</button>`;
  const draftNow = lists.find(l => l.seat === DB.me);
  const cur = draftNow ? draftNow.list.find(x => x.w.st === 'draft' && !x.w.blank && tsTotal(x.w) && !oplFullyLocked(x.w)) : null;
  const filled = cur ? cur.w.days.filter(v => +v > 0).length : 0;
  const foot = [
    cur && !owner ? `${oplRange(cur.w.from)} 已填 ${filled} 天；填好後按右上「確認 ${oplWkOf(cur.w.from)}」` : '',
    oplCrossNote(ym, lists)
  ].filter(Boolean);
  const main = `<div class="ssot-main opl-main opl-ts${owner ? ' owner' : ' self'}">
    ${head}${kpis}
    <div class="opl-tw"><table class="opl-t opl-tst" aria-label="${owner ? '出勤' : '我的出勤'}">${oplTsHead(owner)}<tbody>${body}</tbody></table></div>
    <div class="opl-foot">${add}<span class="opl-tip" data-opl-tip aria-live="polite"></span>${foot.length ? `<span class="ssot-dim">${foot.join('<br>')}</span>` : ''}</div>
  </div>`;
  const side = sel ? oplTsInsp(sel.seat, sel.w) : '';
  return `<div class="ssot-split${side ? ' open' : ''}">${main}${side}</div>`;
}
function oplTsEmpty() {
  return `<div class="ssot-main opl-main"><div class="om-head"><div><div class="ssot-cap">人與時間</div><h3 class="om-title">我的出勤</h3></div></div>
    <div class="opl-emptystate" data-opl-unpublished>${svg('lock', 22)}<b>出勤紀錄還沒開放</b><p>${esc(person(OPL_OWNER))}開放後，你可以在這裡逐日填寫、確認自己的出勤。左側「我的出勤」會在開放後亮起。</p>
      <button type="button" class="btn sm" aria-expanded="${!!S.oplHelp}" ${bind('click', () => {
        S.oplHelp = !S.oplHelp;
        render();
      })}>看出勤說明</button>${
        S.oplHelp
          ? '<p class="opl-help">每天填到分鐘（H:MM 或小時數），本人按「確認」才算數。發薪前可以更正，理由與更正前的時間會一起保存；發薪後負責人會鎖定月份。負責人不能代填。</p>'
          : ''
      }</div></div>`;
}

/* ---------- 掛上容量模組（配置＝分頁 0、出勤＝分頁 3），外殼與營運總表相同 ---------- */
const oplBaseCapacity = VIEWS.capacity;
VIEWS.capacity = tab => {
  if (tab !== 0 && tab !== 3) return oplBaseCapacity(tab);
  // 配置的草稿（不到 100%、沒存）只活在這一頁：從別頁回來就清回已存的值
  if (tab === 0 && !S.oplOnCap) S.oplCapDraft = {};
  S.oplOnCap = tab === 0;
  const body = tab === 0 ? oplCapView() : oplTsView();
  return `<div class="op-shell om-shell opl-shell">${omTree(false)}<div class="op-main">${body}</div></div>`;
};
/* 換頁、換月、換人：浮層與草稿跟著收掉（送出仍寫回原本那一筆：草稿以「席位｜週一」為鍵）。 */
const oplBaseNav = nav;
nav = function (wb, tab) {
  if (S.oplPop) S.oplPop = null;
  // 配置的草稿（合計還不到 100%、沒存）：換頁就清掉，回來看到的是已存的值
  S.oplCapDraft = {};
  return oplBaseNav(wb, tab);
};
const oplBaseShift = tsShiftYm;
tsShiftYm = function (d) {
  S.oplPop = null;
  S.oplTsSel = '';
  return oplBaseShift(d);
};
if (typeof switchUser === 'function') {
  const oplBaseSwitch = switchUser;
  switchUser = function () {
    Object.assign(S, { oplCapSel: '', oplCapDraft: {}, oplTsSel: '', oplPop: null, oplAlloc: {}, oplAi: {}, oplHelp: false });
    return oplBaseSwitch();
  };
}
if (typeof switchActorView === 'function') {
  const oplBaseActor = switchActorView;
  switchActorView = function () {
    Object.assign(S, { oplCapSel: '', oplCapDraft: {}, oplTsSel: '', oplPop: null, oplAlloc: {}, oplAi: {}, oplHelp: false });
    return oplBaseActor();
  };
}

/* 鍵盤：Tab 到下一格（重畫後焦點回到下一格）、Esc 收浮層。掛 document capture：重畫後焦點會掉到 body。 */
doc.addEventListener(
  'keydown',
  e => {
    if (!active || S.wb !== 'capacity') return;
    if (e.key === 'Escape' && S.oplPop && !e.isComposing) {
      e.preventDefault();
      oplPopClose();
      return;
    }
    if (e.key !== 'Tab' || e.isComposing) return;
    const el = e.composedPath ? e.composedPath()[0] : e.target;
    const key = el && el.getAttribute ? el.getAttribute('data-opl-f') : '';
    if (!key) return;
    const all = [...root.querySelectorAll('#inner [data-opl-f], #drawer [data-opl-f]')].filter(x => !x.disabled);
    const i = all.indexOf(el);
    const next = all[i + (e.shiftKey ? -1 : 1)];
    OPL_FOCUS.key = next ? next.getAttribute('data-opl-f') : '';
    OPL_FOCUS.at = Date.now();
  },
  { capture: true, signal: controller.signal }
);
const oplBaseEnhance = enhanceView;
enhanceView = function () {
  oplBaseEnhance();
  if (!(S.wb === 'capacity' && S.tab === 0)) S.oplOnCap = false;
  // 重畫可能沿用同一個輸入框（只更新屬性），框裡還留著上次打的字；沒在打字的格子一律對回畫面上的值
  if (S.wb === 'capacity') {
    const act = root.getRootNode && root.getRootNode().activeElement;
    root.querySelectorAll('input[data-opl-f]').forEach(el => {
      if (el !== act && el.hasAttribute('value') && el.value !== el.getAttribute('value')) el.value = el.getAttribute('value');
    });
  }
  if (S.wb !== 'capacity' || !OPL_FOCUS.key || Date.now() - OPL_FOCUS.at > 1500) return;
  const want = OPL_FOCUS.key;
  OPL_FOCUS.key = '';
  setTimeout(() => {
    const el = want === 'al-first' ? root.querySelector('[data-opl-alloc] input') : root.querySelector(`[data-opl-f="${CSS.escape(want)}"]`);
    if (el && doc.activeElement !== el && (!root.getRootNode || root.getRootNode().activeElement !== el)) {
      el.focus();
      if (el.select) el.select();
    }
  }, 0);
};

/* ================================================================== */
/* O-16 成員視角：總表「我負責或參與」分組、別人的工作狀態帶鎖              */
/* ================================================================== */
function oplMineRow(r) {
  const who = [].concat(r.who || []);
  if (who.includes(DB.me)) return true;
  if (r.kind === 'task') {
    const t = typeof ISS === 'function' ? ISS(r.id) : null;
    if (t && t.reviewer === DB.me) return true;
  }
  if ((r.kind === 'milestone' || r.kind === 'session' || r.kind === 'occasion') && r.projectId && typeof myProjects === 'function' && myProjects().includes(r.projectId)) return true;
  return false;
}
const oplMemberMaster = () => !isOwner() && S.wb === 'operating' && S.tab === 0 && S.omNode !== 'today';
const oplTableR36 = ssotTable;
ssotTable = function (cfg) {
  if (!cfg || cfg.id !== 'opMaster' || !oplMemberMaster()) return oplTableR36(cfg);
  // after O-16：成員總表的欄是 項目｜類型｜負責｜狀態｜日期（右側放實況，不放「最新備註」欄；備註在檢查器）。
  // 類型欄不收；日期欄的最小寬度對齊實況面板開著時的固定寬（52px），不然共用欄寬規則會一直判「放不下」而把類型收掉、整張表撐寬橫捲。
  let next = cfg;
  if (S.omNode === 'all' && !cfg.compact) {
    next = { ...cfg, cols: (cfg.cols || []).filter(c => c.k !== 'note').map(c => (c.k === 'kind' ? { ...c, opt: false, optional: false } : c.k === 'date' ? { ...c, minWidth: 52 } : c)) };
  }
  if (S.oplGroup !== 'mine' || (cfg.groups && cfg.groups.length)) return oplTableR36(next);
  const rows = (next.rows || []).map(r => ({ ...r, group: oplMineRow(r) ? 'opl:mine' : 'opl:other' }));
  return oplTableR36({ ...next, rows, groups: [{ k: 'opl:mine', label: '我負責或參與' }, { k: 'opl:other', label: '別人的（只能看、加備註）' }] });
};
const oplFiltersR = ssotFilters;
ssotFilters = function (cfg) {
  if (!cfg || cfg.id !== 'opMaster' || !oplMemberMaster()) return oplFiltersR(cfg);
  const drop = {
    label: '分組',
    value: S.oplGroup,
    valueLabel: S.oplGroup === 'mine' ? '我的優先' : '不分組',
    options: [
      { v: 'mine', label: '我的優先' },
      { v: 'none', label: '不分組' }
    ],
    onPick: v => {
      S.oplGroup = v === 'none' ? 'none' : 'mine';
      render();
    }
  };
  return oplFiltersR({ ...cfg, drops: [drop, ...(cfg.drops || [])] });
};
const OPL_LOCK_TIP = {
  task: '工作只有負責人、審核人、帶領人能改狀態；你可以加備註',
  commitment: '承諾只有負責人或承諾的負責人能改狀態；你可以加備註',
  session: '只有這個節奏的參與者能記這一次；你可以加備註',
  occasion: '只有參與的人能改這個活動；你可以加備註',
  milestone: '里程碑只能由參與的人標記；你可以加備註'
};
const oplCellR = ssotCell;
ssotCell = function (col, row, tableId) {
  const out = oplCellR(col, row, tableId);
  if (tableId !== 'opMaster' || !col || col.type !== 'status' || isOwner() || !row || !OPL_LOCK_TIP[row.kind]) return out;
  if (out.indexOf('ssot-stb') >= 0) return out;
  return `<span class="opl-stlock" title="${esc(OPL_LOCK_TIP[row.kind])}">${out}${svg('lock', 11)}</span>`;
};
const oplMasterR = omMasterView;
omMasterView = function () {
  const out = oplMasterR();
  if (!oplMemberMaster() || S.omNode !== 'all') return out;
  // 成員的總表：說明這是誰的視角（after O-16 標題上方那一行）
  return out.replace(/<div class="ssot-cap">[^<]*<\/div>/, `<div class="ssot-cap">${esc(person(DB.me))} 的視角 · 看得到全部營運項目，能改的才有下拉</div>`);
};

/* ================================================================== */
/* 示範資料（只在 showcase 的純示範資料上補；不得含帳號、手機、email）    */
/* ================================================================== */
if (demoInjectAllowed()) {
  const ts = DB.timesheet || (DB.timesheet = {});
  const set = ts.__settings || (ts.__settings = {});
  const bh = (DB.projects || []).find(p => /柏翰/.test(p.t || ''));
  if (!DB.__oplR22) {
    DB.__oplR22 = true;
    // 7、8 月發薪後已鎖定（after O-14 的鎖定紀錄）
    if (!set.locks) {
      set.locks = { '2026-07': { at: '2026-08-05', by: 'yz' }, '2026-08': { at: '2026-09-05', by: 'yz' } };
      set.lockLog = [
        { month: '2026-07', action: 'lock', at: '2026-08-05T10:00:00.000Z', by: 'yz' },
        { month: '2026-08', action: 'lock', at: '2026-09-05T10:00:00.000Z', by: 'yz' }
      ];
    }
    const lily = Array.isArray(ts.lily) ? ts.lily : [];
    const w37 = lily.find(w => w.from === '2026-09-07');
    if (w37 && !(w37.amends || []).length) {
      const before = w37.days.slice();
      before[2] = Math.max(0, (+before[2] || 0) - 15);
      w37.amends = [{ at: '2026-09-12T03:00:00.000Z', by: 'lily', why: '週三實際到 19:30，原紀錄漏登', days: before }];
    }
    if (bh) {
      const w36 = lily.find(w => w.from === '2026-08-31');
      if (w36 && !Object.keys(w36.alloc || {}).length) w36.alloc = { [bh.id]: 1200 };
      if (w37 && !Object.keys(w37.alloc || {}).length) w37.alloc = { [bh.id]: 1320 };
      const y37 = (Array.isArray(ts.yz) ? ts.yz : []).find(w => w.from === '2026-09-07');
      if (y37 && !Object.keys(y37.alloc || {}).length) y37.alloc = { [bh.id]: 720 };
    }
  }
}
