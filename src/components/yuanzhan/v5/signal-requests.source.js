/* ==================================================================
   訊號 › 詢問與回覆（S-01）＋列內展開（S-02）＋LINE 判讀待確認（S-03）
   新版介面第 4 輪（PLN-077 · docx 第 7 章；Owner 決定 #2 #3 #4 #6、SSOT-12、SSOT-16）

   Owner：「應該是表格來看來自哪些哪個人問了什麼、提了什麼，向誰提（公司、特定人），
   屬於一次性回答還是持續討論的，然後可以篩選哪些是我提的來看」。

   S-01 一張 ssotTable：請求（ask／decision）、持續討論（discuss）、承諾（promise）、
        LINE 判讀待確認（SG.cands，只在這個分頁的記憶體）放在一起。
        欄位：狀態、誰 → 向誰、問了什麼／提了什麼、類型、來源（hover 看原行、跳到那一行）、回覆、期限。
        快速篩選：全部／我提的／問我的／逾期／待確認／討論中；細篩：來源、向誰、類型、搜尋。
        分組＝處理順序：需要現在處理 → 等回覆 → AI 從 LINE 找到 → 持續討論 → 今天已回覆。
        「只是讓他看到」的 @ 提及（kind:notice）沒有回覆義務，不進這張表，在左樹「通知」。
   S-02 點一列在下方展開：原話、經過（推算的提醒時點標「推算」）、對話、就地回覆（Enter 送出、
        Shift+Enter 換行、選字中的 Enter 不送出）、決策選項、收到晚點處理、延後（一次、要理由）、
        輕推／追蹤、結案、撤回。已讀只在「打開那一筆」才寫（SSOT-12）：J／K 移動選取不算。
        持續討論：左邊對話串，右邊「目前結論」—— AI 摘要這一輪只留位置；發起人寫結論、
        按「確認結論並結案」才生效（Owner #2，伺服器同一條）。LINE 群的話只能在 LINE 回，
        網站上只加站內備註，不代貼到群組（Owner #6）。
   S-03 待確認的 LINE 判讀：展開看原話前後各一則，選「這是什麼、向誰、類型、專案」後納入追蹤；
        建成任務、併入既有、忽略（四個理由）、稍後、全部忽略；Y 納入、X 忽略、J／K 下一則。
        納入後原話只給當事人與負責人，其他人看摘要（Owner #4，伺服器 redactRequestOrigins）。

   其他現行分頁的功能接在左樹（第 16、17 輪再整理）：提醒、系統發現、通知、收工檢查、
   來源（日誌／各 LINE 群＝來源篩選）、我的 LINE 與推播、LINE 官方帳號、匯入 LINE 對話、處理紀錄。
   分頁索引不動：0＝詢問與回覆（以及同一頁的其他節點）、1＝匯入、2＝處理紀錄、3＝LINE。
   ================================================================== */

I.users ??= '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>';
I.notebook ??= '<path d="M2 6h4"/><path d="M2 10h4"/><path d="M2 14h4"/><path d="M2 18h4"/><rect width="16" height="20" x="4" y="2" rx="2"/><path d="M9.5 8h5"/><path d="M9.5 12H16"/><path d="M9.5 16H14"/>';
I.msgSq ??= '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>';
I.sparkles ??= '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>';
I.flagLc ??= '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>';

S.sr = S.sr || { node: 'rq', chip: 'all', src: '', to: '', type: '', q: '', view: 'table', sel: '', open: '', defer: '', merge: '', cf: {}, concl: {}, next: {}, candAll: false };

const SR_NODE_TAB = { rq: 0, remind: 0, find: 0, notify: 0, close: 0, import: 1, handled: 2, myline: 3, official: 3 };
const SR_GROUPS = [
  { k: 'now', label: '需要現在處理' },
  { k: 'wait', label: '等回覆' },
  { k: 'cand', label: 'AI 從 LINE 找到 · 待確認' },
  { k: 'discuss', label: '持續討論' },
  { k: 'today', label: '今天已回覆' }
];
const SR_CHIPS = [
  ['all', '全部'],
  ['mine', '我提的'],
  ['tome', '問我的'],
  ['late', '逾期'],
  ['cand', '待確認'],
  ['discuss', '討論中']
];
const SR_TYPES = [
  ['ask', '一次性'],
  ['decision', '決策'],
  ['discuss', '持續討論'],
  ['promise', '承諾'],
  ['deliverable', '交付物']
];
const SR_CAND_WHAT = [
  ['ask', '詢問'],
  ['promise', '承諾'],
  ['deliverable', '交付物'],
  ['none', '不是請求']
];

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
/* ------------------------------------------------------------------ */
const srMd = d => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) ? Number(d.slice(5, 7)) + '/' + d.slice(8, 10) : '');
const srHm = ms => {
  const d = new Date(ms);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
};
const srIsToday = ms => !!ms && rqLocalDay(ms) === rqLocalDay(Date.now());
const srLine = r => !!(r && r.origin && r.origin.kind === 'line');
/** 問的人（或答應的人）：LINE 來的列是群組裡那個人；成員說的話有 speakerKey。 */
function srAsker(r) {
  if (srLine(r)) return r.kind === 'promise' ? r.origin.speakerKey || r.from : r.origin.speakerKey || '';
  return r.from;
}
function srAskerName(r) {
  const k = srAsker(r);
  if (k) return k === DB.me ? '我' : person(k);
  return (r.origin && r.origin.speaker) || '對方';
}
/** 向誰：特定人、公司（全員），或承諾的對象（LINE 群裡的那位）。 */
function srTargetName(r) {
  if (r.kind === 'promise') return (r.origin && (r.origin.toName || r.origin.group)) || (r.to ? person(r.to) : '對方');
  if (r.to === '*') return '公司';
  return r.to === DB.me ? '我' : person(r.to);
}
function srAvatar(k, name) {
  if (k === '*') return `<span class="sr-av co">${svg('users', 11)}</span>`;
  if (k && DB.people[k]) return `<span class="av ${DB.people[k].cls} sr-av-p">${DB.people[k].s}</span>`;
  return `<span class="sr-av ext">${esc(String(name || '?').slice(0, 1))}</span>`;
}
/** 這一列看得到原話嗎（Owner #4）：伺服器對非當事人會把 origin.quote 清空並標 redacted。 */
const srQuoteHidden = r => srLine(r) && (r.origin.redacted || !r.origin.quote);
function srText(r) {
  if (srLine(r) && !srQuoteHidden(r)) return r.origin.quote;
  return rqText(r);
}
const srVisible = r => r && r.kind !== 'notice' && (r.from === DB.me || r.to === DB.me || r.to === '*' || srAsker(r) === DB.me);

/** 顯示用狀態（與 rqState 同一套時間規則）。 */
function srStatus(r) {
  if (r.resolvedAt) return { label: '已結案', tone: 'ok' };
  if (r.kind === 'discuss') return { label: '討論中', tone: 'pri' };
  if (r.kind === 'promise') {
    if (r.due && r.due < TODAY) return { label: '逾期未做', tone: 'danger' };
    return { label: srAsker(r) === DB.me ? '我答應的' : srAskerName(r) + '答應的', tone: 'warn' };
  }
  if (r.firstReplyAt) return { label: '已回覆', tone: 'ok' };
  const st = rqState(r);
  // S-12：我問的、對方超過 24 小時沒回，寫「對方逾期未回」；要我回的仍是「逾期未回」。
  if (st === 'late') return { label: rqCanAnswer(r) ? '逾期未回' : '對方逾期未回', tone: 'danger' };
  return rqCanAnswer(r) ? { label: '等我回', tone: 'pri' } : { label: '等對方', tone: 'warn' };
}
function srGroup(r) {
  if (r.resolvedAt) return srIsToday(r.resolvedAt) ? 'today' : '';
  if (r.kind === 'discuss') return 'discuss';
  if (r.kind === 'promise') return r.due && r.due < TODAY ? 'now' : 'wait';
  if (r.firstReplyAt) return srIsToday(r.firstReplyAt) ? 'today' : '';
  return rqState(r) === 'late' ? 'now' : 'wait';
}
function srTypeOf(r) {
  if (r.kind === 'decision') return { k: 'decision', label: `決策 · ${(r.options || []).length} 選 1`, tone: 'info' };
  if (r.kind === 'discuss') return { k: 'discuss', label: '持續討論', tone: 'ok' };
  if (r.kind === 'promise') return { k: 'promise', label: '承諾', tone: 'warn' };
  return { k: 'ask', label: '一次性', tone: 'muted' };
}
/** 來源：日誌哪一天哪一行，或 LINE 哪個群。 */
function srSource(r) {
  if (srLine(r)) return { k: 'line:' + (r.origin.group || ''), kind: 'line', label: 'LINE · ' + (r.origin.group || '群組') };
  if (!r.blockId) return { k: '', kind: '', label: '—' };
  const s = rqFindLine(r);
  const day = s.day || r.day;
  const line = rqLine(r);
  // 表格格子裡的短標（第 45 輪：1440 寬不截字）：圖示已經說了是日誌，「原行已刪除」寫成「已刪除」；完整標籤給 aria-label、篩選與搜尋。
  return { k: 'journal', kind: 'journal', label: `日誌 · ${person(r.from)} ${srMd(day) || '日期不明'} · ${line}`, short: `${person(r.from)} ${srMd(day) || '日期不明'} · ${line === '原行已刪除' ? '已刪除' : line}` };
}
/** 原行前後各一則（hover 來源欄）。只讀已經在畫面上的日誌，不另外抓。 */
function srContext(r) {
  if (srLine(r)) return srQuoteHidden(r) ? [] : (r.origin.context || []).map(m => ({ n: srMd(String(m.at).slice(0, 10)) + ' ' + String(m.at).slice(11, 16), text: m.who + '：' + m.text, hit: !!m.hit }));
  const s = rqFindLine(r);
  if (s.idx < 0 || s.doc) return [];
  const blocks = (journals.team[r.from] && journals.team[r.from][s.day] && journals.team[r.from][s.day].blocks) || [];
  const out = [];
  for (let i = Math.max(0, s.idx - 1); i <= Math.min(blocks.length - 1, s.idx + 1); i++) out.push({ n: 'L' + (i + 1), text: String(blocks[i].text || ''), hit: i === s.idx });
  return out;
}
function srReplies(r) {
  return (r.replies || []).filter(m => !m.defer);
}
function srReplyCell(r) {
  const list = srReplies(r);
  const last = list[list.length - 1];
  const who = last ? (last.w === DB.me ? '我' : person(last.w)) : '';
  const when = last ? (srIsToday(last.at) ? srHm(last.at) : rqShortDay(rqLocalDay(last.at))) : '';
  const head = !r.firstReplyAt && !r.resolvedAt && r.from === DB.me && r.kind !== 'discuss' && r.kind !== 'promise' ? (r.seenAt ? '已讀 · ' : '未讀 · ') : '';
  return { text: head + list.length + ' 則' + (last ? ' · ' + who + ' ' + when : ''), full: last ? (last.x || (last.choice != null ? '選了：' + last.choice : '')) : '' };
}
function srDue(r) {
  if (r.resolvedAt) return { text: '已結案', tone: '' };
  if (r.kind === 'promise') return r.due ? { text: r.due === TODAY ? '今天' : srMd(r.due), tone: r.due < TODAY ? 'danger' : r.due === TODAY ? 'danger' : '' } : { text: '—', tone: '' };
  if (r.kind === 'discuss') return { text: r.due ? srMd(r.due) : '—', tone: '' };
  if (r.firstReplyAt) return { text: '花 ' + rqDur((r.firstReplyAt - r.sentAt) / HOUR), tone: '' };
  const st = rqState(r);
  // 逾期很久（48 小時以上）改寫天數，期限欄不被極端值撐出右緣（第 45 輪畫面修正）
  if (st === 'late') { const h = rqAge(r) - REPLY_HOURS; return { text: h >= 48 ? '超過 ' + Math.floor(h / 24) + ' 天' : '超過 ' + rqOver(r), tone: 'danger' }; }
  return { text: '剩 ' + rqLeft(r), tone: st === 'warn' ? 'warn' : '' };
}

/* ------------------------------------------------------------------ */
/* 列                                                                  */
/* ------------------------------------------------------------------ */
function srReqRow(r) {
  const src = srSource(r);
  return {
    key: 'r:' + r.id,
    kind: 'req',
    id: r.id,
    r,
    group: srGroup(r),
    st: srStatus(r),
    asker: srAsker(r),
    askerName: srAskerName(r),
    to: r.kind === 'promise' ? '' : r.to,
    toName: srTargetName(r),
    text: srText(r),
    hidden: srQuoteHidden(r),
    type: srTypeOf(r),
    src,
    reply: srReplyCell(r),
    due: srDue(r),
    title: rqText(r)
  };
}
function srCandRow(c) {
  const what = SR_CAND_WHAT.find(w => w[0] === (c.kind === 'question' ? 'ask' : c.kind === 'commitment' ? 'promise' : 'deliverable'));
  const us = sgMemberOf(c.speaker);
  return {
    key: 'c:' + c.id,
    kind: 'cand',
    id: c.id,
    c,
    group: 'cand',
    st: { label: '待確認', tone: 'info' },
    asker: us,
    askerName: us ? (us === DB.me ? '我' : person(us)) : c.speaker,
    to: c.kind === 'question' || c.kind === 'deliverable' ? '*' : '',
    toName: c.kind === 'commitment' ? srPrevOther(c) || c.group : '公司',
    text: c.quote,
    type: { k: what[0], label: c.kind === 'question' ? '一次性' : what[1], tone: what[0] === 'promise' ? 'warn' : what[0] === 'deliverable' ? 'pri' : 'muted' },
    src: { k: 'line:' + c.group, kind: 'line', label: 'LINE · ' + c.group },
    reply: { text: srHintShort(c.hint), full: c.hint || '' },
    due: { text: c.due ? srMd(c.due) : '—', tone: '' },
    title: c.quote
  };
}
/** 回覆欄的短標（第 45 輪：1440 寬不截字）：「已 11 小時沒有我方發言」→「11 小時未回」；完整的一句放 title。 */
function srHintShort(hint) {
  const h = String(hint || '');
  const m = h.match(/^已 (\d+) (小時|天)沒有我方發言$/);
  if (m) return `${m[1]} ${m[2]}未回`;
  if (/沒有我方發言$/.test(h)) return '我方未回';
  return h;
}
/** 承諾是說給誰聽的：原話前一則不是我方的那位。 */
function srPrevOther(c) {
  const ctx = c.context || [];
  const at = ctx.findIndex(m => m.hit);
  for (let i = at - 1; i >= 0; i--) if (ctx[i] && !sgMemberOf(ctx[i].who)) return ctx[i].who;
  for (let i = at + 1; i < ctx.length; i++) if (ctx[i] && !sgMemberOf(ctx[i].who)) return ctx[i].who;
  return '';
}
function srAllRows() {
  const reqs = (DB.requests || []).filter(srVisible).map(srReqRow).filter(x => x.group);
  // 待確認依「有人在等回覆」→ 承諾 → 交付物排（S-03 設計的順序）。
  const kindOrder = { question: 0, commitment: 1, deliverable: 2 };
  const cands = (typeof SG === 'object' ? SG.cands : [])
    .filter(c => c.st === 'open')
    .sort((a, b) => (kindOrder[a.kind] ?? 3) - (kindOrder[b.kind] ?? 3))
    .map(srCandRow);
  const order = { now: 0, wait: 1, cand: 2, discuss: 3, today: 4 };
  const t = x => (x.r ? x.r.sentAt || 0 : 0);
  return [...reqs, ...cands].sort((a, b) => order[a.group] - order[b.group] || (a.group === 'today' ? t(b) - t(a) : t(a) - t(b)));
}
const SR_CHIP_TEST = {
  all: () => true,
  mine: x => x.kind === 'req' && x.asker === DB.me,
  tome: x => x.kind === 'req' && x.r.kind !== 'promise' && x.asker !== DB.me && rqCanAnswer(x.r),
  late: x => x.group === 'now',
  cand: x => x.kind === 'cand',
  discuss: x => x.kind === 'req' && x.r.kind === 'discuss' && !x.r.resolvedAt
};
function srFilter(rows, f = S.sr) {
  const q = String(f.q || '').trim().toLowerCase();
  return rows.filter(x => {
    if (!(SR_CHIP_TEST[f.chip] || SR_CHIP_TEST.all)(x)) return false;
    if (f.src && x.src.k !== f.src) return false;
    if (f.to && x.to !== f.to) return false;
    if (f.type && x.type.k !== f.type) return false;
    if (q && ![x.text, x.askerName, x.toName, x.title, x.src.label].some(v => String(v || '').toLowerCase().includes(q))) return false;
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* 欄位                                                                */
/* ------------------------------------------------------------------ */
function srSrcCell(x) {
  const ic = x.src.kind === 'line' ? 'msgSq' : x.src.kind === 'journal' ? 'notebook' : '';
  if (!ic) return '<span class="ssot-dim">—</span>';
  const ctx = x.kind === 'req' ? srContext(x.r) : (x.c.context || []).map(m => ({ n: String(m.at).slice(11, 16), text: m.who + '：' + m.text, hit: !!m.hit }));
  const head = x.kind === 'req' && x.src.kind === 'journal' ? `${esc(person(x.r.from))} · ${esc(srMd(rqFindLine(x.r).day || x.r.day))} 日誌` : esc(x.src.label);
  const jump =
    x.kind === 'req'
      ? `<button type="button" class="sr-jump" ${bind('click', event => {
          event.stopPropagation();
          rqJump(x.id);
        })}>${x.src.kind === 'line' ? '展開這一列' : '跳到那一行'}</button>`
      : '';
  const lines = ctx.length
    ? ctx.map(l => `<div class="sr-pl${l.hit ? ' hit' : ''}"><em>${esc(l.n)}</em><span>${esc(l.text)}</span></div>`).join('')
    : `<div class="sr-pl"><span class="ssot-dim">${x.hidden ? '原話只給當事人與負責人' : '找不到原行'}</span></div>`;
  return `<span class="sr-src" tabindex="0" aria-label="${esc('來源：' + x.src.label)}">${svg(ic, 12)}<span class="sr-src-t">${esc(x.src.short || x.src.label)}</span><span class="sr-pop" role="tooltip"><span class="sr-pop-h"><b>${head}</b>${jump}</span>${lines}</span></span>`;
}
const SR_COLS = [
  { k: 'st', label: '狀態', type: 'html', w: '100px', get: x => `<span class="ssot-st ${ssotTone(x.st.tone)} sr-st">${svg(srStIcon(x), 11)}${esc(x.st.label)}</span>` },
  {
    k: 'who',
    label: '誰 → 向誰',
    type: 'html',
    w: '152px',
    get: x =>
      `<span class="sr-who" title="${esc(x.askerName + ' → ' + x.toName)}">${srAvatar(x.asker, x.askerName)}<span class="${x.asker === DB.me ? 'me' : ''}">${esc(x.askerName)}</span><span class="sr-arr">→</span>${
        x.to === '*' ? srAvatar('*') : ''
      }<span class="sr-to${x.to === DB.me ? ' me' : ''}">${esc(x.toName)}</span></span>`
  },
  {
    k: 'text',
    label: '問了什麼 / 提了什麼',
    type: 'html',
    get: x => `<span class="sr-q" title="${esc(x.text)}">${esc(x.text)}</span>${x.hidden ? `<span class="ssot-lock" title="原話只給當事人與負責人">${svg('lock', 11)} 摘要</span>` : ''}`
  },
  { k: 'type', label: '類型', type: 'html', w: '92px', get: x => `<span class="ssot-tag ${ssotTone(x.type.tone)}">${esc(x.type.label)}</span>` },
  { k: 'src', label: '來源', type: 'html', w: '152px', get: srSrcCell },
  { k: 'reply', label: '回覆', type: 'html', w: '104px', opt: true, get: x => `<span class="sr-rp" title="${esc(x.reply.full || '')}">${esc(x.reply.text)}</span>` },
  { k: 'due', label: '期限', type: 'html', w: '64px', get: x => `<span class="ssot-date sr-due ${x.due.tone ? ssotTone(x.due.tone) : ''}" title="${esc(x.due.text)}">${esc(x.due.text)}</span>` }
];
function srStIcon(x) {
  if (x.kind === 'cand') return 'sparkles';
  const l = x.st.label;
  if (l === '逾期未回' || l === '對方逾期未回' || l === '逾期未做') return 'clock';
  if (l === '討論中') return 'message';
  if (l === '已回覆' || l === '已結案') return 'check';
  if (x.r && x.r.kind === 'promise') return 'flagLc';
  return 'dot';
}

/* ------------------------------------------------------------------ */
/* 導覽                                                                */
/* ------------------------------------------------------------------ */
function srGo(node, patch) {
  S.sr.node = node;
  if (patch) Object.assign(S.sr, patch);
  nav('signal', SR_NODE_TAB[node] || 0);
}
/** 從別處（通知、跳到那一行、處理紀錄）打開某一筆：回到總表、清掉會把它藏起來的篩選、展開它。 */
function srFocus(id) {
  const r = rqFind(id);
  if (!r) return toast('這筆詢問已經不在了');
  if (space !== 'team') switchSpace('team');
  rqSeen(r);
  Object.assign(S.sr, { chip: 'all', src: '', to: '', type: '', q: '', sel: 'r:' + id, open: 'r:' + id });
  srGo('rq');
  setTimeout(() => root.querySelector('[data-ssot-key="r:' + CSS.escape(id) + '"]')?.scrollIntoView?.({ block: 'center' }), 0);
}
/* ------------------------------------------------------------------ */
/* 第 45 輪（S-a）：詢問列的動作                                         */
/* 列帶 data-obj-ty="request" data-obj-id="<請求 id>"（signal-desk 的 sdMarkObjRows）；                  */
/* 動作清單 srRequestUiDef() 給第 49a 輪的共用動作核心登記（⋯、右鍵、Shift+F10、長按共用），這裡不做選單。 */
/* can() 只沿用展開區（srReqActs）本來的判斷；伺服器（applyRequest）照樣再擋。                           */
/* ------------------------------------------------------------------ */
/** 動作：回覆（展開那一列、游標放進回覆框）。 */
function srActReply(id) {
  srFocus(id);
  setTimeout(() => root.querySelector('[data-sr-input="' + CSS.escape(id) + '"]')?.focus(), 30);
}
/** 動作：延後（展開那一列、打開延後理由，只能一次）。 */
function srActDefer(id) {
  const r = rqFind(id);
  if (!r || !rqCanAnswer(r)) return deny();
  if (r.deferReason) return toast('每個請求只能延後一次');
  srFocus(id);
  S.sr.defer = id;
  render();
  setTimeout(() => root.querySelector('[data-sr-defer="' + CSS.escape(id) + '"]')?.focus(), 30);
}
/** 給第 49a 輪的動作核心：UI_ACTIONS.register('request', srRequestUiDef())（ui-actions.source.js 的完整寫法；
    函式宣告會提升，載入順序不影響）。物件形狀與 49a 相同：{ ty:'request', id, r }。g：1 更新、3 導航；star＝列 hover 露出。 */
function srRequestUiDef() {
  const pending = x => !x.r.firstReplyAt && !x.r.resolvedAt;
  const kindOf = x => ({ promise: x.r.kind === 'promise', discuss: x.r.kind === 'discuss', line: srLine(x.r) });
  return {
    name: '詢問',
    title: o => rqText(o.r),
    resolve: id => {
      const r = rqFind(id);
      return r && r.kind !== 'notice' ? { ty: 'request', id, r } : null;
    },
    actions: o => [
      { id: 'reply', label: kindOf(o).line ? '加站內備註' : '回覆', icon: 'message', key: 'R', g: 1, star: true, can: x => !x.r.resolvedAt && !kindOf(x).promise && (rqInvolves(x.r) || rqCanAnswer(x.r) || srAsker(x.r) === DB.me), run: x => srActReply(x.id) },
      { id: 'ack', label: '收到，晚點處理', icon: 'clock', g: 1, can: x => rqCanAnswer(x.r) && pending(x) && !kindOf(x).promise && !kindOf(x).discuss && !(x.r.kind === 'decision' && x.r.choice != null), run: x => rqAck(x.id) },
      {
        id: 'defer', label: '延後（寫理由，只能一次）', icon: 'calendar', g: 1,
        can: x => rqCanAnswer(x.r) && pending(x) && !kindOf(x).promise && !kindOf(x).discuss && !x.r.deferReason,
        // 從選單開（有錨點）：貼著選單寫理由，不換頁（第 49a 輪 uiPrompt）；沒有錨點：展開那一列的延後理由
        run: (x, ctx) => (ctx && ctx.anchor && typeof uiPrompt === 'function'
          ? uiPrompt(ctx.anchor, { title: '延後的理由（只能延一次，逾期紀錄保留）', max: 200, verb: '延後', onSubmit: v => { rqDeferDrafts.set(x.id, v); rqDeferStay = true; try { rqDefer(x.id); } finally { rqDeferStay = false; } } })
          : srActDefer(x.id))
      },
      { id: 'resolve', label: kindOf(o).discuss ? '確認結論並結案' : '結案', icon: 'check', key: 'D', g: 1, star: true, can: x => !x.r.resolvedAt && (kindOf(x).discuss ? x.r.from === DB.me : rqInvolves(x.r) || rqCanAnswer(x.r)), run: x => rqResolve(x.id) },
      { id: 'nudge', label: rqState(o.r) === 'late' ? '追蹤回覆' : '輕推', icon: 'bell', g: 1, can: x => x.r.from === DB.me && pending(x) && !rqCanAnswer(x.r) && !kindOf(x).promise && !kindOf(x).discuss, run: x => rqNudge(x.id) },
      { id: 'jump', label: '跳到那一行', icon: 'goto', g: 3, can: x => !kindOf(x).line && !!x.r.blockId, run: x => rqJump(x.id) },
      ...(typeof uaCopyItem === 'function' ? [uaCopyItem(o.id)] : [])
    ]
  };
}
/* ------------------------------------------------------------------ */
/* 第 26 輪 V10：處理完一件自動選下一件                                   */
/* 回覆（含選決策）、收到晚點處理、已在 LINE 回覆、結案、延後成功之後：         */
/* 選取（與鍵盤焦點）移到同一張表（同一個篩選）裡下一件「還要我處理」的詢問，捲入視野；  */
/* 剛處理的那一件留著展開（看得到結果、可以撤回），Enter／R 就打開下一件。        */
/* 只在訊號 › 詢問與回覆、而且處理的正是選取中或展開中那一列時才動；寫入照舊走 commit。 */
/* ------------------------------------------------------------------ */
/** 還要我處理：問我的（或問公司、不是我問的）、不是承諾、沒結案、沒回覆、沒延後；持續討論是我還沒接話。 */
function srIsPendingMine(r) {
  if (!r || !rqCanAnswer(r) || r.kind === 'promise' || r.resolvedAt || r.deferReason) return false;
  if (r.kind === 'discuss') return !(r.replies || []).some(m => m.w === DB.me);
  return !r.firstReplyAt;
}
const srHandledSig = r => (r ? [r.resolvedAt || 0, r.firstReplyAt || 0, r.deferReason || '', r.choice == null ? '' : String(r.choice), (r.replies || []).filter(m => m.w === DB.me && !m.note).length].join('|') : '');
function srAdvanceWrap(fn) {
  return function (id) {
    const key = 'r:' + id;
    const here = S.wb === 'signal' && S.sr.node === 'rq' && (S.sr.sel === key || S.sr.open === key);
    const t = here && SSOT.tables ? SSOT.tables.srMaster : null;
    const order = t && Array.isArray(t.order) ? t.order.slice() : [];
    const before = here ? srHandledSig(rqFind(id)) : '';
    const out = fn.apply(this, arguments);
    if (here && srHandledSig(rqFind(id)) !== before) srAdvanceFrom(key, order);
    return out;
  };
}
function srAdvanceFrom(key, order) {
  const at = order.indexOf(key);
  const seq = at < 0 ? order : [...order.slice(at + 1), ...order.slice(0, at)];
  const next = seq.find(k => k !== key && /^r:/.test(k) && srIsPendingMine(rqFind(k.slice(2))));
  if (!next) return;
  S.sr.sel = next;
  render();
  ssotRefocus('srMaster', next);
}
rqReply = srAdvanceWrap(rqReply);
rqAck = srAdvanceWrap(rqAck);
rqResolve = srAdvanceWrap(rqResolve);
rqDefer = srAdvanceWrap(rqDefer);
srLineAnswered = srAdvanceWrap(srLineAnswered);

function srOpenCands() {
  Object.assign(S.sr, { chip: 'cand', src: '', to: '', type: '', q: '' });
  const first = SG.cands.find(c => c.st === 'open');
  S.sr.open = first ? 'c:' + first.id : '';
  S.sr.sel = S.sr.open;
  srGo('rq');
}
/* 全域逾期橫幅的「全部處理」：以前捲到看板的逾期區，現在是總表套「逾期」篩選。 */
rqScrollLate = function () {
  Object.assign(S.sr, { chip: 'late', src: '', to: '', type: '', q: '' });
  srGo('rq');
};
function srAsk() {
  // 主按鈕只有「發出詢問」：在今天的日誌寫一行 ?@人，來源仍是日誌（S-01 ⑤）。
  if (space !== 'team') switchSpace('team');
  saveJournalDraft();
  journalAuthor = DB.me;
  S.jday = TODAY;
  nav('journal', 0);
  toast('在今天的日誌寫一行，行尾打 <b>?@人</b> 或 <b>?@公司</b>；要持續討論就選「持續討論」');
}

/* ------------------------------------------------------------------ */
/* 左樹                                                                */
/* ------------------------------------------------------------------ */
function srTree(rows) {
  const here = S.wb === 'signal';
  const item = (node, label, count, opts = {}) => {
    const on = here && S.sr.node === node && (opts.src == null ? !(node === 'rq' && S.sr.src) : S.sr.src === opts.src);
    return `<button type="button" class="om-ti${opts.sub ? ' sr-ti-sub' : ''}${on ? ' on' : ''}" data-sr-node="${esc(node)}${opts.src ? ':' + esc(opts.src) : ''}" ${bind('click', () =>
      srGo(node, opts.src != null ? { src: S.sr.src === opts.src && S.sr.node === 'rq' ? '' : opts.src, chip: 'all' } : node === 'rq' ? { src: '' } : null)
    )}><span>${esc(label)}</span>${count === '' || count == null ? '' : `<em class="${opts.warn ? 'warn' : ''}">${esc(String(count))}</em>`}</button>`;
  };
  const sigs = typeof sdFdRows === 'function' ? sdFdRows().length : buildSignals().filter(s => !s.done).length;
  const unread = typeof ntItems === 'function' ? ntItems().filter(i => !i.seen && i.kind !== 'ask').length : 0;
  const blockers = rqBlockers().length;
  const reminders = typeof sdRmCount === 'function' ? sdRmCount() : srReminders().length;
  const groups = [...new Set(rows.filter(x => x.src.kind === 'line').map(x => x.src.k))];
  const journalN = rows.filter(x => x.src.k === 'journal').length;
  return `<nav class="om-tree sr-tree" aria-label="訊號">
    <div class="om-th">訊號</div>
    ${item('rq', '詢問與回覆', rows.filter(x => x.kind === 'req').length)}
    ${item('remind', '提醒', reminders || '')}
    ${item('find', '系統發現', sigs || '')}
    ${item('notify', '通知', unread || '')}
    ${item('close', '收工檢查', blockers ? '!' + blockers : '', { warn: !!blockers })}
    <div class="om-th">來源</div>
    ${item('rq', '日誌', journalN, { src: 'journal', sub: true })}
    ${groups.map(k => item('rq', 'LINE · ' + k.slice(5), rows.filter(x => x.src.k === k).length, { src: k, sub: true })).join('')}
    <div class="om-th">設定</div>
    ${item('myline', '我的 LINE 與推播', srLineFlag(), { warn: true })}
    ${item('official', 'LINE 官方帳號', '')}
    ${item('import', '匯入 LINE 對話', '')}
    ${item('handled', '處理紀錄', '')}
  </nav>`;
}

/** 原本待處理頁右側的「來源」面板（S-10 移除重複面板）：推播送不到時，改在左樹節點上標出來。 */
function srLineFlag() {
  const line = sgLine();
  return line.me.state === 'linked' && !line.me.pushEnabled ? '失效' : '';
}

/* ------------------------------------------------------------------ */
/* S-01 總表                                                           */
/* ------------------------------------------------------------------ */
function srSetFilter(k, v) {
  S.sr[k] = v;
  render();
}
/** 時間軸視圖（Owner #37）：依送出或判讀的時刻，每天一組、新的在上。 */
function srTimeAt(x) {
  if (x.kind === 'cand') return Date.parse(String(x.c.at || '').replace(' ', 'T')) || 0;
  const r = x.r;
  return Math.max(r.sentAt || 0, r.firstReplyAt || 0, r.resolvedAt || 0, ...(r.replies || []).map(m => m.at || 0));
}
function srTimeDay(x) {
  const t = srTimeAt(x);
  return t ? rqLocalDay(t) : '';
}
function srTimeLabel(day) {
  if (!day) return '時間不明';
  const today = rqLocalDay(Date.now());
  if (day === today) return '今天';
  if (day === rqLocalDay(Date.now() - 864e5)) return '昨天';
  return srMd(day) + '（' + '日一二三四五六'[new Date(day + 'T00:00:00').getDay()] + '）';
}
function srCounterpart(x) {
  return x.asker === DB.me ? x.toName : x.askerName;
}
function srMaster() {
  const rows = srAllRows();
  const shown = srFilter(rows);
  const count = k => srFilter(rows, { ...S.sr, chip: k, src: '', to: '', type: '', q: '' }).length;
  // 標頭「問我的 N」只算還沒處理的（第 26 輪 V10）：回覆、結案、延後之後當場少一件；篩選籤照舊列出全部問我的。
  const tome = rows.filter(SR_CHIP_TEST.tome).filter(x => srIsPendingMine(x.r));
  const lateMine = tome.filter(x => x.group === 'now').length;
  const blockers = rqBlockers().length;
  const later = SG.cands.filter(c => c.st === 'later').length;
  const d = new Date();
  const cap = `訊號 · ${srMd(TODAY)}（${'日一二三四五六'[new Date(TODAY + 'T00:00:00').getDay()]}）${srHm(d.getTime())}`;
  const sum = [
    `問我的 ${tome.length}${lateMine ? `（逾期 ${lateMine}）` : ''}`,
    `我提的 ${rows.filter(SR_CHIP_TEST.mine).length}`,
    `LINE 待確認 ${rows.filter(SR_CHIP_TEST.cand).length}`,
    blockers ? `還不能收工：差 ${blockers} 件` : '可以收工'
  ].join(' · ');
  const people = Object.keys(DB.people || {});
  const lineGroups = [...new Set(rows.filter(x => x.src.kind === 'line').map(x => x.src.k))];
  const filters = ssotFilters({
    id: 'srMaster',
    chips: SR_CHIPS.map(([k, label]) => ({ label, count: count(k), on: S.sr.chip === k, onClick: () => srSetFilter('chip', k) })).concat(
      later ? [{ label: '稍後再看的', count: later, on: false, onClick: () => sgShowLater() }] : []
    ),
    drops: [
      {
        label: '來源',
        value: S.sr.src,
        valueLabel: S.sr.src === 'journal' ? '日誌' : S.sr.src ? 'LINE · ' + S.sr.src.slice(5) : '',
        options: [{ v: '', label: '全部' }, { v: 'journal', label: '日誌' }, ...lineGroups.map(k => ({ v: k, label: 'LINE · ' + k.slice(5) }))],
        onPick: v => srSetFilter('src', v)
      },
      {
        label: '向誰',
        value: S.sr.to,
        valueLabel: S.sr.to === '*' ? '公司' : S.sr.to ? person(S.sr.to) : '',
        options: [{ v: '', label: '全部' }, { v: '*', label: '公司（全員）' }, ...people.map(k => ({ v: k, label: k === DB.me ? '我' : person(k) }))],
        onPick: v => srSetFilter('to', v)
      },
      {
        label: '類型',
        value: S.sr.type,
        valueLabel: (SR_TYPES.find(t => t[0] === S.sr.type) || [])[1],
        options: [{ v: '', label: '全部' }, ...SR_TYPES.map(([v, label]) => ({ v, label }))],
        onPick: v => srSetFilter('type', v)
      }
    ],
    search: { value: S.sr.q, placeholder: '搜尋內容或人', onInput: v => srSetFilter('q', v) }
  });
  const byPerson = S.sr.view === 'person';
  const byTime = S.sr.view === 'time';
  // 待確認預設只露 1 則（S-01 after）：點組標題展開；篩「待確認」、來源或搜尋時全部展開；展開中的那一則一定在。
  const candRows = shown.filter(x => x.kind === 'cand');
  const collapse = !byPerson && !byTime && !S.sr.candAll && S.sr.chip === 'all' && !S.sr.src && !S.sr.q && candRows.length > 1;
  const keepCand = collapse ? new Set([candRows.find(x => x.key === S.sr.open) || candRows[0]].map(x => x.key)) : null;
  const visible = collapse ? shown.filter(x => x.kind !== 'cand' || keepCand.has(x.key)) : shown;
  const tableRows = byPerson
    ? visible.map(x => ({ ...x, group: 'p:' + srCounterpart(x) }))
    : byTime
      ? visible.map(x => ({ ...x, group: 't:' + srTimeDay(x) })).sort((a, b) => srTimeAt(b) - srTimeAt(a))
      : visible;
  const groups = byPerson || byTime
    ? [...new Set(tableRows.map(x => x.group))].map(k => ({ k, label: byTime ? srTimeLabel(k.slice(2)) : k.slice(2) }))
    : SR_GROUPS.map(g => (g.k === 'cand' && candRows.length ? { ...g, label: collapse ? `${g.label} ${candRows.length}（顯示 1 則，點標題展開）` : S.sr.candAll ? `${g.label} ${candRows.length}（點標題收起）` : g.label } : g));
  const table = ssotTable({
    id: 'srMaster',
    label: '詢問與回覆',
    cols: SR_COLS,
    rows: tableRows,
    groups,
    selected: S.sr.sel,
    empty: rows.length ? '沒有符合篩選的詢問' : '目前沒有要回覆或等回覆的事',
    onRow: (x, how) => {
      const wasCand = S.sr.open && S.sr.open.startsWith('c:');
      S.sr.sel = x.key;
      if (how && how.open) {
        // 點一下展開、再點一下收起。打開請求那一筆才算已讀（SSOT-12）。
        S.sr.open = S.sr.open === x.key ? '' : x.key;
        if (S.sr.open && x.kind === 'req') rqSeen(x.r);
      } else if (x.kind === 'cand' && wasCand) {
        // 待確認連拍：J／K 直接展開下一則（判讀不是請求，沒有已讀的問題）。
        S.sr.open = x.key;
      }
      S.sr.defer = '';
      S.sr.merge = '';
      render();
    },
    after: (x, span) => (S.sr.open === x.key ? `<tr class="sr-xr"><td colspan="${span}">${x.kind === 'cand' ? srCandX(x.c) : srReqX(x.r)}</td></tr>` : '')
  });
  const view = (k, label) => `<button type="button" class="${S.sr.view === k ? 'on' : ''}" ${bind('click', () => srSetFilter('view', k))}>${label}</button>`;
  const candFoot =
    S.sr.chip === 'cand' || shown.some(x => x.kind === 'cand')
      ? `<div class="sr-foot"><span>J／K 下一則 · Y 納入 · X 忽略 · 處理完自動展開下一則</span><span class="ssot-fsp"></span>${
          sgOpenCands().length > 1
            ? `<button type="button" class="btn sm" ${bind('click', (event, element) =>
                ssotStatusPop(element, { title: `這 ${sgOpenCands().length} 則為什麼都忽略`, options: SG_IGNORE.map(v => ({ v, label: v })), onPick: v => sgIgnore('*', v) })
              )}>全部忽略…</button>`
            : ''
        }</div>`
      : '';
  return `<div class="sr-master">
    <div class="om-head"><div><div class="ssot-cap">${esc(cap)}</div><h3 class="om-title">詢問與回覆</h3><div class="sr-sum">${esc(sum)}</div></div>
      <div class="sr-head-r"><span class="ssot-seg" role="group" aria-label="視圖">${view('table', '表格')}${view('person', '依對象')}${view('time', '時間軸')}</span>
      <button class="btn pri sm" type="button" ${bind('click', () => srAsk())}>發出詢問</button></div></div>
    ${filters}${table}${candFoot}
    <div class="ssot-hint">點一列在下方展開對話並就地回覆 · J／K 移動 · Enter 展開 · R 回覆</div>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* S-02 列內展開                                                        */
/* ------------------------------------------------------------------ */
function srStamp(ms) {
  return rqStamp(ms);
}
function srTimeline(r) {
  const out = [];
  const now = Date.now();
  out.push(['', srStamp(r.sentAt) + (srLine(r) ? ' 納入追蹤' : ' 送出')]);
  if (r.kind === 'ask' || r.kind === 'decision') {
    const t16 = r.sentAt + WARN_HOURS * HOUR,
      t24 = r.sentAt + REPLY_HOURS * HOUR;
    const stop = r.firstReplyAt || r.resolvedAt || Infinity;
    if (now >= t16 && stop > t16) out.push(['warn', srStamp(t16) + ' 16 小時提醒（推算）']);
    if (now >= t24 && stop > t24) out.push(['danger', srStamp(t24) + ' 逾期 · 每 4h 再提醒（推算）']);
  }
  if (r.deferredAt) out.push(['', srStamp(r.deferredAt) + ' 延後：' + (r.deferReason || '')]);
  if (r.nudges && r.nudges.length) out.push(['', `已提醒 ${r.nudges.length} 次（最近 ${srStamp(r.nudges[r.nudges.length - 1].at)}）`]);
  if (r.firstReplyAt && r.kind !== 'discuss') out.push(['ok', srStamp(r.firstReplyAt) + ' 回覆']);
  if (r.resolvedAt) out.push(['ok', srStamp(r.resolvedAt) + ' 結案']);
  return `<div class="sr-tl"><span class="sr-lbl">經過</span>${out.map(([t, x]) => `<span class="sr-tlc ${t}">${esc(x)}</span>`).join('')}</div>`;
}
function srCompose(r, opts = {}) {
  const id = r.id;
  const key = rqRefKey(id);
  const line = srLine(r);
  orBind(key, { get: () => rqDrafts.get(id) || '', set: v => rqDrafts.set(id, v), focus: () => root.querySelector('[data-sr-input="' + CSS.escape(id) + '"]') });
  const ph = opts.placeholder || (line ? '加一則站內備註…（不會貼到 LINE 群；要回群組請在 LINE 回）' : `回覆 ${esc(person(r.from === DB.me ? r.to : r.from))}…`);
  return `<div class="sr-compose"><textarea rows="1" class="sr-ta" data-sr-input="${esc(id)}" aria-label="${line ? '站內備註' : '回覆'}：${esc(rqText(r))}" placeholder="${esc(ph)}" ${bind(
    'input',
    (event, element) => {
      rqDrafts.set(id, element.value);
      orInput(key, element.value);
      element.style.height = 'auto';
      element.style.height = Math.min(element.scrollHeight, 160) + 'px';
    }
  )} ${bind('keydown', (event, element) => {
    if (orKey(event, key)) return;
    if (event.key !== 'Enter') return;
    event.stopPropagation();
    // 選字（注音、倉頡）用的 Enter 不送出；Shift+Enter 換行。
    if (event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    srSend(id);
  })}>${esc(rqDrafts.get(id) || '')}</textarea>${line ? '' : orButton(key)}<button type="button" class="btn sm pri" ${bind('click', () => srSend(id))}>${line ? '加備註' : '送出'}</button></div>
  <div class="sr-cmeta">Enter 送出 · Shift+Enter 換行${line ? ' · 備註只在網站上，不算回覆' : ' · @ 引用檔案或任務'}</div>${line ? '' : orTray(key)}`;
}
/** 送出：日誌來的走 rqReply（commit）；LINE 來的只加站內備註（不算回覆，Owner #6）。 */
function srSend(id) {
  const r = rqFind(id);
  if (!r) return;
  if (!srLine(r)) return rqReply(id);
  if (!rqInvolves(r) && !rqCanAnswer(r) && srAsker(r) !== DB.me) return deny();
  const x = (rqDrafts.get(id) || '').trim();
  if (!x) return toast('先寫下備註');
  rqDrafts.delete(id);
  commit('update', '站內備註', rqText(r), () => {
    r.replies.push({ w: DB.me, x, note: true, at: Date.now(), ts: nowts() });
    return ['備註只在網站上，沒有貼到 LINE 群'];
  });
}
/** LINE 群裡已經有人回了：在網站上記一筆，計時停止（誰記都算，伺服器同一條）。 */
function srLineAnswered(id) {
  const r = rqFind(id);
  if (!r || !srLine(r)) return;
  if (!rqInvolves(r) && !rqCanAnswer(r)) return deny();
  commit('update', '請求回覆', rqText(r), () => {
    const now = Date.now();
    r.replies.push({ w: DB.me, x: '已在 LINE 回覆', line: true, at: now, ts: nowts() });
    r.firstReplyAt ??= now;
    return ['計時停止；回覆本身在 LINE 群裡'];
  });
}
function srUndo(id) {
  const r = rqFind(id);
  if (!rqCanUndoReply(r)) return deny();
  const last = r.replies[r.replies.length - 1];
  // 先把字放回草稿再 commit()：commit 會重畫，回覆框要在那一次就拿到字。
  if (!last.ack) rqDrafts.set(id, last.x || '');
  commit('update', '撤回回覆', rqText(r), () => {
    r.replies.pop();
    r.withdrawn = [...(r.withdrawn || []), String(last.w) + '@' + String(last.at)];
    if (!r.replies.some(m => m.w === r.to && !m.note)) r.firstReplyAt = null;
    return [r.firstReplyAt ? '撤回最後一則回覆' : '撤回回覆，回到「等我回」', '寫到一半的字放回回覆框'];
  });
  setTimeout(() => {
    const el = root.querySelector('[data-sr-input="' + CSS.escape(id) + '"]');
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, 30);
}
function srDeferDo(id) {
  const el = root.querySelector('[data-sr-defer="' + CSS.escape(id) + '"]');
  rqDeferDrafts.set(id, el ? el.value : '');
  rqDeferStay = true;
  try {
    rqDefer(id);
  } finally {
    rqDeferStay = false;
  }
  S.sr.defer = '';
}
function srBtn(label, fn, cls) {
  return `<button type="button" class="btn sm ${cls || ''}" ${bind('click', event => {
    event.stopPropagation();
    fn();
  })}>${label}</button>`;
}
function srReqActs(r) {
  if (r.resolvedAt) return '';
  const acts = [];
  const can = rqCanAnswer(r);
  const pending = !r.firstReplyAt;
  const line = srLine(r);
  if (r.kind === 'promise') {
    if (rqInvolves(r)) acts.push(srBtn(svg('check', 12) + ' 做完了，結案', () => rqResolve(r.id)));
    return `<div class="sr-acts">${acts.join('')}<span class="ssot-fsp"></span><span class="sr-meta">承諾不計 24 小時，看的是期限</span></div>`;
  }
  if (can && pending) {
    if (line) acts.push(srBtn(svg('check', 12) + ' 已在 LINE 回覆', () => srLineAnswered(r.id), 'pri'));
    if (!(r.kind === 'decision' && r.choice != null)) acts.push(srBtn(svg('clock', 12) + ' 收到，晚點處理', () => rqAck(r.id)));
    if (!r.deferReason) acts.push(srBtn('延後（寫理由，只能一次）', () => {
      S.sr.defer = S.sr.defer === r.id ? '' : r.id;
      render();
      setTimeout(() => root.querySelector('[data-sr-defer="' + CSS.escape(r.id) + '"]')?.focus(), 0);
    }));
    else acts.push(`<span class="sr-meta">已延後：${esc(r.deferReason)}</span>`);
  }
  if (r.from === DB.me && pending && !can) {
    const late = rqState(r) === 'late';
    if (line) acts.push(srBtn(svg('check', 12) + ' 已在 LINE 回覆', () => srLineAnswered(r.id)));
    acts.push(srBtn(late ? svg('dot', 10) + ' 追蹤回覆' : svg('bell', 12) + ' 輕推', () => rqNudge(r.id), late ? 'red' : ''));
    acts.push(`<span class="sr-meta">${r.to === '*' ? '' : r.seenAt ? '已讀' : '未讀'}${r.nudges.length ? ` · 已提醒 ${r.nudges.length} 次` : ''}</span>`);
  }
  if (rqCanUndoReply(r)) acts.push(srBtn(svg('undo', 12) + ' 撤回', () => srUndo(r.id)));
  if (rqInvolves(r) || can) acts.push(srBtn(svg('check', 12) + ' 結案', () => rqResolve(r.id)));
  const defer =
    S.sr.defer === r.id
      ? `<div class="sr-defer"><input type="text" class="om-in" maxlength="200" data-sr-defer="${esc(r.id)}" placeholder="延後的理由（只能延一次，逾期紀錄保留）" aria-label="延後理由" value="${esc(rqDeferDrafts.get(r.id) || '')}" ${bind(
          'keydown',
          (event, element) => {
            if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            srDeferDo(r.id);
          }
        )}>${srBtn('延後', () => srDeferDo(r.id), 'pri')}${srBtn('取消', () => {
          S.sr.defer = '';
          render();
        })}</div>`
      : '';
  return `<div class="sr-acts">${acts.join('')}<span class="ssot-fsp"></span><span class="sr-meta">${can && pending ? '回覆後計時停止、紅色提醒解除' : ''}</span></div>${defer}`;
}
function srOrigin(r) {
  if (srLine(r)) {
    const o = r.origin;
    if (srQuoteHidden(r)) return `<div class="sr-quote dim">${svg('lock', 12)} 原話只給當事人與負責人；這一列顯示的是摘要：${esc(r.text)}</div>`;
    const ctx = (o.context && o.context.length ? o.context : [{ who: o.speaker, text: o.quote, at: o.at, hit: true }])
      .map(m => `<div class="sr-bub${m.hit ? ' hit' : ''}">${srAvatar(sgMemberOf(m.who), m.who)}<span class="sr-bub-x">${esc(m.text)}</span><em>${esc(String(m.at || '').slice(5).replace('-', '/'))}</em></div>`)
      .join('');
    return `<div class="sr-ctx">${ctx}</div>`;
  }
  return `<div class="sr-quote">${esc(rqText(r))}</div>`;
}
function srReqX(r) {
  if (r.kind === 'discuss') return srDiscussX(r);
  const src = srSource(r);
  const jump = srLine(r) ? '' : `<button type="button" class="sr-link" ${bind('click', () => rqJump(r.id))}>跳到那一行</button>`;
  const canReply = !r.resolvedAt && (rqInvolves(r) || rqCanAnswer(r) || srAsker(r) === DB.me);
  return `<div class="sr-x" data-sr-x="${esc(r.id)}">
    <div class="sr-xh"><span class="sr-lbl">原話</span><span class="sr-meta">${esc(srAskerName(r))} · ${esc(srStamp(r.sentAt))} · ${esc(src.label)}</span><span class="ssot-fsp"></span>${jump}</div>
    ${srOrigin(r)}
    ${rqDecided(r) ? rqRecord(r) : ''}
    ${srTimeline(r)}
    ${rqMsgs(r)}
    ${r.kind === 'decision' && rqCanAnswer(r) && r.choice == null && !r.resolvedAt ? `<div class="sr-opts">${r.options.map((o, i) => srBtn(esc(o), () => rqChoose(r.id, i), 'sr-opt')).join('')}</div>` : ''}
    ${canReply && r.kind !== 'promise' ? srCompose(r) : ''}
    ${srReqActs(r)}
  </div>`;
}
function srDiscussX(r) {
  const src = srSource(r);
  const line = srLine(r);
  const msgs = srReplies(r)
    .map(
      m => `<div class="sr-bub${m.note ? ' note' : ''}">${srAvatar(m.w, person(m.w))}<span class="sr-bub-x">${esc(m.x || (m.choice != null ? '選了：' + m.choice : ''))}${sgLineOriginHtml(m)}</span><em>${esc(m.ts ? String(m.ts).slice(0, 5) : '')}${m.note ? ' · 站內備註' : ''}</em></div>`
    )
    .join('');
  const head = `<div class="sr-xh"><span class="sr-meta">${esc(src.label)} · ${srReplies(r).length + 1} 則</span><span class="ssot-fsp"></span>${
    line ? '<span class="sr-meta">要回群組請在 LINE App 回</span>' : `<button type="button" class="sr-link" ${bind('click', () => rqJump(r.id))}>跳到那一行</button>`
  }</div>`;
  const first = line ? srOrigin(r) : `<div class="sr-bub">${srAvatar(r.from, person(r.from))}<span class="sr-bub-x">${esc(rqText(r))}</span><em>${esc(srStamp(r.sentAt))}</em></div>`;
  const mine = r.from === DB.me;
  const c = r.conclusion;
  let right;
  if (c) {
    right = `<div class="sr-concl"><div class="sr-xh"><span class="sr-lbl">結論</span><span class="ssot-tag ok">決策紀錄</span></div>
      <div class="sr-concl-x">${esc(c.text)}</div>${c.next ? `<div class="sr-meta">下一步：${esc(c.next)}</div>` : ''}
      <div class="sr-meta">${esc(person(c.by))} 確認 · ${esc(srStamp(c.at))}</div></div>`;
  } else {
    // S-02-b（第 18 輪）：發起人可以請 AI 整理「目前結論＋下一步」草稿，帶進下面的框；按「確認結論並結案」才寫入（Owner #2）。
    const aiHead = typeof awDiscHead === 'function' ? awDiscHead(r) : '';
    const draft = S.sr.concl[r.id] || '';
    right = `<div class="sr-concl"><div class="sr-xh"><span class="sr-lbl">目前結論</span>${aiHead}</div>
      ${
        mine
          ? `<textarea class="sr-ta sr-concl-in" rows="2" data-sr-concl="${esc(r.id)}" placeholder="寫下結論（例如：Lily 週五前整理測試資料）" aria-label="結論" ${bind('input', (event, element) => {
              S.sr.concl[r.id] = element.value;
            })}>${esc(draft)}</textarea>
             ${srNextList(r)}
             <div class="sr-acts">${srBtn(svg('check', 12) + ' 確認結論並結案', () => srConclude(r.id), 'pri')}</div>`
          : `<div class="sr-meta">由發起人 ${esc(person(r.from))} 確認結論後結案</div>`
      }</div>`;
  }
  return `<div class="sr-x sr-x2" data-sr-x="${esc(r.id)}"><div class="sr-x2l">${head}<div class="sr-thread">${first}${msgs}</div>${r.resolvedAt ? '' : srCompose(r, line ? {} : { placeholder: '接話…' })}</div><div class="sr-x2r">${right}</div></div>`;
}
/** 下一步：逐人逐日一列（S-02-b）；每一列可以各自建成任務。舊的單行字串視為第一列。 */
function srNextOf(id) {
  const v = S.sr.next[id];
  if (Array.isArray(v)) return v;
  const list = [{ who: DB.me, x: typeof v === 'string' ? v : '', due: '' }];
  S.sr.next[id] = list;
  return list;
}
function srNextText(id) {
  return srNextOf(id)
    .filter(s => String(s.x || '').trim())
    .map(s => `${person(s.who)} ${String(s.x).trim()}${s.due ? ' · ' + srMd(s.due) : ''}`)
    .join('；');
}
function srNextList(r) {
  const list = srNextOf(r.id);
  const people = Object.keys(DB.people || {});
  const rows = list
    .map(
      (s, i) => `<div class="sr-next" data-sr-next-row="${i}"><select class="om-in sr-next-who" aria-label="誰" ${bind('change', (event, element) => {
        s.who = element.value;
      })}>${people.map(k => `<option value="${esc(k)}" ${k === s.who ? 'selected' : ''}>${esc(person(k))}</option>`).join('')}</select><input type="text" class="om-in sr-next-in" maxlength="200" data-sr-next="${esc(r.id)}" placeholder="下一步（選填，可建成任務）" aria-label="下一步" value="${esc(s.x || '')}" ${bind('input', (event, element) => {
        s.x = element.value;
      })}><input type="date" class="om-in sr-next-due" aria-label="期限" value="${esc(s.due || '')}" ${bind('change', (event, element) => {
        s.due = element.value;
      })}>${srBtn('建成任務', () => srNextTask(r.id, i))}</div>`
    )
    .join('');
  return `<div class="sr-nexts"><span class="sr-lbl">下一步</span>${rows}<button type="button" class="sr-link" data-sr-next-add ${bind('click', event => {
    event.stopPropagation();
    list.push({ who: DB.me, x: '', due: '' });
    render();
  })}>${svg('plus', 11)} 加一步</button></div>`;
}
/** Owner #2：發起人按「確認結論並結案」才寫入；AI 摘要只是草稿。伺服器同一條（applyRequest）。 */
function srConclude(id) {
  const r = rqFind(id);
  if (!r || r.kind !== 'discuss') return;
  if (r.from !== DB.me) return deny();
  const el = root.querySelector('[data-sr-concl="' + CSS.escape(id) + '"]');
  const text = String((el && el.value) || S.sr.concl[id] || '').trim();
  if (!text) return toast('先寫下結論，才能結案');
  const next = srNextText(id).slice(0, 500);
  commit('update', '討論結案', rqText(r), () => {
    const now = Date.now();
    r.conclusion = { text, by: DB.me, at: now, ...(next ? { next } : {}) };
    r.resolvedAt = now;
    return ['結論寫進決策紀錄，討論結案'];
  });
  delete S.sr.concl[id];
  delete S.sr.next[id];
  if (typeof awDiscApplied === 'function') awDiscApplied(id);
}
function srNextTask(id, i = 0) {
  const r = rqFind(id);
  if (!r) return;
  const step = srNextOf(id)[i] || { who: DB.me, x: '', due: '' };
  const title = String(step.x || (i === 0 ? S.sr.concl[id] : '') || '').trim();
  if (!title) return toast('先寫下下一步');
  // 安全線 H2 畫面複驗：只掛到可以整理的專案（只能檢視的不算）
  const pid = [r.projectId, ...(isOwner() ? DB.projects.map(p => p.id) : myProjects())].find(x => x && P(x) && (isOwner() || typeof pmCanLinkTo !== 'function' || pmCanLinkTo(P(x))));
  if (!pid) return toast('還沒有可以掛的專案，先到專案頁建立');
  const tid = nid('ISS');
  commit('create', '任務', title, () => {
    DB.issues.unshift({ id: tid, t: title.slice(0, 120), p: pid, owner: DB.people[step.who] ? step.who : DB.me, size: 'M', pri: 3, st: 'Todo', created: TODAY, started: '', done: '', blocker: '', exp: '', ev: 0, rel: [], cf: {}, sub: [], due: /^\d{4}-\d{2}-\d{2}$/.test(step.due || '') ? step.due : '', kind: 'TODO', msId: '', reviewer: '', reviewResult: '', reviewNote: '', reviewedAt: 0 });
    DB.objectComments.push({ parent: tid, w: DB.me, x: `來自持續討論「${rqText(r)}」`, ts: nowts() });
    return [`建成任務：<b>${esc(title.slice(0, 40))}</b>（${esc(P(pid).t)}）`];
  });
}

/* ------------------------------------------------------------------ */
/* S-03 LINE 判讀待確認                                                 */
/* ------------------------------------------------------------------ */
function srCandForm(c) {
  if (!S.sr.cf[c.id]) {
    const what = c.kind === 'question' ? 'ask' : c.kind === 'commitment' ? 'promise' : 'deliverable';
    const who = c.speaker.replace(/(會計師|律師|代書|老師|先生|小姐)$/, '') || c.speaker;
    S.sr.cf[c.id] = {
      what,
      to: what === 'promise' ? sgMemberOf(c.speaker) || DB.me : '*',
      type: 'once',
      proj: c.proj || '',
      // 摘要：其他人看到的那一句（Owner #4）。預設不照抄原話。
      sum: what === 'promise' ? `${c.speaker} 在 LINE〈${c.group}〉答應的事${c.due ? ' · ' + srMd(c.due) + ' 前' : ''}` : `${who} 在 LINE〈${c.group}〉的提問`
    };
  }
  return S.sr.cf[c.id];
}
function srSeg(label, key, c, opts) {
  const f = srCandForm(c);
  return `<div class="sr-fld"><span class="sr-lbl">${esc(label)}</span><span class="ssot-seg sr-seg">${opts
    .map(
      ([v, t]) => `<button type="button" class="${f[key] === v ? 'on' : ''}" aria-pressed="${f[key] === v}" ${bind('click', event => {
        event.stopPropagation();
        f[key] = v;
        render();
      })}>${esc(t)}</button>`
    )
    .join('')}</span></div>`;
}
function srCandX(c) {
  const f = srCandForm(c);
  const people = Object.keys(DB.people || {});
  const ctx = (c.context && c.context.length ? c.context : [{ who: c.speaker, text: c.quote, at: c.at, hit: true }])
    .map(m => `<div class="sr-bub${m.hit ? ' hit' : ''}">${srAvatar(sgMemberOf(m.who), m.who)}<span class="sr-bub-x">${esc(m.text)}</span><em>${esc(String(m.at || '').slice(5).replace('-', '/'))}</em></div>`)
    .join('');
  const primary =
    f.what === 'none'
      ? srBtn('忽略（不是請求）', () => srCandIgnore(c.id, '不是請求'), 'pri')
      : f.what === 'deliverable'
        ? srBtn(svg('check', 12) + ' 建成任務', () => srCandTask(c.id), 'pri')
        : srBtn(svg('check', 12) + ' 納入追蹤', () => srAdopt(c.id), 'pri');
  const merge = S.sr.merge === c.id ? srMergeForm(c) : '';
  return `<div class="sr-x sr-x2" data-sr-cand="${esc(c.id)}">
    <div class="sr-x2l"><div class="sr-xh"><span class="sr-lbl">LINE 原話（前後各一則）</span><span class="ssot-fsp"></span><span class="sr-meta">${esc(c.group)}</span></div>
      <div class="sr-ctx">${ctx}</div>${c.hint ? `<div class="sr-meta">（${esc(c.hint)}）</div>` : ''}
      <div class="sr-meta sr-after">納入後：出現在「等回覆」、開始 24 小時計時；原話附在這一列，只給當事人與負責人看，其他人看摘要。</div></div>
    <div class="sr-x2r">
      <div class="sr-xh"><span class="sr-lbl">這是什麼</span><span class="ssot-fsp"></span><span class="sr-rule" title="${esc(c.hint || '')}">規則判讀 · 信心${c.conf === 'high' ? '高' : '中'} · 只在本機判讀</span></div>
      ${srSeg('', 'what', c, SR_CAND_WHAT)}
      ${f.what === 'ask' || f.what === 'promise' ? srSeg(f.what === 'promise' ? '誰答應的' : '向誰', 'to', c, [...(f.what === 'ask' ? [['*', '公司']] : []), ...people.map(k => [k, person(k)])]) : ''}
      ${f.what === 'ask' ? srSeg('類型', 'type', c, [['once', '一次性回答'], ['discuss', '持續討論']]) : ''}
      <div class="sr-fld"><span class="sr-lbl">歸到專案</span><select class="om-in sr-sel" aria-label="歸到專案" ${bind('change', (event, element) => {
        f.proj = element.value;
      })}><option value="">不歸專案</option>${(DB.projects || []).map(p => `<option value="${esc(p.id)}" ${p.id === f.proj ? 'selected' : ''}>${esc(p.t)}</option>`).join('')}</select></div>
      ${
        f.what === 'ask' || f.what === 'promise'
          ? `<div class="sr-fld"><span class="sr-lbl">摘要（其他人看到的）</span><input type="text" class="om-in sr-sum-in" maxlength="120" aria-label="摘要" value="${esc(f.sum)}" ${bind('input', (event, element) => {
              f.sum = element.value;
            })}></div>`
          : ''
      }
      <div class="sr-acts">${primary}${f.what === 'ask' || f.what === 'promise' ? srBtn('建成任務', () => srCandTask(c.id)) : ''}${srBtn('併入既有', () => {
        S.sr.merge = S.sr.merge === c.id ? '' : c.id;
        render();
      })}<button type="button" class="btn sm" data-sr-ignore="${esc(c.id)}" ${bind('click', (event, element) => {
        event.stopPropagation();
        srIgnorePop(element, c.id);
      })}>忽略…</button>${srBtn('稍後', () => srCandLater(c.id))}</div>
      ${merge}
      ${SG.open && SG.open.id === c.id && SG.open.mode === 'adopt' ? sgCandForm(c) : ''}
    </div></div>`;
}
function srIgnorePop(anchor, id) {
  ssotStatusPop(anchor, { title: '為什麼忽略', options: SG_IGNORE.map(v => ({ v, label: v })), onPick: v => srCandIgnore(id, v) });
}
/** 處理完一則：自動展開同一張表的下一則待確認（S-03 ④）。 */
function srNextCand(prev) {
  const list = srFilter(srAllRows()).filter(x => x.kind === 'cand');
  const next = list.find(x => x.id !== prev);
  S.sr.open = next ? next.key : '';
  S.sr.sel = next ? next.key : S.sr.sel;
  S.sr.merge = '';
  render();
}
function srCandIgnore(id, reason) {
  sgIgnore(id, reason);
  srNextCand(id);
}
function srCandLater(id) {
  sgLater(id);
  srNextCand(id);
}
/** 納入追蹤：變成正式詢問（或承諾），走 commit()；原話與前後文存在那一列的 origin（只在建立時寫一次）。 */
function srAdopt(id) {
  const c = sgCand(id);
  if (!c) return;
  const f = srCandForm(c);
  if (f.what === 'none') return srCandIgnore(id, '不是請求');
  if (f.what === 'deliverable') return srCandTask(id);
  const sum = String(f.sum || '').trim();
  if (!sum) return toast('寫一句摘要：沒有參與的人看到的是這一句，不是原話');
  const now = Date.now();
  const rid = nid('REQ');
  const speakerKey = f.what === 'promise' ? f.to || DB.me : sgMemberOf(c.speaker);
  const origin = {
    kind: 'line',
    group: c.group,
    speaker: c.speaker,
    speakerKey,
    toName: f.what === 'promise' ? srPrevOther(c) : '',
    quote: c.quote,
    at: c.at,
    context: c.context || [],
    conf: c.conf,
    hint: c.hint
  };
  const base = { id: rid, from: DB.me, day: TODAY, blockId: '', text: sum, options: [], via: 'line', sentAt: now, replies: [], nudges: [], pinged: {}, origin, ...(f.proj ? { projectId: f.proj } : {}) };
  const req =
    f.what === 'promise'
      ? { ...base, to: speakerKey === DB.me ? '' : speakerKey, kind: 'promise', ...(c.due ? { due: c.due } : {}) }
      : { ...base, to: f.to || '*', kind: f.type === 'discuss' ? 'discuss' : 'ask' };
  commit('create', f.what === 'promise' ? '承諾' : req.kind === 'discuss' ? '持續討論' : '請求', sum, () => {
    DB.requests.push(req);
    sgClose(c, 'adopted', { target: rid, proj: f.proj || c.proj });
    return [
      f.what === 'promise' ? '納入追蹤：出現在「等回覆」，看的是期限' : req.kind === 'discuss' ? '納入追蹤：持續討論，不計時' : '納入追蹤：開始 24 小時計時',
      '原話只給當事人與負責人，其他人看摘要'
    ];
  });
  delete S.sr.cf[id];
  srNextCand(id);
}
/** 建成任務：打開現行的採納表單（任務名稱、專案、負責人、期限），在展開區裡填完按「確定採納」。 */
function srCandTask(id) {
  const c = sgCand(id);
  if (!c) return;
  const f = srCandForm(c);
  if (SG.open && SG.open.id === id && SG.open.mode === 'adopt') {
    SG.open = null;
    return render();
  }
  SG.open = null;
  sgAct(id, 'adopt');
  // 任務留言只寫摘要（Owner #4）：表單裡寫過的摘要一起帶過去。
  if (SG.open) SG.open.sum = String(f.sum || '').trim();
  // 任務標題預設用摘要（Owner #4：其他人看摘要）；沒寫摘要就用 sgAct 那句不含原話的預設。
  if (SG.open && SG.open.sum) SG.open.title = SG.open.sum;
  if (SG.open && f.proj) {
    SG.open.proj = f.proj;
    render();
  }
}
/* 採納成功之後接著展開下一則（S-03 ④）。 */
const srBaseAdoptDo = sgAdoptDo;
sgAdoptDo = function () {
  const id = SG.open && SG.open.id;
  srBaseAdoptDo();
  const c = id && sgCand(id);
  if (c && c.st === 'adopted' && S.wb === 'signal') srNextCand(id);
};
function srMergeForm(c) {
  const f = srCandForm(c);
  const reqs = (DB.requests || []).filter(r => srVisible(r) && !r.resolvedAt);
  const tasks = DB.issues.filter(i => (!f.proj || i.p === f.proj) && i.st !== 'Done').slice(0, 40);
  return `<div class="sr-merge"><select class="om-in sr-sel" data-sr-merge="${esc(c.id)}" aria-label="併入哪一筆">
      <option value="">選一筆既有的詢問或任務</option>
      ${reqs.length ? `<optgroup label="詢問">${reqs.map(r => `<option value="r:${esc(r.id)}">${esc(rqText(r).slice(0, 40))}</option>`).join('')}</optgroup>` : ''}
      ${tasks.length ? `<optgroup label="任務">${tasks.map(i => `<option value="i:${esc(i.id)}">${esc(i.t)}</option>`).join('')}</optgroup>` : ''}
    </select>${srBtn(svg('check', 12) + ' 併入', () => srMergeDo(c.id), 'pri')}<span class="sr-meta">掛在那一筆的留言或備註上，不另外產生一筆；任務留言只寫摘要，原話只給當事人與負責人</span></div>`;
}
function srMergeDo(id) {
  const c = sgCand(id);
  const sel = root.querySelector('[data-sr-merge="' + CSS.escape(id) + '"]');
  const v = sel ? sel.value : '';
  if (!c || !v) return toast('選一筆既有的詢問或任務');
  if (v.startsWith('i:')) {
    const it = DB.issues.find(i => i.id === v.slice(2));
    if (!it) return toast('選一件既有的任務');
    SG.open = { id, mode: 'merge', proj: it.p, target: it.id, sum: srCandForm(c).sum || '' };
    sgMergeDo();
    return srNextCand(id);
  }
  const r = rqFind(v.slice(2));
  if (!r) return toast('這筆詢問已經不在了');
  // Owner #4：不論向公司或私人詢問，備註本文只寫來源與摘要；原話另存在 lineOrigin（和建成任務同一套），
  // 伺服器只給寫的人、說話的成員與負責人（redactRequestOrigins）。
  const ln = sgLineNote(c, r.id, srCandForm(c).sum);
  commit('update', '站內備註', rqText(r), () => {
    r.replies.push({ w: DB.me, x: ln.x, note: true, at: Date.now(), ts: nowts(), lineOrigin: ln.lineOrigin });
    sgClose(c, 'merged', { target: r.id });
    return ['已併入這一筆的備註：本文只寫摘要，原話只給當事人與負責人'];
  });
  srNextCand(id);
}

/* 待確認組標題：點一下展開其餘、再點一下收起（S-01 after「顯示 1 則，點標題展開」）。 */
listen('click', e => {
  if (S.wb !== 'signal' || S.sr.node !== 'rq') return;
  const g = e.target && e.target.closest ? e.target.closest('[data-ssot-tbl="srMaster"] tr.ssot-g') : null;
  if (!g || !/AI 從 LINE 找到/.test(g.textContent || '')) return;
  S.sr.candAll = !S.sr.candAll;
  render();
});

/* 鍵盤：Y 納入、X 忽略（待確認展開時）；R 把游標放進回覆框（請求展開時）。輸入中不攔。 */
listen('keydown', e => {
  if (S.wb !== 'signal' || S.tab !== 0 || S.sr.node !== 'rq') return;
  const tag = (e.target && e.target.tagName) || '';
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (e.target && e.target.isContentEditable)) return;
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
  const open = S.sr.open || '';
  const k = e.key.toLowerCase();
  if (open.startsWith('c:') && (k === 'y' || k === 'x')) {
    e.preventDefault();
    e.stopPropagation();
    const id = open.slice(2);
    if (k === 'y') srAdopt(id);
    else {
      const btn = root.querySelector('[data-sr-ignore="' + CSS.escape(id) + '"]');
      if (btn) srIgnorePop(btn, id);
    }
    return;
  }
  if (open.startsWith('r:') && k === 'r') {
    const el = root.querySelector('[data-sr-input="' + CSS.escape(open.slice(2)) + '"]');
    if (el) {
      e.preventDefault();
      el.focus();
    }
  }
});

/* ------------------------------------------------------------------ */
/* 左樹其他節點（第 16、17 輪再整理；這一輪把現行功能留在這裡）           */
/* ------------------------------------------------------------------ */
function srHead(title, sub) {
  return `<div class="om-head"><div><div class="ssot-cap">訊號</div><h3 class="om-title">${esc(title)}</h3>${sub ? `<div class="sr-sum">${esc(sub)}</div>` : ''}</div></div>`;
}
/** 回覆規則推算出來的提醒（16 小時、逾期後每 4 小時）。日誌／LINE 叫 AI 設的提醒在 S-04 接上。 */
function srReminders() {
  const now = Date.now();
  return (DB.requests || [])
    .filter(r => rqPending(r) && rqInvolves(r))
    .map(r => {
      const h = rqAge(r, now);
      const t16 = r.sentAt + WARN_HOURS * HOUR;
      const next = h < WARN_HOURS ? t16 : h < REPLY_HOURS ? r.sentAt + REPLY_HOURS * HOUR : r.sentAt + (REPLY_HOURS + (Math.floor((h - REPLY_HOURS) / REPING_HOURS) + 1) * REPING_HOURS) * HOUR;
      return { r, next, who: r.to === DB.me ? '我' : rqName(r.to), what: h < WARN_HOURS ? '16 小時提醒' : h < REPLY_HOURS ? '逾期提醒' : '每 4 小時再提醒' };
    })
    .sort((a, b) => a.next - b.next);
}
/* 提醒、系統發現、通知、收工檢查、處理紀錄（S-04～S-08）在 signal-desk.source.js。 */

/* ------------------------------------------------------------------ */
/* 掛上訊號模組                                                         */
/* ------------------------------------------------------------------ */
const srBaseSignal = VIEWS.signal;
VIEWS.signal = tab => {
  if (space !== 'team') return srBaseSignal(tab);
  // 從分頁索引進來（舊連結、nav('signal', i)）：節點跟著分頁走。
  if (SR_NODE_TAB[S.sr.node] !== tab) S.sr.node = tab === 1 ? 'import' : tab === 2 ? 'handled' : tab === 3 ? 'myline' : 'rq';
  if (tab === 0 || tab === 3) sgLineEnsure();
  const rows = srAllRows();
  const n = S.sr.node;
  const body =
    n === 'import'
      ? srHead('匯入 LINE 對話', '貼上或選檔；只在這個分頁判讀，不上傳、不保存') + sgAnalysis()
      : n === 'handled'
        ? sdHandledView()
        : n === 'myline'
          ? srHead('我的 LINE 與推播') + sgSources('mine')
          : n === 'official'
            ? srHead('LINE 官方帳號') + sgSources('official')
            : n === 'remind'
              ? sdRemindView()
              : n === 'find'
                ? sdFindView()
                : n === 'notify'
                  ? sdNotifyView()
                  : n === 'close'
                    ? sdCloseView()
                    : srMaster();
  return `<div class="op-shell sr-shell">${srTree(rows)}<div class="op-main">${body}</div></div>`;
};

/* 訊號頁的入口全在左樹：分頁列收起來，標題後面接目前的節點（S-01 的麵包屑）。 */
const srBaseEnhance = enhanceView;
enhanceView = function () {
  srBaseEnhance();
  const tabs = $('#tabs');
  const on = S.wb === 'signal' && space === 'team';
  if (tabs) tabs.classList.toggle('sr-hide', on);
};

/* ⌘K：回覆追蹤 → 詢問與回覆；另外加「LINE 待確認」。 */
const srBaseCmdk = buildCmdk;
buildCmdk = () => {
  const items = srBaseCmdk().map(i => (i.g === '訊號' && i.t === '回覆追蹤' ? { ...i, t: '詢問與回覆', s: '我提的、問我的、逾期、待確認', run: () => srGo('rq', { chip: 'all' }) } : i));
  if (space !== 'team') return items;
  return [...items, { g: '訊號', t: 'LINE 待確認', s: 'AI 從 LINE 群找到、還沒確認的', h: 'LINE 待確認', ic: 'goto', run: srOpenCands }];
};
