/* ==================================================================
   SSOT 精簡層（PLN-077 · RES-045 提案 A）

   最後載入，只做減法：
   - 標題列只留「模組名＋分頁」：拿掉情境標語與「主操作面：…」設計說明。
     日誌那一格改成只在開始一天之後顯示「08:50 開始」。
   - 拿掉開發用的入口：資料流、設計說明、版本字樣、「介面示例」。
   - 只有原型資料、不會保存的分頁先收起來（容量的流量指標／預測、訊號的對話分析），
     資料與程式都還在，之後要開回來只要從 POLISH_HIDDEN_TABS 拿掉。
   ================================================================== */

/** 收起來的分頁：模組 id → 分頁名稱。分頁索引不動（其他地方用索引跳轉）。 */
const POLISH_HIDDEN_TABS = { capacity: ['流量指標', '預測'], signal: ['對話分析'] };

function polishHiddenTab(wb, i) {
  const w = WB.find(x => x.id === wb);
  const names = POLISH_HIDDEN_TABS[wb];
  return !!(w && names && names.includes(w.tabs[i]));
}

const polishBaseSetTab = setTab;
setTab = function (i) {
  if (polishHiddenTab(S.wb, i)) i = 0;
  return polishBaseSetTab(i);
};

const polishBaseEnhance = enhanceView;
enhanceView = function () {
  polishBaseEnhance();
  // 跳轉進來落在收起來的分頁（例如舊連結）：回到第一個分頁。
  if (polishHiddenTab(S.wb, S.tab)) { setTab(0); return; }
  const names = POLISH_HIDDEN_TABS[S.wb];
  if (names) root.querySelectorAll('#tabs .tab').forEach(b => { if (names.includes(b.textContent.trim())) b.remove(); });

  polishLocalize();

  const scn = $('#wbScn');
  if (scn) scn.textContent = '';
  const rule = $('#wbRule');
  if (rule && !rule.querySelector('.header-extra')) {
    const start = S.wb === 'journal' && typeof jcStartAt === 'function' && space === 'team' ? jcStartAt(DB.me, S.jday) : '';
    rule.textContent = start ? start + ' 開始' : '';
  }
};

const polishBaseRenderRail = renderRail;
renderRail = function () {
  polishBaseRenderRail();
  // 正式資料下「介面示例」是錯的；示例模式由頁面上方的橫幅說明，不必在側欄再講一次。
  root.querySelectorAll('#rail .mode-label').forEach(el => el.remove());
};

// 版本字樣、資料流、設計說明三個入口用 CSS 收起（ssot-polish.css）：其他程式還會寫它們，元素要留著。

/** 原型留下的英文表頭與面板標題：畫面上一律中文，欄位資料不動。 */
const POLISH_TH = { Task: '工作', Project: '專案', Size: '大小', Status: '狀態', Started: '開始', Done: '完成', Age: '天數', Owner: '負責人', ID: '編號' };
function polishLocalize() {
  const inner = $('#inner');
  if (!inner) return;
  inner.querySelectorAll('th').forEach(th => {
    const t = th.textContent.trim();
    if (POLISH_TH[t] && th.children.length === 0) th.textContent = POLISH_TH[t];
  });
  if (S.wb !== 'capacity') return;
  inner.querySelectorAll('.panel-h h3').forEach(h => {
    if (h.textContent.indexOf('Weekly Capacity · ') === 0) h.textContent = h.textContent.slice('Weekly Capacity · '.length);
    else if (h.textContent === '工作項目只要六欄') {
      h.textContent = '工作項目';
      h.parentElement.querySelector('.sub')?.remove();
    }
  });
}
