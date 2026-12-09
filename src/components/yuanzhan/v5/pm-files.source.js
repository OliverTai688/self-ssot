/* ==================================================================
   專案 › 檔案：雲端資料夾（P-11）＋檔案預覽（P-12）＋系統上傳收件匣（P-13）
   新版介面第 10 輪（PLN-077 · docx 第 7 章；Owner #12 雲端與系統上傳合併）

   左樹：進到「檔案」時，專案左樹換成這個專案的檔案樹：
     ‹ 專案名、雲端資料夾（實際資料夾，[共用] 有人像、_封存）、系統上傳（收件匣與系統資料夾）、
     Evidence Repo、這個專案的其他分頁。原本「雲端資料夾｜系統上傳」切換鈕合進樹的兩個根節點。
   P-11 雲端資料夾：檔案表（勾選、AI 名稱＋原始檔名、類型、等級、修改、擁有者、R2 備份），
     hover 列出現 預覽／複製連結／更多（改名、搬移、封存，_封存裡是「從封存搬回」）；
     右側 檔案｜備註｜AI：預覽縮圖、原始檔名、等級（負責人與帶領人可改）、擁有者、系統編號、
     R2 備份與 sha、處理紀錄；選到資料夾時右側同樣有改名、搬移、封存。底部拖放區：先存 Google 再備份 R2，
     共用資料夾先問一次。沒有刪除。
   P-12 預覽：右側加寬成 預覽｜資訊｜備註｜AI；R2 備份在系統內看（圖片縮放旋轉、PDF、Word／MD 抽文字、
     Excel／CSV 前 200 列、錄音播放）；Google 原生檔或還沒備份的只在雲端。↑↓ 換檔案。
   P-13 收件匣：待整理表（從哪來、上傳者、「建議放到」）＋批次「全部照建議歸檔」「選資料夾…」，
     下面是系統上傳的其他資料夾與可見性；右側預覽、原始檔名、來源（連回訊息）、參考碼、全文索引、歸檔到。
     歸檔到客戶看得到的資料夾先確認一次（PROJ-22，伺服器沒帶 confirmShared 回 409）。

   權限與伺服器同一條：參與這個專案才看得到（drive/cloud GET 403）；pmcCanEdit（owner／lead／edit）
   才有整理按鈕（伺服器 canEditProjectFiles）；等級只給負責人與帶領人（canSeeConfidential）。
   示範站（沒有 OP_LIVE）用這個檔自帶的示範雲端資料，動作只改畫面、不送伺服器。

   AI 資料契約（伺服器由 B 線第 30 輪接；這裡不呼叫模型）：
     雲端檔 file.aiSummary = { text, at }、系統上傳 asset.aiSuggest = { folderId, reason }。
     沒有時「建議放到」用規則（檔名、里程碑、會議日期）並在 hover 寫理由；AI 分頁只顯示「AI 未接上」。
   ================================================================== */

var PMV = PMV || {};

S.pmf = S.pmf || { pid: '', src: 'cloud', sys: '', view: 'list', chip: 'all', q: '', pick: {}, side: 'file', prev: '', ptab: 'preview', zoom: 100, rot: 0, hist: false, ibox: 'todo', iq: '', ipick: {}, isel: '', to: {}, note: '' };

const pmfMd = v => {
  if (!v) return '—';
  const d = typeof v === 'number' ? pmDay(v) : String(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(5) : '—';
};
const pmfShort = p => String((p && p.t) || '').split('·')[0].trim() || (p && p.t) || '';
const pmfBtn = (label, fn, cls, attrs) =>
  `<button type="button" class="${cls || 'btn sm'}" ${attrs || ''} ${bind('click', (event, element) => {
    event.stopPropagation();
    fn(element, event);
  })}>${label}</button>`;
/** 換專案時把這一頁的選取清掉（選取是跟著專案走的）。 */
function pmfState(p) {
  const st = S.pmf;
  if (st.pid !== p.id) Object.assign(st, { pid: p.id, src: 'cloud', sys: '', chip: 'all', q: '', pick: {}, side: 'file', prev: '', ptab: 'preview', ipick: {}, isel: '', to: {}, hist: false });
  // 從別的地方跳進某個系統資料夾（總覽「歸檔」→ 收件匣、里程碑的交付夾）：pmSel(pid).folder 指到它。
  const sel = pmSel(p.id);
  if (sel.folder && sel.folder !== st.sys && pmFolder(sel.folder) && pmFolder(sel.folder).projectId === p.id) {
    st.src = 'system';
    st.sys = sel.folder;
    st.prev = '';
    st.isel = '';
  }
  return st;
}
const pmfOnFiles = () => S.wb === 'project' && !S.pmList && !!P(S.proj) && pmKey() === 'drive';

/* ------------------------------------------------------------------ */
/* 示範雲端資料（只在示範站；正式站一律由 drive/cloud BFF 給）          */
/* ------------------------------------------------------------------ */
function pmfDemoCloud(p) {
  const at = d => d + 'T09:30:00.000Z';
  const F = (id, parentId, name, extra) => ({ id: 'GD-' + id, parentId: parentId ? 'GD-' + parentId : null, name, shared: false, archive: false, files: 0, link: '', ...(extra || {}) });
  const folders = [
    F('root', null, '專案硬碟'),
    F('shared', 'root', '[共用] 共用資料夾', { shared: true }),
    F('pre', 'root', '開案前'),
    F('start', 'root', '專案啟動［正式資料］'),
    F('contract', 'start', '合約與報價'),
    F('ms', 'root', '里程碑交付'),
    F('m01', 'ms', '20260815_M01_帳號盤點'),
    F('m02', 'ms', '20260905_M02_全員導入'),
    F('meet', 'root', '會議'),
    F('rev', 'root', '修改需求'),
    F('internal', 'root', '(僅內部)'),
    F('arc', 'root', '_封存', { archive: true })
  ];
  let n = 100;
  const ok = (d, sha) => ({ status: 'ok', version: 1, at: at(d), sha: sha || 'a1b2c3d4e5f6', size: 0 });
  const file = (folder, name, original, kind, sensitivity, day, owner, backup, extra) => ({
    id: 'GF-' + ++n, ref: 'AST-0912-' + n, folderId: 'GD-' + folder, name, original, named: 'ai', kind, sensitivity, modifiedAt: at(day), owner, link: '',
    backup, mime: '', ...(extra || {})
  });
  const files = [
    file('ms', '帳號盤點表_v2', '帳號清單(最終).xlsx', '試算表', 'internal', '2026-08-15', 'Lily', ok('2026-08-15', '7d1e0a9b42c3'), {
      demo: { kind: 'table', rows: [['部門', '姓名', '帳號', '狀態'], ['業務', '陳○○', 'sales01', '已開通'], ['業務', '林○○', 'sales02', '已開通'], ['印務', '黃○○', 'print01', '已開通'], ['印務', '吳○○', 'print02', '待開通'], ['管理', '王○○', 'admin01', '已開通']] }
    }),
    file('ms', 'M02 驗收簽收單', 'scan_0905.pdf', 'PDF', 'confidential', '2026-09-05', '戴宇星', ok('2026-09-05', '3f9c2be81d07'), {
      ref: 'AST-0912-118',
      demo: { kind: 'pdf', pages: 2, title: '驗收簽收單', sub: '專案：Google Workspace 導入（M02 全員導入）', fields: [['客戶簽章', '陳○○　2026-09-05'], ['確認項目', '28 帳號可登入']] }
    }),
    file('ms', '導入現場照片', 'IMG_4471.jpg', '圖片', 'general', '2026-09-05', 'Lily', ok('2026-09-05', 'c0ffee5d1a2b'), { demo: { kind: 'image', meta: 'IMG_4471.jpg · 4032×3024 · 2.1 MB' } }),
    file('ms', '教育訓練簡報', null, '簡報', 'internal', '2026-09-02', 'Lily', null, { mime: 'application/vnd.google-apps.presentation', google: true }),
    file('ms', '客戶回饋_0905', 'feedback.docx', '文件', 'general', '2026-09-05', '外部', null),
    file('m01', '帳號盤點_原始匯出', 'export_0814.csv', '試算表', 'internal', '2026-08-14', 'Lily', ok('2026-08-14')),
    file('m01', '盤點會議摘要', '0815_summary.docx', '文件', 'general', '2026-08-15', 'Lily', ok('2026-08-15'), { demo: { kind: 'text', text: '# 盤點會議摘要\n\n- 現有帳號 31 個，停用 3 個\n- 共用信箱 2 個改成群組\n- 下週開始分三批導入' } }),
    file('m01', 'M01 盤點表簽認', 'scan_0815.pdf', 'PDF', 'internal', '2026-08-15', '戴宇星', ok('2026-08-15')),
    file('m02', '全員導入排程', 'rollout.xlsx', '試算表', 'general', '2026-08-28', 'Lily', ok('2026-08-28')),
    file('m02', '導入問題紀錄', 'issues.docx', '文件', 'general', '2026-09-04', 'Lily', ok('2026-09-04')),
    file('pre', '需求訪談紀錄', 'interview_0718.docx', '文件', 'internal', '2026-07-18', '戴宇星', ok('2026-07-18')),
    file('pre', '提案簡報 v2', 'proposal_v2.pdf', 'PDF', 'internal', '2026-07-25', '戴宇星', ok('2026-07-25')),
    file('pre', '報價試算', 'quote_calc.xlsx', '試算表', 'confidential', '2026-07-26', '戴宇星', ok('2026-07-26')),
    file('start', '專案啟動簡報', 'kickoff.pdf', 'PDF', 'general', '2026-08-06', '戴宇星', ok('2026-08-06')),
    file('contract', '20260801-ai-01 報價單 - 系統建置', 'quote_0801.pdf', 'PDF', 'internal', '2026-08-01', '戴宇星', ok('2026-08-01')),
    file('start', '聯絡窗口', 'contacts.docx', '文件', 'internal', '2026-08-06', 'Lily', ok('2026-08-06')),
    file('meet', '0806 啟動會議紀錄', 'meeting_0806.docx', '文件', 'general', '2026-08-06', 'Lily', ok('2026-08-06')),
    file('meet', '0908 驗收前確認摘要', 'meeting_0908.md', '文字', 'general', '2026-09-08', 'Lily', ok('2026-09-08')),
    file('internal', '內部檢討筆記', 'retro.docx', '文件', 'internal', '2026-09-06', '戴宇星', ok('2026-09-06')),
    file('arc', '帳號盤點表_v1', '帳號清單.xlsx', '試算表', 'internal', '2026-08-10', 'Lily', ok('2026-08-10'), { from: 'GD-ms' }),
    file('arc', '提案簡報 v1', 'proposal_v1.pdf', 'PDF', 'internal', '2026-07-20', '戴宇星', ok('2026-07-20'), { from: 'GD-pre' }),
    file('arc', '舊版排程', 'rollout_old.xlsx', '試算表', 'general', '2026-08-20', 'Lily', ok('2026-08-20'), { from: 'GD-m02' }),
    file('arc', '照片_重複', 'IMG_4470.jpg', '圖片', 'general', '2026-09-05', 'Lily', ok('2026-09-05'), { from: 'GD-ms' })
  ];
  const access = isOwner() || p.owner === DB.me ? 'lead' : pmfLinkLevel(p);
  // 財務類資料夾（26k · Owner #86；伺服器 cloudFinanceIds 同一條）：名稱是報價、合約、預算…或在它底下，_封存 也算
  pmfFinanceMark(folders, ['GD-root']);
  const finance = new Set(folders.filter(f => f.finance).map(f => f.id));
  // 機密檔只給負責人與帶領人（伺服器 includeConfidential 同一條）；財務類資料夾的檔「檢視」看不到（includeFinance），示範資料照做。
  const seen = (access === 'owner' || access === 'lead' ? files : files.filter(f => f.sensitivity !== 'confidential')).filter(f => access !== 'view' || !finance.has(f.folderId));
  folders.forEach(f => (f.files = seen.filter(x => x.folderId === f.id).length));
  return { demo: true, roots: ['GD-root'], syncedAt: new Date(Date.now() - 3 * 60000).toISOString(), syncError: null, folders, files: seen, access };
}
/** 示範資料的財務類標記（與伺服器 isFinanceCloudFolder＋financeFolderIds 同一條；mark 蓋過名稱，專案資料夾本身不看名稱）。 */
const PMF_FIN_RE = /報價|合約|契約|預算|請款|發票|收據|獎金|確認單|財務|帳務|經費|報帳|估價|付款|會計|[$＄]{3}|contract|quot(?:e|ation)|budget|invoice|financ|billing|payment/i;
function pmfFinanceMark(folders, roots) {
  const by = new Map(folders.map(f => [f.id, f]));
  const own = f => (typeof f.mark === 'boolean' ? f.mark : !roots.includes(f.id) && (f.archive || PMF_FIN_RE.test(f.name)));
  const fin = (f, n) => !!f && n < 30 && (own(f) || (!roots.includes(f.id) && fin(by.get(f.parentId), n + 1)));
  folders.forEach(f => (f.finance = fin(f, 0)));
}
/** 檔數的說法（26k 畫面驗證）：看不到財務檔的人不顯示「0 個檔案」（與實際不符），改寫「限參與者」。 */
const pmfCountText = (locked, n, prefix) => (locked ? (prefix || '') + '限參與者' : (prefix || '') + n + ' 個檔案');
/** 專案硬碟（系統上傳）的財務夾對這位檢視者是不是鎖著。 */
const pmfSysLocked = (p, f) => !!f && pmIsFinanceFolder(f) && !pmSeesFinance(p);
/** 財務類資料夾（26k · Owner #86）：裡面的檔只給參與者（編輯以上）與負責人；看不到的人畫面寫「限參與者」。 */
const pmfFinLocked = (p, f) => !!(f && f.finance) && !pmfSeesFinanceCloud(p);
function pmfSeesFinanceCloud(p) {
  const a = PMC[p.id] && PMC[p.id].data && PMC[p.id].data.access;
  return a ? a === 'owner' || a === 'lead' || a === 'edit' : isOwner() || (typeof pmSeesFinance === 'function' && pmSeesFinance(p));
}
/** 改財務類標記（只有負責人與帶領人；伺服器 set_finance 同一條）。mark：true／false／null（照名稱）。 */
function pmfSetFinance(p, f, mark) {
  if (!pmfCanSeeLevel(p.id) && !(PMC[p.id] && PMC[p.id].data && PMC[p.id].data.demo && (isOwner() || p.owner === DB.me))) return deny();
  pmfAct(p, { action: 'set_finance', id: f.id, mark }, () => (mark === null ? '改回照名稱判斷' : mark ? '標成財務文件：裡面的檔只給參與者' : '取消財務標記'));
}
/** 示範站的參與層級：沿用專案成員設定（pmMemberLevel），沒列就照推導。 */
function pmfLinkLevel(p) {
  const lv = typeof pmMemberLevel === 'function' ? pmMemberLevel(p, DB.me) : '';
  if (lv) return lv;
  return pmCanLinkTo(p) ? 'edit' : pmIsMember(p) ? 'view' : 'none';
}

/** 雲端資料：正式站 PMC（drive/cloud BFF），示範站用示範資料（只給第一個示範專案）。 */
function pmfCloud(p) {
  const c = pmcState(p.id);
  if (!OP_LIVE) {
    if (!c.data && p.id === (DB.projects[0] || {}).id && pmIsMember(p)) {
      c.data = pmfDemoCloud(p);
      c.st = 'ok';
    }
    if (!c.data) c.st = 'none';
    if (c.data && !c.folder) c.folder = 'GD-ms';
    return c;
  }
  if (c.st === 'idle') {
    c.st = 'loading';
    pmcLoad(p.id);
  }
  return c;
}
const pmfCanSeeLevel = pid => {
  const a = PMC[pid] && PMC[pid].data && PMC[pid].data.access;
  return a === 'owner' || a === 'lead';
};
/** 備份狀態：已備份／只在雲端（Google 原生檔）／稍後同步（還沒存進 R2）。 */
function pmfBackup(f) {
  if (f.backup && f.backup.status === 'ok') return { k: 'ok', label: '已備份', tone: 'ok' };
  if (f.google || /google-apps/.test(f.mime || '') || /^Google /.test(f.kind || '')) return { k: 'cloud', label: '只在雲端', tone: 'muted' };
  return { k: 'later', label: '稍後同步', tone: 'muted' };
}
const PMF_KIND_IC = { 圖片: 'camera', PDF: 'file', 試算表: 'table', 簡報: 'layers', 錄音: 'clock', 影片: 'camera' };
const pmfFileIc = f => PMF_KIND_IC[f.kind] || 'file';
const pmfInArchive = (c, f) => {
  const parent = pmcFolder(c, f.folderId || f.parentId);
  return !!(parent && parent.archive);
};

/* ---------- 雲端動作：正式站送 BFF；示範站只改畫面 ---------- */
async function pmfAct(p, body, done) {
  const c = pmcState(p.id);
  if (OP_LIVE) return pmcDo(p.id, body, done);
  const d = c.data;
  if (!d) return;
  const folder = id => d.folders.find(f => f.id === id);
  const item = d.files.find(f => f.id === body.id) || folder(body.id);
  const parentOf = x => (x ? x.folderId || x.parentId : '');
  const touched = [body.parentId, body.targetId, parentOf(item)].filter(Boolean);
  if (body.action !== 'set_sensitivity' && body.action !== 'set_finance' && touched.some(id => (folder(id) || {}).shared)) {
    const ok = await pmcConfirm('客戶看得到這裡', '這是對客戶共用的資料夾，變更會出現在客戶的雲端。確定要繼續？', '繼續');
    if (!ok) return toast('已取消');
  }
  const move = (x, to) => {
    if (x.folderId !== undefined) x.folderId = to;
    else x.parentId = to;
  };
  const arc = d.folders.find(f => f.archive);
  if (body.action === 'create_folder') d.folders.push({ id: 'GD-' + nid('N'), parentId: body.parentId, name: body.name.trim(), shared: !!(folder(body.parentId) || {}).shared, archive: false, files: 0, link: '' });
  else if (body.action === 'rename' && item) item.name = body.name.trim();
  else if (body.action === 'move' && item) move(item, body.targetId);
  else if (body.action === 'archive' && item && arc) {
    item.from = parentOf(item);
    move(item, arc.id);
  } else if (body.action === 'unarchive' && item) move(item, item.from && folder(item.from) ? item.from : d.roots[0]);
  else if (body.action === 'set_sensitivity' && item) item.sensitivity = body.level;
  else if (body.action === 'set_finance' && item) item.mark = body.mark;
  pmfFinanceMark(d.folders, d.roots);
  d.folders.forEach(f => (f.files = d.files.filter(x => x.folderId === f.id).length));
  render();
  if (done) toast(done({ name: body.name }) + '　<span style="color:var(--text-3)">· 示範站不保存</span>');
}

function pmfRename(p, id) {
  const c = pmcState(p.id);
  const item = c.data.files.find(f => f.id === id) || pmcFolder(c, id);
  if (!item) return;
  if (c.data.roots.includes(id)) return toast('專案資料夾本身不能在這裡改名');
  openForm({
    crumb: pmcPath(c, item.folderId || item.parentId),
    title: '改名',
    fields: [{ k: 'name', label: '名稱', req: true }],
    values: { name: item.name },
    onSave: v => {
      const name = String(v.name || '').trim();
      if (!name) throw Error('請輸入名稱');
      if (name.length > 120) throw Error('名稱最多 120 個字');
      pmfAct(p, { action: 'rename', id, name }, () => `已改名為「<b>${esc(name)}</b>」`);
    }
  });
}
/** 搬移可以去的資料夾（26k · Owner #94：財務類資料夾裡的東西只有負責人與帶領人能搬出——其他人只列財務類的目標，伺服器同一條）。 */
function pmfMoveOpts(p, ids) {
  const c = pmcState(p.id);
  const items = c.data ? ids.map(id => c.data.files.find(f => f.id === id) || pmcFolder(c, id)).filter(Boolean) : [];
  const banned = new Set();
  items.forEach(x => {
    if (x.folderId !== undefined) return;
    const walk = fid => {
      banned.add(fid);
      pmcKids(c, fid).forEach(k => walk(k.id));
    };
    walk(x.id);
  });
  const from = new Set(items.map(x => x.folderId || x.parentId));
  const lockedOut = !!c.data && !pmfCanSeeLevel(p.id) && !(c.data.demo && (isOwner() || p.owner === DB.me)) && items.some(x => (x.folderId !== undefined ? (pmcFolder(c, x.folderId) || {}).finance : x.finance));
  const opts = items.length ? c.data.folders.filter(f => !banned.has(f.id) && !(from.size === 1 && from.has(f.id)) && (!lockedOut || f.finance)).map(f => [f.id, pmcPath(c, f.id) + (f.shared ? '　（客戶看得到）' : '')]) : [];
  return { c, items, lockedOut, opts };
}
/** 畫面要不要給「搬移」：沒有可以去的地方（例如不能搬出財務夾、也沒有別的財務夾）就不給。 */
const pmfCanMove = (p, ids) => pmfMoveOpts(p, ids).opts.length > 0;
function pmfMove(p, ids) {
  const { c, items, lockedOut, opts } = pmfMoveOpts(p, ids);
  if (!items.length) return;
  if (!opts.length) return toast(lockedOut ? '財務資料夾裡的檔只有負責人與帶領人能搬出' : '沒有其他資料夾可以搬');
  openForm({
    crumb: pmcPath(c, items[0].folderId || items[0].parentId),
    title: items.length > 1 ? '搬移 ' + items.length + ' 個項目' : '搬移「' + items[0].name + '」',
    saveLabel: '搬移',
    fields: [{ k: 'targetId', label: '搬到哪裡', type: 'select', req: true, opts }],
    values: { targetId: opts[0][0] },
    onSave: v => {
      (async () => {
        for (const x of items) await pmfAct(p, { action: 'move', id: x.id, targetId: v.targetId }, items.length === 1 ? () => `已搬到「<b>${esc(pmcPath(c, v.targetId))}</b>」` : null);
        if (items.length > 1) toast(`已搬 <b>${items.length}</b> 個項目到「${esc(pmcPath(c, v.targetId))}」`);
        S.pmf.pick = {};
      })();
    }
  });
}
function pmfArchive(p, ids) {
  const c = pmcState(p.id);
  const items = ids.map(id => c.data.files.find(f => f.id === id) || pmcFolder(c, id)).filter(Boolean);
  if (!items.length) return;
  if (items.some(x => c.data.roots.includes(x.id) || x.archive)) return toast('專案資料夾與 _封存 本身不能封存');
  _pendingOk = () => {
    (async () => {
      for (const x of items) {
        if (c.file === x.id) c.file = null;
        if (S.pmf.prev === x.id) S.pmf.prev = '';
        await pmfAct(p, { action: 'archive', id: x.id }, items.length === 1 ? () => `已移到 <b>_封存</b>` : null);
      }
      if (items.length > 1) toast(`已把 <b>${items.length}</b> 個項目移到 <b>_封存</b>`);
      S.pmf.pick = {};
    })();
  };
  // 第 49b 輪（C-07）：封存貼著按鈕確認（共用 ifConfirm），不開置中彈窗。
  if (typeof ifConfirm === 'function' && typeof gsOpenPop === 'function') {
    const go = _pendingOk;
    _pendingOk = null;
    const anchor = (typeof ucPickAnchor === 'function' && ucPickAnchor()) || (typeof ucFallbackAnchor === 'function' ? ucFallbackAnchor() : null);
    return ifConfirm(anchor, { title: items.length === 1 ? `把「${items[0].name}」移到封存？` : `把 ${items.length} 個項目移到封存？`, body: '不會刪除，會搬到這個專案的 _封存，隨時可以搬回來。', verb: '移到封存', danger: false, onConfirm: go });
  }
  openModal(
    '移到封存？',
    `<b style="color:var(--text)">${esc(items.map(x => x.name).join('、'))}</b><br>不會刪除，會搬到這個專案的 _封存，隨時可以搬回來。`,
    '',
    `<button class="btn" onclick="closeModal()">取消</button><button class="btn pri" onclick="runPending()">移到封存</button>`
  );
}
function pmfUnarchive(p, id) {
  const c = pmcState(p.id);
  const item = c.data.files.find(f => f.id === id) || pmcFolder(c, id);
  if (!item) return;
  pmfAct(p, { action: 'unarchive', id }, out => `已搬回「<b>${esc(out && out.path ? out.path : pmcPath(c, item.folderId || item.parentId))}</b>」`);
}
function pmfNewFolder(p, parentId) {
  const c = pmcState(p.id);
  openForm({
    crumb: pmcPath(c, parentId),
    title: '新增資料夾',
    fields: [{ k: 'name', label: '名稱', req: true, ph: '例如：20261215 期中會議' }],
    values: { name: '' },
    onSave: v => {
      const name = String(v.name || '').trim();
      if (!name) throw Error('請輸入名稱');
      if (name.length > 120) throw Error('名稱最多 120 個字');
      if (pmcKids(c, parentId).some(f => f.name === name)) throw Error('這裡已經有「' + name + '」');
      pmfAct(p, { action: 'create_folder', parentId, name }, () => `已建立「<b>${esc(name)}</b>」`);
    }
  });
}
function pmfLevelPop(p, el, f) {
  ssotStatusPop(el, {
    title: '改等級',
    current: f.sensitivity || 'general',
    options: Object.keys(PMC_LEVEL)
      .reverse()
      .map(k => ({ v: k, label: PMC_LEVEL[k][0], tone: PMC_LEVEL[k][1] === 'crit' ? 'danger' : PMC_LEVEL[k][1] })),
    onPick: v => pmfAct(p, { action: 'set_sensitivity', id: f.id, level: v }, () => `等級改為「<b>${esc(PMC_LEVEL[v][0])}</b>」`)
  });
}
function pmfMore(p, el, x) {
  const c = pmcState(p.id);
  const archived = pmfInArchive(c, x);
  const options = archived
    ? [{ v: 'unarchive', label: '從封存搬回', tone: 'pri' }, { v: 'rename', label: '改名', tone: 'muted' }]
    : [{ v: 'rename', label: '改名', tone: 'muted' }, ...(pmfCanMove(p, [x.id]) ? [{ v: 'move', label: '搬移', tone: 'muted' }] : []), { v: 'archive', label: '封存', tone: 'muted' }];
  ssotStatusPop(el, {
    title: x.name,
    options,
    onPick: v => (v === 'rename' ? pmfRename(p, x.id) : v === 'move' ? pmfMove(p, [x.id]) : v === 'archive' ? pmfArchive(p, [x.id]) : pmfUnarchive(p, x.id))
  });
}
function pmfCopyLink(f) {
  if (!f.link) return toast('這個檔案沒有雲端連結');
  if (navigator.clipboard) navigator.clipboard.writeText(f.link).then(() => toast('已複製雲端連結'), () => toast('無法複製'));
}

/* ------------------------------------------------------------------ */
/* 左樹                                                                */
/* ------------------------------------------------------------------ */
function pmfTree(p) {
  const st = pmfState(p);
  const item = (label, count, on, fn, attrs, depth, icon, warn) =>
    `<button type="button" class="om-ti pmf-ti${on ? ' on' : ''}" style="--d:${depth || 0}" ${attrs || ''} ${bind('click', () => fn())}>${icon ? svg(icon, 13) : ''}<span>${esc(label)}</span>${
      count ? `<em class="${warn ? 'warn' : ''}">${esc(String(count))}</em>` : ''
    }</button>`;
  const evidence = pmSub('drive') === 'evidence';
  const c = pmfCloud(p);
  const cloudOn = !evidence && st.src === 'cloud';
  let cloud = item('雲端資料夾', '', cloudOn && c.data && c.folder === c.data.roots[0], () => pmfPickCloud(p, c.data ? c.data.roots[0] : null), 'data-pmf-node="cloud"', 0, 'folder');
  if (c.data) {
    const cur = pmcFolder(c, c.folder);
    const trail = new Set(cur ? pmcTrail(c, cur.id).map(f => f.id) : []);
    const walk = (id, depth) =>
      pmcKids(c, id)
        .map(f => {
          const open = trail.has(f.id);
          return (
            item(f.name, f.files, cloudOn && c.folder === f.id, () => pmfPickCloud(p, f.id), `data-pmf-folder="${esc(f.id)}"${f.finance ? ' data-pmf-fin' : ''}`, depth, f.archive ? 'archive' : f.shared ? 'users' : f.finance ? 'lock' : '') +
            (open ? walk(f.id, depth + 1) : '')
          );
        })
        .join('');
    cloud += c.data.roots.map(r => walk(r, 1)).join('');
  }
  const top = pmRoot(p.id);
  const inbox = pmInbox(p.id);
  const sysOn = !evidence && st.src === 'system';
  const sysCur = pmFolder(st.sys) || inbox;
  let sys = item('系統上傳', pmUnfiled(p.id).length, sysOn && !!top && sysCur && sysCur.id === (top || {}).id, () => pmfPickSys(p, top ? top.id : ''), 'data-pmf-node="system"', 0, 'inbox', true);
  if (top) {
    const trail = new Set(sysCur ? pmTrail(sysCur).map(f => f.id) : []);
    const walk = (id, depth) =>
      pmChildren(id)
        .sort((a, b) => Number(b.kind === 'INBOX') - Number(a.kind === 'INBOX'))
        .filter(f => f.kind === 'INBOX' || sysOn)
        .map(f => {
          const n = pmAssetsIn(f.id).length;
          return item(f.name, n, sysOn && sysCur && sysCur.id === f.id, () => pmfPickSys(p, f.id), `data-pmf-sys="${esc(f.id)}"`, depth, pmIsFinanceFolder(f) ? 'lock' : '', f.kind === 'INBOX') + (trail.has(f.id) ? walk(f.id, depth + 1) : '');
        })
        .join('');
    sys += walk(top.id, 1);
  }
  const ev = item('Evidence Repo', '', evidence, () => pmGo('drive', 'evidence'), 'data-pmf-node="evidence"', 0, 'layers');
  const others = PM_TABS.filter(t => t[0] !== 'drive')
    .map(t => item(t[1], pmTabBadge(t[0], p) || '', false, () => pmTab(pmIdx(t[0])), `data-pm-tree-tab="${esc(t[0])}"`, 0))
    .join('');
  return `<nav class="om-tree pm-tree pmf-tree" aria-label="檔案">
    <button type="button" class="pmf-back" data-pmf-back title="${esc(p.t)}" ${bind('click', () => pmTab(pmIdx('overview')))}>${svg('chevronLeft', 13)}<span>${esc(p.t)}</span></button>
    <div class="om-th">檔案</div>${cloud}${sys}${ev}
    <div class="om-th">這個專案</div>${others}</nav>`;
}
function pmfPickCloud(p, id) {
  const st = pmfState(p);
  const c = pmcState(p.id);
  st.src = 'cloud';
  st.prev = '';
  st.pick = {};
  st.q = '';
  pmSel(p.id).folder = '';
  c.file = null;
  if (id) c.folder = id;
  if (pmSub('drive') === 'evidence') return pmGo('drive', 'tree');
  render();
}
function pmfPickSys(p, id) {
  const st = pmfState(p);
  st.src = 'system';
  st.sys = id;
  pmSel(p.id).folder = id;
  st.prev = '';
  st.isel = '';
  st.ipick = {};
  if (pmSub('drive') === 'evidence') return pmGo('drive', 'tree');
  render();
}

/* 進到「檔案」時左樹換成檔案樹；其他分頁照舊。 */
const pmfBaseTree = pmTree;
pmTree = function () {
  return pmfOnFiles() ? pmfTree(P(S.proj)) : pmfBaseTree();
};

/* 麵包屑那一行：專案 › 柏翰 › 檔案 › 雲端資料夾 › 里程碑交付；右邊 已保存＋清單｜縮圖。 */
function pmfTop(p) {
  const st = pmfState(p);
  const evidence = pmSub('drive') === 'evidence';
  const parts = [pmfBtn('專案', () => pmList(), 'pmd-cb'), pmfBtn(esc(pmfShort(p)), () => pmTab(pmIdx('overview')), 'pmd-cb', `title="${esc(p.t)}"`), pmfBtn('檔案', () => pmfPickCloud(p, null), 'pmd-cb')];
  if (evidence) parts.push('<span class="pmd-cb-on">Evidence Repo</span>');
  else if (st.src === 'system') {
    const f = pmFolder(st.sys) || pmInbox(p.id);
    parts.push(pmfBtn('系統上傳', () => pmfPickSys(p, (pmRoot(p.id) || {}).id || ''), 'pmd-cb'));
    if (f && f.kind !== 'ROOT') pmTrail(f).slice(1).forEach((x, i, a) => parts.push(i === a.length - 1 ? `<span class="pmd-cb-on">${esc(x.name)}</span>` : pmfBtn(esc(x.name), () => pmfPickSys(p, x.id), 'pmd-cb')));
  } else {
    const c = pmfCloud(p);
    parts.push(pmfBtn('雲端資料夾', () => pmfPickCloud(p, (c.data || { roots: [] }).roots[0]), 'pmd-cb'));
    if (c.data && c.folder) pmcTrail(c, c.folder).slice(1).forEach((x, i, a) => parts.push(i === a.length - 1 ? `<span class="pmd-cb-on">${esc(x.name)}</span>` : pmfBtn(esc(x.name), () => pmfPickCloud(p, x.id), 'pmd-cb')));
  }
  if (st.prev && !evidence) parts.push('<span class="pmd-cb-on">預覽</span>');
  const seg = evidence
    ? ''
    : `<span class="ssot-seg pmf-view" role="group" aria-label="檢視">${[
        ['list', '清單'],
        ['grid', '縮圖']
      ]
        .map(([k, nm]) => `<button type="button" class="${st.view === k ? 'on' : ''}" aria-pressed="${st.view === k}" data-pmf-view="${k}" ${bind('click', () => ((st.view = k), render()))}>${nm}</button>`)
        .join('')}</span>`;
  const last = S.pmBack[S.pmBack.length - 1];
  const back = last ? `<button type="button" class="pm-back" onclick="pmBack()">${svg('chevronLeft')}<span>回到 ${esc(last.label)}</span><kbd>Esc</kbd></button>` : '';
  return `<div class="pmd-top pmf-top"><nav class="pmd-crumb" aria-label="位置">${parts.join('<span aria-hidden="true">›</span>')}</nav>${back}<span class="pmd-sp"></span>${pmdSaved()}${seg}</div>`;
}
const pmfBaseHead = pmHead;
pmHead = key => (key === 'drive' && P(S.proj) ? pmfTop(P(S.proj)) : pmfBaseHead(key));

/* ------------------------------------------------------------------ */
/* P-11 雲端資料夾                                                     */
/* ------------------------------------------------------------------ */
const PMF_CHIPS = [
  ['all', '全部', () => true],
  ['img', '圖片', x => x.kind === '圖片'],
  ['pdf', 'PDF', x => x.kind === 'PDF'],
  ['doc', '文件', x => ['文件', 'Google 文件', '文字'].includes(x.kind)],
  ['cloud', '只在雲端', x => x.isFile && pmfBackup(x).k === 'cloud']
];

function pmfCloudRows(p, c, cur) {
  const st = S.pmf;
  const q = (st.q || '').trim().toLowerCase();
  const fileRow = f => ({ ...f, key: 'f:' + f.id, isFile: true, title: f.name });
  let rows;
  if (q) rows = c.data.files.filter(f => (f.name + ' ' + (f.original || '')).toLowerCase().includes(q)).map(fileRow);
  else rows = [...pmcKids(c, cur.id).map(f => ({ ...f, key: 'd:' + f.id, isFile: false, title: f.name, kind: '資料夾' })), ...pmcFiles(c, cur.id).map(fileRow)];
  const all = rows;
  const test = (PMF_CHIPS.find(x => x[0] === st.chip) || PMF_CHIPS[0])[2];
  return { all, rows: st.chip === 'all' ? rows : rows.filter(x => x.isFile && test(x)) };
}

function pmfCloudCols(p, c) {
  const edit = pmcCanEdit(p.id);
  return [
    {
      k: 'name',
      label: '名稱',
      type: 'html',
      get: x =>
        `<div class="pmf-name">${svg(x.isFile ? pmfFileIc(x) : x.archive ? 'archive' : x.finance ? 'lock' : 'folder', 15)}<div><b>${esc(x.name)}</b>${x.shared && !x.isFile ? `<span class="pmc-shared" title="客戶看得到">${svg('users', 12)}</span>` : ''}<small>${esc(
          x.isFile ? (x.original ? '原始：' + x.original : x.google ? 'Google ' + x.kind : S.pmf.q ? pmcPath(c, x.folderId) : '') : pmfCountText(pmfFinLocked(p, x), x.files || 0, '資料夾 · ')
        )}</small></div></div>`
    },
    { k: 'kind', label: '類型', type: 'html', w: '84px', opt: true, get: x => esc(x.kind || '—') },
    {
      k: 'level',
      label: '等級',
      type: 'html',
      w: '70px',
      get: x => {
        if (!x.isFile) return '<span class="ssot-dim">—</span>';
        const lv = PMC_LEVEL[x.sensitivity] || PMC_LEVEL.general;
        return `<span class="pm-chip ${lv[1]}">${lv[0]}</span>`;
      }
    },
    { k: 'mod', label: '修改', type: 'html', w: '64px', get: x => `<span class="mono">${esc(pmfMd(x.modifiedAt))}</span>` },
    { k: 'owner', label: '擁有者', type: 'html', w: '78px', opt: true, get: x => esc(x.isFile ? x.owner : '團隊') },
    {
      k: 'r2',
      label: 'R2 備份',
      type: 'html',
      w: '104px',
      get: x => {
        const b = x.isFile ? pmfBackup(x) : null;
        const acts = x.isFile
          ? `<span class="pmf-acts">${pmfBtn(svg('maximize', 13), () => pmfOpenPreview(p, x.id), 'pmf-ic', 'aria-label="預覽" title="預覽"')}${pmfBtn(svg('link', 13), () => pmfCopyLink(x), 'pmf-ic', 'aria-label="複製連結" title="複製連結"')}${
              edit ? pmfBtn(svg('chevronDown', 13), el => pmfMore(p, el, x), 'pmf-ic', 'aria-label="更多" title="更多" data-pmf-more') : ''
            }</span>`
          : edit && !c.data.roots.includes(x.id) && !x.archive
            ? `<span class="pmf-acts">${pmfBtn(svg('chevronDown', 13), el => pmfMore(p, el, x), 'pmf-ic', 'aria-label="更多" title="更多" data-pmf-more')}</span>`
            : '';
        return `<span class="pmf-r2 ${b ? 'ssot-st-t ' + b.tone : ''}">${b ? esc(b.label) : '<span class="ssot-dim">—</span>'}</span>${acts}`;
      }
    }
  ];
}

function pmfCloudMain(p, c, cur) {
  const st = S.pmf;
  const edit = pmcCanEdit(p.id);
  const { all, rows } = pmfCloudRows(p, c, cur);
  const files = all.filter(x => x.isFile);
  const chips = PMF_CHIPS.map(([k, label, test]) => ({
    label,
    count: k === 'all' ? all.length : k === 'cloud' ? files.filter(test).length : '',
    on: st.chip === k,
    onClick: () => ((st.chip = k), render())
  }));
  const filters = ssotFilters({ id: 'pmfCloud', chips, search: { value: st.q, placeholder: '在這個專案找', onInput: v => ((st.q = v), render()) } });
  const pickKeys = Object.keys(st.pick).filter(k => st.pick[k]);
  const pick = edit
    ? {
        has: k => !!st.pick[k],
        toggle: (k, on) => ((st.pick[k] = on), render()),
        all: (keys, on) => ((st.pick = {}), on && keys.forEach(k => (st.pick[k] = true)), render())
      }
    : null;
  const sync = c.data.syncError
    ? `<span class="ssot-danger-t">同步失敗：${esc(pmCut(c.data.syncError, 40))}</span>`
    : esc(pmcSince(c.data.syncedAt));
  const trail = pmcTrail(c, cur.id).map(x => x.name).join(' › ');
  const head = `<div class="om-head pmf-head"><div><h3 class="om-title">${esc(cur.name)}${cur.shared ? `<span class="pm-chip pri pmf-shared">${svg('users', 11)} 客戶看得到</span>` : ''}${cur.finance ? `<span class="pm-chip pmf-fin" data-pmf-fin-chip title="報價、合約、預算等財務文件：只給參與者（編輯以上）與負責人">${svg('lock', 11)} 限參與者</span>` : ''}</h3>
      <div class="ssot-cap pmf-sub">${esc(trail)} · Google 雲端 · ${sync}　${pmfBtn(`${svg('refresh', 12)} 重新整理`, () => (OP_LIVE ? pmcLoad(p.id) : toast('示範資料不會同步')), 'pm-link pmf-sync')}</div></div>
      <span class="pm-mt-acts">${edit ? pmfBtn('新增資料夾', () => pmfNewFolder(p, cur.id), 'btn') + pmfBtn(`${svg('upload', 13)} 上傳`, () => pmcUploadPick(p.id, cur.id), 'btn pri') : ''}</span></div>`;
  const batch = pickKeys.length
    ? `<div class="pmf-batch" data-pmf-batch><b>已選 ${pickKeys.length} 個</b><span class="pmd-sp"></span>${pmfCanMove(p, pickKeys.map(k => k.slice(2))) ? pmfBtn('搬移…', () => pmfMove(p, pickKeys.map(k => k.slice(2))), 'btn sm') : ''}${pmfBtn(
        '封存',
        () => pmfArchive(p, pickKeys.map(k => k.slice(2))),
        'btn sm'
      )}</div>`
    : '';
  const open = x => {
    if (!x.isFile) return pmfPickCloud(p, x.id);
    if (st.prev) st.prev = x.id;
    c.file = x.id;
    if (!c.hist[x.id] && OP_LIVE) pmcHistory(p.id, x.id);
    render();
  };
  const selected = st.prev ? 'f:' + st.prev : c.file ? 'f:' + c.file : '';
  let body;
  if (st.view === 'grid' && !st.prev) {
    body = rows.length
      ? `<div class="pmf-grid">${rows
          .map(
            x => `<button type="button" class="pmf-tile${selected === x.key ? ' on' : ''}" data-pmf-tile="${esc(x.id)}" ${bind('click', () => open(x))}><span class="pmf-tile-ic">${svg(
              x.isFile ? pmfFileIc(x) : x.archive ? 'archive' : x.finance ? 'lock' : 'folder',
              26
            )}</span><b>${esc(x.name)}</b><small>${esc(x.isFile ? pmfBackup(x).label : pmfCountText(pmfFinLocked(p, x), x.files || 0))}</small></button>`
          )
          .join('')}</div>`
      : `<div class="ssot-empty">${st.q ? '找不到符合的檔案' : '這個資料夾是空的'}</div>`;
  } else if (st.prev) {
    // 預覽時中間收成兩欄（名稱、R2），↑↓ 換檔案、預覽跟著換。
    body =
      ssotTable({
        id: 'pmfCloud',
        label: cur.name + ' 的檔案',
        cols: [
          { k: 'name', label: '名稱', type: 'html', get: x => `<div class="pmf-name">${svg(x.isFile ? pmfFileIc(x) : 'folder', 15)}<div><b>${esc(x.name)}</b><small>${esc(x.isFile ? x.kind : '資料夾')}</small></div></div>` },
          { k: 'r2', label: 'R2', type: 'html', w: '78px', get: x => (x.isFile ? `<span class="ssot-st-t ${pmfBackup(x).tone}">${esc(pmfBackup(x).label)}</span>` : '<span class="ssot-dim">—</span>') }
        ],
        rows,
        selected,
        empty: '這個資料夾是空的',
        onRow: (x, how) => {
          if (!x.isFile) return how && how.open ? pmfPickCloud(p, x.id) : null;
          st.prev = x.id;
          c.file = x.id;
          render();
        }
      }) + `<div class="ssot-hint">↑↓ 換檔案，預覽跟著換</div>`;
  } else {
    body = ssotTable({
      id: 'pmfCloud',
      label: cur.name + ' 的檔案',
      cols: pmfCloudCols(p, c),
      rows,
      selected,
      pick,
      compact: false,
      empty: st.q ? '找不到符合「' + st.q.trim() + '」的檔案' : st.chip !== 'all' ? '這個資料夾沒有這一類的檔案' : pmfFinLocked(p, cur) ? '財務文件限參與者查看' : '這個資料夾是空的',
      onRow: (x, how) => (how && how.via !== 'click' && !how.open ? x.isFile && ((c.file = x.id), render()) : open(x))
    });
  }
  const drop =
    edit && !st.prev
      ? `<div class="pmf-drop" data-pmf-drop role="button" tabindex="0" aria-label="上傳檔案到 ${esc(cur.name)}" ${bind('click', () => pmcUploadPick(p.id, cur.id))} ${bind('dragover', (event, element) => {
          event.preventDefault();
          element.classList.add('on');
        })} ${bind('dragleave', (event, element) => element.classList.remove('on'))} ${bind('drop', (event, element) => {
          event.preventDefault();
          element.classList.remove('on');
          const list = [...((event.dataTransfer && event.dataTransfer.files) || [])];
          if (!OP_LIVE) return toast('預覽模式不能上傳到公司雲端');
          pmcUploadFiles(p.id, cur.id, list);
        })}>${svg('upload', 18)}<div><b>把檔案拖到這裡：先存 Google 雲端，再備份到 R2</b><small>${cur.shared ? '這裡客戶看得到，上傳前會先問一次' : '共用資料夾會先問一次「客戶看得到這裡」'}</small></div></div>`
      : '';
  return `${st.prev ? `<div class="om-head pmf-head"><h3 class="om-title">${esc(cur.name)}</h3></div>` : head + filters}${batch}${body}${drop}<div class="pm-up" id="pmcUpState" role="status" aria-live="polite" hidden></div>`;
}

/* ---------- 右側：檔案｜備註｜AI ---------- */
function pmfSideSeg(tabs, cur, set) {
  return `<span class="ssot-seg pm-side-seg pmf-seg">${tabs
    .map(([k, nm]) => `<button type="button" class="${cur === k ? 'on' : ''}" aria-pressed="${cur === k}" data-pmf-side="${k}" ${bind('click', () => set(k))}>${esc(nm)}</button>`)
    .join('')}</span>`;
}
const pmfKv = (label, html) => (html === '' || html == null ? '' : `<dt>${esc(label)}</dt><dd>${html}</dd>`);

function pmfThumb(p, f, label) {
  const ic = f.kind === '圖片' ? 'camera' : pmfFileIc(f);
  return `<button type="button" class="pmf-thumb${f.kind === '圖片' ? ' dark' : ''}" data-pmf-thumb ${bind('click', () => pmfOpenPreview(p, f.id))}>${
    f.kind === 'PDF' || f.kind === '文件' || f.kind === '文字' ? '<span class="pmf-sk"></span><span class="pmf-sk s"></span><span class="pmf-sk"></span><span class="pmf-sk s"></span>' : svg(ic, 34)
  }<span class="pmf-thumb-l">${esc(label)}</span></button>`;
}

function pmfCloudFilePanel(p, c, f) {
  const lv = PMC_LEVEL[f.sensitivity] || PMC_LEVEL.general;
  const b = pmfBackup(f);
  const edit = pmcCanEdit(p.id);
  const canLevel = OP_LIVE ? pmfCanSeeLevel(p.id) : isOwner() || p.owner === DB.me;
  const h = c.hist[f.id];
  const events = !OP_LIVE ? [{ at: f.modifiedAt, text: b.k === 'ok' ? '第 1 版存入 R2' : '還沒存入 R2' }, { at: f.modifiedAt, text: 'AI 命名：' + f.name }] : (h && h.events) || [];
  const histBtn = pmfBtn(`${events.length} 筆 ${svg(S.pmf.hist ? 'chevronUp' : 'chevronRight', 11)}`, () => {
    S.pmf.hist = !S.pmf.hist;
    if (S.pmf.hist && OP_LIVE && !h) pmcHistory(p.id, f.id);
    render();
  }, 'pm-link', 'data-pmf-hist');
  const archived = pmfInArchive(c, f);
  return `${b.k === 'ok' ? pmfThumb(p, f, f.kind + ' · 點一下全頁預覽') : `<div class="pmf-thumb flat">${svg(pmfFileIc(f), 30)}<span class="pmf-thumb-l">${esc(b.label)}</span></div>`}
    <h4 class="pmf-h4">${esc(f.name)}</h4>
    <dl class="ssot-kv pmf-kv">
      ${pmfKv('原始檔名', f.original ? esc(f.original) : '<span class="ssot-dim">—</span>')}
      ${pmfKv('等級', `<span class="pm-chip ${lv[1]}">${lv[0]}</span>${canLevel ? pmfBtn(svg('chevronDown', 12), el => pmfLevelPop(p, el, f), 'pmf-ic', 'aria-label="改等級" data-pmf-level') : ''}`)}
      ${pmfKv('擁有者', esc(f.owner))}
      ${pmfKv('系統編號', `<span class="mono">${esc(f.ref || '—')}</span>`)}
      ${pmfKv('R2 備份', b.k === 'ok' ? `<span class="ssot-st-t ok">已備份 ${esc(pmfMd(f.backup.at))}${f.backup.sha ? ' · sha ' + esc(f.backup.sha.slice(0, 4)) + '…' : ''}</span>` : `<span class="ssot-dim">${esc(b.label)}</span>`)}
      ${pmfKv('處理紀錄', histBtn)}
    </dl>
    ${S.pmf.hist ? `<ul class="pmf-hist">${events.map(e => `<li><span class="mono ssot-dim">${esc(pmfMd(e.at))}</span>${esc(e.text)}</li>`).join('') || '<li class="ssot-dim">沒有紀錄</li>'}</ul>` : ''}
    <div class="pm-tk-acts pmf-acts-row">
      ${f.link ? `<a class="btn sm pri" href="${esc(f.link)}" target="_blank" rel="noopener">在雲端開啟</a>` : pmfBtn('在雲端開啟', () => toast('示範檔案沒有雲端連結'), 'btn sm pri')}
      ${edit ? (archived ? pmfBtn('從封存搬回', () => pmfUnarchive(p, f.id), 'btn sm', 'data-pmf-unarchive') : pmfBtn('改名', () => pmfRename(p, f.id)) + (pmfCanMove(p, [f.id]) ? pmfBtn('搬移', () => pmfMove(p, [f.id]), 'btn sm', 'data-pmf-move') : '') + pmfBtn('封存', () => pmfArchive(p, [f.id]), 'btn sm', 'data-pmf-archive')) : ''}
    </div>
    <div class="ssot-dim pmf-foot">沒有刪除：封存＝搬到這個專案的 _封存</div>`;
}

function pmfCloudFolderPanel(p, c, cur) {
  const edit = pmcCanEdit(p.id);
  const root = c.data.roots.includes(cur.id);
  const parent = cur.parentId ? pmcFolder(c, cur.parentId) : null;
  const archived = !!(parent && parent.archive);
  return `<div class="pmf-thumb flat">${svg(cur.archive ? 'archive' : 'folder', 30)}<span class="pmf-thumb-l">${esc(pmfCountText(pmfFinLocked(p, cur), cur.files || 0, '資料夾 · '))}</span></div>
    <h4 class="pmf-h4">${esc(cur.name)}</h4>
    <dl class="ssot-kv pmf-kv">
      ${pmfKv('位置', esc(pmcPath(c, cur.id) || cur.name))}
      ${pmfKv('子資料夾', String(pmcKids(c, cur.id).length))}
      ${pmfKv('客戶看得到', cur.shared ? '<span class="pm-chip pri">是</span>' : '否')}
      ${pmfKv('財務文件', `${cur.finance ? `<span class="pm-chip" data-pmf-fin-kv>${svg('lock', 10)} 限參與者</span>` : '否'}${pmfCanSeeLevel(p.id) || (c.data.demo && (isOwner() || p.owner === DB.me)) ? ` ${pmfBtn(cur.finance ? '改為一般' : '標成財務', () => pmfSetFinance(p, cur, !cur.finance), 'pm-link', 'data-pmf-fin-set')}${typeof cur.mark === 'boolean' ? pmfBtn('照名稱', () => pmfSetFinance(p, cur, null), 'pm-link', 'data-pmf-fin-auto') : ''}` : ''}`)}
    </dl>
    <div class="pm-tk-acts pmf-acts-row">
      ${cur.link ? `<a class="btn sm pri" href="${esc(cur.link)}" target="_blank" rel="noopener">在雲端開啟</a>` : ''}
      ${edit && !root && !cur.archive ? (archived ? pmfBtn('從封存搬回', () => pmfUnarchive(p, cur.id), 'btn sm', 'data-pmf-unarchive') : pmfBtn('改名', () => pmfRename(p, cur.id)) + (pmfCanMove(p, [cur.id]) ? pmfBtn('搬移', () => pmfMove(p, [cur.id]), 'btn sm', 'data-pmf-move') : '') + pmfBtn('封存', () => pmfArchive(p, [cur.id]), 'btn sm', 'data-pmf-archive')) : ''}
    </div>
    <div class="ssot-dim pmf-foot">${root ? '專案資料夾本身不能在這裡改名或搬移' : '沒有刪除：封存＝搬到這個專案的 _封存'}</div>`;
}

/* ---------- 備註（掛在專案上、關於這個檔）與 AI ---------- */
function pmfNotes(p, ref, name) {
  if (!pmIsMember(p)) return '<div class="ssot-dim pm-tk-none">備註只給參與這個專案的人。</div>';
  const list = ssotNotesOf(p.id).filter(n => !n.aiRef && (n.refs || []).some(r => r.ty === 'asset' && r.rid === ref));
  const items = list
    .map(n => `<div class="pm-nt-i ${n.aiNote ? 'ai' : 'human'}" data-pmf-note>${n.aiNote ? `<span class="ssot-av ai" aria-hidden="true">${svg('sparkles', 12)}</span>` : av(n.w)}<div class="ssot-n-b"><div class="ssot-n-h"><b>${esc(n.aiNote ? 'AI' : person(n.w))}</b><span class="ssot-n-t">${esc(pmfMd(n.day))} ${esc(String(n.ts || '').slice(0, 5))}</span></div><div class="ssot-n-x">${esc(n.x || '')}</div></div></div>`)
    .join('');
  const key = 'pmf:' + DB.me + ':' + ref;
  const send = () => {
    const el = getById('pmfNoteIn');
    const text = el ? el.value.trim() : '';
    if (!text) return;
    textDrafts.delete(key);
    ssotAddNote(p.id, text, { refs: [{ ty: 'asset', rid: ref }] });
    render();
  };
  return `<div class="pmf-notes">${items || '<div class="ssot-dim pm-tk-none">這份文件還沒有備註</div>'}</div>
    <div class="ssot-nc"><textarea id="pmfNoteIn" rows="3" maxlength="2000" aria-label="對這份文件留言" placeholder="對「${esc(pmCut(name, 16))}」留言…" ${bind('input', (event, element) => textDrafts.set(key, element.value))} ${bind('keydown', (event, element) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      send();
    })}>${esc(textDrafts.get(key) || '')}</textarea></div>
    <div class="pm-tk-acts"><span class="ssot-dim">參與這個專案的人看得到；也會出現在專案備註</span><span class="pmd-sp"></span>${pmfBtn('送出', send, 'btn sm pri', 'data-pmf-note-send')}</div>`;
}
function pmfAi(x, ref) {
  // 第 30 輪的 AI 分段（伺服器物件型別 asset，代號＝參考碼）；沒有這個元件時退回「AI 未接上」。
  if (ref && typeof aiInspectorHtml === 'function') return `<div class="pmf-ai" data-pmf-ai="asset:${esc(ref)}">${aiInspectorHtml({ type: 'asset', id: ref, label: x.name || x.displayName || ref })}</div>`;
  const s = x && x.aiSummary;
  return s && s.text
    ? `<div class="pm-nt-i ai" data-pmf-ai><span class="ssot-av ai" aria-hidden="true">${svg('sparkles', 12)}</span><div class="ssot-n-b"><div class="ssot-n-h"><b>AI 摘要</b><span class="ssot-n-t">${esc(pmfMd(s.at))}</span></div><div class="ssot-n-x">${esc(s.text)}</div></div></div>`
    : `<div class="pmf-ai-off" data-pmf-ai><span class="ssot-chip muted">AI 未接上</span></div>`;
}

/* ------------------------------------------------------------------ */
/* P-12 預覽                                                           */
/* ------------------------------------------------------------------ */
function pmfOpenPreview(p, id) {
  const st = pmfState(p);
  st.prev = id;
  st.ptab = 'preview';
  st.zoom = 100;
  st.rot = 0;
  if (st.src === 'cloud') pmcState(p.id).file = id;
  else st.isel = id;
  render();
}
function pmfClosePreview() {
  S.pmf.prev = '';
  render();
}
async function pmfPreviewLoad(p, fileId) {
  const c = pmcState(p.id);
  c.prev = c.prev || {};
  c.prev[fileId] = { st: 'loading', at: Date.now() };
  try {
    const res = await fetch(PMC_API + '?projectId=' + encodeURIComponent(p.id) + '&fileId=' + encodeURIComponent(fileId) + '&preview=1');
    const body = await res.json().catch(() => ({}));
    c.prev[fileId] = res.status === 403 || res.status === 404 ? { st: 'denied', at: Date.now() } : res.ok ? { st: 'ok', data: body, at: Date.now() } : { st: 'err', err: body.error || '讀不到預覽', at: Date.now() };
  } catch (e) {
    c.prev[fileId] = { st: 'err', err: '連線中斷，請再試一次', at: Date.now() };
  }
  if (active) render();
}
/** 預覽讀取失敗的「重試」：清掉這一筆的快取，下一次畫面會重新換網址。 */
function pmfPreviewRetry(p, f, o) {
  const c = pmcState(p.id);
  const id = (o && o.ref) || f.id;
  if (c.sprev) delete c.sprev[id];
  if (c.prev) delete c.prev[f.id];
  render();
}
async function pmfDownload(p, f) {
  if (!OP_LIVE) return toast('示範檔案沒有實體內容');
  try {
    const out = await pmApi(PMC_API + '?projectId=' + encodeURIComponent(p.id) + '&fileId=' + encodeURIComponent(f.id) + '&download=1');
    if (out.url) window.open(out.url, '_blank', 'noopener');
    else toast('這個檔案只在雲端，請在雲端開啟');
  } catch (e) {
    toast(esc(e && e.message ? e.message : '取得檔案失敗'));
  }
}

/** 預覽內容。data 是伺服器 CloudPreview 的形狀；示範檔用 demo 欄位畫同樣的東西。 */
function pmfPreviewBody(p, f, data) {
  const st = S.pmf;
  const z = st.zoom / 100;
  if (!data || data.source === 'cloud_only') {
    return `<div class="pmf-pv-only" data-pmf-only><span class="ssot-chip muted">只在雲端</span><span>${esc(data && data.kind === 'google' ? 'Google 原生檔沒有 R2 備份' : '還沒備份到 R2')}</span>${
      f.link ? `<a class="btn sm pri" href="${esc(f.link)}" target="_blank" rel="noopener">在雲端開啟</a>` : ''
    }</div>`;
  }
  const kind = data.kind;
  if (kind === 'image') {
    const img = data.url ? `<img src="${esc(data.url)}" alt="${esc(f.name)}" style="transform:scale(${z}) rotate(${st.rot}deg)">` : `<span class="pmf-img-ph" style="transform:scale(${z}) rotate(${st.rot}deg)">${svg('camera', 46)}</span>`;
    return `<div class="pmf-pv-img" data-pmf-pv="image">${img}<span class="pmf-pv-cap">${esc((data.demo && data.demo.meta) || f.original || f.name)}</span></div>`;
  }
  if (kind === 'pdf') {
    if (data.url) return `<iframe class="pmf-pv-pdf" data-pmf-pv="pdf" title="${esc(f.name)}" src="${esc(data.url)}#zoom=${st.zoom}"></iframe>`;
    const d = data.demo || {};
    const pages = d.pages || 1;
    return `<div class="pmf-pv-pdfdemo" data-pmf-pv="pdf"><div class="pmf-pv-thumbs">${Array.from({ length: pages }, (_, i) => `<span class="pmf-pv-t${i === 0 ? ' on' : ''}"><i></i><i></i><i></i></span>`).join('')}</div>
      <div class="pmf-pv-page" style="font-size:${Math.round(13 * z)}px"><h2>${esc(d.title || f.name)}</h2><p class="ssot-dim">${esc(d.sub || '')}</p>${'<span class="pmf-sk"></span><span class="pmf-sk s"></span>'.repeat(4)}
        <div class="pmf-pv-fields">${(d.fields || []).map(([k, v]) => `<div><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join('')}</div></div></div>`;
  }
  if (kind === 'audio' || kind === 'video') return data.url ? `<${kind} class="pmf-pv-media" data-pmf-pv="${kind}" controls src="${esc(data.url)}"></${kind}>` : `<div class="pmf-pv-only">${svg('clock', 16)} 示範錄音沒有實體內容</div>`;
  const body = data.body || (data.demo ? data.demo : null);
  if (body && body.kind === 'table') {
    return `<div class="pmf-pv-sheet" data-pmf-pv="table"><table class="ssot-tbl"><tbody>${(body.rows || [])
      .map((r, i) => `<tr>${r.map(v => `<${i === 0 ? 'th' : 'td'}>${esc(v)}</${i === 0 ? 'th' : 'td'}>`).join('')}</tr>`)
      .join('')}</tbody></table>${body.truncated ? '<div class="ssot-dim pmf-pv-more">只顯示前 200 列</div>' : ''}</div>`;
  }
  if (body && body.kind === 'too_large')
    return `<div class="pmf-pv-only" data-pmf-too-large><span>檔案太大（超過 ${Math.round((body.limitBytes || 20971520) / 1048576)} MB），請下載或在雲端開</span>${pmfBtn('下載', () => pmfDownload(p, f), 'btn sm')}${
      f.link ? `<a class="btn sm" href="${esc(f.link)}" target="_blank" rel="noopener">在雲端開啟</a>` : ''
    }</div>`;
  if (body && body.kind === 'text') return `<div class="pmf-pv-doc" data-pmf-pv="text" style="font-size:${Math.round(13 * z)}px">${esc(body.text || '')}${body.truncated ? '\n\n…（內容太長，以下省略）' : ''}</div>`;
  return `<div class="pmf-pv-only" data-pmf-only><span>這種格式沒辦法在系統裡預覽</span>${pmfBtn('下載', () => pmfDownload(p, f), 'btn sm')}</div>`;
}

function pmfCloudPreviewData(p, c, f) {
  if (!OP_LIVE) {
    if (pmfBackup(f).k !== 'ok') return { st: 'ok', data: { source: 'cloud_only', kind: f.google ? 'google' : 'other' } };
    const d = f.demo || { kind: f.kind === '圖片' ? 'image' : f.kind === 'PDF' ? 'pdf' : f.kind === '試算表' ? 'table' : 'text', text: '（示範檔案沒有內容）', rows: [['（示範檔案沒有內容）']] };
    return { st: 'ok', data: { source: 'r2', kind: d.kind, demo: d, url: null, sha: f.backup.sha } };
  }
  const cache = (c.prev || {})[f.id];
  // 簽名網址 5 分鐘失效：超過 4 分鐘就重拿。
  if (!cache || (cache.st === 'ok' && Date.now() - cache.at > 240000)) {
    pmfPreviewLoad(p, f.id);
    return { st: 'loading' };
  }
  return cache;
}

function pmfPreviewPanel(p, f, opts) {
  const st = S.pmf;
  const o = opts || {};
  const tab = st.ptab || 'preview';
  const seg = pmfSideSeg(
    [
      ['preview', '預覽'],
      ['info', '資訊'],
      ['notes', '備註'],
      ['ai', 'AI']
    ],
    tab,
    k => ((st.ptab = k), render())
  );
  const close = pmfBtn(svg('x', 13), () => pmfClosePreview(), 'pmf-ic pmf-close', 'aria-label="關閉預覽" data-pmf-close');
  let inner = '';
  if (tab === 'preview') {
    const load = o.load();
    if (load.st === 'loading') inner = '<div class="ssot-dim pm-tk-none">讀取中…</div>';
    else if (load.st === 'denied') inner = `<div class="pmf-pv-only" data-pmf-denied>${svg('lock', 14)} 你沒有權限看這筆</div>`;
    else if (load.st === 'err') inner = ssotLoadErr(load.err || '讀不到預覽，請再試一次', () => (o.retry ? o.retry() : pmfPreviewRetry(p, f, o)), 'data-pmf-err');
    else {
      const data = load.data;
      const r2 = data && data.source === 'r2';
      const zoomable = r2 && ['image', 'pdf', 'text', 'office'].includes(data.kind);
      const pages = data.kind === 'pdf' && data.demo && data.demo.pages ? `<span class="mono" data-pmf-page>第 1 / ${data.demo.pages} 頁</span>` : '';
      const ctl = zoomable
        ? `<span class="pmf-pv-ctl">${pages}${data.kind === 'image' ? pmfBtn(svg('rotate', 13), () => ((st.rot = (st.rot + 90) % 360), render()), 'pmf-ic', 'aria-label="旋轉" data-pmf-rot') : ''}${pmfBtn('−', () => ((st.zoom = Math.max(50, st.zoom - 25)), render()), 'pmf-ic', 'aria-label="縮小" data-pmf-zoom-out')}<span class="mono" data-pmf-zoom>${st.zoom}%</span>${pmfBtn('+', () => ((st.zoom = Math.min(300, st.zoom + 25)), render()), 'pmf-ic', 'aria-label="放大" data-pmf-zoom-in')}</span>`
        : '';
      inner = `<div class="pmf-pv-h"><b>${esc(o.fileName)}</b>${r2 ? '<span class="ssot-chip ok" data-pmf-r2>從 R2 讀取</span>' : '<span class="ssot-chip muted">只在雲端</span>'}<span class="pmd-sp"></span>${ctl}</div>${pmfPreviewBody(p, f, data)}`;
    }
  } else if (tab === 'info') inner = o.info();
  else if (tab === 'notes') inner = pmfNotes(p, o.ref, f.name);
  else inner = pmfAi(f, o.ref);
  return `<aside class="ssot-insp pmf-side wide" aria-label="預覽">${seg}${close}<div class="pmf-pv">${inner}</div>
    <div class="pmf-pv-foot">${o.actions}<span class="pmd-sp"></span><span class="ssot-dim">${esc(o.foot)}</span></div></aside>`;
}

/* ------------------------------------------------------------------ */
/* P-13 系統上傳：收件匣＋系統資料夾                                     */
/* ------------------------------------------------------------------ */
/** 「建議放到」：AI 建議優先（asset.aiSuggest），沒有就用規則；回 { folderId, reason, source }。 */
function pmfSuggest(p, a) {
  const folders = pmFolders(p.id).filter(f => f.kind !== 'ROOT' && f.kind !== 'INBOX');
  if (a.aiSuggest && pmFolder(a.aiSuggest.folderId)) return { folderId: a.aiSuggest.folderId, reason: a.aiSuggest.reason || 'AI 建議', source: 'ai' };
  const name = String(a.name || '') + ' ' + String(a.displayName || '');
  const kind = (...ks) => folders.find(f => ks.includes(f.kind));
  if (/報價|合約|契約|回簽|簽約/.test(name)) {
    const f = kind('CONTRACT');
    if (f) return { folderId: f.id, reason: '檔名提到合約或報價', source: 'rule' };
  }
  if (a.kind === 'audio' || /會議|逐字稿|錄音|紀錄/.test(name)) {
    const meetings = folders.filter(f => f.kind === 'MEETING').sort((x, y) => String(y.name).localeCompare(String(x.name)));
    const day = String(a.day || '').replace(/-/g, '');
    const f = meetings.find(m => String(m.name).slice(0, 8) <= day) || meetings[0];
    if (f) return { folderId: f.id, reason: '會議資料 → 上傳日之前最近的一場會議', source: 'rule' };
  }
  const hit = folders
    .map(f => ({ f, w: String(f.name).split(/[\s_［］\[\]()（）>›/]+/).filter(t => t.length >= 2 && !/^\d+$/.test(t) && name.includes(t)) }))
    .filter(x => x.w.length)
    .sort((x, y) => y.w.length - x.w.length)[0];
  if (hit) return { folderId: hit.f.id, reason: '檔名提到「' + hit.w.join('」「') + '」', source: 'rule' };
  const ms = DB.milestones
    .filter(m => m.projectId === p.id && m.state !== 'done' && m.folderId && pmFolder(m.folderId))
    .sort((x, y) => String(x.dueOn || '9999').localeCompare(String(y.dueOn || '9999')))[0];
  if (ms) return { folderId: ms.folderId, reason: '進行中的里程碑「' + ms.title + '」（' + pmfMd(ms.dueOn) + ' 到期）的交付夾', source: 'rule' };
  return null;
}
const pmfTarget = (p, a) => {
  const pick = S.pmf.to[a.id];
  if (pick && pmFolder(pick)) return { folderId: pick, reason: '你選的', source: 'human' };
  return pmfSuggest(p, a);
};
/** 短路徑：里程碑交付 › M03（交付夾名稱裡的 Mnn 當代號）。完整路徑放在 title。 */
const pmfShortPath = f =>
  pmTrail(f)
    .slice(1)
    .map(x => (String(x.name).match(/_(M\d+)_/) || [])[1] || x.name)
    .join(' › ');
const pmfSysName = a => a.displayName || String(a.name || '').replace(/\.[A-Za-z0-9]{1,5}$/, '');
/** 從哪來：聊天附件（哪個頻道）、LINE 媒體、或直接上傳。 */
function pmfSource(a) {
  const m = (DB.chatMessages || []).find(x => x.meta && Array.isArray(x.meta.assets) && x.meta.assets.includes(a.id));
  if (m) {
    const ch = (DB.chatChannels || []).find(c => c.id === m.channelId);
    return { kind: 'chat', label: ch && ch.kind === 'MAIN' ? '主頻道' : (ch && ch.name) || '對話', icon: 'message', msg: m, ch };
  }
  if (a.source === 'line' || a.origin === 'line') return { kind: 'line', label: 'LINE', icon: 'message' };
  return { kind: 'upload', label: '上傳', icon: 'upload' };
}
function pmfGoSource(p, src) {
  if (!src || src.kind !== 'chat') return;
  pmJump('chat', null, '檔案', src.ch ? { channel: src.ch.id } : null);
}
function pmfTargetPop(p, el, ids) {
  const targets = pmMoveTargets(ids, pmFolders(p.id).filter(f => f.kind !== 'ROOT' && f.kind !== 'INBOX'));
  if (!targets.length) return toast('財務資料夾裡的檔只有負責人與帶領人能搬出');
  ssotStatusPop(el, {
    title: ids.length > 1 ? '把 ' + ids.length + ' 個檔案歸檔到' : '歸檔到',
    options: pmFilingOptions(targets).map(([v, label]) => ({ v, label, tone: pmIsClientFolder(pmFolder(v)) ? 'pri' : 'muted' })),
    onPick: v => {
      if (ids.length > 1) return pmfFileMany(p, ids.map(id => [id, v]));
      S.pmf.to[ids[0]] = v;
      render();
    }
  });
}
/** 一批歸檔：客戶看得到的資料夾整批只問一次；每一筆照樣經過伺服器。 */
async function pmfFileMany(p, pairs) {
  const list = pairs.filter(([id, fid]) => astOf(id) && pmFolder(fid));
  if (!list.length) return toast('沒有可以歸檔的建議，請先選資料夾');
  let confirmed = false;
  const client = list.filter(([, fid]) => pmIsClientFolder(pmFolder(fid)));
  if (client.length) {
    confirmed = await pmcConfirm('客戶看得到這裡', `${client.length} 個檔案要歸檔到對客戶共用的資料夾，客戶會看到。確定要繼續？`, '歸檔');
    if (!confirmed) return toast('已取消');
  }
  let ok = 0;
  for (const [id, fid] of list) {
    try {
      await pmFileAsset(id, fid, confirmed);
      ok += 1;
      delete S.pmf.ipick[id];
      delete S.pmf.to[id];
    } catch (e) {
      toast(`<b>${esc((astOf(id) || {}).name || id)}</b>：${esc(e && e.message ? e.message : '歸檔失敗')}`);
    }
  }
  if (!active) return;
  if (S.pmf.isel && list.some(([id]) => id === S.pmf.isel)) S.pmf.isel = '';
  render();
  if (ok) toast(`已歸檔 <b>${ok}</b> 個檔案　<span style="color:var(--text-3)">· 只改位置紀錄，檔案本體沒有移動</span>`);
}

const PMF_IBOX = [
  ['todo', '待整理', (p, a) => pmUnfiled(p.id).includes(a)],
  ['today', '今天上傳', (p, a) => (a.day || pmDay(a.bornAt)) === TODAY],
  ['all', '全部', () => true]
];

function pmfSysCols(p) {
  return [
    {
      k: 'name',
      label: '名稱',
      type: 'html',
      get: a =>
        `<div class="pmf-name">${svg(a.kind === 'image' ? 'camera' : a.kind === 'sheet' ? 'table' : a.kind === 'audio' ? 'clock' : 'file', 15)}<div><b>${esc(pmfSysName(a))}</b><small>原始：${esc(a.name)} · ${esc(astSize(a.bytes))}</small></div></div>`
    },
    {
      k: 'src',
      label: '從哪來',
      type: 'html',
      w: '92px',
      get: a => {
        const s = pmfSource(a);
        return `<span class="ssot-ic pmf-src">${svg(s.icon, 13)}${esc(s.label)}</span>`;
      }
    },
    { k: 'who', label: '上傳', type: 'person', w: '88px', get: a => (a.author ? [a.author] : []) },
    {
      k: 'to',
      label: '建議放到',
      type: 'html',
      w: '170px',
      get: a => {
        const t = pmfTarget(p, a);
        const f = t ? pmFolder(t.folderId) : null;
        const label = f ? pmfShortPath(f) : '選資料夾…';
        return pmfBtn(
          `${t && t.source === 'ai' ? svg('sparkles', 12) : svg('arrowRight', 12)}<span>${esc(label)}</span>`,
          el => pmfTargetPop(p, el, [a.id]),
          'pmf-sug' + (t && t.source === 'ai' ? ' ai' : ''),
          `title="${esc(t ? (f ? pmPathLabel(f) + '\n' : '') + (t.source === 'ai' ? 'AI：' : t.source === 'rule' ? '依規則：' : '') + t.reason : '還沒有建議')}" data-pmf-sug="${esc(a.id)}"`
        );
      }
    },
    {
      k: 'act',
      label: '',
      type: 'html',
      w: '52px',
      get: a => {
        const t = pmfTarget(p, a);
        return pmfBtn('歸檔', () => (t ? pmfFileMany(p, [[a.id, t.folderId]]) : toast('先選一個資料夾')), 'pm-link pmf-file1', `data-pmf-file="${esc(a.id)}"`);
      }
    }
  ];
}

function pmfInboxMain(p, inbox) {
  const st = S.pmf;
  const all = pmAssets(p.id);
  const unfiled = pmUnfiled(p.id);
  const test = (PMF_IBOX.find(x => x[0] === st.ibox) || PMF_IBOX[0])[2];
  const q = (st.iq || '').trim().toLowerCase();
  const rows = all
    .filter(a => test(p, a))
    .filter(a => !q || (a.name + ' ' + pmfSysName(a)).toLowerCase().includes(q))
    .map(a => ({ ...a, key: a.id, title: pmfSysName(a) }));
  const chips = PMF_IBOX.map(([k, label, f]) => ({ label, count: all.filter(a => f(p, a)).length, on: st.ibox === k, onClick: () => ((st.ibox = k), render()) }));
  const can = pmCanLinkTo(p);
  const picked = Object.keys(st.ipick).filter(k => st.ipick[k] && astOf(k));
  const table = ssotTable({
    id: 'pmfInbox',
    label: '收件匣',
    cols: can ? pmfSysCols(p) : pmfSysCols(p).filter(c => c.k !== 'act'),
    rows,
    selected: st.prev || st.isel,
    pick: can
      ? { has: k => !!st.ipick[k], toggle: (k, on) => ((st.ipick[k] = on), render()), all: (keys, on) => ((st.ipick = {}), on && keys.forEach(k => (st.ipick[k] = true)), render()) }
      : null,
    empty: st.ibox === 'todo' ? '收件匣是空的，沒有待整理的檔案' : '沒有符合篩選的檔案',
    onRow: a => {
      st.isel = a.id;
      if (st.prev) st.prev = a.id;
      render();
    }
  });
  const batch = picked.length
    ? `<div class="pmf-batch" data-pmf-ibatch><b>已選 ${picked.length} 個</b><span class="pmd-sp"></span>${pmfBtn(
        '全部照建議歸檔',
        () => pmfFileMany(p, picked.map(id => [id, (pmfTarget(p, astOf(id)) || {}).folderId])),
        'btn sm pri',
        'data-pmf-fileall'
      )}${pmfBtn('選資料夾…', el => pmfTargetPop(p, el, picked), 'btn sm', 'data-pmf-pickfolder')}</div>`
    : '';
  const others = pmFolders(p.id)
    .filter(f => f.kind !== 'ROOT' && f.kind !== 'INBOX')
    .map(f => {
      const files = pmAssetsIn(f.id);
      const vis = PM_VIS[f.visibility] || PM_VIS.INTERNAL_ONLY;
      return { key: f.id, f, title: f.name, path: pmPathLabel(f).replace(/ \/ /g, ' › '), vis, n: files.length, bytes: files.reduce((s, a) => s + (a.bytes || 0), 0) };
    });
  const folderTable = ssotTable({
    id: 'pmfSysFolders',
    label: '系統上傳的其他資料夾',
    cols: [
      { k: 'path', label: '資料夾', type: 'html', get: x => `<span class="pmf-name">${svg('folder', 15)}<b>${esc(x.path)}</b></span>` },
      { k: 'vis', label: '可見性', type: 'html', w: '150px', get: x => `<span class="pm-chip ${x.vis.tone}">${esc(x.vis.label)}</span>` },
      { k: 'n', label: '檔數', type: 'html', w: '60px', get: x => `<span class="mono">${x.n}</span>` },
      { k: 'size', label: '大小', type: 'html', w: '84px', get: x => `<span class="mono">${x.n ? esc(astSize(x.bytes)) : '—'}</span>` }
    ],
    rows: others,
    keyNav: false,
    empty: '還沒有其他資料夾',
    onRow: x => pmfPickSys(p, x.f.id)
  });
  const head = `<div class="om-head pmf-head"><div><h3 class="om-title">收件匣${unfiled.length ? `<span class="ssot-chip warn pmf-cnt">${unfiled.length} 個待整理</span>` : ''}</h3>
      <div class="ssot-cap pmf-sub">系統上傳（R2）· 聊天附件、LINE 媒體、拍照上傳先落在這裡，整理後搬進專案資料夾</div></div>
      <span class="pm-mt-acts">${can ? pmfBtn(`${svg('upload', 13)} 上傳`, () => pmUploadPick(inbox.id), 'btn pri') : ''}</span></div>`;
  return `${head}${ssotFilters({ id: 'pmfInbox', chips, search: { value: st.iq, placeholder: '找檔案', onInput: v => ((st.iq = v), render()) } })}${table}${batch}
    <div class="pmf-sec"><b>系統上傳的其他資料夾</b></div>${folderTable}
    <div class="pm-up" id="pmUpState" role="status" aria-live="polite" hidden></div>`;
}

/** 收件匣以外的系統資料夾（含根）：子資料夾＋檔案一張表；資料夾的編輯、搬移、刪除在右側。 */
function pmfSysFolderMain(p, f) {
  const st = S.pmf;
  const vis = PM_VIS[f.visibility] || PM_VIS.INTERNAL_ONLY;
  const kids = pmChildren(f.id).map(k => ({ key: 'd:' + k.id, isFolder: true, f: k, title: k.name }));
  const files = pmAssetsIn(f.id).map(a => ({ key: a.id, a, title: pmfSysName(a) }));
  const table = ssotTable({
    id: 'pmfSys',
    label: f.name + ' 的內容',
    cols: [
      {
        k: 'name',
        label: '名稱',
        type: 'html',
        get: x => (x.isFolder ? `<div class="pmf-name">${svg(pmIsFinanceFolder(x.f) ? 'lock' : 'folder', 15)}<div><b>${esc(x.f.name)}</b><small>${esc(pmfCountText(pmfSysLocked(p, x.f), pmAssetsIn(x.f.id).length, '資料夾 · '))}</small></div></div>` : `<div class="pmf-name">${svg('file', 15)}<div><b>${esc(pmfSysName(x.a))}</b><small>${esc(x.a.name)}</small></div></div>`)
      },
      { k: 'kind', label: '類型', type: 'html', w: '80px', get: x => esc(x.isFolder ? PM_KIND[x.f.kind] || '資料夾' : AST_LABELS[x.a.kind] || x.a.kind || '—') },
      { k: 'size', label: '大小', type: 'html', w: '80px', get: x => `<span class="mono">${x.isFolder ? '—' : esc(astSize(x.a.bytes))}</span>` },
      { k: 'who', label: '上傳', type: 'html', w: '80px', get: x => (x.isFolder ? '<span class="ssot-dim">—</span>' : esc(pmWho(x.a.author))) },
      { k: 'day', label: '日期', type: 'html', w: '64px', get: x => `<span class="mono">${x.isFolder ? '—' : esc(pmfMd(x.a.day || x.a.bornAt))}</span>` }
    ],
    rows: [...kids, ...files],
    selected: st.prev || st.isel,
    // 26k（Owner #86）：財務類資料夾對「檢視」成員是空的——說清楚是權限，不是真的沒有檔
    empty: pmIsFinanceFolder(f) && !pmSeesFinance(p) ? '財務文件限參與者查看' : '這個資料夾還沒有檔案',
    onRow: x => {
      if (x.isFolder) return pmfPickSys(p, x.f.id);
      st.isel = x.a.id;
      if (st.prev) st.prev = x.a.id;
      render();
    }
  });
  const head = `<div class="om-head pmf-head"><div><h3 class="om-title">${esc(f.kind === 'ROOT' ? '系統上傳' : f.name)}<span class="pm-chip ${vis.tone} pmf-cnt">${esc(vis.label)}</span>${pmIsFinanceFolder(f) ? `<span class="pm-chip pmf-fin" data-pmf-fin-chip title="報價、合約、預算等財務文件：只給參與者（編輯以上）與負責人">${svg('lock', 11)} 限參與者</span>` : ''}</h3>
      <div class="ssot-cap pmf-sub">系統上傳（R2）· ${esc(PM_KIND[f.kind] || '資料夾')} · ${esc(pmfCountText(pmfSysLocked(p, f), files.length))}</div></div>
      <span class="pm-mt-acts">${pmCanLinkTo(p) ? pmfBtn('新增資料夾', () => formPmFolder(f.id), 'btn', 'data-pmf-sys-newfolder') + pmfBtn(`${svg('upload', 13)} 上傳`, () => pmUploadPick(f.id), 'btn pri', 'data-pmf-sys-up') : ''}</span></div>`;
  const notes = pmNoIndex(f) ? `<p class="pm-hint crit">${svg('lock', 12)}<span>這裡的檔案不建立全文索引</span></p>` : '';
  return head + notes + table + '<div class="pm-up" id="pmUpState" role="status" aria-live="polite" hidden></div>';
}

function pmfSysFilePanel(p, a) {
  const st = S.pmf;
  const here = pmFolder(a.folderId);
  const src = pmfSource(a);
  const unfiled = pmUnfiled(p.id).includes(a);
  return `${pmfThumb(p, { kind: a.kind === 'image' ? '圖片' : a.kind === 'pdf' ? 'PDF' : '文件', id: a.id }, (AST_LABELS[a.kind] || '檔案') + ' · 點一下預覽')}
    <h4 class="pmf-h4">${esc(pmfSysName(a))}</h4>
    <dl class="ssot-kv pmf-kv">
      ${pmfKv('原始檔名', esc(a.name))}
      ${pmfKv('上傳', esc(pmWho(a.author) + ' · ' + pmfMd(a.day || a.bornAt) + ' ' + pmClock(a.bornAt)))}
      ${pmfKv('來源', src.kind === 'chat' ? pmfBtn(esc(src.label + '訊息') + ' ' + svg('chevronRight', 11), () => pmfGoSource(p, src), 'pm-link', 'data-pmf-src') : esc(src.label))}
      ${pmfKv('參考碼', `<span class="mono">${esc(a.id)}</span>`)}
      ${pmfKv('全文索引', here && pmNoIndex(here) ? '不建立（最高敏感）' : '可建立')}
      ${unfiled ? '' : pmfKv('位置', esc(here ? pmPathLabel(here) : '—'))}
    </dl>
    ${pmfSysFiling(p, a)}
    <div class="pm-tk-acts">${pmfBtn(`${svg('download', 12)} 下載`, () => pmAssetOpen(a.id))}${pmfBtn(`${svg('copy', 12)} 複製參考碼`, () => pmAssetCopy(a.id))}</div>
    <div class="ssot-dim pmf-foot">只改位置紀錄：檔案本體不複製、不改名</div>`;
}
/** 歸檔到：建議（AI 或規則，hover 看理由）可點改；按鈕歸檔這一個。看得到但不能整理的人沒有這一段。 */
function pmfSysFiling(p, a) {
  const t0 = pmfTarget(p, a);
  // 26k（Owner #94）：不能搬出財務夾的人，不給非財務夾的建議
  const t = t0 && !pmCanMoveOut(a) && !pmIsFinanceFolder(pmFolder(t0.folderId)) ? null : t0;
  const tf = t ? pmFolder(t.folderId) : null;
  const unfiled = pmUnfiled(p.id).includes(a);
  const can = pmCanLinkTo(p);
  if (!can) return '';
  // 26k（Owner #94）：不能搬出財務夾、也沒有別的財務夾可去：不給整理這一段
  if (!pmMoveTargets([a.id], pmFolders(p.id).filter(f => f.kind !== 'ROOT' && f.kind !== 'INBOX' && f.id !== a.folderId)).length) return '';
  const sug = `<button type="button" class="pmf-to${t && t.source === 'ai' ? ' ai' : ''}" data-pmf-to ${can ? bind('click', (event, element) => pmfTargetPop(p, element, [a.id])) : 'disabled'} title="${esc(t ? t.reason : '')}">${
    t && t.source === 'ai' ? svg('sparkles', 13) : svg('folder', 13)
  }<span>${esc(tf ? pmfShortPath(tf) : '選資料夾…')}${t && t.source === 'ai' ? '（AI 建議）' : t && t.source === 'rule' ? '（建議）' : ''}</span></button>`;
  return `<div class="pmf-sec"><b>${unfiled ? '歸檔到' : '整理到別的資料夾'}</b></div>${sug}
    <div class="pm-tk-acts">${pmfBtn(unfiled ? '歸檔這一個' : '搬到這裡', () => (t ? pmfFileMany(p, [[a.id, t.folderId]]) : toast('先選一個資料夾')), 'btn sm pri', 'data-pmf-file-one')}</div>`;
}
function pmfSysFolderPanel(p, f) {
  const vis = PM_VIS[f.visibility] || PM_VIS.INTERNAL_ONLY;
  const can = pmCanLinkTo(p);
  return `<div class="pmf-thumb flat">${svg('folder', 30)}<span class="pmf-thumb-l">${esc(PM_KIND[f.kind] || '資料夾')} · ${esc(pmfCountText(pmfSysLocked(p, f), pmAssetsIn(f.id).length))}</span></div>
    <h4 class="pmf-h4">${esc(f.name)}</h4>
    <dl class="ssot-kv pmf-kv">
      ${pmfKv('位置', esc(pmPathLabel(f)))}
      ${pmfKv('可見性', `<span class="pm-chip ${vis.tone}">${esc(vis.label)}</span>`)}
      ${pmfKv('財務文件', pmIsFinanceFolder(f) ? `<span class="pm-chip" data-pmf-fin-kv>${svg('lock', 10)} 限參與者</span>` : '否')}
      ${pmfKv('子資料夾', String(pmChildren(f.id).length))}
    </dl>
    ${can && !f.isSystem ? `<div class="pm-tk-acts">${pmfBtn('編輯', () => formPmFolderEdit(f.id), 'btn sm', 'data-pmf-fedit')}${pmfBtn('搬移', () => formPmFolderMove(f.id), 'btn sm')}${pmfBtn('刪除', () => pmFolderDelete(f.id), 'btn sm', 'data-pmf-fdel')}</div>` : ''}
    <div class="ssot-dim pmf-foot">${f.isSystem ? '系統資料夾不能改名、搬移或刪除' : '子資料夾的可見性不能比上一層寬'}</div>`;
}

/**
 * 換短命網址走哪一條（第 26 輪 V28）：掛在專案上的檔走專案硬碟（伺服器先查這一列屬於這個專案）；
 * 不掛專案的公司層級檔走共用上傳端點（伺服器照 canSeatReadAsset＋專案範圍查這一列看不看得到）。
 * 兩條都由伺服器判斷權限，這裡只是選對路徑，不放寬任何一條。
 */
function pmfAssetUrlApi(a) {
  if (a && a.projectId) return '/api/company/operating/drive/uploads?projectId=' + encodeURIComponent(a.projectId) + '&key=' + encodeURIComponent(a.objectKey);
  return '/api/company/operating/uploads?key=' + encodeURIComponent(a.objectKey);
}
/** 系統上傳檔的預覽：圖片／PDF／錄音用既有的下載網址（伺服器查權限）；其他格式下載看。 */
function pmfSysPreviewData(p, a) {
  if (!OP_LIVE || !a.objectKey) {
    const kind = a.kind === 'image' ? 'image' : a.kind === 'pdf' ? 'pdf' : a.kind === 'audio' ? 'audio' : a.kind === 'sheet' ? 'table' : 'text';
    return { st: 'ok', data: { source: 'r2', kind, url: null, demo: { kind, text: '（示範檔案沒有內容）', rows: [['（示範檔案沒有內容）']], title: pmfSysName(a), meta: a.name + ' · ' + astSize(a.bytes) } } };
  }
  const c = pmcState(p.id);
  c.sprev = c.sprev || {};
  const cache = c.sprev[a.id];
  if (cache && !(cache.st === 'ok' && Date.now() - cache.at > 240000)) return cache;
  c.sprev[a.id] = { st: 'loading', at: Date.now() };
  (async () => {
    try {
      const out = await pmApi(pmfAssetUrlApi(a));
      const kind = a.kind === 'image' ? 'image' : a.kind === 'pdf' ? 'pdf' : a.kind === 'audio' ? 'audio' : a.kind === 'video' ? 'video' : 'other';
      c.sprev[a.id] = { st: 'ok', at: Date.now(), data: { source: 'r2', kind, url: kind === 'other' ? null : out.downloadUrl, body: { kind: 'unsupported' } } };
    } catch (e) {
      // 權限不足照舊顯示「沒有權限」；其他失敗（伺服器、連線、逾時）一行一般說法＋重試（第 26 輪 26b）
      c.sprev[a.id] = { st: /403|404|權限|找不到/.test(String(e && e.message)) ? 'denied' : 'err', err: /連線|沒有回應/.test(String(e && e.message)) ? e.message : '讀不到預覽，請再試一次', at: Date.now() };
    }
    if (active) render();
  })();
  return c.sprev[a.id];
}

/* ------------------------------------------------------------------ */
/* 分頁                                                                */
/* ------------------------------------------------------------------ */
PMV.drive = function (p) {
  if (!p) return '';
  const st = pmfState(p);
  if (!pmIsMember(p)) return pmEmpty('這個專案的檔案只給參與這個專案的人看。');
  let main = '';
  let side = '';
  if (st.src === 'system') {
    const top = pmRoot(p.id);
    if (!top) {
      // 第 26f 輪：啟用（之後由 pm-rest 換成「到開始設定」）只畫給負責人與帶領人；其他人只看到說明，不畫按不動的按鈕。
      const lead = isOwner() || p.owner === DB.me;
      main = pmEmpty(
        lead ? '這個專案還沒有專案硬碟。啟用之後會有一個收件匣（分散上傳先落這裡）與一棵可以自己整理的資料夾樹。' : '這個專案還沒有專案硬碟，由專案帶領人啟用。',
        lead ? `<button class="btn pri" onclick="pmDriveEnable('full')">${svg('plus')} 啟用並建立預設資料夾</button><button class="btn" onclick="pmDriveEnable('min')">只建立收件匣</button>` : ''
      );
      return `<div class="ssot-split pmf"><div class="ssot-main">${main}</div></div>`;
    }
    const f = pmFolder(st.sys) && pmFolder(st.sys).projectId === p.id ? pmFolder(st.sys) : pmInbox(p.id) || top;
    main = f.kind === 'INBOX' ? pmfInboxMain(p, f) : pmfSysFolderMain(p, f);
    const a = st.prev ? astOf(st.prev) : st.isel ? astOf(st.isel) : null;
    if (st.prev && a) {
      const here = pmFolder(a.folderId);
      side = pmfPreviewPanel(p, a, {
        load: () => pmfSysPreviewData(p, a),
        ref: a.id,
        fileName: a.name,
        info: () => `<dl class="ssot-kv pmf-kv">${pmfKv('參考碼', `<span class="mono">${esc(a.id)}</span>`)}${pmfKv('類型', esc(AST_LABELS[a.kind] || a.kind || '—'))}${pmfKv('大小', esc(astSize(a.bytes)))}${pmfKv('上傳者', esc(pmWho(a.author)))}${pmfKv(
          '上傳時間',
          esc((a.day || pmDay(a.bornAt)) + ' ' + pmClock(a.bornAt))
        )}${pmfKv('位置', esc(here ? pmPathLabel(here) : '—'))}${pmfKv('全文索引', here && pmNoIndex(here) ? '不建立（最高敏感）' : '可建立')}</dl>${pmfSysFiling(p, a)}<div class="ssot-dim pmf-foot">只改位置紀錄：檔案本體不複製、不改名</div>`,
        actions: `${pmfBtn('下載', () => pmAssetOpen(a.id), 'btn sm pri')}${pmfBtn('複製參考碼', () => pmAssetCopy(a.id))}`,
        foot: '原始檔名 ' + a.name
      });
    } else {
      const tab = st.side === 'notes' || st.side === 'ai' ? st.side : 'file';
      const seg = pmfSideSeg([['file', '檔案'], ['notes', '備註'], ['ai', 'AI']], tab, k => ((st.side = k), render()));
      const body = a ? (tab === 'file' ? pmfSysFilePanel(p, a) : tab === 'notes' ? pmfNotes(p, a.id, a.name) : pmfAi(a, a.id)) : tab === 'file' ? pmfSysFolderPanel(p, f) : '<div class="ssot-dim pm-tk-none">先選一個檔案</div>';
      side = `<aside class="ssot-insp pmf-side" aria-label="檔案資訊">${seg}${body}</aside>`;
    }
    return `<div class="ssot-split open pmf${st.prev ? ' pmf-prev' : ''}"><div class="ssot-main">${main}</div>${side}</div>`;
  }
  // 雲端資料夾
  const c = pmfCloud(p);
  if (!c.data) {
    const msg =
      c.st === 'err'
        ? `${esc(c.err)}　${pmfBtn(`${svg('refresh', 12)} 再試一次`, () => pmcLoad(p.id))}`
        : c.st === 'loading'
          ? '讀取雲端資料夾…'
          : OP_LIVE
            ? '這個專案還沒有對應的雲端資料夾。'
            : '示範站只有第一個專案有示範雲端資料夾。';
    return `<div class="ssot-split pmf"><div class="ssot-main"><p class="pmc-empty" data-pmf-empty>${msg}</p></div></div>`;
  }
  if (!c.data.roots.length) return `<div class="ssot-split pmf"><div class="ssot-main"><p class="pmc-empty" data-pmf-empty>這個專案還沒有對應的雲端資料夾。</p></div></div>`;
  const cur = pmcFolder(c, c.folder) || pmcFolder(c, c.data.roots[0]);
  c.folder = cur.id;
  main = pmfCloudMain(p, c, cur);
  const f = c.file ? c.data.files.find(x => x.id === c.file) : null;
  if (st.prev && f) {
    const lv = PMC_LEVEL[f.sensitivity] || PMC_LEVEL.general;
    const b = pmfBackup(f);
    side = pmfPreviewPanel(p, f, {
      load: () => pmfCloudPreviewData(p, c, f),
      ref: f.ref,
      fileName: f.name + (f.original && /\.[A-Za-z0-9]{1,5}$/.test(f.original) ? f.original.match(/\.[A-Za-z0-9]{1,5}$/)[0] : ''),
      info: () => `<dl class="ssot-kv pmf-kv">${pmfKv('系統編號', `<span class="mono">${esc(f.ref || '—')}</span>`)}${pmfKv('類型', esc(f.kind))}${pmfKv('大小', f.backup && f.backup.size ? esc(astSize(f.backup.size)) : '—')}${pmfKv('擁有者', esc(f.owner))}${pmfKv(
        '修改',
        esc(pmfMd(f.modifiedAt))
      )}${pmfKv('位置', esc(pmcPath(c, f.folderId)))}${pmfKv('R2 備份', b.k === 'ok' ? esc('第 ' + (f.backup.version || 1) + ' 版 · ' + pmfMd(f.backup.at) + (f.backup.sha ? ' · sha ' + f.backup.sha : '')) : esc(b.label))}</dl>`,
      actions: `${f.link ? `<a class="btn sm pri" href="${esc(f.link)}" target="_blank" rel="noopener">在雲端開啟</a>` : pmfBtn('在雲端開啟', () => toast('示範檔案沒有雲端連結'), 'btn sm pri')}${b.k === 'ok' ? pmfBtn('下載', () => pmfDownload(p, f)) : ''}${pmfBtn('複製參考碼', () =>
        navigator.clipboard ? navigator.clipboard.writeText(f.ref || '').then(() => toast('已複製參考碼 <b>' + esc(f.ref || '') + '</b>'), () => toast('無法複製')) : null
      )}`,
      foot: (f.original ? '原始檔名 ' + f.original + ' · ' : '') + lv[0]
    });
  } else {
    const tab = st.side === 'notes' || st.side === 'ai' ? st.side : 'file';
    const seg = pmfSideSeg([['file', '檔案'], ['notes', '備註'], ['ai', 'AI']], tab, k => ((st.side = k), render()));
    const body = tab === 'file' ? (f ? pmfCloudFilePanel(p, c, f) : pmfCloudFolderPanel(p, c, cur)) : f ? (tab === 'notes' ? pmfNotes(p, f.ref, f.name) : pmfAi(f, f.ref)) : '<div class="ssot-dim pm-tk-none">先選一個檔案</div>';
    side = `<aside class="ssot-insp pmf-side" aria-label="檔案資訊">${seg}${body}</aside>`;
  }
  return `<div class="ssot-split open pmf${st.prev ? ' pmf-prev' : ''}"><div class="ssot-main">${main}</div>${side}</div>`;
};

/* 分頁數字：檔案＝收件匣待整理（照舊）。 */

/* ------------------------------------------------------------------ */
/* 示範資料：讓 after 圖上的內容在示範站看得到（只在示範站）             */
/* ------------------------------------------------------------------ */
function pmfSeedDemo() {
  if (OP_LIVE || !DB.projects.length) return;
  const a = DB.projects[0];
  if (!a || DB.folders.some(f => f.id === 'FLD-A-m03')) return;
  const root = DB.folders.find(f => f.id === 'FLD-A-ms');
  if (!root) return;
  DB.folders.push({ id: 'FLD-A-m03', projectId: a.id, parentId: 'FLD-A-ms', kind: 'MILESTONE', name: '20260928_M03_內部驗收', visibility: 'INTERNAL_ONLY', sortOrder: 30, isSystem: false, space: 'team', author: 'yz', note: '', createdAt: Date.parse('2026-09-06T09:30:00') });
  const m3 = DB.milestones.find(m => m.id === 'MS-A-3');
  if (m3 && !m3.folderId) m3.folderId = 'FLD-A-m03';
  // 收件匣兩個檔案：AI 名稱（displayName）＋原始檔名；組織圖是主頻道的附件。
  const set = (id, patch) => Object.assign(DB.assets.find(x => x.id === id) || {}, patch);
  set('AST-DEMO-1', { displayName: '客戶組織圖' });
  set('AST-DEMO-2', { displayName: '導入後問卷回收' });

  // P-07：營運來的任務（已掛專案、逾期）、還沒掛到專案但看得出屬於這裡的日誌議題與營運活動。
  const stamp = d => Date.parse(d + ':00');
  DB.occasions = DB.occasions || [];
  if (!DB.occasions.some(o => o.id === 'OC-PM-3'))
    DB.occasions.push(
      { id: 'OC-PM-3', title: '追客戶簽回驗收單', cat: '跟進', onDate: '2026-09-10', endOn: '2026-09-10', at: '', place: '', actorIds: ['lily'], guests: '', projectId: a.id, star: false, prep: [], media: [], derivedFrom: '', remind: '', author: 'lily', folderId: '', recap: '', cautions: '', createdAt: stamp('2026-09-08T10:00') },
      { id: 'OC-PM-4', title: '柏翰尾款發票', cat: '帳務', onDate: '2026-09-30', endOn: '2026-09-30', at: '', place: '', actorIds: ['yz'], guests: '', client: a.client || '', projectId: '', star: false, prep: [], media: [], derivedFrom: '', remind: '前 3 日', author: 'yz', folderId: '', recap: '', cautions: '', createdAt: stamp('2026-09-08T10:00') }
    );
  DB.docObjects = DB.docObjects || [];
  // 只在示範資料本來沒有議題物件時放（別的檢查夾具自己帶議題時不多塞一筆）。
  if (typeof agIs === 'function' && !DB.docObjects.some(d => d.type === 'agenda'))
    DB.docObjects.push({
      id: 'AG-PM-SUG', type: 'agenda', title: '整理柏翰成效報告與驗收資料', titleAuto: false, author: 'lily', day: '2026-09-12', space: 'team',
      secs: [{ title: '內文', blocks: [{ id: 'b1', t: 'p', text: '驗收前把成效數據和簽收單整理成一份。' }] }, { title: '結論', blocks: [] }],
      agenda: { due: '2026-09-18', bornDay: '2026-09-12', carried: [], doneAt: 0, watcher: '', msgs: [], files: [], fileIds: [], issueId: '', owner: 'lily' }
    });

  // P-18：人寫的（含釘選）、AI 備註（已採用一則、待確認一則）、狀態紀錄；P-12 對檔案的留言。
  DB.objectComments = DB.objectComments || [];
  if (!DB.objectComments.some(n => n.parent === a.id)) {
    const aiAdopted = { parent: a.id, w: 'ai', x: '問卷回收 21/28；Lily 日誌說週一再催。驗收報告的帳號數要用 9/10 新版組織圖。', ts: '08:00:00', day: '2026-09-12', aiNote: true, source: { kind: 'journal', ref: 'lily', day: '2026-09-11', line: 2 } };
    // 陣列順序＝時間先後；總表「最新備註」取最後一則（照 after：AI 已採用那一則）。
    DB.objectComments.push(
      { parent: a.id, w: 'lily', x: '客戶章蓋在第 2 頁，正本 9/15 寄回。', ts: '10:30:00', day: '2026-09-06', refs: [{ ty: 'asset', rid: 'AST-0912-118' }] },
      { parent: a.id, w: 'lily', x: '陳經理週五不開會，資訊窗口只用書面聯絡。', ts: '11:05:00', day: '2026-09-08' },
      { parent: a.id, w: 'ai', x: '「追客戶簽回驗收單」已逾期 2 天，建議改期限到 9/15 或通知 Owner。', ts: '07:50:00', day: '2026-09-12', aiNote: true, source: { kind: 'journal', ref: 'lily', day: '2026-09-12', line: 1 } },
      { parent: a.id, w: 'yz', x: '驗收單簽回就轉結案，尾款跟著開發票。', ts: '09:20:00', day: '2026-09-12', pin: true },
      { parent: a.id, w: 'yz', x: '採用 AI 備註：' + aiAdopted.x, ts: '09:00:00', day: '2026-09-12', aiRef: ssotNoteId(aiAdopted), verdict: 'applied' },
      aiAdopted
    );
  }
  const main = (DB.chatChannels || []).find(c => c.projectId === a.id && c.kind === 'MAIN');
  if (main && !DB.chatMessages.some(m => m.id === 'MSG-A-ST1'))
    DB.chatMessages.push({ id: 'MSG-A-ST1', channelId: main.id, w: 'yz', origin: 'SYSTEM', type: 'status', text: '專案「' + a.t + '」 進行中 → 驗收中　全員導入完成', at: stamp('2026-09-06T18:00'), mentions: [], meta: { kind: '專案', name: a.t, from: '進行中', to: '驗收中', reason: '全員導入完成', ref: a.id } });
}
pmfSeedDemo();
