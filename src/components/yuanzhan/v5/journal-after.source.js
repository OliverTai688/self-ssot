/* ==================================================================
   日誌對照 after 修正後半（新版介面第 38 輪 · docx J-09～J-17）

   J-09 貼紙：/ 選單兩行說明照 after；hover 貼紙「完成 · 宇星 10:42 · 點一下撕掉」用短名。
   J-10 回顧：「本週」＝日曆週（週一～週日，Owner #58）；雙軌格的舊式 Standup（h2 段落）收成物件膠囊，
        不再把「Standup／Today」段落標題當摘要；右側那天的預覽一行一行截短。
   J-11 物件索引：這一週「2026 年 9 月 · 第 2 週」與「更早」分組（日期在之後的事件歸「之後」）、地標與筆數分開；參考碼接在名稱後面；
        檢查器多「來源」欄、主按鈕貼在面板底部；成員看不到金流就不給「前往金流」（B10）。
   J-12 團隊：右側預覽是唯讀行＋行尾膠囊（不展開回覆框、決策 A／B、不整列粉紅）；週格沒寫的格子是中性灰；
        「只看 Lily 的回顧」用名字（不寫他／她）；拿掉「點一行在下面留言」說明。
   J-13 日誌 AI：示範站（預覽模式）照 after 放一段標明「示範」的對話：引用膠囊、提案卡（建立任務／不要）、
        存進今天的日誌、底部「繼續問…」（預覽模式不能送出）。不呼叫任何模型、不打 AI API。
   J-14 收工：收工分頁只放收工清單（小提示、節奏、統計不再接在下面）；確認收工貼在面板底部。
   J-15 私人日誌：畫布底部「Lily 與公司 AI 都看不到；要分享某一行，用『複製到圓展日誌』」；
        新能力「複製到圓展日誌」（#42）：逐行、本人手動勾選、預覽寫出落在哪天哪一欄；只複製文字
        （物件、@、連結、附件、貼紙都不帶）；寫進「自己那一欄」那天的最後一行之後；之後兩邊不連動。
        走一般的命令管線（collection journal），伺服器只用登入者的 profileId 當作者，命令紀錄就是稽核。
        拿掉「私人備註」（個人空間只有自己，整頁留言沒有對象）；個人 AI 分頁不寫儲存位置那句（B3）。
   J-16 成員視角：自己問的、已逾期的請求膠囊寫「逾期 2h · 你在等」。
   J-17 手機（≤ 760，Owner #55／A1）：日誌今天頁只留一列日期「日誌▾ ‹ 9/12 週六 › 日曆鈕」＋膠囊「09:12 開始 · 小提示 1」，
        全域列、麵包屑、分頁列、欄頭都收起；換模組走「日誌▾」位置抽屜；日期是底部抽屜（把手、週條左右滑換週、
        往上拉看整月、跳到…、最近兩天、回到今天）；同事分頁拿掉「換人」與欄底說明、請求行不整列粉紅。

   示範資料（貼紙、前幾天的日誌、議題與任務、私人日誌）只在示範站畫面：showcase 且示範時鐘開著
   （檢查夾具 mountAll 會把 demoClock 關掉，所以既有檢查看到的資料不變）。示範原話不含帳號、手機、email。
   ================================================================== */

const JX = { wk: '', month: false, loc: false, copy: null, prop: null, swipe: null };
/** 示範站畫面才注入：純示範站（不是資料庫模式，demoInjectAllowed）而且示範時鐘開著（檢查夾具會關掉）。 */
function jxDemoOn() { return demoInjectAllowed() && initialState.demoClock !== false; }
function jxAt(day, hm) { return new Date(day + 'T' + hm + ':00').getTime(); }
function jxBlank(b) { return !!b && TEXTY(b.t) && !String(b.text || '').trim() && !(b.refs && b.refs.length) && !b.stk; }

/* ------------------------------------------------------------------ */
/* 示範資料（只在示範站畫面）                                             */
/* ------------------------------------------------------------------ */
(function jxDemo() {
  if (!jxDemoOn()) return;
  const team = journals.team || {}, d0 = TODAY, d1 = dadd(TODAY, -1), d2 = dadd(TODAY, -2), d3 = dadd(TODAY, -3), d4 = dadd(TODAY, -4), d5 = dadd(TODAY, -5);
  const line = (id, text, extra) => ({ id, t: 'p', ind: 0, text, ...(extra || {}) });
  const put = (who, day, blocks) => {
    const book = team[who];
    if (!book || book[day]) return;
    book[day] = { title: day, blocks };
  };
  // J-09 貼紙：宇星今天兩張完成章、一張進行中；9/10 留下來的進行中一路帶到今天；Lily 下午拍攝進行中
  const yz = team.yz, lily = team.lily;
  const today = yz && yz[d0];
  if (today && Array.isArray(today.blocks)) {
    const by = id => today.blocks.find(b => b.id === id);
    const b15 = by('b15'), b17 = by('b17');
    if (b15 && !b15.stk) b15.stk = { k: 'doing', at: jxAt(d0, '09:50'), by: 'yz' };
    if (b17 && !b17.stk) b17.stk = { k: 'done', at: jxAt(d0, '10:42'), by: 'yz' };
    if (b17 && !by('jx-bni')) today.blocks.splice(today.blocks.indexOf(b17) + 1, 0, { id: 'jx-bni', t: 'p', ind: 1, text: '回 BNI 夥伴的引薦感謝', stk: { k: 'done', at: jxAt(d0, '11:15'), by: 'yz' } });
  }
  const past = yz && yz[d2];
  if (past && Array.isArray(past.blocks) && !past.blocks.some(b => b.id === 'jx-rls')) past.blocks.push(line('jx-rls', '整理 RLS 測試案例', { stk: { k: 'doing', at: jxAt(d2, '16:30'), by: 'yz' } }));
  const lt = lily && lily[d0];
  if (lt && Array.isArray(lt.blocks) && !lt.blocks.some(b => b.id === 'jx-shoot')) lt.blocks.push({ id: 'jx-shoot', t: 'bullet', ind: 0, text: '下午拍攝 · 展覽燈具', stk: { k: 'doing', at: jxAt(d0, '13:05'), by: 'lily' } });

  // J-10／J-12：這週每天都有人寫，開始–收工有時間
  put('yz', d3, [line('jx-y3a', '會計 SSOT 對帳流程初稿'), line('jx-y3b', '三家銀行的明細格式整理成一張對照表', { ind: 1 })]);
  put('yz', d4, [line('jx-y4a', 'BNI 一對一：印刷業柏翰'), line('jx-y4b', '報價單範本改版')]);
  put('yz', d5, [line('jx-y5a', '週會：九月目標'), line('jx-y5b', '地政士專案需求訪談整理')]);
  put('lily', d2, [line('jx-l2a', '成效報告大綱'), line('jx-l2b', '拍攝場勘照片上傳')]);
  put('lily', d3, [{ id: 'jx-l3o', t: 'obj', ind: 0, text: '', obj: { ty: 'event', rid: 'E1' } }, line('jx-l3a', '準備 9/16 會面資料')]);
  put('lily', d5, [line('jx-l5a', '整理客戶問卷回收'), line('jx-l5b', '拍攝腳本初稿')]);
  DB.dayLogs = DB.dayLogs || [];
  const span = [['yz', d1, '09:05', '18:20'], ['yz', d2, '09:20', '18:05'], ['yz', d3, '09:40', '17:50'], ['yz', d4, '09:30', '18:00'], ['yz', d5, '10:00', '17:30'], ['lily', d2, '09:35', '18:10'], ['lily', d3, '09:50', '17:40'], ['lily', d5, '09:30', '17:20']];
  for (const [w, day, s, c] of span) {
    if (!DB.people[w]) continue;
    if (!DB.dayLogs.some(r => r.day === day && r.w === w && r.kind === 'start')) DB.dayLogs.push({ id: 'DL-JX-' + w + '-' + day + '-s', day, w, t: s, kind: 'start', text: '開始一天', at: jxAt(day, s) });
    if (!DB.dayLogs.some(r => r.day === day && r.w === w && r.kind === 'close')) DB.dayLogs.push({ id: 'DL-JX-' + w + '-' + day + '-c', day, w, t: c, kind: 'close', text: '收工', at: jxAt(day, c) });
    (DB.dayClose[w] ??= {})[day] = DB.dayClose[w][day] || c;
  }

  // J-10-b 任務、J-14 收工：議題與任務（建立者、負責、到期、結論）
  DB.docObjects = DB.docObjects || [];
  const ag = (id, title, author, born, o = {}) => ({
    id, type: 'agenda', title, titleAuto: false, author, day: born, space: 'team', createdAt: jxAt(born, '10:00'), updatedAt: jxAt(born, '10:00'),
    secs: [{ title: '內文', blocks: [{ id: id + '-b', t: 'p', ind: 0, text: title }] }, { title: '結論', blocks: o.conc ? [{ id: id + '-c', t: 'p', ind: 0, text: o.conc }] : [] }],
    agenda: { due: o.due || '', bornDay: born, carried: [], doneAt: o.done ? jxAt(o.done, '17:30') : 0, watcher: '', msgs: [], files: [], fileIds: [], issueId: '', owner: o.owner || '', assigner: o.owner ? author : '', assignedAt: 0, assignSeenAt: 0 }
  });
  const ags = [
    ag('AG-JX-LAMP', '燈具廠商報價', 'yz', d3, { owner: 'yz', due: d1 }),
    ag('AG-JX-CRM', '企業 QA 要不要併入 CRM', 'yz', d4, { done: d1, conc: '併入 CRM lead 物件，QA 名單另存一張表' }),
    ag('AG-JX-ORG', '柏翰組織圖整理', 'yz', d4, { owner: 'yz', due: d2, done: d2, conc: '新版組織圖已上傳，帳號清點跟著改' }),
    ag('AG-JX-HALL', '秋季展場地 A／B', 'lily', d2, {}),
    ag('AG-JX-SITE', '拍攝場勘照片上傳', 'lily', d3, { owner: 'lily', due: d2, done: d2, conc: '照片放在專案檔案，挑 12 張給設計' }),
    ag('AG-JX-PRICE', '會計 SSOT 價格表', 'yz', d1, { owner: 'lily', due: dadd(TODAY, 5) })
  ];
  // 待結論：Lily 提出結論，等建立者（宇星）同意並結案或繼續討論（after J-10-b）
  const price = ags[ags.length - 1];
  // 提出時間放在前一天傍晚：通知浮層依時間排、只放前幾則，示範時鐘下「今天的固定時刻」在台北凌晨會比既有示範請求還新，
  // 會把「Lily 請你做決定」擠出浮層（第 38 輪 CI 午夜後失敗的原因）
  price.agenda.proposal = { by: 'lily', at: jxAt(d1, '17:00'), text: '先不帶價格表，週四只談範圍；價格表下週再給。', seenAt: 0 };
  for (const d of ags) if (!DB.docObjects.some(x => x.id === d.id)) DB.docObjects.push(d);
  // 每一張都從建立者那天的日誌誕生（物件索引、任務表的「來源」才有那一行）
  for (const d of ags) {
    const page = team[d.author] && team[d.author][d.day];
    if (page && Array.isArray(page.blocks) && !page.blocks.some(b => b.obj && b.obj.rid === d.id)) {
      let at = page.blocks.length;
      while (at > 0 && jxBlank(page.blocks[at - 1])) at--;
      page.blocks.splice(at, 0, { id: 'jx-ag-' + d.id, t: 'obj', ind: 0, text: '', obj: { ty: 'doc_object', rid: d.id, bornAt: d.createdAt } });
    }
  }

  // J-15 私人日誌：今天的狀態、兩件想清楚的事、一張文件物件、一個待辦
  const mine = journals.personal && journals.personal[DB.me];
  if (mine && !mine[d0]) {
    const research = DOC_METAS.research;
    const docId = 'DOC-PRIV-JX-FIT';
    if (research && !DB.docObjects.some(x => x.id === docId)) DB.docObjects.push({ id: docId, type: 'research', subType: 'research', title: '健身：一個月計畫 第 2 週', titleAuto: false, day: d0, author: DB.me, space: 'personal', collapsed: true, createdAt: jxAt(d0, '07:30'), updatedAt: jxAt(d0, '07:40'), secs: research.secs.map((s, i) => ({ title: s, blocks: [{ id: docId + '-' + i, t: 'p', ind: 0, text: i === 0 ? '每週三次，週二四六晚上' : '' }] })) });
    mine[d0] = { title: d0, blocks: [
      { id: 'jx-p1', t: 'h2', ind: 0, text: '今天的狀態' },
      { id: 'jx-p2', t: 'bullet', ind: 0, text: '睡 6 小時，下午容易分心' },
      { id: 'jx-p3', t: 'bullet', ind: 0, text: '想清楚：會計 SSOT 要不要自己做' },
      ...(research ? [{ id: 'jx-p4', t: 'obj', ind: 0, text: '', obj: { ty: 'doc_object', rid: docId } }] : []),
      { id: 'jx-p5', t: 'todo', ind: 0, text: '週日整理報稅收據', done: false },
      { id: 'jx-p6', t: 'p', ind: 0, text: '' }
    ] };
  }
})();

/* ------------------------------------------------------------------ */
/* J-09 貼紙：hover 用短名（選單說明改在 journal-stickers 的 STICKERS）       */
/* ------------------------------------------------------------------ */
const jxBaseStkHtml = stkHtml;
stkHtml = function (b, own) {
  const html = jxBaseStkHtml.apply(this, arguments);
  if (!html || !b || !b.stk) return html;
  const full = person(b.stk.by), short = jcShort(b.stk.by);
  return full && short && full !== short ? html.split(' · ' + esc(full) + ' ').join(' · ' + esc(short) + ' ') : html;
};

/* ------------------------------------------------------------------ */
/* J-10 回顧                                                            */
/* ------------------------------------------------------------------ */
/** 本週＝日曆週：週一到週日（Owner #58）。還沒到的日子沒有東西可回顧，有人先寫了才列。 */
function jxWeekMon(day) { const wd = new Date(day + 'T00:00:00Z').getUTCDay(); return dadd(day, -((wd + 6) % 7)); }
if (Array.isArray(JR_SPANS) && JR_SPANS[0] && JR_SPANS[0][0] === 7) JR_SPANS[0][2] = '日曆週：週一到週日';
const jxBaseJrCut = jrCut;
jrCut = function () { return jrSpan === 7 ? jxWeekMon(TODAY) : jxBaseJrCut(); };
const jxBaseJrDayList = jrDayList;
jrDayList = function () {
  if (jrSpan !== 7) return jxBaseJrDayList();
  const mon = jxWeekMon(TODAY), sun = dadd(mon, 6), out = [];
  for (let d = sun; d >= mon; d = dadd(d, -1)) if (d <= TODAY || jrShown().some(w => jrHasBody(jrBook(w)[d]))) out.push(d);
  let days = out;
  if (jrObj) days = days.filter(d => jrShown().some(w => (jrBook(w)[d]?.blocks || []).some(b => b.t === 'obj' && b.obj)));
  const q = jrQ.trim().toLowerCase();
  if (q) days = days.filter(d => jrShown().some(w => jrDayText(w, d).toLowerCase().includes(q)));
  return days;
};
/** 一天裡的摘要：物件膠囊（含舊式 Standup 段落收成的那一顆）＋兩行字；文件物件的段落標題不當摘要。 */
function jxDayDigest(blocks) {
  const chips = [], lines = [];
  const arr = blocks || [];
  const tplOf = b => b.t === 'h2' ? Object.values(DOC_METAS).find(m => m.nm.toLowerCase() === String(b.text || '').trim().toLowerCase()) : null;
  for (let i = 0; i < arr.length; i++) {
    const b = arr[i];
    const tpl = tplOf(b);
    if (tpl) {
      let j = i + 1, first = '';
      while (j < arr.length && arr[j].t !== 'h1' && arr[j].t !== 'h2') {
        if (!first && TEXTY(arr[j].t) && arr[j].t !== 'h3' && String(arr[j].text || '').trim()) first = String(arr[j].text).trim();
        if (arr[j].t === 'obj' && arr[j].obj) chips.push({ obj: arr[j].obj });
        j++;
      }
      chips.splice(chips.length - arr.slice(i + 1, j).filter(x => x.t === 'obj' && x.obj).length, 0, { nm: tpl.nm, cls: tpl.chip || 'c-p', title: first || tpl.nm });
      i = j - 1;
      continue;
    }
    if (b.t === 'obj' && b.obj) { chips.push({ obj: b.obj }); continue; }
    if (TEXTY(b.t) && String(b.text || '').trim() && !/^#+$/.test(String(b.text).trim())) lines.push(String(b.text).trim());
  }
  return { chips, lines };
}
function jxChipParts(c) {
  if (!c.obj) return [c.nm, c.cls, c.title];
  const [nm, cls] = jcObjChip(c.obj);
  let name = jcObjName(c.obj);
  // 文件物件的名字是「Standup：介面收斂草稿完成」：膠囊已經寫了型別，名字就不再重複一次
  if (name.startsWith(nm + '：')) name = name.slice(nm.length + 1);
  return [nm, cls, name];
}
jrCell = function (w, day, extra) {
  const d = jrBook(w)[day];
  if (!jrHasBody(d)) return `<td class="jr-c" data-jr-who="${esc(w)}"><span class="jr-none">沒有寫</span>${extra || ''}</td>`;
  const { chips, lines } = jxDayDigest(d.blocks);
  let chip = '';
  if (chips.length) {
    const [nm, cls, name] = jxChipParts(chips[0]);
    const all = chips.map(c => { const p = jxChipParts(c); return p[0] + '：' + p[2]; }).join('\n');
    chip = `<div class="jr-ob" title="${esc(all)}"><span class="chip ${cls}">${esc(nm)}</span><span class="jr-ob-t">${esc(name)}</span>${chips.length > 1 ? `<em>+${chips.length - 1}</em>` : ''}</div>`;
  }
  const two = lines.slice(0, 2);
  return `<td class="jr-c" data-jr-who="${esc(w)}"><div class="jr-card">${chip}${two.map(l => `<div class="jr-l" title="${esc(l)}">${esc(l)}</div>`).join('')}${!chip && !two.length ? '<div class="jr-l jr-dim">（只有分隔線或空白）</div>' : ''}</div>${extra || ''}</td>`;
};

/** 右側「那天」的預覽一行一行截短：每一行掛 title，滑過去看全文（版面探針：截字要有補救）。 */
jrPreviewHtml = function (d) {
  return `<div class="jr-pvl">${(d.blocks || []).map(b => {
    const pad = `padding-left:${Math.min(4, b.ind || 0) * 16}px`;
    if (b.t === 'obj' && b.obj) { const [nm, cls] = jcObjChip(b.obj); return `<div class="jr-ob" style="${pad}" title="${esc(nm + '：' + jcObjName(b.obj))}"><span class="chip ${cls}">${esc(nm)}</span><span class="jr-ob-t">${esc(jcObjName(b.obj))}</span></div>`; }
    if (!TEXTY(b.t) || !String(b.text || '').trim()) return '';
    const head = /^h[1-3]$/.test(b.t), t = String(b.text).trim();
    return `<div class="jr-pl${head ? ' h' : ''}${b.t === 'todo' && b.done ? ' done' : ''}" style="${pad}" title="${esc(t)}">${b.t === 'todo' ? (b.done ? svg('check', 11) + ' ' : '<i class="jr-box"></i>') : (b.ind || b.t === 'bullet') && !head ? '<i class="jr-dot"></i>' : ''}${esc(t)}</div>`;
  }).join('')}</div>`;
};

/* ------------------------------------------------------------------ */
/* J-11 物件索引：這一週／更早分組、來源欄、成員不給「前往金流」                */
/* ------------------------------------------------------------------ */
/** 分組：這一週（「2026 年 9 月 · 第 2 週」）、更早、之後（排在日期之後的事件）。 */
/** 分組跟排序用同一個時間（oiKey：建立時刻，沒有就用日期），組才不會斷成好幾段。 */
function jxRowDay(r) {
  const ms = oiKey(r);
  if (!ms) return '';
  const x = new Date(ms);
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}
function jxWeekKey(day) {
  if (!day) return '';
  const mon = jxWeekMon(TODAY);
  if (day < mon) return 'past';
  if (day > dadd(mon, 6)) return 'future';
  return 'now';
}
function jxWeekLabel(k) {
  if (k === 'past') return '更早';
  if (k === 'future') return '之後';
  if (k !== 'now') return '無日期';
  const mon = jxWeekMon(TODAY), first = TODAY.slice(0, 8) + '01';
  const n = Math.floor((Date.parse(mon + 'T00:00:00Z') - Date.parse(jxWeekMon(first) + 'T00:00:00Z')) / (7 * 864e5)) + 1;
  return TODAY.slice(0, 4) + ' 年 ' + Number(TODAY.slice(5, 7)) + ' 月 · 第 ' + Math.max(1, n) + ' 週';
}
oiTable2 = function (page, all) {
  let body = '', wk = '\u0000';
  page.forEach(r => {
    if (OI.sort === 'born') {
      const k = jxWeekKey(jxRowDay(r));
      if (k !== wk) {
        wk = k;
        const inW = all.filter(x => jxWeekKey(jxRowDay(x)) === k), marks = [];
        inW.forEach(x => { if (x.landmark && marks.indexOf(x.landmark) < 0 && marks.length < 2) marks.push(x.landmark); });
        // 分組列只寫組名（after J-11）；當天日誌標題（時間地標）改成滑過組名才看得到，不在列上留一串字
        body += `<tr class="ssot-g oi-grp" data-jx-grp="${esc(k)}"><td colspan="6"><span${marks.length ? ` title="${esc(inW.length + ' 個物件 · ' + marks.join(' · '))}"` : ` title="${esc(inW.length + ' 個物件')}"`}>${esc(jxWeekLabel(k))}</span></td></tr>`;
      }
    }
    body += oiRow2(r);
  });
  return `<div class="ssot-tbl-wrap"><table class="ssot-tbl oi-tbl2" aria-label="物件索引"><thead><tr><th>型別</th><th>物件</th><th>狀態</th><th>建立</th><th>來源日誌</th><th>更新</th></tr></thead><tbody>${body}</tbody></table>${body ? '' : oiEmpty()}</div>`;
};
const jxBaseOiInsp = oiInspHtml;
oiInspHtml = function () {
  let html = jxBaseOiInsp.apply(this, arguments);
  const r = oiRows().find(x => x.id === OI.sel);
  if (!r) return html;
  // 成員看不到金流頁：不給入口（B10）
  if (r.ty === 'txn' && !isOwner()) html = html.replace(/<button type="button" class="btn sm[^"]*" data-oi-insp="open"[^>]*>前往金流<\/button>/, '');
  // 來源：日誌召喚的寫「日誌 · 誰」，其他寫「非日誌召喚」
  const who = r.src ? jcShort(r.src.who) : '';
  const src = `<div class="js-f jx-src-f"><span>來源</span><div>${r.src ? svg('journal', 12) + ' 日誌 · ' + esc(who) : '<span class="oi-dim">非日誌召喚</span>'}</div></div>`;
  return html.replace('<div class="js-foot">', src + '<div class="js-foot jx-foot">');
};

/* ------------------------------------------------------------------ */
/* J-12 團隊：右側預覽                                                   */
/* ------------------------------------------------------------------ */
jsTeamSide = function () {
  const w = jsTeamPeer(), day = S.jday, d = journals.team[w]?.[day];
  const blocks = (d?.blocks || []).map(b => w === DB.me ? jrBlockHtml(b) : jcPeerBlock(w, b)).join('');
  const others = w !== DB.me;
  return `<div class="js-src">${rqAv(w)} ${esc(person(w))} · ${day === TODAY ? '今天' : jdMD(day)} · 唯讀</div>
    <div class="doc jc-doc js-pv-doc" data-js-preview="${esc(w)}">${blocks || '<div class="jr-none">' + (day === TODAY ? '還沒開始寫' : '那天沒有寫') + '</div>'}</div>
    <div class="js-foot jx-foot">${others ? `<button type="button" class="btn sm pri" data-js-sbs ${bind('click', () => jsSideBySide(w))}>並排看 ${esc(jcShort(w))}</button>` : `<button type="button" class="btn sm pri" ${bind('click', () => jsSideBySide(w))}>回到畫布</button>`}<button type="button" class="jd-link" data-js-review ${bind('click', () => { jrWho = w; setTab(1); })}>只看${others ? ' ' + esc(jcShort(w)) + ' ' : '你'}的回顧</button></div>`;
};
/* 預覽裡的決策卡只留膠囊：A／B 在並排的畫布上點（同事那一行點開才有回覆框，#40） */
const jxBasePeerThread = joPeerThread;
joPeerThread = function (r, b) {
  if (S.wb === 'journal' && S.tab === 3 && r && r.kind === 'decision' && !rqOpenReply.has(r.id)) return '';
  return jxBasePeerThread.apply(this, arguments);
};

/* ------------------------------------------------------------------ */
/* J-13 日誌 AI：示範站的一段示範對話                                     */
/* ------------------------------------------------------------------ */
function jxDemoAi() { return !OP_LIVE && jxDemoOn() && space === 'team'; }
function jxDemoMsgs() {
  const by = id => (journals.team.yz?.[TODAY]?.blocks || []).some(b => b.id === id);
  const cites = [];
  if (objFind('issue', 'LAND-012')) cites.push({ cite: 'c1', kind: 'object', ty: 'issue', rid: 'LAND-012', label: '工作 · LAND-012' });
  if (by('b17')) cites.push({ cite: 'c2', kind: 'line', day: TODAY, author: 'yz', blockId: 'b17', label: jdMD(TODAY) + ' 日誌 · 寫 RLS policy' });
  const c = k => cites.some(x => x.cite === k) ? '⟦' + k + '⟧' : '';
  return [
    { id: 'jx-u', role: 'user', text: '這三行有沒有已經在專案裡的工作？還缺什麼？', pins: [] },
    { id: 'jx-a', role: 'assistant', status: 'done', mock: true, citations: cites,
      text: `租戶隔離已經是 ${c('c1')} 的子任務；RLS policy 已完成（${c('c2')} 蓋了完成章）。還缺「三個租戶測資」，目前沒有負責人與到期日。` }
  ];
}
function jxDemoPropHtml() {
  const owner = DB.people.lily ? 'lily' : DB.me, due = dadd(TODAY, 2), title = '準備三個租戶測資';
  const p = JX.prop;
  if (p && p.st === 'accepted') return `<div class="ja-prop done" data-jx-prop="done">${svg('check', 12)} 已建立任務${p.rid && objFind('doc_object', p.rid) ? objRefChip({ ty: 'doc_object', rid: p.rid }) : '「' + esc(title) + '」'}<span class="sg-meta">${esc(jcShort(p.by))} ${esc(stkWhen(p.at))}</span></div>`;
  if (p && p.st === 'dismissed') return `<div class="ja-prop done" data-jx-prop="dismissed">${svg('x', 12)} 略過了任務「${esc(title)}」<span class="sg-meta">${esc(jcShort(p.by))} ${esc(stkWhen(p.at))}</span></div>`;
  return `<div class="ja-prop aw-prop jx-prop" data-jx-prop="pending">
    <div class="ja-prop-h"><span class="aw-prop-k">提案 · 建立任務</span><span class="sg-meta">AI 草擬的，按下才會建立</span></div>
    <div class="aw-prop-t">${esc(title)} · 負責 ${esc(jcShort(owner))} · 到期 ${esc(jdMD(due))}</div>
    <div class="ja-prop-a"><button type="button" class="btn sm pri" data-jx-prop-yes ${bind('click', () => jxDemoSettle(true))}>${svg('check', 12)} 建立任務</button><button type="button" class="jd-link" data-jx-prop-no ${bind('click', () => jxDemoSettle(false))}>不要</button></div>
  </div>`;
}
/** 人按了才寫：建立任務走跟手動「!任務」一樣的 agCreate（示範站不保存）；不要＝留一行結果。 */
function jxDemoSettle(accept) {
  if (JX.prop) return;
  if (!accept) { JX.prop = { st: 'dismissed', by: DB.me, at: Date.now() }; return render(); }
  saveJournalDraft();
  S.wb = 'journal'; S.tab = 0; S.jday = TODAY;
  if (!canWriteJournal()) { render(); return toast('現在看的不是你的日誌，切回自己的日誌再建立'); }
  const arr = currentJournal().blocks;
  const last = arr[arr.length - 1];
  if (last && jxBlank(last)) arr.pop();
  const head = { id: newBid(), t: 'p', ind: 0, text: '準備三個租戶測資' };
  arr.push(head);
  const d = agCreate(head, { owner: DB.people.lily ? 'lily' : DB.me, due: dadd(TODAY, 2) });
  JX.prop = d ? { st: 'accepted', rid: d.id, by: DB.me, at: Date.now() } : null;
  JD.side = 'ai';
  render();
}
function jxDemoSave() {
  const prev = JA.active, msgs = jxDemoMsgs();
  JA.msgs['jx-demo'] = msgs;
  JA.active = 'jx-demo';
  try { jaToJournal(1); } finally { JA.active = prev; delete JA.msgs['jx-demo']; }
}
function jxDemoCopy() {
  const m = jxDemoMsgs()[1];
  const plain = jaPlain(m);
  const nav = doc.defaultView && doc.defaultView.navigator;
  if (nav && nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(plain).then(() => toast('已複製'), () => toast('複製失敗'));
}
const jxBaseAiPane = jsAiPane;
jsAiPane = function () {
  if (!jxDemoAi()) return jxBaseAiPane.apply(this, arguments);
  const head = `<div class="js-src">日誌助理 · 讀：日誌、物件、專案、決策</div>`;
  const pins = JA.lines.length ? JA.lines : ['b14', 'b15', 'b16'].filter(id => (journals.team.yz?.[TODAY]?.blocks || []).some(b => b.id === id)).map(bid => ({ day: TODAY, author: 'yz', bid }));
  const pin = pins.length ? `<div class="js-pin" data-js-pin>${svg('link', 12)}<span>${esc(jsPinLabel(pins))}</span></div>` : '';
  const [u, a] = jxDemoMsgs();
  const byCite = jaCiteMap(a);
  const ans = jaFormat(a.text, c => byCite[c] ? jaCiteChip(byCite[c]) : '');
  return head + pin + `<div class="ja-thread js-ai-thread jx-demo-ai" id="jaThread" data-jx-demo-ai>
      <div class="ja-msg ja-u"><div class="ja-bubble">${esc(u.text)}</div></div>
      <div class="ja-msg ja-a"><div class="ja-ans">${ans}</div>
        <div class="ja-acts"><span class="chip c-w" title="預覽模式沒有接上 AI：這是一段示範回答">示範</span><button type="button" class="btn sm" data-jx-copy ${bind('click', () => jxDemoCopy())}>${svg('copy', 12)} 複製</button><button type="button" class="btn sm" data-jx-save ${bind('click', () => jxDemoSave())}>${svg('journal', 12)} 存進今天的日誌</button></div>
        ${jxDemoPropHtml()}</div>
    </div>
    <div class="ja-comp jx-comp"><textarea rows="1" disabled aria-label="繼續問" placeholder="繼續問…（@ 引用物件、附檔）" title="預覽模式不能送出；正式站在這裡繼續問"></textarea></div>
    <div class="js-ai-f"><button type="button" class="jd-link" data-js-ai-full ${bind('click', () => { saveJournalDraft(); nav('ai', JA_TAB); })}>在 AI 模組開啟（模型、附件、看過的資料）</button></div>`;
};

/* ------------------------------------------------------------------ */
/* J-14 收工：收工分頁只放收工清單                                        */
/* ------------------------------------------------------------------ */
/* 「我收工了」（⌘K、膠囊、再檢查一次）叫出來的收工分頁＝after J-14：只有收工清單。
   收工前 30 分自動換成收工分頁時，清單在上、今天的節奏與統計照舊接在下面（既有行為，各檢查依真實時鐘跑）。 */
const jxBaseTodayPane = jdTodayPane;
jdTodayPane = function (close = '') {
  if (S.jday === TODAY && space === 'team' && JSH.closeOpen && jsCloseMode() && close) return close;
  return jxBaseTodayPane.apply(this, arguments);
};

/* ------------------------------------------------------------------ */
/* J-15 私人日誌：底部說明、複製到圓展日誌                                 */
/* ------------------------------------------------------------------ */
function jxPeersShort() { return Object.keys(DB.people).filter(w => w !== DB.me).map(w => jcShort(w)).join('、') || '同事'; }
jsPrivCanvas = function () {
  const d = jdoc();
  const blocks = d.blocks.map(ebHtml).join('');
  return `<section class="jc-col js-priv" id="jcMine" data-author="${DB.me}" data-js-private>
    <div class="jc-col-h doc-bar">${rqAv(DB.me, 'md')}<b>${esc(jcShort(DB.me))} · 私人日誌</b><span class="js-lockic" title="只有你看得到" aria-label="只有你看得到">${svg('lock', 13)}</span><span class="sp"></span>
      <button class="btn sm jd-ico" aria-label="召喚" title="# 召喚物件" onclick="insertAt('#')">${svg('plus', 14)}</button><button class="btn sm jd-ico" aria-label="附件" title="上傳圖片、文件、音訊或影片" onclick="astOpenPicker('')">${svg('upload', 14)}</button></div>
    <div class="jc-col-b"><div class="doc" id="doc" onclick="docClick(event)" onkeydown="docKey(event)" oninput="docInput(event)" oncompositionstart="docComposeStart()" oncompositionend="docComposeEnd(event)">${blocks}</div>
      <div class="js-priv-note" data-js-priv-note>${svg('lock', 13)}<span>這一本只有你讀得到；${esc(jxPeersShort())} 與公司 AI 都看不到。要分享某一行，用「<button type="button" class="jd-link jx-copy-l" data-jx-copy-open ${bind('click', () => jxCopyOpen([]))}>複製到圓展日誌</button>」。</span></div></div></section>`;
};
/* 空白行的提示：私人日誌沒有 ?@ 與回覆追蹤 */
const JX_PH_TEAM = '寫點什麼…　# 物件　@ 提及　! 議題　/ 貼紙', JX_PH_PRIV = '寫點什麼…　# 物件　@ 提及　/ 貼紙（沒有 ?@ 與回覆追蹤）';
const jxBaseEbHtml = ebHtml;
ebHtml = function (b) {
  const html = jxBaseEbHtml.apply(this, arguments);
  return space === 'personal' && html.indexOf(JX_PH_TEAM) >= 0 ? html.split(JX_PH_TEAM).join(JX_PH_PRIV) : html;
};
/* 個人 AI 分頁：不寫儲存位置那句（存哪裡由第 35 輪決定，B3） */
const jxBasePaiPane = jsPaiPane;
jsPaiPane = function () {
  return jxBasePaiPane.apply(this, arguments).replace(/<span>對話只存在這個瀏覽器 · (最多 \d+ 則)<\/span>/, '<span>只讀你的私人資料 · $1</span>');
};

/** 一行私人日誌變成要複製的純文字：物件寫成「型別：名稱」，@、連結、附件、貼紙一律不帶。 */
function jxCopyText(b) {
  if (!b) return '';
  if (b.t === 'obj' && b.obj) {
    const [nm] = jcObjChip(b.obj);
    // 找不到的物件（被刪掉的附件、文件物件）只寫「附件（已刪除）」，不寫成「已刪除：已刪除」
    if (nm === '已刪除') return (JX_GONE[b.obj.ty] || '物件') + '（已刪除）';
    return nm + '：' + jcObjName(b.obj);
  }
  if (!TEXTY(b.t)) return '';
  return String(b.text || '').replace(/\s+/g, ' ').trim();
}
const JX_GONE = { asset: '附件', link: '連結', doc_object: '文件物件' };
/** 一次最多複製幾行（逐行、本人手動；伺服器另有每筆命令 200 列、512KB 上限兜底）。 */
const JX_COPY_MAX = 200;
function jxCopyable() { return (jdoc()?.blocks || []).filter(b => jxCopyText(b)); }
function jxCopyBlock(b) {
  const keep = ['p', 'h1', 'h2', 'h3', 'todo', 'quote', 'bullet'];
  const t = b.t === 'obj' ? 'p' : keep.includes(b.t) ? b.t : 'p';
  return { id: newBid(), t, ind: Math.min(5, Math.max(0, b.ind || 0)), text: jxCopyText(b), ...(t === 'todo' ? { done: !!b.done } : {}) };
}
/** ids：預先勾好的行（區塊選單、選取列）；空的就全部不勾，讓本人一行一行選。 */
function jxCopyOpen(ids) {
  if (space !== 'personal') return;
  syncAll();
  saveJournalDraft();
  const day = S.jday;
  JX.copy = { day, ids: new Set(ids || []) };
  const rows = jxCopyable();
  if (!rows.length) return toast('這一頁還沒有可以複製的內容');
  openModal('複製到圓展日誌', `會落在 <b>${esc(jdMD(day))} ${esc(jcWeek(day))} 圓展日誌 · 你的欄</b>（那天最後一行之後）。只複製文字：物件寫成名稱，@、連結、附件與貼紙不帶；之後兩邊不連動，這裡的原文不變。`,
    `<div class="jx-copy-list" role="group" aria-label="要複製的行">${rows.map(b => `<label class="jx-copy-r"><input type="checkbox" data-jx-copy-id="${esc(b.id)}" ${JX.copy.ids.has(b.id) ? 'checked' : ''} ${bind('change', (event, element) => { if (element.checked) JX.copy.ids.add(b.id); else JX.copy.ids.delete(b.id); jxCopyPaintFoot(); })}><span class="jx-copy-t${/^h[1-3]$/.test(b.t) ? ' h' : ''}">${esc(jxCopyText(b))}</span></label>`).join('')}</div>`,
    `<button class="btn" ${bind('click', () => { JX.copy = null; closeModal(); })}>取消</button><button class="btn pri" data-jx-copy-go ${bind('click', () => jxCopyRun())}>複製</button>`);
  jxCopyPaintFoot();
}
function jxCopyPaintFoot() {
  const btn = root.querySelector('[data-jx-copy-go]');
  if (!btn || !JX.copy) return;
  const n = JX.copy.ids.size;
  btn.disabled = !n || n > JX_COPY_MAX;
  btn.textContent = n > JX_COPY_MAX ? `一次最多 ${JX_COPY_MAX} 行` : n ? `複製 ${n} 行` : '先勾要複製的行';
}
function jxCopyRun() {
  const c = JX.copy;
  if (!c || !c.ids.size || c.ids.size > JX_COPY_MAX || space !== 'personal') return;
  // 對話框開著時換了日子：仍然讀「打開時那一天」的私人頁，落在同一天（不會寫到別天）
  const page = (journals.personal && journals.personal[DB.me] && journals.personal[DB.me][c.day]) || (S.jday === c.day ? jdoc() : null);
  const src = ((page && page.blocks) || []).filter(b => c.ids.has(b.id) && jxCopyText(b)).slice(0, JX_COPY_MAX);
  if (!src.length) return;
  const copies = src.map(jxCopyBlock), day = c.day;
  JX.copy = null;
  closeModal();
  // 複製不是連動：不回傳「連動」清單（commit 的提示才不會寫「連動 N 處」），結果用一句話講清楚
  commit('create', '日誌', '複製到圓展日誌', () => {
    const book = journals.team[DB.me] || (journals.team[DB.me] = {});
    const d = book[day] || (book[day] = { title: day, blocks: [] });
    let at = d.blocks.length;
    while (at > 0 && jxBlank(d.blocks[at - 1])) at--;
    d.blocks.splice(at, 0, ...copies);
    return [];
  });
  // commit 自己的通用提示（「新增 日誌 …」）換成這一句
  $('#toasts')?.lastElementChild?.remove();
  toast(`已複製 ${copies.length} 行到 ${esc(jdMD(day))} 圓展日誌（你的欄）`);
}
/* 區塊選單（點行首把手）：私人日誌多一個「複製到圓展日誌」 */
const jxBaseBlockMenu = blockMenu;
blockMenu = function (id) {
  const out = jxBaseBlockMenu.apply(this, arguments);
  if (space !== 'personal') return out;
  const b = (jdoc()?.blocks || []).find(x => x.id === id);
  const body = root.querySelector('#mBody');
  if (!b || !jxCopyText(b) || !body) return out;
  body.insertAdjacentHTML('beforeend', `<div class="chipset jx-copy-chip"><button type="button" data-jx-copy-line ${bind('click', () => { closeModal(); jxCopyOpen([id]); })}>${svg('copy', 12)} 複製到圓展日誌</button></div>`);
  return out;
};
/* 選取多行的浮動列：私人日誌多一顆「複製到圓展日誌」 */
const jxBaseSelAsk = jaPaintSelAsk;
jaPaintSelAsk = function () {
  jxBaseSelAsk.apply(this, arguments);
  if (space !== 'personal') return;
  const bar = root.querySelector('#jsSelBar.on');
  if (!bar || bar.querySelector('[data-js-sel="share"]')) return;
  bar.querySelector('.js-sel-more')?.insertAdjacentHTML('beforebegin', `<button type="button" data-js-sel="share">${svg('copy', 13)}<span>複製到圓展日誌</span></button>`);
};
const jxBaseSelRun = jsSelRun;
jsSelRun = function (k) {
  if (k !== 'share') return jxBaseSelRun.apply(this, arguments);
  const ids = jsSelBlocks().filter(b => jxCopyText(b)).map(b => b.id);
  msClear();
  jxCopyOpen(ids);
};

/* ------------------------------------------------------------------ */
/* J-16 成員視角：自己問的逾期寫「你在等」                                 */
/* ------------------------------------------------------------------ */
const jxBaseLinePills = rqLinePills;
rqLinePills = function (b) {
  const html = jxBaseLinePills.apply(this, arguments);
  const r = b && b.req && rqFind(b.req);
  if (!r || S.wb !== 'journal' || r.from !== DB.me || r.firstReplyAt || r.resolvedAt || r.kind === 'decision' || rqState(r) !== 'late') return html;
  const was = rqClock(r, r.seenAt ? '已讀' : '');
  return was && html.indexOf(was) >= 0 ? html.replace(was, rqClock(r, (r.seenAt ? '已讀 · ' : '') + '你在等')) : html;
};

/* ------------------------------------------------------------------ */
/* J-17 手機：一列日期、位置抽屜、日期底部抽屜                             */
/* ------------------------------------------------------------------ */
function jxMob() { return S.wb === 'journal' && space === 'team' && S.tab === 0 && jsPhone(); }
const jxBaseCap = jdCapHtml;
jdCapHtml = function () {
  if (!jsPhone() || S.jday !== TODAY || space !== 'team') return jxBaseCap.apply(this, arguments);
  const start = jcStartAt(DB.me, S.jday), n = jdTips().length;
  const label = (start ? start + ' 開始' : '尚未開始') + (n ? ' · 小提示 ' + n : '');
  return `<button type="button" class="jd-cap jx-cap${start ? ' on' : ''}" data-jd-cap data-jx-cap aria-label="${esc(label)}：打開今天" ${jdKeep()} ${bind('click', () => jsMobSet('today'))}>${esc(label)}</button>`;
};
/* 同事分頁：手機沒有 hover，「點一下在這行下方留言」的提示不掛（重畫右側時也一樣） */
const jxBasePeerBlock = jcPeerBlock;
jcPeerBlock = function () {
  const html = jxBasePeerBlock.apply(this, arguments);
  return jsPhone() ? html.replace(' title="點一下在這行下方留言"', '') : html;
};
/* 位置抽屜（A1：換模組、換日誌頁、搜尋、換空間；全域列在手機日誌收起） */
function jxLocHtml() {
  if (!JX.loc) return '';
  const mods = [...root.querySelectorAll('.gs-rail #rail .rail-i')].map((el, i) => ({ i, label: el.getAttribute('aria-label') || el.textContent.trim(), on: el.classList.contains('on'), badge: el.querySelector('.bdg')?.textContent || '' }));
  const pages = ['今天', '回顧', '物件索引', '團隊'];
  return `<div class="jx-loc-bd" data-jx-loc-bd ${bind('click', () => jxLocToggle(false))}></div>
  <div class="jx-loc" role="dialog" aria-label="位置" data-jx-loc>
    <div class="jx-grab" aria-hidden="true"></div>
    <div class="jx-loc-h">日誌 · ${esc(pages[S.tab] || '今天')}</div>
    <div class="jx-loc-g" role="group" aria-label="模組">${mods.map(m => `<button type="button" class="${m.on ? 'on' : ''}" data-jx-mod="${m.i}" ${bind('click', () => { jxLocToggle(false); root.querySelectorAll('.gs-rail #rail .rail-i')[m.i]?.click(); })}>${esc(m.label)}${m.badge ? `<em>${esc(m.badge)}</em>` : ''}</button>`).join('')}</div>
    <div class="jx-loc-t">日誌</div>
    <div class="jx-loc-g" role="group" aria-label="日誌的頁">${pages.map((p, i) => `<button type="button" class="${S.tab === i ? 'on' : ''}" data-jx-page="${i}" ${bind('click', () => { jxLocToggle(false); setTab(i); })}>${esc(p)}</button>`).join('')}</div>
    <div class="jx-loc-a"><button type="button" class="btn sm" data-jx-search ${bind('click', () => { jxLocToggle(false); root.querySelector('.gs-tools .omni')?.click(); })}>${svg('search', 13)} 搜尋</button><button type="button" class="btn sm" data-jx-private ${bind('click', () => { jxLocToggle(false); switchSpace('personal'); })}>${svg('lock', 12)} 個人空間</button></div>
    <div class="jx-loc-a jx-loc-x"><button type="button" class="btn sm" data-jx-notice ${bind('click', () => { jxLocToggle(false); root.querySelector('#noticeBtn')?.click(); })}>${svg('bell', 13)} 通知${(n => (n && n !== '0' ? `<em class="jx-loc-n">${esc(n)}</em>` : ''))((root.querySelector('#noticeN') || {}).textContent || '')}</button><button type="button" class="btn sm" data-jx-acct ${bind('click', () => { jxLocToggle(false); root.querySelector('#userBtn')?.click(); })}><span class="av ${(ME() || {}).cls || ''} jx-loc-av">${esc((ME() || {}).s || '')}</span> ${esc(person(DB.me))} · 帳號</button></div>
  </div>`;
}
function jxLocToggle(on) {
  JX.loc = on == null ? !JX.loc : !!on;
  root.querySelectorAll('[data-jx-loc],[data-jx-loc-bd]').forEach(el => el.remove());
  if (JX.loc) (root.querySelector('.main') || root).insertAdjacentHTML('beforeend', jxLocHtml());
  jxPlaceSheet(root.querySelector('[data-jx-loc]'), root.querySelector('[data-jx-loc-bd]'));
}
/** 主畫面捲動區有 backdrop-filter，fixed 相對的是它、不是視窗：先量出那個容器，再換算成貼在視窗底部。 */
function jxPlaceSheet(el, bd) {
  const w = doc.defaultView;
  if (!el || !w) return;
  const vh = w.innerHeight || 800, vw = w.innerWidth || 375;
  for (const x of [el, bd]) if (x) { x.style.setProperty('top', '0px', 'important'); x.style.setProperty('left', '0px', 'important'); }
  const cb = el.getBoundingClientRect();
  if (bd) { bd.style.setProperty('top', -cb.top + 'px', 'important'); bd.style.setProperty('left', -cb.left + 'px', 'important'); bd.style.setProperty('width', vw + 'px', 'important'); bd.style.setProperty('height', vh + 'px', 'important'); }
  const h = Math.min(Math.max(el.scrollHeight, 280), Math.round(vh * 0.88));
  el.style.setProperty('left', -cb.left + 'px', 'important');
  el.style.setProperty('width', vw + 'px', 'important');
  el.style.setProperty('max-height', h + 'px', 'important');
  el.style.setProperty('top', (vh - h - cb.top) + 'px', 'important');
  el.dataset.jsPlaced = Math.round(vh - h) + ',' + vh;
}
/* 日期：底部抽屜 —— 把手、跳到哪一天、週條（週日到週六，左右滑換週）、往上拉看整月、跳到…、最近兩天、回到今天 */
const jxBasePicker = jcPickerHtml;
jcPickerHtml = function () {
  const html = jxBasePicker.apply(this, arguments);
  if (!html || !jsPhone()) return html;
  // 週條週一起算，和回顧「本週」（Owner #58 日曆週＝週一～週日）一致
  const anchor = JX.wk || S.jday;
  const sun = jxWeekMon(anchor);
  const days = [0, 1, 2, 3, 4, 5, 6].map(i => dadd(sun, i));
  const strip = `<div class="jx-wk-h" aria-hidden="true">${days.map(d => `<span>${jcWeek(d).slice(1)}</span>`).join('')}</div>
    <div class="jx-wk" role="group" aria-label="這一週" data-jx-wk="${sun}">${days.map(d => { const by = jdWrittenBy(d); return `<button type="button" class="${d === S.jday ? 'on' : ''}${d === TODAY ? ' today' : ''}" data-jx-wday="${d}" aria-label="${d} ${jcWeek(d)}${by.length ? ' · ' + by.map(w => jcShort(w)).join('、') + '寫過' : ''}" ${bind('click', () => { JX.wk = ''; JX.month = false; jcPickDay(d); })}><b>${+d.slice(8, 10)}</b>${by.length ? `<span class="jd-dots${by.length > 1 ? ' both' : ''}">${by.map(w => `<i class="jd-dot ${DB.people[w]?.cls || ''}"></i>`).join('')}</span>` : '<span class="jd-dots"></span>'}</button>`; }).join('')}</div>
    <button type="button" class="jx-hint" data-jx-month aria-expanded="${JX.month}" ${bind('click', () => { JX.month = !JX.month; render(); })}>左右滑換週 · ${JX.month ? '收起整月' : '往上拉看整月'}</button>`;
  const recent = [1, 2].map(n => dadd(TODAY, -n)).map(d => { const s = jdDaySummary(d); return `<button type="button" class="jx-recent" data-jx-recent="${d}" ${bind('click', () => { JX.wk = ''; jcPickDay(d); })}><b>${jdMD(d)} ${jcWeek(d)}</b><span>${esc(s.first ? s.first.slice(0, 24) : s.line)}</span></button>`; }).join('');
  const foot = `<div class="jx-recents">${recent}</div><div class="jx-sheet-f"><button type="button" class="btn pri" data-jx-today ${bind('click', () => { JX.wk = ''; JX.month = false; jcToday(); })}>回到今天</button></div>`;
  return html
    .replace('<div class="jc-dp" id="jcPicker"', `<div class="jc-dp jx-sheet${JX.month ? ' jx-month' : ''}" data-jx-sheet id="jcPicker"`)
    .replace(/(<div class="jc-dp jx-sheet[^>]*>)/, `$1<div class="jx-grab" data-jx-grab aria-hidden="true"></div><div class="jx-sh-t">跳到哪一天</div>${strip}`)
    .replace(/<\/div>\s*$/, foot + '</div>');
};
/* journal-shell 的手機抽屜定位（貼在上方）換成貼在底部 */
jsPlacePicker = function () {
  const el = root.querySelector('#jcPicker');
  if (!el) return;
  if (!jsPhone()) { ['top', 'left', 'width', 'max-height'].forEach(k => el.style.removeProperty(k)); return; }
  jxPlaceSheet(el, root.querySelector('.jc-dp-bd'));
};
/* 週條左右滑換週、抽屜往上拉看整月 */
root.addEventListener('touchstart', e => {
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  const sheet = t && t.closest && t.closest('[data-jx-sheet]');
  if (!sheet) return;
  const p = e.touches[0];
  JX.swipe = { x: p.clientX, y: p.clientY, wk: !!t.closest('.jx-wk') };
}, { passive: true, signal: controller.signal });
root.addEventListener('touchend', e => {
  const s = JX.swipe;
  JX.swipe = null;
  if (!s) return;
  const p = e.changedTouches[0], dx = p.clientX - s.x, dy = p.clientY - s.y;
  if (s.wk && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { JX.wk = dadd(JX.wk || S.jday, dx < 0 ? 7 : -7); render(); return; }
  if (dy < -40 && Math.abs(dy) > Math.abs(dx) && !JX.month) { JX.month = true; render(); return; }
  if (dy > 60 && Math.abs(dy) > Math.abs(dx) && JX.month) { JX.month = false; render(); }
}, { passive: true, signal: controller.signal });
/* 關日曆時忘掉換過的週 */
const jxBaseClosePicker = jcClosePicker;
jcClosePicker = function () { JX.wk = ''; JX.month = false; return jxBaseClosePicker.apply(this, arguments); };

const jxBaseEnhance = enhanceView;
enhanceView = function () {
  jxBaseEnhance.apply(this, arguments);
  const mob = jxMob();
  root.classList.toggle('jx-mob', mob);
  root.querySelectorAll('.jx-loc-b').forEach(e => e.remove());
  if (!mob) { if (JX.loc) { JX.loc = false; root.querySelectorAll('[data-jx-loc],[data-jx-loc-bd]').forEach(el => el.remove()); } return; }
  const date = root.querySelector('#jcDate');
  const b = date && date.querySelector(':scope > b');
  // 手機只寫「9/12 週六」：完整日期留在前面（其他功能讀它），畫面只顯示短的那一段
  if (b && !b.querySelector('.jx-d-full')) b.innerHTML = `<span class="jx-d-full">${esc(b.textContent)}</span><span class="jx-d-short">${esc(jdMD(S.jday) + ' ' + jcWeek(S.jday))}</span>`;
  date?.insertAdjacentHTML('afterbegin', `<button type="button" class="btn sm jx-loc-b" aria-haspopup="dialog" aria-expanded="${JX.loc}" aria-label="日誌：換模組、換頁" data-jx-loc-open ${bind('click', () => jxLocToggle())}>日誌 ${svg('chevronDown', 12)}</button>`);
  if (JX.loc) jxLocToggle(true);
};
