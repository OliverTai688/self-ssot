/* ==================================================================
   專案其餘介面（下）：Evidence Repo（P-14）、會議（P-15）、聊天頻道（P-16）、議題串（P-17）、
   成員看到的財務（P-20-b）
   新版介面第 11 輪（PLN-077 · docx 第 7 章）

   P-14：結構表（README、CHANGELOG、01～06 資料夾；缺的那一列紅字）＋右側 結案檢查｜待歸檔｜AI；
     凍結 v1.0 在全部通過前是灰的。視圖列 結構｜版本。寫入沿用既有 formReadme／formRepoFile／
     archivePending／freezeRepo（同一條 commit 管線）。
   P-15：會議一張表（篩選：缺結論、四件套不齊、有未完成待辦）＋右側 會議｜四件套｜待辦。
     結論就地寫（離開或 ⌘Enter 存）；「從摘要起草結論」＝紫色草稿，按「採用」才寫入。
     四件套每格可拖檔上傳；待辦 Enter 新增（擋注音組字）、勾選、刪除、轉任務。新增會議＝檢查器新建狀態。
   P-16：左樹「對話」下列頻道；訊息 hover 工具列 轉任務｜加備註｜開議題；右側 頻道｜附件｜AI，名稱與說明就地改。
   P-17：議題表（狀態、訊息、檔案、最後、提醒「有結論未回寫」）＋右側 議題｜收尾｜AI；收尾五欄
     （問題、決定、理由、檔案、下一步）先放草稿（紫色星號、hover 引用原話），人確認後「收尾並寫入決策帳本」。
   P-20-b：成員的財務分頁只看已確認數字與自己的獎金，每列標來源；確認層（RES-048）第 15 輪接上前
     顯示「沒有資料」，不在這裡計算或改寫財務資料（Owner #2）。

   草稿的資料契約（第 18 輪 ai/drafts 上 main 前不呼叫模型；伺服器接上後回同一形狀、source='ai'）：
     會議：{ text, source:'rule'|'ai', quote:{ ref, name, line } }
     議題收尾：{ q, dec, why, files, next } 每欄 { text, source, quote:{ who, ts, text } }
   ================================================================== */

S.pmt = S.pmt || { mt: { f: 'all', tab: 'meet', draft: {} }, ch: { tab: 'channel' }, th: { tab: 'close', edits: {}, sel: '' }, ev: { tab: 'check', view: 'tree' }, fin: { tab: 'docs' } };

const pmtBtn = pmrBtn;
const pmtSeg = pmrSeg;

/* ---------- 示範資料（只在示範站，資料庫模式一列都不產生） ---------- */
(function pmtSeedDemo() {
  if (OP_LIVE || !DB.projects.length) return;
  const a = DB.projects[0];
  const sum = (DB.assets || []).find(x => x.id === 'AST-DEMO-9');
  if (sum && !sum.text) sum.text = '驗收前確認摘要\n1. 客戶同意 28 個帳號依部門分 5 群，驗收報告的帳號數以 9/10 組織圖為準。\n2. 決定 9/15 前客戶簽回驗收單。\n3. 問卷回收 21/28，剩下的由 Lily 週一再催。';
  if (!(DB.threads || []).some(t => t.p === a.id)) {
    DB.threads = DB.threads || [];
    DB.threads.push({
      id: 'TH-PM-1', p: a.id, t: '導入設定討論', closed: false, close: null,
      msgs: [
        { w: 'lily', ts: '09-02 10:12', x: '28 個帳號的群組要怎麼分？' },
        { w: 'yz', ts: '09-02 11:40', x: '依部門，共 5 群，對應客戶組織圖，權限比較好管。' },
        { w: 'lily', ts: '09-03 16:05', x: '已建立，截圖在附件。這樣就算完成了吧？下一步要把群組寫進驗收報告。' }
      ],
      files: ['群組設定.png', '帳號清單.xlsx', '驗收單.pdf']
    });
  }
})();

/* ================================================================== */
/* P-14 Evidence Repo                                                  */
/* ================================================================== */
const PMT_DIR_NOTE = { '01_contract': '合約與確認文件', '02_discovery': '訪談與需求', '03_delivery': '交付物', '04_evidence': '驗收證據', '05_finance': '成本明細', '06_retro': '結案回顧' };
function pmtRetroForm(pid) {
  const r = DB.repos[pid];
  if (!r) return;
  if (r.frozen) return toast('此版本已凍結，無法修改；請建立新版本');
  openForm({
    crumb: 'Evidence',
    title: '寫結案回顧',
    sub: '這個案子做了什麼、證據在哪、學到什麼',
    fields: [{ k: 'note', label: '結案回顧', type: 'textarea', rows: 8, req: true, ph: '做得好的、可以更好的、下次一開始就要做的' }],
    values: { note: '' },
    effects: ['06_retro 多一份結案回顧', '結案檢查「結案回顧已撰寫」→ 通過'],
    onSave: v => {
      commit('create', 'Evidence 檔案', '結案回顧.md', () => {
        r.tree.push({ f: '結案回顧.md', dir: '06_retro', note: String(v.note).trim().slice(0, 200), ok: true });
        return ['06_retro +1 個檔案', '結案檢查「結案回顧已撰寫」→ <b>通過</b>'];
      }, () => r.tree.pop());
    }
  });
}
function pmtEvidence(p) {
  const r = DB.repos[p.id];
  if (!r)
    return `<div class="ssot-split pmf"><div class="ssot-main">${pmEmpty('這個專案還沒有 Evidence Repo。結案時把合約、交付、驗收證據、成本與回顧收成一份，凍結成 v1.0。', pmrCanEdit(p) ? pmtBtn(`${svg('plus', 13)} 建立 Evidence Repo`, () => ensureRepo(p.id), 'btn pri', 'data-pmt-ev-new') : '')}</div></div>`;
  const ev = S.pmt.ev;
  const can = pmrCanEdit(p) && !r.frozen;
  const files = dir => r.tree.filter(f => f.dir === dir);
  const readme = String(r.readme || '').trim();
  const row = (key, ic, path, sub, note, st, tone, act, warn, list) =>
    `<tr data-pmt-ev="${esc(key)}" class="${warn ? 'pmt-miss' : ''}" ${act ? bind('click', () => act()) : ''}><td><span class="pmt-path">${svg(ic, 14)}<span><b>${esc(path)}</b>${
      list && list.length ? `<em class="tree pmt-ftree" title="${esc(sub)}">${list.map(f => `<span class="f">${esc(f.f)}</span>`).join('<span aria-hidden="true"> · </span>')}</em>` : `<em title="${esc(sub)}">${esc(sub)}</em>`
    }</span></span></td><td class="${warn ? 'crit' : ''}">${esc(note)}</td><td>${st ? `<span class="ssot-st ${tone}">${esc(st)}</span>` : '<span class="ssot-dim">—</span>'}</td></tr>`;
  const rows = [
    row('readme', 'file', 'README.md', '專案敘事', readme ? pmCut(readme.split('\n')[0], 26) : '待撰寫', readme ? '已寫' : '待寫', readme ? 'ok' : 'warn', can ? () => formReadme(p.id) : null, !readme),
    row('changelog', 'file', 'CHANGELOG.md', '自動生成', '自動生成', '自動', 'muted', null, false),
    ...REPO_DIRS.filter(Boolean).map(dir => {
      const list = files(dir);
      const names = list.map(f => f.f).join(' · ');
      const note = list.map(f => f.note).filter(Boolean)[0] || '';
      const missing = dir === '06_retro' && !list.length;
      const st = missing ? '缺' : !list.length ? '' : list.some(f => f.ok) ? '已確認' : '已放';
      return row(dir, 'folder', dir + '/', names || PMT_DIR_NOTE[dir], missing ? '還沒寫' : note, st, missing ? 'danger' : st === '已確認' ? 'ok' : 'muted', missing && can ? () => pmtRetroForm(p.id) : null, missing, list);
    })
  ].join('');
  const versions = (r.versions || []).map(v => `${v.v} ${v.t}${v.st === 'now' ? '（now）' : ''}`).join(' → ');
  const head = `<div class="pmt-ev-h"><h2>Evidence Repo</h2><span class="ssot-chip muted">${esc((p.no || p.id) + ' · ' + r.version + (r.frozen ? ' 已凍結' : ' 整理中'))}</span><span class="pmd-sp"></span>${can ? pmtBtn('加入檔案', () => formRepoFile(p.id), 'btn sm', 'data-pmt-ev-add') : ''}</div><div class="ssot-dim pmt-ev-s">結案時凍結成 v1.0：這個案子做了什麼、證據在哪、學到什麼</div>`;
  const main =
    ev.view === 'ver'
      ? `${head}<div class="ssot-tbl-wrap"><table class="ssot-tbl" aria-label="版本"><thead><tr><th>版本</th><th>說明</th><th>狀態</th></tr></thead><tbody>${(r.versions || []).map(v => `<tr><td class="mono">${esc(v.v)}</td><td>${esc(v.t)}</td><td><span class="ssot-st ${v.st === 'now' ? 'pri' : 'muted'}">${v.st === 'now' ? '目前' : '過去'}</span></td></tr>`).join('')}</tbody></table></div>`
      : `${head}<div class="ssot-tbl-wrap"><table class="ssot-tbl pmt-ev-t" aria-label="Evidence Repo 結構"><thead><tr><th>路徑</th><th>說明</th><th>狀態</th></tr></thead><tbody>${rows}</tbody></table></div><div class="ssot-dim pmt-ver" data-pmt-ver>版本：${esc(versions)}</div>`;
  const checks = repoChecks(p.id);
  const passed = checks.filter(c => c[1]).length;
  const fix = { 'README 已寫': () => formReadme(p.id), 驗收證據存在: () => formRepoFile(p.id), 成本明細已提供乙方: () => formRepoFile(p.id), 結案回顧已撰寫: () => pmtRetroForm(p.id) };
  const pending = r.pending || [];
  const pendHtml = pending.length
    ? pending
        .map((x, i) => `<div class="pmt-pend" data-pmt-pend="${i}"><div><b>${esc(x.what)}</b><em>${esc(x.src)} → ${esc(x.to)}</em></div>${can ? pmtBtn('歸檔', () => archivePending(p.id, i), 'btn sm pmr-act', 'data-pmt-archive') : ''}</div>`)
        .join('')
    : '<div class="ssot-dim pmd-none">沒有待歸檔的東西</div>';
  const tab = ev.tab === 'pend' ? 'pend' : ev.tab === 'ai' ? 'ai' : 'check';
  const seg = pmtSeg([['check', '結案檢查'], ['pend', '待歸檔' + (pending.length ? ' ' + pending.length : '')], ['ai', 'AI']], tab, k => ((ev.tab = k), render()));
  const checkHtml = `<h4 class="pmr-it">結案檢查 ${passed} / ${checks.length}</h4><div class="pmt-checks">${checks
    .map(([label, ok]) => `<div class="pmt-ck ${ok ? 'ok' : 'bad'}" data-pmt-check="${esc(label)}">${svg(ok ? 'check' : 'flag', 13)}<span>${esc(label)}</span></div>`)
    .join('')}</div>${checks
    .filter(c => !c[1] && fix[c[0]] && can)
    .slice(0, 1)
    .map(c => pmtBtn(`${svg('file', 12)} ${c[0] === '結案回顧已撰寫' ? '寫結案回顧' : c[0] === 'README 已寫' ? '寫 README' : '加入檔案'}`, () => fix[c[0]](), 'pmd-link pmt-fix', 'data-pmt-fix'))
    .join('')}
    <button type="button" class="pmt-freeze" data-pmt-freeze ${passed < checks.length || r.frozen || !pmrCanEdit(p) ? 'disabled' : ''} ${bind('click', () => freezeRepo(p.id))}>${r.frozen ? '已凍結 ' + esc(r.version) : `標記 v1.0 · 凍結${passed < checks.length ? '（還有 ' + (checks.length - passed) + ' 項未通過）' : ''}`}</button>
    <div class="pmd-sec-h pmt-pend-h"><b>待歸檔</b></div>${pendHtml}`;
  const side = `<aside class="ssot-insp pmr-insp" aria-label="結案檢查" data-pmt-ev-side="${tab}">${seg}${tab === 'ai' ? pmrAiPanel('project', p.id, p.t) : tab === 'pend' ? pendHtml : checkHtml}</aside>`;
  return pmdSplit(main, side, 'pmt-ev');
}
/* Evidence 的視圖列（結構｜版本）放在麵包屑那一行右邊 */
const pmtBaseHead = pmHead;
pmHead = key => {
  const html = pmtBaseHead(key);
  if (key !== 'drive' || pmSub('drive') !== 'evidence' || !P(S.proj) || !DB.repos[S.proj]) return html;
  const ev = S.pmt.ev;
  const seg = `<span class="ssot-seg pmf-view" role="group" aria-label="檢視">${[['tree', '結構'], ['ver', '版本']].map(([k, nm]) => `<button type="button" class="${(ev.view || 'tree') === k ? 'on' : ''}" aria-pressed="${(ev.view || 'tree') === k}" data-pmt-ev-view="${k}" ${bind('click', () => ((ev.view = k), render()))}>${nm}</button>`).join('')}</span>`;
  return html.replace(/<\/div>\s*$/, seg + '</div>');
};

/* ================================================================== */
/* P-15 會議                                                           */
/* ================================================================== */
PM_SUBS.meeting = [['table', '表格'], ['time', '時間軸']];
const pmtTodos = o => (Array.isArray(o.prep) ? o.prep : []).filter(x => x.kind !== 'decision');
const pmtNoRecap = o => o.onDate <= TODAY && !String(o.recap || '').trim();
/** 誰能改會議欄位（結論、時間、參與者…）：負責人、建立的人、參加的人、專案帶領人；推導出來的不能改。 */
function pmtCanMeeting(o) {
  if (!o || o.derivedFrom) return false;
  return isOwner() || editable(o) || (o.actorIds || []).includes(DB.me) || pmCanEditProject(P(o.projectId));
}
function pmtSetMeeting(o, patch, label) {
  if (o && o.derivedFrom) return opGuard(o);
  if (!pmtCanMeeting(o)) return deny();
  const keys = Object.keys(patch).filter(k => JSON.stringify(o[k] ?? '') !== JSON.stringify(patch[k]));
  if (!keys.length) return;
  const before = {};
  keys.forEach(k => (before[k] = o[k]));
  commit('update', '會議', o.title, () => {
    keys.forEach(k => (o[k] = patch[k]));
    return [`${esc(label)}已更新`];
  }, () => Object.assign(o, before));
}
/** 規則草稿：摘要（沒有就完整紀錄）裡寫到「決定／同意／確認／結論」的句子優先，最多三句。 */
function pmtRecapDraft(o) {
  const files = o.folderId ? pmAssetsIn(o.folderId) : [];
  const src = files.find(a => pmKitOf(a) === 'summary' && String(a.text || '').trim()) || files.find(a => pmKitOf(a) === 'minutes' && String(a.text || '').trim());
  if (!src) return { err: files.some(a => pmKitOf(a) === 'summary') ? '摘要檔還沒抽出文字，沒有可以起草的內容' : '這場會議還沒有摘要或完整紀錄' };
  const lines = String(src.text)
    .split(/\n+/)
    .map(s => s.replace(/^\s*([-*·•]|\d+[.、)])\s*/, '').trim())
    .filter(s => s.length >= 6 && !/摘要$/.test(s));
  const key = lines.filter(s => /決定|同意|確認|結論|共識|定案|以.*為準/.test(s));
  const pick = (key.length ? key : lines).slice(0, 3);
  if (!pick.length) return { err: '摘要裡沒有可以起草的句子' };
  return { text: pick.join('；'), source: 'rule', quote: { ref: src.id, name: src.name, line: pick[0] } };
}
/** 起草結論：先問 AI（物件 AI，只看這場會議看得到的資料）；示範站或 AI 拒絕時退回規則草稿並標明原因。 */
async function pmtRecapAsk(oid) {
  const mt = S.pmt.mt;
  const o = OCC(oid);
  if (!o) return;
  if (!OP_LIVE) {
    mt.draft[oid] = { ...pmtRecapDraft(o), fallback: '示範站不呼叫 AI' };
    return render();
  }
  mt.draft[oid] = { loading: true };
  render();
  // 第 20 輪：改走 ai/drafts 的 meeting_recap（原本借用物件 AI 的回答文字）
  const ai = await pmrAiDraftAct('meeting_recap', oid);
  if (!mt.draft[oid] || !mt.draft[oid].loading) return;
  const text = ai.text && !/^沒有依據/.test(ai.text) ? ai.text.replace(/^結論\s*[:：]\s*/, '').slice(0, 600) : '';
  mt.draft[oid] = text ? { text, source: 'ai', quote: { ref: '', name: '這場會議的摘要與紀錄', line: '' } } : { ...pmtRecapDraft(OCC(oid)), fallback: ai.err || 'AI 找不到依據' };
  if (active) render();
}
function pmtMeetingRows(p) {
  return pmMeetings(p.id).map(o => {
    const kit = pmKitState(o);
    const todos = pmtTodos(o);
    return { key: o.id, o, kit, todos, open: todos.filter(x => !x.done).length };
  });
}
PMV.meeting = function (p) {
  if (!p) return '';
  const mt = S.pmt.mt;
  const all = pmtMeetingRows(p);
  const chips = [
    ['all', '全部', () => true],
    ['norecap', '缺結論', r => pmtNoRecap(r.o)],
    ['kit', '四件套不齊', r => r.kit.have < 4],
    ['todo', '有未完成待辦', r => r.open > 0]
  ];
  const test = (chips.find(c => c[0] === mt.f) || chips[0])[2];
  const rows = all.filter(test);
  const sel = pmSel(p.id);
  const creating = S.pmr.mtNew === p.id && pmCanLinkTo(p);
  if (!creating && !rows.some(r => r.key === sel.meeting)) sel.meeting = (rows.find(r => pmtNoRecap(r.o)) || rows[0] || {}).key || '';
  const filters = ssotFilters({ id: 'pmtMt', chips: chips.map(([k, label, t]) => ({ label, count: all.filter(t).length, on: mt.f === k, onClick: () => ((mt.f = k), render()) })) });
  const cols = [
    { k: 'date', label: '日期', type: 'html', w: '70px', get: r => `<span class="mono">${esc(pmrMd(r.o.onDate))}</span>` },
    { k: 'title', label: '會議', type: 'html', get: r => `<b class="pmt-mt-t" title="${esc(r.o.title)}">${esc(r.o.title)}</b>` },
    // 第 42 輪畫面驗證（P-15 照 after）：參與者欄給固定寬度、最後才收（之前沒寬度、最先被收，1440 開檢查器就看不到）
    { k: 'who', label: '參與者', type: 'html', w: '112px', get: r => `<span class="pmt-who" title="${esc(pmMeetingPeople(r.o).join('、'))}">${esc(pmCut(pmMeetingPeople(r.o).join(' · '), 14) || '—')}</span>` },
    { k: 'kit', label: '四件套', type: 'status', w: '76px', get: r => ({ label: r.o.folderId ? r.kit.have + ' / 4' : '沒有資料夾', tone: !r.o.folderId ? 'muted' : r.kit.have === 4 ? 'ok' : 'warn' }) },
    // 第 42 輪畫面驗證：寬度不夠時結論先收（參與者欄要留著）
    { k: 'recap', label: '結論', type: 'html', opt: true, priority: 0, get: r => (pmtNoRecap(r.o) ? '<span class="crit" data-pmt-norecap>還沒寫</span>' : `<span title="${esc(r.o.recap || '')}">${esc(pmCut(r.o.recap || (r.o.onDate > TODAY ? '還沒開' : ''), 22) || '—')}</span>`) },
    { k: 'todo', label: '待辦', type: 'html', w: '56px', get: r => (r.todos.length ? `${r.todos.filter(x => x.done).length}/${r.todos.length}` : '<span class="ssot-dim">—</span>') }
  ];
  const table = ssotTable({
    id: 'pmtMt',
    label: '會議',
    cols,
    rows,
    selected: creating ? '' : sel.meeting,
    empty: all.length ? '沒有符合篩選的會議' : '這個專案還沒有會議',
    onRow: r => ((sel.meeting = r.key), (S.pmr.mtNew = ''), render())
  });
  const next = pmMeetings(p.id).filter(o => o.onDate > TODAY).sort((a, b) => a.onDate.localeCompare(b.onDate))[0];
  // 新增會議＝建一筆掛在這個專案的活動（＋會議資料夾）：伺服器只收能整理這個專案的人（linkedProjectId／資料夾 SSOT-13），畫面同一條
  const canNew = pmCanLinkTo(p);
  const head = `<div class="pmt-mh"><span class="ssot-dim pmt-ev-s">一場會議一個資料夾；四件套＝錄音、逐字稿、完整紀錄、摘要</span><span class="pmd-sp"></span>${canNew ? pmtBtn(`${svg('plus', 13)} 新增會議`, () => ((S.pmr.mtNew = p.id), render()), 'btn pri', 'data-pmt-mt-new') : ''}</div>`;
  const foot = `<div class="ssot-dim pmt-ver">下一場：${next ? esc(pmrMd(next.onDate) + ' ' + next.title) : '還沒排。在營運新增客戶會議並連到這個專案，會出現在這裡。'}</div>`;
  const cur = creating ? null : rows.find(r => r.key === sel.meeting);
  const side = creating ? pmtMeetingNew(p) : cur ? pmtMeetingInsp(p, cur.o) : '';
  // 視圖列「時間軸」：同一批會議依日期排在一條線上，今天之後的標「未開」
  let month = '';
  const time = `<div class="pmt-tl" data-pmt-timeline>${rows
    .slice()
    .sort((a, b) => String(a.o.onDate).localeCompare(String(b.o.onDate)))
    .map(r => {
      const m = String(r.o.onDate).slice(0, 7);
      const sep = m !== month ? `<div class="pmt-tl-m">${esc(m.slice(0, 4) + ' 年 ' + Number(m.slice(5)) + ' 月')}</div>` : '';
      month = m;
      const st = r.o.onDate > TODAY ? ['未開', 'pri'] : pmtNoRecap(r.o) ? ['缺結論', 'danger'] : ['有結論', 'ok'];
      return sep + `<button type="button" class="pmt-tl-i${r.key === sel.meeting ? ' on' : ''}" data-pmt-tl="${esc(r.key)}" ${bind('click', () => ((sel.meeting = r.key), (S.pmr.mtNew = ''), render()))}><span class="pmt-tl-d mono">${esc(pmrMd(r.o.onDate))}</span><span class="pmt-tl-dot ${st[1]}"></span><span class="pmt-tl-t"><b>${esc(r.o.title)}</b><em>${esc([r.o.at, pmMeetingPeople(r.o).join('、'), r.o.folderId ? '四件套 ' + r.kit.have + '/4' : ''].filter(Boolean).join(' · '))}</em></span><span class="ssot-st ${st[1]}">${st[0]}</span></button>`;
    })
    .join('') || '<div class="ssot-dim pmd-none">沒有符合篩選的會議</div>'}</div>`;
  return pmdSplit(head + filters + (pmSub('meeting') === 'time' ? time : table) + foot, side, 'pmt-mt');
};
function pmtMeetingNew(p) {
  const d = (S.pmt.mtDraft = S.pmt.mtDraft || { title: '', onDate: TODAY, at: '', guests: '', place: '', actors: [DB.me], folder: !!pmRoot(p.id) });
  const live = key => bind('input', (event, element) => (d[key] = element.value));
  const people = PEOPLE_OPTS().map(([k, n]) => `<button type="button" class="pmr-chip${d.actors.includes(k) ? ' on' : ''}" aria-pressed="${d.actors.includes(k)}" ${bind('click', () => ((d.actors = d.actors.includes(k) ? d.actors.filter(x => x !== k) : [...d.actors, k]), render()))}>${esc(n)}</button>`).join('');
  return `<aside class="ssot-insp pmr-insp" aria-label="新增會議" data-pmt-mt-newform><div class="pmr-ih"><b class="pmr-ititle">新增會議</b><span class="pmd-sp"></span>${pmtBtn(svg('x', 13), () => ((S.pmr.mtNew = ''), render()), 'pmf-ic', 'aria-label="取消"')}</div>
    ${pmrField('會議名稱 <i>*</i>', `<input id="pmtMtTitle" class="om-in" type="text" maxlength="80" value="${esc(d.title)}" placeholder="例如：期中檢視" aria-label="會議名稱" ${live('title')}>`)}
    <div class="pmr-grid">${pmrField('日期 <i>*</i>', `<input class="om-in" type="date" value="${esc(d.onDate)}" aria-label="日期" ${live('onDate')}>`)}${pmrField('時間', `<input class="om-in" type="text" maxlength="20" value="${esc(d.at)}" placeholder="14:00–15:30" aria-label="時間" ${live('at')}>`)}</div>
    ${pmrField('內部', `<span class="pmr-chips">${people}</span>`)}
    ${pmrField('外部', `<input class="om-in" type="text" maxlength="120" value="${esc(d.guests)}" placeholder="客戶窗口、顧問…，用頓號分開" aria-label="外部參與者" ${live('guests')}>`)}
    ${pmrField('地點', `<input class="om-in" type="text" maxlength="60" value="${esc(d.place)}" placeholder="客戶會議室／線上" aria-label="地點" ${live('place')}>`)}
    ${pmRoot(p.id) ? `<div class="pmr-row"><span class="pmr-fl">資料夾</span><span class="pmr-chips">${[[true, '建立資料夾'], [false, '先不建']].map(([v, n]) => `<button type="button" class="pmr-chip${d.folder === v ? ' on' : ''}" ${bind('click', () => ((d.folder = v), render()))}>${n}</button>`).join('')}</span></div>` : ''}
    <div class="pmr-foot"><span class="pmd-sp"></span>${pmtBtn('取消', () => ((S.pmr.mtNew = ''), render()), 'btn sm')}${pmtBtn('建立', () => pmtMeetingCreate(p), 'btn sm pri', 'data-pmt-mt-create')}</div></aside>`;
}
function pmtMeetingCreate(p) {
  if (!pmCanLinkTo(p)) return deny();
  const d = S.pmt.mtDraft;
  if (!d || !String(d.title).trim()) return toast('先寫會議名稱');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.onDate)) return toast('日期格式不對');
  const title = String(d.title).trim();
  const parent = d.folder && pmRoot(p.id) ? pmMeetingParent(p.id) : null;
  const folderName = d.onDate.replace(/-/g, '') + ' ' + title;
  if (parent) {
    const bad = pmNameProblem(parent.id, folderName);
    if (bad) return toast('會議資料夾：' + esc(bad));
  }
  const oid = nid('OC');
  commit('create', '會議', title, () => {
    let fid = '';
    if (parent) {
      fid = nid('FLD');
      DB.folders.push({
        id: fid, projectId: p.id, parentId: parent.id, kind: 'MEETING', name: folderName,
        visibility: Object.keys(PM_VIS).find(k => PM_VIS[k].rank === Math.max(1, pmVisFloor(parent))) || 'INTERNAL_ONLY',
        sortOrder: pmChildren(parent.id).reduce((m, f) => Math.max(m, f.sortOrder || 0), 0) + 10,
        isSystem: false, space: 'team', author: DB.me, note: '', createdAt: Date.now()
      });
    }
    DB.occasions.push({
      id: oid, cat: '客戶會議', projectId: p.id, star: false, prep: [], media: [], derivedFrom: '', remind: '前 1 日', author: DB.me, folderId: fid, createdAt: Date.now(),
      title, onDate: d.onDate, endOn: d.onDate, at: d.at, place: d.place, actorIds: d.actors.slice(), guests: d.guests, recap: '', cautions: ''
    });
    pmSel(p.id).meeting = oid;
    return [`時間序 <b>${d.onDate}</b> 新增會議`, ...(fid ? ['會議資料夾已建立'] : [])];
  });
  S.pmt.mtDraft = null;
  S.pmr.mtNew = '';
  render();
}
function pmtMeetingInsp(p, o) {
  const mt = S.pmt.mt;
  const tab = ['meet', 'kit', 'todo'].includes(mt.tab) ? mt.tab : 'meet';
  const todos = pmtTodos(o);
  const seg = pmtSeg([['meet', '會議'], ['kit', '四件套'], ['todo', '待辦' + (todos.filter(x => !x.done).length ? ' ' + todos.filter(x => !x.done).length : '')]], tab, k => ((mt.tab = k), render()));
  const can = pmtCanMeeting(o);
  const folder = o.folderId ? pmFolder(o.folderId) : null;
  const decided = (Array.isArray(o.prep) ? o.prep : []).find(x => x.kind === 'decision');
  const draft = mt.draft[o.id];
  const oid = o.id;
  const set = (key, label) =>
    bind('change', (event, element) => {
      const live = OCC(oid);
      if (live) pmtSetMeeting(live, { [key]: element.value.trim() }, label);
    });
  const kv =
    pmdKv('日期時間', `<span class="pmt-dt"><input class="om-in" type="date" value="${esc(o.onDate)}" aria-label="日期" ${can ? '' : 'disabled'} ${bind('change', (event, element) => {
      const live = OCC(oid);
      if (live && /^\d{4}-\d{2}-\d{2}$/.test(element.value)) pmtSetMeeting(live, { onDate: element.value, endOn: element.value }, '日期');
    })}><input class="om-in" type="text" maxlength="20" value="${esc(o.at || '')}" placeholder="10:00–11:00" aria-label="時間" ${can ? '' : 'disabled'} ${set('at', '時間')}></span>`) +
    pmdKv('地點', `<input class="om-in pmt-inl" type="text" maxlength="60" value="${esc(o.place || '')}" placeholder="線上／客戶會議室" aria-label="地點" ${can ? '' : 'disabled'} ${set('place', '地點')}>`) +
    pmdKv('內部', `<span class="pmr-chips">${PEOPLE_OPTS().map(([k, n]) => {
      const on = (o.actorIds || []).includes(k);
      return `<button type="button" class="pmr-chip sm${on ? ' on' : ''}" aria-pressed="${on}" ${can ? '' : 'disabled'} ${bind('click', () => {
        const live = OCC(oid);
        if (!live) return;
        const ids = live.actorIds || [];
        pmtSetMeeting(live, { actorIds: on ? ids.filter(x => x !== k) : [...ids, k] }, '內部參與者');
      })}>${av(k)}${esc(n)}</button>`;
    }).join('')}</span>`) +
    pmdKv('外部', `<input class="om-in pmt-inl" type="text" maxlength="120" value="${esc(o.guests || '')}" placeholder="客戶窗口，用頓號分開" aria-label="外部參與者" ${can ? '' : 'disabled'} ${set('guests', '外部參與者')}>`) +
    pmdKv('資料夾', folder ? pmtBtn(esc('會議 › ' + folder.name), () => pmJump('drive', 'tree', '會議', { folder: folder.id }), 'pmd-link', 'data-pmt-folder') : pmRoot(p.id) && can ? `${/* 26h：建資料夾要能整理專案硬碟；只能檢視的與會者只能連結既有資料夾 */ pmCanLinkTo(p) ? pmtBtn('建立資料夾', () => formPmMeeting(o.id, true), 'pmd-link') + ' · ' : ''}${pmtBtn('連結既有資料夾', () => formPmMeetingLink(o.id), 'pmd-link')}` : '<span class="ssot-dim">還沒連結雲端資料夾</span>');
  const recap = `<section class="pmt-recap" data-pmt-recap><div class="pmd-sec-h"><b>結論</b><span class="pmd-sp"></span>${
    o.recap ? (decided ? `<span class="ssot-chip ok">${svg('check', 10)} 已轉決議 ${esc(decided.decisionId || '')}</span>` : can ? pmtBtn('轉成決議', () => pmMeetingDecide(o.id), 'pmd-link', 'data-pmt-decide') : '') : ''
  }</div><div class="pmt-recap-box${pmtNoRecap(o) ? ' empty' : ''}"><textarea id="pmtRecap" rows="3" maxlength="2000" aria-label="結論" placeholder="這場會議決定了什麼、產出了什麼…" ${can ? '' : 'disabled'} ${bind('keydown', (event, element) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) {
      event.preventDefault();
      element.blur();
    }
  })} ${bind('change', (event, element) => {
    const live = OCC(oid);
    if (live) pmtSetMeeting(live, { recap: element.value.trim() }, '結論');
  })}>${esc(o.recap || '')}</textarea>${
    can && !draft ? pmtBtn(`${svg('sparkles', 13)} 從摘要起草結論`, () => pmtRecapAsk(oid), 'pmt-draft-btn', 'data-pmt-draft') : ''
  }</div>${
    draft
      ? draft.loading
        ? `<div class="pmt-draft" data-pmt-draft-loading>${svg('sparkles', 12)} AI 起草中…</div>`
        : draft.err
        ? `<div class="pmt-draft err" data-pmt-draft-err>${esc(draft.err)} ${pmtBtn('知道了', () => (delete mt.draft[oid], render()), 'pmd-link')}</div>`
        : `<div class="pmt-draft" data-pmt-draft-box title="${esc('依據：' + draft.quote.name + '「' + draft.quote.line + '」')}"><div class="pmt-draft-h">${svg('sparkles', 12)}<b>草稿</b>${draft.source === 'ai' ? `<span class="ssot-chip ai" data-pmt-draft-src="ai">AI 草稿</span>` : `<span class="ssot-chip muted" data-pmt-draft-src="rule" title="${esc('AI 沒接上（' + (draft.fallback || '') + '），先從摘要原文擷取')}">規則草稿 · 依 ${esc(pmCut(draft.quote.name, 18))}</span>`}</div><div class="pmt-draft-x">${esc(draft.text)}</div><div class="pmt-draft-a">${pmtBtn('採用', () => {
            const live = OCC(oid);
            if (live) pmtSetMeeting(live, { recap: (live.recap ? live.recap + '\n' : '') + draft.text }, '結論');
            delete mt.draft[oid];
            render();
          }, 'btn sm pri', 'data-pmt-adopt')}${pmtBtn('不要', () => (delete mt.draft[oid], render()), 'btn sm', 'data-pmt-reject')}</div></div>`
      : ''
  }</section>`;
  const cautions = pmdKv('注意事項', `<input class="om-in pmt-inl" type="text" maxlength="400" value="${esc(o.cautions || '')}" placeholder="沒有特別要注意的事" aria-label="注意事項" ${can ? '' : 'disabled'} ${set('cautions', '注意事項')}>`);
  const kit = pmKitState(o);
  // 第 26c 輪：上傳位是寫進專案硬碟——與伺服器 drive/uploads 同一條（能改會議之外，還要在這個專案「可以整理」＝pmCanLinkTo）；
  // 只是與會、但在專案只能檢視的人看到「還沒有」，不畫按了才被拒的拖放格。
  const canUp = can && !!p && pmCanLinkTo(p);
  const kitHtml = `<section class="pmt-kit" data-pmt-kit><div class="pmd-sec-h"><b>四件套 ${folder ? kit.have + ' / 4' : ''}</b></div>${
    folder
      ? // 第 42 輪（第 49 輪盤點 P-e）：四件套每格是一個佐證上傳位（evidenceSlot）：上傳 → 讀回第一段 → 附出處
        PM_KIT.map(k =>
          evidenceSlot({
            key: 'kit:' + oid + ':' + k[0],
            label: k[1],
            files: kit.files.filter(a => pmKitOf(a) === k[0]),
            can: canUp,
            project: p,
            folderId: folder.id,
            match: name => k[2]({ name, kind: '' }),
            hint: '上傳到 ' + folder.name + '（' + k[1] + '）',
            attrs: `data-pmt-kit-i="${k[0]}"`
          })
        ).join('')
      : '<div class="ssot-dim pmd-none">這場會議還沒有資料夾，四件套沒有地方放</div>'
  }</section>`;
  const todoHtml = `<section class="pmt-todo" data-pmt-todo><div class="pmd-sec-h"><b>會議待辦 ${todos.length || ''}</b></div>${todos
    .map(
      x => `<div class="pmt-todo-i ${x.done ? 'done' : ''}"><button type="button" class="pm-pl-check ${x.done ? 'on' : ''}" aria-pressed="${!!x.done}" aria-label="${x.done ? '改回未完成' : '標為完成'}" ${can ? '' : 'disabled'} ${bind('click', () => pmMeetingTodoToggle(oid, x.id))}>${x.done ? svg('check', 11) : ''}</button><span>${esc(x.t)}</span>${
        x.issueId ? pmtBtn(`${svg('goto', 10)} 已轉任務`, () => openDrawer('issue', x.issueId), 'ssot-chip pri') : can ? pmtBtn('轉任務', () => pmMeetingTodoPromote(oid, x.id), 'btn sm pmr-act', 'data-pmt-promote') : ''
      }${can ? pmtBtn(svg('trash', 12), () => pmMeetingTodoDrop(oid, x.id), 'pmf-ic dgr', 'aria-label="刪除待辦"') : ''}</div>`
    )
    .join('')}${can ? `<input id="pmMtTodo" class="om-in" type="text" maxlength="200" aria-label="新增會議待辦" placeholder="記下待辦，按 Enter 新增" ${bind('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    pmMeetingTodoAdd(oid);
  })}>` : ''}</section>`;
  // 第 42 輪安全複驗：專案會議只有可以整理的人能刪（伺服器 applyOccasion 同一條）
  const del = can && (isOwner() || editable(o)) && (isOwner() || !o.projectId || polishJoins(o.projectId)) ? `<div class="pmr-foot"><span class="pmd-sp"></span>${pmtBtn('刪除會議', () => confirmDelete('會議', o.title, o.folderId ? '會議資料夾與裡面的檔案不會被刪除，只解除連結。' : '', () => commit('delete', '會議', o.title, () => {
    DB.occasions = DB.occasions.filter(x => x.id !== oid);
    return ['時間序與日曆移除這場會議'];
  })), 'pmd-link dgr', 'data-pmt-mt-del')}</div>` : '';
  const body = tab === 'kit' ? kitHtml : tab === 'todo' ? todoHtml : `<h4 class="pmr-it">${esc(o.title)}</h4><dl class="ssot-kv pmd-kv">${kv}</dl>${recap}<dl class="ssot-kv pmd-kv">${cautions}</dl>${kitHtml}${todoHtml}${del}`;
  return `<aside class="ssot-insp pmr-insp" aria-label="會議" data-pmt-mt-insp="${esc(oid)}">${seg}${body}</aside>`;
}

/* ================================================================== */
/* P-16 專案聊天頻道                                                    */
/* ================================================================== */
PM_SUBS.chat = [['room', '訊息'], ['files', '檔案'], ['threads', '議題']];
function pmrChannelTree(p) {
  const chs = pmChannels(p.id);
  const cur = pmSel(p.id).channel || (chs[0] || {}).id;
  const onRoom = pmSub('chat') === 'room';
  return `<div class="om-sub pmt-ch-tree">${chs
    .map(c => `<button type="button" class="om-ti${onRoom && c.id === cur ? ' on' : ''}" data-pmt-ch="${esc(c.id)}" ${bind('click', () => ((pmSel(p.id).channel = c.id), pmGo('chat', 'room')))}><span># ${esc(c.name)}</span><em>${pmMessages(c.id).length || ''}</em></button>`)
    .join('')}<button type="button" class="om-ti" disabled aria-disabled="true" title="本階段未開放"><span>LINE 群（唯讀）</span></button></div>`;
}
function pmtMsg(p, m) {
  if (pmIsStatusMsg(m)) return pmStatusLine(m);
  const meta = m.meta || {};
  const files = (meta.assets || []).map(rid => astOf(rid)).filter(Boolean);
  const mine = m.w === DB.me;
  const mid = m.id;
  const tools = `<span class="pmt-tools" role="toolbar" aria-label="訊息動作">${meta.taskId || !pmCanLinkTo(p) ? '' : pmtBtn(`${svg('check', 12)} 轉任務`, () => pmChatPromote(mid), 'pmt-tool', 'data-pmt-promote-msg')}${pmtBtn(`${svg('stickyNote', 12)} 加備註`, () => pmtMsgNote(p, mid), 'pmt-tool', 'data-pmt-note-msg')}${pmCanLinkTo(p) ? pmtBtn(`${svg('flag', 12)} 開議題`, () => pmtMsgThread(p, mid), 'pmt-tool', 'data-pmt-thread-msg') : ''}${mine ? pmtBtn(svg('trash', 12), () => pmChatDrop(mid), 'pmt-tool dgr', 'aria-label="刪除訊息"') : ''}</span>`;
  // 第 26c 輪：訊息是動作宿主（data-obj-ty="message"）：右鍵、Shift+F10、手機長按開的清單與 hover 工具列同一份權限（ui-actions 登記）
  return `<div class="pmt-msg ${mine ? 'mine' : ''}" data-pmt-msg="${esc(mid)}" data-obj-ty="message" data-obj-id="${esc(mid)}">${mine ? '' : `<span class="pm-msg-av">${pmAv(m.w) || ''}</span>`}<div class="pmt-bub-w"><div class="pmt-bub" title="${esc(pmWho(m.w) + ' ' + pmClock(m.at))}">${esc(m.text || '')}</div>${
    files.length ? `<div class="pmt-att">${files.map(a => pmtBtn(`${svg(a.kind === 'image' ? 'camera' : 'paperclip', 12)} ${esc(a.name)}${a.filedAt ? ' · 已歸檔' : ''}`, () => pmAssetDrawer(a.id), 'pmt-att-c')).join('')}</div>` : ''
  }${meta.taskId ? `<div class="pmt-att">${pmtBtn(`${svg('goto', 10)} 已轉任務`, () => openDrawer('issue', meta.taskId), 'ssot-chip pri')}</div>` : ''}</div>${tools}</div>`;
}
function pmtMsgNote(p, mid) {
  const m = DB.chatMessages.find(x => x.id === mid);
  if (!m) return;
  if (!pmIsMember(p)) return deny();
  ssotAddNote(p.id, '聊天「' + pmCut(m.text || '附件', 60) + '」（' + pmWho(m.w) + ' ' + pmDay(m.at).slice(5) + '）');
  toast('已加到專案備註');
}
function pmtMsgThread(p, mid) {
  const m = DB.chatMessages.find(x => x.id === mid);
  if (!m) return;
  // 安全線 H2：開議題＝開新議題串，要可以整理這個專案
  if (!pmCanLinkTo(p)) return deny();
  const t = { id: nid('THR'), p: p.id, t: pmCut(m.text || '討論', 24), closed: false, msgs: [{ w: m.w, ts: pmDay(m.at).slice(5) + ' ' + pmClock(m.at), x: m.text || '' }], close: null, files: ((m.meta || {}).assets || []).map(rid => (astOf(rid) || {}).name).filter(Boolean) };
  commit('create', 'Thread', t.t, () => {
    DB.threads.push(t);
    S.thread = t.id;
    return ['議題表多一列，第一則是這則訊息'];
  }, () => {
    DB.threads = DB.threads.filter(x => x.id !== t.id);
  });
  pmGo('chat', 'threads');
}
// 頻道的名稱、說明、封存：負責人或建立這個頻道的人（與伺服器 applyChatChannel 同一條；安全線 H1 B5）。
const pmtCanChannel = (p, c) => !!c && (isOwner() || c.author === DB.me);
function pmtSetChannel(p, c, patch, label) {
  if (!pmtCanChannel(p, c)) return deny();
  if ('name' in patch) {
    patch.name = String(patch.name || '').trim();
    if (!patch.name) return toast('頻道名稱不能空白');
    if (pmChannels(p.id).some(x => x.id !== c.id && x.name === patch.name)) return toast('已經有同名的頻道');
  }
  const keys = Object.keys(patch).filter(k => (c[k] ?? '') !== patch[k]);
  if (!keys.length) return;
  const before = {};
  keys.forEach(k => (before[k] = c[k]));
  commit('update', '頻道', c.name, () => {
    keys.forEach(k => (c[k] = patch[k]));
    return [`${esc(label)}已更新`];
  }, () => Object.assign(c, before));
}
PMV.chat = function (p) {
  if (!p) return '';
  const channels = pmChannels(p.id);
  if (!channels.length)
    return pmdSplit(pmEmpty('這個專案還沒有聊天室。開啟之後會有一個主頻道，之後可以再加主題頻道。', pmCanNewChannel(p) ? pmtBtn(`${svg('message', 13)} 開啟專案聊天室`, () => pmChatOpen(), 'btn pri') : ''), '');
  const sel = pmSel(p.id);
  const c = channels.find(x => x.id === sel.channel) || channels[0];
  const cid = c.id;
  const msgs = pmMessages(cid);
  let day = '';
  const log = msgs
    .map(m => {
      const d = pmDay(m.at);
      const sep = d !== day ? `<div class="pmt-day">${esc(d)}</div>` : '';
      day = d;
      return sep + pmtMsg(p, m);
    })
    .join('');
  const members = Object.keys(DB.people || {}).filter(w => pmrLevel(p, w).level !== 'none');
  const inbox = pmInbox(p.id);
  const pending = (PM_CHAT_FILES[cid] || []).map(rid => astOf(rid)).filter(Boolean);
  const head = `<div class="pmt-ch-h"><h2># ${esc(c.name)}</h2><div class="ssot-dim">專案成員 ${members.length} 人 · 附件自動落到 系統上傳 › 收件匣</div></div>`;
  const composer = c.readOnly
    ? '<p class="pm-hint">這個頻道是唯讀的，不能從這裡發訊息。</p>'
    : `<div class="pmt-comp">${pending.length ? `<div class="pmt-att">${pending.map(a => `<span class="pm-chip">${svg('paperclip', 10)} ${esc(a.name)}${pmtBtn(svg('x', 10), () => pmChatDetach(cid, a.id), 'pm-chip-x', 'aria-label="移除附件"')}</span>`).join('')}</div>` : ''}<textarea id="pmChatInput" rows="2" aria-label="輸入訊息" placeholder="輸入訊息　Enter 送出 · Shift+Enter 換行 · @ 提及" ${bind('input', (event, element) => pmChatDraft(cid, element.value))} ${bind('keydown', event => {
        if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        pmChatSend(cid);
      })}>${esc(S.pmDraft[cid] || '')}</textarea><div class="pmt-comp-a">${pmCanLinkTo(p) ? pmtBtn(svg('upload', 15), () => pmChatAttach(cid), 'pmf-ic', 'aria-label="加入附件（先進收件匣）" title="附件（先進收件匣）"') : ''}${pmtBtn('送', () => pmChatSend(cid), 'btn sm pri', 'data-pmt-send')}</div></div>`;
  // 視圖列「檔案」：這個頻道（與其他頻道）的附件一張表，點了預覽
  if (pmSub('chat') === 'files') {
    const atts = channels.flatMap(ch => pmMessages(ch.id).flatMap(m => ((m.meta || {}).assets || []).map(rid => ({ a: astOf(rid), m, ch })))).filter(x => x.a);
    const body = atts.length
      ? `<div class="ssot-tbl-wrap"><table class="ssot-tbl" aria-label="對話裡的檔案" data-pmt-ch-files><thead><tr><th>檔案</th><th>頻道</th><th>誰</th><th>日期</th><th>落點</th></tr></thead><tbody>${atts
          .map(x => `<tr><td>${pmtBtn(`${svg(x.a.kind === 'image' ? 'camera' : 'file', 13)} ${esc(x.a.name)}`, () => pmAssetDrawer(x.a.id), 'pmd-link')}</td><td># ${esc(x.ch.name)}</td><td>${esc(pmWho(x.m.w))}</td><td class="mono">${esc(pmDay(x.m.at).slice(5))}</td><td>${x.a.filedAt ? '已歸檔' : '收件匣'}</td></tr>`)
          .join('')}</tbody></table></div>`
      : '<div class="ssot-dim pmd-none">對話裡還沒有檔案</div>';
    return pmdSplit(`<div class="pmt-ch-h"><h2>對話裡的檔案</h2><div class="ssot-dim">附件自動落到 系統上傳 › 收件匣；歸檔後在檔案分頁</div></div>${body}`, '', 'pmt-chat');
  }
  const main = `${head}<div class="pmt-log" id="pmChatLog" role="log" aria-label="訊息">${log || '<div class="ssot-dim pmd-none">這個頻道還沒有訊息</div>'}</div><div class="pm-up" id="pmUpState" role="status" aria-live="polite" hidden></div>${composer}`;
  const ch = S.pmt.ch;
  const tab = ['channel', 'files', 'ai'].includes(ch.tab) ? ch.tab : 'channel';
  const seg = pmtSeg([['channel', '頻道'], ['files', '附件'], ['ai', 'AI']], tab, k => ((ch.tab = k), render()));
  const can = pmtCanChannel(p, c);
  let side = '';
  if (tab === 'files') {
    const atts = msgs.flatMap(m => ((m.meta || {}).assets || []).map(rid => ({ a: astOf(rid), m }))).filter(x => x.a);
    side = atts.length
      ? atts.map(x => `<div class="pmt-pend">${svg(x.a.kind === 'image' ? 'camera' : 'file', 13)}<div><b>${esc(x.a.name)}</b><em>${esc(pmWho(x.m.w) + ' · ' + pmDay(x.m.at).slice(5))}${x.a.filedAt ? ' · 已歸檔' : ' · 在收件匣'}</em></div>${pmtBtn('預覽', () => pmAssetDrawer(x.a.id), 'pmd-link')}</div>`).join('')
      : '<div class="ssot-dim pmd-none">這個頻道還沒有附件</div>';
  } else if (tab === 'ai') side = pmrAiPanel('project', p.id, p.t);
  else {
    const others = channels.filter(x => x.id !== cid);
    side = `<dl class="ssot-kv pmd-kv">${pmdKv('名稱', `<input class="om-in pmt-inl" type="text" maxlength="40" value="${esc(c.name)}" aria-label="頻道名稱" ${can ? '' : 'disabled'} ${bind('change', (event, element) => pmtSetChannel(p, c, { name: element.value }, '名稱'))}>`)}${pmdKv(
      '種類',
      esc(c.kind === 'MAIN' ? '主頻道（不能封存）' : (PM_CH_KIND[c.kind] || '主題') + '頻道') + (c.kind !== 'MAIN' && can ? ' · ' + pmtBtn('封存', () => formPmChannel(cid), 'pmd-link', 'data-pmt-ch-archive') : '')
    )}${pmdKv('說明', `<input class="om-in pmt-inl" type="text" maxlength="120" value="${esc(c.topic || '')}" placeholder="一句話說明" aria-label="頻道說明" ${can ? '' : 'disabled'} ${bind('change', (event, element) => pmtSetChannel(p, c, { topic: element.value.trim() }, '說明'))}>`)}${pmdKv(
      '附件落點',
      pmtBtn('系統上傳 › 收件匣', () => pmJump('drive', 'tree', '對話', inbox ? { folder: inbox.id } : null), 'pmd-link', 'data-pmt-drop')
    )}${pmdKv('成員', esc(members.map(person).join('、')))}</dl>
      <div class="pmd-sec-h"><b>其他頻道</b></div>${others.map(x => `<button type="button" class="pmt-och" ${bind('click', () => ((sel.channel = x.id), render()))}><b># ${esc(x.name)}</b><em>${esc((PM_CH_KIND[x.kind] || '主題') + '頻道' + (x.topic ? ' · ' + x.topic : ''))}</em></button>`).join('')}
      <div class="pmt-och off"><b>LINE 群導入</b><em>唯讀鏡射 · 本階段未開放</em></div>
      ${pmCanNewChannel(p) ? pmtBtn(`${svg('plus', 12)} 新增主題頻道`, () => formPmChannel(), 'pmd-link pmt-newch', 'data-pmt-newch') : ''}`;
  }
  // 第 26c 輪：手機上這個檢查器是底部抽屜，預設展開會蓋住訊息與輸入框——預設收成一條，點了才展開
  const phone = typeof gsMedia === 'function' ? gsMedia('(max-width: 760px)') === true : false;
  const sheetOpen = !!ch.sheet;
  const sheetBar = phone
    ? pmtBtn(`${svg(sheetOpen ? 'chevronDown' : 'chevronUp', 13)}<span>${sheetOpen ? '收起' : '# ' + esc(c.name) + ' · 頻道資訊'}</span>`, () => ((ch.sheet = !sheetOpen), render()), 'pmt-sheet-bar', `data-pmt-sheet aria-expanded="${sheetOpen}"`)
    : '';
  return pmdSplit(main, `<aside class="ssot-insp pmr-insp${phone && !sheetOpen ? ' pmt-sheet-min' : ''}" aria-label="頻道" data-pmt-ch-side="${tab}">${sheetBar}${phone && !sheetOpen ? '' : seg + side}</aside>`, 'pmt-chat');
};

/* ================================================================== */
/* P-17 議題串                                                          */
/* ================================================================== */
const PMT_CLOSE = [
  ['q', '問題'],
  ['dec', '決定'],
  ['why', '理由'],
  ['files', '檔案'],
  ['next', '下一步']
];
/** 收尾草稿：AI 有給的欄位用 AI 的（標 AI），沒給的退回規則草稿。 */
function pmtCloseDraftFor(t) {
  const rule = pmtCloseDraft(t);
  const ai = S.pmt.th.ai && S.pmt.th.ai[t.id];
  if (!ai || !ai.fields) return rule;
  const out = {};
  PMT_CLOSE.forEach(([k]) => (out[k] = ai.fields[k] ? { text: ai.fields[k], quote: null, ai: true } : rule[k]));
  return out;
}
/** 收尾草稿（規則）：每欄一句，附原話位置。AI 沒接上（示範站、預算用完）時用這個。 */
function pmtCloseDraft(t) {
  const msgs = t.msgs || [];
  const q = msgs.find(m => /[？?]|要怎麼|要不要|怎麼/.test(m.x)) || msgs[0];
  const after = q ? msgs.slice(msgs.indexOf(q) + 1) : msgs;
  const dec = after.find(m => m.w !== (q || {}).w) || after[0];
  const why = msgs.find(m => /因為|對應|比較|才|不然|所以/.test(m.x)) || null;
  const next = [...msgs].reverse().find(m => /下一步|要把|再|先|寫進|整理|下週|明天/.test(m.x)) || null;
  const clip = s => pmCut(String(s || '').replace(/[，。,.]?(這樣就算完成了吧|吧)?[？?]?$/, ''), 40);
  const sentence = (m, re) => {
    if (!m) return '';
    const parts = String(m.x).split(/[。；;！!]/).map(s => s.trim()).filter(Boolean);
    return clip((re ? parts.find(s => re.test(s)) : parts[0]) || parts[0]);
  };
  return {
    q: q ? { text: clip(q.x), quote: q } : null,
    dec: dec ? { text: sentence(dec), quote: dec } : null,
    why: why ? { text: sentence(why, /因為|對應|比較|才|不然|所以/), quote: why } : null,
    files: { text: (t.files || []).length ? (t.files || []).length + ' 個 → Evidence 03_delivery' : '沒有檔案', quote: null },
    next: next ? { text: sentence(next, /下一步|要把|再|先|寫進|整理|下週|明天/).replace(/^下一步(是)?/, ''), quote: next } : null
  };
}
async function pmtCloseAsk(tid) {
  const th = S.pmt.th;
  th.ai = th.ai || {};
  if (th.ai[tid]) return;
  th.ai[tid] = { loading: true };
  render();
  // 第 20 輪：改走 ai/drafts 的 thread_close（原本借用物件 AI 的回答文字）
  const ai = await pmrAiDraftAct('thread_close', tid);
  const out = {};
  if (ai.text) PMT_CLOSE.forEach(([k, label]) => (out[k] = pmrAiField(ai.text, label)));
  th.ai[tid] = { done: true, fields: out, err: ai.text ? '' : ai.err };
  if (active) render();
}
function pmtThreadRows(p) {
  return (DB.threads || [])
    .filter(t => t.p === p.id)
    .map(t => {
      const last = (t.msgs || []).slice(-1)[0];
      return { key: t.id, t, last: last ? String(last.ts || '').slice(0, 5) : '', warn: !t.closed && (t.msgs || []).length >= 3 };
    });
}
function pmtThreads(p) {
  const th = S.pmt.th;
  const rows = pmtThreadRows(p);
  if (!rows.some(r => r.key === S.thread)) S.thread = (rows.find(r => r.warn) || rows[0] || {}).key || null;
  const cols = [
    { k: 'title', label: '議題', type: 'html', get: r => `<b class="pmt-mt-t" title="${esc(r.t.t)}">${esc(r.t.t)}</b>` },
    { k: 'st', label: '狀態', type: 'html', w: '72px', get: r => `<span class="${r.t.closed ? 'ssot-dim' : 'pri-t'}">${r.t.closed ? 'closed' : 'open'}</span>` },
    { k: 'n', label: '訊息', type: 'text', w: '56px', get: r => String((r.t.msgs || []).length) },
    { k: 'f', label: '檔案', type: 'text', w: '56px', get: r => String((r.t.files || []).length) },
    { k: 'last', label: '最後', type: 'text', w: '64px', get: r => r.last || '—' },
    { k: 'warn', label: '提醒', type: 'html', w: '110px', get: r => (r.warn ? '<span class="crit" data-pmt-writeback>有結論未回寫</span>' : '') }
  ];
  const table = ssotTable({ id: 'pmtTh', label: '議題', cols, rows, selected: S.thread || '', empty: '這個專案還沒有議題', onRow: r => ((S.thread = r.key), render()) });
  const t = rows.find(r => r.key === S.thread);
  const cur = t ? t.t : null;
  const conv = cur
    ? `<section class="pmt-conv" data-pmt-conv><h3>${esc(cur.t)}</h3>${(cur.msgs || [])
        .map(m => `<div class="pmt-msg ${m.w === DB.me ? 'mine' : ''}">${m.w === DB.me ? '' : `<span class="pm-msg-av">${pmAv(m.w) || ''}</span>`}<div class="pmt-bub-w"><div class="pmt-bub" title="${esc(pmWho(m.w) + ' ' + m.ts)}">${mentionize(m.x)}</div></div></div>`)
        .join('')}${(cur.files || []).length ? `<div class="pmt-att">${cur.files.map(f => `<span class="pmt-att-c" title="收尾時歸檔進 Evidence Repo">${svg('file', 12)} ${esc(f)}</span>`).join('')}</div>` : ''}${
        !pmtCanPostThread(cur)
          ? ''
          : `<div class="pmt-comp composer"><textarea id="msgBox" rows="2" aria-label="寫一則訊息" placeholder="寫一則訊息… 打 @ 可以提及 LAND-012 這類物件" ${bind('keydown', event => {
              if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
              event.preventDefault();
              sendMsg(cur.id);
            })}></textarea><div class="pmt-comp-a">${pmtBtn('送', () => sendMsg(cur.id), 'btn sm pri', 'data-pmt-th-send')}</div></div>`
      }</section>`
    : '';
  // 安全線 H2：開新議題串只給可以整理這個專案的人（伺服器 applyThread 同一條）；只能檢視的成員仍可在既有議題串留言（Owner #80）
  const head = `<div class="pmt-mh"><span class="ssot-dim pmt-ev-s">議題＝要有結論的討論；收尾時寫下決定，決定進決策帳本、檔案進 Evidence Repo</span><span class="pmd-sp"></span>${pmCanLinkTo(p) ? pmtBtn('開新議題', () => formThread(p.id), 'btn sm', 'data-pmt-th-new') : ''}</div>`;
  return pmdSplit(head + table + conv, cur ? pmtThreadSide(p, cur) : '', 'pmt-th');
}
function pmtThreadSide(p, t) {
  const th = S.pmt.th;
  let tab = ['info', 'close', 'ai'].includes(th.tab) ? th.tab : 'close';
  // 安全線 H2 畫面複驗：不能收尾的人（只能檢視的成員）預設落在「議題」，自己點「收尾」才看草稿；已收尾的照常看收尾內容
  if (tab === 'close' && !th.picked && !t.closed && !pmtCanCloseThread(p, t)) tab = 'info';
  const seg = pmtSeg([['info', '議題'], ['close', '收尾'], ['ai', 'AI']], tab, k => ((th.tab = k), (th.picked = true), render()));
  let body = '';
  if (tab === 'ai') body = pmrAiPanel('thread', t.id, t.t);
  else if (tab === 'info')
    body = `<h4 class="pmr-it">${esc(t.t)}</h4><dl class="ssot-kv pmd-kv">${pmdKv('狀態', t.closed ? '已收尾' : 'open')}${pmdKv('訊息', (t.msgs || []).length + ' 則')}${pmdKv('檔案', esc((t.files || []).join('、') || '—'))}${pmdKv(
      '提醒',
      !t.closed && (t.msgs || []).length >= 3 ? '<span class="crit">Signal Inbox「有結論未回寫」</span>' : '—'
    )}</dl>`;
  else if (t.closed && t.close) {
    const c = t.close;
    body = `<h4 class="pmr-it">已收尾：${esc(t.t)}</h4><dl class="ssot-kv pmd-kv" data-pmt-closed>${PMT_CLOSE.map(([k, label]) => pmdKv(label, esc(c[k] || (k === 'q' ? c.sum : k === 'next' ? c.act : '') || '—'))).join('')}</dl>`;
  } else {
    const edits = (th.edits[t.id] = th.edits[t.id] || {});
    const draft = pmtCloseDraftFor(t);
    if (OP_LIVE && !(th.ai && th.ai[t.id])) setTimeout(() => pmtCloseAsk(t.id), 0);
    const aiSt = th.ai && th.ai[t.id];
    // 安全線 H2：收尾（結案）要可以整理這個專案；只能檢視的成員看得到草稿、不能收尾
    const can = pmtCanCloseThread(p, t);
    const field = ([k, label]) => {
      const d = draft[k];
      const touched = k in edits;
      const v = touched ? edits[k] : d ? d.text : '';
      const ai = !touched && !!(d && d.text);
      const quote = d && d.ai ? 'AI 依這條議題的對話草擬' : d && d.quote ? `原話：${pmWho(d.quote.w)} ${d.quote.ts}「${d.quote.x}」` : k === 'files' ? '議題裡的檔案，收尾後進 Evidence 03_delivery 的待歸檔' : '';
      return `<label class="pmt-cf${ai ? ' ai' : ''}" title="${esc(quote)}" data-pmt-cf="${k}"><span class="pmr-fl">${label}</span><span class="pmt-cf-in">${ai ? `<span class="pmr-spark">${svg('sparkles', 12)}</span>` : ''} <input class="om-in" type="text" maxlength="300" value="${esc(v)}" placeholder="${d && d.text ? '' : '對話裡沒找到，請自己寫'}" aria-label="${label}" ${can ? '' : 'disabled'} ${bind('input', (event, element) => {
        edits[k] = element.value;
        const wrap = element.closest('.pmt-cf');
        if (wrap) wrap.classList.remove('ai');
      })}></span></label>`;
    };
    body = `<h4 class="pmr-it">收尾：${esc(t.t)}</h4><div class="ssot-dim pmt-ev-s">五欄填完才能收尾；草稿已從對話擷取，請逐欄確認。${aiSt && aiSt.loading ? '<span class="ssot-chip ai">AI 草擬中…</span>' : aiSt && aiSt.fields && Object.values(aiSt.fields).some(Boolean) ? '<span class="ssot-chip ai" data-pmt-close-src="ai">AI 草稿</span>' : `<span class="ssot-chip muted" data-pmt-close-src="rule" title="${esc('AI 沒接上（' + ((aiSt && aiSt.err) || '示範站不呼叫 AI') + '），先用規則從原話擷取')}">規則草稿</span>`}</div>${PMT_CLOSE.map(field).join('')}${
      can ? pmtBtn(`${svg('check', 13)} 收尾並寫入決策帳本`, () => pmtCloseThread(p, t.id), 'btn pri pmt-close-btn', 'data-pmt-close') : '<div class="ssot-dim">只有可以整理這個專案的人可以收尾</div>'
    }`;
  }
  return `<aside class="ssot-insp pmr-insp" aria-label="議題" data-pmt-th-side="${tab}">${seg}${body}</aside>`;
}
/**
 * 議題串收尾（結案）：可以整理這個專案的人——負責人、帶領人、可以整理的參與者（伺服器 applyThread 同一條；安全線 H2）。
 * 議題串的作者沒有存進資料庫（重新整理後畫面也不知道是誰開的），所以不再用「作者」判斷；只能檢視的成員不能收尾。
 */
function pmtCanCloseThread(p, t) {
  return !!p && !!t && pmCanLinkTo(p);
}
/** 在議題串留言：看得到、還開著就可以（只能檢視的成員也可以，Owner #80；伺服器只收本人新增的訊息）。 */
function pmtCanPostThread(t) {
  return !!t && !t.closed;
}
function pmtCloseThread(p, tid) {
  const t = (DB.threads || []).find(x => x.id === tid);
  if (!t || t.closed) return;
  if (!pmtCanCloseThread(p, t)) return deny();
  const edits = S.pmt.th.edits[tid] || {};
  const draft = pmtCloseDraftFor(t);
  const v = {};
  PMT_CLOSE.forEach(([k]) => (v[k] = String(k in edits ? edits[k] : draft[k] ? draft[k].text : '').trim()));
  const miss = PMT_CLOSE.filter(([k]) => !v[k]).map(x => x[1]);
  if (miss.length) return toast('還沒填：' + miss.join('、'));
  const d = { id: nid('DEC'), t: v.dec, st: '現行', ctx: v.q + '｜理由：' + v.why, ev: 'Thread ' + t.t, owner: DB.me, date: TODAY, sup: '' };
  commit('update', 'Thread', t.t + ' 已 Close', () => {
    t.close = { q: v.q, dec: v.dec, why: v.why, files: v.files, next: v.next, sum: v.q, act: v.next, un: '—' };
    t.closed = true;
    DB.decisions.unshift(d);
    const r = DB.repos[t.p];
    if (r) (t.files || []).forEach(f => r.pending.push({ src: 'Thread「' + t.t + '」', what: f, to: '03_delivery' }));
    return ['議題標記 closed，移出 Signal Inbox', `Decision <b>${d.id}</b> 寫入決策帳本`, r ? `${(t.files || []).length} 個檔案進入 Evidence Repo 待歸檔` : '此專案尚無 Evidence Repo'];
  }, () => {
    t.close = null;
    t.closed = false;
    DB.decisions.shift();
  });
  delete S.pmt.th.edits[tid];
  render();
}

/* ================================================================== */
/* P-20-b 成員看到的財務                                               */
/* ================================================================== */
function pmtMemberFinance(p) {
  if (!p) return '';
  if (!pmIsMember(p)) return pmdSplit(pmEmpty('這個專案的財務只給參與的人看。'), '');
  // 26h（Owner #84）：「檢視」成員只看進度、任務、文件，金額伺服器不送
  if (!pmSeesFinance(p)) return pmdSplit(pmEmpty('你在這個專案是「檢視」：看得到進度、任務與文件；金額只給編輯以上的參與者與負責人。'), '');
  const docs = pmAssets(p.id).filter(a => PMR_LIB_TYPE(a) === '確認文件');
  const row = (label, val, src, attrs) => `<tr ${attrs || ''}><td>${label}</td><td>${val}</td><td class="ssot-dim">${src}</td></tr>`;
  const none = (what) => `<span class="ssot-chip muted">沒有資料</span> <span class="ssot-dim">${esc(what)}</span>`;
  const budget = Number(p.budget) || 0;
  const rows = [
    row('未稅收入', none('等報價單確認'), '確認層（第 15 輪接上）', 'data-pmt-fin="income"'),
    row('可分配毛利', `<span class="ssot-chip warn">試算</span> ${esc(nt(gross(p.id)))}`, '收入 − 扣除項（帳本試算，月結以確認文件為準）', 'data-pmt-fin="gross"'),
    row('專案預算', budget ? `<span class="ssot-chip muted">手填</span> ${esc(nt(budget))}` : none('等預算單確認'), budget ? '專案設定（預算單確認後改讀確認值）' : '確認層（第 15 輪接上）', 'data-pmt-fin="budget"'),
    row('我的專案獎金', none('等獎金單確認'), '試算不對成員顯示（RES-048 Q3）', 'data-pmt-fin="bonus"'),
    row(`<span class="pmt-lock">${svg('lock', 12)} 獎金比例與上限</span>`, '<span class="ssot-dim">只有負責人看得到</span>', 'FIN-10', 'data-pmt-fin="rate"')
  ].join('');
  const main = `<div class="ssot-dim pmt-ev-s">成員看參與專案的已確認數字與自己的獎金；不看比例、上限與別人的獎金</div>
    <div class="ssot-tbl-wrap"><table class="ssot-tbl" aria-label="財務確認層" data-pmt-fin-table><thead><tr><th>項目</th><th>有效值</th><th>來源</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  const fin = S.pmt.fin;
  const tab = fin.tab === 'notes' ? 'notes' : 'docs';
  const seg = pmtSeg([['docs', '確認文件'], ['notes', '備註']], tab, k => ((fin.tab = k), render()));
  const side =
    tab === 'notes'
      ? pmdOvNotes(p, 50)
      : `${docs.length ? docs.map(a => `<div class="pmt-pend">${svg('file', 13)}<div><b>${esc(a.name)}</b><em>確認層第 15 輪接上後顯示版本與確認狀態</em></div></div>`).join('') : '<div class="ssot-dim pmd-none">還沒有確認文件（預算單、獎金單）</div>'}<div class="ssot-dim pmr-m-note">成員不能按「確認」；可以留備註提問。</div>`;
  return pmdSplit(main, `<aside class="ssot-insp pmr-insp" aria-label="確認文件" data-pmt-fin-side="${tab}">${seg}${side}</aside>`, 'pmt-fin');
}

/* 安全線 H2：開新議題串、結案只給可以整理這個專案的人（伺服器 applyThread 同一條）。 */
const pmtBaseFormThread = formThread;
formThread = function (pid) {
  const p = P(pid);
  if (p && !pmCanLinkTo(p)) return deny();
  return pmtBaseFormThread.apply(this, arguments);
};
const pmtBaseFormThreadClose = formThreadClose;
formThreadClose = function (tid) {
  const t = (DB.threads || []).find(x => x.id === tid);
  const p = t ? P(t.p) : null;
  if (p && !pmCanLinkTo(p)) return deny();
  return pmtBaseFormThreadClose.apply(this, arguments);
};

/* 既有子視圖的接線：Evidence（舊 3）、議題串（舊 2）、成員的財務（舊 4）換成新版。 */
const pmtBaseLegacy = pmLegacy;
pmLegacy = function (oldTab) {
  const p = P(S.proj);
  if (p && !S.pmList) {
    if (oldTab === 3) return pmtEvidence(p);
    if (oldTab === 2) return pmtThreads(p);
    if (oldTab === 4 && !isOwner()) return pmtMemberFinance(p);
  }
  return pmtBaseLegacy.apply(this, arguments);
};
