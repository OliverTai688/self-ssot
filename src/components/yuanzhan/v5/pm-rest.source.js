/* ==================================================================
   專案其餘介面（上）：新增／編輯（P-02）、成員與權限（P-03）、承諾（P-04）、
   文件庫（P-05）、成員視角總表（P-20）、新專案設定清單與 AI 起頭建議（P-21）
   新版介面第 11 輪（PLN-077 · docx 第 7 章；Owner #1 負責人隨時調整成員、#2 獎金以確認文件為準、#47）

   P-02：「新專案」不開視窗：總表最上面插一列草稿並選取，右側檢查器是新建狀態；建立後同一個
     檢查器就是編輯狀態（就地改、自動保存）。專案內的「編輯」改成總覽右側檢查器的編輯狀態。
     「只有負責人看得到」段（獎金比例、上限、成本預算）只對負責人畫出來（成員 DOM 裡沒有這段）。
     成本預算：確認層（RES-048）第 15 輪接上前仍是手填參考值，hover 說明。
   P-03：總覽檢查器「成員與權限」：每人一列（為什麼參與＝第二行），等級 chip 只有負責人可點，
     點了是小浮層（自動／檢視／編輯／不參與）；選了立刻寫 projects.members（伺服器同樣只收負責人送的）。
     中間「成員能做什麼」表隨選擇即時更新；每格 hover 伺服器規則編號。
   P-04：左樹「承諾」＝專案模組裡的一張表（不再跳到承諾模組）：篩選、文件分組、6–9 月履行月格、
     檢查器（條文全文、履行證據、補一筆履行紀錄、AI 備註＝承諾物件上的 AI 分段）。舊承諾模組仍在。
   P-05：左樹「文件庫」＝跨專案一張表：確認文件／合約／會議／我上傳的＋專案篩選＋全文搜尋。
     全文搜尋（檔名、內容、AI 名稱）：資料庫模式走 /api/company/operating/drive/search，
     伺服器先用 canSeeAsset 過濾再算片段與筆數；示範站在瀏覽器裡搜 store（store 本來就已依席位過濾）。
   P-20：成員看到的總表：只列參與的專案、「我的角色」欄、沒有重要度與財務欄；右側「我的待處理」。
   P-21：新專案總覽：四件事一張表（每列就地動作；「連結雲端資料夾」取代第 10 輪留在系統上傳空狀態的
     「啟用專案硬碟」）、還沒有的東西三行、右側 AI 起頭建議（依日誌原文，採用＝按下才寫入）。

   AI 草稿的資料契約（第 18 輪 ai/drafts 上 main 前不呼叫模型）：
     pmrStartSuggest(p) → [{ id, title, quote:{ day, text }, apply() }]，source='rule'（日誌原文比對）；
     第 18 輪接上後改由伺服器回同一形狀、source='ai'，畫面不用改。每一則採用都是使用者按下才 commit。
   ================================================================== */

S.pmr = S.pmr || { draft: null, edit: '', pop: '', perm: {}, setup: {}, ovSide: {}, cm: { f: 'all', q: '', sel: '', view: 'table', side: 'insp' }, lib: { f: 'all', q: '', proj: '', sel: '', tab: 'preview', view: 'table', remote: null }, my: 'todo' };
S.pmFace = S.pmFace || '';

const pmrBtn = (label, fn, cls, attrs) =>
  `<button type="button" class="${cls || 'btn sm'}" ${attrs || ''} ${bind('click', (event, element) => {
    event.stopPropagation();
    fn(element, event);
  })}>${label}</button>`;
const pmrMd = d => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(5) : '');
const pmrSeg = (tabs, cur, set, attr) =>
  `<span class="ssot-seg pm-side-seg pmr-seg" ${attr || ''}>${tabs
    .map(([k, nm]) => `<button type="button" class="${cur === k ? 'on' : ''}" aria-pressed="${cur === k}" data-pmr-side="${k}" ${bind('click', () => set(k))}>${nm}</button>`)
    .join('')}</span>`;
/** AI 分段：第 30 輪的物件 AI（伺服器再查權限）；沒有元件時只顯示 chip。 */
function pmrAiPanel(type, id, label) {
  if (typeof aiInspectorHtml === 'function' && id) return `<div class="pmr-ai" data-pmr-ai="${esc(type + ':' + id)}">${aiInspectorHtml({ type, id, label })}</div>`;
  return `<div class="pmf-ai-off" data-pmr-ai><span class="ssot-chip muted">AI 未接上</span></div>`;
}
/**
 * AI 草稿：呼叫既有的物件 AI（第 30 輪 /api/company/operating/ai/objects，伺服器再查一次這個人看不看得到這個物件，Owner #47），
 * 不釘、開新對話，拿回答的文字當草稿。第 18 輪 ai/drafts 目前只有 generate／read401／summarize 三種動作，沒有會議結論、
 * 議題收尾、專案起頭，所以走物件 AI；畫面只放草稿，使用者按「採用」才 commit。示範站或伺服器拒絕時回 null，呼叫端退回規則草稿。
 */
async function pmrAiDraft(type, id, question) {
  if (typeof OP_LIVE === 'undefined' || !OP_LIVE) return { text: '', err: '示範站不呼叫 AI' };
  let res;
  try {
    const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(90000) : undefined;
    res = await fetch('/api/company/operating/ai/objects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ objectType: type, objectId: id, question, pin: false, fresh: true }), signal });
  } catch (e) {
    return { text: '', err: '連不上 AI' };
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    return { text: '', err: data.error || 'AI 沒有回應' };
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let text = '';
  let done = '';
  try {
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      buf += dec.decode(r.value, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) >= 0) {
        const raw = buf.slice(0, cut);
        buf = buf.slice(cut + 2);
        let event = 'message';
        let data = '';
        raw.split('\n').forEach(line => {
          if (line.startsWith('event: ')) event = line.slice(7);
          else if (line.startsWith('data: ')) data += line.slice(6);
        });
        if (!data) continue;
        const d = JSON.parse(data);
        if (event === 'delta') text += d.text || '';
        else if (event === 'reset') text = '';
        else if (event === 'done') done = (d.message && d.message.text) || text;
      }
    }
  } catch (e) {
    /* 串流中斷：用目前拿到的文字 */
  }
  const out = String(done || text || '').trim();
  return out ? { text: out, err: '' } : { text: '', err: 'AI 沒有給草稿' };
}
/**
 * 第 20 輪：會議結論、議題收尾五欄、新專案起頭改走 ai/drafts 的三種動作（伺服器用提問者權限再查一次物件、只送那個物件
 * 需要的欄位、費用照帳本記）。回傳形狀與 pmrAiDraft 相同（{ text, err }）：結論只回結論本身，其他回「標籤：內容（依據：…）」
 * 一行一欄，呼叫端原本的 pmrAiField 照樣讀。示範站、示範模式、伺服器拒絕時 err 有值，呼叫端退回規則草稿。
 */
async function pmrAiDraftAct(action, ref) {
  if (typeof OP_LIVE === 'undefined' || !OP_LIVE) return { text: '', err: '示範站不呼叫 AI' };
  let res;
  try {
    const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(90000) : undefined;
    res = await fetch('/api/company/operating/ai/drafts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ref }), signal });
  } catch (e) {
    return { text: '', err: '連不上 AI' };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.draft) return { text: '', err: data.error || 'AI 沒有回應' };
  const d = data.draft;
  if (d.mock) return { text: '', err: '示範模式（AI 沒接上）' };
  const fields = (d.fields || []).filter(f => f && f.value != null && String(f.value).trim());
  if (!fields.length) return { text: '', err: 'AI 找不到依據' };
  if (action === 'meeting_recap') return { text: String(fields[0].value), err: '' };
  const basis = f => (f.source && f.source.label && action === 'project_start' ? '（依據：' + f.source.label + '）' : '');
  return { text: fields.map(f => f.label + '：' + String(f.value) + basis(f)).join('\n'), err: '' };
}
/** 從 AI 的回答裡取「標籤：內容」那一行。 */
function pmrAiField(text, label) {
  const m = String(text || '').match(new RegExp('(?:^|\\n)\\s*[-*·•]?\\s*' + label + '\\s*[:：]\\s*(.+)'));
  const v = m ? m[1].trim() : '';
  return /^(沒有依據|無|—|-)$/.test(v) ? '' : v.slice(0, 200);
}

/** 所有寫入前的權限：與 formProject 同一條（負責人或可編輯這個專案的人）。 */
const pmrCanEdit = p => !!p && (isOwner() || editable(p));

/* ================================================================== */
/* 左樹：承諾、文件庫是專案模組裡的兩個面（S.pmFace）                   */
/* ================================================================== */
function pmrFace(face) {
  if (S.wb !== 'project') nav('project', 0);
  pmList();
  S.pmFace = face;
  S.pmr.draft = null;
  render();
}
const pmrBaseList = pmList;
pmList = function () {
  S.pmFace = '';
  return pmrBaseList.apply(this, arguments);
};
const pmrBaseOpen = pmOpen;
pmOpen = function (pid) {
  S.pmFace = '';
  return pmrBaseOpen.apply(this, arguments);
};

const pmrBaseTree = pmTree;
pmTree = function () {
  // P-20：成員的左樹只列參與的專案（與總表、伺服器同一條）；總表、我的專案的計數跟著變
  let html;
  if (isOwner()) html = pmrBaseTree();
  else {
    const keep = DB.projects;
    DB.projects = keep.filter(p => pmIsMember(p) || (S.wb === 'project' && !S.pmList && p.id === S.proj));
    try {
      html = pmrBaseTree();
    } finally {
      DB.projects = keep;
    }
  }
  const onIndex = S.wb === 'project' && S.pmList;
  const item = (label, count, on, fn, attrs) =>
    `<button type="button" class="om-ti${on ? ' on' : ''}" ${attrs || ''} ${bind('click', () => fn())}><span>${esc(label)}</span>${count === '' || count == null ? '' : `<em>${esc(String(count))}</em>`}</button>`;
  const cut = key => new RegExp(`<button type="button" class="om-ti[^"]*" data-pm-tree="${key}"[\\s\\S]*?</button>`);
  // 承諾只給負責人（成員的承諾在營運「承諾」看自己的那幾條）；文件庫誰都有，但只列看得到的檔。
  html = html.replace(
    cut('commit'),
    isOwner() ? item('承諾', (DB.commitments || []).length, onIndex && S.pmFace === 'commit', () => pmrFace('commit'), 'data-pm-tree="commit"') : ''
  );
  html = html.replace(cut('files'), item('文件庫', '', onIndex && S.pmFace === 'lib', () => pmrFace('lib'), 'data-pm-tree="files"'));
  if (onIndex && S.pmFace) html = html.replace(/(data-pm-tree="index")/, '$1').replace(/class="om-ti on"([^>]*data-pm-tree="(index|mine)")/g, 'class="om-ti"$1');
  // 對話底下列出頻道（P-16）：在這個專案的「對話」分頁時展開
  const p = P(S.proj);
  if (p && S.wb === 'project' && !S.pmList && pmKey() === 'chat' && typeof pmrChannelTree === 'function') {
    html = html.replace(/(<button type="button" class="om-ti[^"]*" data-pm-tree-tab="chat"[\s\S]*?<\/button>)/, `$1${pmrChannelTree(p)}`);
  }
  return html;
};

/* ================================================================== */
/* P-02 新增／編輯專案                                                 */
/* ================================================================== */
const PMR_TYPES = ['行銷服務型', '產品交付型', '混合型', '未確認'];
const PMR_TYPE_TIP = {
  行銷服務型: '獎金 15% ＋5% ＋5%（上限 25%）',
  產品交付型: '獎金 8% ＋4% ＋3%（上限 15%）',
  混合型: '依合約各段分別計算',
  未確認: '啟動前要確認類型（契約 §8.3）'
};
const PMR_LOCK_TIP = '只有負責人看得到（FIN-10）：成員畫面不畫這一段，伺服器也不送其他專案的比例、上限與預算';
const PMR_BUDGET_TIP = '確認層（RES-048）第 15 輪接上後改讀預算單的已確認值；在那之前這裡是手填參考值';

function pmrNewDraft() {
  return { t: '', client: '', goal: (DB.goals && DB.goals[0] && DB.goals[0].id) || '', type: '未確認', owner: isOwner() ? DB.me : DB.me, status: '商機', next: '', tier: 0, rate: '', cap: '', budget: '', init: false };
}
/** 總覽右側切回專案檢查器：收掉抽屜、右側回「檢查器」、不選任何列（編輯、成員兩個入口共用）。 */
function pmrShowInsp(p) {
  if (S.stack && S.stack.length && typeof closeDrawer === 'function') closeDrawer(true);
  if (S.pmr.ovSide) S.pmr.ovSide[p.id] = 'insp';
  S.pmd.ov.sel = '';
  S.pmd.ov.side = 'insp';
}
const pmrBaseFormProject = formProject;
/** 新專案：總表插一列草稿；編輯：總覽右側檢查器的編輯狀態。 */
formProject = function (id) {
  if (id) {
    const p = P(id);
    if (!p) return;
    if (!pmrCanEdit(p)) return deny();
    S.pmr.edit = p.id;
    // 26h：編輯器畫在總覽的右側檢查器——先收掉蓋在上面的抽屜（快覽、專案檢查器），右側切回「檢查器」、不選任何列，
    // 否則按了「編輯」畫面沒變（編輯器被抽屜或備註／任務檢查器擋住）
    pmrShowInsp(p);
    if (S.wb !== 'project' || S.pmList || S.proj !== p.id) {
      S.proj = p.id;
      if (S.wb !== 'project') nav('project', 0);
      S.pmList = false;
      S.pmFace = '';
      pmGo('overview');
    } else render();
    return;
  }
  if (S.wb !== 'project') nav('project', 0);
  pmrBaseList();
  S.pmFace = '';
  S.pmr.draft = pmrNewDraft();
  S.pmr.edit = '';
  S.pmMt.pick = {};
  S.pmMt.sel = 'draft';
  render();
  setTimeout(() => {
    const el = getById('pmrName');
    if (el) el.focus();
  }, 40);
};

/** 編輯狀態的一個欄位：改了就存（一筆 commit）。 */
function pmrSet(p, key, value, label) {
  if (!pmrCanEdit(p)) return deny();
  if (['rate', 'cap', 'budget'].includes(key) && !isOwner()) return deny();
  const v = ['rate', 'cap', 'budget', 'tier'].includes(key) ? Number(value) || 0 : String(value || '').trim();
  if (key === 't' && !v) return toast('專案名稱不能空白');
  if (String(p[key] ?? '') === String(v)) return;
  const before = p[key];
  commit(
    'update',
    '專案',
    p.t,
    () => {
      p[key] = v;
      return [`${esc(label)} → <b>${esc(String(v === '' ? '（清空）' : v))}</b>`];
    },
    () => {
      p[key] = before;
    }
  );
}

function pmrField(label, inner, attrs) {
  return `<label class="pmr-f" ${attrs || ''}><span class="pmr-fl">${label}</span>${inner}</label>`;
}
/** 檢查器：新建（p 為 null，讀 S.pmr.draft）或編輯（p）。 */
function pmrEditor(p) {
  const d = p || S.pmr.draft;
  if (!d) return '';
  const isNew = !p;
  const can = isNew || pmrCanEdit(p);
  const ro = can ? '' : 'disabled';
  const onSet = (key, label) =>
    bind('change', (event, element) => {
      if (isNew) {
        d[key] = element.value;
        return;
      }
      pmrSet(p, key, element.value, label);
    });
  const live = (key) => (isNew ? bind('input', (event, element) => (d[key] = element.value)) : '');
  const goals = (DB.goals || []).map(g => `<option value="${esc(g.id)}" ${g.id === d.goal ? 'selected' : ''}>${esc(g.t)}</option>`).join('');
  const people = (isOwner() ? PEOPLE_OPTS() : PEOPLE_OPTS().filter(o => o[0] === DB.me || o[0] === d.owner)).map(o => `<option value="${esc(o[0])}" ${o[0] === d.owner ? 'selected' : ''}>${esc(o[1])}</option>`).join('');
  const types = `<span class="pmr-chips" role="radiogroup" aria-label="專案類型">${PMR_TYPES.map(
    t => `<button type="button" role="radio" aria-checked="${d.type === t}" class="pmr-chip${d.type === t ? ' on' : ''}" title="${esc(PMR_TYPE_TIP[t])}" ${ro} data-pmr-type="${esc(t)}" ${bind('click', event => {
      event.preventDefault();
      if (isNew) {
        d.type = t;
        render();
      } else pmrSet(p, 'type', t, '專案類型');
    })}>${esc(t)}</button>`
  ).join('')}</span>`;
  const tier = Number(d.tier) || 0;
  const tierHtml = `<span class="pm-tier pm-tier-ed" role="group" aria-label="重要度 ${tier} / 5">${[1, 2, 3, 4, 5]
    .map(i => `<button type="button" class="${i <= tier ? 'on' : ''}" aria-label="重要度 ${i}" ${ro} ${bind('click', event => {
      event.preventDefault();
      const v = i === tier ? 0 : i;
      if (isNew) {
        d.tier = v;
        render();
      } else pmmSetBrief(p, { tier: v });
    })}><i></i></button>`)
    .join('')}</span>`;
  const statusField = isNew
    ? `<select class="om-in" aria-label="狀態" ${onSet('status', '狀態')}>${['商機', '進行中', '驗收中'].map(s => `<option ${s === d.status ? 'selected' : ''}>${s}</option>`).join('')}</select>`
    : `<span class="pmr-static">${pmStatusChip('project', p.id)}</span>`;
  const lock = isOwner()
    ? `<div class="pmr-sec" data-pmr-owner-only><div class="pmr-sh"><b>只有負責人看得到</b><span class="pmr-lock" title="${esc(PMR_LOCK_TIP)}">${svg('lock', 12)}</span></div>
      <div class="pmr-grid">${pmrField('獎金比例 %', `<input class="om-in" type="number" min="0" max="100" step="0.5" value="${esc(String(d.rate ?? ''))}" aria-label="獎金比例 %" ${live('rate')} ${onSet('rate', '獎金比例 %')}>`)}${pmrField(
        '獎金上限 %',
        `<input class="om-in" type="number" min="0" max="100" step="0.5" value="${esc(String(d.cap ?? ''))}" aria-label="獎金上限 %" ${live('cap')} ${onSet('cap', '獎金上限 %')}>`
      )}</div>
      ${pmrField('成本預算', `<input class="om-in" type="number" min="0" step="1000" value="${esc(d.budget ? String(d.budget) : '')}" placeholder="沒有資料 · 上傳預算單後由確認層帶入" title="${esc(PMR_BUDGET_TIP)}" aria-label="成本預算" ${live('budget')} ${onSet('budget', '成本預算')}>`)}</div>`
    : '';
  const head = isNew
    ? `<div class="pmr-ih">${pmrSeg([['new', '新專案'], ['ai', 'AI']], S.pmr.newTab || 'new', k => ((S.pmr.newTab = k), render()))}</div>`
    : `<div class="pmr-ih"><b class="pmr-ititle">編輯專案</b><span class="pmd-sp"></span>${pmrBtn(svg('x', 13), () => ((S.pmr.edit = ''), render()), 'pmf-ic', 'aria-label="結束編輯" data-pmr-edit-close')}</div>`;
  if (isNew && S.pmr.newTab === 'ai')
    return `<aside class="ssot-insp pmr-insp" aria-label="新專案" data-pmr-editor="new">${head}<div class="pmf-ai-off"><span class="ssot-chip muted">建立後才能問 AI</span><span class="ssot-dim">AI 起頭建議在專案總覽右側</span></div></aside>`;
  const body = `${head}
    <div class="pmr-sec"><div class="pmr-sh"><b>基本</b>${!isNew && p.no ? `<span class="ssot-dim mono" title="專案編號（資料夾序號），唯讀">${esc(p.no)}</span>` : ''}</div>
      ${pmrField('專案名稱 <i>*</i>', `<input id="pmrName" class="om-in" type="text" maxlength="120" value="${esc(d.t || '')}" placeholder="例如：柏翰 · Google Workspace 導入" aria-label="專案名稱" ${ro} ${live('t')} ${onSet('t', '專案名稱')} ${bind('keydown', (event) => {
        if (!isNew || event.isComposing || event.keyCode === 229 || event.key !== 'Enter') return;
        event.preventDefault();
        pmrCreate();
      })}>`)}
      <div class="pmr-grid">${pmrField('客戶', `<input class="om-in" type="text" maxlength="80" value="${esc(d.client || '')}" aria-label="客戶" ${ro} ${live('client')} ${onSet('client', '客戶')}>`)}${pmrField(
        '對齊目標',
        `<select class="om-in" aria-label="對齊目標" ${ro} ${onSet('goal', '對齊目標')}><option value="">還沒對齊目標</option>${goals}</select>`
      )}</div>
      ${pmrField('專案類型 <i>*</i>', types, 'data-pmr-types')}
      <div class="pmr-grid">${pmrField('負責人', `<select class="om-in" aria-label="負責人" ${isOwner() || isNew ? '' : 'disabled'} ${onSet('owner', '負責人')}>${people}</select>`)}${pmrField('狀態', statusField)}</div>
    </div>
    <div class="pmr-sec"><div class="pmr-sh"><b>下一步與重要度</b></div>
      ${pmrField('下一步', `<input class="om-in" type="text" maxlength="200" value="${esc(d.next || '')}" placeholder="這個案子接下來要做的一件事" aria-label="下一步" ${ro} ${live('next')} ${onSet('next', '下一步')}>`)}
      <div class="pmr-row"><span class="pmr-fl">重要度</span>${tierHtml}</div>
      ${isNew ? '' : pmrField('專案說明', `<textarea class="om-in" rows="2" maxlength="600" aria-label="專案說明" ${ro} ${onSet('desc', '專案說明')}>${esc(d.desc || '')}</textarea>`)}
    </div>
    ${lock}`;
  const foot = isNew
    ? `<div class="pmr-foot">${pmrBtn(`${svg('refresh', 13)} 用範本初始化期與階段${d.init ? ' ' + svg('check', 12) : ''}`, () => ((d.init = !d.init), render()), 'btn sm pmr-init' + (d.init ? ' on' : ''), `aria-pressed="${!!d.init}" data-pmr-init`)}<span class="pmd-sp"></span>${pmrBtn('取消', () => {
        S.pmr.draft = null;
        S.pmMt.sel = '';
        render();
      }, 'btn sm', 'data-pmr-cancel')}${pmrBtn('建立', () => pmrCreate(), 'btn sm pri', 'data-pmr-create')}</div>`
    : `<div class="pmr-foot">${!pmCycles(p.id).length && can ? pmrBtn(`${svg('refresh', 13)} 用範本初始化期與階段`, () => ((S.proj = p.id), pmInitForm()), 'btn sm', 'data-pmr-init') : ''}<span class="pmd-sp"></span><span class="ssot-dim">改了就保存</span></div>`;
  return `<aside class="ssot-insp pmr-insp" aria-label="${isNew ? '新專案' : '編輯專案'}" data-pmr-editor="${isNew ? 'new' : esc(p.id)}">${body}${foot}</aside>`;
}

function pmrCreate() {
  const d = S.pmr.draft;
  if (!d) return;
  const name = String(d.t || '').trim();
  if (!name) {
    toast('先寫專案名稱');
    const el = getById('pmrName');
    if (el) el.focus();
    return;
  }
  if (!d.type) return toast('選一個專案類型');
  const p = {
    id: nid('PRJ'),
    t: name,
    client: String(d.client || '').trim(),
    goal: d.goal || '',
    type: d.type,
    owner: isOwner() ? d.owner || DB.me : DB.me,
    status: d.status || '商機',
    next: String(d.next || '').trim().slice(0, 200),
    tier: Number(d.tier) || 0,
    rate: isOwner() ? Number(d.rate) || 0 : 0,
    cap: isOwner() ? Number(d.cap) || 0 : 0,
    budget: isOwner() ? Number(d.budget) || 0 : 0,
    repo: '—',
    start: TODAY,
    delivery: []
  };
  const init = !!d.init;
  commit(
    'create',
    '專案',
    p.t,
    () => {
      DB.projects.push(p);
      S.proj = p.id;
      return ['專案總表新增一列', '下一步：在總覽完成「開始設定這個專案」'];
    },
    () => {
      DB.projects = DB.projects.filter(x => x.id !== p.id);
    }
  );
  S.pmr.draft = null;
  S.pmr.edit = p.id;
  S.pmMt.sel = 'pj:' + p.id;
  render();
  if (init) pmInitForm();
}

/** 總表：草稿列＋右側新建／編輯檢查器；成員看成員版（P-20）。 */
const pmrBaseIndex = PMV.index;
PMV.index = function () {
  if (S.pmFace === 'commit' && isOwner()) return pmrCommitView();
  if (S.pmFace === 'lib') return pmrLibView();
  if (!isOwner()) return pmrMemberIndex();
  let html = pmrBaseIndex();
  const editing = S.pmr.edit && !S.pmr.draft ? P(S.pmr.edit) : null;
  const picked = Object.keys(S.pmMt.pick || {}).length;
  if (S.pmr.draft) {
    const d = S.pmr.draft;
    const cols = (html.match(/<thead>[\s\S]*?<\/thead>/) || [''])[0].split('<th').length - 1 || 6;
    const row = `<tr class="ssot-r on pmr-draft-row" data-pmr-draft aria-selected="true"><td colspan="${cols}"><div class="pmr-draft-c"><span class="pm-ix-row pm-mt-name"><b>${esc(d.t || '新專案（草稿）')}</b><em>${esc(d.client || '未填客戶')}</em></span><span class="ssot-st muted">${esc(d.status || '商機')}</span><span class="ssot-who">${av(d.owner)}${esc(person(d.owner))}</span><span class="ssot-dim">—</span></div></td></tr>`;
    html = html.replace(/<tbody>/, '<tbody>' + row);
  }
  const side = !picked && (S.pmr.draft ? pmrEditor(null) : editing ? pmrEditor(editing) : '');
  if (side) html = html.replace('<div class="ssot-split">', '<div class="ssot-split open">').replace(/<\/div><\/div>\s*$/, side + '</div></div>');
  // 第 42 輪（Owner 2026-12-07 專案列表照 after P-01 逐項對照）：標題列右上是「文件庫」次要按鈕＋「新專案」主按鈕，
  // 左樹也有文件庫（functions_kept：右上次要按鈕＋左樹）。之前把標題列的文件庫拿掉，這輪照 after 放回來。
  return html;
};

/* ================================================================== */
/* P-03 成員與權限                                                     */
/* ================================================================== */
const PMR_LEVEL = { owner: '負責人', lead: '負責', edit: '編輯', view: '檢視', auto: '編輯', none: '不參與' };
/** 這個人在這個專案的等級與原因（與伺服器 projectAccessLevel 同一條）。 */
function pmrLevel(p, who) {
  if (who === 'yz') return { level: 'owner', why: '可以全部調整' };
  if (p.owner === who) return { level: 'lead', why: '帶領這個專案' };
  const explicit = pmMemberLevel(p, who);
  const auto = pmMemberAuto(p, who);
  if (explicit) return { level: explicit, why: auto ? auto + ' · 明確設定' : '明確加入' };
  if (auto) return { level: 'auto', why: auto + ' · 自動' };
  return { level: 'none', why: '不參與' };
}
function pmrSetMember(p, who, level) {
  if (!isOwner()) return toast('專案成員由負責人調整。');
  const before = p.members;
  const next = { ...(before && typeof before === 'object' ? before : {}) };
  if (level === 'view' || level === 'edit') next[who] = level;
  else delete next[who];
  S.pmr.pop = '';
  commit(
    'update',
    '專案成員',
    p.t,
    () => {
      p.members = next;
      const r = pmrLevel(p, who);
      return [`${esc(person(who))} → <b>${esc(PMR_LEVEL[r.level])}</b>（${esc(r.why)}）`, '雲端資料夾、系統上傳、財務的可見範圍跟著改'];
    },
    () => {
      p.members = before;
    }
  );
  S.pmr.perm[p.id] = true;
}
function pmrMemberPop(p, who) {
  const r = pmrLevel(p, who);
  const auto = pmMemberAuto(p, who);
  const cur = pmMemberLevel(p, who) || (auto ? 'auto' : 'none');
  const opt = (k, title, sub, dis) =>
    `<button type="button" role="option" aria-selected="${cur === k}" class="pmr-pop-o${cur === k ? ' on' : ''}" ${dis ? `disabled title="${esc(dis)}"` : ''} data-pmr-level="${k}" ${bind('click', event => {
      event.stopPropagation();
      pmrSetMember(p, who, k === 'auto' || k === 'none' ? '' : k);
    })}><b>${esc(title)}</b><em>${esc(sub)}</em></button>`;
  return `<div class="pmr-pop" role="listbox" aria-label="${esc(person(who))} 在這個專案" data-pmr-pop="${esc(who)}"><div class="pmr-pop-h">${esc(person(who))} 在這個專案</div>
    ${auto ? opt('auto', '自動（' + auto + '）', '可以整理') : ''}
    ${opt('view', '檢視', '看進度、任務與文件；不看金額，不能整理')}
    ${opt('edit', '編輯', '可以整理檔案與階段')}
    ${opt('none', '不參與', '看不到這個專案', auto ? '有負責的工作時一定參與；把工作改給別人後才能設為不參與' : '')}
    <div class="pmr-pop-f">只有專案負責人能改；伺服器同樣只收負責人送的</div></div>`;
}
function pmrMembersSection(p) {
  const rows = Object.keys(DB.people || {})
    .map(w => ({ w, ...pmrLevel(p, w) }))
    .filter(x => x.level !== 'none' || S.pmr.pop === p.id + ':' + x.w);
  const others = Object.keys(DB.people || {}).filter(w => pmrLevel(p, w).level === 'none');
  const tone = { owner: 'pri', lead: 'pri', edit: 'ok', auto: 'ok', view: 'muted', none: 'muted' };
  const list = rows
    .map(x => {
      const canPick = isOwner() && x.level !== 'owner' && x.level !== 'lead';
      const open = S.pmr.pop === p.id + ':' + x.w;
      const chip = `<span class="ssot-st ${tone[x.level]}">${esc(PMR_LEVEL[x.level])}</span>${canPick ? svg('chevronDown', 11) : ''}`;
      return `<div class="pmr-m${open ? ' open' : ''}" data-pmr-member="${esc(x.w)}"><span class="ssot-who">${av(x.w)}<span class="pmr-m-t"><b>${esc(person(x.w))}</b><em>${esc(x.why)}</em></span></span>
        ${canPick ? pmrBtn(chip, () => ((S.pmr.pop = open ? '' : p.id + ':' + x.w), (S.pmr.perm[p.id] = true), render()), 'pmr-lv', `aria-haspopup="listbox" aria-expanded="${open}" data-pmr-lv="${esc(x.w)}"`) : `<span class="pmr-lv ro" title="${x.level === 'owner' || x.level === 'lead' ? '負責人與帶領人不能改等級' : '只有負責人能改（DP10）'}">${chip}</span>`}
        ${open ? pmrMemberPop(p, x.w) : ''}</div>`;
    })
    .join('');
  const add =
    isOwner() && others.length
      ? pmrBtn(`${svg('plus', 12)} 加入`, () => {
          const w = others[0];
          S.pmr.pop = p.id + ':' + w;
          S.pmr.perm[p.id] = true;
          render();
        }, 'pmd-link', 'data-pmr-add')
      : '';
  const empty = !others.length && rows.length <= 1 ? '<div class="ssot-dim pmd-none">目前沒有其他成員可以加入</div>' : '';
  return `<section class="pmr-members" data-pmr-members><div class="pmd-sec-h"><b>成員與權限</b><span class="pmd-sp"></span>${add}</div>${list}${empty}
    <div class="ssot-dim pmr-m-note">${pmrBtn('誰能看與整理：雲端資料夾、系統上傳、階段、財務', () => ((S.pmr.perm[p.id] = !S.pmr.perm[p.id]), render()), 'pmd-link', `data-pmr-perm-toggle aria-pressed="${!!S.pmr.perm[p.id]}"`)}</div></section>`;
}

/** 「成員能做什麼」：範圍 × 每個參與的人。格子由等級推，與伺服器同一條規則。 */
const PMR_SCOPES = [
  ['cloud', '雲端資料夾（Google）', 'SSOT-13 · canEditProjectFiles'],
  ['upload', '系統上傳（R2）與收件匣', 'SSOT-13 · canSeeAsset'],
  // 26h（Owner #84）：期的預算是金額，跟期的範圍與狀態拆開——「檢視」看得到期，看不到預算
  ['cycle', '期的範圍與狀態', 'SSOT-13 · polishLeads'],
  ['budget', '期與專案的預算', 'SSOT-13 · polishLeads · #84 financeProjectIds'],
  ['stage', '階段、里程碑、任務', 'SSOT-10 · applyIssue'],
  ['fin', '財務 · 已確認數字', 'FIN-10 · operating-store-scope'],
  ['bonus', '財務 · 獎金比例與上限', 'FIN-10'],
  ['notes', '備註（人與 AI）', 'P-18 · applyComment']
];
function pmrCan(level, scope) {
  if (level === 'owner') return 'edit';
  if (level === 'none') return 'none';
  if (scope === 'bonus') return 'lock';
  if (level === 'lead') return scope === 'fin' ? 'see' : 'edit';
  const edit = level === 'edit' || level === 'auto';
  // 26h（Owner #84）：「檢視」看不到金額（財務、預算），伺服器 store 也不送
  if (level === 'view' && (scope === 'fin' || scope === 'budget')) return 'none';
  if (scope === 'cycle' || scope === 'fin' || scope === 'budget') return 'see';
  if (scope === 'notes') return 'edit';
  return edit ? 'edit' : 'see';
}
const PMR_CAN_LABEL = { edit: '可以整理', see: '看得到', lock: '只有負責人', none: '看不到' };
function pmrPermTable(p) {
  const people = Object.keys(DB.people || {})
    .map(w => ({ w, ...pmrLevel(p, w) }))
    .filter(x => x.level !== 'none');
  const head = `<tr><th>範圍</th>${people.map(x => `<th>${esc(person(x.w))} · ${esc(PMR_LEVEL[x.level])}</th>`).join('')}<th>伺服器規則</th></tr>`;
  const ic = { edit: svg('check', 12), see: svg('search', 12), lock: svg('lock', 12), none: svg('x', 12) };
  const body = PMR_SCOPES.map(
    ([k, label, rule]) =>
      `<tr data-pmr-scope="${k}"><td>${esc(label)}</td>${people
        .map(x => {
          const c = pmrCan(x.level, k);
          return `<td class="pmr-c ${c}" data-pmr-cell="${esc(x.w)}:${k}" title="${esc(rule)}">${ic[c]}<span>${PMR_CAN_LABEL[c]}</span></td>`;
        })
        .join('')}<td class="ssot-dim" title="${esc(rule)}">${esc(rule.split(' · ')[0])}</td></tr>`
  ).join('');
  return `<section class="pmd-sec pmr-perm" data-pmr-perm><div class="pmd-sec-h"><b>成員能做什麼（隨右側設定即時更新）</b><span class="pmd-sp"></span>${pmrBtn(svg('x', 12), () => ((S.pmr.perm[p.id] = false), (S.pmr.pop = ''), render()), 'pmf-ic', 'aria-label="收起"')}</div>
    <div class="ssot-tbl-wrap"><table class="ssot-tbl pmr-perm-t" aria-label="成員能做什麼"><thead>${head}</thead><tbody>${body}</tbody></table></div></section>`;
}

/* 總覽檢查器：成員那一行換成「成員與權限」段；編輯狀態換成 P-02 的編輯器。 */
const pmrBaseProjInsp = pmdProjInsp;
pmdProjInsp = function (p) {
  if (S.pmr.edit === p.id && pmrCanEdit(p)) {
    const inner = pmrEditor(p);
    return inner.replace(/^<aside class="[^"]*"/, '<div class="pmr-insp-in"').replace(/<\/aside>$/, '</div>');
  }
  let html = pmrBaseProjInsp(p).replace(/<dt>成員<\/dt><dd [^>]*>[\s\S]*?<\/span><\/dd>/, '');
  const edit = pmrCanEdit(p) ? `<div class="pmr-edit-l">${pmrBtn(`${svg('pen', 12)} 編輯專案`, () => formProject(p.id), 'pmd-link', 'data-pmr-edit')}</div>` : '';
  return html.replace('</dl>', '</dl>' + edit + pmrMembersSection(p));
};
const pmrBaseOvMain = pmdOverviewMain;
pmdOverviewMain = function (p) {
  const html = pmrBaseOvMain(p);
  if (!S.pmr.perm[p.id]) return html;
  // 照 after：數字列下面就是對照表
  return html.replace(/(<div class="pmd-nums"[\s\S]*?<\/div><\/div>)/, `$1${pmrPermTable(p)}`);
};
/* 專案標題列的「成員」按鈕：打開檢查器的成員段＋對照表（不再開視窗）。 */
pmMembersForm = function (pid) {
  const p = P(pid);
  if (!p) return;
  if (!isOwner()) return toast('專案成員由負責人調整。');
  S.pmr.perm[p.id] = true;
  pmrShowInsp(p);
  // 26h：「成員與權限」段在檢查器的檢視狀態裡；正在編輯專案時先離開編輯，段落才看得到
  S.pmr.edit = '';
  if (pmKey() !== 'overview' || S.pmList) pmGo('overview');
  else render();
};

/* ================================================================== */
/* P-20 成員看到的總表＋我的待處理                                     */
/* ================================================================== */
function pmrMyRole(p) {
  const r = pmrLevel(p, DB.me);
  return r.level === 'lead' ? '負責人' : PMR_LEVEL[r.level];
}
function pmrMyTodo() {
  const out = [];
  DB.projects.filter(pmIsMember).forEach(p => {
    const short = pmdShort(p);
    pmLinked(p.id)
      .filter(x => !x.done)
      .forEach(x => {
        const i = x.issue;
        const mine = (Array.isArray(x.who) ? x.who : [x.who]).includes(DB.me) || (i && i.owner === DB.me);
        if (!mine) return;
        if (i && pmIsReview(i) && i.reviewResult === 'CHANGES_REQUESTED')
          out.push({ k: 'r:' + x.key, rank: 0, t: x.title, sub: short + ' · 退回：' + (i.reviewNote || '看原因'), crit: true, act: '重新送審', go: () => x.open() });
        else if (x.late) out.push({ k: 'l:' + x.key, rank: 1, t: x.title, sub: short + ' · ' + (x.src && x.src.label ? x.src.label : '') + ' · 逾期 ' + pmmLateDays(x.due) + ' 天', crit: true, act: '開啟', go: () => x.open() });
      });
    const unfiled = pmUnfiled(p.id).length;
    // 26h：「歸檔」只給可以整理專案硬碟的人（只能檢視的成員歸不了檔）
    if (unfiled && pmCanLinkTo(p)) out.push({ k: 'f:' + p.id, rank: 2, t: '收件匣 ' + unfiled + ' 個檔案', sub: short + ' · 系統上傳', act: '歸檔', go: () => pmmGo(p.id, 'drive') });
    pmMeetings(p.id)
      .filter(o => o.onDate <= TODAY && !o.recap && (o.actorIds || []).includes(DB.me))
      .forEach(o => out.push({ k: 'm:' + o.id, rank: 3, t: pmrMd(o.onDate).replace('-', '/') + ' ' + o.title, sub: short + ' · 缺結論', act: '寫結論', go: () => ((pmSel(p.id).meeting = o.id), pmmGo(p.id, 'meeting')) }));
  });
  return out.sort((a, b) => a.rank - b.rank);
}
function pmrMemberIndex() {
  const st = pmIxState();
  const mt = S.pmMt;
  const chip = mt.chip === 'lead' ? 'lead' : 'mine';
  const mineAll = DB.projects.filter(pmIsMember);
  const lead = mineAll.filter(p => p.owner === DB.me);
  const q = (st.q || '').trim().toLowerCase();
  const rows = (chip === 'lead' ? lead : mineAll)
    .filter(p => !q || [p.t, p.client, p.next].join(' ').toLowerCase().includes(q))
    .map(p => {
      const pending = pmLinked(p.id).filter(x => !x.done);
      return { key: 'pj:' + p.id, p, group: pmGroupOf(p).st, title: p.t, pending, late: pending.some(x => x.late) };
    })
    .sort(pmIxSort);
  const filters = ssotFilters({
    id: 'pmMtMine',
    chips: [
      { label: '我參與的', count: mineAll.length, on: chip === 'mine', onClick: () => ((mt.chip = 'mine'), render()) },
      { label: '我負責的', count: lead.length, on: chip === 'lead', onClick: () => ((mt.chip = 'lead'), render()) }
    ],
    search: { value: st.q, placeholder: '找專案', onInput: v => ((st.q = v), render()) }
  });
  const cols = [
    {
      k: 'title',
      label: '專案 · 客戶',
      type: 'html',
      get: r => `<button type="button" class="pm-ix-row pm-mt-name" data-pm-open="${esc(r.p.id)}" ${bind('click', event => {
        event.stopPropagation();
        pmOpen(r.p.id);
      })}><b>${esc(r.p.t)}</b><em>${esc(r.p.client || '未填客戶')}</em></button>`
    },
    // 第 42 輪：成員的總表也帶專案狀態——健康在狀態下一行、下一個里程碑與進度在期 · 階段（只列參與的專案，健康伺服器只給參與者）
    pmaStatusCol(),
    pmaStageCol(true),
    { k: 'role', label: '我的角色', type: 'html', w: '96px', get: r => `<span class="ssot-st ${r.p.owner === DB.me ? 'pri' : pmrMyRole(r.p) === '檢視' ? 'muted' : 'ok'}" data-pmr-role="${esc(r.p.id)}">${esc(pmrMyRole(r.p))}</span>` },
    { k: 'todo', label: '待處理', type: 'html', w: '86px', get: r => pmmTodoCell(r) },
    { k: 'next', label: '下一步', type: 'html', get: r => pmmNext(r.p) }
  ];
  const table = ssotTable({
    id: 'pmMtMine',
    label: '我參與的專案',
    cols,
    rows,
    selected: mt.sel,
    after: pmmExpand,
    empty: chip === 'lead' ? '你目前沒有帶領的專案' : '你目前沒有參與的專案',
    onRow: (r, how) => {
      mt.sel = r.key;
      if (how && how.open && how.via === 'key') return pmOpen(r.p.id);
      render();
    }
  });
  const lock = `<div class="pmr-lockline" data-pmr-lockline>${svg('lock', 14)}<div><div>沒有參與的專案不會出現在這裡（伺服器同樣不給這些專案的檔案、備註與財務）。</div><div class="ssot-dim">重要度、獎金比例、其他人的獎金這些欄位對成員不顯示。</div></div></div>`;
  const todo = pmrMyTodo();
  const side = `<aside class="ssot-insp pmr-insp" aria-label="我的待處理" data-pmr-mytodo>${pmrSeg([['todo', '我的待處理'], ['ai', 'AI']], S.pmr.my, k => ((S.pmr.my = k), render()))}${
    S.pmr.my === 'ai'
      ? `<div class="pmf-ai-off"><span class="ssot-chip muted">進專案後在檢查器問 AI</span></div>`
      : todo.length
        ? todo
            .map(
              x => `<div class="pmr-todo" data-pmr-todo="${esc(x.k)}"><div class="pmr-todo-t"><b>${esc(x.t)}</b><em class="${x.crit ? 'crit' : ''}">${esc(x.sub)}</em></div>${pmrBtn(esc(x.act), () => x.go(), 'btn sm pmr-act')}</div>`
            )
            .join('')
        : '<div class="ssot-dim pmd-none">沒有要你處理的事</div>'
  }</aside>`;
  // 視圖列（照 after）：表格｜看板；看板與負責人的 P-01 同一個元件，只放參與的專案
  const view = mt.view === 'board' ? 'board' : 'table';
  const top = `<div class="pmd-top pmm-top"><nav class="pmd-crumb" aria-label="位置"><span class="pmd-cb-on">專案</span><span aria-hidden="true">›</span><span class="pmd-cb-on">總表（${esc(person(DB.me))}）</span></nav><span class="pmd-sp"></span>${pmdSaved()}<span class="ssot-seg pmm-views" role="group" aria-label="視圖">${[['table', '表格'], ['board', '看板']]
    .map(([k, nm]) => `<button type="button" class="${view === k ? 'on' : ''}" aria-pressed="${view === k}" data-pmm-view="${k}" ${bind('click', () => ((mt.view = k), render()))}>${nm}</button>`)
    .join('')}</span></div>`;
  const draftSide = S.pmr.draft ? pmrEditor(null) : '';
  // 第 42 輪畫面驗證：手機上右側欄會變成底部抽屜（第 37 輪 G-22），「我的待處理」常駐抽屜會蓋住總表與快覽；
  // 手機改放在總表下面（同一份內容），只有新專案草稿才開抽屜。
  const phone = (doc.defaultView && doc.defaultView.innerWidth ? doc.defaultView.innerWidth : 1440) <= 760;
  const inlineTodo = phone && !draftSide ? side.replace(/^<aside class="ssot-insp pmr-insp"/, '<section class="pmr-insp pmr-mytodo-inline"').replace(/<\/aside>$/, '</section>') : '';
  if (inlineTodo) {
    return `${top}<div class="pm-view pm-view-index pm-mt pmr-mine"><div class="ssot-split"><div class="ssot-main">
    <div class="om-head"><div><div class="ssot-cap">專案 · ${esc(person(DB.me))} · 成員</div><h3 class="om-title">我參與的專案</h3></div><span class="pm-mt-acts"><button type="button" class="btn" data-pm-lib-btn ${bind('click', () => (typeof pmrFace === 'function' ? pmrFace('lib') : openFiles()))}>${svg('file', 13)} 文件庫</button><button type="button" class="btn pri" ${bind('click', () => formProject())}>${svg('plus', 13)} 新專案</button></span></div>
    ${filters}${view === 'board' ? pmmBoard(rows) : table}${lock}${inlineTodo}</div></div></div>`;
  }
  return `${top}<div class="pm-view pm-view-index pm-mt pmr-mine"><div class="ssot-split open"><div class="ssot-main">
    <div class="om-head"><div><div class="ssot-cap">專案 · ${esc(person(DB.me))} · 成員</div><h3 class="om-title">我參與的專案</h3></div><span class="pm-mt-acts"><button type="button" class="btn" data-pm-lib-btn ${bind('click', () => (typeof pmrFace === 'function' ? pmrFace('lib') : openFiles()))}>${svg('file', 13)} 文件庫</button><button type="button" class="btn pri" ${bind('click', () => formProject())}>${svg('plus', 13)} 新專案</button></span></div>
    ${filters}${view === 'board' ? pmmBoard(rows) : table}${lock}</div>${draftSide || side}</div></div>`;
}

/* ================================================================== */
/* P-21 新專案設定清單＋AI 起頭建議                                    */
/* ================================================================== */
/** 設定清單什麼時候出現：剛建的專案，或從別處（系統上傳空狀態）要求打開時。 */
function pmrNeedsSetup(p) {
  // 任務、會議可能是從營運掛進來的（after：「已有 1 件從營運掛進來」），不算設定過；
  // 還在「商機」而且期與硬碟都還沒有＝新專案。已經在跑的專案（進行中、驗收中）照舊看 P-06 總覽。
  return pmrCanEdit(p) && (pmIsFresh(p) || !!S.pmr.setup[p.id] || ((p.status || '商機') === '商機' && !pmCycles(p.id).length && !pmRoot(p.id)));
}
function pmrSetupOpen(pid) {
  S.pmr.setup[pid] = true;
  pmGo('overview');
}
const pmrBaseOverview = PMV.overview;
PMV.overview = function (p) {
  if (!p) return '';
  if (pmSub('overview') === 'flow' || !pmrNeedsSetup(p)) return pmrBaseOverview(p);
  const side = S.pmr.ovSide[p.id] || 'ai';
  const seg = pmrSeg([['insp', '檢查器'], ['ai', 'AI']], side, k => ((S.pmr.ovSide[p.id] = k), render()));
  const aside = `<aside class="ssot-insp pmd-insp" aria-label="${side === 'ai' ? 'AI 起頭建議' : '檢查器'}" data-pmr-setup-side="${side}">${seg}${side === 'ai' ? pmrStartPanel(p) : pmdProjInsp(p)}</aside>`;
  return pmdSplit(pmrSetupMain(p), aside, 'pmd-ov');
};
function pmrSetupMain(p) {
  const tasks = pmLinked(p.id);
  const items = [
    { key: 'next', done: !!p.next, title: '寫下一步', why: '一句話：這個案子接下來要做什麼', act: '就地寫' },
    { key: 'plan', done: pmCycles(p.id).length > 0, title: '用範本初始化', why: '一次建好第一期、五個階段與這類案子常見的里程碑', act: '選範本' },
    { key: 'drive', done: !!pmRoot(p.id), title: '連結雲端資料夾', why: '報價單、合約、素材放這裡；Google 雲端＋R2 備份，系統上傳一併啟用', act: '連結' },
    { key: 'meeting', done: pmMeetings(p.id).length > 0, title: '記第一場會議', why: '參與者、結論與注意事項跟著會議走', act: '新增' }
  ];
  const done = items.filter(i => i.done).length;
  const can = pmrCanEdit(p);
  const editing = S.pmr.setupNext === p.id;
  const rows = items
    .map(i => {
      let act = i.done ? '<span class="ssot-st ok">完成</span>' : can ? pmrBtn(i.act, () => pmrSetupAct(p, i.key), 'pmd-link', `data-pmr-setup-act="${i.key}"`) : '<span class="ssot-dim">由負責人設定</span>';
      if (i.key === 'drive' && !i.done && S.pmr.drivePop === p.id)
        act += `<div class="pmr-pop pmr-pop-r" role="menu" data-pmr-drive-pop>${pmrBtn('<b>完整</b><em>含［共用］資料夾（客戶看得到，需負責人）</em>', () => ((S.pmr.drivePop = ''), (S.proj = p.id), pmDriveEnable('full')), 'pmr-pop-o', 'data-pmr-drive="full"')}${pmrBtn('<b>精簡</b><em>只建收件匣，之後再整理</em>', () => ((S.pmr.drivePop = ''), (S.proj = p.id), pmDriveEnable('min')), 'pmr-pop-o', 'data-pmr-drive="min"')}<div class="pmr-pop-f">雲端資料夾與系統上傳一併啟用</div></div>`;
      const nextIn =
        i.key === 'next' && editing
          ? `<input id="pmrSetupNext" class="om-in" type="text" maxlength="200" value="${esc(p.next || '')}" placeholder="這個案子接下來要做的一件事" aria-label="下一步" ${bind('keydown', (event, element) => {
              if (event.isComposing || event.keyCode === 229) return;
              if (event.key === 'Escape') return ((S.pmr.setupNext = ''), render());
              if (event.key !== 'Enter') return;
              event.preventDefault();
              S.pmr.setupNext = '';
              pmmSetBrief(p, { next: element.value.trim() });
            })}>`
          : '';
      return `<tr data-pmr-setup="${i.key}" class="${i.done ? 'done' : ''}"><td class="pmr-ck">${i.done ? svg('checkCircle', 15) : '<span class="pmr-box"></span>'}</td><td><b>${esc(i.title)}</b></td><td class="ssot-dim">${nextIn || esc(i.done && i.key === 'next' ? p.next : i.why)}</td><td class="pmr-act-c">${act}</td></tr>`;
    })
    .join('');
  const fromOps = tasks.filter(x => x.kind !== 'plan' && x.kind !== 'review');
  const missing = [
    ['list', '任務', tasks.length ? `${tasks.length} 件${fromOps.length ? '從' + (PM_SRC_GROUP[fromOps[0].kind] || '其他模組') + '掛進來' : ''}：${tasks.slice(0, 2).map(x => x.title).join('、')}` : '還沒有任務'],
    ['folder', '檔案', pmRoot(p.id) ? pmAssets(p.id).length + ' 個檔案' : '還沒連結雲端資料夾'],
    ['file', '財務', '沒有資料：簽約後上傳報價單即可帶入（確認層第 15 輪接上）']
  ];
  return `<section class="pmd-sec" data-pmr-setup-list><div class="pmd-sec-h"><b>開始設定這個專案</b><span class="ssot-dim">${done} / ${items.length} 完成</span></div>
    <div class="ssot-tbl-wrap"><table class="ssot-tbl pmr-setup-t" aria-label="開始設定這個專案"><thead><tr><th></th><th>要做的事</th><th>為什麼</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></section>
    <section class="pmd-sec" data-pmr-missing><div class="pmd-sec-h"><b>還沒有的東西</b></div>${missing.map(([ic, k, v]) => `<div class="pmr-miss">${svg(ic, 14)}<b>${k}</b><span class="ssot-dim">${esc(v)}</span></div>`).join('')}</section>`;
}
function pmrSetupAct(p, key) {
  S.proj = p.id;
  if (key === 'next') {
    S.pmr.setupNext = p.id;
    render();
    setTimeout(() => {
      const el = getById('pmrSetupNext');
      if (el) el.focus();
    }, 30);
    return;
  }
  if (key === 'plan') return pmInitForm();
  if (key === 'drive') {
    S.pmr.drivePop = S.pmr.drivePop === p.id ? '' : p.id;
    return render();
  }
  if (key === 'meeting') {
    if (pmCanLinkTo(p)) S.pmr.mtNew = p.id;
    return pmJump('meeting', null, '總覽');
  }
}

/**
 * 起頭建議：依日誌原文（提到這個專案名稱或客戶的那幾行）。
 * 規則草稿：「要不要／下週／週四…」這類句子 → 下一步；「階段／期限」→ 商機階段；對齊目標 → 同類專案最常掛的目標。
 */
function pmrJournalHits(p) {
  const keys = [pmdShort(p), p.client].map(s => String(s || '').trim()).filter(s => s.length >= 2);
  if (!keys.length) return [];
  // 只讀圓展空間（team）的日誌；私人日誌不拿來當依據（Owner #19：私人日誌來的只有本人看得到）
  const team = (DB.journalBooks && DB.journalBooks.team) || { [DB.me]: DB.journal || {} };
  const out = [];
  Object.keys(team).forEach(who =>
    Object.keys(team[who] || {}).forEach(day =>
      (((team[who] || {})[day] || {}).blocks || []).forEach(b => {
        const text = String(b.text || '');
        if (keys.some(k => text.includes(k))) out.push({ day, who, text, id: b.id });
      })
    )
  );
  // Standup 這類範本是日誌裡的文件物件（docObjects）：團隊空間的才算，私人的不讀
  (DB.docObjects || [])
    .filter(d => d && d.space !== 'personal' && d.space !== 'private')
    .forEach(d =>
      (d.secs || []).forEach(sec =>
        (Array.isArray(sec.blocks) && sec.blocks.length ? sec.blocks : String(sec.text || '').split('\n').map(text => ({ text }))).forEach(b => {
          const text = String(b.text || '');
          if (keys.some(k => text.includes(k))) out.push({ day: d.day || '', who: d.author || '', text, id: b.id || d.id });
        })
      )
    );
  return out.sort((a, b) => String(b.day).localeCompare(String(a.day))).slice(0, 12);
}
function pmrStartSuggest(p) {
  const hits = pmrJournalHits(p);
  const out = [];
  const nextHit = hits.find(h => /要不要|下週|週[一二三四五六日]|明天|之前|確認|帶|準備/.test(h.text));
  if (nextHit && !p.next) {
    const t = pmCut(nextHit.text.replace(/^[-*·\s]+/, ''), 40);
    out.push({ id: 'next', title: '下一步：' + t, quote: nextHit, apply: () => pmmSetBrief(p, { next: t }) });
  }
  if (!pmCycles(p.id).length) {
    const dueHit = hits.find(h => /\d{1,2}\/\d{1,2}/.test(h.text));
    const due = dueHit ? dueHit.text.match(/\d{1,2}\/\d{1,2}/)[0] : '';
    out.push({ id: 'plan', title: '建立「' + (p.status === '商機' ? '商機' : '執行') + '」階段' + (due ? '，期限 ' + due : ''), quote: dueHit || hits[0] || null, apply: () => ((S.proj = p.id), pmInitForm()) });
  }
  if (!p.goal) {
    const counts = {};
    DB.projects.filter(x => x.id !== p.id && x.type === p.type && x.goal).forEach(x => (counts[x.goal] = (counts[x.goal] || 0) + 1));
    const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    const g = (DB.goals || []).find(x => x.id === best);
    if (g) out.push({ id: 'goal', title: '對齊目標：' + g.t, quote: { day: '', text: '同類案子（' + (p.type || '未確認') + '）都掛這個目標' }, apply: () => pmrSet(p, 'goal', g.id, '對齊目標') });
  }
  return out;
}
/** 起頭建議先問 AI（物件 AI，專案物件；伺服器只給這個人看得到的日誌與專案資料）；拿不到就用規則建議。 */
async function pmrStartAsk(p) {
  S.pmr.startAi = S.pmr.startAi || {};
  if (S.pmr.startAi[p.id]) return;
  S.pmr.startAi[p.id] = { loading: true };
  render();
  // 第 20 輪：改走 ai/drafts 的 project_start（原本借用物件 AI 的回答文字）
  const ai = await pmrAiDraftAct('project_start', p.id);
  S.pmr.startAi[p.id] = { done: true, text: ai.text, err: ai.text ? '' : ai.err };
  if (active) render();
}
function pmrStartAiList(p) {
  const st = S.pmr.startAi && S.pmr.startAi[p.id];
  if (!st || !st.text) return [];
  const why = v => (v.match(/[（(]依據[:：]\s*([^）)]+)[）)]/) || [])[1] || 'AI 依日誌與專案資料';
  const body = v => v.replace(/[（(]依據[:：][^）)]*[）)]/, '').trim();
  const out = [];
  const next = pmrAiField(st.text, '下一步');
  if (next && !p.next) out.push({ id: 'next', ai: true, title: '下一步：' + body(next), quote: { day: '', text: why(next) }, apply: () => pmmSetBrief(p, { next: body(next).slice(0, 200) }) });
  const stage = pmrAiField(st.text, '階段');
  if (stage && !pmCycles(p.id).length) out.push({ id: 'plan', ai: true, title: '建立階段：' + body(stage), quote: { day: '', text: why(stage) }, apply: () => ((S.proj = p.id), pmInitForm()) });
  const goal = pmrAiField(st.text, '對齊目標');
  const g = goal && (DB.goals || []).find(x => body(goal).includes(x.t) || x.t.includes(body(goal)));
  if (g && !p.goal) out.push({ id: 'goal', ai: true, title: '對齊目標：' + g.t, quote: { day: '', text: why(goal) }, apply: () => pmrSet(p, 'goal', g.id, '對齊目標') });
  return out;
}
function pmrStartPanel(p) {
  if (OP_LIVE && !(S.pmr.startAi && S.pmr.startAi[p.id])) setTimeout(() => pmrStartAsk(p), 0);
  const aiSt = S.pmr.startAi && S.pmr.startAi[p.id];
  const aiList = pmrStartAiList(p);
  const rule = pmrStartSuggest(p).filter(s => !aiList.some(a => a.id === s.id));
  const list = [...aiList, ...rule];
  const can = pmrCanEdit(p);
  const body = list.length
    ? list
        .map(
          s => `<div class="pmr-sug" data-pmr-sug="${esc(s.id)}" title="${esc(s.quote ? (s.quote.day ? '日誌 ' + s.quote.day + '：' : '') + s.quote.text : '')}"><span class="pmr-spark">${svg('sparkles', 13)}</span><div class="pmr-sug-t"><b>${esc(s.title)}</b><em>${esc(
            s.quote ? (s.quote.day ? '依日誌 ' + pmrMd(s.quote.day).replace('-', '/') + '「' + pmCut(s.quote.text, 22) + '」' : s.quote.text) : '依專案現況'
          )}</em></div>${can ? pmrBtn('採用', () => s.apply(), 'btn sm pmr-act', `data-pmr-adopt="${esc(s.id)}"`) : ''}</div>`
        )
        .join('')
    : '<div class="ssot-dim pmd-none">日誌裡還沒有提到這個專案的句子</div>';
  return `<div class="pmr-start" data-pmr-start><div class="pmd-sec-h"><b>AI 可以幫你起頭</b>${aiSt && aiSt.loading ? '<span class="ssot-chip ai">AI 草擬中…</span>' : aiList.length ? '<span class="ssot-chip ai" data-pmr-start-src="ai">AI 草稿</span>' : `<span class="ssot-chip muted" data-pmr-start-src="rule" title="${esc('AI 沒接上（' + ((aiSt && aiSt.err) || '示範站不呼叫 AI') + '），先依日誌原文用規則草擬')}">規則草稿</span>`}</div>${body}
    <div class="ssot-dim pmr-m-note">採用＝建立這筆變更，按下才寫入。</div></div>`;
}

/* 第 10 輪 carry：系統上傳空狀態的「啟用專案硬碟」移到 P-21 的「連結雲端資料夾」。 */
const pmrBaseDrive = PMV.drive;
PMV.drive = function (p) {
  const html = pmrBaseDrive(p);
  if (!p || pmRoot(p.id) || html.indexOf("pmDriveEnable('full')") < 0) return html;
  return `<div class="ssot-split pmf"><div class="ssot-main">${pmEmpty(
    '這個專案還沒連結雲端資料夾。連結之後會有收件匣（分散上傳先落這裡）與可以整理的資料夾樹。',
    pmrBtn(`${svg('folder', 13)} 到「開始設定」連結雲端資料夾`, () => pmrSetupOpen(p.id), 'btn pri', 'data-pmr-goto-setup')
  )}</div></div>`;
};

/* ================================================================== */
/* P-04 承諾                                                           */
/* ================================================================== */
const PMR_CM_MONTHS = ['06', '07', '08', '09'];
function pmrClauseRows() {
  const rows = [];
  (DB.docs || []).forEach(d =>
    (d.clauses || []).forEach(cl => {
      const c = (DB.commitments || []).find(x => x.doc === d.id && x.clause === cl.id) || null;
      rows.push({ key: d.id + ':' + cl.id, d, cl, c, dir: d.dir, group: d.id });
    })
  );
  return rows;
}
const pmrCmStatus = r => (!r.c ? '未建立' : commitStatus(r.c) === '落後' ? '有未履行' : commitStatus(r.c));
const PMR_CM_TONE = { 未建立: 'muted', 有未履行: 'danger', 履行中: 'pri', 已完成: 'ok', 待回顧: 'warn' };
function pmrMonthCell(r) {
  if (!r.c) return '<span class="ssot-dim">未建立承諾</span>';
  return `<span class="pmr-months">${PMR_CM_MONTHS.map(m => {
    const logs = (r.c.logs || []).filter(l => String(l.d).slice(5, 7) === m);
    const bad = logs.some(l => l.ok === false);
    const tone = !logs.length ? '' : bad ? 'bad' : 'ok';
    return `<i class="${tone}" title="${esc(Number(m) + ' 月：' + (logs.length ? logs.length + ' 筆 · ' + [...new Set(logs.map(l => l.src))].join('、') : '沒有紀錄'))}">${Number(m)}</i>`;
  }).join('')}</span>`;
}
const pmrThisMonth = r => !!r.c && r.c.st !== '已完成' && /每月|每週|每日/.test(String(r.c.due || ''));
function pmrCommitView() {
  const cm = S.pmr.cm;
  const all = pmrClauseRows();
  const chips = [
    ['all', '全部', () => true],
    ['in', '內部', r => r.dir === '內部'],
    ['out', '外部', r => r.dir === '外部'],
    ['month', '這個月要履行', pmrThisMonth],
    ['none', '未建立承諾', r => !r.c]
  ];
  const test = (chips.find(c => c[0] === cm.f) || chips[0])[2];
  const q = (cm.q || '').trim().toLowerCase();
  const rows = all.filter(test).filter(r => !q || [r.cl.ref, r.cl.text, r.d.t, r.c && r.c.t].join(' ').toLowerCase().includes(q));
  const filters = ssotFilters({
    id: 'pmrCm',
    chips: chips.map(([k, label, t]) => ({ label, count: all.filter(t).length, on: cm.f === k, onClick: () => ((cm.f = k), render()) })),
    search: { value: cm.q, placeholder: '找條文', onInput: v => ((cm.q = v), render()) }
  });
  const cols = [
    { k: 'clause', label: '條文', type: 'html', get: r => `<span class="pmr-cl" title="${esc(r.cl.text)}"><b>${esc(r.cl.ref)}</b> ${esc(pmCut(r.c ? r.c.t : r.cl.text, 18))}</span>` },
    { k: 'doc', label: '文件', type: 'html', w: '120px', opt: true, get: r => `<span class="pmr-doc" title="${esc(r.d.t)}">${esc(pmCut(r.d.t, 8))}</span>` },
    { k: 'dir', label: '對象', type: 'text', w: '64px', get: r => r.dir },
    { k: 'due', label: '節奏', type: 'text', w: '64px', get: r => (r.c ? r.c.due || '—' : '—') },
    { k: 'heat', label: '6–9 月履行', type: 'html', w: '118px', get: r => pmrMonthCell(r) },
    { k: 'st', label: '狀態', type: 'status', w: '96px', get: r => ({ label: pmrCmStatus(r), tone: PMR_CM_TONE[pmrCmStatus(r)] || 'muted' }) }
  ];
  const groups = (DB.docs || []).filter(d => rows.some(r => r.d.id === d.id)).map(d => ({ k: d.id, label: d.dir + ' · ' + d.t }));
  if (!rows.some(r => r.key === cm.sel)) cm.sel = (rows.find(r => r.c && pmrCmStatus(r) === '有未履行') || rows[0] || {}).key || '';
  const table = ssotTable({ id: 'pmrCm', label: '承諾條文', cols, rows, groups, selected: cm.sel, compact: true, empty: '沒有符合的條文', onRow: r => ((cm.sel = r.key), render()) });
  const sel = rows.find(r => r.key === cm.sel);
  const view = cm.view === 'heat' ? 'heat' : 'table';
  const top = `<div class="pmd-top pmm-top"><nav class="pmd-crumb" aria-label="位置">${pmrBtn('專案', () => pmList(), 'pmd-cb')}<span aria-hidden="true">›</span><span class="pmd-cb-on">承諾</span></nav><span class="pmd-sp"></span>${pmdSaved()}<span class="ssot-seg pmm-views" role="group" aria-label="視圖">${[['table', '表格'], ['heat', '熱圖']].map(([k, nm]) => `<button type="button" class="${view === k ? 'on' : ''}" aria-pressed="${view === k}" data-pmr-cm-view="${k}" ${bind('click', () => ((cm.view = k), render()))}>${nm}</button>`).join('')}</span></div>`;
  const body = view === 'heat' ? `<div class="pmr-heat" data-pmr-heat>${typeof vHeat === 'function' ? vHeat('內部') + vHeat('外部') : ''}</div>` : table;
  const add = `<button type="button" class="btn pri" data-pmr-add-doc ${bind('click', () => formSourceDoc(cm.f === 'out' ? '外部' : '內部'))}>${svg('plus', 13)} 新增文件</button>`;
  return `${top}<div class="pm-view pm-view-index pm-mt pmr-cm"><div class="ssot-split${sel ? ' open' : ''}"><div class="ssot-main">
    <div class="om-head"><div><div class="ssot-cap">承諾 · 內部與外部</div><h3 class="om-title">我們答應了什麼、有沒有做到</h3></div><span class="pm-mt-acts">${add}</span></div>
    ${filters}${body}</div>${sel ? pmrCommitInsp(sel) : ''}</div></div>`;
}
function pmrCommitInsp(r) {
  const cm = S.pmr.cm;
  const side = cm.side === 'ai' && r.c ? 'ai' : 'insp';
  const seg = pmrSeg([['insp', '檢查器'], ['ai', 'AI']], side, k => ((cm.side = k), render()));
  if (side === 'ai') return `<aside class="ssot-insp pmr-insp" aria-label="AI" data-pmr-cm-insp>${seg}${pmrAiPanel('commitment', r.c.id, r.c.t)}</aside>`;
  const st = pmrCmStatus(r);
  const kv =
    pmdKv('文件', `<button type="button" class="pmd-link" data-pmr-doc-open ${bind('click', () => ((S.doc = r.d.id), (S.clause = r.cl.id), nav('commit', r.dir === '內部' ? 0 : 1)))}>${esc(r.d.t)}</button>`) +
    pmdKv('對象', esc(r.dir + (r.c ? ' · Owner ' + person(r.c.owner) : ''))) +
    pmdKv('節奏', esc(r.c ? r.c.due || '—' : '—')) +
    pmdKv('狀態', `<span class="ssot-st ${PMR_CM_TONE[st] || 'muted'}">${esc(st)}</span>`);
  const logs = r.c ? r.c.logs || [] : [];
  const ev = r.c
    ? `<section class="pmr-ev" data-pmr-evidence><div class="pmd-sec-h"><b>履行證據</b><span class="pmd-sp"></span><span class="ssot-dim">${logs.length} 筆</span></div>${
        logs
          .map(l => `<div class="pmr-ev-i ${l.ok === false ? 'bad' : ''}">${svg(l.ok === false ? 'flag' : 'check', 13)}<span>${esc(l.t)}<em>${esc(l.src || '')}</em></span><span class="ssot-dim mono">${esc(pmrMd(l.d))}</span></div>`)
          .join('') || '<div class="ssot-dim pmd-none">還沒有履行紀錄</div>'
      }${pmrBtn(`${svg('plus', 12)} 補一筆履行紀錄`, () => formLog(r.c.id), 'pmd-link pmr-addlog', 'data-pmr-addlog')}</section>`
    : `<div class="pmr-ev">${pmrBtn(`${svg('plus', 12)} 從這條條文建立承諾`, () => formCommitment(r.d.id, r.cl.id), 'btn sm pri', 'data-pmr-mkcommit')}</div>`;
  // AI 備註：承諾物件上的待確認備註（AI 只寫備註、不改狀態）；人也可以在這裡加備註
  const notes = r.c && typeof ssotNotesOf === 'function' ? ssotNotesOf(r.c.id) : [];
  const noteHtml = r.c
    ? `<section class="pmr-notes" data-pmr-cm-notes>${notes
        .slice(-3)
        .map(n => `<div class="pm-nt-i${n.aiNote ? ' ai' : ''}"><span class="ssot-av${n.aiNote ? ' ai' : ''}">${n.aiNote ? 'AI' : esc(String(person(n.w || n.author) || '').slice(0, 1))}</span><div class="ssot-n-b"><div class="ssot-n-h"><b>${n.aiNote ? 'AI' : esc(person(n.w || n.author))}</b>${n.aiNote ? '<span class="ssot-chip ai">AI 備註</span>' : ''}</div><div class="ssot-n-x">${esc(n.x || n.text || '')}</div></div></div>`)
        .join('')}<input class="om-in" type="text" maxlength="400" placeholder="加備註… @ 提及" aria-label="加備註" data-pmr-cm-note ${bind('keydown', (event, element) => {
        if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        const t = element.value.trim();
        if (t) ssotAddNote(r.c.id, t);
        render();
      })}></section>`
    : '';
  return `<aside class="ssot-insp pmr-insp" aria-label="檢查器" data-pmr-cm-insp>${seg}<h4 class="pmr-it">${esc(r.cl.ref)} ${esc(r.c ? r.c.t : '')}</h4><div class="pmr-cltext" title="條文全文">${esc(r.cl.text)}</div><dl class="ssot-kv pmd-kv">${kv}</dl>${ev}${noteHtml}</aside>`;
}

/* ================================================================== */
/* P-05 文件庫（跨專案）                                               */
/* ================================================================== */
const PMR_LIB_TYPE = a => (a.credit || /確認單|預算單|獎金單|confirm/i.test(a.name) ? '確認文件' : /合約|契約|報價|contract|quote/i.test(a.name) ? '合約' : typeof pmKitOf === 'function' && pmKitOf(a) !== 'other' ? '會議' : a.kind === 'image' ? '素材' : '文件');
const PMR_LIB_TONE = { 確認文件: 'ok', 合約: 'pri', 會議: 'ai', 素材: 'muted', 文件: 'muted' };
function pmrLibSource(a) {
  if (a.origin === 'drive') return { ic: 'folder', t: a.objectKey ? '雲端＋R2' : '雲端' };
  if (a.origin === 'chat' || (DB.chatMessages || []).some(m => ((m.meta || {}).assets || []).includes(a.id))) return { ic: 'message', t: '聊天附件' };
  return { ic: 'upload', t: 'R2' };
}
/** 搜尋：資料庫模式送伺服器（伺服器先過 canSeeAsset）；示範站在 store 裡搜（store 已依席位過濾）。 */
let PMR_LIB_T = 0;
function pmrLibSearch(q) {
  const lib = S.pmr.lib;
  lib.q = q;
  const query = String(q || '').trim();
  if (!OP_LIVE || !query) {
    lib.remote = null;
    return render();
  }
  clearTimeout(PMR_LIB_T);
  lib.remote = { q: query, st: 'loading', hits: lib.remote && lib.remote.hits ? lib.remote.hits : [] };
  render();
  PMR_LIB_T = setTimeout(async () => {
    try {
      const out = await pmApi('/api/company/operating/drive/search?q=' + encodeURIComponent(query), { timeout: 20000 });
      if (S.pmr.lib.q.trim() !== query) return;
      S.pmr.lib.remote = { q: query, st: 'ok', hits: Array.isArray(out.hits) ? out.hits : [] };
    } catch (e) {
      S.pmr.lib.remote = { q: query, st: 'err', hits: [], err: e && e.message ? e.message : '搜尋失敗' };
    }
    if (active) render();
  }, 260);
}
function pmrLibLocalHit(a, q) {
  const n = q.toLowerCase();
  if (String(a.name || '').toLowerCase().includes(n)) return { field: 'name', snippet: '' };
  if (String(a.original || a.originalName || '').toLowerCase().includes(n)) return { field: 'original', snippet: '' };
  const text = String(a.text || '');
  const at = text.toLowerCase().indexOf(n);
  if (at < 0) return null;
  const from = Math.max(0, at - 30);
  return { field: 'content', snippet: (from ? '…' : '') + text.slice(from, at + n.length + 30).replace(/\s+/g, ' ') + '…' };
}
/**
 * 畫面這一層也照伺服器 canSeeAsset 的規則再濾一次（資料庫模式 store 已經濾過；示範站切席位時靠這裡）：
 * 掛在專案上的檔只給參與的人（自己上傳的照給），機密檔只給負責人與帶領人；私人空間的檔只給作者。
 */
function pmrCanSeeAsset(a) {
  if (isOwner()) return true;
  const mine = !!a.author && a.author === DB.me;
  if (a.space === 'personal' && !mine) return false;
  const confidential = a.sensitivity === 'confidential';
  if (a.projectId || a.projectOrphan) {
    const p = P(a.projectId);
    if (!p) return false;
    if (confidential) return p.owner === DB.me;
    return pmIsMember(p) || mine;
  }
  return !confidential;
}
function pmrLibRows() {
  const lib = S.pmr.lib;
  const q = String(lib.q || '').trim();
  const base = (DB.assets || []).filter(a => a.status !== 'failed' && a.status !== 'uploading' && pmrCanSeeAsset(a));
  let rows = base.map(a => ({ key: a.id, a, type: PMR_LIB_TYPE(a), hit: null }));
  if (q) {
    if (OP_LIVE && lib.remote && lib.remote.q === q && lib.remote.st === 'ok') {
      const by = new Map(lib.remote.hits.map(h => [h.id, h]));
      // 伺服器結果只對到 store 裡本來就有的檔（雙重保險：store 沒有的檔不畫）
      rows = rows.filter(r => by.has(r.a.id)).map(r => ({ ...r, hit: by.get(r.a.id) }));
    } else {
      rows = rows.map(r => ({ ...r, hit: pmrLibLocalHit(r.a, q) })).filter(r => r.hit);
    }
  }
  return rows;
}
function pmrLibView() {
  const lib = S.pmr.lib;
  const all = pmrLibRows();
  const chips = [
    ['all', '全部', () => true],
    ['confirm', '確認文件', r => r.type === '確認文件'],
    ['contract', '合約', r => r.type === '合約'],
    ['meeting', '會議', r => r.type === '會議'],
    ['mine', '我上傳的', r => r.a.author === DB.me]
  ];
  const test = (chips.find(c => c[0] === lib.f) || chips[0])[2];
  const rows = all
    .filter(test)
    .filter(r => !lib.proj || (lib.proj === '_company' ? !r.a.projectId : r.a.projectId === lib.proj))
    .sort((x, y) => (y.a.bornAt || 0) - (x.a.bornAt || 0));
  const projOpts = [{ v: '', label: '全部' }, { v: '_company', label: '公司（不屬於專案）' }, ...DB.projects.filter(p => (DB.assets || []).some(a => a.projectId === p.id && pmrCanSeeAsset(a))).map(p => ({ v: p.id, label: pmdShort(p) }))];
  const remote = lib.remote && lib.remote.q === String(lib.q || '').trim() ? lib.remote : null;
  const filters = ssotFilters({
    id: 'pmrLib',
    chips: chips.map(([k, label, t]) => ({ label, count: all.filter(t).length, on: lib.f === k, onClick: () => ((lib.f = k), render()) })),
    drops: [{ label: '專案', value: lib.proj, valueLabel: lib.proj ? (projOpts.find(o => o.v === lib.proj) || {}).label : '', options: projOpts, onPick: v => ((lib.proj = v), render()) }],
    search: { value: lib.q, placeholder: '檔名、內容或 AI 名稱', onInput: v => pmrLibSearch(v) }
  });
  const kindIc = a => (a.kind === 'image' ? 'camera' : a.kind === 'audio' ? 'clock' : a.kind === 'sheet' ? 'table' : 'file');
  const cols = [
    {
      k: 'name',
      label: '名稱',
      type: 'html',
      get: r => {
        const orig = r.a.original || r.a.originalName || '';
        // 第 26l 輪：負責人打開「看其他成員的…」才看得到的別人的檔，標「唯讀」與上傳者
        const sub = r.a.peer ? '唯讀 · ' + (r.a.peerName || '其他成員') + ' 上傳' : r.hit && r.hit.field === 'content' && r.hit.snippet ? '內容：' + r.hit.snippet : orig && orig !== r.a.name ? '原始：' + orig : r.type === '確認文件' ? '確認文件' : r.a.day || '';
        return `<span class="pmr-lib-n" title="${esc(orig || r.a.name)}">${svg(kindIc(r.a), 14)}<span><b>${esc(r.a.name)}</b><em class="${r.hit && r.hit.field === 'content' ? 'hit' : ''}">${esc(sub)}</em></span></span>`;
      }
    },
    { k: 'proj', label: '專案', type: 'text', w: '96px', get: r => (r.a.projectId ? pmdShort(P(r.a.projectId) || { t: '' }) || '—' : '公司') },
    { k: 'type', label: '類型', type: 'status', w: '86px', get: r => ({ label: r.type, tone: PMR_LIB_TONE[r.type] || 'muted' }) },
    { k: 'ver', label: '版本', type: 'text', w: '52px', get: r => 'v' + ((r.a.versions && r.a.versions.length) || 1) },
    { k: 'src', label: '來源', type: 'html', w: '96px', get: r => { const s = pmrLibSource(r.a); return `<span class="pmr-src">${svg(s.ic, 12)} ${esc(s.t)}</span>`; } }
  ];
  if (lib.sel && !rows.some(r => r.key === lib.sel)) lib.sel = '';
  const table = ssotTable({
    id: 'pmrLib',
    label: '文件庫',
    cols,
    rows,
    selected: lib.sel,
    empty: lib.q && remote && remote.st === 'loading' ? '搜尋中…' : lib.q ? '沒有符合「' + String(lib.q).trim() + '」的檔案' : '還沒有檔案',
    onRow: r => ((lib.sel = r.key), (S.pmf.ptab = 'preview'), render())
  });
  const sel = rows.find(r => r.key === lib.sel);
  const top = `<div class="pmd-top pmm-top"><nav class="pmd-crumb" aria-label="位置">${pmrBtn('專案', () => pmList(), 'pmd-cb')}<span aria-hidden="true">›</span><span class="pmd-cb-on">文件庫</span></nav><span class="pmd-sp"></span>${pmdSaved()}<span class="ssot-seg pmm-views" role="group" aria-label="視圖">${[['table', '表格'], ['grid', '縮圖']]
    .map(([k, nm]) => `<button type="button" class="${(lib.view || 'table') === k ? 'on' : ''}" aria-pressed="${(lib.view || 'table') === k}" data-pmr-lib-view="${k}" ${bind('click', () => ((lib.view = k), render()))}>${nm}</button>`)
    .join('')}</span></div>`;
  const grid = `<div class="pmr-grid-v" data-pmr-lib-grid>${rows
    .map(r => `<button type="button" class="pmr-tile${r.key === lib.sel ? ' on' : ''}" data-pmr-tile="${esc(r.key)}" title="${esc(r.a.original || r.a.originalName || r.a.name)}" ${bind('click', () => ((lib.sel = r.key), (S.pmf.ptab = 'preview'), render()))}><span class="pmr-tile-ic">${svg(kindIc(r.a), 30)}</span><b>${esc(r.a.name)}</b><em>${esc((r.a.projectId ? pmdShort(P(r.a.projectId) || { t: '' }) : '公司') + ' · ' + r.type)}</em></button>`)
    .join('') || '<div class="ssot-dim pmd-none">沒有符合的檔案</div>'}</div>`;
  const status = lib.q && remote ? `<div class="ssot-dim pmr-lib-st" data-pmr-lib-st>${remote.st === 'loading' ? '搜尋中…' : remote.st === 'err' ? esc(remote.err) : '伺服器搜尋：檔名、內容、AI 名稱 · 只列你看得到的檔'}</div>` : '';
  const up = `<button type="button" class="btn pri" data-pmr-lib-up ${bind('click', () => pmrLibUpload())}>${svg('upload', 13)} 上傳</button>`;
  return `${top}<div class="pm-view pm-view-index pm-mt pmr-lib"><div class="ssot-split${sel ? ' open' : ''}"><div class="ssot-main">
    <div class="om-head"><div><div class="ssot-cap">文件庫 · 跨專案</div><h3 class="om-title">公司所有文件，一張表找</h3></div><span class="pm-mt-acts">${up}</span></div>
    ${filters}${status}${(lib.view || 'table') === 'grid' ? grid : table}</div>${sel ? pmrLibSide(sel) : ''}</div></div>`;
}
function pmrLibUpload() {
  const p = P(S.pmr.lib.proj);
  if (p && pmRoot(p.id) && pmCanLinkTo(p) && typeof pmUploadPick === 'function') {
    S.proj = p.id;
    return pmUploadPick((pmInbox(p.id) || pmRoot(p.id)).id);
  }
  if (typeof openFiles === 'function') return openFiles();
}
function pmrLibSide(r) {
  const a = r.a;
  const lib = S.pmr.lib;
  const p = P(a.projectId) || { id: a.projectId || '', t: '公司' };
  const orig = a.original || a.originalName || a.name;
  const level = a.sensitivity === 'confidential' ? ['機密', 'danger'] : a.sensitivity === 'general' ? ['一般', 'muted'] : ['內部', 'warn'];
  const info = `<dl class="ssot-kv pmd-kv" data-pmr-lib-info>${pmdKv('AI 名稱', esc(a.name))}${pmdKv('原始檔名', `<span class="ssot-dim">${esc(orig)}</span>`)}${pmdKv('等級', `<span class="ssot-st ${level[1]}">${level[0]}</span>`)}${pmdKv(
    '備份',
    a.objectKey ? `<span class="ok-t">R2 已備份 ${esc(pmrMd(a.day || '') || '')}</span>` : '<span class="ssot-dim">只在雲端</span>'
  )}${pmdKv('專案', esc(a.projectId ? pmdShort(P(a.projectId) || { t: '' }) : '公司'))}${a.peer ? pmdKv('權限', `<span class="ssot-st muted" data-pmr-lib-ro>${svg('lock', 11)} 唯讀 · ${esc(a.peerName || '其他成員')} 上傳</span>`) : ''}${pmdKv('參考碼', `<span class="mono">${esc(a.id)}</span>`)}</dl>`;
  const actions = `<div class="pmr-lib-acts">${a.link ? `<a class="btn sm" href="${esc(a.link)}" target="_blank" rel="noopener">在雲端開啟</a>` : ''}${pmrBtn('下載', () => (typeof astDownload === 'function' ? astDownload(a.id) : pmAssetOpen(a.id)), 'pmd-link', 'data-pmr-lib-dl')}${pmrBtn('複製參考碼', () => pmAssetCopy(a.id), 'pmd-link', 'data-pmr-lib-copy')}</div>`;
  if (typeof pmfPreviewPanel === 'function' && typeof pmfSysPreviewData === 'function') {
    if (S.pmf.ptab === 'notes' || !S.pmf.ptab) S.pmf.ptab = 'preview';
    let html = pmfPreviewPanel(p, a, { load: () => pmfSysPreviewData(p, a), info: () => info + actions, ref: a.id, fileName: a.name, actions, foot: pmCut(orig, 30) });
    // 文件庫沒有「備註」分頁（備註在檔案所屬的專案裡）；分頁鈕改寫回文件庫自己的狀態
    html = html.replace(/<button type="button" class="[^"]*" aria-pressed="[^"]*" data-pmf-side="notes"[^>]*>[^<]*<\/button>/, '');
    return html.replace('aria-label="預覽"', 'aria-label="預覽" data-pmr-lib-side');
  }
  return `<aside class="ssot-insp pmr-insp" aria-label="檔案" data-pmr-lib-side>${info}${actions}</aside>`;
}
/* 預覽面板的分頁鈕寫的是 S.pmf.ptab；文件庫開著時同步回 lib.tab，關閉鈕清掉選取。 */
const pmrBaseClosePreview = typeof pmfClosePreview === 'function' ? pmfClosePreview : null;
if (pmrBaseClosePreview)
  pmfClosePreview = function () {
    if (S.wb === 'project' && S.pmList && S.pmFace === 'lib') {
      S.pmr.lib.sel = '';
      return render();
    }
    return pmrBaseClosePreview.apply(this, arguments);
  };
