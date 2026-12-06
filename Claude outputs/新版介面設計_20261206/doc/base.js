// 產生：圓展工作台改版_遷移共構議題與Loop開發計畫_20261205.docx
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType,
  AlignmentType, HeadingLevel, LevelFormat, BorderStyle, Footer, Header, PageNumber, PageBreak,
} = require('docx');

const OUT = process.argv[2];
const issues = JSON.parse(fs.readFileSync(path.join(__dirname, 'issues.json'), 'utf8'));

// ---------- 統計 ----------
const FIXED = new Set(['CASH-05', 'JRN-17', 'SIG-04', 'PROJ-03']); // 程式已完成（SSOT-12、SSOT-13）
const sevCount = (arr) => ({ P0: arr.filter(d => d['嚴重度'] === 'P0').length, P1: arr.filter(d => d['嚴重度'] === 'P1').length, P2: arr.filter(d => d['嚴重度'] === 'P2').length });
const byDim = (dim, excludeFixed) => sevCount(issues.filter(d => d['維度'] === dim && (!excludeFixed || !FIXED.has(d['編號']))));
const byMod = (m) => issues.filter(d => d['模組'] === m);
const total = sevCount(issues);
if (issues.length !== 157 || total.P0 !== 13 || total.P1 !== 88 || total.P2 !== 56) throw new Error('問題清單數字對不上');

// ---------- 樣式 ----------
const FONT = { ascii: 'Arial', hAnsi: 'Arial', eastAsia: 'Microsoft JhengHei', cs: 'Arial' };
const TABLE_W = 9638; // A4 寬 11906 − 左右邊界 1134×2
const C = { head: 'DCE8F5', soft: 'F3F6FA', line: 'BFC7D2', accent: '1A4F8B', ok: 'E3F1E6', warn: 'FDF1DC', bad: 'F9E1E1' };

const run = (t, o = {}) => new TextRun({ text: t, font: FONT, ...o });
function runs(text, base = {}) {
  // 支援 **粗體** 與 `程式碼`
  const out = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(run(text.slice(last, m.index), base));
    const s = m[0];
    if (s.startsWith('**')) out.push(run(s.slice(2, -2), { ...base, bold: true }));
    else out.push(new TextRun({ text: s.slice(1, -1), font: { ascii: 'Courier New', hAnsi: 'Courier New', eastAsia: 'Microsoft JhengHei' }, size: base.size ? base.size - 1 : 19, ...(base.bold ? { bold: true } : {}) }));
    last = m.index + s.length;
  }
  if (last < text.length) out.push(run(text.slice(last), base));
  return out;
}
const P = (text, o = {}) => new Paragraph({ children: runs(text, o.run || {}), spacing: { after: 120, line: 300 }, ...o.para });
const H1 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run(t)] });
const H2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [run(t)] });
const H3 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [run(t)] });
const B = (text, level = 0) => new Paragraph({ numbering: { reference: 'bul', level }, children: runs(text), spacing: { after: 60, line: 290 } });
const N = (text, ref = 'num') => new Paragraph({ numbering: { reference: ref, level: 0 }, children: runs(text), spacing: { after: 60, line: 290 } });
const LP = (label, text) => new Paragraph({ children: [run(label + '：', { bold: true, color: C.accent }), ...runs(text)], spacing: { after: 80, line: 290 }, indent: { left: 240 } });
const Quote = (text) => new Paragraph({
  children: runs(text, { size: 23, bold: true, color: C.accent }), spacing: { before: 120, after: 160, line: 320 },
  indent: { left: 360, right: 360 }, border: { left: { style: BorderStyle.SINGLE, size: 18, color: C.accent, space: 10 } },
});

const border = { style: BorderStyle.SINGLE, size: 4, color: C.line };
const borders = { top: border, bottom: border, left: border, right: border };
function cell(content, width, opts = {}) {
  const lines = Array.isArray(content) ? content : String(content ?? '').split('\n');
  return new TableCell({
    width: { size: width, type: WidthType.DXA }, borders,
    shading: opts.fill ? { fill: opts.fill, type: ShadingType.CLEAR, color: 'auto' } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: lines.map(l => new Paragraph({ children: runs(l, { size: 19, ...(opts.bold ? { bold: true } : {}) }), spacing: { after: 20, line: 260 } })),
  });
}
// widths: 比例陣列，自動換算到 TABLE_W
function table(headers, rows, ratios, opts = {}) {
  const sum = ratios.reduce((a, b) => a + b, 0);
  const w = ratios.map(r => Math.floor(TABLE_W * r / sum));
  w[w.length - 1] += TABLE_W - w.reduce((a, b) => a + b, 0);
  const trs = [new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, w[i], { fill: C.head, bold: true })) })];
  rows.forEach((r) => {
    const fill = opts.rowFill ? opts.rowFill(r) : undefined;
    trs.push(new TableRow({ children: r.map((c, i) => cell(c, w[i], { fill: (opts.firstColFill && i === 0) ? C.soft : fill })) }));
  });
  return [new Table({ width: { size: TABLE_W, type: WidthType.DXA }, columnWidths: w, rows: trs }), new Paragraph({ children: [], spacing: { after: 120 } })];
}
const statusFill = (r) => {
  const s = r[r.length - 1] || '';
  if (/^通過|^已完成|^達成/.test(s)) return C.ok;
  if (/^部分|^未量測|^未開始/.test(s)) return C.warn;
  if (/^未通過/.test(s)) return C.bad;
  return undefined;
};

// ---------- 內容 ----------
const body = [];
const add = (...xs) => xs.flat().forEach(x => body.push(x));

// 封面
add(
  new Paragraph({ children: [], spacing: { before: 2200 } }),
  new Paragraph({ alignment: AlignmentType.LEFT, children: [run('圓展營運工作台「一次一個焦點」改版', { size: 40, bold: true, color: C.accent })], spacing: { after: 160 } }),
  new Paragraph({ children: [run('原型與現行系統的遷移共構議題、Loop 開發環境與成功定義', { size: 30, bold: true })], spacing: { after: 480 } }),
  P('日期：2026-12-05'),
  P('範圍：`/company/operating`（v5 Shadow-DOM 工作台，含個人空間）與「一次一個焦點」可點原型'),
  P('程式基準：`origin/main` `a315fb6e93`（SSOT-14）；第二次稽核基準 `1fe45848a1`'),
  P('依據：原型遷移問題清單 157 項（第二次稽核）、第一次審查 D1～D41、PLN-077、RES-045、RES-042、RES-043、PLN-060、RPT-007'),
  P('狀態：草案，供 Owner 決定 §6.2 的事項後啟動 Loop'),
  new Paragraph({ children: [new PageBreak()] }),
);

// 0 摘要
add(H1('摘要'));
add(P('**最後的成功定義（一句話）**'));
add(Quote('現行正式站的每一筆資料、每一個功能，在「一次一個焦點」新介面都有唯一、點得到、權限與伺服器一致的家；管理數字以人確認的文件為準、實況以本人確認的原話為準，畫面看得出每個數字的來源；15 個評估維度與 G1～G6 全部通過，而且每一項都由自動檢查在每一輪重跑證明。'));
add(...table(['項目', '現在'], [
  ['遷移問題', '157 項（P0 13、P1 88、P2 56）；歸屬：改原型 85、改提案文件 38、既有缺陷 24、要 Owner 決定 10'],
  ['已完成', 'SSOT-9～14 共 6 個 commit 已在 `origin/main`（SSOT-14 即 D18 出勤鎖定）；問題清單裡由程式直接關掉 4 項（CASH-05、JRN-17、SIG-04、PROJ-03），另有 3 項待複核（CASH-11、PROJ-24、PROJ-07）'],
  ['評估維度', '沿用 M1～M11（全部未通過）與 G1～G6（現行站 G1、G3、G5、G6 通過），新增 M12～M15 四個，共 15 個 M 維度'],
  ['原型自洽', '`check-json.cjs` 356 個問題；跨模組轉址／跳轉 98 條，對得上 40、部分 46、缺 9、衝突 3'],
  ['第一次審查基準', '現行功能約 318 項：有位置 78%、部分 14%、遺漏 8%；30 個走查情境走通 5、部分 9、走不通 16'],
  ['要 Owner 決定', '9 項（§6.2），其中 AI-02、JRN-12 是高風險核准，RES-048 §9 Q1～Q8 併入 O3～O7；D18 已完成（SSOT-14）'],
  ['Loop 前 10 輪', '先建量表與持久化原型，再依「角色引擎 → RES-048 前置（ART-0）→ 缺家 P0 → 確認層與訪談資料表 → 獎金單／預算單管線」推進；ART-0～6、ITV-1～6 的排程與等待的 Owner 決定見 §6.3'],
], [1.1, 4]));
add(P('本文件只整理與規劃，沒有改程式、沒有連資料庫。文中數字都來自問題清單、稽核原始資料與 commit；沒有依據的效益標「待量測」並寫明量法。'));
add(new Paragraph({ children: [new PageBreak()] }));

// 1 共構議題
add(H1('1. 共構議題整理'));
add(H2('1.1 範圍與基準'));
add(B('**原型**：「一次一個焦點」可點原型（六個模組＋全域外殼），資料在 `modules/*.json`，引擎 `site/app.js`（382 行），由 `build.cjs` 組成 `site/data.js`。目前放在另一個工作階段的暫存目錄 `ui-proposal/`，不是 repo，也不是持久位置（見風險 K1）。'));
add(B('**現行系統**：正式站 `/company/operating`。程式基準是 `origin/main` 的 `a315fb6e93`（SSOT-14）；本機 `main` checkout 停在 `65bb0aade3`，和 `origin/main` 分岔（本機多 1 個、少 89 個 commit，12/05 查），讀文件與程式時要以 `origin/main` 為準。'));
add(B('**「共構」的意思**：同一個議題，原型（決定新介面長什麼樣）和現行系統（真正的規則與資料）都要動，而且要用同一套規則。只修一邊，Owner 會拿錯的畫面做決定，或正式實作照著原型做出會被伺服器拒絕的按鈕。'));
add(B('**計數方式**：「已完成」只算程式端已上線、有檢查證明的項目。程式修好但原型與提案文件還寫舊現況的，原型那一半仍列在 §1.4 的「提案更正」裡。'));

add(H2('1.2 總覽數字'));
const MODS = ['日誌', '營運', '專案', '金流', '訊號', 'AI', '全域'];
add(...table(['模組', 'P0', 'P1', 'P2', '合計', '改原型', '改提案文件', '既有缺陷', '要 Owner 決定'],
  [...MODS.map(m => { const a = byMod(m); const s = sevCount(a); const k = (x) => a.filter(d => d['歸屬'].startsWith(x)).length; return [m, s.P0, s.P1, s.P2, a.length, k('改原型'), k('改提案'), k('既有'), k('要')].map(String); }),
   ['合計', '13', '88', '56', '157', '85', '38', '24', '10']],
  [1.2, 0.6, 0.6, 0.6, 0.7, 0.9, 1.1, 1, 1.2], { firstColFill: true }));
add(P('來源：`原型遷移問題清單_20261205.xlsx`「問題清單」分頁（本文件以腳本重新計數，與簡報的 13／88／56 一致）。'));

add(H2('1.3 已完成（每個 commit 都用 git show --stat 與 commit 訊息核對過）'));
add(...table(['任務', 'Commit', '做了什麼（摘自 commit 訊息）', '驗證（commit 記載）', '對應問題清單', '原型／提案還要同步'], [
  ['SSOT-9', '`06a6bbd980`\n13 檔 +266／−13', '訊號「標記已處理」存成個人設定 `signal.done`；側欄徽章不再把「請你回覆」加兩次；月結 A6／A7 讀對設定名稱；伺服器端出勤與週配置只能本人寫', '`check-existing-fixes` 加進 `ops:check`；`ops:roundtrip` 加守門（拿掉修正 3 項失敗）', '稽核基準之前已上線；SIG-01、CASH-21、SIG-10、OP-02 的「現況寫錯」仍在提案', 'SIG-01、CASH-21 改提案；OP-01 原型的出勤／配置本人限定'],
  ['SSOT-10', '`f3ddfe824f`\n6 檔 +455／−24', 'D19 伺服器寫入守門：交易、銀行明細、薪資試算只限負責人；報帳本人送、核准後鎖；專案只帶領人改、負責人刪或轉移；工作、階段、期、專案硬碟、聊天訊息、推導列各有守門', '`ops:roundtrip` 84/84（新增 41 項），換回修正前 27 項失敗；`ops:check`、build 通過', 'CASH-11、PROJ-24、PROJ-08 部分已修；PROJ-07 前提改變', '提案的角色段改寫為「伺服器已守」並附規則'],
  ['SSOT-11', '`aa08304d9b`\n11 檔 +538／−13', '畫面寫入入口對齊伺服器：合併伺服器現況時不再把作者蓋成目前的人；被拒時換回伺服器內容並顯示「已還原」；成員沒有交易的 # 召喚與新增；階段、專案硬碟限參與者；客戶可見限專案負責人', '`check-operating-persistence` 15/15、`check-write-permissions-ui` 12/12（新），換回舊版各 5 項失敗；`ops:check`、build', '補上 CASH-11、PROJ-24 的前端那一半（待第 1 輪複核後關閉）', '原型的「被拒／已還原」狀態對齊（M6）'],
  ['SSOT-12', '`9573d5d0e9`\n16 檔 +410／−76', '帳本公式只算本列（`evaluateRowFormula()`，改用 MIT 授權的 `@formulajs/formulajs`），舊跨列公式不再重算、金額保持資料庫值；請求打開那一筆才算已讀；日誌 !任務 逾期進確定訊號（`sig-ag-`）', '`check-owner-decisions` 14/14（舊 runtime 7 項失敗）；`ops:check`、tsc、build', '**關閉** CASH-05、JRN-17、SIG-04', '原型帳本拿掉跨列公式；檢查器才寫已讀；訊號列出日誌任務'],
  ['SSOT-13', '`451cbf46ff`\n19 檔 +475／−24（含 migration）', '專案參與者與權限：負責人在專案頁設定不參與／檢視／編輯；雲端資料夾沒參與 403、檢視不能整理、機密檔只給負責人與帶領人；新欄位 `operating_project_profiles.member_access`（JSONB，預設 `{}`）', '`check-project-members` 27/27；`ops:roundtrip` 91/91（舊寫入程式 3 項失敗）；`ops:check`、tsc、build', '**關閉** PROJ-03', 'PROJ-01 原型要有雲端資料夾節點與「成員」設定'],
  ['SSOT-14', '`a315fb6e93`\n12 檔 +539／−17（無 migration）', 'D18 出勤鎖定與更正：負責人發薪後「鎖定 X 月」，解鎖要寫原因，鎖定紀錄只能新增；伺服器拒絕改鎖定月份的時間與相關分配；已確認的週要先「更正」並寫理由才能改；成員只讀得到哪些月份已鎖定', '`ops:roundtrip` 111/111（換回舊版 11 項失敗）；`check-write-permissions-ui` 19/19（舊版 3 項失敗）；`check-store-scope` 17/17；`ops:check`、build。主工作階段回報 Vercel 部署成功；**還沒在正式站實際鎖定過一個月**', 'OP-02 的程式前提已成立（鎖定動作存在）', 'OP-02 提案改寫為「已上線（SSOT-14）」並補更正流程；原型出勤加鎖定／解鎖與更正'],
], [0.8, 1.1, 2.6, 1.8, 1.5, 1.4]));

add(H2('1.4 依根因分組的共構議題'));
add(P('11 個根因來自問題清單「根因」分頁。每一組寫現況、原型的狀態、為什麼兩邊一起建、建議做法。括號內是該組的 P0／P1／P2 數。'));
const groups = [
  {
    t: 'R1 角色與空間：原型的角色引擎只換焦點區塊（18 項：5／10／3）', mods: '全部模組；P0：JRN-01、OP-01、CASH-01、AI-01、GLB-01',
    now: '伺服器是真正的規則：讀取端 `operating-store-scope.ts`（FIN-10）拿掉成員不該拿的列；寫入端 `operating-commands.service.ts` 已有 D19 守門（SSOT-10）；畫面入口已對齊（SSOT-11）；專案參與名單（SSOT-13）；私人日誌物件只給作者（CAI-PRIV-1）。',
    proto: '切到成員時只換焦點、統計、情境三塊（`app.js` 的 RD 只取這三鍵）；列、按鈕、⌘K、條件規則都沒過濾。實跑結果：成員看得到公司層級交易、別人的報帳與薪資、負責人的私人日誌，還能按「標記已付」「調整試算」；⌘K 能跳進負責人帳本；AI 模組兩邊互看未分享的對話。',
    why: '原型是 Owner 評估新介面的依據。原型示範的權限和伺服器不同，Owner 會在錯的畫面上做決定；反過來，照原型實作會出現必然被伺服器拒絕的按鈕，或有人為了讓原型成立去放寬伺服器。',
    fix: '從伺服器規則抽出一張機器可讀的「角色規則表」（每個集合：成員能讀哪些列、能寫哪些欄、本人限定、負責人限定），原型引擎與 `smoke.cjs` 都讀這張表；原型每列補 `owner`／`scope` 欄，動作補 `owner_only`；smoke 加成員禁止字串與禁止按鈕清單。規則表只描述現行伺服器，不新增權限。',
  },
  {
    t: 'R2 提案把現況寫錯或寫舊（10 項：2／4／4）', mods: '營運、訊號、金流、專案、全域；P0：OP-02、SIG-01',
    now: '已上線但提案沒跟上：`signal.done` 已保存（SSOT-9）、A6／A7 會觸發（SSOT-9）、鎖帳凍結欄位與伺服器一致、徽章是整個覆寫、⌘Z 只在日誌編輯器。出勤「發薪後鎖定」已上線（SSOT-14，D18），但提案仍寫成舊的設想、沒有更正流程。',
    proto: '遷移表仍說標記已處理不保存、建議改名「這次先略過」（會倒退已上線修正）；把出勤鎖定寫成現況；成員看金流訊號的現況寫錯。',
    why: '每上線一個修正，提案的「現況」就過期一次。現況寫錯是 P0，因為整個遷移判斷建立在錯的前提上。',
    fix: '定一條 Loop 規則：每個 SSOT commit 在同一輪更新原型 JSON 與提案 md 的現況段與遷移表，並在問題清單把對應編號標「程式已完成／原型已同步」。先做一次批次更正（§6.3 第 8 輪）。',
  },
  {
    t: 'R3 資料或功能沒有家，或有兩個家（10 項：3／6／1）', mods: '專案、AI、全域、日誌、訊號；P0：PROJ-01、AI-04、GLB-03',
    now: '已上線的雲端資料夾（`1fe45848a1`，RES-043／RES-047）、個人空間的個人 AI、goals 等三種資料；收工檢查在日誌與訊號各有入口；月結清單只存在瀏覽器；帳號與空間切換在新外殼沒有位置。',
    proto: '雲端資料夾完全沒有節點；個人 AI 被寫成「不在工作台」；收工檢查有兩個家且內容矛盾；# 召喚的建立表單沒有新位置；成員在金流的「問 AI」沒有落點。',
    why: '「原本的資料與功能要完整遷移」是 Owner 原則 6。沒有家的功能在改版後會消失；兩個家會違反 SSOT。',
    fix: '原型補「檔案」面向的三個節點（雲端資料夾預設／系統上傳／Evidence Repo）與專案「成員」設定；個人空間獨立一棵樹；收工檢查只留 `signal:close` 一個家，日誌只放入口；AI-13 照 Owner 決定：成員在金流按「問 AI」開 AI 模組新對話並釘上該筆。',
  },
  {
    t: 'R4 AI 分段宣稱的能力現行做不到（10 項：1／7／2）', mods: 'AI；P0：AI-03',
    now: 'AI 寫入一律走「提案 → 人在瀏覽器確認」，伺服器只認得既有提案種類；工具組讀得到的資料由 RES-042 工具庫定義；「同一個對話」的狀態綁在 AI 頁。',
    proto: '右側 AI 分段的待確認卡用了伺服器沒有的提案種類（到期日變更、補入帳、訊號標記）；回答讀到工具組讀不到的資料；「自動釘上目前這一筆」多數物件釘不上；在 AI 開完整對話永遠是同一個。',
    why: '這一組是新功能，不是遷移。原型若把新功能畫成既有能力，會讓「遷移完成」的判斷被新功能拖住，也會讓 AI 看起來能做伺服器不允許的寫入。',
    fix: '原型只用現有提案種類（建立工作、狀態變更、建立任務、建立議題），金流不放提案；需要的新種類另列清單，接 RES-042 工具庫分期，每種都標高風險與 Owner 核准。M 維度裡把 R4 項目獨立計數，不擋 M1 的「遷移完成」判定。',
  },
  {
    t: 'R5 現行就有的缺陷，改版前先修（21 項：1／15／5）', mods: '金流 7、日誌 4、專案 4、訊號 2、營運 2、全域 1、AI 1；P0：AI-02',
    now: '金流：一次寫入超過 200 列會卡住後面的保存（CASH-06）、鎖帳檢查只在部分入口（CASH-07）、批次改類別改到所有月份（CASH-08）、Enter 不看組字（CASH-09）、收件金額吃掉小數點與負號（CASH-10）、月結助理用清單外類別（CASH-12）、同一筆算兩次（CASH-13）。日誌：看不到的物件顯示成「已刪除」（JRN-11）、物件權限只擋在前端（JRN-12）、文件段落內 ⌘Z 還原成日誌（JRN-13）、二級標題被轉成物件且丟行（JRN-14）。其他：AI-02 分享前檢查不含金流。',
    proto: '原型把這些缺陷原樣搬過去而沒有標出，或預設它們不存在。',
    why: '這些缺陷在新舊介面都會發生。先在現行系統修好並加「拿掉修正會失敗」的檢查，原型才有正確的現況可以對照，改版也不會把缺陷帶過去。',
    fix: '照 SSOT-9 的模式分批修：金流寫入一批、日誌編輯器一批、輸入與 IME 一批。AI-02、JRN-12 屬權限類，等 Owner 核准（§6.2 O3、O4）；兩項同時是 RES-048 §7 的前置條件（ART-0、ITV-4），不修就不能讓獎金單、預算單或日誌文字進 AI。',
  },
  {
    t: 'R6 細部欄位、動作、檢查器沒畫進原型（13 項：1／8／4）', mods: '專案 6、日誌 2、訊號 2、營運 2、AI 1、全域 1；P0：PROJ-05',
    now: '工作項抽屜有子任務、關聯、Blocker、自訂欄位、刪除；兩張編輯表單；會議有日期、時間、內外部參與者；聊天有頻道清單與唯讀鏡射；回顧有三種檢視。',
    proto: '工作項檢查器只有基本欄位；專案總覽變成一次一件的卡、下一步與期階梯不見；階段沒有檢查器；會議與聊天缺欄位；收工檢查只能一件一件看。',
    why: '細部動作沒有位置就等於遷移後不見（M1）。原型引擎畫不出的地方，Owner 無法評估核心流程。',
    fix: '以現行抽屜與表單欄位為清單，逐一放進檢查器；原型畫不出的標「只標位置」並在 smoke 裡斷言標記存在。兩張表單合併成檢查器的單一欄位集，D29 自訂欄位型別照建議（文字、數字、日期、選項）。',
  },
  {
    t: 'R7 轉址、深連結、跨模組跳轉沒有落點（6 項：0／4／2）', mods: '專案、訊號、全域、營運、金流',
    now: '`global-routes.json` 盤點 98 條跳轉：對得上 40、部分 46、缺 9、衝突 3。專案有 17 處 `nav(\'project\',n)` 沒有逐條落點表。',
    proto: '原型沒有任何跨模組跳轉；GLB-05 規則矛盾（先開檢查器還是直接跳），Owner 已決定「物件連結先開右側細節」。',
    why: '從訊號、AI、通知、日誌物件跳過來是每天的主要動線；落點錯會讓使用者找不到東西，也會把成員帶到看不到的地方。',
    fix: '把 98 條整理成一張落點表（舊入口 → 新模組:視圖 → 檢查器 → 「前往」），原型實作 GLB-05 規則；smoke 逐條點過，落點不存在就失敗。',
  },
  {
    t: 'R8 保存與例外狀態沒設計或與現行不符（7 項：0／3／4）', mods: '訊號、全域、日誌、營運、金流',
    now: '現行有保存中、被拒（SSOT-11 已顯示原因與「已還原」）、衝突合併（SSOT-6）、上傳逾時（SSOT-5）。',
    proto: '上方已有「網路：正常／離線／衝突／被拒」，但 LINE 視圖只有一個狀態；找不到、已結案、權限不足、深連結失敗沒有設計；衝突模型與伺服器不符。',
    why: 'G5、G6 要求「不會永遠轉圈」「內容不會不見」。新介面若沒有對應狀態，正式實作會掉回各自發揮。',
    fix: '定一張 10 種狀態 × 視圖的覆蓋表（空、載入、保存中、未保存、衝突、離線、被拒、過大、權限不足、找不到），字樣直接沿用現行 runtime 的文案。',
  },
  {
    t: 'R9 快捷鍵與輸入規格衝突（8 項：0／3／5）', mods: '訊號、全域、日誌、營運、專案、金流、AI',
    now: '⌘Z 只在日誌編輯器；多處 Enter 沒擋 keyCode 229（IME）；收件匣與帳本的單鍵有衝突。',
    proto: '原型鍵盤行為與現行相反、提案之間互相衝突（⌘Enter、Space、J/K）。第一次審查的建議 D5～D9 尚未寫成登錄表。',
    why: '中文輸入與試算表操作是每天高頻動作；衝突會直接造成誤送或資料錯。',
    fix: '建一張全站快捷鍵登錄表（鍵、範圍、動作、現行位置），D5～D9 定案寫入；所有 Enter 路徑加 `isComposing`／229 檢查並進 `ops:check`。',
  },
  {
    t: 'R10 原型資料、枚舉、名詞與顏色不一致（28 項：0／9／19）', mods: '全部模組',
    now: '現行有固定的狀態枚舉（議題、任務、里程碑）與 tone 語意。',
    proto: '`check-json.cjs` 356 個自洽問題：空分頁 100、篩出 0 列的篩選籤 64、人名寫死 58、計數對不上 44、列沒有細節 22、引擎不畫的鍵 22、角色規則沒生效 16 等；成員請求方向顛倒；狀態值不是現行枚舉。',
    why: '數字與名詞不一致，Owner 會懷疑整份原型；也會讓 smoke 通過但畫面是錯的。',
    fix: '原型資料改成從現行枚舉與 seed 產生（不寫死）；`check-json.cjs` 接進每輪驗證，問題數只能降不能升；建一張名詞表（同一實體一個名字、一種顏色語意）。',
  },
  {
    t: 'R11 行為規則、計算、連動與現行不一致（26 項：0／19／7）', mods: '日誌、營運、專案、金流、訊號',
    now: '已決定並上線：公式只算本列（CASH-05）、打開才算已讀（JRN-17）、日誌任務逾期進訊號（SIG-04）、專案參與名單（PROJ-03）。已決定並已規劃（RES-048，`b6ca34e803`）：里程碑獎金以確認的獎金單為準（OP-05，決定 2）、期預算以確認的預算單為準並比照 FIN-10（PROJ-08，決定 3）、WIP 等實況由每週實況訪談＋日誌文字判斷（OP-08，決定 10）。尚待落地：檔案來源要列表定（PROJ-04）。',
    proto: '今日議題與收工檢查收錄規則寫錯；議題動作不分建立者；同事日誌換掉畫布（違反畫布永遠是焦點）；已勾稽交易的金額不能改沒畫；潛在訊號在正式站沒有來源卻當主流程。',
    why: '行為規則是新舊介面共用的；原型寫錯，正式實作就會改壞行為。Owner 的新決定也要兩邊同時落地。',
    fix: '每條行為規則寫成「規則 → 現行程式位置 → 檢查腳本」三欄，原型引用規則 id；Owner 決定落地時同一輪更新原型與檢查（照 SSOT-12 的 `check-owner-decisions` 模式）。決定 2、3、10 照 RES-048 的確認層讀取規則（已確認 → 系統試算標「參考」→ 沒有資料）在原型上畫出三種來源，並依 ART／ITV 切片落地（§6.3）。',
  },
];
groups.forEach((g, i) => {
  add(H3(`1.4.${i + 1} ${g.t}`));
  add(LP('模組與重點編號', g.mods), LP('現況', g.now), LP('原型的狀態', g.proto), LP('為什麼兩邊一起建', g.why), LP('建議做法', g.fix));
});

add(H2('1.5 依模組看'));
add(...table(['模組', '問題數', '主要共構議題', '第一個要動的'], [
  ['日誌', '25（P0 1）', '成員視角的畫布與私人日誌、物件伺服器權限（JRN-12）、編輯器缺陷（JRN-13、JRN-14）、畫布永遠是焦點（同事日誌並排）', 'JRN-01（原型）＋ JRN-13／14（現行缺陷）'],
  ['營運', '22（P0 2）', '出勤與配置本人限定（伺服器已守，原型未對齊）、D18 出勤鎖定（已完成，SSOT-14；原型未對齊）、里程碑獎金改讀確認的獎金單、WIP 改由實況訪談判斷（RES-048）', 'OP-01（原型）、OP-02（提案更正）'],
  ['專案', '24（P0 2）', '雲端資料夾的家與參與名單、工作項檢查器欄位、期預算比照 FIN-10、檔案來源表', 'PROJ-01、PROJ-05（原型）'],
  ['金流', '21（P0 1）', '成員視角過濾、鎖帳凍結、寫入批次缺陷 7 項、公式只算本列（已完成）', 'CASH-01（原型）＋金流寫入缺陷批次'],
  ['訊號', '22（P0 1）', '`signal.done` 現況更正、收工檢查只有一個家、跳轉落點、狀態設計', 'SIG-01（提案更正）'],
  ['AI', '22（P0 4）', '角色隔離、分享前檢查不含金流（AI-02）、提案種類對齊伺服器、個人 AI 的家', 'AI-01（原型）、AI-02（待核准）'],
  ['全域', '21（P0 2）', '⌘K 依角色、三種資料的家、轉址表、快捷鍵登錄表、狀態設計', 'GLB-01（原型）、GLB-03（提案）'],
], [0.7, 0.9, 3.4, 1.8], { firstColFill: true }));

add(H2('1.6 還沒做、要 Owner 決定、新功能（分開列）'));
add(H3('A. 已決定、還沒做'));
add(...table(['項目', '來源', '狀態與下一步'], [
  ['原型角色引擎修正（R1）', '處理順序步驟 3', '18 項未動；排第 2、4 輪'],
  ['物件連結先開右側細節（GLB-05）', 'Owner 12/05 決定 6', '原型與提案未落地；排進落點表那一輪'],
  ['「功能 → 檔案來源」表（PROJ-04）', 'Owner 12/05 決定 7', '要列出四件套、交付夾、聊天附件、待整理、時間流上傳各讀雲端或系統'],
  ['成員在金流「問 AI」開新對話（AI-13）', 'Owner 12/05 決定 9', '原型與現行都未做'],
  ['提案文件批次更正（處理順序步驟 2，38 項）', '問題清單', '含 SSOT-9～13 上線後過期的現況'],
  ['現行缺陷（處理順序步驟 0，24 項）', '問題清單', '其中 CASH-11、PROJ-24、PROJ-07 待複核；不需要等改版；權限類兩項要核准'],
], [2.4, 1.4, 3.2], { firstColFill: true }));
add(H3('B. 要 Owner 決定或核准'));
add(...table(['項目', '性質', '說明'], [
  ['AI-02 分享前檢查不含金流', '權限／資料外洩（高風險）', '負責人分享 AI 對話後，成員可能讀到帳。CAI-PRIV-1 已讓共享對話不帶交易，但分享前清單仍不認得金流類物件'],
  ['JRN-12 日誌物件伺服器權限', '權限（高風險）', 'D19 沒涵蓋 `applyDocObject`、`applyComment`、`applyTodayIssue`、`applyDayLog`、`applyRequest`，仍只在前端擋'],
  ['D18 出勤鎖定', '法遵＋伺服器守門', '**已完成**（SSOT-14 `a315fb6e93`，已部署）：不再需要決定；還沒在正式站實際鎖定過一個月'],
  ['確認文件（Artifacts）的規則', '新功能＋金流', 'RES-048 §9 Q1、Q2、Q3、Q6、Q7：PDF 方式、自核、成員看得到什麼、資料表、第一批範本'],
  ['實況訪談的節奏與保留', '新功能＋AI', 'RES-048 §9 Q4、Q5（以及 Q6 資料表）：每週四題與作答窗、原文保留天數'],
  ['Loop 的授權範圍與原型存放位置', '流程', 'AGENTS.md §15 規定沒有 Owner 指定 UI ID 不能改產品畫面'],
], [2.2, 1.6, 3.2], { firstColFill: true }));
add(P('完整選項與建議見 §6.2。'));
add(H3('C. 新功能（不是遷移，不擋「遷移完成」判定）'));
add(...table(['新功能', '依據', '為什麼算新功能'], [
  ['確認文件管線（Artifacts：獎金單、預算單）', 'Owner 12/05 決定 2、3；**RES-048 §5、§8 ART-0～6**', '已規劃：範本產生 → 人修改 → 上傳定稿 → 抽取欄位 → 逐欄確認 → 寫入確認層；資料表與範本待 Owner（Q6、Q7）'],
  ['實況訪談管線（WIP、卡點等）', 'Owner 12/05 決定 10；**RES-048 §6、§8 ITV-1～6**', '已規劃：每週 3～5 分鐘 check-in＋日誌文字＋任務狀態 → AI 依 codebook 編碼成草稿 → 本人確認後才進專案實況與訊號；和研究訪談（RES-042）分開'],
  ['D18 出勤「鎖定本月」與更正', '第一次審查 D18；Owner 已核准', '**已完成**（SSOT-14 `a315fb6e93`）'],
  ['AI 分段的新提案種類（R4）', 'AI-03 等', '伺服器沒有對應提案種類'],
  ['帳本貼上 Excel 預覽、CSV 匯出', 'D14、D15', '現行沒有'],
], [2.2, 2.2, 2.6], { firstColFill: true }));
add(new Paragraph({ children: [new PageBreak()] }));

// 2 Loop 環境
add(H1('2. Loop 開發的目標執行環境'));
add(H2('2.1 目標'));
add(P('建立一條「SSOT 遷移軌」：每一輪從同一張量表選一件最有槓桿的事，做完就用同一組自動檢查證明它成立、沒有倒退，再把證據寫回量表。量表的 15 個 M 維度與 G1～G6 全部通過時停止（見 §3、§4）。'));
add(B('一個真相：問題清單（157 項＋之後新增）是唯一的待辦來源，每項有狀態：未動／程式已完成／原型已同步／已驗證關閉。'));
add(B('一張量表：建議新增 `scorecard` 腳本，把問題清單狀態、`check-json` 結果、轉址表、`ops:check` 與 roundtrip 結果算成 M1～M15、G1～G6 的一頁表。每輪開頭和結尾各跑一次。'));
add(B('兩邊同步：程式改了，同一輪就更新原型與提案；原型改了規則，要能指到現行程式的位置。'));

add(H2('2.2 每一輪的協定'));
add(...table(['環節', '規則'], [
  ['選題', '1) 先跑 `scorecard`，看哪個維度離門檻最遠。\n2) 依序選：未解 P0 → 會擋住別的項目的根因（R1 先於 R10）→ Owner 剛做的決定 → P1 批次。\n3) 每第 3 輪是研究輪（AGENTS.md §5 三輪研究節奏）；每第 5 輪做全站複查並更新量表。\n4) 連兩輪都是文件或證據類，下一輪必須是原型或程式（反重複規則）。\n5) 選題寫進 PLN-060 的 SSOT 列。'],
  ['一輪只做一件', '一件＝一個任務列，可以是同一根因的一批（例如「R1 列與按鈕過濾」），不能跨根因。範圍變大就切成下一輪。'],
  ['驗證', '依改動範圍跑 §2.3 的工具組；程式修正要有「換回舊版會失敗」的證明（SSOT-9～13 都有）。量表任何維度變差就不收工。'],
  ['證據', '證據報告放 `docs/2_agent-input/generated/agent-loop/reports/`，照 MAN-002 的格式；寫明關掉哪些編號、量表前後、驗證指令與輸出。更新 PLN-060、PLN-061、RPT-007。'],
  ['停止條件', '高風險寫入沒有核准；要改 schema 或 migration；權限邊界不清楚；build 失敗且原因不明；同一個阻礙出現兩輪；量表倒退且一輪內修不回；和其他工作階段改到同一批檔案；原型檔遺失。'],
  ['Owner 核准邊界', '金流、權限、對外輸出、刪除有資料的模組、schema 變更、正式站部署、對外 AI 分享，一律先問。可以不問：原型修改、提案文件更正、加檢查腳本、沒有權限語意的現行缺陷修正（例如 IME、計算錯誤）。'],
], [1.1, 5.5], { firstColFill: true }));

add(H2('2.3 驗證工具組'));
add(...table(['工具', '指令', '證明什麼', '何時跑', '現在的基準'], [
  ['型別', '`pnpm exec tsc --noEmit --pretty false`', 'TypeScript 沒壞', '每輪有改程式就跑', 'SSOT-12、13 通過'],
  ['靜態與規則檢查', '`pnpm ops:check`', 'Prisma 結構、命令欄位、runtime、日誌、金流、權限、Owner 決定等 30 多支檢查（含 `check-existing-fixes`、`check-owner-decisions`、`check-project-members`、`check-write-permissions-ui`、`check-operating-persistence`）', '每輪', '全綠（SSOT-13）'],
  ['資料往返與守門', '`pnpm ops:roundtrip`', '在本機拋棄式 Postgres 寫入、讀回、權限拒絕', '動到命令、權限、資料時', '111/111（SSOT-14）'],
  ['產生工作台', '`node scripts/generate-yuanzhan-v5.mjs`', '`runtime.js`／`styles.ts` 依 patch 重新產生（不可手改）', '動到 `*.source.js` 或 patch 時', '—'],
  ['建置', '`pnpm build`', 'Next.js 可以建置', '每輪收工前', '通過（SSOT-13）'],
  ['原型點擊測試', '`node build.cjs && node smoke.cjs`（原型目錄）', '六個模組每個視圖都點得開、檢查器有內容、AI 分段、成員視角', '每輪動到原型時', '0 失敗；但成員斷言只查兩個字串，第 2 輪要加強'],
  ['原型自洽', '`node audit/check-json.cjs > audit/check-json.out.json`', '計數、參照、角色規則、遷移表目標（M11）', '每輪動到原型時', '356 個問題'],
  ['量表（建議新增）', '`node audit/scorecard.cjs`', 'M1～M15、G1～G6 一頁表', '每輪開頭與結尾', '第 1 輪建立'],
], [1, 1.7, 2.3, 1.2, 1.2]));
add(P('本機拋棄式 Postgres 的起法照既有做法（LC_ALL、短 socket 目錄）；自動模式不允許讀正式庫，所以正式站只用部署狀態與未登入探測（頁面 307、`/store` 401）佐證。'));

add(H2('2.4 怎麼接上現有的 heartbeat'));
add(...table(['現有機制', '現況（讀檔所見）', 'SSOT 遷移軌怎麼接'], [
  ['AGENTS.md §5 閉環', '16 步循環、策略審查閘、三輪研究、反重複、阻礙退路', '整套沿用；選題來源限定為問題清單＋PLN-060 的 SSOT 列'],
  ['AGENTS.md §15 heartbeat', '`personal-os-20m-aggressive-launch-loop`，每 10 分鐘，目標 Gate A／B／C，在 `self-stucture-v1-gate-release` worktree 跑；規定 Owner 沒指定 UI ID 不能改產品畫面', '不併進 Gate 的 heartbeat，另開一條軌；要 Owner 給這條軌「`/company/operating` 與原型」的常態授權（§6.2 O2）'],
  ['MAN-002', '循環、停止條件、完成定義、證據報告格式', '每輪證據照 MAN-002；停止條件再加 §2.2 的四條'],
  ['`loop-state.json`', '`updatedAt` 2026-08-31，已到第 227 輪，記錄 Gate 與 launch level', '不改它；建議新增 `docs/2_agent-input/generated/agent-loop/ssot-migration/state.json`（目前輪次、量表快照、下一輪），避免兩條軌互蓋'],
  ['`development-strategy.md`', 'Launch 策略、30 輪路線、每 5 輪複查', '加一節「SSOT 遷移軌」指向本文件與量表；每 5 輪複查也看這條軌'],
  ['Worktree', '主 checkout 常有別的工作階段同時改並推 main', 'Loop 固定在獨立 worktree（例如 `self-stucture-v1-ssot-loop`）跑；每輪開始先 rebase `origin/main`，改到 source 就重新產生 runtime'],
], [1.4, 2.6, 2.6], { firstColFill: true }));

add(H2('2.5 子 agent 分工'));
add(P('每輪最多 3 個子 agent（AGENTS.md §15），彼此不改同一批檔案；主 agent 負責整合、審查、驗證、證據與收工判定。'));
add(...table(['角色', '做什麼', '不做什麼', '交回什麼'], [
  ['盤點／研究', '讀現行程式（`檔案:行號`）與稽核 json，確認這輪要關的編號現況；研究輪查官方文件或開源設計系統', '不改檔', '每個編號的現行證據與修法確認'],
  ['權限與架構審查', '比對改動與伺服器規則表、FIN-10 讀取過濾、D19 守門；判斷是否碰到高風險邊界', '不改檔', '通過／停下來問 Owner 的理由'],
  ['驗證', '跑 §2.3 工具組；寫「換回舊版會失敗」的對照；原型用 Playwright 切負責人與成員兩種視角', '不修程式', '指令、輸出、失敗清單'],
  ['工作者（選用）', '一塊和主 agent 不重疊的修改（例如原型 JSON 的成員區塊）', '不 commit、不 push、不碰別人的檔', 'diff 與自測結果'],
], [1.2, 2.6, 1.4, 1.6], { firstColFill: true }));

add(H2('2.6 每輪產出物'));
add(N('一個任務列（PLN-060 SSOT-n）與它的程式或原型 diff，在 worktree 內 commit。'));
add(N('問題清單更新：關掉的編號、狀態、對應 commit。'));
add(N('量表快照（輪前、輪後），寫進 `ssot-migration/state.json`。'));
add(N('證據報告（MAN-002 格式），PLN-061、RPT-007 各一筆。'));
add(N('若有新的「要 Owner 決定」：一張問題卡，含選項與建議，不在同一輪擅自實作。'));
add(N('若程式要上正式站：部署前列出要 Owner 確認的事項；部署由 Owner 核准。'));
add(new Paragraph({ children: [new PageBreak()] }));

// 3 成功定義
add(H1('3. 最後的成功定義'));
add(Quote('現行正式站的每一筆資料、每一個功能，在「一次一個焦點」新介面都有唯一、點得到、權限與伺服器一致的家；管理數字以人確認的文件為準、實況以本人確認的原話為準，畫面看得出每個數字的來源；15 個評估維度與 G1～G6 全部通過，而且每一項都由自動檢查在每一輪重跑證明。'));
add(P('這句話拆成 8 個構面。構面是「要成立的事」，§4 的維度是「怎麼量它成立了」。其中兩個比例是 Owner 指定的核心指標：**管理數字有確認來源的比例**（C4／M13）與**實況有原話來源的比例**（C7／M14）——依 RES-048，這兩件事是讓系統與真實情境同步、降低管理時間的方法。'));
add(...table(['構面', '成立時的樣子', '對應維度'], [
  ['C1 資料零遺失', '43 種保存集合、每一欄都對得到新位置；存檔仍走同一條命令與稽核', 'M3、G5'],
  ['C2 功能對等', '現行約 318 項功能都有新位置；30 個走查情境全部走通', 'M1、M2、M4'],
  ['C3 權限一致', '成員在新介面看到、能按的，和伺服器給的完全一樣；高風險寫入都在伺服器擋', 'M5、M12'],
  ['C4 管理數字有確認來源', '獎金、預算等管理數字以人確認的文件為準；畫面標示「已確認／系統試算（參考）／沒有資料」，確認後不被自動改掉；一種資料一個家', 'M2、M13'],
  ['C5 一次一個焦點', '標題列只有模組名與分頁、沒有巢狀框、空狀態一句話一個動作、日誌畫布永遠是焦點', 'M7、G1～G4'],
  ['C6 不卡、不掉', '每個按鈕都會結束；換日、斷網、兩個分頁同寫內容都在；所有例外狀態有設計', 'M6、G5、G6'],
  ['C7 實況有原話來源', 'WIP、卡點等實況來自本人確認過的訪談原話與日誌文字，每筆附日期與來源；AI 只編碼成草稿，本人確認才進專案；提案種類對得上伺服器', 'M14、R4 計數'],
  ['C8 可持續證明', '每個修正都有「換回舊版會失敗」的檢查；量表每輪重跑、只升不降', 'M15、M11'],
], [1.4, 4, 1.2], { firstColFill: true }));

// 4 評估維度
add(H1('4. 評估維度'));
add(P('通過規則沿用問題清單「評估維度」分頁：該維度沒有未解決的 P0 與 P1（「部分已修」仍算未解決）。下表的「目前狀態」以稽核數字扣掉程式已完成的 4 項（CASH-05、JRN-17、SIG-04、PROJ-03）。'));
add(H2('4.1 既有維度 M1～M11'));
const dimRows = [
  ['M1', '功能完整遷移', '現行功能盤點中「有新位置且原型點得到或標只標位置」的比例；M1 未解 P0／P1 數', '100%；P0／P1＝0', '第一次審查盤點（約 318 項）、問題清單、`smoke.cjs`', '78% 有位置、14% 部分、8% 遺漏'],
  ['M2', '新位置存在且合理', '遷移表目標不存在或重複的數量；一種資料兩個家的數量', '0；P1＝0', '`check-json`（migration-bad-target 3、migration-cross-dup 2）、問題清單', ''],
  ['M3', '資料對應正確', '原型欄位對不到 store 集合.欄位 ← Prisma 的數量；型別、枚舉、可編輯性不一致數', 'P0／P1＝0', '問題清單、`PERSISTED_COLLECTIONS`（43 種）、`check-json` person-literal', ''],
  ['M4', '行為對等', '狀態機、計算、驗證、鎖帳、副作用不一致的項目；30 個走查情境的走通數', 'P0／P1＝0；情境 30/30（原型限制已標者除外）', '問題清單、審查走查情境、`check-owner-decisions`', '情境走通 5、部分 9、走不通 16'],
  ['M5', '角色與空間', '成員視角出現禁止資料或可按的負責人動作的數量；個人／圓展空間混用數', '0', '`smoke.cjs` 成員斷言（要加強）、角色規則表、問題清單', ''],
  ['M6', '狀態設計', '10 種狀態 × 視圖的覆蓋率', '100% 有設計；P1＝0', '狀態覆蓋表（新建）、問題清單', ''],
  ['M7', '版面原則', '巢狀框、多餘說明字、畫布被收掉的次數', '0；P1＝0', 'G1／G2 檢查、截圖', ''],
  ['M8', '鍵盤、輸入、可及性', '快捷鍵登錄表衝突數；Enter 路徑缺 IME 檢查數', '0', '快捷鍵登錄表（新建）、`ops:check`', ''],
  ['M9', '跨模組連結與深連結', '`global-routes.json` 98 條中「對得上」的比例', '98/98', '`global-routes.json`、smoke 逐條點', '對 40、部分 46、缺 9、衝突 3'],
  ['M10', '一致性與名詞', '名詞表衝突數', 'P1＝0', '名詞表（新建）、問題清單', ''],
  ['M11', '原型資料自洽', '`check-json` 問題數', '0（或逐條標例外）', '`check-json.out.json`', '356 個'],
];
add(...table(['代號', '維度', '怎麼量', '通過門檻', '資料來源', '目前狀態'],
  dimRows.map(r => { const s = byDim(r[0], true); const st = `未通過：P0 ${s.P0}、P1 ${s.P1}、P2 ${s.P2}` + (r[5] ? `；${r[5]}` : ''); return [r[0], r[1], r[2], r[3], r[4], st]; }),
  [0.5, 1, 2, 1.2, 1.6, 1.6], { rowFill: statusFill }));
add(H2('4.2 PLN-077 的 G1～G6'));
add(P('G1～G6 是「打開任一模組第一個畫面」的完成定義，PLN-077 第 1～4 輪已在現行站量過。新介面還沒有實作，所以分兩欄看。'));
add(...table(['代號', '條件', '怎麼量', '門檻', '資料來源', '目前狀態'], [
  ['G1', '標題列只有模組名＋分頁', '逐模組截圖；`#wbScn`／`#wbRule` 顯示狀態', '6 模組全過', 'PLN-077 §1、截圖', '通過（現行站第 1 輪）；新介面未量測'],
  ['G2', '沒有框裡再一個框', '`getComputedStyle` 檢查巢狀邊框', '0 處', '同上', '部分（現行站）；新介面未量測'],
  ['G3', '空狀態一句話＋一個動作', '空資料下截圖', '全部視圖', '同上', '通過（現行站）；新介面未量測'],
  ['G4', '用不到、重複、展示用的介面已移除或收進 ⌘K', 'RES-045 §2 盤點表每列都有處置', '100%', 'RES-045', '部分：需 Owner 決定的合併列在 RES-045 §5'],
  ['G5', '換日、換模組、關分頁、斷網再連內容都在', '自動檢查＋拋棄式 DB 實測', '全過', '`ops:check` 日誌類、roundtrip', '通過（現行站，含 SSOT-6 同日合併）'],
  ['G6', '按鈕送出後一定結束', '每個 busy 旗標有 `finally`、每個 fetch 有逾時', '0 例外', '程式路徑檢查', '通過（現行站第 3 輪補上傳取消）'],
], [0.5, 1.5, 1.8, 0.8, 1.4, 1.9], { rowFill: statusFill }));
add(H2('4.3 補充的維度 M12～M15（與補充理由）'));
add(...table(['代號', '維度', '為什麼要補', '怎麼量', '通過門檻', '資料來源', '目前狀態'], [
  ['M12', '伺服器守門一致', 'M5 只比對原型與現行；SSOT-10 證明畫面上的角色判斷擋不住人，需要獨立量伺服器', '「只在前端擋」的寫入命令數；roundtrip 權限案例數', '0 項只在前端；每條守門都有 roundtrip 案例', '`ops:roundtrip`、`check-write-permissions-ui`、問題清單', '未通過：JRN-12（5 個 apply 函式）、AI-02 待核准；roundtrip 111/111'],
  ['M13', '管理數字有確認來源', 'Owner 12/05 決定獎金與期預算以確認文件為準；M3／M4 只比對現行系統，沒涵蓋外部文件（RES-048 §5）', '管理畫面上來源是「已確認」的數字比例；確認後漂移次數與有沒有進訊號（RES-048 §12）', '第一批（獎金單、預算單）綁定欄位 100% 已確認或明確標「參考」；漂移 100% 進訊號、0 次自動覆寫', '確認層 `ConfirmedFact` 統計（ART-1 後）', '未開始：RES-048 研究完成；ART-1 資料表待 Q6'],
  ['M14', '實況有原話來源', 'Owner 決定 WIP 等「評估實際狀況」的事由 AI 訪談集中記錄、依時序分析，日誌文字是重要一層（RES-048 §6）', 'WIP 與卡點有原話來源的比例；本人確認率；AI 直接寫入次數（RES-048 §12）', '100% 附原話、日期與來源；負責人只看到本人確認過的；AI 直接寫入＝0', '實況觀察 `StatusObservation` 時序（ITV-1 後）', '未開始：ITV-1 資料表待 Q6、ITV-2 待 Q4'],
  ['M15', '回歸防護與證據', 'Loop 自動化要能證明每輪不倒退', '有「換回舊版會失敗」檢查的修正比例；有完整證據報告的輪次比例', '100%', 'commit 訊息、`ops:check`、reports', '通過：SSOT-9～13 5/5 都有'],
], [0.5, 1, 1.8, 1.6, 1, 1.2, 1.4], { rowFill: statusFill }));
add(P('R4（AI 新功能）的 10 項單獨計數，不擋 M1 的「遷移完成」，但要在 C7 構面下追蹤。'));
add(new Paragraph({ children: [new PageBreak()] }));

// 5 預期效益
add(H1('5. 預期效益'));
add(P('原則：有依據的寫數字並註明來源；沒有依據的寫「待量測」與量法。「目標」是成功定義成立時的值，不是預測達成日期。'));
const benefit = (title, rows) => { add(H2(title)); add(...table(['效益', '指標', '現在', '目標', '依據／量法'], rows, [1.5, 1.6, 1.1, 0.9, 2.2])); };
benefit('5.1 Owner', [
  ['少做決定、決定有依據', '未決的 Owner 決定數', '12/05 的 10 項已決定、4 項已落地；新待核准 3 項＋流程 6 項', '0', '問題清單「歸屬」欄；§6.2'],
  ['審查一頁看完', '每輪要讀的材料', '157 列問題清單＋多份報告', '一頁量表＋證據報告', '`scorecard` 建立後即成立'],
  ['審查時間', '每輪 Owner 審閱分鐘', '待量測', '待量測', '每份證據報告記錄 Owner 審閱時間，第 5、10 輪比較'],
  ['管理時間（RES-048 §12）', '每月做獎金單、預算單的時間；每週進度會議時間', '待量測', '待量測', 'RES-048 量法：ART、ITV 上線前後各記兩週'],
]);
benefit('5.2 成員', [
  ['不會看到不該看的', '原型角色與權限錯誤的 P0', '5 項（R1）', '0', '問題清單 R1；smoke 成員斷言'],
  ['正式站越權寫入被擋', 'roundtrip 權限案例', '111/111；換回修正前 SSOT-10 27 項、SSOT-13 3 項、SSOT-14 11 項失敗', '新增守門都有案例', 'commit `f3ddfe824f`、`451cbf46ff`、`a315fb6e93`'],
  ['找得到東西', '常用任務的點擊數與找不到次數', '待量測', '待量測', '用 30 個走查情境，改版前後各計點擊數'],
]);
benefit('5.3 營運', [
  ['功能完整遷移', '現行功能有新位置的比例', '78%（約 318 項）', '100%', '第一次審查盤點'],
  ['情境走得通', '30 個走查情境走通數', '5', '30', '第一次審查走查'],
  ['跳轉不迷路', '98 條跳轉對得上的數量', '40', '98', '`global-routes.json`'],
  ['不卡、不掉', 'G5、G6', '現行站通過', '新介面通過', 'PLN-077 第 1～3 輪'],
]);
benefit('5.4 資料可信度', [
  ['金額不會被悄悄改掉', '跨列公式重算造成的金額變動', '已消除（只算本列）', '維持 0', 'commit `9573d5d0e9`：原本列號每次載入現編，重算會改掉金額'],
  ['原型數字可信', '`check-json` 自洽問題', '356', '0', '`check-json.out.json`'],
  ['數字可信度（RES-048 §12）', '管理畫面上「已確認」來源的數字比例；確認後漂移次數', '0%（確認層未建）', '第一批欄位 100%', 'RES-048 量法：確認層統計（M13）'],
  ['現行缺陷不帶進新版', '既有缺陷（R5）未修數', '21 項（扣 SSOT-9～13 待複核）', '0', '問題清單'],
]);
benefit('5.5 AI 協作', [
  ['AI 不宣稱做不到的事', 'R4 未解項', '10', '0', '問題清單 R4'],
  ['實況同步（RES-048 §12）', 'WIP 與卡點有原話來源的比例；本人確認率；從卡點出現到被處理的天數', '0%（訪談未建）', '原話來源 100%；其餘待量測', 'RES-048 量法：實況觀察時序（M14）'],
  ['AI 不越權', 'AI 直接寫入次數；分享外洩金流', 'AI 寫入已全走提案；AI-02 未修', '0；AI-02 關閉', 'RES-042 §2.1；問題清單 AI-02'],
  ['負擔不加重（RES-048 §12）', 'check-in 完成率、平均作答時間、跳過率', '待量測', '待量測（設計目標每週 3～5 分鐘）', 'RES-048 量法：訪談場次統計'],
]);
add(P('推估（非量測）：P0＋P1 共 101 項，扣掉已完成 3 項後是 98 項，依 11 個根因分批、每輪一批，大約 10～15 輪可讓 M1～M11 達到門檻；依據是「處理順序」分頁的 6 個步驟與根因分組，實際輪數以第 5、10 輪量表為準。'));
add(new Paragraph({ children: [new PageBreak()] }));

// 6 風險、Owner 決定、排程
add(H1('6. 風險、Owner 決定清單、前 10 輪排程'));
add(H2('6.1 風險'));
add(...table(['代號', '風險', '影響', '對策'], [
  ['K1', '原型與稽核資料放在另一個工作階段的 `/private/tmp` 暫存目錄，重開機或清理就消失', '157 項的證據與原型全部遺失', '第 1 輪前由 Owner 決定持久位置（O1），搬移前先掃個資'],
  ['K2', '本機 `main` 和 `origin/main` 分岔；多個工作階段同時推 main', '讀到舊程式、改到別人的檔、rebase 衝突', 'Loop 固定在獨立 worktree，每輪先 rebase；只 commit 自己的檔'],
  ['K3', '原型引擎（382 行）模擬不了寫入、路由、上傳，修原型可能變成「為原型而修」', '投入很多但正式實作仍要重做', '原型只修到「能正確評估」為止；畫不出的標「只標位置」，行為以現行程式＋檢查為準'],
  ['K4', '確認層與訪談需要新增資料表（RES-048 ART-1、ITV-1），第一批範本要 Owner 提供', 'M13、M14 無法開始', '§6.2 O5、O6 一次問清；未核准前先做不需資料表的 ART-0 與原型上的三種來源標示'],
  ['K5', '實況訪談涉及成員的原話', '信任與隱私問題', '照 RES-048 §6：和研究訪談分開；本人確認前只有本人看得到；不做個人分數、排名、情緒推論；原文保留期限（Q5）；上線前告知'],
  ['K6', '高風險項目卡在核准（AI-02、JRN-12）', 'M5、M12 無法通過；也擋住 ART-0、ITV-4', '§6.2 一次問清；未核准前用 fallback 題目，不硬做'],
  ['K7', '正式庫讀不到（自動模式擋）', '「實際使用量」只能從程式推，G4 的刪減判斷可能誤刪常用介面', '用部署狀態、未登入探測與拋棄式 DB 佐證；刪減前請 Owner 確認'],
  ['K8', 'Gate heartbeat 與 SSOT 軌同時跑', 'state 互蓋、選題衝突', '獨立 state 檔；heartbeat 不選 SSOT 軌的任務'],
  ['K9', '文件或原型混進日誌內容或個資', '外洩', '原型只用與正式站同結構的示範資料；commit 前掃描人名與日誌文字'],
], [0.5, 2.2, 1.6, 2.6], { firstColFill: true }));

add(H2('6.2 Owner 決定清單'));
add(P('D18 出勤鎖定已完成（SSOT-14 `a315fb6e93`），不列入待決定。RES-048 §9 的 Q1～Q8 併入下表 O3～O7。'));
add(...table(['#', '要決定的事', '選項', '建議', '影響'], [
  ['O1', '原型與稽核資料搬到哪裡', 'A. repo `docs/2_agent-input/generated/ui-proposal/`；B. 私有 repo；C. 本機持久資料夾', 'A（只放示範資料，搬前掃個資）', '第 1 輪、K1'],
  ['O2', 'SSOT 遷移軌的授權範圍（AGENTS.md §15 要 UI ID）', 'A. 給 `/company/operating`＋原型常態授權，高風險仍逐項問；B. 每輪指定 UI ID', 'A', '全部輪次'],
  ['O3', 'AI-02 分享前檢查不含金流（= RES-048 Q8）', 'A. 分享前清單把金流類列為要確認；B. 金流對話（含月結）一律不能分享', 'B 先上（沒有誤判空間），之後再評估 A', 'ART-0、M5、M12'],
  ['O4', 'JRN-12 日誌物件伺服器權限（= RES-048 Q8）', 'A. 比照 D19：作者才能改刪，議題的 owner／due／doneAt 依既有 agOwned／agCanClose；B. 維持前端', 'A', 'ITV-4、M12'],
  ['O5', '確認層與訪談資料表（RES-048 Q6）', '核准 ART-1、ITV-1 只新增的表；或不核准', '核准（只新增，不改既有表）', 'ART-1～5、ITV-1～6'],
  ['O6', '確認文件規則（RES-048 Q1、Q2、Q3、Q7）', 'PDF 用雲端匯出或 Gotenberg；金額類自核；成員看得到自己的獎金確認值嗎；第一批範本', '雲端匯出；負責人可自核並標「自核」；成員只看自己那一列；請提供現用獎金單、預算單 Word 檔', 'ART-2、3、4、6'],
  ['O7', '實況訪談（RES-048 Q4、Q5）', '每週四題與作答窗；原文保留天數', '週五開、48 小時；保留 90 天，之後只留本人確認的觀察', 'ITV-2、ITV-6'],
  ['O8', 'Loop 節奏', 'A. 先手動觸發 3 輪看品質再排程；B. 直接排程', 'A', '全部輪次'],
  ['O9', '第一次審查 D11～D39 中還沒確認的決定', 'A. 一次確認表；B. 照建議值', 'A（本文件的材料只確認了 D1、D3、D18、D19 與 12/05 的 10 項）', '原型定案'],
], [0.4, 1.6, 2.4, 1.3, 1], { firstColFill: true }));

add(H2('6.3 建議的前 10 輪排程'));
add(P('原型目錄以 `<原型>` 表示（O1 決定後替換）；程式輪在 Loop worktree 內執行。AGENTS.md §5 的三輪研究複查在第 3、9 輪以附帶段落進行（對照 RES-001／002／048 更新量表與 backlog），第 6 輪是完整研究輪；第 5、10 輪全站複查。RES-048 的切片照它 §8 的順序走；Owner 決定沒到，就做同一列的退路，不硬做。畫面相關切片動工前，依 AGENTS.md §15 由 Owner 指定 REF-003 的 UI ID（O2）。'));
add(...table(['輪', '目標', '等待的 Owner 決定', '驗收條件', '驗證指令'], [
  ['1', '環境：原型持久化、`ssot-migration/state.json`、`scorecard` 量表（含 M13、M14 量法，先報 0%）；複核 CASH-11、PROJ-24、PROJ-07', 'O1', '量表輸出 157／13／88／56、356、98（40 對）與本文件一致；三項複核有結論', '`node <原型>/audit/scorecard.cjs`；`node <原型>/audit/check-json.cjs`；`node <原型>/smoke.cjs`'],
  ['2', 'R1 第一批：列與按鈕依角色規則表過濾（JRN-01、OP-01、CASH-01 與同根因 P1）；原型畫出「已確認／系統試算（參考）／沒有資料」三種來源', 'O2', '成員視角沒有禁止資料與負責人動作；smoke 新增成員斷言全過；M5 的 P0 少 3', '`node build.cjs && node smoke.cjs`；`check-json`；`scorecard`'],
  ['3', '**ART-0** 前置：AI-02 分享擋金流、系統試算改在伺服器算並存快照、`reports` 只新增或核准鎖定', 'O3（AI-02）', '分享金流對話被擋；參考值伺服器可重算；roundtrip 新案例修正前會失敗。O3 未到：只做後兩項', '`pnpm exec tsc --noEmit --pretty false`；`pnpm ops:check`；`pnpm ops:roundtrip`；`pnpm build`'],
  ['4', 'R1 第二批：⌘K、AI 模組、條件規則依角色（GLB-01、AI-01、AI-14、AI-15、GLB-02、GLB-16）', '—', 'R1 全部關閉；M5 P0＝0', '`smoke.cjs`（⌘K 成員不可跳進負責人帳本）；`check-json`；`scorecard`'],
  ['5', '缺家 P0：雲端資料夾節點與專案成員設定、個人空間樹、個人 AI、工作項檢查器欄位（PROJ-01、GLB-03、AI-04、PROJ-05）；全站複查', '—', 'M1 P0＝0；量表複查寫進 state', '`smoke.cjs`；`check-json`；`scorecard`'],
  ['6', '研究輪：實況訪談題庫與 codebook 定稿、1～2 人試訪計畫、告知頁草稿（RES-048 §6.2、§6.5 的前置）', 'O7', '題庫、codebook、試訪紀錄格式成為 ITV-2／3 的驗收依據', '文件審查；`scorecard`'],
  ['7', '**ART-1＋ITV-1** 資料表（只新增）：Artifact、ArtifactTemplate、ArtifactExtraction、ConfirmedFact＋訪談四張；讀取規則純函式', 'O5', 'migration 只新增；讀取規則純函式檢查通過。O5 未到：改做金流寫入缺陷批次（CASH-06、07、08、10、12、13）', '`pnpm db:validate`；`pnpm db:generate`；拋棄式 DB `ops:roundtrip`；`tsc`；`build`'],
  ['8', '**ART-2** 產生器：docxtemplater 核心＋獎金單、預算單範本，產出進 R2／OperatingAsset', 'O6（Q7 範本）', '下載的 docx 欄位正確、中文正常。範本未到：改做提案文件批次更正（R2、R7 落點表、R9 快捷鍵登錄表）', '產生檢查腳本＋實際開檔；`ops:check`；`build`'],
  ['9', '**ART-3** 上傳定稿＋抽取（內容控制項讀回，退路 AI 附原文位置）＋逐欄確認', 'O6（Q2 自核）', '一次確認寫入確認層；maker-checker 或標「自核」；M13 開始有值', '`ops:roundtrip`；harness；`tsc`；`build`'],
  ['10', '**ART-4** 讀取改走確認層：專案財務、薪資試算、月結異常顯示「已確認／試算／差」；移除寫死的獎金單與專案編號；全站複查', 'O6（Q3）、O2（UI ID）', '成員只看自己的確認值；M13 第一批欄位有確認或標參考', 'store-scope 檢查；harness；`ops:check`；`ops:roundtrip`；`build`；`scorecard`'],
], [0.35, 2.4, 0.9, 1.9, 1.7]));
add(H3('第 11 輪之後（依序）'));
add(...table(['順序', '切片', '等待的 Owner 決定', '驗收（摘自 RES-048 §8）'], [
  ['11', '**ART-5** 取代、作廢、確認後變動提醒進訊號', '—', '不自動改確認值'],
  ['12', '**ITV-2** 每週 check-in：訊號「待處理」＋右側 AI 分段作答，追問上限 2', 'O7（Q4）、O2', '可跳過；48 小時窗'],
  ['13', '**ITV-3** 編碼成實況觀察草稿，本人確認、修改或隱藏', '—', '未確認的負責人看不到；M14 開始有值'],
  ['14', '**ITV-4** 交叉比對日誌（圓展空間）與任務 → 線索／訊號／需要對話；專案「實況」時間軸', 'O4（JRN-12）', '每筆附原話與來源；抽樣人工複核'],
  ['15', '**ITV-5** WIP 改用訪談＋任務；里程碑回顧訪談（關閉 OP-08）', '—', 'WIP 來源可追溯'],
  ['16', '**ART-6** PDF 定稿', 'O6（Q1）', '中文不缺字'],
  ['17', '**ITV-6** 保留期限排程、告知頁、每月抽樣複核', 'O7（Q5）', '期限到自動清除原文'],
  ['穿插', '遷移軌其餘工作：現行缺陷（日誌與輸入）、R6 細部檢查器、R8 狀態、R10 自洽、提案更正', '依項目', '每 5 輪複查時依量表重新排序'],
], [0.6, 3.2, 1.3, 1.9]));

add(H1('附錄 A　讀過的材料'));
[
  '`Claude outputs/原型遷移問題清單_20261205.xlsx`（說明、問題清單、評估維度、根因、處理順序分頁）與同名 `.md`',
  '稽核原始資料 `ui-proposal/audit/`：各模組 json、`global-routes.json`、`check-json.cjs` 與輸出；`ui-proposal/AUDIT-BRIEF.md`',
  '原型與審查：`ui-proposal/BRIEF.md`、`modules/*.md`、`review-journal.md`（D1～D41）、`main-journal.md`、`site/app.js`、`smoke.cjs`',
  '`origin/main`：PLN-077、RES-045、RES-042、RES-043、PLN-060 SSOT-1～13 與 FIN-10、CAI-PRIV-1 列、MAN-002、`development-strategy.md`、`loop-state.json`、`package.json` 的 `ops:check`',
  '`origin/main` `b6ca34e803`：RES-048 確認文件（Artifacts）與實況訪談（§1、§5～§9、§12）',
  'Commit：`06a6bbd980`、`f3ddfe824f`、`aa08304d9b`、`9573d5d0e9`、`451cbf46ff`、`a315fb6e93`（`git show --stat` 與訊息）',
].forEach(t => add(B(t)));
add(H1('附錄 B　沒有驗證的事'));
[
  '沒有執行任何檢查腳本或原型 smoke；基準數字來自 commit 訊息與稽核輸出檔。',
  'CASH-11、PROJ-24、PROJ-07 是否已被 SSOT-11 完全關閉，只從 commit 訊息推論，列為第 1 輪複核。',
  'D18（SSOT-14）：commit 與檢查數字已用 `git show a315fb6e93 --stat` 核對；Vercel 部署成功取自主工作階段回報，本文件沒有自行查部署；還沒在正式站實際鎖定過一個月。',
  'G1～G6 的「現行站通過」取自 PLN-077 輪次紀錄，本文件沒有重新截圖。',
].forEach(t => add(B(t)));

// ---------- 文件 ----------
const doc = new Document({
  creator: 'Personal OS',
  title: '圓展工作台改版：遷移共構議題與 Loop 開發計畫',
  styles: {
    default: { document: { run: { font: FONT, size: 21 } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 32, bold: true, color: C.accent }, paragraph: { spacing: { before: 360, after: 160 }, keepNext: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 26, bold: true }, paragraph: { spacing: { before: 280, after: 120 }, keepNext: true, outlineLevel: 1 } },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 22, bold: true, color: '333333' }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true, outlineLevel: 2 } },
    ],
  },
  numbering: {
    config: [
      { reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 480, hanging: 240 } } } }, { level: 1, format: LevelFormat.BULLET, text: '–', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 960, hanging: 240 } } } }] },
      { reference: 'num', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 480, hanging: 300 } } } }] },
    ],
  },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
    headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [run('圓展工作台改版｜遷移共構議題與 Loop 開發計畫', { size: 16, color: '888888' })] })] }) },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 18, color: '888888' })] })] }) },
    children: body,
  }],
});
Packer.toBuffer(doc).then(buf => { fs.writeFileSync(OUT, buf); console.log('wrote', OUT, buf.length); });
