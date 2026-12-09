/* ==================================================================
   金流 › 洞察後半＋確認層後半（新版介面第 34 輪 · docx F-23、F-24、F-25、F-26、P-19）
   RES-048 ART-4／ART-5；PLN-077 Owner #2、#3、#9、#10、#25、#31；preflight 第 34 輪 B1～B7

   F-23 現金與燈號：兩顆燈（各寫計算式，hover 看）、帳戶表（名稱＋末四碼，期初／期初日就地改）、
        每月支出估值就地改、未來 3／6／12 個月推演（已開票未收／合約未開票／加權可能案三層，紅虛線＝每月支出，
        逾期不放進任何一個月）、右側「門檻｜說明」（門檻就地改，只有負責人）。
        門檻與支出估值存在 OperatingCashAssumption（組織／工作區層級、只有負責人能改；伺服器再驗範圍）。
   F-24 對外報告與信用檔案：報告表（銀行版／政府版、期間、來源快照缺哪個月、狀態）、信用檔案五類（該更新了標琥珀、
        列尾上傳、更多選單從既有檔案加入）、右側「預覽｜紀錄」不開新分頁；「核准並匯出 PDF」＝負責人人工核准
        （伺服器擋：缺快照不能核准、核准後鎖住當下快照版本、已核准不能改）；PDF 只在這台瀏覽器打開列印／下載，不寄出。
   F-25 確認文件：一張表（每一版一列：待確認／已確認／修改中／退回修改／已取代／已作廢）、一份文件的生命、
        右側「逐欄確認｜版本」（文件值 vs 系統試算、讀法；AI 讀的欄 hover 看頁碼與原文）、確認 N 欄、退回修改（寫原因）、
        作廢（寫原因）；同一對象同一期間只有一份已確認（伺服器把另一份標「被新版取代」）。
   F-26 成員的金流：我的報帳一張表（在途／已付款／草稿、四顆點、現在在等）＋我的薪資試算一列
        （專案獎金沒有確認的獎金單時標「試算（獎金單待確認）」）。帳務、對帳、月結、確認動作一個入口都沒有。
   P-19 專案財務（負責人）：確認層｜瀑布圖｜交易（唯讀）；右側「確認文件｜備註｜AI」，選一份逐欄確認。
        成員的專案財務仍是 P-20-b（pm-talk，A 線），這裡只接負責人。

   寫入一律走 commit() → 命令管線；伺服器守門在 operating-commands.service.ts（applyCashAccount、
   applyCashAssumption、applyPeriod→guardReports、applyArtifactRow、applyConfirmedFact）。
   ================================================================== */

S.fcf = Object.assign({
  cView: 'chart', cSide: 'th',
  rView: 'reports', rSel: '', rSide: 'pre', rBusy: '',
  dView: 'table', dSel: '', dSide: 'cf',
  pView: 'layer', pF: 'all', pSide: 'docs', pDoc: '',
  ret: ''
}, S.fcf || {});
if (!S.ccHorizon) S.ccHorizon = 6;

/* 示範站：信用檔案室四類各一份（after 圖 F-24 的狀態；銀行對帳單超過 40 天＝該更新了）。資料庫模式一個字都不注入（ARC-042 §8）。 */
if (demoInjectAllowed()) {
  if (!Array.isArray(DB.assets)) DB.assets = [];
  [['AST-CR-1', '公司登記表、章程.pdf', '2026-03-12', 'company'], ['AST-CR-2', '401 表（5–6 月）.pdf', '2026-07-14', 'tax'], ['AST-CR-3', '7 月對帳單.pdf', '2026-08-02', 'bank'], ['AST-CR-4', '柏翰、landoffice 合約.pdf', '2026-08-01', 'contract']].forEach(([id, name, day, credit]) => {
    if (!DB.assets.some(a => a.id === id)) DB.assets.push({ id, assetId: '', name, status: 'ready', day, bornAt: Date.parse(day + 'T02:00:00Z'), credit });
  });
}

const fcfName = k => String(person(k) || '').replace(/<[^>]+>/g, '') || String(k || '');
const fcfMd = iso => (iso ? Number(String(iso).slice(5, 7)) + '/' + String(iso).slice(8, 10) : '');
const fcfDay = d => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(5, 10).replace('-', '–') : '');
/** 完整帳號的樣子：與伺服器 CASH_ACCOUNT_FULL_NUMBER 同一條（先 NFKC，任何數字系統連續 5 個以上、每處最多夾 3 個分隔）。 */
const FCF_ACCOUNT_FULL_NUMBER = /\p{Nd}(?:[^\p{L}\p{Nd}]{0,3}\p{Nd}){4,}/u;
/** 判定前的整理：與伺服器 accountDigitsView 同一條（NFKC → 刪 \p{Cf} 零寬字元 → 中文數字換阿拉伯數字；第 43 輪）。 */
const FCF_CN_DIGITS = { '〇': '0', '零': '0', '一': '1', '壹': '1', '二': '2', '貳': '2', '贰': '2', '三': '3', '參': '3', '叁': '3', '四': '4', '肆': '4', '五': '5', '伍': '5', '六': '6', '陸': '6', '陆': '6', '七': '7', '柒': '7', '八': '8', '捌': '8', '九': '9', '玖': '9' };
const FCF_CN_DIGIT_RE = new RegExp('[' + Object.keys(FCF_CN_DIGITS).join('') + ']', 'gu');
function fcfAccountDigits(name) { return String(name || '').normalize('NFKC').replace(/\p{Cf}/gu, '').replace(FCF_CN_DIGIT_RE, ch => FCF_CN_DIGITS[ch] || ch); }
function fcfFullAccount(name) { return FCF_ACCOUNT_FULL_NUMBER.test(fcfAccountDigits(name)); }
/** 完整帳號不出現在畫面：符合上面那條的整段只留末四碼（伺服器也拒收完整帳號）。 */
function fcfMask(name) {
  const s = fcfAccountDigits(name);
  return s.replace(new RegExp(FCF_ACCOUNT_FULL_NUMBER.source, 'gu'), m => '****' + m.replace(/\P{Nd}/gu, '').slice(-4));
}
function fcfSeg(key, opts, label) {
  return `<span class="ssot-seg fb-seg fl-seg" role="tablist" aria-label="${esc(label)}">${opts.map(([k, nm]) => `<button type="button" role="tab" data-fcf-seg="${esc(key)}:${esc(String(k))}" aria-selected="${S.fcf[key] === k}" class="${S.fcf[key] === k ? 'on' : ''}" ${bind('click', () => { S.fcf[key] = k; flTipClose(); render(); })}>${nm}</button>`).join('')}</span>`;
}
const fcfPage = (id, main, side) => (flTipClose(), `<div class="ssot-split${side ? ' open' : ''} fb-page fl-page fcf-page" data-fcf-page="${id}"><div class="ssot-main">${main}</div>${side || ''}</div>`);
const fcfHead = (cap, title, acts) => `<div class="om-head"><div><div class="ssot-cap">${cap}</div><h3 class="om-title">${title}</h3></div>${acts ? `<div class="fb-acts">${acts}</div>` : ''}</div>`;
const fcfSide = (label, id, inner) => `<aside class="ssot-insp fb-insp fl-insp fcf-insp" aria-label="${esc(label)}" data-fcf-side="${esc(id)}">${inner}</aside>`;

/* ==================================================================
   導覽：洞察多兩個節點（現金與燈號、確認文件）；只有負責人
   分頁索引往後加（訊號、指令面板、其他模組還在用既有索引）。
   ================================================================== */
CF_TABS.push(['cash', '現金與燈號'], ['docs', '確認文件']);
CF_FACES.push({ id: 'insight2', nm: '洞察', sub: '每月 · 決策', from: CF_TABS.length - 2, len: 2 });
if (cfWb) cfWb.tabs = CF_TABS.map(t => t[1]);
{
  const g = CF_NAV.find(x => x.id === 'insight');
  if (g) {
    const at = g.items.findIndex(x => x.k === 'report');
    g.items.splice(at < 0 ? g.items.length : at, 0, { k: 'cash', label: '現金與燈號', owner: true });
    g.items.push({ k: 'docs', label: '確認文件', owner: true, n: () => (isOwner() ? (DB.artifacts || []).filter(a => a.st === 'extracted' || a.st === 'partial').length : 0) });
  }
}
/** 面切換器（收起來，只給訊號與既有檢查用）不畫第二個洞察面。
 *  成員的「帳務」面按鈕留在收起來的切換器裡（舊連結點了是邊界說明），但不算成「面」：
 *  外框的左樹會把面切換器上的面補成「頁面」入口，成員不能看到「帳務」這個入口（F-26：帳務、對帳、月結整面不出現）。 */
{
  const base = cfPaintTabs;
  cfPaintTabs = function () {
    const at = CF_FACES.findIndex(f => f.id === 'insight2');
    const keep = at >= 0 ? CF_FACES.splice(at, 1)[0] : null;
    const mem = { ...S.cfFaceTab };
    const mine = S.wb === 'money' && ['cash', 'docs'].includes(cfKey());
    try { return base(); } finally {
      if (keep) CF_FACES.splice(at, 0, keep);
      if (mine) S.cfFaceTab = mem;
      if (!isOwner() && S.wb === 'money') {
        const b = root.querySelector('#tabs [data-cf-face="books"]');
        if (b) { b.classList.remove('cf-face'); b.classList.add('cf-face-off'); b.setAttribute('aria-hidden', 'true'); b.tabIndex = -1; }
      }
    }
  };
}
const fcfBaseMoney = VIEWS.money;
VIEWS.money = tab => {
  const k = (CF_TABS[tab] || [])[0];
  if (k !== 'cash' && k !== 'docs') return fcfBaseMoney(tab);
  // 成員整面不出現（Owner #25）：深連結轉回收件匣
  if (!isOwner()) { setTimeout(() => cfGo('inbox'), 0); return ''; }
  const inner = k === 'cash' ? fcfCashView() : fcfDocsView();
  return `<div class="op-shell cf-shell" data-cf-shell>${cfTree()}<div class="op-main">${inner}</div></div>`;
};

/* ==================================================================
   F-23 現金與燈號
   ================================================================== */
tcReg('cashacct', {
  nm: '現金帳戶', ent: '資金設定',
  find: id => (DB.accounts || []).find(x => x.id === id),
  can: () => isOwner(),
  why: () => '現金帳戶只有負責人看得到、改得動',
  label: a => fcfMask(a.name),
  save: (a, k, v) => {
    if (k === 'name') {
      const nm = String(v || '').trim();
      if (!nm) throw Error('帳戶要有名稱');
      if (fcfFullAccount(nm)) throw Error('只記名稱與末四碼（例如「玉山 活存 ****1234」），不要存完整帳號');
      if (nm.length > 60) throw Error('名稱太長（60 字內）');
      a.name = nm;
    } else if (k === 'opening') {
      const n = Math.round(Number(String(v).replace(/[,，\s元]/g, '')));
      if (!Number.isFinite(n)) throw Error('期初要是數字');
      a.opening = n;
    } else if (k === 'asOf') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw Error('期初日要是日期');
      a.asOf = String(v);
    } else if (k === 'kind') {
      if (!['bank', 'cash'].includes(v)) throw Error('種類只有銀行或現金');
      a.kind = v;
    } else return false;
    return ['帳戶燈已重算', '推演改用這個期初餘額'];
  }
});
/** 門檻與支出估值：一個工作區一份（伺服器存 OperatingCashAssumption，只有負責人改得動、再驗一次範圍）。 */
const FCF_CFG = {
  monthlyBurn: { lb: '每月支出估值', min: 0, max: 1e9 },
  runwayGreen: { lb: '帳戶燈綠（月）', min: 0, max: 60, pair: ['runwayAmber', '>='] },
  runwayAmber: { lb: '帳戶燈黃（月）', min: 0, max: 60, pair: ['runwayGreen', '<='] },
  coverageGreen: { lb: '期款燈綠（倍）', min: 0, max: 10, pair: ['coverageAmber', '>='], dec: true },
  coverageAmber: { lb: '期款燈黃（倍）', min: 0, max: 10, pair: ['coverageGreen', '<='], dec: true },
  overdueAmber: { lb: '逾期至少黃（天）', min: 1, max: 365, pair: ['overdueRed', '<='] },
  overdueRed: { lb: '逾期直接紅（天）', min: 1, max: 365, pair: ['overdueAmber', '>='] },
  probCHALLENGEABLE: { lb: '可挑戰機率（%）', min: 0, max: 100, pct: true },
  probPROPOSED: { lb: '已提案機率（%）', min: 0, max: 100, pct: true }
};
tcReg('cashcfg', {
  nm: '燈號門檻', ent: '資金設定',
  find: () => DB.cashConfig,
  can: () => isOwner(),
  why: () => '門檻與支出估值只有負責人可以改',
  label: () => '門檻與支出估值',
  save: (c, k, v) => {
    const d = FCF_CFG[k];
    if (!d) return false;
    let n = Number(String(v).replace(/[,，\s元%×x]/g, ''));
    if (!Number.isFinite(n)) throw Error(d.lb + '要是數字');
    if (n < d.min || n > d.max) throw Error(`${d.lb}要在 ${d.min}～${d.max} 之間`);
    if (d.pair) {
      const other = ccCfg(d.pair[0]);
      if (d.pair[1] === '>=' ? n < other : n > other) throw Error(`${d.lb}${d.pair[1] === '>=' ? '要大於等於' : '要小於等於'} ${FCF_CFG[d.pair[0]].lb.replace(/（.*）/, '')} ${other}`);
    }
    if (d.pct) n = Math.round(n) / 100; else if (!d.dec) n = Math.round(n); else n = Math.round(n * 100) / 100;
    c[k] = n;
    return [k === 'monthlyBurn' ? '帳戶燈與推演改用新的支出估值' : '兩顆燈依新門檻重算'];
  }
});
const fcfCfgCell = (k, text) => {
  const d = FCF_CFG[k], v = ccCfg(k);
  return tcCell({ kind: 'cashcfg', id: 'cfg', k, type: 'num', lb: d.lb, val: d.pct ? Math.round(v * 100) : v, text: text != null ? text : String(d.pct ? Math.round(v * 100) : v) });
};
function fcfAccountForm() {
  if (!isOwner()) return deny();
  openForm({
    crumb: '現金與燈號', title: '新增帳戶', sub: '只記名稱與末四碼；完整帳號不存。',
    fields: [
      { k: 'name', label: '帳戶名稱', ph: '例如：玉山 活存', req: true },
      { k: 'last4', label: '帳號末四碼（選填）', ph: '1234' },
      { k: 'kind', label: '種類', type: 'select', opts: [['bank', '銀行'], ['cash', '現金']] },
      { k: 'opening', label: '期初餘額', type: 'number', req: true },
      { k: 'asOf', label: '期初日', type: 'date', req: true, hint: '這一天之後的已勾稽交易會加進來' }
    ],
    values: { name: '', last4: '', kind: 'bank', opening: '', asOf: TODAY.slice(0, 8) + '01' },
    effects: ['帳戶燈的分子加上這個帳戶', '推演的期初餘額重算'],
    onSave: v => {
      const nm = String(v.name || '').trim();
      const l4 = String(v.last4 || '').trim();
      if (fcfFullAccount(nm)) return toast('名稱裡不要放完整帳號，末四碼填在下一格');
      if (l4 && !/^\d{4}$/.test(l4)) return toast('末四碼要剛好 4 位數字');
      const rec = { id: nid('ACC'), name: nm + (l4 ? ' ****' + l4 : ''), kind: v.kind || 'bank', opening: Math.round(+v.opening || 0), asOf: v.asOf };
      commit('create', '資金設定', rec.name, () => { DB.accounts.push(rec); return ['帳戶燈已重算', '推演改用新的期初餘額']; }, () => { DB.accounts = DB.accounts.filter(x => x !== rec); });
    }
  });
}
/** 一句話標題：兩顆燈指向什麼（不合成一個分數）。 */
function fcfLightTitle(a, b) {
  if (a.unset && b.unset) return '現金與燈號：還沒有帳戶與期款';
  if (a.unset) return '帳戶燈還沒設定：先填帳戶與每月支出';
  if (b.unset) return '期款燈還沒有輸入：' + esc(b.why[0]);
  const od = (b.od || []).length;
  if (a.tone === b.tone) return a.tone === 'g' ? '兩顆燈都綠：錢夠，收帳線也順' : a.tone === 'a' ? '兩顆燈都黃：看推演最低點那個月' : '兩顆燈都紅：現金與收帳線同時斷';
  if (ccRank(a.tone) > ccRank(b.tone)) return `兩顆燈不同色：錢夠，但收帳線${od ? `有${od === 1 ? '一' : ' ' + od + ' '}筆卡住` : '偏弱'}`;
  return '兩顆燈不同色：錢在路上，但還沒到';
}
function fcfLight(L, which) {
  const tone = L.unset ? 'none' : L.tone;
  const how = which === 'account' ? '可動用現金（只認已勾稽的交易）÷ 每月支出估值；推演窗內最低點也算一次，取較差的顏色' : '未來 3 個月加權預期入帳（只認合約期款與客戶付款習慣）÷ 同期支出；逾期超過門檻直接改色';
  if (L.unset) {
    return `<div class="fcf-light" data-fcf-light="${which}"><i class="fcf-dot none" aria-hidden="true"></i><div><div class="fcf-ln">${esc(L.nm)}</div><div class="fcf-lv mute">尚未設定</div><div class="fcf-lw">${esc(L.why[0])}</div>
      <button type="button" class="btn sm" ${bind('click', () => (which === 'account' ? fcfAccountForm() : ccContractForm()))}>${esc(L.act)}</button></div></div>`;
  }
  return `<div class="fcf-light" data-fcf-light="${which}" tabindex="0" ${flTip(`<b>${esc(L.nm)} · ${ccWord(L.tone)}燈</b><div class="fl-tip-s">${esc(how)}</div>`)}><i class="fcf-dot ${tone}" aria-label="${ccWord(L.tone)}燈"></i><div><div class="fcf-ln">${esc(L.nm)}</div>
    <div class="fcf-lv ${tone}"><b>${esc(L.v)}</b><small>${esc(L.unit === '×' ? '×' : L.unit)}</small></div>
    ${L.why.map(w => `<div class="fcf-lw">${esc(w)}</div>`).join('')}</div></div>`;
}
function fcfAccountsTable() {
  const accts = DB.accounts || [];
  if (!accts.length) return `<div class="ssot-empty">還沒有現金帳戶。<button type="button" class="link" ${bind('click', () => fcfAccountForm())}>新增帳戶</button></div>`;
  const since = accts.reduce((a, x) => (!a || (x.asOf && x.asOf < a) ? x.asOf : a), '');
  const moved = DB.txns.filter(t => cfMatched(t) && (!since || t.d >= since)).reduce((a, t) => a + t.amt, 0);
  const one = accts.length === 1;
  const opening = accts.reduce((a, x) => a + (Number(x.opening) || 0), 0);
  const cell = (r, k, o) => tcCell(Object.assign({ kind: 'cashacct', id: r.a.id, k }, o));
  const table = ssotTable({
    id: 'fcfAcct', label: '帳戶', keyNav: false,
    rows: accts.map(a => ({ key: a.id, a, title: fcfMask(a.name) })),
    cols: [
      { k: 'name', label: '帳戶', type: 'html', get: r => cell(r, 'name', { type: 'text', lb: '帳戶名稱', val: fcfMask(r.a.name), text: fcfMask(r.a.name) }) },
      { k: 'kind', label: '種類', type: 'html', get: r => cell(r, 'kind', { type: 'select', lb: '種類', val: r.a.kind || 'bank', text: r.a.kind === 'cash' ? '現金' : '銀行', opts: [['bank', '銀行'], ['cash', '現金']] }) },
      { k: 'opening', label: '期初', type: 'html', get: r => `<span class="fl-num">${cell(r, 'opening', { type: 'num', lb: '期初', val: r.a.opening, text: nt(r.a.opening || 0) })}</span>` },
      { k: 'asOf', label: '期初日', type: 'html', get: r => cell(r, 'asOf', { type: 'date', lb: '期初日', val: r.a.asOf, text: fcfDay(r.a.asOf) }) },
      { k: 'moved', label: '已勾稽變動', type: 'html', get: r => (one ? `<span class="fl-num">${flSigned(moved)}</span>` : `<span class="ssot-dim" tabindex="0" ${flTip('交易沒有記在哪個帳戶；已勾稽變動合計在表尾')}>—</span>`) },
      { k: 'now', label: '目前', type: 'html', get: r => (one ? `<b class="fl-num">${nt((Number(r.a.opening) || 0) + moved)}</b>` : '<span class="ssot-dim">—</span>') }
    ],
    after: (row, span) => (!one && row.key === accts[accts.length - 1].id ? `<tr class="fcf-sum"><td>合計</td><td></td><td class="fl-num">${nt(opening)}</td><td></td><td class="fl-num">${flSigned(moved)}</td><td><b class="fl-num">${nt(opening + moved)}</b></td></tr>` : '')
  });
  return table;
}
function fcfForecast() {
  const n = ccHorizon();
  const f = ccForecast(n);
  const burn = ccBurn();
  const od = ccOverdueTerms();
  const odSum = od.reduce((a, t) => a + (t.amount || 0), 0);
  const layers = [['invoiced', '已開票未收', 'l1'], ['committed', '合約未開票', 'l2'], ['weighted', `加權可能案（可挑戰 ${Math.round(ccCfg('probCHALLENGEABLE') * 100)}%、已提案 ${Math.round(ccCfg('probPROPOSED') * 100)}%）`, 'l3']];
  const top = Math.max(1, burn * 1.25, ...f.map(r => r.in));
  const H = 220;
  const view = fcfSeg('cView', [['chart', '圖'], ['table', '表']], '推演檢視');
  const head = `<div class="fcf-fh"><h4>未來 ${n} 個月推演 · 顏色由深到淺＝確定性</h4>${view}</div>`;
  if (S.fcf.cView === 'table') return `<section class="fl-sec fcf-fc" data-fcf-forecast="table">${head}${ccTable(f)}${odSum ? `<div class="fl-note">逾期的 ${nt(odSum)} 不放進任何一個月，只出現在催款與期款燈</div>` : ''}</section>`;
  const burnY = burn ? H - burn / top * H : null;
  const cols = f.map(r => {
    const parts = layers.filter(([k]) => r.layers[k]).map(([k, lb, cls]) => `<i class="${cls}" style="height:${Math.max(2, r.layers[k] / top * H)}px" title="${esc(lb)}"></i>`).join('');
    const tip = `<b>${esc(ccMoLabel(r.m))}</b>${layers.filter(([k]) => r.layers[k]).map(([k, lb]) => `<div class="fl-tip-r"><span>${esc(lb.replace(/（.*）/, ''))}</span><b>${nt(r.layers[k])}</b></div>`).join('') || '<div class="fl-tip-s">這個月沒有預期入帳</div>'}<div class="fl-tip-s">支出 ${nt(r.out)} · 淨額 ${flSigned(r.net)} · 月末餘額 ${nt(r.bal)}</div>`;
    return `<div class="fcf-col" tabindex="0" data-fcf-month="${r.m}" ${flTip(tip)}><div class="fcf-stack" style="height:${H}px">${parts}</div><span class="fcf-ml">${esc(ccMoLabel(r.m))}</span></div>`;
  }).join('');
  const line = burnY != null ? `<div class="fcf-burn" style="top:${burnY}px" aria-hidden="true"><span>每月支出 ${nt(burn)}</span></div>` : '';
  const legend = `<div class="fcf-legend">${layers.map(([, lb, cls]) => `<span><i class="${cls}"></i>${esc(lb)}</span>`).join('')}</div>`;
  return `<section class="fl-sec fcf-fc" data-fcf-forecast="chart">${head}<div class="fcf-chart" style="--fcf-h:${H}px" role="img" aria-label="未來 ${n} 個月預期入帳，依確定性分三層">${line}<div class="fcf-cols">${cols}</div></div>${legend}
    ${odSum ? `<div class="fl-note" data-fcf-odnote>逾期的 ${nt(odSum)} 不放進任何一個月，只出現在催款與期款燈</div>` : ''}</section>`;
}
function fcfCashSide(a, b) {
  const seg = fcfSeg('cSide', [['th', '門檻'], ['why', '說明']], '右側面板');
  if (S.fcf.cSide === 'why') {
    return fcfSide('說明', 'why', `${seg}<h4 class="fl-it">兩顆燈為什麼分開看</h4>${ccDisagree(a, b) || '<div class="ssot-empty">帳戶或期款還沒設定，兩顆燈還沒辦法比較。</div>'}
      <dl class="fl-kv"><dt>帳戶燈</dt><dd>只認已勾稽的交易：沒進帳本、沒對到銀行的錢不算</dd><dt>期款燈</dt><dd>只認合約期款與這個客戶的付款習慣（自己的紀錄少於 3 筆時用全公司中位數）</dd><dt>逾期</dt><dd>不平移到未來的月份，只進燈號與催款</dd></dl>`);
  }
  const row = (lb, html) => `<div class="fcf-th"><span>${esc(lb)}</span><span>${html}</span></div>`;
  return fcfSide('門檻', 'th', `${seg}<h4 class="fl-it">燈號門檻（可調）</h4>
    ${row('帳戶燈', `綠 ≥ ${fcfCfgCell('runwayGreen')} 個月，黃 ≥ ${fcfCfgCell('runwayAmber')}`)}
    ${row('期款燈', `綠 ≥ ${fcfCfgCell('coverageGreen')}×，黃 ≥ ${fcfCfgCell('coverageAmber')}×`)}
    ${row('逾期', `≥ ${fcfCfgCell('overdueAmber')} 天至少黃，≥ ${fcfCfgCell('overdueRed')} 天直接紅`)}
    ${row('可能案', `可挑戰 ${fcfCfgCell('probCHALLENGEABLE')}%，已提案 ${fcfCfgCell('probPROPOSED')}%`)}
    <div class="fcf-amber" data-fcf-nomerge>兩顆燈不合成一個分數：「有錢但收帳斷」和「錢在路上還沒到」該做的事剛好相反。</div>`);
}
function fcfCashView() {
  const a = ccAccountLight(), b = ccTermLight();
  const acts = `<button type="button" class="btn sm" data-fcf-newacct ${bind('click', () => fcfAccountForm())}>${svg('plus', 12)} 新增帳戶</button>` + fcfSegHz();
  const burn = ccBurn();
  const burnLine = `<div class="fl-note fcf-burnrow" data-fcf-burn>每月支出估值 ${tcCell({ kind: 'cashcfg', id: 'cfg', k: 'monthlyBurn', type: 'num', lb: '每月支出估值', val: burn || '', text: burn ? nt(burn) : '', gap: '填每月支出' })}（人填）· 點一格就改</div>`;
  const body = `<div class="fcf-lights">${fcfLight(a, 'account')}${fcfLight(b, 'term')}</div>
    <section class="fl-sec" data-fcf-accounts><h4>帳戶</h4>${fcfAccountsTable()}${burnLine}</section>
    ${ccHasAccount() || DB.terms.length ? fcfForecast() : ''}`;
  return fcfPage('cash', fcfHead('帳戶燈只認已勾稽 · 期款燈只認合約與客戶習慣', fcfLightTitle(a, b), acts) + body, fcfCashSide(a, b));
}
function fcfSegHz() {
  return `<span class="ssot-seg fb-seg fl-seg" role="tablist" aria-label="推演期間">${[6, 3, 12].map(n => `<button type="button" role="tab" data-fcf-hz="${n}" aria-selected="${ccHorizon() === n}" class="${ccHorizon() === n ? 'on' : ''}" ${bind('click', () => { S.ccHorizon = n; flTipClose(); render(); })}>${n} 個月</button>`).join('')}</span>`;
}

/* ==================================================================
   F-24 對外報告與信用檔案
   ================================================================== */
/** 報告的數字：核准時伺服器鎖住的快照版本（snaps）優先，沒有才用最新快照。 */
finReportData = function (r) {
  const months = finRangeMonths(r.kind, r.range);
  const snaps = months.map(m => {
    const all = finSnapshots(m);
    const lockV = r.snaps && r.snaps[m] != null ? Number(r.snaps[m]) : null;
    return { m, s: lockV != null ? all.find(x => x.v === lockV) || null : all[all.length - 1] || null };
  });
  // 示範與舊資料的快照不一定帶 data.month：用快照所在的月份補上，預覽不因此壞掉（第 34 輪畫面驗證 B1）
  const hit = [...snaps].reverse().find(x => x.s && x.s.data);
  const last = hit ? { ...hit.s.data, month: hit.s.data.month || hit.m } : null;
  return { months, snaps, last };
};
function fcfReportRow(r) {
  const { months, snaps } = finReportData(r);
  const missing = snaps.filter(x => !x.s).map(x => x.m);
  const src = snaps.map(x => `${Number(x.m.slice(5))} 月 ${x.s ? 'v' + x.s.v : '—'}`).join(' · ');
  const st = r.approvedAt ? { label: '已核准 ' + fcfMd(new Date(r.approvedAt).toISOString()), tone: 'ok' } : missing.length ? { label: `缺 ${missing.map(m => Number(m.slice(5))).join('、')} 月快照`, tone: 'warn' } : { label: '草稿', tone: 'muted' };
  return { key: r.host + '/' + r.id, r, months, snaps, missing, src, st, title: (r.kind === 'bank' ? '銀行版 ' : '政府版 ') + r.range };
}
function fcfCreditRows() {
  const reps = finAllReports().filter(r => r.approvedAt);
  return FIN_CREDIT.map(c => {
    const docs = finCreditDocs(c.id);
    const last = docs[0] || null;
    const day = last ? last.day || new Date(last.bornAt || 0).toISOString().slice(0, 10) : '';
    let st;
    if (c.id === 'report') {
      const r = reps[0];
      return { key: c.id, c, docs, auto: true, name: r ? `${r.kind === 'bank' ? '銀行版' : '政府版'} ${r.range}（已核准）` : (last ? last.name : ''), day: r ? new Date(r.approvedAt).toISOString().slice(0, 10) : day, st: r || last ? { label: '齊全', tone: 'ok' } : { label: '還沒有報告', tone: 'muted' } };
    }
    if (!last) st = { label: '還沒有文件', tone: 'warn' };
    else if (c.staleDays) {
      const age = Math.floor((new Date(TODAY) - new Date(day)) / 864e5);
      st = age > c.staleDays ? { label: '該更新了', tone: 'warn' } : { label: `${c.staleDays} 天內`, tone: 'ok' };
    } else st = { label: '齊全', tone: 'ok' };
    return { key: c.id, c, docs, last, name: docs.slice(0, 2).map(a => a.name).join('、') + (docs.length > 2 ? ` 等 ${docs.length} 份` : ''), day, st };
  });
}
function fcfCreditTable(expand) {
  const rows = fcfCreditRows();
  return ssotTable({
    id: 'fcfCredit', label: '信用檔案室', keyNav: false,
    rows: rows.map(r => ({ ...r, title: r.c.nm })),
    cols: [
      { k: 'c', label: '類別', type: 'text', get: r => r.c.nm },
      { k: 'doc', label: '最新文件', type: 'html', get: r => (r.name ? `<span tabindex="0" ${flTip(esc(r.c.hint + (r.c.staleDays ? ` · 超過 ${r.c.staleDays} 天沒更新會提醒` : '')))}>${esc(r.name)}</span>` : `<span class="ssot-dim">${esc(r.c.hint)}</span>`) },
      { k: 'day', label: '更新', type: 'html', get: r => (r.day ? esc(r.c.id === 'company' ? r.day.slice(0, 7).replace('-', '–') : fcfDay(r.day)) : '<span class="ssot-dim">—</span>') },
      { k: 'st', label: '狀態', type: 'status', get: r => r.st },
      { k: 'act', label: '', type: 'html', get: r => (r.auto ? '<span class="ssot-dim" title="核准過的對外報告自動放進來">自動</span>' : `<span class="fcf-rowacts"><button type="button" class="fcf-up" data-fcf-credit-up="${esc(r.c.id)}" ${bind('click', (event) => { event.stopPropagation(); finCreditUpload(r.c.id); })}>${svg('upload', 13)} 上傳</button><button type="button" class="fcf-more" aria-label="${esc(r.c.nm)} 更多" data-fcf-credit-more="${esc(r.c.id)}" ${bind('click', (event, el) => { event.stopPropagation(); fbMenu(el, [{ label: '從既有檔案加入', ic: 'plus', run: () => finCreditForm() }, ...r.docs.slice(0, 6).map(a => ({ label: '移出 ' + a.name, ic: 'x', run: () => finTagCredit(a.id, '') }))]); })}>${svg('chevronDown', 13)}</button></span>`) }
    ],
    after: expand ? (row, span) => (row.docs.length ? `<tr class="fcf-docs"><td colspan="${span}">${row.docs.map(a => `<span class="fcf-doc">${svg('file', 12)} ${esc(a.name)} <small>${esc(a.day || '')}</small></span>`).join('')}</td></tr>` : '') : null
  });
}
function fcfPaper(r) {
  let html = '';
  try { html = finExternalHtml(r); } catch (e) {
    console.error('[finance] report preview failed', e);
    return `<div class="fcf-paper" data-fcf-preview="${esc(r.id)}"><div class="ssot-empty">這份報告的預覽產生失敗（資料不完整），請重新封帳或聯絡負責人。</div></div>`;
  }
  const body = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>'));
  return `<div class="fcf-paper" data-fcf-preview="${esc(r.id)}">${body}</div>`;
}
function fcfReportSide(sel) {
  const seg = fcfSeg('rSide', [['pre', '預覽'], ['log', '紀錄']], '右側面板');
  if (!sel) return fcfSide('預覽', 'pre', `${seg}<div class="ssot-empty">選一份報告看預覽。</div>`);
  const r = sel.r;
  if (S.fcf.rSide === 'log') {
    const ev = [
      { at: new Date(r.at).toISOString(), who: r.by, text: '建立草稿' },
      ...(r.approvedAt ? [{ at: new Date(r.approvedAt).toISOString(), who: r.approvedBy, text: `核准（數字鎖在 ${Object.entries(r.snaps || {}).map(([m, v]) => Number(m.slice(5)) + ' 月 v' + v).join('、') || '當下的快照'}）` }] : [])
    ];
    return fcfSide('紀錄', 'log', `${seg}<h4 class="fl-it">${esc(sel.title)}</h4><div class="fl-hist">${ev.map(e => `<div class="fl-hr"><span>${esc(fcfName(e.who))}</span><small>${fcfMd(e.at)}</small><p>${esc(e.text)}</p></div>`).join('')}</div>
      <div class="fl-note">PDF 只在這台電腦下載，不會寄給銀行或政府</div>`);
  }
  const busy = S.fcf.rBusy === sel.key;
  const btn = r.approvedAt
    ? `<button type="button" class="btn sm" data-fcf-export ${busy ? 'disabled' : ''} ${bind('click', () => fcfExport(sel))}>${svg('download', 12)} ${busy ? '轉檔中…' : '匯出 PDF'}</button>`
    : `<button type="button" class="btn sm pri" data-fcf-approve ${busy || sel.missing.length ? 'disabled' : ''} ${bind('click', () => fcfApproveExport(sel))}>${svg('check', 12)} ${busy ? '核准中…' : '核准並匯出 PDF'}</button>`;
  const via = S.fcf.pdfVia && S.fcf.pdfVia.key === sel.key ? S.fcf.pdfVia : null;
  const viaNote = via ? `<div class="fl-note${via.how === 'print' ? ' warn' : ''}" data-fcf-pdfvia="${via.how}">${via.how === 'print' ? `雲端轉檔不可用（${esc(via.why || '')}），這次改用瀏覽器列印` : `PDF 由公司雲端轉檔、只下載到這台電腦${via.trashed ? '' : '；暫存文件沒能移到垃圾桶'}`}</div>` : '';
  return fcfSide('預覽', 'pre', `${seg}${fcfPaper(r)}${viaNote}
    <div class="fl-note">${r.approvedAt ? '已核准：數字取核准當下的快照，不再變' : sel.missing.length ? `缺 ${sel.missing.map(m => Number(m.slice(5)) + ' 月').join('、')}封帳快照：先到月結封帳，才能核准` : '草稿只能預覽；按核准後產生 PDF（數字取快照，不再變）'}</div>
    <div class="fl-row">${btn}</div>`);
}
function fcfReportView() {
  if (!isOwner()) return cfBoundary('對外報告由負責人處理', '報告會給銀行與政府看，需要負責人核准。');
  const view = fcfSeg('rView', [['reports', '對外報告'], ['credit', '信用檔案']], '視圖');
  const add = `<button type="button" class="btn sm" data-fcf-newreport ${bind('click', (event, el) => fbMenu(el, [{ label: '銀行版（資金面，每季）', ic: 'plus', run: () => finNewReport('bank') }, { label: '政府版（非資金資產，每半年）', ic: 'plus', run: () => finNewReport('gov') }]))}>${svg('plus', 12)} 新增報告</button>`;
  if (S.fcf.rView === 'credit') {
    const stale = fcfCreditRows().filter(r => r.st.tone === 'warn').length;
    return fcfPage('credit', fcfHead('盡職調查時要拿得出來的文件', stale ? `信用檔案：${stale} 類該更新了` : '信用檔案：齊全', `<button type="button" class="btn sm" ${bind('click', () => finCreditForm())}>${svg('plus', 12)} 從既有檔案加入</button>` + view) + fcfCreditTable(true), '');
  }
  const rows = finAllReports().map(fcfReportRow);
  if (!rows.some(x => x.key === S.fcf.rSel)) S.fcf.rSel = (rows.find(x => !x.r.approvedAt) || rows[0] || {}).key || '';
  const sel = rows.find(x => x.key === S.fcf.rSel) || null;
  const table = rows.length ? ssotTable({
    id: 'fcfReports', label: '對外報告', selected: S.fcf.rSel,
    rows,
    cols: [
      { k: 'kind', label: '報告', type: 'html', get: x => `<span class="fcf-kind ${x.r.kind}">${x.r.kind === 'bank' ? '銀行版' : '政府版'}</span>` },
      { k: 'range', label: '期間', type: 'text', get: x => x.r.range },
      { k: 'src', label: '來源快照', type: 'html', get: x => `<span class="fcf-src" tabindex="0" ${flTip(`<b>來源快照</b>${x.snaps.map(s => `<div class="fl-tip-r"><span>${esc(cfMonthLabel(s.m))}</span><b>${s.s ? 'v' + s.s.v : '未封帳'}</b></div>`).join('')}${x.r.approvedAt ? '<div class="fl-tip-s">核准時鎖住的版本</div>' : '<div class="fl-tip-s">每月取最新一版封帳快照</div>'}`)}>${esc(x.src)}</span>` },
      { k: 'st', label: '狀態', type: 'status', get: x => x.st }
    ],
    onRow: row => { S.fcf.rSel = row.key; S.fcf.rSide = 'pre'; render(); },
    empty: '還沒有報告'
  }) : `<div class="ssot-empty">還沒有報告：按「新增報告」產出銀行版（每季）或政府版（每半年）；數字只取封帳快照。</div>`;
  const credit = `<section class="fl-sec" data-fcf-credit><h4>信用檔案室 · 盡職調查時要拿得出來的</h4>${fcfCreditTable(false)}</section>`;
  return fcfPage('report', fcfHead('數字只取封帳快照 · 核准後才能匯出', '對外報告與信用檔案', add + view) + table + credit, fcfReportSide(sel));
}
/** 「核准並匯出 PDF」：負責人按下＝人工核准（公開輸出，AGENTS §11）。資料庫模式等伺服器接受（它會再擋缺快照、鎖住版本）才匯出。 */
async function fcfApproveExport(sel) {
  if (!isOwner()) return deny();
  const r = sel.r;
  if (r.approvedAt) return fcfExport(sel);
  if (sel.missing.length) return toast(`缺 ${sel.missing.map(m => Number(m.slice(5)) + ' 月').join('、')}封帳快照，不能核准`);
  S.fcf.rBusy = sel.key;
  const locked = {};
  sel.snaps.forEach(x => { if (x.s) locked[x.m] = x.s.v; });
  finEditPeriod(r.host, `核准對外報告 ${r.kind === 'bank' ? '銀行版' : '政府版'} ${r.range}`, rec => {
    const x = rec.reports.find(y => y.id === r.id);
    if (x) { x.approvedAt = Date.now(); x.approvedBy = DB.me; x.snaps = locked; }
  }, ['報告已核准（公開輸出由負責人人工核准）', '數字鎖在核准當下的快照', 'PDF 只下載，不寄出']);
  let ok = true;
  if (OP_LIVE) {
    const t0 = Date.now();
    while (Date.now() - t0 < 10000 && (OP_QUEUE.length || OP_SENDING)) await new Promise(res => setTimeout(res, 40));
    ok = !OP_QUEUE.length && OP_STATUS !== 'error';
    if (typeof opMergeRemote === 'function') await opMergeRemote({ quiet: true });
  }
  S.fcf.rBusy = '';
  const now = finAllReports().find(x => x.id === r.id && x.host === r.host);
  render();
  if (!ok || !now || !now.approvedAt) return toast('沒有核准成功：伺服器沒有接受（看上方的保存狀態），所以沒有匯出');
  fcfExport(fcfReportRow(now));
}
/**
 * 匯出 PDF（RES-048 ART-6 · Owner #67 Q4）：資料庫模式先用公司既有的 Google 雲端連線轉 PDF，直接下載到這台電腦
 * （暫存文件建在連線帳號自己的雲端、不分享、轉完移到垃圾桶）；連線不可用就退回瀏覽器列印，並在預覽下方標示。
 * 只下載、不寄出、不分享。
 */
async function fcfExport(sel) {
  if (!isOwner()) return deny();
  if (!sel.r.approvedAt) return toast('草稿只能預覽，核准之後才能匯出');
  const html = finExternalHtml(sel.r);
  const print = why => {
    S.fcf.pdfVia = { key: sel.key, how: 'print', why };
    render();
    finOpenHtml(html);
    toast('雲端轉檔不可用，改用瀏覽器列印：在新分頁選「列印 → 另存為 PDF」；不會寄給任何人');
  };
  if (!OP_LIVE) return print('預覽模式不連雲端');
  S.fcf.rBusy = sel.key; render();
  try {
    const res = await fetch('/api/company/operating/reports/pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ host: sel.r.host, id: sel.r.id, html }) });
    if (!res.ok) { const j = await res.json().catch(() => ({})); S.fcf.rBusy = ''; return res.status === 503 ? print('雲端連線不可用') : toast(esc(j.error || '匯出失敗')); }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const name = decodeURIComponent((cd.match(/filename\*=UTF-8''([^;]+)/) || [])[1] || 'report.pdf');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = name; link.rel = 'noopener';
    root.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    const trashed = res.headers.get('X-Temp-Trashed') === '1';
    S.fcf.pdfVia = { key: sel.key, how: 'drive', trashed };
    S.fcf.rBusy = '';
    render();
    toast(`已下載 ${esc(name)}（雲端轉檔${trashed ? '，暫存已移到垃圾桶' : '；暫存沒能移到垃圾桶，檔名有 [暫存·PDF匯出]'}）；不會寄給任何人`);
  } catch {
    S.fcf.rBusy = '';
    print('雲端連線不可用');
  }
}
finReportView = fcfReportView;

/* ==================================================================
   F-25 確認文件
   ================================================================== */
const FCF_ST = {
  pending: { label: '待確認', tone: 'warn' },
  partial: { label: '部分確認', tone: 'pri' },
  confirmed: { label: '已確認', tone: 'ok' },
  editing: { label: '修改中', tone: 'pri' },
  returned: { label: '退回修改', tone: 'muted' },
  superseded: { label: '已取代', tone: 'muted' },
  voided: { label: '已作廢', tone: 'muted' }
};
const FCF_LIFE = ['範本產生', '修改中', '定稿上傳', '已抽出', '已確認', '被新版取代'];
/** 一份文件的每一版一列（同一把鑰匙的舊版：確認過又被新版確認＝已取代；退回過＝退回修改）。 */
function fcfVersionRows() {
  const out = [];
  (DB.artifacts || []).forEach(a => {
    const hist = Array.isArray(a.history) ? a.history : [];
    const vs = [...new Set([a.v || 0, ...hist.map(h => Number(h.versionSeq) || 0), ...((a.versions || []).map(x => x.v))])].sort((x, y) => y - x);
    vs.forEach(v => {
      let st;
      const returnedAt = hist.some(h => h.status === 'returned' && Number(h.versionSeq) === v);
      if (v === (a.v || 0)) {
        st = a.st === 'voided' ? 'voided' : a.st === 'superseded' ? 'superseded' : a.st === 'confirmed' ? 'confirmed' : a.st === 'extracted' ? 'pending' : a.st === 'partial' ? 'partial' : a.st === 'returned' ? 'returned' : 'editing';
      } else if (a.confirmedV === v && a.st !== 'confirmed') st = a.st === 'voided' || a.st === 'superseded' ? a.st : 'confirmed';
      else st = returnedAt ? 'returned' : 'superseded';
      out.push({ key: a.id + '@' + v, a, v, st, cur: v === (a.v || 0), title: FL_KINDS[a.kind].label + ' ' + a.id + ' v' + v });
    });
  });
  const order = { pending: 0, partial: 0, editing: 1, returned: 2, confirmed: 3, superseded: 4, voided: 5 };
  return out.sort((x, y) => String(y.a.period).localeCompare(String(x.a.period)) || order[x.st] - order[y.st] || y.v - x.v);
}
const fcfSubject = a => `${fbProjShort(a.p)}${a.seat ? ' · ' + fcfName(a.seat) : ''}${a.item ? ' · ' + ((flMsOf(a.item) || {}).title || a.item) : ''}`;
const fcfPeriodLabel = a => (a.kind === 'budget' || a.kind === 'quote' ? '整案' : cfMonthLabel(a.period).replace(' 年 ', ' 年 '));
function fcfLifeIdx(st) { return st === 'editing' || st === 'returned' ? 1 : st === 'pending' || st === 'partial' ? 3 : st === 'confirmed' ? 4 : st === 'superseded' ? 5 : 0; }
function fcfLife(row) {
  const at = row ? fcfLifeIdx(row.st) : -1;
  return `<section class="fl-sec fcf-life" data-fcf-life><h4>一份文件的生命</h4><div class="fcf-steps">${FCF_LIFE.map((s, i) => `${i ? `<span class="fcf-arw" aria-hidden="true">${svg('chevronRight', 12)}</span>` : ''}<span class="fcf-step${i <= at ? ' on' : ''}${i === at ? ' now' : ''}">${esc(s)}</span>`).join('')}</div>
    <div class="fl-note">作廢要寫原因；同一對象同一期間只會有一份「已確認」</div></section>`;
}
/** 選了哪一份就從哪一份開始（逐欄確認的勾選狀態跟著那一份走，換列不會帶到別份）。 */
function fcfCf(a) {
  if (!S.fl.cf || S.fl.cf.ref !== a.id) {
    const ticks = {};
    const done = flDone(a);
    ((a.ext && a.ext.fields) || []).forEach(fx => { if (fx.method === 'sdt' && !done.has(fx.key)) ticks[fx.key] = true; });
    S.fl.cf = { ref: a.id, ticks, self: false, src: {}, manual: {} };
  }
  return S.fl.cf;
}
function fcfSysOf(a, f) { return flSysOf(a, f); }
/** 逐欄確認：欄位｜文件值｜系統試算｜讀法；AI 讀的欄 hover 看頁碼與原文。 */
/** 這份文件最近一次確認被伺服器拒絕，原因是定稿原檔沒存進保險庫（26k · Owner #96，伺服器 artifact-final-seal 同一句）。 */
function fcfSealFailed(a) {
  // 被拒的那一筆若帶到這份文件（confirmReq）就只標這一份；只有確認值（facts）時標還沒定稿的那幾份
  if (typeof GS === 'undefined' || (a.st !== 'extracted' && a.st !== 'partial')) return false;
  return (GS.rejected || []).some(x => /沒存進保險庫/.test(String(x.reason || '')) && ((x.rows || []).some(r => r.id === a.id) || !(x.rows || []).some(r => r.c === 'artifacts')));
}
function fcfConfirmPanel(a, opts) {
  const o = opts || {};
  const cf = fcfCf(a);
  const fields = (a.ext && a.ext.fields) || [];
  const locked = cfLocked(a.period);
  const canConfirm = (a.st === 'extracted' || a.st === 'partial') && a.ext && a.ext.method !== 'draft' && !locked;
  const mine = a.file && a.file.by === DB.me;
  const done = flDone(a);
  const rows = fields.map(fx => {
    const f = flFactOf(a.kind, fx.key);
    const sys = f ? fcfSysOf(a, f) : null;
    const isNum = typeof fx.value === 'number';
    const off = f && sys != null && isNum && !flWithin(fx.value, sys, FL_TOL);
    const how = fx.method === 'sdt' ? '<span class="fl-src sys">內容控制項</span>' : fx.method === 'ai' ? `<span class="fl-src ai" tabindex="0" data-fcf-quote ${flTip(`<b>原文</b><div>「${esc(fx.quote || '（沒有引句）')}」</div><div class="fl-tip-s">第 ${esc(String(fx.page || '?'))} 頁 · AI 讀的，位置不畫框（#49）</div>`)}>AI · 附原文</span>` : '<span class="fl-src none">草稿</span>';
    const src = cf.src[fx.key] || 'doc';
    const isDone = done.has(fx.key);
    const choose = canConfirm && f && !isDone ? `<div class="fcf-srcs"><span class="ssot-seg fl-srcseg" role="radiogroup" aria-label="${esc(fx.label)} 用哪個值">${[['doc', '文件值'], ...(sys != null ? [['sys', '採用試算']] : []), ['manual', '人工值']].map(([k, nm]) => `<button type="button" role="radio" aria-checked="${src === k}" class="${src === k ? 'on' : ''}" data-fl-src="${esc(fx.key)}:${k}" ${bind('click', () => { cf.src[fx.key] = k; render(); })}>${nm}</button>`).join('')}</span>${src === 'manual' ? `<input type="text" inputmode="numeric" aria-label="${esc(fx.label)} 人工值" placeholder="金額" value="${esc(cf.manual[fx.key]?.value || '')}" ${bind('change', (event, el) => { cf.manual[fx.key] = { ...(cf.manual[fx.key] || {}), value: el.value }; })}><input type="text" aria-label="${esc(fx.label)} 原因" placeholder="原因（必填）" value="${esc(cf.manual[fx.key]?.note || '')}" ${bind('change', (event, el) => { cf.manual[fx.key] = { ...(cf.manual[fx.key] || {}), note: el.value }; })}>` : ''}</div>` : '';
    // 部分確認（Owner #64）：這一版已確認的欄位打勾、鎖住，讀法欄標「已確認」
    if (isDone) return `<tr class="on fcf-done${off ? ' off' : ''}" data-fcf-field="${esc(fx.key)}" data-fcf-done><td><input type="checkbox" checked disabled aria-label="${esc(fx.label)} 已確認"></td>
      <td>${esc(fx.label)}</td><td class="${isNum ? 'num' : 'txt'}"><b>${isNum ? nt(fx.value) : esc(String(fx.value == null ? '—' : fx.value))}</b></td><td class="num ${off ? 'warn' : 'ssot-dim'}">${sys != null ? nt(sys) : '—'}</td><td><span class="fl-src ok">已確認</span></td></tr>`;
    return `<tr class="${cf.ticks[fx.key] ? 'on' : ''}${off ? ' off' : ''}" data-fcf-field="${esc(fx.key)}"><td><input type="checkbox" ${cf.ticks[fx.key] ? 'checked' : ''} ${canConfirm ? '' : 'disabled'} aria-label="確認 ${esc(fx.label)}" ${bind('change', (event, el) => { cf.ticks[fx.key] = el.checked; render(); })}></td>
      <td>${esc(fx.label)}</td><td class="${isNum ? 'num' : 'txt'}"><b>${isNum ? nt(fx.value) : esc(String(fx.value == null ? '—' : fx.value))}</b></td><td class="num ${off ? 'warn' : 'ssot-dim'}">${sys != null ? nt(sys) : '—'}</td><td>${how}</td></tr>${choose ? `<tr class="fcf-srcrow" data-fcf-srcrow="${esc(fx.key)}"><td></td><td colspan="4">${choose}</td></tr>` : ''}`;
  }).join('');
  const offs = fields.filter(fx => { const f = flFactOf(a.kind, fx.key); const s = f ? fcfSysOf(a, f) : null; return f && s != null && typeof fx.value === 'number' && !flWithin(fx.value, s, FL_TOL); });
  const ticked = fields.filter(fx => cf.ticks[fx.key] && !done.has(fx.key)).length;
  const by = a.file ? `${fcfMd(a.file.at)} ${fcfName(a.file.by)}上傳 · ` : '';
  const status = a.st === 'in_review' ? '審閱中：AI 草稿送來的值（v0），要先在 Word 定稿、上傳後才能確認。'
    : a.st === 'returned' ? '已退回修改：等下一版定稿上傳。'
    : a.st === 'partial' ? `部分確認：${done.size} / ${fields.length} 欄已確認，其餘欄位確認完才標「已確認」。`
    : a.st === 'confirmed' ? `已確認 v${a.confirmedV}${a.self ? '（自核）' : ''}；上傳新版本會再進入待確認，已確認的值不會被自動改掉。`
    : a.st === 'voided' ? `已作廢：${a.voidReason || ''}`
    : a.st === 'superseded' ? `已被 ${a.supersededBy || '新版'} 取代` : locked ? cfMonthLabel(a.period) + ' 已結帳，不能確認' : '';
  const need = fields.filter(fx => !done.has(fx.key)).length - ticked;
  // 按不了的時候直接寫原因（G-20 ④）：還沒勾任何欄位，或是自己上傳的要先勾「自核」
  const why = ticked <= 0 ? '還沒勾要確認的欄位' : mine && !cf.self ? '這份是你上傳的：先勾上面的「自核」才能確認' : '';
  const whyId = 'fcfWhy-' + String(a.id).replace(/[^A-Za-z0-9_-]/g, '');
  const actions = canConfirm ? `${mine ? `<label class="fl-self"><input type="checkbox" data-fl-self ${cf.self ? 'checked' : ''} ${bind('change', (event, el) => { cf.self = el.checked; render(); })}> 自核（這份是我上傳的，由我自己確認）</label>` : ''}
    <div class="fl-row"><button type="button" class="btn sm pri" data-fcf-confirm ${why ? `disabled aria-describedby="${whyId}"` : ''} ${bind('click', () => flConfirm(a.id))}>${svg('check', 12)} ${esc(o.confirmLabel || `確認 ${ticked} 欄`)}</button>
      <button type="button" class="btn sm" data-fcf-return ${bind('click', (event, el) => fcfReturnPop(el, a))}>退回修改</button>${why || need ? `<span class="fl-cmp-s" id="${whyId}"${why ? ' data-fcf-why' : ''}>${[why ? esc(why) : '', need ? `還有 ${need} 欄沒勾（勾幾欄確認幾欄）` : ''].filter(Boolean).join(' · ')}</span>` : ''}</div>` : '';
  return `<div class="fcf-cf" data-fl-confirm="${esc(a.id)}">${o.noTitle ? '' : `<h4 class="fl-it">${esc(a.file ? a.file.name : a.title)}</h4>`}
    <div class="fl-is">${o.noTitle && a.file ? esc(a.file.name) + ' · ' : ''}${esc(by)}抽出 ${fields.length} 欄${a.file && a.file.sha ? ' · 雜湊已鎖' : ''} · ${esc(a.id)} v${a.v}</div>
    ${status ? `<div class="fl-note">${esc(status)}</div>` : ''}${fcfSealFailed(a) ? `<div class="fl-note" role="alert" data-fcf-seal-fail>${svg('warn', 12)} 原檔沒存進保險庫，這次沒有定稿，請再試一次。</div>` : ''}
    <table class="fcf-cft" aria-label="逐欄確認"><thead><tr><th></th><th>欄位</th><th class="num">文件值</th><th class="num">系統試算</th><th>讀法</th></tr></thead><tbody>${rows}</tbody></table>
    ${offs.length ? `<div class="fcf-off" data-fcf-offnote>${offs.map(fx => `${esc(fx.label)}與試算不同：文件 ${nt(fx.value)}、試算 ${nt(fcfSysOf(a, flFactOf(a.kind, fx.key)))}`).join('；')}</div>` : ''}
    <div class="fl-note">確認後：人事、專案金流、月結異常改讀確認值；系統試算保留在旁邊供比對，差額不同步改寫。</div>
    ${actions}
    <div class="fl-note">金額類：上傳的人自己確認會標「自核」</div>
    ${a.st !== 'voided' && a.st !== 'superseded' ? `<div class="fl-row fcf-more-row"><button type="button" class="link" data-fcf-dl ${bind('click', () => flGenerate(a.kind, a.p, a.seat, a.period, a.id, a.item))}>${svg('download', 12)} ${esc(o.dlLabel || '下載 Word')}</button><label class="link fl-upl">${svg('upload', 12)} 上傳新版本<input type="file" accept=".docx" hidden ${bind('change', (event, el) => { const f = el.files && el.files[0]; el.value = ''; if (f) flUpload({ kind: a.kind, p: a.p, seat: a.seat, item: a.item, period: a.period, ref: a.id }, f); })}></label><button type="button" class="link dgr" data-fcf-void ${bind('click', (event, el) => fcfVoidPop(el, a))}>作廢</button></div>` : ''}</div>`;
}
/** 退回修改／作廢：要寫原因（伺服器也擋）。 */
function fcfReasonPop(anchor, title, cta, run) {
  S.fcf.ret = '';
  fbPopOpen(anchor, `<div class="fb-pop-h">${esc(title)}</div><textarea class="fcf-reason" rows="3" maxlength="200" placeholder="原因（必填，會留在紀錄）" aria-label="原因" data-fb-first ${bind('input', (event, el) => { if (!event.isComposing) S.fcf.ret = el.value; })} ${bind('compositionend', (event, el) => { S.fcf.ret = el.value; })}></textarea><div class="fl-row"><button type="button" class="btn sm pri" data-fcf-reason-ok ${bind('click', () => { const why = String(S.fcf.ret || '').trim(); if (why.length < 2) return toast('要寫原因'); fbPopClose(); run(why); })}>${esc(cta)}</button><button type="button" class="btn sm" ${bind('click', () => fbPopClose())}>取消</button></div>`, 280);
}
function fcfReturnPop(anchor, a) {
  if (!isOwner()) return deny();
  fcfReasonPop(anchor, `退回修改 · ${a.id} v${a.v}`, '退回修改', why => {
    if (cfLocked(a.period)) return toast(cfMonthLabel(a.period) + ' 已結帳');
    const before = { st: a.st, returnReason: a.returnReason, history: a.history };
    S.fl.cf = null;
    commit('update', '確認文件', `退回修改 · ${a.id} v${a.v}`, () => {
      a.st = 'returned'; a.returnReason = why;
      a.history = [...(a.history || []), { at: new Date().toISOString(), by: DB.me, status: 'returned', versionSeq: a.v, note: why }];
      return ['這一版不採用，等下一版定稿上傳', '已確認的值不受影響'];
    }, () => Object.assign(a, before));
  });
}
function fcfVoidPop(anchor, a) {
  if (!isOwner()) return deny();
  fcfReasonPop(anchor, `作廢 · ${a.id}`, '作廢', why => {
    if (cfLocked(a.period)) return toast(cfMonthLabel(a.period) + ' 已結帳');
    const before = { st: a.st, voidReason: a.voidReason, history: a.history };
    S.fl.cf = null;
    commit('update', '確認文件', `作廢 · ${a.id}`, () => {
      a.st = 'voided'; a.voidReason = why;
      a.history = [...(a.history || []), { at: new Date().toISOString(), by: DB.me, status: 'voided', versionSeq: a.v, note: why }];
      return ['這份文件作廢（原因留在紀錄）', '已寫進確認層的值不會被刪掉'];
    }, () => Object.assign(a, before));
  });
}
function fcfVersionsPanel(a) {
  const vs = (a.versions && a.versions.length ? a.versions : a.ext ? [a.ext] : []).slice().sort((x, y) => y.v - x.v);
  const cur = vs[0], prev = vs[1];
  const keys = FL_KINDS[a.kind].fields.map(([k, lb]) => [k, lb]);
  const val = (x, k) => { const f = x && (x.fields || []).find(y => y.key === k); return f ? (typeof f.value === 'number' ? nt(f.value) : String(f.value)) : '—'; };
  // 每一版的定稿原檔存在保險庫（第 43 輪）：表頭的版本號可以下載那一版原檔
  const has = new Set(a.files || []);
  const vh = x => (has.has(x.v) ? `<button type="button" class="link" data-fcf-orig="${esc(String(x.v))}" title="下載 v${x.v} 定稿原檔" ${bind('click', () => fcfOriginal(a, x.v))}>v${x.v} ${svg('download', 11)}</button>` : 'v' + x.v);
  const cmp = cur ? `<table class="fcf-cft fcf-cmp" aria-label="版本比較"><thead><tr><th>欄位</th>${prev ? `<th class="num">${vh(prev)}</th>` : ''}<th class="num">${vh(cur)}</th></tr></thead><tbody>${keys.map(([k, lb]) => { const a1 = prev ? val(prev, k) : null, b1 = val(cur, k); return `<tr class="${prev && a1 !== b1 ? 'off' : ''}"><td>${esc(lb)}</td>${prev ? `<td class="num ssot-dim">${esc(a1)}</td>` : ''}<td class="num"><b>${esc(b1)}</b></td></tr>`; }).join('')}</tbody></table>` : '<div class="ssot-empty">還沒有讀回的版本</div>';
  // 定稿封存（26k · Owner #89）：「已確認」那一筆封進保險庫的原檔，負責人可下載（重製＝原檔不在保險庫時依確認值重製）
  const sealBtn = h => ((h.status === 'confirmed' || h.status === 'sealed') && h.seal && /^[a-f0-9]{64}$/.test(String(h.seal.sha256 || '')) && isOwner()
    ? ` <button type="button" class="link" data-fcf-seal="${esc(String(h.versionSeq))}" title="sha256 ${esc(String(h.seal.sha256).slice(0, 12))}" ${bind('click', () => fcfOriginal(a, 0, h.seal.sha256))}>${svg('download', 11)} 下載定稿原檔${h.seal.source === 'rendered' ? '（重製）' : ''}</button>` : '');
  const hist = (a.history || []).slice().reverse().map(h => `<div class="fl-hr"><span>${esc(fcfName(h.by))}</span><small>${fcfMd(h.at)} · v${esc(String(h.versionSeq))}</small><p>${esc((FCF_HIST[h.status] || h.status) + (h.note ? '：' + h.note : ''))}${sealBtn(h)}</p></div>`).join('');
  return `<h4 class="fl-it">${esc(a.title)}</h4><div class="fl-is">${esc(a.id)} · ${vs.length} 版讀回${prev ? ` · 比較 v${prev.v} 與 v${cur.v}` : ''}</div>${cmp}
    ${hist ? `<h4 class="fl-h4">狀態紀錄（只追加）</h4><div class="fl-hist">${hist}</div>` : ''}${factHistoryHtml(a)}`;
}
/** 下載定稿原檔（保險庫）：負責人每一版；成員只有自己獎金那一份（伺服器再擋，其他一律 404）。 */
async function fcfOriginal(a, v, seal) {
  if (!OP_LIVE) return toast('預覽模式沒有定稿原檔；資料庫模式可下載每一版上傳的原檔');
  const q = new URLSearchParams({ ref: a.id || a });
  if (v) q.set('v', String(v));
  if (seal) q.set('seal', String(seal));
  try {
    const res = await fetch('/api/company/operating/artifacts/file?' + q.toString());
    if (!res.ok) { const j = await res.json().catch(() => ({})); return toast(esc(j.error || '找不到這份文件')); }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const name = decodeURIComponent((cd.match(/filename\*=UTF-8''([^;]+)/) || [])[1] || 'artifact.docx');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = name; link.rel = 'noopener';
    root.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`已下載 ${esc(name)}`);
  } catch { toast('下載失敗，請重試'); }
}
const FCF_HIST = { sealed: '補封存定稿原檔', partial: '部分確認', extracted: '已抽出', confirmed: '已確認', returned: '退回修改', voided: '作廢', superseded: '被新版取代', in_review: '審閱中（AI 草稿送來）' };
function fcfDocsSide(row) {
  const seg = fcfSeg('dSide', [['cf', '逐欄確認'], ['ver', '版本']], '右側面板');
  if (!row) return fcfSide('逐欄確認', 'cf', `${seg}<div class="ssot-empty">選一份文件逐欄確認。</div>`);
  if (S.fcf.dSide === 'ver') return fcfSide('版本', 'ver', seg + fcfVersionsPanel(row.a));
  if (!row.cur) return fcfSide('逐欄確認', 'cf', `${seg}<h4 class="fl-it">${esc(row.a.id)} v${row.v}</h4><div class="fl-note">這是舊的一版（${esc(FCF_ST[row.st].label)}），只能在「版本」看；確認一律對最新一版。</div>`);
  return fcfSide('逐欄確認', 'cf', seg + fcfConfirmPanel(row.a));
}
/** 產生範本／上傳定稿：先選是哪一份（類型、專案、對象或里程碑、期間）。四種：獎金單、預算單、報價單、驗收單（Owner #65）。 */
function fcfDocPop(anchor, mode, preset) {
  if (!isOwner()) return deny();
  const t = S.fcf.pick = Object.assign({ kind: 'bonus', p: (DB.projects[0] || {}).id || '', seat: '', item: '', period: cfMonth() }, S.fcf.pick || {}, preset || {});
  const seats = Object.keys(DB.people || {});
  if (!t.seat) t.seat = (P(t.p) || {}).owner || seats[0] || '';
  const mss = ccMilestones().filter(m => m.projectId === t.p);
  if (t.kind === 'acceptance' && !mss.some(m => m.id === t.item)) t.item = (mss[0] || {}).id || '';
  const sel = (k, opts, lb) => `<label class="fcf-pl"><span>${esc(lb)}</span><select aria-label="${esc(lb)}" data-fcf-pick="${k}" ${bind('change', (event, el) => { t[k] = el.value; if (k === 'p' && t.kind === 'bonus') t.seat = (P(el.value) || {}).owner || t.seat; if (k === 'p') t.item = ''; fcfDocPop(anchor, mode); })}>${opts.map(([v, nm]) => `<option value="${esc(v)}" ${String(v) === String(t[k]) ? 'selected' : ''}>${esc(nm)}</option>`).join('')}</select></label>`;
  const months = [cfMonth(), frMonthAdd(cfMonth(), -1), frMonthAdd(cfMonth(), 1)];
  const body = sel('kind', Object.entries(FL_KINDS).map(([k, d]) => [k, d.label]), '類型') + sel('p', DB.projects.map(p => [p.id, p.t]), '專案')
    + (t.kind === 'bonus' ? sel('seat', seats.map(k => [k, fcfName(k)]), '對象') : '')
    + (t.kind === 'acceptance' ? (mss.length ? sel('item', mss.map(m => [m.id, m.title]), '里程碑') : '<div class="fl-note" data-fcf-noms>這個專案還沒有里程碑：先在專案計畫建立里程碑。</div>') : '')
    + sel('period', months.map(m => [m, cfMonthLabel(m)]), '期間');
  const pick = () => ({ kind: t.kind, p: t.p, seat: t.kind === 'bonus' ? t.seat : '', item: t.kind === 'acceptance' ? t.item : '', period: t.period });
  const blocked = t.kind === 'acceptance' && !t.item;
  const go = mode === 'gen'
    ? `<button type="button" class="btn sm pri" data-fcf-gen-go ${blocked ? 'disabled' : ''} ${bind('click', () => { fbPopClose(); const x = pick(); const ex = (DB.artifacts || []).find(a => a.kind === x.kind && a.p === x.p && (a.seat || '') === x.seat && (a.item || '') === x.item && a.period === x.period && a.st !== 'voided' && a.st !== 'superseded'); flGenerate(x.kind, x.p, x.seat, x.period, ex ? ex.id : '', x.item); })}>${svg('download', 12)} 下載 Word（已填好知道的數字）</button>`
    : `<label class="btn sm pri fl-upl${blocked ? ' off' : ''}" data-fcf-up-go>${svg('upload', 12)} 選定稿（.docx）<input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden ${blocked ? 'disabled' : ''} ${bind('change', (event, el) => { const f = el.files && el.files[0]; el.value = ''; fbPopClose(); if (f) flUpload(pick(), f); })}></label>`;
  fbPopOpen(anchor, `<div class="fb-pop-h">${mode === 'gen' ? '產生範本' : '上傳定稿'}</div><div class="fcf-picks">${body}</div><div class="fl-row">${go}</div>`, 300);
}
function fcfDocsView() {
  const rows = fcfVersionRows();
  const pend = (DB.artifacts || []).filter(a => a.st === 'extracted' || a.st === 'partial').length;
  if (!rows.some(r => r.key === S.fcf.dSel)) S.fcf.dSel = (rows.find(r => r.st === 'pending' || r.st === 'partial') || rows[0] || {}).key || '';
  const sel = rows.find(r => r.key === S.fcf.dSel) || null;
  const acts = `<button type="button" class="btn sm" data-fcf-gen ${bind('click', (event, el) => fcfDocPop(el, 'gen'))}>產生範本</button><button type="button" class="btn sm" data-fcf-up ${bind('click', (event, el) => fcfDocPop(el, 'up'))}>上傳定稿</button>` + fcfSeg('dView', [['table', '表格'], ['time', '時間軸']], '視圖');
  const head = fcfHead('獎金單、預算單、報價單、驗收單：確認過的文件才是事實', pend ? `確認文件 · ${pend} 份待你確認` : '確認文件', acts);
  if (!rows.length) return fcfPage('docs', head + cfEmpty('還沒有確認文件', '按「產生範本」下載系統預設的獎金單、預算單、報價單或驗收單，在 Word 改好後「上傳定稿」，再逐欄確認。', '') + fcfLife(null), '');
  if (S.fcf.dView === 'time') {
    const ev = [];
    (DB.artifacts || []).forEach(a => (a.history || []).forEach(h => ev.push({ a, h })));
    ev.sort((x, y) => String(y.h.at).localeCompare(String(x.h.at)));
    const list = ev.length ? `<div class="fl-time" data-fcf-time><section>${ev.map(({ a, h }) => `<button type="button" class="fl-ti" ${bind('click', () => { S.fcf.dSel = a.id + '@' + (a.v || 0); S.fcf.dView = 'table'; render(); })}><span class="d">${esc(fcfMd(h.at))}</span><span class="t">${esc(FL_KINDS[a.kind].label)} · ${esc(fcfSubject(a))} · v${esc(String(h.versionSeq))}</span><span class="ssot-st muted">${esc(FCF_HIST[h.status] || h.status)}</span></button>`).join('')}</section></div>` : '<div class="ssot-empty">還沒有紀錄</div>';
    return fcfPage('docs-time', head + list, '');
  }
  const table = ssotTable({
    id: 'fcfDocs', label: '確認文件', selected: S.fcf.dSel,
    rows,
    cols: [
      { k: 'kind', label: '文件', type: 'text', w: '18%', get: r => FL_KINDS[r.a.kind].label },
      { k: 'subj', label: '對象', type: 'text', get: r => fcfSubject(r.a) },
      { k: 'period', label: '期間', type: 'text', w: '18%', get: r => fcfPeriodLabel(r.a) },
      { k: 'v', label: '版本', type: 'text', w: '10%', get: r => 'v' + r.v },
      { k: 'st', label: '狀態', type: 'status', w: '18%', get: r => FCF_ST[r.st] }
    ],
    onRow: row => { S.fcf.dSel = row.key; S.fcf.dSide = 'cf'; render(); }
  });
  return fcfPage('docs', head + table + fcfLife(sel), fcfDocsSide(sel));
}
/* 獎金單抽屜（原型寫死 BS-2026-09-003／PRJ-2026-004）→ 讀確認文件（RES-048 ART-4）。 */
DRAWERS.bonus = id => {
  const p = P(id);
  const docs = (DB.artifacts || []).filter(a => a.kind === 'bonus' && a.p === id && a.st !== 'voided');
  const m = cfMonth();
  const eff = p && p.owner ? flEff('bonus.amount', id, p.owner, m, bonus(id)) : null;
  return {
    crumb: '獎金單', title: p ? '專案獎金 · ' + p.t : '專案獎金', sub: docs.length ? docs.map(a => a.id + ' v' + a.v).join('、') : '還沒有獎金單',
    body: `<div class="fields">${eff ? fld('專案獎金', `${nt(eff.value || 0)} ${eff.source === 'confirmed' ? '<span class="fl-src ok">已確認</span>' : eff.source === 'system' ? '<span class="fl-src sys">試算（獎金單待確認）</span>' : '<span class="fl-src none">沒有資料</span>'}`) : ''}
      ${isOwner() ? docs.map(a => fld(a.id, `${esc(FCF_ST[a.st === 'extracted' ? 'pending' : a.st === 'partial' ? 'partial' : a.st === 'confirmed' ? 'confirmed' : a.st === 'returned' ? 'returned' : a.st === 'superseded' ? 'superseded' : 'editing'].label)} · v${a.v}`)).join('') : ''}</div>`,
    foot: isOwner() ? `<button class="btn pri" ${bind('click', () => { closeDrawer(true); const a = docs[0]; if (a) S.fcf.dSel = a.id + '@' + (a.v || 0); cfGo('docs'); })}>開確認文件</button>` : ''
  };
};
/** 交易抽屜的「連動 · 獎金單」改讀確認文件（source-patches 只換那一行）。 */
function fcfTxnBonusLink(t) {
  if (!t || !t.p || !String(t.p).startsWith('PRJ') || !isOwner()) return '';
  const a = (DB.artifacts || []).find(x => x.kind === 'bonus' && x.p === t.p && x.st !== 'voided' && x.st !== 'superseded');
  if (!a) return '';
  return fld('連動', `<span class="lnk" ${bind('click', () => peek('bonus', t.p))}>獎金單 ${esc(a.id)}</span>`);
}

/* ==================================================================
   F-26 成員的金流：我的報帳＋我的薪資試算
   ================================================================== */
function fcfReimbWait(r) {
  if (!r) return { label: '你要補', tone: 'warn' };
  if (r.st === '待送') return r.steps && r.steps.returned ? { label: '退回補件', tone: 'danger' } : { label: '你要送出', tone: 'warn' };
  if (r.st === '已送') return { label: '等' + fbGiven('yz') + '核准', tone: 'pri' };
  if (r.st === '已核') return { label: '已核准 · 等付款', tone: 'warn' };
  return { label: '已付款' + (r.steps && r.steps.paid ? ' ' + fbMd(r.steps.paid.at) : ''), tone: 'ok' };
}
function fcfDots(i, r) {
  const s = (r && r.steps) || {};
  const at = j => (j === 1 ? s.sent : j === 2 ? s.approved : j === 3 ? s.paid : null);
  const tip = RSTEPS.map((k, j) => `<div class="fl-tip-r"><span>${esc(k)}</span><b>${at(j) && at(j).at ? esc(String(at(j).at)) : j < i ? '已過' : '—'}</b></div>`).join('');
  return `<span class="fcf-dots" tabindex="0" aria-label="進度 ${Math.min(i + 1, 4)} / 4" ${flTip(`<b>狀態軸</b>${tip}`)}>${RSTEPS.map((k, j) => `<i class="${j < i ? 'done' : j === i ? 'now' : ''}"></i>`).join('')}</span>`;
}
function fcfMyReimbRows() {
  const mine = DB.reimb.filter(r => r.who === DB.me);
  const drafts = cfDrafts();
  const since = r => { const s = r.steps || {}; const x = r.st === '已送' ? s.sent : r.st === '已核' ? s.approved : null; return r.st === '已付' ? null : fbDays((x && x.at) || r.d); };
  const out = [];
  // 四顆點＝送出、核准、付款、拿回：亮著的那一顆是「現在在等」的那一步（after 圖：等核准＝第 3 顆、等付款＝第 4 顆、已付＝全滿）
  mine.filter(r => r.st === '已送' || r.st === '已核').forEach(r => out.push({ key: r.id, group: 'move', r, d: r.d, t: r.t, amt: r.amt, i: r.st === '已送' ? 2 : 3, wait: fcfReimbWait(r), days: since(r) }));
  mine.filter(r => r.st === '已付').forEach(r => out.push({ key: r.id, group: 'paid', r, d: r.d, t: r.t, amt: r.amt, i: 4, wait: fcfReimbWait(r), days: null }));
  mine.filter(r => r.st === '待送').forEach(r => out.push({ key: r.id, group: 'draft', r, d: r.d, t: r.t, amt: r.amt, i: 0, wait: fcfReimbWait(r), days: null }));
  drafts.filter(x => !x.reimb).forEach(x => out.push({ key: x.id, group: 'draft', x, d: x.d, t: x.t, amt: x.amt, i: 0, wait: { label: '你要補', tone: 'warn' }, days: null }));
  return out;
}
function fcfMyPayRow(m) {
  const p = (DB.payroll || []).find(x => x.who === DB.me);
  if (!p) return null;
  const x = flPersonBonus(DB.me, m);
  const ms = ccBonusMilestones().length ? ccMilestoneBonus(DB.me) : p.milestone || 0;
  return { p, x, ms, total: (p.base || 0) + (p.overtime || 0) + x.value + ms };
}
function fcfMyPaySection(m) {
  const row = fcfMyPayRow(m);
  if (!row) return `<section class="fl-sec" data-fcf-mypay><h4>我的薪資試算 · ${Number(m.slice(5))} 月</h4><div class="ssot-empty">負責人還沒有建立你的薪資試算。</div></section>`;
  const { p, x, ms, total } = row;
  const bonusCell = x.src === 'confirmed'
    ? `<b class="fl-num">${nt(x.value)}</b> <span class="fl-src ok">已確認${x.conf && x.conf.self ? ' · 自核' : ''}</span>${x.conf && x.conf.src === 'artifact' && x.conf.a ? ` <button type="button" class="link" data-fcf-myorig aria-label="下載我的獎金單原檔" title="下載我的獎金單原檔" ${bind('click', (event) => { event.stopPropagation(); fcfOriginal(x.conf.a, x.conf.v); })}>${svg('download', 12)}</button>` : ''}`
    : x.ps.length ? `<b class="fl-num">${nt(x.value)}</b> <b>試算（獎金單待確認）</b>` : '<span class="fl-src none">沒有資料</span>';
  const tip = x.src === 'confirmed' ? `以確認的獎金單為準（${esc(x.conf && x.conf.label || '')}）` : '還沒有確認的獎金單：系統數字只是參考，確認後改顯示確認值';
  const table = ssotTable({
    id: 'flPeople', label: '我的薪資試算', keyNav: false,
    rows: [{ key: DB.me, title: fcfName(DB.me) }],
    cols: [
      { k: 'base', label: '固定', type: 'html', get: () => `<span class="fl-num">${nt(p.base || 0)}</span>` },
      { k: 'ot', label: '加班', type: 'html', get: () => `<span class="fl-num">${nt(p.overtime || 0)}</span>` },
      { k: 'bonus', label: '專案獎金', type: 'html', get: () => `<span class="fcf-mybonus" tabindex="0" data-fcf-mybonus ${flTip(esc(tip))}>${bonusCell}</span>` },
      { k: 'ms', label: '里程碑', type: 'html', get: () => `<span class="fl-num">${nt(ms)}</span>` },
      { k: 'pay', label: '應付', type: 'html', get: () => `<b class="fl-num">${nt(total)}</b>` }
    ]
  });
  return `<section class="fl-sec" data-fcf-mypay><h4>我的薪資試算 · ${Number(m.slice(5))} 月</h4>${table}
    <div class="fl-note">獎金以確認的獎金單為準；看不到別人的薪資、公司整體數字與帳本</div></section>`;
}
function fcfMyReimbView() {
  const rows = fcfMyReimbRows();
  const owe = rows.filter(r => r.group === 'move').reduce((a, r) => a + (Number(r.amt) || 0), 0);
  const acts = `<button type="button" class="btn sm pri" data-fcf-camera ${bind('click', () => { cfGo('inbox'); setTimeout(() => cfPick(true, cfIngest), 0); })}>${svg('camera', 12)} 拍照</button>`;
  const groups = [{ k: 'move', label: '在途' }, { k: 'paid', label: '已付款' }, { k: 'draft', label: '草稿' }];
  const table = rows.length ? ssotTable({
    id: 'fcfMine', label: '我的報帳', groups, keyNav: false,
    rows: rows.map(r => ({ ...r, title: r.t })),
    cols: [
      { k: 'd', label: '日期', type: 'html', get: r => esc(fcfDay(r.d)) },
      { k: 't', label: '項目', type: 'text', get: r => r.t },
      { k: 'amt', label: '金額', type: 'html', get: r => (r.amt != null && r.amt !== '' ? `<span class="fl-num">${nt(r.amt)}</span>` : `<button type="button" class="cf-gap" data-fcf-fill="${esc(r.key)}" ${bind('click', (event) => { event.stopPropagation(); cfGo('inbox'); })}>${svg('plus', 11)} 金額</button>`) },
      { k: 'prog', label: '進度', type: 'html', get: r => fcfDots(r.i, r.r) },
      { k: 'wait', label: '現在在等', type: 'status', get: r => r.wait },
      { k: 'days', label: '', type: 'html', get: r => (r.days != null ? `<span class="ssot-dim">${r.days} 天</span>` : '') }
    ],
    onRow: row => { if (row.group === 'draft') cfGo('inbox'); }
  }) : `<div class="ssot-empty">還沒有報帳。自己代墊的費用，從收件匣交出來就會出現在這裡。</div>`;
  return fcfPage('mine', fcfHead('只有你自己的單與薪資', owe ? `我的報帳：還有 ${nt(owe)} 沒拿回` : '我的報帳：都拿回來了', acts) + table + fcfMyPaySection(cfMonth()), '');
}
function fcfMyPayView() {
  const m = flHM();
  const prev = frMonthAdd(cfMonth(), -1);
  const seg = `<span class="ssot-seg fb-seg fl-seg" role="tablist" aria-label="月份">${[cfMonth(), prev].map(x => `<button type="button" role="tab" data-fl-month="${x}" aria-selected="${m === x}" class="${m === x ? 'on' : ''}" ${bind('click', () => { S.fl.hM = x; render(); })}>${Number(x.slice(5))} 月</button>`).join('')}</span>`;
  const row = fcfMyPayRow(m);
  return fcfPage('mypay', fcfHead('只有你自己的薪資（不付款）', row ? `我的薪資：應付 ${nt(row.total)}` : '我的薪資', seg) + fcfMyPaySection(m), '');
}
{
  const baseMine = cfMineView;
  cfMineView = function () { return isOwner() ? baseMine() : fcfMyReimbView(); };
  const basePeople = ccPeoplePane;
  ccPeoplePane = function () { return isOwner() ? basePeople() : fcfMyPayView(); };
}

/* ==================================================================
   P-19 專案財務（負責人）：確認層｜瀑布圖｜交易（唯讀）
   ================================================================== */
function fcfProjRows(p) {
  const id = p.id;
  const tx = projTxns(id);
  const real = tx.filter(t => !t.pass);
  const inc = real.filter(t => t.amt > 0);
  const byCat = {};
  real.filter(t => t.amt < 0).forEach(t => { const c = t.cat || '未分類'; (byCat[c] = byCat[c] || { v: 0, n: 0 }); byCat[c].v += t.amt; byCat[c].n += 1; });
  const pass = tx.filter(t => t.pass);
  const m = cfMonth();
  const rows = [];
  const sysRow = (key, label, v, src) => ({ key, label, eff: v == null ? { value: null, source: 'none' } : { value: v, source: 'system', system: v }, sys: v, src });
  rows.push(sysRow('income', '未稅收入', inc.length ? inc.reduce((a, t) => a + t.amt, 0) : null, inc.length ? `帳本 ${inc.length} 筆` : '沒有入帳'));
  Object.entries(byCat).forEach(([c, x]) => rows.push(sysRow('cat:' + c, c, x.v, `帳本 ${x.n} 筆`)));
  rows.push({ key: 'pass', label: '代收代付（排除）', pass: pass.reduce((a, t) => a + t.amt, 0), n: pass.length, src: '§9.3' });
  rows.push(sysRow('gross', '可分配毛利', real.length ? gross(id) : null, '收入 − 扣除項'));
  const sysB = Number(p.budget) > 0 ? Number(p.budget) : null;
  const be = flEff('budget.projectBudget', id, null, null, sysB);
  const bp = flPending('budget', id, '', '');
  rows.push({ key: 'budget', label: '專案預算', eff: be, sys: sysB, pend: be.source !== 'confirmed' ? bp : null, src: be.source === 'confirmed' ? be.fact.label : bp ? `預算單 v${bp.v} 待確認` : sysB != null ? '專案設定' : '沒有預算單' });
  if (p.owner) {
    const sys = bonus(id);
    const e = flEff('bonus.amount', id, p.owner, m, real.length ? sys : null);
    const pa = flPending('bonus', id, p.owner, m);
    const doc = (DB.artifacts || []).find(a => a.kind === 'bonus' && a.p === id && a.seat === p.owner && a.period === m && a.st !== 'voided' && a.st !== 'superseded');
    rows.push({ key: 'bonus', label: '專案獎金 · ' + fcfName(p.owner), eff: e.source === 'confirmed' ? e : { ...e, value: null, source: 'none' }, sys: real.length ? sys : null, pend: pa, waitDoc: e.source !== 'confirmed', src: e.source === 'confirmed' ? e.fact.label : doc ? `獎金單 v${doc.v} ${FCF_ST[doc.st === 'extracted' ? 'pending' : doc.st === 'partial' ? 'partial' : doc.st === 'returned' ? 'returned' : doc.st === 'confirmed' ? 'confirmed' : 'editing'].label}` : '還沒有獎金單', doc });
  }
  // 第 43 輪（Owner #65／#67）：報價單、驗收單的確認值只拿來對照（合約總額、已確認預算、里程碑與期款），只顯示差額、不改其他資料
  const live = a => a.st !== 'voided' && a.st !== 'superseded';
  const docLabel = d => `${FL_KINDS[d.kind].label} v${d.v} ${FCF_ST[d.st === 'extracted' ? 'pending' : d.st === 'partial' ? 'partial' : d.st === 'returned' ? 'returned' : d.st === 'confirmed' ? 'confirmed' : 'editing'].label}`;
  const sysQ = flContractTotal(id);
  const qe = flEff('quote.subtotal', id, null, null, sysQ);
  const qdoc = (DB.artifacts || []).find(a => a.kind === 'quote' && a.p === id && live(a));
  if (qe.source !== 'none' || qdoc) {
    rows.push({ key: 'quote', label: '報價（未稅）', eff: qe, sys: sysQ, sysWhat: '合約未稅總額', budgetCmp: be.source === 'confirmed' ? be.value : null, doc: qdoc, src: qe.source === 'confirmed' ? qe.fact.label : qdoc ? docLabel(qdoc) : '合約總額' });
  }
  ccMilestones().filter(ms => ms.projectId === id).forEach(ms => {
    const terms = flMsTerms(id, ms.id);
    const sysA = terms.length ? terms.reduce((x, t) => x + (Number(t.amount) || 0), 0) : null;
    const ae = flEff('acceptance.amount', id, null, null, sysA, ms.id);
    const adoc = (DB.artifacts || []).find(a => a.kind === 'acceptance' && a.p === id && a.item === ms.id && live(a));
    if (!terms.length && !adoc && ae.source !== 'confirmed') return;
    rows.push({ key: 'acc:' + ms.id, label: '驗收 · ' + ms.title, eff: ae, sys: sysA, sysWhat: '這個里程碑的期款', ms, terms, doc: adoc, src: ae.source === 'confirmed' ? ae.fact.label : adoc ? docLabel(adoc) : `期款 ${terms.length} 期` });
  });
  return rows;
}
function fcfRowKind(r) {
  if (r.pass != null) return 'pass';
  if (r.eff.source === 'confirmed') return r.eff.drift ? 'drift' : 'confirmed';
  if (r.eff.source === 'system') return 'system';
  return 'none';
}
function fcfProjLayer(p) {
  const rows = fcfProjRows(p);
  const kinds = rows.map(fcfRowKind);
  const count = k => kinds.filter(x => (k === 'confirmed' ? x === 'confirmed' || x === 'drift' : x === k)).length;
  const F = [['all', '全部', rows.filter(r => r.pass == null).length], ['confirmed', '已確認', count('confirmed')], ['system', '系統試算', count('system')], ['none', '沒有資料', count('none')], ['drift', '確認後有變動', count('drift')]];
  const list = rows.filter((r, i) => S.fcf.pF === 'all' || (S.fcf.pF === 'confirmed' ? kinds[i] === 'confirmed' || kinds[i] === 'drift' : kinds[i] === S.fcf.pF));
  const chips = `<div class="fcf-chips" role="tablist" aria-label="來源篩選">${F.map(([k, nm, n]) => `<button type="button" role="tab" data-fcf-pf="${k}" aria-selected="${S.fcf.pF === k}" class="fcf-chip${S.fcf.pF === k ? ' on' : ''}" ${bind('click', () => { S.fcf.pF = k; render(); })}>${esc(nm)} ${n}</button>`).join('')}</div>`;
  const effCell = r => {
    if (r.pass != null) return `<span class="ssot-dim">${nt(r.pass)} 不計入</span>`;
    const e = r.eff;
    // 驗收：里程碑還沒完成卻已確認驗收金額 → 列內標出（只對照，不自動改里程碑）
    const msWarn = r.ms && r.ms.state !== 'done' && e.source === 'confirmed' ? ' <span class="fl-src warn" data-fcf-msopen>里程碑未完成</span>' : '';
    if (e.source === 'confirmed') return `<span class="fl-src ok" tabindex="0" ${flTip(`${esc(e.fact.label || '')} · ${esc(fcfName(e.fact.by))} ${fcfMd(e.fact.at)} 確認${e.fact.self ? '（自核）' : ''}`)}>已確認</span> <b class="fl-num">${nt(e.value)}</b>${e.drift ? ' <span class="fl-src warn">確認後有變動</span>' : ''}${msWarn}`;
    if (e.source === 'system') return `<span class="fl-src sys">試算</span> <span class="fl-num">${nt(e.value)}</span>`;
    return `<span class="fl-src none">沒有資料</span>${r.waitDoc ? ' <span>等獎金單</span>' : ''}`;
  };
  const diffCell = r => {
    if (r.pass != null || r.eff.source !== 'confirmed' || r.sys == null) return '<span class="ssot-dim">—</span>';
    const d = r.eff.value - r.sys;
    const extra = r.budgetCmp != null ? `<div class="fl-tip-s">對已確認預算 ${nt(r.budgetCmp)}：${flSigned(r.eff.value - r.budgetCmp)}</div>` : r.terms ? `<div class="fl-tip-s">期款：${r.terms.map(t => `${esc(t.label || '')} ${nt(t.amount)}（${t.st === 'settled' ? '已收' : t.st === 'invoiced' ? '已開票' : '未開票'}）`).join('、') || '沒有'}；里程碑${r.ms && r.ms.state === 'done' ? '已完成' : '未完成'}</div>` : '';
    return flWithin(r.eff.value, r.sys, FL_TOL) ? (extra ? `<span class="ssot-dim" tabindex="0" ${flTip(extra)}>—</span>` : '<span class="ssot-dim">—</span>') : `<span class="fcf-diff" tabindex="0" ${flTip(`確認值 ${nt(r.eff.value)} − 試算 ${nt(r.sys)}（${esc(r.sysWhat || (r.key === 'budget' ? '專案設定的預算' : '帳本算的'))}）${extra}`)}>${flSigned(d)}</span>`;
  };
  const srcCell = r => {
    if (r.key === 'budget' || r.key === 'bonus' || r.key === 'quote' || String(r.key).startsWith('acc:')) {
      const a = r.eff.source === 'confirmed' ? (DB.artifacts || []).find(x => x.id === r.eff.fact.a) || r.doc : r.pend || r.doc;
      if (a) return `<button type="button" class="link" data-fcf-srcdoc="${esc(a.id)}" ${bind('click', (event) => { event.stopPropagation(); S.fcf.pDoc = a.id; S.fcf.pSide = 'docs'; render(); })}>${esc(r.src)}</button>`;
    }
    return `<span class="ssot-dim">${esc(r.src)}</span>`;
  };
  const table = ssotTable({
    id: 'fcfLayer', label: '專案財務確認層', keyNav: false,
    rows: list.map(r => ({ ...r, title: r.label })),
    cols: [
      { k: 'l', label: '項目', type: 'text', get: r => r.label },
      { k: 'eff', label: '有效值', type: 'html', get: effCell },
      { k: 'sys', label: '系統試算', type: 'html', get: r => (r.pass != null ? '<span class="ssot-dim">—</span>' : r.sys == null ? '<span class="ssot-dim">—</span>' : `<span class="fl-num ssot-dim">${nt(r.sys)}</span>`) },
      { k: 'diff', label: '差', type: 'html', get: diffCell },
      { k: 'src', label: '來源', type: 'html', get: srcCell }
    ],
    empty: '沒有符合篩選的項目'
  });
  const g = gross(p.id), rev = revenue(p.id);
  const pct = rev ? Math.round(g / rev * 100) : null;
  return chips + table + `<div class="fl-note" data-fcf-pnote>交易在金流新增與鎖帳；這裡只讀。${pct != null ? `毛利率 ${pct}%，` : ''}獎金 ${Math.min(p.rate || 0, p.cap || 0)}% 乘在可分配毛利上（契約 §9、§10）。</div>`;
}
function fcfProjTxns(p) {
  const tx = projTxns(p.id).slice().sort((a, b) => String(b.d).localeCompare(String(a.d)));
  const table = tx.length ? ssotTable({
    id: 'fcfPTx', label: '本專案交易（唯讀）', keyNav: false,
    rows: tx.map(t => ({ key: t.id, t, title: t.t })),
    cols: [
      { k: 'd', label: '日期', type: 'html', get: r => esc(fcfDay(r.t.d)) },
      { k: 't', label: '摘要', type: 'text', get: r => r.t.t },
      { k: 'cat', label: '類別', type: 'text', get: r => r.t.cat || '—' },
      { k: 'amt', label: '金額', type: 'money', get: r => r.t.amt },
      { k: 'pass', label: '代收付', type: 'html', get: r => (r.t.pass ? '<span class="fl-src warn">代收付</span>' : '') },
      { k: 'v', label: '憑證', type: 'html', get: r => ((r.t.v || []).length ? esc(r.t.v.join('、')) : '<span class="fl-src warn">缺</span>') }
    ],
    onRow: row => { S.fb.lF = 'all'; S.fb.lProj = p.id; S.cfMonth = String(row.t.d || '').slice(0, 7) || S.cfMonth; cfGo('ledger'); }
  }) : '<div class="ssot-empty">這個專案還沒有交易</div>';
  return table + `<div class="fl-row"><button type="button" class="btn sm" data-fcf-toledger ${bind('click', () => { S.fb.lF = 'all'; S.fb.lProj = p.id; cfGo('ledger'); })}>${svg('external', 12)} 到金流帳本新增交易</button></div><div class="fl-note">交易只在金流新增與鎖帳（已結帳月份的規則一樣）；這裡唯讀</div>`;
}
function fcfProjSide(p) {
  const seg = fcfSeg('pSide', [['docs', '確認文件'], ['notes', '備註'], ['ai', svg('sparkles', 12) + ' AI']], '右側面板');
  if (S.fcf.pSide === 'notes') return fcfSide('備註', 'notes', seg + (typeof pmdOvNotes === 'function' ? pmdOvNotes(p, 50) : ''));
  if (S.fcf.pSide === 'ai') return fcfSide('AI', 'ai', seg + (typeof fxFinAiSide === 'function' ? fxFinAiSide() : ''));
  // P-19 右側：預算單、報價單、獎金單、驗收單四種都列（Owner #65）；還沒有的那一種給「產生範本」入口
  const ORDER = ['budget', 'quote', 'bonus', 'acceptance'];
  const docs = (DB.artifacts || []).filter(a => a.p === p.id && a.st !== 'voided').sort((x, y) => ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind) || String(y.period).localeCompare(String(x.period)));
  if (!docs.some(a => a.id === S.fcf.pDoc)) S.fcf.pDoc = (docs.find(a => a.st === 'extracted' || a.st === 'partial') || {}).id || '';
  const stOf = a => (a.st === 'confirmed' ? { label: `v${a.confirmedV} 已確認`, tone: 'ok' } : a.st === 'extracted' ? { label: `v${a.v} 審核中`, tone: 'warn' } : a.st === 'partial' ? { label: `v${a.v} 部分確認`, tone: 'pri' } : a.st === 'returned' ? { label: `v${a.v} 退回修改`, tone: 'muted' } : a.st === 'superseded' ? { label: '已取代', tone: 'muted' } : { label: a.file ? '定稿已上傳' : `v${a.v} 修改中`, tone: 'pri' });
  const sub = a => (a.kind === 'bonus' || a.kind === 'acceptance' ? (a.period || '').replace('-', '–') : '整案') + (a.seat ? ' · ' + fcfName(a.seat) : '') + (a.item ? ' · ' + ((flMsOf(a.item) || {}).title || a.item) : '');
  const list = ORDER.map(k => {
    const mine = docs.filter(a => a.kind === k);
    if (!mine.length) return `<button type="button" class="fcf-dl" data-fcf-pnew="${k}" ${bind('click', (event, el) => fcfDocPop(el, 'gen', { kind: k, p: p.id }))}>${svg('file', 14)}<span>${esc(FL_KINDS[k].label)}</span><em class="ssot-st muted">還沒有 · 產生範本</em></button>`;
    return mine.map(a => { const st = stOf(a); return `<button type="button" class="fcf-dl${a.id === S.fcf.pDoc ? ' on' : ''}" data-fcf-pdoc="${esc(a.id)}" ${bind('click', () => { S.fcf.pDoc = a.id === S.fcf.pDoc ? '' : a.id; render(); })}>${svg('file', 14)}<span>${esc(FL_KINDS[a.kind].label)} · ${esc(sub(a))}</span><em class="ssot-st ${st.tone}">${esc(st.label)}</em></button>`; }).join('');
  }).join('');
  const a = docs.find(x => x.id === S.fcf.pDoc);
  const up = `<div class="fl-row"><button type="button" class="link" data-fcf-pgen ${bind('click', (event, el) => fcfDocPop(el, 'gen', { p: p.id }))}>${svg('download', 12)} 產生範本</button><button type="button" class="link" data-fcf-pup ${bind('click', (event, el) => fcfDocPop(el, 'up', { p: p.id }))}>${svg('upload', 12)} 上傳定稿</button></div>`;
  const detail = a ? `<h4 class="fl-h4">${esc(FL_KINDS[a.kind].label)} · ${esc(sub(a))} · v${a.v}</h4><div class="fl-is">逐欄確認：抽取值 vs 系統試算</div>${fcfConfirmPanel(a, { confirmLabel: '確認並寫入確認層', dlLabel: '下載範本（已預填專案與帳本數字）', noTitle: true })}
    <div class="fl-note">上傳的人不能自己確認金額（maker-checker）；兩人公司可自核但會標「自核」。</div>` : '';
  return fcfSide('確認文件', 'docs', `${seg}<h4 class="fl-it">確認文件</h4>${list}${a ? '' : up}${detail}`);
}
function fcfProjectFinance(p) {
  const view = fcfSeg('pView', [['layer', '確認層'], ['wf', '瀑布圖'], ['tx', '交易']], '視圖');
  const st = p.status ? `<span class="ssot-st ${p.status === '驗收中' ? 'warn' : p.status === '已結案' ? 'ok' : 'pri'}">${esc(p.status)}</span>` : '';
  // 專案名稱與狀態已經在專案頁頭（pm 外殼）：這裡不再畫一次，只留來源說明與視圖列
  void st;
  const head = `<div class="om-head fcf-phead"><div><div class="ssot-cap">每個數字都標來源：已確認（文件或本人）／系統試算（參考）／沒有資料</div></div><div class="fb-acts">${view}</div></div>`;
  let body;
  if (S.fcf.pView === 'wf') body = `<section class="fl-sec" data-fcf-wf><h4>可分配毛利怎麼來 · 每根柱子都來自帳本（系統試算）</h4>${flWaterfall(p.id)}<div class="fl-note">代收代付不計入可分配毛利（§9.3）；獎金 ${Math.min(p.rate || 0, p.cap || 0)}% 乘在可分配毛利上</div></section>`;
  else if (S.fcf.pView === 'tx') body = fcfProjTxns(p);
  else body = fcfProjLayer(p);
  return `<div class="ssot-split open pmd fcf-pfin" data-fcf-page="pfin"><div class="ssot-main">${head}${body}</div>${fcfProjSide(p)}</div>`;
}
{
  const basePmLegacy = pmLegacy;
  pmLegacy = function (oldTab) {
    const p = P(S.proj);
    if (oldTab === 4 && p && !S.pmList && isOwner()) {
      // 沿用專案頁的可見性收斂：負責人本來就看全部，這裡不另外過濾
      return fcfProjectFinance(p);
    }
    return basePmLegacy.apply(this, arguments);
  };
}
