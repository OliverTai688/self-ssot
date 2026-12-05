// 由 lib/theme/company-theme.ts 的 token 表產生 Shadow DOM 的佈景覆蓋。
// styles.ts 本身的 :host{} 仍是黑色的基底值，這裡依 COMPANY_THEMES 為每一種佈景追加覆蓋。
import { COMPANY_THEMES, COMPANY_THEME_META, V5_PALETTES, type CompanyTheme } from "@/lib/theme/company-theme"

function block(selector: string, theme: CompanyTheme): string {
  const palette = V5_PALETTES[theme]
  const body = Object.entries(palette)
    .map(([token, value]) => `  ${token}: ${value};`)
    .join("\n")
  return `${selector} {\n${body}\n}`
}

const sel = (theme: CompanyTheme) => `:host([data-theme="${theme}"])`

/**
 * 柔光佈景的外殼（RES-045 第 4 輪：Google 互動＋Luma 質感，Owner 2026-12-05 選 C）。
 * 只掛在 :host([data-theme="glow"]) 底下，其他四種佈景完全不受影響。
 * 依 Modern Web Guidance（AGENTS.md §12.2）：
 * - styling-web-components：主題值全走 :host 上的自訂屬性。
 * - backdrop-filter 只是 Baseline Newly available：預設用不透明的 --glass-solid，
 *   @supports 通過才換成半透明霧面（含 -webkit- 前綴）。
 * - visually-stable-mixed-fonts：英文 Google Sans Flex 與中文 Noto Sans TC 混排，用 font-size-adjust: from-font，
 *   不支援時維持原本字級與行高。
 */
const G = sel("glow")
const glowShell = `
${G} .v5-root{background:var(--host-bg, var(--bg));font-size-adjust:from-font}
@supports not (font-size-adjust: from-font){${G} .v5-root{line-height:1.6}}
${G} .topbar{background:transparent;border-bottom:0}
${G} .brand .mk{background:var(--brand-mk, var(--pri));width:30px;height:30px;border-radius:9px}
${G} .brand b{font-size:16px;font-weight:500;letter-spacing:0}
${G} .omni{background:var(--field, var(--surface-2));border:1px solid var(--glass-br, var(--border))}
${G} .omni:hover{background:var(--surface)}
${G} .rail{background:transparent;border:0}
${G} .rail-i:hover{background:var(--hover-overlay)}
${G} .rail-i.on{background:var(--nav-on-bg, var(--pri-bg));color:var(--nav-on-fg, var(--pri))}
${G} .rail-i.on em{font-weight:600}
${G} .main{background:var(--glass-solid, var(--bg));box-shadow:var(--glass-shadow, none)}
@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))){
  ${G} .main{background:var(--glass, var(--bg));-webkit-backdrop-filter:blur(24px) saturate(1.15);backdrop-filter:blur(24px) saturate(1.15)}
}
${G} .wbhead{background:transparent}
${G} .tabs{background:var(--hover-overlay);border:0;border-radius:10px;padding:3px;align-self:flex-start;width:max-content;max-width:100%}
${G} .tab{border-radius:8px;padding:5px 14px;font-size:13px}
${G} .tab.on{background:var(--surface);box-shadow:var(--elev-1, none)}
/* 逾期警示在柔光裡不再是整條大紅：淡紅底、紅字，仍然在主區最上方。 */
${G} .rq-alarm{background:var(--danger-bg);color:var(--danger);border-bottom:1px solid var(--danger-br);animation:none}
${G} .rq-alarm-ic{color:var(--danger)}
${G} .rail-i.rq-late:not(.on), ${G} .rail-i.rq-late:not(.on) em, ${G} .rail-i.rq-late:not(.on) svg{background:transparent!important;color:var(--text-2)!important}
.rail-create{display:none}
@media (min-width: 761px){
  ${G} .app{grid-template-columns:232px 1fr;grid-template-rows:60px 1fr}
  ${G} .topbar{padding:0 20px 0 18px}
  ${G} .omni{height:40px;max-width:640px;border-radius:20px;font-size:14px;padding:0 16px}
  ${G} .main{margin:0 16px 16px 0;border-radius:20px;overflow:hidden}
  ${G} .rail{padding:4px 12px 12px;gap:2px}
  ${G} .rail-i{flex-direction:row;justify-content:flex-start;gap:14px;height:38px;padding:0 14px;margin:0;border-radius:19px;color:var(--text-2)}
  ${G} .rail-i svg{width:19px;height:19px}
  ${G} .rail-i em{font-size:14px;font-weight:500;letter-spacing:0}
  ${G} .rail-i .bdg{position:static;margin-left:auto}
  ${G} .rail-create{display:inline-flex;align-items:center;gap:10px;align-self:flex-start;height:46px;padding:0 20px 0 14px;margin:2px 0 14px;border-radius:14px;background:var(--surface);color:var(--text);font-size:14px;font-weight:500;box-shadow:0 0 0 1px var(--border), var(--elev-2, none)}
  ${G} .rail-create:hover{box-shadow:0 0 0 1px var(--border-2), var(--elev-3, none)}
  ${G} .rail-create svg{width:18px;height:18px}
}
`

export const v5ThemeStyles = [
  ...COMPANY_THEMES.map((theme) => block(sel(theme), theme)),
  // 亮底佈景下，原本為深色設計的陰影與捲軸要跟著轉。
  ...COMPANY_THEMES.map((theme) => `${sel(theme)} { color-scheme: ${COMPANY_THEME_META[theme].scheme}; }`),
  glowShell,
  `
  /* ── 四種佈景主題一致性：頭像配色 ── */
  .avatar {
    background: var(--avatar-bg, #2b3440);
    color: var(--text-2);
  }
  .av-yz {
    background: var(--av-yz-bg, #2b4a63) !important;
    color: var(--av-yz-fg, #9ecbf5) !important;
    box-shadow: inset 0 0 0 1px var(--av-yz-br, transparent);
  }
  .av-lily {
    background: var(--av-lily-bg, #3d3357) !important;
    color: var(--av-lily-fg, #c4a2f5) !important;
    box-shadow: inset 0 0 0 1px var(--av-lily-br, transparent);
  }

  /* 使用者切換 hover 回饋 */
  .userbtn:hover {
    background: var(--surface-3);
    border-color: var(--border-3);
    color: var(--text);
  }

  /* 召喚選單（# 召喚）與搜尋（cmdk）項目 hover 與選取 */
  .summon-i {
    transition: background 0.12s;
  }
  .summon-i:hover {
    background: var(--surface-2);
  }
  .summon-i.on {
    background: var(--pri-bg) !important;
  }
  .summon-i.on .ic {
    background: var(--item-on-ic, var(--surface-3)) !important;
    color: var(--pri) !important;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  }
  .cmdk-i {
    transition: background 0.12s;
  }
  .cmdk-i:hover {
    background: var(--surface-2);
  }
  .cmdk-i.on {
    background: var(--pri-bg) !important;
  }
  .cmdk-i.on .ic {
    background: var(--item-on-ic, var(--surface-3)) !important;
    color: var(--pri) !important;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  }

  /* 按鈕 hover 隨主題強調色 */
  .btn.pri:hover {
    background: var(--pri-hover, var(--pri-br)) !important;
  }
  .btn.dgr:hover {
    background: var(--danger-hover, var(--danger-bg)) !important;
  }

  /* 捲軸顏色隨主題切換（避免亮色主題出現刺眼深黑捲軸） */
  ::-webkit-scrollbar-thumb {
    background: var(--scroll-thumb, #2a313a) !important;
  }
  ::-webkit-scrollbar-thumb:hover {
    background: var(--scroll-thumb-hover, #3a424d) !important;
  }

  /* 編輯器與日誌行 hover（亮色底使用微透黑、暗色底使用微透白） */
  .eb:hover {
    background: var(--hover-overlay, rgba(255, 255, 255, 0.025)) !important;
  }
  .jc-ro:hover {
    background: var(--hover-overlay, rgba(255, 255, 255, 0.035)) !important;
  }

  /* 雙人日誌駕駛艙：行內留言對話串與人物色彩 */
  .jc-lcs {
    margin: 4px 0 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    border-left: 2px solid var(--border-2);
    padding-left: 10px;
  }
  .jc-lc {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 6px 10px;
    border-radius: 6px;
    background: var(--surface-2) !important;
    border: 1px solid var(--border);
    border-left: 3px solid var(--av-lily-tl, #e58bc0) !important;
    font-size: 12.5px;
    line-height: 1.5;
  }
  .jc-lc.av-yz {
    border-left-color: var(--av-yz-tl, #6cb6ff) !important;
  }
  .jc-lc .av {
    margin-top: 2px;
    flex-shrink: 0;
  }
  .jc-lc-content {
    flex: 1;
    min-width: 0;
  }
  .jc-lc-top {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 2px;
  }
  .jc-lc-author {
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
  }
  .jc-lc.av-yz .jc-lc-author {
    color: var(--av-yz-tl, #6cb6ff) !important;
  }
  .jc-lc-m {
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--text-3);
  }
  .jc-lc-actions {
    margin-left: auto;
    display: flex;
    gap: 6px;
  }
  .jc-lc-actions .jc-link {
    font-size: 11px;
    color: var(--text-3);
    cursor: pointer;
  }
  .jc-lc-actions .jc-link:hover {
    color: var(--pri);
  }
  .jc-lc-actions .jc-link.dgr:hover {
    color: var(--danger);
  }
  .jc-lc-text {
    font-size: 12.5px;
    color: var(--text-2);
    white-space: pre-wrap;
    word-break: break-word;
  }
  .jc-lc-in {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 0;
  }
  .jc-lc-in input {
    flex: 1;
    min-width: 0;
    height: 28px;
    padding: 0 10px;
    border-radius: 6px;
    border: 1px solid var(--border-2);
    background: var(--surface-2);
    color: var(--text);
    font-size: 12.5px;
    outline: none;
  }
  .jc-lc-in input:focus {
    border-color: var(--pri);
    background: var(--surface-3);
  }
  .jc-lc-reply-bar {
    padding: 2px 0;
  }
  .jc-lc-reply-bar .jc-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11.5px;
    color: var(--pri);
    padding: 2px 6px;
    border-radius: 4px;
    cursor: pointer;
  }
  .jc-lc-reply-bar .jc-link:hover {
    background: var(--pri-bg);
  }

  /* 時間線點人物色 */
  .jc-tl div::before {
    background: var(--av-yz-tl, #7c8cff) !important;
  }
  .jc-tl div.lily::before {
    background: var(--av-lily-tl, #e58bc0) !important;
  }

  /* 額外細節 hover 調整 */
  .toast .undo:hover {
    background: var(--surface-4);
    border-color: var(--border-3);
  }
  .rq-optbtn:hover {
    border-color: var(--pri);
    background: var(--surface-3);
  }

  /* Lucide icon 尺寸與對齊 */
  .btn svg {
    vertical-align: -1.5px;
    display: inline-block;
  }
  /* 只有「純 icon」的按鈕才壓成 28×28 正方形；
     帶文字的按鈕（例如「回到今天」）維持自動寬度，否則文字會溢出外框。 */
  .jc-date .btn.jc-ico {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
  }
  .jc-date .btn svg {
    vertical-align: 0;
  }
  .rq-pill svg {
    vertical-align: -1px;
    margin-right: 2px;
  }

  /* ── 浮動指令面板（Selection Command Panel）與多選高亮 ── */
  .eb.msel {
    background: var(--pri-bg) !important;
    outline: 1px solid var(--pri-br) !important;
  }
  .sel-cmd-panel {
    background: var(--surface) !important;
    border-color: var(--border-2) !important;
    box-shadow: var(--shadow) !important;
    color: var(--text) !important;
  }
  .sc-head {
    border-bottom-color: var(--border) !important;
  }
  .sc-close:hover {
    background: var(--surface-3) !important;
    color: var(--text) !important;
  }
  .sc-item {
    color: var(--text) !important;
  }
  .sc-item:hover {
    background: var(--pri-bg) !important;
    color: var(--pri) !important;
  }
  .sc-item:hover .sc-ic {
    color: var(--pri) !important;
  }
  .sc-item.dgr {
    color: var(--text) !important;
  }
  .sc-item.dgr:hover {
    background: var(--danger-bg) !important;
    color: var(--danger) !important;
  }
  .sc-item.dgr:hover .sc-ic {
    color: var(--danger) !important;
  }
  .sc-item .sc-kb {
    background: var(--surface-2) !important;
    border-color: var(--border-2) !important;
    color: var(--text-3) !important;
  }
  .sc-item:hover .sc-kb {
    background: var(--surface-3) !important;
    border-color: var(--border-3) !important;
    color: var(--text-2) !important;
  }
  .sc-type-chip {
    background: var(--surface-2) !important;
    border-color: var(--border-2) !important;
    color: var(--text-2) !important;
  }
  .sc-type-chip:hover {
    background: var(--pri-bg) !important;
    border-color: var(--pri-br, var(--pri)) !important;
    color: var(--pri) !important;
  }
  .sc-type-chip.on {
    background: var(--pri-bg) !important;
    border-color: var(--pri) !important;
    color: var(--pri) !important;
  }
  .sc-div {
    background: var(--border) !important;
  }
  `
].join("\n\n")
