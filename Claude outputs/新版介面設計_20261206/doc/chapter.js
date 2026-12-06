// ===== 第 7 章（新版）：逐模組、逐子分頁的介面設計 =====
// 注入 base.js 的「附錄 A」之前；沿用 base 的 add／H1／H2／H3／P／B／LP／table／run／C／fs。
{
const RD = '/private/tmp/claude-501/-Users-pzps0964713-Documents-github-self-stucture-v1/50610380-7763-4877-b7af-6a73f202bca0/scratchpad/redesign/';
const JPG = RD + 'doc/jpg/';
const DIMS = JSON.parse(fs.readFileSync(JPG + 'dims.json', 'utf8'));
const ORDER = [['J', '日誌'], ['O', '營運'], ['P', '專案'], ['F', '金流'], ['S', '訊號'], ['A', 'AI'], ['G', '全域外殼']];
const MODS = ORDER.map(([k]) => JSON.parse(fs.readFileSync(RD + 'content/' + k + '.json', 'utf8')));
const DP = [
  ['DP1', '視窗即工作', '一個畫面剛好放得下解決這件事需要的資訊——不多也不少'],
  ['DP2', '表格為主幹', '要比較、篩選、批次處理的東西用表格，欄位有型別，像試算表一樣操作'],
  ['DP3', '鄰近展開', '細節在旁邊展開（列內展開、右側檢查器），不換頁、不開大視窗'],
  ['DP4', 'Hover 與 Popover', '次要資訊懸停即現、狀態與選項用小浮層，不佔版面'],
  ['DP5', '一個主要動作', '每個視窗只有一個主按鈕，其他是次要'],
  ['DP6', '就地修改', '狀態、勾選、備註、日期在列上直接改'],
  ['DP7', '來源可見', '數字與備註標出是人或 AI、已確認或試算'],
  ['DP8', '位置一致', '左＝在哪、上＝怎麼看、右＝發生什麼'],
  ['DP9', '連續不中斷', '批次處理、J／K、處理完自動下一筆、連拍不中斷'],
  ['DP10', '權限即畫面', '只顯示這個人能用的'],
];
const DPN = Object.fromEntries(DP.map(([k, n]) => [k, n]));
let fig = 0;
const FIGS = [];
const IMG = (rel, id, kind, caption) => {
  const key = rel.replace(/^\.?\/?/, '').replace(/\//g, '_').replace(/\.png$/i, '');
  const dims = DIMS[key];
  if (!dims) { add(P(`（缺圖：${rel}）`)); return; }
  fig += 1;
  const no = `圖 7-${fig}`;
  FIGS.push([no, id, kind, caption]);
  const buf = fs.readFileSync(JPG + key + '.jpg');
  const width = 600, height = Math.round(width * dims[1] / dims[0]);
  add(new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 100, after: 30 }, children: [new ImageRun({ type: 'jpg', data: buf, transformation: { width, height }, altText: { title: no, description: caption, name: id } })] }));
  add(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 140 }, children: [run(`${no}【${id}・${kind}】`, { bold: true, size: 19, color: kind === '新版' ? C.accent : '666666' }), run(`　${caption}`, { size: 19, color: '555555' })] }));
};
const txt = (v) => (v == null ? '' : Array.isArray(v) ? v.join('；') : String(v));

add(new Paragraph({ children: [new PageBreak()] }));
add(H1('7. 新版介面：逐模組、逐子分頁'));
add(H2('7.1 怎麼讀這一章'));
add(B('**介面編號**：每個新版介面一個編號，模組代號＋兩位數，例如 `O-03`。代號：J 日誌、O 營運、P 專案、F 金流、S 訊號、A AI、G 全域外殼。討論時說編號就好，例如「O-01 的備註欄」。'));
add(B('**圖號**：每張圖另有圖號「圖 7-N」，標題寫【編號・現行】或【編號・新版】。同一個編號可能有兩張新版圖（第二張是互動：hover、popover、列內展開、手機）。'));
add(B('**現行圖**是正式站程式（`a315fb6e93`）在本機示範模式的實際畫面；**新版圖**是用 Python 依柔光佈景畫的設計圖，畫的是版面、資訊與互動，不是最終視覺。圖上的紅色 ①②③ 對應說明文字。'));
add(B('每個編號都寫：工作情境、現行與問題、**三提案**（A／B／C）、選擇與理由、新版說明、用了哪些設計原則、**功能保留對照**、體驗好在哪、一眼看到什麼、細節怎麼鄰近展開。'));
add(B('**外殼**：全站外殼（側欄、⌘K、通知、空間切換、存檔狀態）以 7.9 的 G 編號為準；各模組的新版圖為了聚焦模組內容，外殼畫法較簡化，兩者衝突時以 G 為準。'));
add(B('**已經決定的不再問**：Owner 12/05 已決定的事（已讀＝打開那一筆、物件連結先開右側、收工檢查只在訊號、成員在金流問 AI 開新對話並釘上那一筆、WIP 改看實況訪談、里程碑誰都能按、獎金與預算以確認文件為準）在各介面照決定畫；設計子 agent 文字中若仍列為待決，以本章 7.12 的待決清單為準。'));
add(B('**現行圖的限制**：本機示範是預覽模式，雲端資料夾（P-11）、AI 對話（A 系列部分）、存檔徽章（G-13）等需要真實資料的畫面，現行圖是最接近的畫面或用示範資料重現，圖說有標。'));
add(H3('黃金原則'));
add(P('Owner：「並不是資訊越少就叫做越簡約，而是資訊符合工作中解決問題所需要的視窗大小在一介面才是黃金原則，然後一些細項作為輔助也很好在鄰近區域展開調閱或是善用 hover 和 pop up」。每個介面都依下表標出用了哪幾條：'));
add(...table(['代號', '原則', '意思'], DP, [0.6, 1.3, 5]));

// 7.2 Owner 要求
add(H2('7.2 Owner 這一輪的要求，新版怎麼回應'));
const reqRows = [];
MODS.forEach((m) => (m.owner_requirements || []).forEach((r) => reqRows.push([m.module, txt(r.req), txt(r.answer), txt(r.ids)])));
add(...table(['模組', '要求', '新版怎麼做到', '介面'], reqRows, [0.7, 2.2, 3.4, 0.9]));

// 7.3～ 各模組
let sec = 3;
const INDEX = [];
for (const m of MODS) {
  add(new Paragraph({ children: [new PageBreak()] }));
  add(H2(`7.${sec} ${m.module}（${m.prefix}）`));
  if (m.module_intro) add(P(m.module_intro));
  const cov = (m.coverage || []).map((c) => [txt(c.old), txt(c.id), txt(c.how)]);
  if (cov.length) {
    add(H3('現行介面全對照（一個都不漏）'));
    add(...table(['現行的分頁／子視圖／抽屜／表單', '新版編號', '怎麼處理'], cov, [3.6, 0.9, 1.6]));
  }
  for (const it of m.interfaces || []) {
    INDEX.push([it.id, it.name, txt(it.old_location), txt(it.new_location)]);
    add(H3(`${it.id}　${it.name}`));
    add(P(`**位置**：現行 ${txt(it.old_location) || '—'} → 新版 ${txt(it.new_location) || '—'}`));
    if (it.job) add(LP('工作情境', it.job));
    (it.cur_imgs || []).forEach((f, i) => IMG(f, it.id, '現行', i === 0 ? `${it.name}・現行${it.cur_note ? '（' + it.cur_note + '）' : ''}` : `${it.name}・現行（續）`));
    if (it.current) add(LP('現行與問題', it.current));
    const props = (it.proposals || []).map((p) => [p.key + (p.key === it.chosen || String(it.chosen).includes(p.key) ? '（選）' : ''), txt(p.name), txt(p.how), txt(p.pros), txt(p.cons)]);
    if (props.length) {
      add(P('**三提案**', { run: {} }));
      add(...table(['', '提案', '怎麼做', '優點', '缺點'], props, [0.55, 1.1, 2.6, 1.5, 1.5], { rowFill: (r) => (r[0].includes('（選）') ? C.ok : undefined) }));
    }
    if (it.why) add(LP(`選 ${it.chosen}`, it.why));
    (it.new_imgs || []).forEach((g) => IMG(g.file, it.id, '新版', g.caption || it.name));
    if (it.design) add(LP('新版介面', it.design));
    if (it.principles && it.principles.length) add(LP('設計原則', it.principles.map((k) => `${k} ${DPN[k] || ''}`).join('、')));
    const fk = (it.functions_kept || []).map((f) => [txt(f.feature), txt(f.new_place), txt(f.status)]);
    if (fk.length) {
      add(P('**功能保留對照**'));
      add(...table(['現行功能', '新版在哪', '處理'], fk, [2.6, 2.6, 1.2], { rowFill: (r) => (/移除/.test(r[2]) ? C.warn : /新增/.test(r[2]) ? C.ok : undefined) }));
    }
    if (it.ux) add(LP('體驗好在哪', it.ux));
    if (it.glance) add(LP('一眼看到', it.glance));
    if (it.details) add(LP('細節怎麼展開', it.details));
  }
  sec += 1;
}

// 全站切換規則、驗證情境、一整晚（沿用上一版第 7 章，重新編號並擴充）
const prev = fs.readFileSync(RD + 'doc/prev-chapter7.js', 'utf8');
const take = (a, b) => prev.slice(prev.indexOf(a), prev.indexOf(b));
add(new Paragraph({ children: [new PageBreak()] }));
eval(take('// ---------- 7.6 切換規則', '// ---------- 7.7 驗證情境').replace("H2('7.6 全站切換規則", `H2('7.${sec} 全站切換規則`));
sec += 1;
const scen = take('// ---------- 7.7 驗證情境', '// ---------- 7.8 一整晚')
  .replace("H2('7.7 要驗證的工作情境')", `H2('7.${sec} 要驗證的工作情境')`)
  .replace("  ['V25', '在專案裡問 AI 並採用提案'", `  ...EXTRA_SCEN,\n  ['V25', '在專案裡問 AI 並採用提案'`);
const EXTRA_SCEN = JSON.parse(fs.readFileSync(RD + 'doc/extra-scenarios.json', 'utf8'));
eval(scen);
sec += 1;
add(H2(`7.${sec} Owner 決定（設計過程中浮現的 31 項，2026-12-06 已決定）`));
add(P('Owner 2026-12-06：「27 可以存在伺服器、30 可以先做，其他按照建議」。下表「決定」欄即定案內容；資料表與權限類依 AGENTS.md §11 已由 Owner 明確核准。'));
add(...table(['模組', '事項', '相關介面', '決定'], JSON.parse(fs.readFileSync(RD + 'doc/decisions.json', 'utf8')), [0.8, 3, 1, 2.6]));
sec += 1;
add(H2(`7.${sec} 跑一整晚之後，你早上會看到什麼`));
add(P('照 §6.3 的排程與本章的介面編號，一晚大約能跑 4～6 輪；不需要你先決定的先跑，碰到要決定的就改做同類、不需要決定的工作，早上一次問你。前提是 §6.2 的 O8 選擇讓它整晚排程（建議先手動跑 3 輪看品質）。'));
add(...table(['預期完成', '對應介面', '你可以怎麼確認', '前提'], [
  ['原型依本章改寫：營運總表、專案總表、詢問與回覆總表、財務節奏表四張主表可以點', 'O-01、P-01、S-01、F-01', '原型逐一打開，對照本章新版圖', 'O1（原型放哪）、O2（授權範圍）'],
  ['四張主表的就地改狀態、備註串（人／AI 分開）、篩選', 'O-02、P-18、S-02、F-02', '原型實際改狀態、加備註', '—'],
  ['日誌並排、每天的節奏與小提示、日期切換', 'J-01、J-02、J-03', '原型日誌，對照圖 J 系列', '—'],
  ['成員視角：每個模組只顯示成員能用的', 'J-16、O-16、P-20、F-26、S-12、A-16', '原型切「成員」', '—'],
  ['量表與證據報告：介面覆蓋 134 個編號、驗證情境 V01～V36 的走查結果', '7.14 介面索引', '早上的量表與報告', '—'],
], [2.6, 1.6, 1.6, 1.4]));
add(P('**一晚不會出現的**：需要新資料表或對外推送的功能（確認文件、AI 記憶、提醒的 LINE 私訊、專案備註、連拍相機頁）——已在 7.12 核准，排進後續輪次；正式站的介面改版——O2 的授權範圍沒定之前，依 AGENTS.md §15 要你指定 REF-003 畫面代號。'));
sec += 1;

add(H2(`7.${sec} 介面索引`));
add(...table(['編號', '介面', '現行位置', '新版位置'], INDEX, [0.6, 1.6, 2, 2]));
add(H2(`7.${sec + 1} 圖表索引`));
add(...table(['圖號', '介面編號', '種類', '內容'], FIGS, [0.7, 0.8, 0.5, 4]));
}
