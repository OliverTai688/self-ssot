// 現行系統截圖工具（示範資料，本機 http://127.0.0.1:3013，負責人視角，可切成員）。
// 用法：
//   const cap = require('<kit>/capture_lib.cjs');
//   const { browser, page } = await cap.open();
//   await cap.module(page, '營運');           // 點左側模組
//   await cap.tab(page, '出勤');              // 點上方分頁（#tabs .tab）
//   await cap.clickText(page, 'AI landoffice SSOT'); // 點任何看得到的文字
//   await cap.shot(page, '<out>/cur/O-07.png');
//   await browser.close();
// 小提醒：
//   - 頂端有一條「預覽模式」提示列，那是本機示範才有的，截圖保留即可。
//   - 金流有三面（收單／帳務／洞察）是 .cf-face 按鈕，再下一層才是 #tabs .tab。
//   - 專案要先在清單點一個專案（例如 'AI landoffice SSOT'、'柏翰 · Google Workspace 導入'）才有總覽／計劃／檔案…分頁。
//   - 切成員：cap.asMember(page)（右上角的人物切換；示範帳號可以切 Lily）。找不到就寫在 notes 裡，不要卡住。
const { chromium } = require('/Users/pzps0964713/Documents/github/self-stucture-v1-ssot-polish/node_modules/playwright');
const URL = 'http://127.0.0.1:3013/company/operating';
const EXE = '/Users/pzps0964713/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell';

async function open(opts = {}) {
  const browser = await chromium.launch({ executablePath: EXE });
  const page = await browser.newPage({ viewport: { width: opts.width || 1440, height: opts.height || 900 }, deviceScaleFactor: 1.5 });
  page.on('pageerror', (e) => console.error('pageerror', String(e).slice(0, 200)));
  await page.goto(URL, { waitUntil: 'networkidle', timeout: 180000 });
  await page.waitForTimeout(2000);
  return { browser, page };
}
async function gotoModule(page, name) {
  await page.locator('.rail-i', { hasText: name }).first().click();
  await page.waitForTimeout(1200);
}
async function tab(page, name) {
  const t = page.locator('#tabs .tab', { hasText: name }).first();
  if (!(await t.count())) throw new Error('找不到分頁 ' + name + '；目前分頁：' + (await page.locator('#tabs .tab').allTextContents()).join('｜'));
  await t.click();
  await page.waitForTimeout(1000);
}
async function tabs(page) {
  return (await page.locator('#tabs .tab').allTextContents()).map((s) => s.trim());
}
async function face(page, name) {
  await page.locator('.cf-face', { hasText: name }).first().click();
  await page.waitForTimeout(1000);
}
async function clickText(page, text, opts = {}) {
  const l = page.getByText(text, { exact: !!opts.exact }).first();
  await l.click({ timeout: 8000 });
  await page.waitForTimeout(opts.wait || 1000);
}
async function shot(page, path, opts = {}) {
  await page.screenshot({ path, fullPage: !!opts.fullPage });
}
async function asMember(page) {
  // 右上角的人物按鈕 → 選 Lily；不同版本文字可能不同，盡量找
  const who = page.locator('button', { hasText: /戴宇星|OWNER/ }).first();
  if (await who.count()) { await who.click(); await page.waitForTimeout(600); }
  const lily = page.getByText('Lily', { exact: false }).first();
  if (await lily.count()) { await lily.click(); await page.waitForTimeout(1200); }
}
module.exports = { open, module: gotoModule, gotoModule, tab, tabs, face, clickText, shot, asMember, URL };
