/* ==================================================================
   設定 · 基礎／個人、佈景切換（新版介面第 25 輪 · docx G-07、G-08、G-10）

   建在第 32 輪的設定三欄（org-seats.source.js：左樹｜內容｜右側）上，只換「基礎」「個人」兩頁的
   內容與右側，另外：
   - G-07 每一列改了就存，存好在那一列標題旁寫「已存到你的帳號」；失敗在那一列寫「沒存成：原因」（不走 toast）。
     佈景五個縮圖、滑過整頁預覽、點一下套用；密度旁邊右側預覽；登入後先到哪裡改成新結構（舊值自動對照）；
     鍵盤快捷鍵一列「查看全部」。
   - G-08 顯示名稱就地文字框、失焦即存、字數 n / 40；日誌預設空間、行事曆同步範圍分段鈕；
     外部帳號只當連結帳號（2026-12-04 決定），連到 訊號 › 我的 LINE 與推播；右側是你的個人設定變更
     （伺服器 operating_personal_events，只回登入者自己的）。
   - G-10 帳號選單的佈景改成縮圖：目前的藍框、滑過的灰框＋整頁即時預覽、移開就回來；點才存。
   - 組織頁加「AI 每日備註」開關（ai.dailyNotes，負責人限定；伺服器只對負責人回傳這個值、也只讓負責人寫）。
   顏色一律走 token（佈景縮圖的色塊是 company-theme.ts 的 --sw-* token），圖示只用 svg()。
   ================================================================== */

I.keyboard ??= '<path d="M10 8h.01M12 12h.01M14 8h.01M16 12h.01M18 8h.01M6 8h.01M7 16h10M8 12h.01"/><rect width="20" height="16" x="2" y="4" rx="2"/>';
I.link2 ??= '<path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><line x1="8" x2="16" y1="12" y2="12"/>';
I.chevronDown ??= '<path d="m6 9 6 6 6-6"/>';

const SP = { saved: {}, err: {}, hoverTheme: '', hoverDens: '', asideTab: 'preview', previewTheme: '' };
/* 標題上那一行「我的設定 · 只影響你自己」（G-07／G-08 after）。 */
if (typeof OS_PAGES !== 'undefined') {
  OS_PAGES.basic.s = '我的設定 · 只影響你自己';
  OS_PAGES.personal.s = '我的設定 · 只影響你自己';
}

/* 登入後先到哪裡：新結構（GLB-10）。舊值（工作台／容量／承諾）自動對照到新位置，伺服器的目錄也收同一組別名。 */
const SP_LANDING_ALIAS = { desk: 'operating', capacity: 'operating', commit: 'project' };
const SP_LANDING_OPTIONS = [
  { value: 'journal', label: '日誌（今天）', ic: 'journal' },
  { value: 'operating', label: '營運（今天）', ic: 'calendar' },
  { value: 'project', label: '專案（所有專案）', ic: 'folder' },
  { value: 'money', label: '金流（依角色）', ic: 'receipt' },
  { value: 'signal', label: '訊號', ic: 'bell' },
  { value: 'ai', label: 'AI', ic: 'bot' }
];
(() => {
  // 介面示例（沒有伺服器目錄）用的那一份也換成新結構。
  const f = DEFAULT_CATALOG.find(x => x.key === 'ui.landingWorkbench');
  if (f) { f.options = SP_LANDING_OPTIONS.map(o => ({ value: o.value, label: o.label })); f.aliases = SP_LANDING_ALIAS; }
})();
function spLandingValue() {
  const v = settingValue('ui.landingWorkbench');
  return SP_LANDING_ALIAS[v] || v || 'journal';
}
/** 新結構的落點：模組＋分頁（金流依角色：負責人帳本、成員收件匣）。 */
function spLandingTarget(v) {
  const tabOf = (wb, name) => { const w = WB.find(x => x.id === wb); const i = w ? w.tabs.indexOf(name) : -1; return i < 0 ? 0 : i; };
  switch (v) {
    case 'operating': return { wb: 'operating', tab: tabOf('operating', '今天') };
    case 'project': return { wb: 'project', tab: 0 };
    case 'money': return { wb: 'money', tab: typeof cfIdx === 'function' ? Math.max(0, cfIdx(isOwner() ? 'ledger' : 'inbox')) : 0 };
    case 'signal': return { wb: 'signal', tab: 0 };
    case 'ai': return { wb: 'ai', tab: 0 };
    default: return { wb: 'journal', tab: 0 };
  }
}
/* 第一次繪製前套用（applyStoredSettings 在較早載入的 extensions 裡跑過一次，那時營運、AI 這些模組還沒註冊）。 */
(() => {
  if (!SETTINGS || space !== 'team') return;
  const t = spLandingTarget(spLandingValue());
  if (t && VIEWS[t.wb] && WB.some(w => w.id === t.wb)) { S.wb = t.wb; S.tab = t.tab; }
})();

/* ------------------------------------------------------------------ */
/* 存一列：成功寫「已存到你的帳號」、失敗寫「沒存成：原因」，都在那一列，不走 toast            */
/* ------------------------------------------------------------------ */
const SP_BUSY = new Set();
async function spSave(key, value) {
  const field = settingField(key);
  if (!field) return false;
  if (field.section === 'org' && !canSeeOrgSettings()) return deny();
  delete SP.err[key];
  if (key === 'ui.density') SP.hoverDens = '';
  if (!SETTINGS) {
    // 介面示例：可以看效果，不存到帳號。
    applySetting(key, value);
    if (key === 'ui.theme') spRepaintMenu();
    SP.saved[key] = 'demo';
    repaintSettings(); render();
    return true;
  }
  const previous = settingValue(key);
  if (previous === value) return true;
  if (SP_BUSY.has(key)) return false;
  SP_BUSY.add(key);
  const bag = SETTINGS[field.section] || (SETTINGS[field.section] = {});
  bag[key] = value; applySetting(key, value); delete SP.saved[key];
  repaintSettings(); spRepaintMenu();
  try {
    const res = await fetch('/api/company/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, value }) });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || '伺服器沒有回應。');
    if (payload.settings) SETTINGS = Object.assign({}, payload.settings, { catalog: SETTINGS.catalog });
    SP.saved[key] = 'ok';
    return true;
  } catch (err) {
    const back = SETTINGS[field.section] || {};
    back[key] = previous; applySetting(key, previous);
    SP.err[key] = String((err && err.message) || '伺服器沒有回應。');
    return false;
  } finally {
    SP_BUSY.delete(key);
    repaintSettings(); spRepaintMenu(); render();
  }
}
function spStatus(key) {
  if (SP.err[key]) return `<span class="sp-st bad" role="alert" data-sp-err="${esc(key)}">沒存成：${esc(SP.err[key])}</span>`;
  if (SP_BUSY.has(key)) return '<span class="sp-st">保存中…</span>';
  if (SP.saved[key] === 'ok') return `<span class="sp-st ok" data-sp-saved="${esc(key)}">${svg('check', 12)} 已存到你的帳號</span>`;
  if (SP.saved[key] === 'demo') return '<span class="sp-st">介面示例 · 沒有存到帳號</span>';
  return '';
}
function spRow(key, label, help, control, extraKey) {
  return `<div class="setrow sp-row" data-sp-row="${esc(key)}"><div class="setrow-k"><b>${esc(label)}${spStatus(extraKey || key)}</b>${help ? `<em>${esc(help)}</em>` : ''}</div><div class="setrow-v">${control}</div></div>`;
}
function spSeg(key, options, cur, hover) {
  return `<div class="seg">${options.map(o => `<button type="button" class="${cur === o.value ? 'on' : ''}" aria-pressed="${cur === o.value}" ${bind('click', () => spSave(key, o.value))}${hover ? ' ' + bind('mouseenter', () => hover(o.value)) + ' ' + bind('mouseleave', () => hover('')) : ''}>${esc(o.label)}</button>`).join('')}</div>`;
}

/* ------------------------------------------------------------------ */
/* G-10 佈景縮圖：滑過整頁預覽（不存）、點一下套用並存                          */
/* ------------------------------------------------------------------ */
function spThemeNow() { return settingValue('ui.theme') || 'glow'; }
function spPreviewTheme(t) {
  SP.previewTheme = t || '';
  paintThemeHost(t || spThemeNow());
  root.querySelectorAll('[data-sp-theme]').forEach(b => b.classList.toggle('hov', !!t && b.dataset.spTheme === t && t !== spThemeNow()));
}
const SP_THEME_HINT = { glow: '柔光 · 白天、長時間書寫', white: '白 · 投影、列印前看版面', orange: '橘 · 暖色、晚上不刺眼', black: '黑 · 夜間、暗的會議室', brand: '品牌 · 對外展示' };
function spThumbs(where) {
  const cur = spThemeNow();
  return `<div class="sp-thumbs" role="radiogroup" aria-label="佈景" data-sp-thumbs="${where}" ${bind('mouseleave', () => spPreviewTheme(''))}>${THEME_CHOICES.map(([t, l]) => `<button type="button" class="sp-th${cur === t ? ' on' : ''}" role="radio" aria-checked="${cur === t}" data-sp-theme="${t}" title="${esc(SP_THEME_HINT[t] || l)}" ${bind('mouseenter', () => spPreviewTheme(t))} ${bind('focus', () => spPreviewTheme(t))} ${bind('blur', () => spPreviewTheme(''))} ${bind('click', () => { SP.previewTheme = ''; spSave('ui.theme', t); })}><span class="sp-sw sw-${t}"><i></i><s></s><u></u></span><span class="sp-tl">${esc(l)}</span></button>`).join('')}</div>`;
}

/* 帳號選單（G-06 的佈景、密度兩列）換成縮圖：外殼的選單照舊，只換那兩列。 */
function spMenuThemeHtml() {
  const dens = S.compact ? 'compact' : 'comfortable';
  const note = SETTINGS ? '存到你的帳號' : '介面示例 · 不存到帳號';
  const err = SP.err['ui.theme'] || SP.err['ui.density'];
  return `<div class="sp-am" data-sp-menu>
    <div class="sp-am-h"><b>佈景</b><span>${esc(note)}</span></div>
    ${spThumbs('menu')}
    <div class="sp-am-r"><span>密度</span>${spSeg('ui.density', [{ value: 'comfortable', label: '寬鬆' }, { value: 'compact', label: '密集' }], dens)}</div>
    ${err ? `<div class="sp-st bad" role="alert">沒存成：${esc(err)}</div>` : ''}
    <div class="sp-am-f">公司頁的四個主題（白 / 橘 / 黑 / 品牌）沿用同一組色彩代號。</div>
  </div>`;
}
const spBaseMenuHtml = accountMenuHtml;
accountMenuHtml = function () {
  const html = spBaseMenuHtml();
  // 外殼那兩列（佈景、密度）的開頭與結尾都是 gs-am-r；換成一整塊縮圖區。
  const start = html.indexOf('<div class="gs-am-r"><span>佈景</span>');
  const densAt = html.indexOf('<div class="gs-am-r"><span>密度</span>');
  if (start < 0 || densAt < 0) return html;
  const end = html.indexOf('<div class="acct-sep">', densAt);
  if (end < 0) return html;
  return html.slice(0, start) + spMenuThemeHtml() + html.slice(end);
};
function spRepaintMenu() {
  const box = root.querySelector('#acctMenu [data-sp-menu]');
  if (!box) return;
  const tmp = doc.createElement('div');
  tmp.innerHTML = spMenuThemeHtml();
  box.replaceWith(tmp.firstElementChild);
}
/* 關掉選單時把預覽收回來（滑過沒點）。 */
const spBaseCloseMenu = closeAccountMenu;
closeAccountMenu = function () { if (SP.previewTheme) spPreviewTheme(''); return spBaseCloseMenu(); };

/* ------------------------------------------------------------------ */
/* G-07 基礎                                                            */
/* ------------------------------------------------------------------ */
function spBasic() {
  const dens = settingValue('ui.density') === 'compact' ? 'compact' : 'comfortable';
  const land = spLandingValue();
  const cur = SP_LANDING_OPTIONS.find(o => o.value === land) || SP_LANDING_OPTIONS[0];
  const landing = `<label class="sp-sel">${svg(cur.ic, 14)}<select aria-label="登入後先到哪裡" ${bind('change', (e, el) => spSave('ui.landingWorkbench', el.value))}>${SP_LANDING_OPTIONS.map(o => `<option value="${o.value}"${o.value === land ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>${svg('chevronDown', 14)}</label>`;
  const keys = `<button type="button" class="sp-pill" data-sp-keys ${bind('click', () => { if (typeof gsShortcuts === 'function') gsShortcuts(); })}>查看全部</button>`;
  return `<div class="setlist sp-list" data-sp-page="basic">
    ${spRow('ui.theme', '佈景主題', '工作台的配色。滑過縮圖就能預覽整頁，點一下套用。', spThumbs('page'))}
    ${spRow('ui.density', '介面密度', '同一畫面要放多少資訊：密集適合對帳與表格，寬鬆適合長時間書寫。', spSeg('ui.density', [{ value: 'comfortable', label: '寬鬆' }, { value: 'compact', label: '密集' }], dens, v => { SP.hoverDens = v; spPaintPreview(); }))}
    ${spRow('ui.landingWorkbench', '登入後先到哪裡', '每天打開系統時的第一個畫面。', landing)}
    ${spRow('keys', '鍵盤快捷鍵', 'J / K 上下、Enter 前往、⌘K 搜尋、C 建立；按 ? 隨時叫出。', keys)}
  </div>`;
}
/* 右側預覽：同一張表在寬鬆與密集下各放幾列（after G-07 ③）。資料只用這個人本來就看得到的名稱。 */
function spPreviewNames() {
  const out = [];
  const push = t => { const s = String(t || '').trim(); if (s && !out.includes(s) && out.length < 7) out.push(s); };
  (DB.projects || []).forEach(p => push(p.t));
  const rh = DB.rhythms || DB.rhythm;
  if (Array.isArray(rh)) rh.forEach(r => push(r && (r.t || r.title)));
  (DB.issues || []).forEach(i => push(i.t));
  while (out.length < 7) out.push('—');
  return out;
}
function spPreviewHtml() {
  const d = SP.hoverDens || (settingValue('ui.density') === 'compact' ? 'compact' : 'comfortable');
  const rows = spPreviewNames().map(n => `<li>${esc(n)}</li>`).join('');
  return d === 'compact'
    ? `<div class="sp-pv" data-sp-preview="compact"><div class="sp-pv-h">密集 · 同一張表多放 40% 列</div><ol class="sp-pv-l dense">${rows}</ol><div class="sp-pv-f">寬鬆：同樣 7 列要多佔 1.4 倍高度</div></div>`
    : `<div class="sp-pv" data-sp-preview="comfortable"><div class="sp-pv-h">寬鬆 · 每列多留一點空間</div><ol class="sp-pv-l">${rows}</ol><div class="sp-pv-f">密集：同一張表多放 40% 列</div></div>`;
}
function spPaintPreview() { const el = root.querySelector('[data-sp-preview]'); if (el) el.outerHTML = spPreviewHtml(); }

/* ------------------------------------------------------------------ */
/* G-08 個人                                                            */
/* ------------------------------------------------------------------ */
function spPersonal() {
  const name = String(settingValue('profile.displayName') || '');
  const nameCtl = `<label class="sp-name"><input type="text" maxlength="40" autocomplete="off" spellcheck="false" placeholder="${esc(VIEWER && VIEWER.defaultName ? VIEWER.defaultName : '例如：宇星')}" value="${esc(name)}" data-sp-name
      ${bind('input', (e, el) => { const c = el.parentElement && el.parentElement.querySelector('.sp-cnt'); if (c) c.textContent = `${[...el.value].length} / 40`; })}
      ${bind('keydown', (e, el) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); el.blur(); } if (e.key === 'Escape') { el.value = String(settingValue('profile.displayName') || ''); el.blur(); } })}
      ${bind('blur', (e, el) => spSave('profile.displayName', el.value.trim()))}><span class="sp-cnt">${[...name].length} / 40</span></label>`;
  const jspace = settingValue('journal.defaultSpace') === 'personal' ? 'personal' : 'team';
  const sync = settingValue('calendar.googleSyncScope') === 'all' ? 'all' : 'mine';
  const ext = `<button type="button" class="os-link sp-ext" data-sp-ext ${bind('click', () => { closeDrawer(); if (space !== 'team' && typeof switchSpace === 'function') switchSpace('team'); if (typeof srGo === 'function') srGo('myline'); else nav('signal', 0); })}>在 訊號 › 我的 LINE 與推播</button>`;
  return `<div class="setlist sp-list" data-sp-page="personal">
    ${spRow('profile.displayName', '工作台顯示名稱', '留空就用預設名稱；會出現在留言與稽核紀錄上。', nameCtl)}
    ${spRow('journal.defaultSpace', '日誌預設空間', '個人空間只有自己看得到；圓展空間輸入即讓團隊看見。', spSeg('journal.defaultSpace', [{ value: 'team', label: '圓展空間' }, { value: 'personal', label: '個人空間' }], jspace))}
    ${spRow('calendar.googleSyncScope', 'Google 行事曆同步範圍', '只同步 @你 或沒有標記任何人（全體）的事件。', spSeg('calendar.googleSyncScope', [{ value: 'mine', label: '只同步與我相關' }, { value: 'all', label: '同步全部' }], sync))}
    ${spRow('external', '外部帳號（LINE / Telegram / Discord）', '只當連結帳號，不用來登入。', ext)}
  </div>`;
}

/* 你的個人設定變更（伺服器只回登入者自己的）。 */
function spFmt(key, v) {
  if (v == null || v === '') return '（空白）';
  const f = settingField(key);
  if (f && f.kind === 'enum') {
    const alias = f.aliases && f.aliases[v];
    const o = (f.options || []).find(x => x.value === (alias || v)) || (key === 'ui.landingWorkbench' ? SP_LANDING_OPTIONS.find(x => x.value === (SP_LANDING_ALIAS[v] || v)) : null);
    return o ? o.label : String(v);
  }
  if (f && f.kind === 'boolean') return v === true ? '開' : '關';
  return String(v);
}
function spWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { short: '—', full: '' };
  const p = n => String(n).padStart(2, '0');
  return { short: `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`, full: `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` };
}
function spChangesHtml() {
  if (!SETTINGS) return '<div class="os-dim">介面示例沒有登入帳號，沒有變更紀錄。</div>';
  const list = (SETTINGS.personalChanges || []).slice(0, 20);
  if (!list.length) return '<div class="os-dim">還沒有改過設定。</div>';
  return `<ol class="sp-chg">${list.map(c => { const w = spWhen(c.at); const short = c.label === '工作台顯示名稱' ? '顯示名稱' : c.label; return `<li data-sp-change="${esc(c.key)}"><time title="${esc(w.full)}">${esc(w.short)}</time><span>${esc(short)}：${esc(spFmt(c.key, c.before))} → ${esc(spFmt(c.key, c.after))}</span></li>`; }).join('')}</ol>`;
}

/* ------------------------------------------------------------------ */
/* 掛進第 32 輪的設定三欄                                                 */
/* ------------------------------------------------------------------ */
const spBaseOsBody = osBody;
osBody = function (sec) {
  if (sec === 'basic') return spBasic();
  if (sec === 'personal') return spPersonal();
  if (sec === 'org') return spOrgAi(spBaseOsBody(sec));
  return spBaseOsBody(sec);
};
const spBaseOsAside = osAside;
osAside = function (sec) {
  if (sec === 'basic') {
    const tab = SP.asideTab === 'log' ? 'log' : 'preview';
    return `<aside class="os-aside sp-aside" data-sp-aside="basic"><div class="sp-tabs" role="tablist"><button type="button" role="tab" class="${tab === 'preview' ? 'on' : ''}" aria-selected="${tab === 'preview'}" ${bind('click', () => { SP.asideTab = 'preview'; repaintSettings(); })}>預覽</button><button type="button" role="tab" class="${tab === 'log' ? 'on' : ''}" aria-selected="${tab === 'log'}" ${bind('click', () => { SP.asideTab = 'log'; repaintSettings(); })}>變更紀錄</button></div>${tab === 'preview' ? spPreviewHtml() : `<div class="sp-ah">你的個人設定變更</div>${spChangesHtml()}`}</aside>`;
  }
  if (sec === 'personal') return `<aside class="os-aside sp-aside" data-sp-aside="personal"><div class="sp-tabs one"><button type="button" class="on" aria-selected="true">變更紀錄</button></div><div class="sp-ah">你的個人設定變更</div>${spChangesHtml()}</aside>`;
  return spBaseOsAside(sec);
};

/* 組織頁：AI 每日備註（負責人限定）。目錄裡是 hidden（工作台其他地方不列），這裡明確畫一列。 */
function spOrgAi(html) {
  if (!canSeeOrgSettings()) return html;
  const field = settingField('ai.dailyNotes');
  if (!field) return html;
  const on = settingValue('ai.dailyNotes') !== false;
  const row = spRow('ai.dailyNotes', 'AI 每日備註', '每天讀一次圓展空間日誌，只寫待確認備註。關掉後當天起不再跑。', spSeg('ai.dailyNotes', [{ value: true, label: '開' }, { value: false, label: '關' }], on));
  // 組織頁是「<div class="setlist">…</div>」＋（負責人席位才有的）席位摘要：插在設定列表最後一列之後。
  const listEnd = html.indexOf('</div><div class="os-sec-h">');
  if (listEnd >= 0) return html.slice(0, listEnd) + row + html.slice(listEnd);
  const close = html.lastIndexOf('</div>');
  return close >= 0 ? html.slice(0, close) + row + html.slice(close) : html + row;
}

/* 切頁、關抽屜時清掉每列的暫時狀態（「已存到你的帳號」只標剛剛那一次）。 */
const spBaseOpenSettings = openSettings;
openSettings = function (sec) { SP.saved = {}; SP.err = {}; SP.hoverDens = ''; return spBaseOpenSettings(sec); };

/* 麵包屑「設定 › 基礎」（after G-07／G-08 頁頂）。 */
const spBaseSettingsDrawer = DRAWERS.settings;
DRAWERS.settings = section => {
  const d = spBaseSettingsDrawer(section);
  const sec = osSections().includes(section) ? section : 'basic';
  return { ...d, crumb: '設定 › ' + ((OS_PAGES[sec] && OS_PAGES[sec].t) || '基礎') };
};

/* 設定不停靠在右側檢查器（營運、專案這些會停靠的頁面也一樣）：設定是整頁，見上面的寬度規則。 */
if (typeof gsPaintInspector === 'function') {
  const spBasePaintInsp = gsPaintInspector;
  gsPaintInspector = function (...a) {
    const top = S.stack[S.stack.length - 1];
    if (!top || top.type !== 'settings' || typeof GS === 'undefined') return spBasePaintInsp(...a);
    const dock = GS.dock;
    GS.dock = false;
    try { return spBasePaintInsp(...a); } finally { GS.dock = dock; }
  };
}
