/* ==================================================================
   日誌 J-01～J-08 對照 after 圖修正（新版介面第 27 輪 · PLN-077 §5.1 #39～#43）

   Owner 2026-12-06：「正式站和 after 圖差很多」。這一輪把稽核清單（fidelity/J.json）裡
   J-01～J-08 的結構與元素差異收掉：
   ① 畫布物件一律一行膠囊：型別（中文）＋名稱＋參考碼與狀態／金額；不再是整列外框長條。
      文件物件（Standup…）預設收成一行膠囊「4 段 · 展開」；同事欄的文件物件只有膠囊。
   ② 同事欄的請求只有行尾膠囊；點那一行才在那行下方展開回覆框（#40：並排時回覆框長在
      對方那一行下）。專注模式看不到對方欄，才在我畫布底部放一張紫色卡。
   ③ 回覆框白底：主按鈕「回覆並結案」、次要「只回覆」、文字鈕「收到，晚點處理」；@ 在輸入框右側。
      決策卡：淡紫「決策卡」膠囊，A／B 是淡藍膠囊。請求行不再整列上色。
   ④ 「回覆」分頁平列：逾期列「跳到那一行／延後（寫理由）」、待我回覆只靠點列、等對方「輕推」、
      今日議題一行灰字「L1 輕量 · 收工前檢查」＋「完成／升格成議題」。
   ⑤ # 選單（#39）：成員也看得到「交易」；成員召喚交易＝送一筆「待確認」的收件，負責人在
      金流歸帳（核准）之後才入帳。那一行是一顆「交易 · 待確認」膠囊。@ 選單最後一項是人
      （只通知、不計時）；?@ 選單「持續討論」「向公司」排在最後（#43）。
   ⑥ 檢查器：不放觸發字說明卡（#41）；新建表單頂端「新建 · 從 9/12 L12 召喚」；工作檢查器
      「推進到 Review＋前往專案」，編輯與刪除收進「⋯」；檔案與連結開在右側檢查器。
   ================================================================== */

I.moreH ??= '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>';
I.camera ??= '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>';
I.fileLc ??= '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>';

const JF = {
  /** 「⋯ 更多」選單開在哪一個檢查器上 */
  more: '',
  /** 檔案檢查器改名中 */
  renaming: ''
};

/* ------------------------------------------------------------------ */
/* ① 畫布物件膠囊                                                       */
/* ------------------------------------------------------------------ */
const JF_TY = {
  issue: ['工作', 'c-p'], txn: ['交易', 'c-w'], intake: ['交易', 'c-w'], project: ['專案', 'c-i'],
  decision: ['決策', 'c-o'], event: ['時間線事件', 'c-t'], link: ['連結', 'c-n']
};
/* 今天誕生的物件也用中文型別（交易，不是金流） */
if (typeof JC_TYPES !== 'undefined') { JC_TYPES.txn = ['交易', 'c-w']; JC_TYPES.event = ['時間線事件', 'c-t']; JC_TYPES.intake = ['交易', 'c-w']; }

/** 膠囊只畫在團隊日誌（自己的畫布、同事欄、文件段落、回顧）；hover 摘要卡（peek-）照舊整張卡。 */
function jfCapOn(b) {
  return !!b && !String(b.id || '').startsWith('peek-') && S.wb === 'journal' && space === 'team';
}
function jfProjShort(pid) {
  const p = P(pid);
  return p ? String(p.t || pid).split('·')[0].trim() : String(pid || '');
}
function jfTxnHome(t) { return String(t.p || '').startsWith('PRJ') ? jfProjShort(t.p) : '公司層級'; }
function jfIntakeOf(id) { return (DB.intake || []).find(x => x.id === id) || null; }
function jfIntakeState(x) { return x.st === 'posted' ? '已入帳' : x.st === 'discarded' ? '已退回' : '待確認'; }
function jfCap(ty, chip, name, meta, click, extra = '', rename = '') {
  return `<div class="eb-obj jf-cap" data-jf-cap="${esc(ty)}" ${click ? bind('click', click) : ''}><span class="chip ${chip[1]}">${esc(chip[0])}</span><span class="jf-cap-t" ${rename}>${esc(name)}</span>${meta ? `<span class="jf-cap-m">${meta}</span>` : ''}${extra}</div>`;
}
const jfBaseObjHtml = objHtml;
objHtml = function (b) {
  const o = (b && b.obj) || {};
  if (!jfCapOn(b) || o.ty === 'doc_object' || o.ty === 'doc') return jfBaseObjHtml(b);
  if (o.ty === 'issue') {
    const i = ISS(o.rid);
    if (!i) return jfBaseObjHtml(b);
    return jfCap('issue', JF_TY.issue, i.t, `${esc(i.id)} · ${esc(i.st)}`, () => openDrawer('issue', i.id));
  }
  if (o.ty === 'txn') {
    // 成員看不到的交易：照舊畫鎖頭佔位（journal-shell），不在膠囊上露出任何欄位。
    if (typeof jsTxnHidden === 'function' && jsTxnHidden(o.rid)) return jfBaseObjHtml(b);
    const t = TX(o.rid);
    if (!t) return jfBaseObjHtml(b);
    return jfCap('txn', JF_TY.txn, t.t, `${esc(nt(t.amt))} · ${esc(jfTxnHome(t))}`, () => openDrawer('txn', t.id));
  }
  if (o.ty === 'intake') return jfIntakeCap(o.rid);
  if (o.ty === 'project') {
    const p = P(o.rid);
    if (!p) return jfBaseObjHtml(b);
    return jfCap('project', JF_TY.project, jfProjShort(p.id), esc(p.id), () => { S.proj = p.id; nav('project', 0); });
  }
  if (o.ty === 'decision') {
    const d = DB.decisions.find(x => x.id === o.rid);
    if (!d) return jfBaseObjHtml(b);
    return jfCap('decision', JF_TY.decision, d.t, `${esc(d.id)} · ${esc(d.st)}`, () => openDrawer('decision', d.id));
  }
  if (o.ty === 'event') {
    const e = EVT(o.rid);
    if (!e) return jfBaseObjHtml(b);
    return jfCap('event', JF_TY.event, e.t, esc(e.d || ''), () => openDrawer('event', e.id));
  }
  if (o.ty === 'link' && typeof lkOf === 'function') {
    const l = lkOf(o.rid);
    if (!l) return jfBaseObjHtml(b);
    return jfCap('link', JF_TY.link, l.title, esc(lkHost(l.url)), () => openDrawer('link', l.id), '', typeof objRenAttr === 'function' ? objRenAttr('link', l.id) : '');
  }
  if (o.ty === 'asset' && typeof astOf === 'function') return jfAssetCap(b);
  return jfBaseObjHtml(b);
};
/** 檔案：已上傳＝「117 KB · 已上傳」；上傳中＝進度條；失敗＝「上傳失敗 · 重試」。預覽與播放在檢查器。 */
function jfAssetCap(b) {
  const a = astOf(b.obj.rid);
  if (!a) return jfBaseObjHtml(b);
  const chip = [AST_LABELS[a.kind] || '檔案', astMeta(a.kind).chip];
  const ren = typeof objRenAttr === 'function' ? objRenAttr('asset', a.id) : '';
  if (a.status === 'uploading') {
    return jfCap('asset', chip, a.name, `上傳中 <b data-ast-pct="${esc(a.id)}">${a.pct || 0}%</b>`, null,
      `<span class="jf-cap-bar" aria-hidden="true"><i data-ast-prog="${esc(a.id)}" style="width:${a.pct || 0}%"></i></span><button type="button" class="jf-cap-x" ${bind('click', event => { event.stopPropagation(); astCancel(a.id); })}>取消</button>`);
  }
  if (a.status === 'failed') {
    const retry = AST_FILES.has(a.id)
      ? `<button type="button" class="jf-cap-x" ${bind('click', event => { event.stopPropagation(); astRetry(a.id); })}>重試</button>`
      : `<button type="button" class="jf-cap-x" ${bind('click', event => { event.stopPropagation(); astPick('file', b.id); })}>重新選擇檔案</button>`;
    return jfCap('asset', chip, a.name, `<span class="jf-err">${esc(a.err || '上傳失敗')}</span>`, null,
      `${retry}<button type="button" class="jf-cap-x" ${bind('click', event => { event.stopPropagation(); astDrop(b.id); })}>移除</button>`);
  }
  return jfCap('asset', chip, a.name, `${esc(astSize(a.bytes))} · 已上傳`, () => objJump('asset', a.id), '', ren);
}
/** 成員從日誌召喚的交易（#39）：收件匣裡的一筆，負責人歸帳後才是帳本的交易。 */
function jfIntakeCap(id) {
  const x = jfIntakeOf(id);
  if (!x) return `<div class="eb-obj js-deny jf-cap" data-js-deny>${svg('lock', 12)}<span>交易 · 你沒有權限看這筆</span></div>`;
  const st = jfIntakeState(x);
  return jfCap('intake', JF_TY.intake, x.t, `${esc(x.amt == null ? '缺金額' : nt(x.amt))} · <span class="jf-st ${x.st === 'posted' ? 'ok' : 'wait'}">${esc(st)}</span>`, () => jfOpenIntake(x.id));
}
function jfOpenIntake(id) {
  const x = jfIntakeOf(id);
  if (!x) return;
  // 負責人：帳本上方的「待歸帳」就是核准入帳的地方；成員：收件匣看自己的單走到哪。
  if (typeof cfGo === 'function') return cfGo(isOwner() ? 'ledger' : 'inbox');
  nav('money', 0);
}

/* hover 摘要卡也認得「待確認的交易」 */
if (typeof JO_HOVER_TY !== 'undefined') JO_HOVER_TY.intake = 1;
const jfBaseHoverRows = joHoverRows;
joHoverRows = function (ty, rid) {
  if (ty !== 'intake') return jfBaseHoverRows.apply(this, arguments);
  const x = jfIntakeOf(rid);
  const r = (k, v) => `<div class="jd-pop-l"><span>${esc(k)}</span><span>${v}</span></div>`;
  if (!x) return '<div class="jd-pop-e">你沒有權限看這筆</div>';
  return r('金額', esc(x.amt == null ? '缺金額' : nt(x.amt))) + r('歸屬', esc(x.p && String(x.p).startsWith('PRJ') ? jfProjShort(x.p) : '公司層級')) + r('日期', esc(x.d || '—')) + r('狀態', `<span class="${x.st === 'posted' ? 'ok' : ''}">${esc(jfIntakeState(x))}</span>`);
};

/* ------------------------------------------------------------------ */
/* 示範資料：Lily 今天是一張 Standup 膠囊＋幾行（after J-01）             */
/* ------------------------------------------------------------------ */
(function jfDemo() {
  if (!demoInjectAllowed()) return;
  const lily = journals.team.lily && journals.team.lily[TODAY];
  if (!lily || !Array.isArray(lily.blocks) || !lily.blocks.some(b => b.id === 'lily-1' && b.t === 'h2')) return;
  const sd = {
    id: 'DOC-STANDUP-lily', type: 'standup', title: '', titleAuto: true, author: 'lily', day: TODAY, space: 'team', collapsed: true,
    createdAt: Date.now() - 4 * 3600e3, updatedAt: Date.now() - 3 * 60e3,
    secs: [
      { title: 'Yesterday', blocks: [{ id: 'lsd-y', t: 'p', ind: 0, text: '整理柏翰成效報告' }] },
      { title: 'Today', blocks: [{ id: 'lsd-t', t: 'p', ind: 0, text: '驗收資料準備下週交付' }] },
      { title: 'Blocker', blocks: [{ id: 'lsd-b', t: 'p', ind: 0, text: '' }] },
      { title: 'Need Decision', blocks: [{ id: 'lsd-n', t: 'p', ind: 0, text: '' }] }
    ]
  };
  DB.docObjects = DB.docObjects || [];
  if (!DB.docObjects.some(d => d.id === sd.id)) DB.docObjects.push(sd);
  lily.blocks = [
    { id: 'lily-sd', t: 'obj', ind: 0, text: '', obj: { ty: 'doc_object', rid: sd.id } },
    ...lily.blocks.filter(b => b.id !== 'lily-1' && b.id !== 'lily-2').map(b => ({ ...b, t: b.t === 'p' ? 'bullet' : b.t, ind: 0 }))
  ];
})();

/* ------------------------------------------------------------------ */
/* ② 同事欄的請求：點那一行才展開（#40）                                  */
/* ------------------------------------------------------------------ */
const jfBasePeerThread = joPeerThread;
joPeerThread = function (r, b) {
  // 收合：只留行尾膠囊。點一下那一行（或小提示的「回覆」）才在那一行下方長出回覆框。
  // 決策卡：A／B 直接點（after J-04 ③），不必先點那一行；一般請求點那一行才展開。
  if (r.kind === 'decision' && rqPending(r)) return jfDecisionBox(r, b);
  if (!rqOpenReply.has(r.id)) return '';
  return jfBasePeerThread.apply(this, arguments);
};
function jfDecisionBox(r, b) {
  const indent = `margin-left:${Math.min(5, b.ind || 0) * 24 + 28}px`;
  return `<div class="rq-wrap jo-ask jf-dec" data-rq-in="${r.id}" contenteditable="false" style="${indent}" ${bind('focusin', () => rqSeenId(r.id))}>
    <div class="jf-opts">${r.options.map((o, i) => `<button type="button" class="jf-opt rq-optbtn" data-jf-opt="${i}" ${bind('click', () => rqChoose(r.id, i))}>${esc(o)}</button>`).join('')}</div>
    ${r.firstReplyAt ? '' : `<button type="button" class="jd-link" data-jo-ack title="停止計時，議題仍待解決" ${bind('click', () => rqAck(r.id))}>收到，晚點處理（停止計時）</button>`}
  </div>`;
}
const jfBaseOpenLine = jcOpenLine;
jcOpenLine = function (author, id) {
  const b = (journals.team[author]?.[S.jday]?.blocks || []).find(x => x.id === id);
  const r = b && b.req && rqFind(b.req);
  if (!(r && typeof joInlineReq === 'function' && joInlineReq(r))) return jfBaseOpenLine.apply(this, arguments);
  // 對方問我的那一行：點一下在那一行下方展開回覆框（#40）；行內留言的輸入框讓位給回覆框（留言串照舊顯示）。
  rqSeenId(r.id);
  const opening = !rqOpenReply.has(r.id);
  if (opening) rqOpenReply.add(r.id); else rqOpenReply.delete(r.id);
  const out = jfBaseOpenLine.apply(this, arguments);
  if (opening) root.querySelector('[data-rq-input="' + r.id + '"], [data-rq-in="' + r.id + '"] .rq-optbtn')?.focus();
  return out;
};
/* 跳到某一行：那一行寫在自己的文件物件裡時，先把那張卡在日誌裡展開（文件物件預設是一行膠囊）。 */
const jfBaseRqJump = rqJump;
rqJump = function (id) {
  const r = rqFind(id), s = r && rqFindLine(r);
  if (s && s.doc && typeof DOC_OPEN !== 'undefined' && docWritable(s.doc)) DOC_OPEN.add(s.doc.id);
  return jfBaseRqJump.apply(this, arguments);
};
/* 專注模式（看不到對方欄）：我畫布底部的收到請求改成一張紫色卡（#40）。 */
const jfBaseIncoming = rqIncomingHtml;
rqIncomingHtml = function () {
  const html = jfBaseIncoming.apply(this, arguments);
  return html ? html.replace(/class="rq-in (late|ask)"/g, 'class="rq-in jf-in $1"') : html;
};

/* ------------------------------------------------------------------ */
/* ④ 「回覆」分頁：平列                                                  */
/* ------------------------------------------------------------------ */
joReqRow = function (r) {
  const mine = r.to === DB.me, late = rqState(r) === 'late';
  const s = rqFindLine(r), where = s.day ? jdMD(s.day) + ' ' + rqLine(r) : rqLine(r);
  const dir = mine ? `${esc(jcShort(r.from))} → 你` : `你 → ${esc(rqName(r.to))}`;
  const meta = [dir, esc(r.kind === 'decision' ? jcShort(r.from) + ' 的決策卡 · ' + where : where), late ? Math.floor(rqAge(r)) + ' 小時' : '', mine ? '' : (r.seenAt ? '已讀 ' + jdHM(r.seenAt) : '未讀')].filter(Boolean).join(' · ');
  const btn = (label, fn, attr) => `<button type="button" class="jf-act" ${attr || ''} ${bind('click', fn)}>${label}</button>`;
  const acts = [];
  if (mine && late) {
    acts.push(btn('跳到那一行回覆', () => rqJump(r.id, true), 'data-jo-rr-jump'));
    if (!r.deferReason) acts.push(btn('延後（寫理由）', () => { JO.defer = JO.defer === r.id ? '' : r.id; jdPaintSide(); setTimeout(() => root.querySelector(`[data-jo-defer-in="${r.id}"]`)?.focus(), 0); }, 'data-jo-rr-defer'));
  } else if (!mine) {
    acts.push(btn(late ? '追蹤' : '輕推', () => rqNudge(r.id), 'data-jo-rr-nudge'));
  }
  const defer = JO.defer === r.id ? `<div class="jo-defer"><input class="om-in" type="text" maxlength="200" data-jo-defer-in="${r.id}" placeholder="為什麼延後？（只能延一次）" value="${esc(rqDeferDrafts.get(r.id) || '')}"
      ${bind('input', (event, element) => rqDeferDrafts.set(r.id, element.value))}
      ${bind('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); joDefer(r.id); } if (event.key === 'Escape') { event.preventDefault(); JO.defer = ''; jdPaintSide(); } })}>
      <button type="button" class="btn sm pri" data-jo-defer-ok ${bind('click', () => joDefer(r.id))}>送出</button></div>` : '';
  return `<div class="rq-card jo-rr jf-rr ${late ? 'late' : rqState(r)}" data-jo-rr="${esc(r.id)}">
    <div class="jo-rr-h"><button type="button" class="jo-rr-t" title="${mine ? '捲到那一行並打開回覆框' : '捲到那一行'}" ${mine ? 'data-jo-rr-reply' : ''} ${bind('click', () => rqJump(r.id, mine))}>${esc(rqText(r))}</button>${joCap(r)}</div>
    <div class="jo-rr-m">${meta}</div>
    ${acts.length ? `<div class="jo-rr-a">${acts.join('')}</div>` : ''}${defer}</div>`;
};

/* 今日議題（L1）：一行灰字「L1 輕量 · 收工前檢查」＋完成／升格成議題；掛到專案（P-07）收成灰字小控制項 */
agL1Card = function (t) {
  const link = typeof pmLinkField === 'function' ? pmLinkField('today', t.id, { compact: true }) : '';
  return `<div class="rq-card today jf-l1" data-jf-l1="${esc(t.id)}"><div class="rq-card-t">${esc(rqTodayText(t))}</div>
    <div class="jo-rr-m">L1 輕量 · 收工前檢查${t.deferred ? ' · 從昨天帶來' : ''}${link ? ` · ${link}` : ''}</div>
    <div class="jo-rr-a"><button type="button" class="jf-act" onclick="rqCompleteToday('${t.id}')">完成</button><button type="button" class="jf-act" onclick="agPromote('${t.id}')">升格成議題</button></div></div>`;
};
/* 回覆分頁最底一行：淡色文字連結 */
const jfBaseSideBody = rqSideBody;
rqSideBody = function () {
  return jfBaseSideBody.apply(this, arguments).replace(/(<button class="rq-more"[^>]*>)完整清單在訊號頁 <svg[\s\S]*?<\/svg>(<\/button>)/, '$1在訊號看全部$2');
};

/* 我問對方、還沒回的那一行：畫布只留行尾膠囊（輕推、已讀、結案在「回覆」分頁，after J-01）。 */
function jfCutDiv(html, at) {
  const re = /<\/?div\b[^>]*>/g;
  re.lastIndex = at;
  let depth = 0, m;
  while ((m = re.exec(html))) {
    if (m[0][1] === '/') { depth--; if (depth === 0) return html.slice(0, at) + html.slice(m.index + m[0].length); }
    else depth++;
  }
  return html;
}
const jfBaseEb = ebHtml;
ebHtml = function (b) {
  let html = jfBaseEb.apply(this, arguments);
  const r = b && b.req && space === 'team' && S.wb === 'journal' ? rqFind(b.req) : null;
  if (!r || r.from !== DB.me || r.replies.length || rqOpenReply.has(r.id) || r.resolvedAt || !rqPending(r)) return html;
  const at = html.search(/<div class="rq-wrap" contenteditable="false" style="[^"]*"><div class="rq-thread /);
  return at >= 0 ? jfCutDiv(html, at) : html;
};

/* ------------------------------------------------------------------ */
/* ⑤ # 選單：成員召喚交易＝送一筆待確認（#39）；@ 加人；?@ 排序（#43）     */
/* ------------------------------------------------------------------ */
const JF_MEMBER_TXN = '成員：送出後是「待確認」，負責人在金流核准後才入帳；歸屬只列你參與的專案';
const jfBaseSummonHits = summonHits;
summonHits = function (q) {
  const out = jfBaseSummonHits.apply(this, arguments);
  if (isOwner() || out.some(it => it.k === 'txn')) return out;
  // 成員的 # 選單也列「交易」（ssot-polish 原本拿掉）：查同一份清單，過濾規則照原本的字串比對
  const all = SUMMON.flatMap(g => g.items.map(it => ({ ...it, g: g.g })));
  const txn = all.find(it => it.k === 'txn');
  const s = String(q || '').toLowerCase();
  if (txn && (!s || (txn.k + txn.nm + (txn.ds || '')).toLowerCase().includes(s))) {
    const at = out.findIndex(it => it.g === txn.g);
    out.splice(at < 0 ? 0 : at, 0, { ...txn, ds: '送出後待確認，負責人核准才入帳' });
  }
  return out;
};
const jfBaseSummonObject = summonObject;
summonObject = function (ty, blockId, seed) {
  if (ty !== 'txn' || isOwner()) return jfBaseSummonObject.apply(this, arguments);
  if (!canWriteJournal()) return;
  // 跟 journal-objects 的 summonObject 一樣記下「建立中」的那一行，表單才停靠在右側檢查器
  if (typeof joDockable === 'function' && joDockable()) {
    const i = blks().findIndex(b => b.id === blockId);
    JO.pending = { ty: 'txn', bid: blockId, day: S.jday, who: DB.me, line: i >= 0 ? i + 1 : 0, override: typeof BLKS_OVERRIDE !== 'undefined' ? BLKS_OVERRIDE : null };
  }
  try { jfMemberTxnForm(blockId, seed); } finally { if (!formModalOpen()) JO.pending = null; }
};
function jfMemberProjOpts() {
  return myProjects().filter(pid => typeof polishJoins !== 'function' || polishJoins(pid)).map(pid => [pid, jfProjShort(pid)]);
}
function jfMemberTxnForm(blockId, seed) {
  const opts = jfMemberProjOpts();
  openForm({
    crumb: '#txn',
    title: '交易',
    sub: '',
    fields: [
      { k: 't', label: '摘要', req: true },
      { k: 'amt', label: '金額', type: 'number', req: true, half: true, hint: '支出填負數' },
      { k: 'p', label: '歸屬專案', type: 'select', opts, req: true, hint: opts.length ? '成員只列出參與的專案（公司層級不出現）' : '你還沒有參與任何專案；請負責人把你加進專案' },
      { k: 'd', label: '日期', type: 'date', req: true, half: true }
    ],
    values: { t: seed || '', amt: '', p: opts[0] ? opts[0][0] : '', d: S.jday },
    effects: ['送出一筆待確認的交易', '負責人在金流核准後才入帳', '這一行變成「交易 · 待確認」膠囊'],
    saveLabel: '送出待確認',
    jfMember: true,
    onSave: v => {
      const amt = Number(v.amt);
      if (!Number.isFinite(amt) || !amt) return toast('金額要填數字（支出填負數）');
      if (!opts.some(o => o[0] === v.p)) return toast('只能歸到你參與的專案');
      const x = { id: nid('INT'), who: DB.me, t: String(v.t || '').trim(), amt: Math.round(amt), d: /^\d{4}-\d{2}-\d{2}$/.test(v.d || '') ? v.d : S.jday, p: v.p, st: 'unfiled', file: null, reimb: '', txn: '', at: Date.now() };
      commit('create', '交易（待確認）', x.t, () => {
        DB.intake.unshift(x);
        return ['送出一筆<b>待確認</b>的交易', '負責人在金流核准（歸帳）後才入帳'];
      }, () => { DB.intake = DB.intake.filter(y => y.id !== x.id); });
      replaceWithObj(blockId, 'intake', x.id);
    }
  });
}
/* 預覽文案：成員也能召喚交易，只是先成待確認 */
const jfBasePreview = joPreviewHtml;
joPreviewHtml = function (h) {
  let html = jfBasePreview.apply(this, arguments);
  if (h && h.k === 'txn') html = html.replace(/<div class="jo-pv-m">[\s\S]*?<\/div>/, `<div class="jo-pv-m">${esc(isOwner() ? '帳本由負責人記帳：成員召喚的交易先成「待確認」，你在金流核准後才入帳；成員只看得到參與的專案' : JF_MEMBER_TXN)}</div>`);
  return html;
};

/* @ 選單：最後一項是人（只通知、不計時）；?@ 選單：持續討論、向公司排在最後（#43）。 */
const jfBaseAskHits = rqAskHits;
rqAskHits = function (q, mode) {
  const out = jfBaseAskHits.apply(this, arguments) || [];
  if (mode === 'mention') return out;
  const last = it => it && (it.ask === 'discuss' || it.to === '*') ? 1 : 0;
  return out.map((it, i) => [it, i]).sort((a, b) => last(a[0]) - last(b[0]) || a[1] - b[1]).map(x => x[0]);
};
/* 只有日誌畫布的 @ 選單加「人」：回覆框、AI 的 @ 引用（同一個 mentionHits）不受影響。 */
let jfCanvasTrigger = false;
const jfBaseCheckTrigger = checkTrigger;
checkTrigger = function () {
  jfCanvasTrigger = space === 'team' && S.wb === 'journal';
  try { return jfBaseCheckTrigger.apply(this, arguments); } finally { jfCanvasTrigger = false; }
};
const jfBaseMentionHits = mentionHits;
mentionHits = function (q) {
  const out = jfBaseMentionHits.apply(this, arguments);
  if (!jfCanvasTrigger) return out;
  const s = String(q || '').toLowerCase();
  for (const w of rqPeers()) {
    if (s && !(person(w) + w + (DB.people[w]?.n || '')).toLowerCase().includes(s)) continue;
    out.push({ jfPerson: w, k: '', nm: person(w) + '（只通知，不計時）', ds: '對方收到通知；不進回覆追蹤', ic: 'user', g: '人' });
  }
  return out;
};
const jfBaseApplySummon = applySummon;
applySummon = function (n) {
  const h = typeof SM !== 'undefined' && SM.open && SM.hits ? SM.hits[n] : null;
  if (!h || !h.jfPerson) return jfBaseApplySummon.apply(this, arguments);
  if (!canWriteJournal()) return;
  const b = bOf(SM.blockId);
  if (!b) return closeSummon();
  syncAll();
  const text = (b.text.slice(0, SM.start) + b.text.slice(SM.start + 1 + (SM.q || '').length)).replace(/\s+$/, '');
  closeSummon(); snap(); b.text = text; focusB(b.id, text.length);
  if (!text.trim()) { render(); return toast('先寫下要讓對方看到的內容，再加上 @' + esc(person(h.jfPerson))); }
  rqNotify(b, h.jfPerson, 'mention');
  render();
};
/* ?@ 與 @ 選單底部那一行說明拿掉（每一項右側已標 24h／不計時） */
const jfBasePaintSummon = paintSummon;
paintSummon = function () {
  const out = jfBasePaintSummon.apply(this, arguments);
  if (typeof SM !== 'undefined' && (SM.mode === 'ask' || SM.mode === 'mention')) {
    const g = root.querySelectorAll('#summonList > .summon-g');
    const lastG = g[g.length - 1];
    if (lastG && /24 小時內提醒|只通知，不計時/.test(lastG.textContent || '') && !lastG.nextElementSibling) lastG.remove();
    root.querySelectorAll('#summonList .summon-i .kb').forEach((el, i) => { const it = SM.hits[i]; if (it && !el.textContent) el.textContent = it.ask === 'notice' || it.ask === 'discuss' ? '不計時' : it.ask ? '24h' : ''; });
  }
  if (typeof SM !== 'undefined' && SM.mode === 'at') root.querySelectorAll('#summonList .summon-i .kb').forEach((el, i) => { if (SM.hits[i] && SM.hits[i].jfPerson) el.textContent = '不計時'; });
  return out;
};

/* ------------------------------------------------------------------ */
/* ⑥ 檢查器                                                              */
/* ------------------------------------------------------------------ */
/* #41：不放觸發字說明卡；空的檢查器只留一行。 */
const jfBaseInspPane = joInspPane;
joInspPane = function () {
  const html = jfBaseInspPane.apply(this, arguments);
  if (!/data-jo-empty/.test(html)) return html;
  return `<div class="jo-empty jf-empty" data-jo-empty><p>點畫布裡的物件，這裡就是它的檢查器。</p></div>`;
};

/* J-06 新建表單：頂端「新建 · 從 9/12 L12 召喚」；說明句拿掉（家在帳本已經是膠囊）；交易多一格選填的憑證
   （拍照或拖進來；建立時跟交易同一筆 commit 附上，成員的待確認交易附在收件上）。 */
JF.voucher = null;
JF.voucherBusy = false;
async function jfVoucherTake(file) {
  if (!file) return;
  JF.voucherBusy = true; jfPaintVoucher();
  try { JF.voucher = await cfReadFile(file); }
  catch (e) { toast(esc(e.message || '憑證讀取失敗')); }
  finally { JF.voucherBusy = false; jfPaintVoucher(); }
}
function jfPaintVoucher() {
  const box = root.querySelector('[data-jf-voucher] .jf-drop');
  if (!box) return;
  box.innerHTML = `${svg('camera', 15)}<span>${JF.voucherBusy ? '上傳中…' : JF.voucher ? '已附：' + esc(JF.voucher.name || '憑證') : '拍照或拖進來（之後在金流補也可以）'}</span>`;
}
const jfBaseOpenForm = openForm;
openForm = function (cfg) {
  if (cfg && typeof JO !== 'undefined' && JO.pending && JO.pending.ty === 'txn' && !cfg.jfVoucher) {
    cfg.jfVoucher = true;
    JF.voucher = null;
    const save = cfg.onSave;
    cfg.onSave = v => {
      const f = JF.voucher;
      if (!f) return save(v);
      const base = commit;
      // 交易（負責人）：建立的那一筆就是 DB.txns[0]；待確認（成員）：DB.intake[0]。同一筆 commit 附上，不另開命令。
      commit = function (op, ent, label, apply, undoFn) {
        return base.call(this, op, ent, label, () => {
          const r = apply();
          if (ent === '交易（待確認）') { const x = DB.intake[0]; if (x && !x.file) x.file = f; }
          else { const t = DB.txns[0]; if (t) { t.files = [...(t.files || []), f]; if (!t.v.length) t.v.push(/pdf$/i.test(f.name || '') ? '發票' : '收據'); } }
          return r;
        }, undoFn);
      };
      try { return save(v); } finally { commit = base; JF.voucher = null; }
    };
  }
  return jfBaseOpenForm.apply(this, arguments);
};
const jfBaseDecorateForm = joDecorateForm;
joDecorateForm = function () {
  const out = jfBaseDecorateForm.apply(this, arguments);
  if (!formModalOpen() || !FORM || !FORM.joSummon) return out;
  const wrap = $('#formModalWrap');
  const crumb = wrap && wrap.querySelector('#fmCrumb');
  if (crumb) crumb.style.display = '';
  const sub = wrap && wrap.querySelector('#fmSub');
  if (sub) sub.textContent = '';
  if (FORM.jfMember && wrap) {
    const save = [...wrap.querySelectorAll('#fmFoot .btn.pri')].pop();
    if (save) save.textContent = '送出待確認';
    const ttl = wrap.querySelector('#fmTitle .jo-home');
    if (ttl) ttl.textContent = '負責人核准後入帳';
  }
  if (FORM.jfVoucher && wrap && !wrap.querySelector('[data-jf-voucher]')) {
    wrap.querySelector('#fmBody .form')?.insertAdjacentHTML('beforeend', `<div class="frow jf-voucher" data-jf-voucher><span class="flab">憑證</span><button type="button" class="jf-drop" aria-label="附上憑證（選填）"
      ${bind('click', () => cfPick(false, file => jfVoucherTake(file)))}
      ${bind('dragover', event => { event.preventDefault(); })}
      ${bind('drop', event => { event.preventDefault(); jfVoucherTake(event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]); })}></button></div>`);
    jfPaintVoucher();
  }
  return out;
};

/* J-07 工作檢查器：一行來源列、返回箭頭；主按鈕「推進到 Review」＋「前往專案」，編輯與刪除收進「⋯」。 */
const jfBaseDecorateDrawer = joDecorateDrawer;
joDecorateDrawer = function () {
  const out = jfBaseDecorateDrawer.apply(this, arguments);
  const top = joDrawerTop(), body = $('#drBody'), foot = $('#drFoot');
  if (!top || !body || !foot) return out;
  const drawer = $('#drawer');
  drawer?.classList.add('jf-insp');
  // 標題下那一行「LAND-012 · Issue」與來源列重複：來源列已經寫了型別與參考碼
  if (body.querySelector('.jo-src')) body.querySelector('.dr-sub')?.classList.add('jf-hide');
  // J-08：文件頁的「回到日誌 L1」就是返回，右上角的 × 是重複入口
  const x = drawer && drawer.querySelector('.dr-top > .iconbtn:not(#drBack)');
  if (x) x.classList.toggle('jf-hide', top.type === 'doc_object');
  // 一行來源列就夠（after J-07）：頂端的參考碼麵包屑與 × 拿掉，返回改成箭頭（堆疊只有一層時＝關閉）
  if (top.type !== 'doc_object') {
    $('#crumb')?.classList.add('jf-hide');
    if (x) x.classList.add('jf-hide');
    const back = $('#drBack');
    if (back) { back.style.visibility = 'visible'; back.setAttribute('aria-label', S.stack.length > 1 ? '返回上一個物件' : '關閉檢查器'); }
  } else $('#crumb')?.classList.remove('jf-hide');
  if (top.type === 'issue') {
    const KN = { SIZE: 'Size', AGE: '天數', Age: '天數', BLOCKER: 'Blocker', EVIDENCE: '證據', Evidence: '證據' };
    body.querySelectorAll('.fld .k').forEach(k => { const t = k.textContent.trim(); if (KN[t]) k.textContent = KN[t]; });
    const st = [...body.querySelectorAll('.fld')].find(f => (f.querySelector('.k')?.textContent || '').trim() === '狀態');
    const first = st && st.parentElement.querySelector(':scope > .fld');
    if (st && first && first !== st) st.parentElement.insertBefore(st, first);
    const tw = doc.createTreeWalker(body, 4);
    const TN = [[/\s*RELATIONSHIPS/g, ''], [/\s*BACKLINKS/g, ''], [/留言協作/g, '活動']];
    for (let n = tw.nextNode(); n; n = tw.nextNode()) { let v = n.nodeValue; for (const [re, to] of TN) v = v.replace(re, to); if (v !== n.nodeValue) n.nodeValue = v; }
  }
  if (top.type === 'issue') jfIssueFoot(top.id, foot);
  if (top.type === 'asset') jfAssetInsp(top.id, body, foot);
  if (top.type === 'link') jfLinkInsp(top.id, body, foot);
  return out;
};
/* 不停靠的抽屜（其他模組、手機）：把上面拿掉的麵包屑與 × 還回去 */
function jfUndock() {
  const drawer = $('#drawer');
  if (!drawer) return;
  drawer.classList.remove('jf-insp');
  $('#crumb')?.classList.remove('jf-hide');
  const x = drawer.querySelector('.dr-top > .iconbtn:not(#drBack)');
  if (x) x.classList.remove('jf-hide');
}
const jfBasePaintDrawer = paintDrawer;
paintDrawer = function () {
  const out = jfBasePaintDrawer.apply(this, arguments);
  if (!(typeof joDockable === 'function' && joDockable() && joDrawerDockable())) jfUndock();
  return out;
};
function jfIssueFoot(id, foot) {
  const i = ISS(id);
  if (!i || foot.querySelector('[data-jf-more]')) return;
  const btns = [...foot.querySelectorAll('button')];
  const main = btns.find(b => /推進|Review|Done|完成/.test(b.textContent || '') && b.classList.contains('pri')) || null;
  const rest = btns.filter(b => b !== main);
  const goProj = P(i.p) ? `<button type="button" class="jf-act" data-jf-goproj ${bind('click', () => { S.proj = i.p; closeDrawer(); nav('project', 0); })}>前往專案</button>` : '';
  const more = rest.length ? `<span class="jf-more-w"><button type="button" class="jf-ico" data-jf-more aria-haspopup="menu" aria-label="更多：編輯、刪除" title="更多" ${bind('click', (event, element) => { event.stopPropagation(); element.parentElement.classList.toggle('on'); })}>${svg('moreH', 15)}</button><span class="jf-more-m" role="menu"></span></span>` : '';
  foot.insertAdjacentHTML('beforeend', `${goProj}<span class="sp"></span>${more}`);
  const menu = foot.querySelector('.jf-more-m');
  rest.forEach(b => { b.classList.remove('btn', 'sm', 'red', 'dgr'); b.classList.add('jf-mi'); b.setAttribute('role', 'menuitem'); if (!b.textContent.trim()) b.insertAdjacentText('beforeend', ' 刪除'); menu?.append(b); });
  if (main) foot.prepend(main);
}

/* 檔案檢查器（J-07-b）：預覽、狀態、大小、上傳、日期、文件庫、被引用的行；存進文件庫／下載／改名。 */
function jfRefLines(ty, rid) {
  const out = [];
  for (const w of Object.keys(journals.team || {})) {
    for (const day of Object.keys(journals.team[w] || {})) {
      const bl = journals.team[w][day].blocks || [], ln = jdLineMap(bl);
      bl.forEach(b => { if (b.t === 'obj' && b.obj && b.obj.ty === ty && b.obj.rid === rid) out.push({ who: w, day, line: ln.get(b.id) || 0 }); });
    }
  }
  return out.sort((a, b) => b.day.localeCompare(a.day));
}
function jfRefText(ty, rid) {
  const list = jfRefLines(ty, rid);
  if (!list.length) return '—';
  return `${list.length} 行 · ${list.slice(0, 3).map(x => (/^\d{4}-\d{2}-\d{2}$/.test(x.day) ? jdMD(x.day) : x.day) + ' L' + x.line).join('、')}${list.length > 3 ? '…' : ''}`;
}
function jfInLibrary(rid) { return (DB.files || []).some(f => (f.versions || []).some(v => v.refCode === rid)); }
function jfAssetFields(a) {
  const fld = (k, v) => `<div class="js-f"><span>${esc(k)}</span><div>${v}</div></div>`;
  const st = a.status === 'uploading' ? `<span class="jf-st wait">上傳中 ${a.pct || 0}%</span>` : a.status === 'failed' ? `<span class="jf-st bad">上傳失敗</span>` : '<span class="jf-st ok">已上傳</span>';
  return fld('狀態', st) + fld('大小', esc(astSize(a.bytes) + (AST_LABELS[a.kind] ? ' · ' + AST_LABELS[a.kind] : '')))
    + fld('上傳', `${rqAv(a.author)} ${esc(person(a.author))}`) + fld('日期', esc(a.day || '—'))
    + fld('文件庫', jfInLibrary(a.id) ? '已存進' : '<span class="jf-dim">尚未存進</span>') + fld('被引用', esc(jfRefText('asset', a.id)));
}
function jfAssetPreview(a) {
  if (a.kind === 'image' && a.status === 'ready') return `<div class="jf-pv">${astThumb(a, 'big')}</div>`;
  if ((a.kind === 'audio' || a.kind === 'video') && typeof astPlayable === 'function' && astPlayable(a)) return `<div class="jf-pv">${astMediaSlot(a, 'drawer')}</div>`;
  return `<div class="jf-pv jf-pv-ic">${svg('fileLc', 34)}</div>`;
}
function jfAssetInsp(rid, body, foot) {
  const a = astOf(rid);
  if (!a) return;
  const head = body.querySelector('.jo-src');
  const title = JF.renaming === rid
    ? `<input class="om-in jf-ren" data-jf-ren value="${esc(a.name)}" aria-label="新的檔名" ${bind('keydown', (event, element) => { if (event.isComposing) return; if (event.key === 'Enter') { event.preventDefault(); JF.renaming = ''; objRename('asset', rid, element.value); paintDrawer(); } if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); JF.renaming = ''; paintDrawer(); } })}>`
    : `<h2 class="dr-h">${esc(a.name)}</h2>`;
  body.innerHTML = `${head ? head.outerHTML : ''}${title}${jfAssetPreview(a)}<div class="js-insp jf-fields">${jfAssetFields(a)}</div>`;
  if (JF.renaming === rid) setTimeout(() => body.querySelector('[data-jf-ren]')?.focus(), 0);
  const canLib = a.status === 'ready' && a.author === DB.me && !jfInLibrary(a.id) && typeof jaSaveLib === 'function';
  foot.innerHTML = `${canLib ? `<button type="button" class="btn pri" data-jf-lib ${bind('click', () => jaSaveLib(a.id, 'team'))}>存進文件庫</button>` : ''}
    <button type="button" class="${canLib ? 'jf-act' : 'btn pri'}" data-jf-dl ${bind('click', () => astDownload(a.id))}>下載</button>
    ${typeof objCanRename === 'function' && objCanRename('asset', a.id) ? `<button type="button" class="jf-act" data-jf-rename ${bind('click', () => { JF.renaming = a.id; paintDrawer(); })}>改名</button>` : ''}`;
}
function jfLinkInsp(rid, body, foot) {
  const l = lkOf(rid);
  if (!l) return;
  const head = body.querySelector('.jo-src');
  const fld = (k, v) => `<div class="js-f"><span>${esc(k)}</span><div>${v}</div></div>`;
  body.innerHTML = `${head ? head.outerHTML : ''}<h2 class="dr-h">${esc(l.title)}</h2><div class="js-insp jf-fields">
    ${fld('網址', `<a class="lk-full" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(lkShort(l.url, 48))}</a>`)}
    ${fld('建立', `${rqAv(l.author)} ${esc(person(l.author))}`)}${fld('日期', esc(l.day || '—'))}
    ${l.note ? fld('說明', esc(l.note)) : ''}${fld('被引用', esc(jfRefText('link', l.id)))}</div>`;
  foot.innerHTML = `<button type="button" class="btn pri" data-jf-open ${bind('click', () => lkOpen(l.id))}>開啟</button>
    <button type="button" class="jf-act" ${bind('click', () => lkCopy(l.id))}>複製</button>
    <button type="button" class="jf-act" ${bind('click', () => formLink(l.id))}>改名</button>`;
}
/* J-08 文件頁停靠在中間畫布：標題下那一行（日期、作者、更新、● 與日誌即時雙向連動）與右側檢查器重複 */
const jfBaseDocDrawer = DRAWERS.doc_object;
DRAWERS.doc_object = function (id) {
  const out = jfBaseDocDrawer.apply(this, arguments);
  if (out && typeof joDockable === 'function' && joDockable()) out.sub = '';
  return out;
};
/* 行尾膠囊：「◇ 決策」改成 after 的「決策卡」 */
const jfBaseLinePills = rqLinePills;
rqLinePills = function (b) {
  const html = jfBaseLinePills.apply(this, arguments);
  return space === 'team' && S.wb === 'journal' ? html.replace(/(<span class="rq-pill dec">)<svg[\s\S]*?<\/svg> 決策(<\/span>)/, '$1決策卡$2') : html;
};
/* 「⋯」選單：點到外面就收起 */
root.addEventListener('mousedown', e => {
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  if (t && t.closest && t.closest('.jf-more-w')) return;
  root.querySelectorAll('.jf-more-w.on').forEach(el => el.classList.remove('on'));
}, { capture: true, signal: controller.signal });

/* ------------------------------------------------------------------ */
/* 組合：日期列的「✓ 已保存」在日誌一直顯示字（after J-01～J-16）           */
/* ------------------------------------------------------------------ */
const jfBaseEnhance = enhanceView;
enhanceView = function () {
  jfBaseEnhance.apply(this, arguments);
  root.querySelector('#gsSave')?.classList.toggle('jf-keep', S.wb === 'journal');
  // J-03-b：看過去的日子、或從別處跳進某一行時，每行左邊標行號（來源條寫「來源行 L4」就是對這個）
  const mine = root.querySelector('#jcMine');
  const ln = space === 'team' && S.wb === 'journal' && (S.jday !== TODAY || !!JD.arrive);
  mine?.classList.toggle('jd-ln', ln);
  // 26i #11：行號跟來源條同源——都是那一天日誌 blocks 的位置（joLineOf／jdGoLine 用的那一份），不是畫面上數第幾個方塊
  if (mine && ln) jfPaintLines(mine);
};
/**
 * 26i #11（J-03-b）：一天日誌的「第幾行」只有這一個算法，畫布、來源條、物件索引、檔案被引用的行都用它。
 * 舊格式的範本（h2「Standup」＋h3 段落）打開那一天時會被 migrateLegacyTemplateBlocks 收成一張文件物件（一行），
 * 還沒打開過的日子若直接數陣列，會比畫布多算那幾行（畫布 L2、來源條 L4）。這裡照收合後的樣子數，不改資料：
 * 範本標題那一行＝1 行（收合後的物件沿用它的 id），範本裡的物件各 1 行，範本裡的文字併進那一行。
 */
function jdLineMap(blocks) {
  const map = new Map();
  const arr = Array.isArray(blocks) ? blocks : [];
  const isTpl = b => {
    if (!b || b.t !== 'h2' || typeof DOC_METAS !== 'object') return false;
    const t = String(b.text || '').trim().toLowerCase();
    return Object.entries(DOC_METAS).some(([k, m]) => (m && String(m.nm || '').toLowerCase() === t) || k.toLowerCase() === t);
  };
  let n = 0;
  for (let i = 0; i < arr.length; i++) {
    const b = arr[i];
    if (!isTpl(b)) { map.set(b && b.id, ++n); continue; }
    const head = ++n;
    map.set(b.id, head);
    let j = i + 1;
    for (; j < arr.length && arr[j].t !== 'h1' && arr[j].t !== 'h2'; j++) map.set(arr[j].id, arr[j].t === 'obj' ? ++n : head);
    i = j - 1;
  }
  return map;
}
/** 某一行（bid）在那一天是第幾行；找不到回 0。 */
function jdLineOf(blocks, bid) { return jdLineMap(blocks).get(bid) || 0; }
function jfLineMap() {
  const blocks = (journals.team[DB.me] && journals.team[DB.me][S.jday] && journals.team[DB.me][S.jday].blocks) || [];
  return jdLineMap(blocks);
}
function jfPaintLines(mine) {
  const at = jfLineMap();
  mine.querySelectorAll('#doc .eb[data-id]').forEach(el => {
    const n = at.get(el.dataset.id);
    if (n) el.dataset.jdLn = 'L' + n;
    else delete el.dataset.jdLn;
  });
}
