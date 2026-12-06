/* ==================================================================
   訊號 › 我的 LINE 與推播（S-09）、LINE 官方帳號（S-10）、匯入 LINE 對話（S-11）、成員視角（S-12）、
   全域逾期提示與徽章（S-13）。新版介面第 17 輪（PLN-077 · docx 第 7 章；Owner #3 #5 #44 #48）。

   S-09 已連結：狀態條（帳號、推播正常／失效、連結時間、本月收到幾則；傳測試推播、解除連結要再按一次）、
        「要私訊我的事」六種逐種開關（就地切）、每日摘要／收工摘要的時間浮層（含週末不送）、右側預覽。
        沒連結（-b）：三步（加好友、傳代碼、回來確認）、等你確認的「是我／不是我」、依狀態只放能按的東西。
        開關存在個人設定 line.push（/api/company/settings，只寫自己的 profile）；真正送出由伺服器排程
        （/api/cron/reminders → line-personal-push.service），全部預設關閉、只推本人、和提醒共用每日上限（#48）。
        這一檔不會呼叫 LINE；連結動作仍走 /api/company/line（sgLineAct）。示範站用假的連結狀態，按鈕不打伺服器。
   S-10 只有負責人：開通步驟表、成員連結表、傳測試推播給我。群組綁定與逐人用量（SIG-14）依 Owner #5
        「等提醒上線穩定後再做」：這一頁不放群組表、不放假入口。
   S-11 只有負責人：步驟膠囊、逐則對照表（誰・何時／原文／將送出的版本／遮了什麼）、右側區間、專案、
        發話者、疑似人名、補遮蔽、保留金額、確認、送出（鎖）、規則判讀。去識別化與判讀是既有的純函式
        （conversation-deid、conversation-signals），在這台裝置上做，不送 AI、不上傳、不保存。
   S-12 成員：左樹沒有「LINE 官方帳號」「匯入 LINE 對話」；沒有「待確認」（LINE 判讀是負責人匯入的）；
        系統發現依伺服器給的 findingScope（operating-findings-scope.ts）；對方逾期的狀態點開浮層「追蹤回覆／結案」。
   S-13 給全域外殼（D 線第 24 輪）用的資料與規則：
        sigAlerts()  逾期未回，一次一則的順序（要我回的在前，同一種等最久的在前）
        sigBadge()   徽章＝逾期未回＋等我回＋等對方＋今天到期的提醒；不計入的另列（LINE 待確認、系統發現、通知）
        現行的頂端橫幅（replies.source.js 的 rqAlarmHtml）改成細條、一次一則；側欄徽章改用 sigBadge，
        hover 看分項。外殼檔本身不在這一輪改。
   ================================================================== */

I.upload ??= '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>';
I.fileTxt ??= '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>';
I.clipboard ??= '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>';

S.sl = S.sl || { paste: false, drag: false };
const SL_DEMO = initialState.mode === 'showcase' && (initialState.dataSource || 'prototype') !== 'database';
const slMd = ms => { const d = new Date(ms); return (d.getMonth() + 1) + '/' + String(d.getDate()).padStart(2, '0'); };
const slHm = ms => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const slSw = (on, label, onFlip, attr = '') => `<button type="button" class="sl-sw${on ? ' on' : ''}" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" ${attr} ${bind('click', event => { event.stopPropagation(); onFlip(!on); })}><i></i></button>`;
function slHead(cap, title, sub, right) {
  return `<div class="om-head"><div><div class="ssot-cap">${esc(cap)}</div><h3 class="om-title">${esc(title)}</h3>${sub ? `<div class="sr-sum">${sub}</div>` : ''}</div>${right || ''}</div>`;
}

/* ------------------------------------------------------------------ */
/* LINE 連結狀態：資料庫模式讀伺服器（sgLine）；示範站用假的狀態          */
/* ------------------------------------------------------------------ */
const SL_DEMO_LINE = (() => {
  const now = Date.now();
  const linked = new Date(now); linked.setDate(1); linked.setHours(10, 12, 0, 0);
  const hook = new Date(now - 864e5); hook.setHours(23, 40, 0, 0);
  return {
    hook: hook.toISOString(),
    me: {
      yz: { state: 'linked', codeExpiresAt: null, pendingExpiresAt: null, displayName: '戴宇星', pictureUrl: null, pushEnabled: true, linkedAt: linked.toISOString() },
      lily: { state: 'pending', codeExpiresAt: null, pendingExpiresAt: new Date(now + 9 * 60e3).toISOString(), displayName: 'Lily', pictureUrl: null, pushEnabled: false, linkedAt: null }
    },
    month: { yz: 38, lily: 0 }
  };
})();
function slLine() {
  const line = sgLine();
  if (!SL_DEMO) return { ...line, demo: false, pushOn: !!(SG.line && SG.line.pushOn), monthPushes: SG.line && SG.line.me ? SG.line.monthPushes : null };
  const me = SL_DEMO_LINE.me[DB.me] || SG_LINE_NONE;
  return {
    live: true, demo: true, loaded: true, configured: true, verified: true, lastWebhookAt: SL_DEMO_LINE.hook,
    bot: { basicId: '@yuanzhan-os', displayName: '圓展 OS' }, canBind: true, me,
    team: isOwner() ? Object.keys(DB.people || {}).map(k => { const m = SL_DEMO_LINE.me[k]; return { actor: k, state: m && m.state === 'linked' ? 'linked' : 'none', pushEnabled: !!(m && m.pushEnabled) }; }) : [],
    quota: { used: 38, limit: 200 }, pushOn: false, monthPushes: SL_DEMO_LINE.month[DB.me] ?? 0, groups: []
  };
}
/** 連結動作。資料庫模式走伺服器（sgLineAct）；示範站只在這個分頁裡換狀態，不呼叫任何東西。 */
function slAct(action) {
  if (!SL_DEMO) return sgLineAct(action);
  const NONE = { ...SG_LINE_NONE };
  const nm = person(DB.me);
  SG.lineAsk = '';
  if (action === 'code') {
    SL_DEMO_LINE.me[DB.me] = { ...NONE, state: 'code', codeExpiresAt: new Date(Date.now() + 10 * 60e3).toISOString() };
    SG.lineCode = { code: '482913', expiresAt: SL_DEMO_LINE.me[DB.me].codeExpiresAt };
    toast('示範：代碼已產生。真的環境要在 LINE 傳給官方帳號');
    setTimeout(() => {
      const m = SL_DEMO_LINE.me[DB.me];
      if (m && m.state === 'code') { SL_DEMO_LINE.me[DB.me] = { ...NONE, state: 'pending', displayName: nm, pendingExpiresAt: new Date(Date.now() + 10 * 60e3).toISOString() }; if (S.wb === 'signal') render(); }
    }, 2500);
  } else if (action === 'confirm') {
    SL_DEMO_LINE.me[DB.me] = { ...NONE, state: 'linked', displayName: nm, pushEnabled: true, linkedAt: new Date().toISOString() };
    toast('示範：LINE 帳號已連結');
  } else if (action === 'reject') {
    SL_DEMO_LINE.me[DB.me] = NONE; toast('示範：已放掉那個 LINE 帳號');
  } else if (action === 'unlink') {
    SL_DEMO_LINE.me[DB.me] = NONE; SG.lineCode = null; toast('示範：已解除連結');
  } else if (action === 'test') {
    toast('示範站不會呼叫 LINE；真的環境會私訊你本人一則測試');
  }
  render();
}

/* ------------------------------------------------------------------ */
/* S-09 要私訊我的事（個人設定 line.push，格式與 line-personal-push-plan.ts 相同） */
/* ------------------------------------------------------------------ */
const SL_PUSH_KEY = 'line.push';
const SL_KINDS = [
  { k: 'remind', label: '提醒', when: '日誌設的、別人幫我設的', time: () => '到時間' },
  { k: 'dueSoon', label: '回覆快到期', when: '別人問我的，剩 8 小時（16 小時規則）', time: () => '即時' },
  { k: 'late', label: '逾期未回', when: '我該回的、我問了對方沒回的，每 4 小時', time: () => '每 4h' },
  { k: 'daily', label: '每日摘要', when: '等你回、逾期、今天的提醒', time: p => p.dailyAt, pop: 'daily' },
  { k: 'close', label: '收工摘要', when: '還沒收工提醒一次', time: p => p.closeAt, pop: 'close' },
  { k: 'mention', label: '有人 @ 我', when: '只通知、不用回的', time: () => '即時' }
];
const SL_DEFAULT = () => ({ kinds: { remind: true, dueSoon: false, late: false, daily: false, close: false, mention: false }, dailyAt: '09:00', closeAt: '18:00', skipWeekend: true });
const SL_HM = /^([01]\d|2[0-3]):([0-5]\d)$/;
function slPrefsParse(value) {
  const out = SL_DEFAULT();
  if (typeof value !== 'string' || !value.trim()) return out;
  const parts = new Map(value.split(';').map(p => { const i = p.indexOf('='); return [p.slice(0, i).trim(), p.slice(i + 1).trim()]; }));
  if (parts.has('on')) { const on = new Set((parts.get('on') || '').split(',').map(s => s.trim())); SL_KINDS.forEach(({ k }) => { out.kinds[k] = on.has(k); }); }
  if (SL_HM.test(parts.get('daily') || '')) out.dailyAt = parts.get('daily');
  if (SL_HM.test(parts.get('close') || '')) out.closeAt = parts.get('close');
  if (parts.get('weekend') === 'send') out.skipWeekend = false;
  if (parts.get('weekend') === 'skip') out.skipWeekend = true;
  return out;
}
const slPrefsText = p => `on=${SL_KINDS.filter(({ k }) => p.kinds[k]).map(({ k }) => k).join(',')};daily=${p.dailyAt};close=${p.closeAt};weekend=${p.skipWeekend ? 'skip' : 'send'}`;
/** 示範站切換身分時各自一份；資料庫模式只有登入的那個人自己的一份（SETTINGS.personal）。 */
const SL_LOCAL = {};
function slPrefs() {
  if (SL_DEMO || !SETTINGS || !SETTINGS.personal) return slPrefsParse(SL_LOCAL[DB.me] || '');
  return slPrefsParse(SETTINGS.personal[SL_PUSH_KEY]);
}
function slPrefsSave(patch, label) {
  const next = { ...slPrefs(), ...patch };
  next.kinds = { ...slPrefs().kinds, ...(patch.kinds || {}) };
  const value = slPrefsText(next);
  if (SL_DEMO || !SETTINGS || !SETTINGS.personal) { SL_LOCAL[DB.me] = value; render(); if (label) toast(label); return; }
  const before = SETTINGS.personal[SL_PUSH_KEY];
  SETTINGS.personal[SL_PUSH_KEY] = value;
  render();
  fetch('/api/company/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: SL_PUSH_KEY, value }) })
    .then(res => { if (!res.ok) throw new Error(String(res.status)); if (label) toast(label); })
    .catch(() => { SETTINGS.personal[SL_PUSH_KEY] = before; render(); toast('沒有存起來，改回原本的設定'); });
}
function slFlip(k, on) {
  const kind = SL_KINDS.find(x => x.k === k);
  slPrefsSave({ kinds: { [k]: on } }, `${kind ? kind.label : k}：${on ? '會私訊你' : '只在站內'}`);
}
function slTimePop(anchor, which) {
  const p = slPrefs();
  const cur = which === 'daily' ? p.dailyAt : p.closeAt;
  const opts = which === 'daily' ? ['08:00', '09:00', '10:00'] : ['17:00', '18:00', '19:00'];
  if (!opts.includes(cur)) opts.push(cur);
  const chips = opts.map(t => `<button type="button" class="sd-qt${t === cur ? ' on' : ''}" data-sl-at="${t}" ${t === cur ? 'data-sd-focus' : ''} ${bind('click', () => {
    slPrefsSave(which === 'daily' ? { dailyAt: t } : { closeAt: t }, `${which === 'daily' ? '每日摘要' : '收工摘要'}改成 ${t}`);
    sdPopClose();
  })}>${t}</button>`).join('');
  const html = `<div class="sd-pop-h">${which === 'daily' ? '每日摘要時間' : '收工摘要時間'}</div><div class="sd-qts">${chips}</div>
    <div class="sl-pop-row"><span>週末不送</span>${slSw(p.skipWeekend, '週末不送', on => { slPrefsSave({ skipWeekend: on }, on ? '週末不送摘要' : '週末也送摘要'); sdPopClose(); }, 'data-sl-weekend')}</div>`;
  sdPopOpen(anchor, html, 300, { which });
}

/* S-09 右側：收到的樣子 */
function slPreview(p) {
  const b = sigBadge();
  const card = (time, head, body, off) => `<div class="sl-pv${off ? ' off' : ''}"><div class="sl-pv-t">${esc(time)}${off ? '<em>關著</em>' : ''}</div><div class="sl-pv-c"><div class="sl-pv-h">${esc(head)}</div><div class="sl-pv-b">${esc(body)}</div></div></div>`;
  const rm = (DB.reminders || []).filter(r => r.who === DB.me && (r.st === 'scheduled' || r.st === 'pending') && r.at).sort((a, x) => a.at - x.at)[0];
  const soon = (DB.requests || []).filter(r => rqPending(r) && slForMe(r) && rqState(r) !== 'late').sort((a, x) => a.sentAt - x.sentAt)[0];
  const out = [
    card(p.dailyAt, `每日摘要 · ${slMd(Date.now())}`, `等你回 ${b.waitMe} · 逾期 ${b.late} · 今天提醒 ${b.remindToday}`, !p.kinds.daily),
    rm ? card(slHm(rm.at), rm.by && rm.by !== DB.me ? `提醒 · ${person(rm.by)} 幫你設的` : '提醒', rm.text, !p.kinds.remind) : '',
    soon ? card(slHm(soon.sentAt + WARN_HOURS * HOUR), '回覆快到期', `${person(soon.from)} 問「${rqText(soon)}」剩 8 小時`, !p.kinds.dueSoon) : ''
  ].join('');
  return `<aside class="ssot-insp sl-insp" aria-label="預覽"><div class="sd-tabs"><button type="button" class="on">預覽</button><button type="button" disabled title="AI 還沒接上">AI <span class="ssot-tag info">未接上</span></button></div>
    <div class="sd-lbl b">推播預覽：收到的樣子（LINE 私訊）</div>${out}</aside>`;
}

function slStrip(line) {
  const me = line.me, busy = SG.lineBusy;
  const ok = me.pushEnabled;
  const bits = [ok ? '推播正常' : '推播失效', me.linkedAt ? `${slMd(Date.parse(me.linkedAt))} ${slHm(Date.parse(me.linkedAt))} 連結` : '', line.monthPushes != null ? `本月收到 ${line.monthPushes} 則` : ''].filter(Boolean).join(' · ');
  const ask = SG.lineAsk === 'unlink';
  const acts = ask
    ? `<span class="sd-hint">解除後就收不到私訊</span><button type="button" class="btn sm sl-danger" data-sl-act="unlink" ${busy ? 'disabled' : ''} ${bind('click', () => slAct('unlink'))}>確定解除</button><button type="button" class="sd-link" ${bind('click', () => sgLineAsk('unlink'))}>取消</button>`
    : `${ok ? `<button type="button" class="btn sm sd-soft" data-sl-act="test" ${busy ? 'disabled' : ''} ${bind('click', () => slAct('test'))}>${svg('bell', 12)} ${busy === 'test' ? '處理中…' : '傳測試推播'}</button>` : ''}<button type="button" class="sd-link" data-sl-act="unlink-ask" ${busy ? 'disabled' : ''} ${bind('click', () => sgLineAsk('unlink'))}>解除連結</button>`;
  return `<div class="sl-strip ${ok ? 'ok' : 'bad'}" data-sl-strip="${ok ? 'ok' : 'bad'}">${svg(ok ? 'check' : 'warn', 16)}<div class="sl-strip-m"><b>已連結 LINE：${esc(me.displayName || '（LINE 沒有提供名稱）')}</b><span>${esc(bits)}</span>${ok ? '' : '<span class="sl-strip-w">你封鎖了官方帳號，私訊送不到，會改成站內通知。在 LINE 解除封鎖就會恢復。</span>'}</div><div class="sl-strip-a">${acts}</div></div>`;
}
function slPrefsTable(p) {
  const rows = SL_KINDS.map(x => ({ key: x.k, x }));
  const cols = [
    { k: 'kind', label: '種類', type: 'html', w: '150px', get: r => `<b class="sl-kind">${esc(r.x.label)}</b>` },
    { k: 'when', label: '什麼時候會收到', type: 'html', get: r => `<span class="sd-q">${esc(r.x.when)}</span>` },
    {
      k: 'time', label: '時間', type: 'html', w: '110px',
      get: r => r.x.pop
        ? `<button type="button" class="sd-when" data-sl-time="${r.x.pop}" ${bind('click', (event, element) => { event.stopPropagation(); slTimePop(element, r.x.pop); })}><span>${esc(r.x.time(p))}</span>${p.skipWeekend ? '<em>週末不送</em>' : ''}</button>`
        : `<span class="ssot-dim">${esc(r.x.time(p))}</span>`
    },
    { k: 'line', label: 'LINE 私訊', type: 'html', w: '96px', get: r => slSw(p.kinds[r.x.k], r.x.label + ' 要不要 LINE 私訊', on => slFlip(r.x.k, on), `data-sl-kind="${r.x.k}"`) }
  ];
  return ssotTable({ id: 'slPrefs', label: '要私訊我的事', cols, rows, keyNav: false, onRow: () => {} });
}

/** -b 連結流程：每個狀態只放現在能按的東西。 */
const SL_STATES = [
  ['none', '未連結', 'muted', '連結我的 LINE（主按鈕）'],
  ['code', '等代碼', 'info', '代碼＋重新產生代碼'],
  ['pending', '等你確認', 'warn', '是我／不是我'],
  ['linked', '已連結', 'ok', '傳測試推播、解除連結（要再按一次確認）'],
  ['blocked', '推播失效', 'danger', '提示：在 LINE 解除封鎖就恢復'],
  ['shared', '共用帳號', 'muted', '不能連結，請用自己的帳號登入']
];
function slBindFlow(line) {
  const me = line.me, busy = SG.lineBusy, id = line.bot && line.bot.basicId;
  const btn = (action, label, cls) => `<button type="button" class="btn sm ${cls || ''}" data-sl-act="${action}" ${busy ? 'disabled' : ''} ${bind('click', () => slAct(action))}>${busy === action ? '處理中…' : label}</button>`;
  const st = !line.canBind ? 'shared' : me.state;
  const step = (n, done, cur, title, sub, right) => `<div class="sl-step${done ? ' done' : ''}${cur ? ' cur' : ''}"><i>${done ? svg('check', 14) : n}</i><div class="sl-step-m"><b>${esc(title)}</b>${sub ? `<span>${sub}</span>` : ''}</div>${right ? `<div class="sl-step-r">${right}</div>` : ''}</div>`;
  const codeBox = st === 'code'
    ? `<span class="sl-code">${SG.lineCode ? esc(SG.lineCode.code.replace(/(\d{3})(\d{3})/, '$1 $2')) : '重新整理後看不到了'}</span>${btn('code', '重新產生代碼')}`
    : st === 'pending' ? '<span class="sl-code dim">代碼已收到</span>' : st === 'none' ? btn('code', svg('plus', 12) + ' 連結我的 LINE', 'pri') : '';
  const ask = st === 'pending'
    ? `<div class="sl-ask" data-sl-ask><div class="sl-ask-q">有人把你的代碼傳給了官方帳號。這是你的 LINE 嗎？</div>
        <div class="sl-ask-who"><span class="sd-av sl-av">${esc(String(me.displayName || '?').slice(0, 1))}</span><div><b>${esc(me.displayName || '（LINE 沒有提供名稱）')}</b><span>${me.pendingExpiresAt ? esc(slHm(Date.parse(me.pendingExpiresAt))) + ' 前要確認' : ''}</span></div></div>
        ${me.displayName ? '' : `<div class="sl-warn">${svg('warn', 13)} LINE 沒有提供這個帳號的名稱。確定是你自己剛剛傳的代碼才按「是我」。</div>`}
        <div class="sl-ask-a">${btn('confirm', svg('check', 12) + ' 是我，完成連結', 'pri')}${btn('reject', '不是我')}<span class="ssot-fsp"></span><span class="sd-hint">不是你就按「不是我」，代表代碼被別人拿去用了</span></div></div>`
    : '';
  const note = st === 'shared' ? `<div class="sl-note">${svg('lock', 13)} 共用帳號不代表任何一個人，不能連結 LINE。請用自己的帳號登入。</div>` : '';
  const steps = st === 'shared' ? '' : `<div class="sl-steps">
      ${step(1, st === 'code' || st === 'pending', st === 'none', '加官方帳號好友', id ? `搜尋 ID ${esc(id)}，或用右邊的加好友連結` : '官方帳號開通後才有 ID', '')}
      ${step(2, st === 'pending', st === 'code', '在一對一聊天室傳這組代碼', '10 分鐘內有效 · 不要在群組裡傳', codeBox)}
      ${step(3, false, st === 'pending', '回到這裡確認是你', '', '')}${ask}</div>`;
  const rows = SL_STATES.map(([k, label, tone, acts]) => ({ key: k, label, tone, acts }));
  const table = ssotTable({
    id: 'slStates', label: '連結狀態', keyNav: false, selected: st, onRow: () => {},
    cols: [{ k: 'st', label: '狀態', type: 'html', w: '140px', get: r => `<span class="ssot-tag ${ssotTone(r.tone)}">${esc(r.label)}</span>` }, { k: 'a', label: '畫面上的動作', type: 'html', get: r => esc(r.acts) }],
    rows
  });
  return `${note}${steps}<div class="sd-lbl b sl-sec">這一區依狀態只放現在能按的東西</div>${table}`;
}
function slBindAside(line) {
  const id = line.bot && line.bot.basicId;
  const link = id ? `<a class="btn sm sd-soft" href="https://line.me/R/ti/p/${encodeURIComponent(id)}" target="_blank" rel="noopener noreferrer">${svg('goto', 12)} 開啟加好友連結</a>` : '';
  return `<aside class="ssot-insp sl-insp" aria-label="加好友"><div class="sd-tabs"><button type="button" class="on">預覽</button><button type="button" disabled title="AI 還沒接上">AI <span class="ssot-tag info">未接上</span></button></div>
    <div class="sd-lbl b">用手機加好友</div><div class="sl-bot">${esc(id || '尚未開通')}</div>${link}
    <div class="sd-p sl-dim">代碼只顯示一次；重新整理後看不到就重新產生。狀態每 3 秒自動更新，離開這頁就停。</div></aside>`;
}
function slMyLineView() {
  const line = slLine();
  const nm = person(DB.me);
  if (!line.live || !line.configured) {
    const msg = !line.live ? '這個環境是預覽模式，沒有 LINE 連結。' : '官方帳號還沒開通（負責人在「LINE 官方帳號」設定）。開通後在這裡連結你的 LINE，才會收到私訊。只推給你本人，不會推進任何群組。';
    return `<div class="ssot-split sl-split"><div class="ssot-main">${slHead('個人設定 · 只影響我自己', '我的 LINE 與推播')}<div class="sl-strip none">${svg('lock', 16)}<div class="sl-strip-m"><b>還沒連結 LINE</b><span>${esc(msg)}</span></div></div></div></div>`;
  }
  if (line.canBind && line.me.state === 'linked') {
    const p = slPrefs();
    const foot = ['只推給你本人，不會推進任何群組', '關掉的種類仍會出現在站內通知', line.pushOn ? '' : 'LINE 推送的總開關還沒開，開了才會送'].filter(Boolean).join(' · ');
    return `<div class="ssot-split open sl-split"><div class="ssot-main">${slHead('個人設定 · 只影響我自己', '我的 LINE 與推播')}${slStrip(line)}
      <div class="sd-lbl b sl-sec">要私訊我的事</div>${slPrefsTable(p)}<div class="sl-foot">${esc(foot)}</div></div>${slPreview(p)}</div>`;
  }
  return `<div class="ssot-split open sl-split"><div class="ssot-main">${slHead('個人設定 · ' + nm, '連結我的 LINE', '連結後才收得到提醒與摘要；三步，約 1 分鐘')}${slBindFlow(line)}</div>${slBindAside(line)}</div>`;
}

/* ------------------------------------------------------------------ */
/* S-10 LINE 官方帳號（只有負責人）                                     */
/* ------------------------------------------------------------------ */
function slOfficialView() {
  const line = slLine();
  const on = line.configured && line.verified;
  const hook = !SL_DEMO && line.live && typeof location !== 'undefined' ? location.origin + '/api/line/webhook' : '';
  const when = line.lastWebhookAt ? `${slMd(Date.parse(line.lastWebhookAt))} ${slHm(Date.parse(line.lastWebhookAt))}` : '';
  const quota = line.quota ? `本月推播 ${line.quota.used}${line.quota.limit == null ? '' : ' / ' + line.quota.limit} 則` : '';
  const sub = [line.demo ? '示範（沒有接上真的官方帳號）' : '', on ? '已連線' : '尚未開通', when ? `最近一次收到 webhook ${when}` : '', quota].filter(Boolean).join(' · ');
  const canTest = line.me.state === 'linked' && line.me.pushEnabled;
  const right = `<div class="sr-head-r"><button type="button" class="btn sm sd-soft" data-sl-act="test" ${canTest && !SG.lineBusy ? '' : 'disabled'} title="${canTest ? '私訊你本人一則測試' : '先在「我的 LINE 與推播」連結你自己的 LINE'}" ${bind('click', () => slAct('test'))}>傳測試推播給我</button></div>`;
  const tag = (ok, yes, no, tone) => `<span class="ssot-tag ${ok ? 'ok' : ssotTone(tone || 'warn')}">${esc(ok ? yes : no)}</span>`;
  const steps = [
    { key: 's1', t: '方向已定', d: '只用 LINE；成員一次性代碼＋網站確認', ok: true, st: tag(true, '完成') },
    { key: 's2', t: '授權邊界、揭露文字、保留期限', d: '2026-10-13 核准', ok: true, st: tag(true, '完成') },
    { key: 's3', t: '密鑰放進環境', d: 'Messaging API channel 的 secret 與 token（Owner 本人設定）', ok: line.configured, st: tag(line.configured, '完成', '等 Owner') },
    { key: 's4', t: 'webhook 驗證', d: line.verified ? `最近一次收到 ${when}` : hook ? `在 LINE 後台填入 webhook URL 並按 Verify：${hook}` : '密鑰設定後才會開始', ok: line.verified, st: tag(line.verified, '已連線', '待驗證') },
    { key: 's5', t: '主動推送（提醒、摘要）', d: line.pushOn ? '已開啟：只推本人、每日上限' : '預設關閉；Owner 開了環境開關，成員自己打開的種類才會送', ok: line.pushOn, st: tag(line.pushOn, '開著', '關著', 'muted') }
  ];
  const stepTbl = ssotTable({
    id: 'slSteps', label: '開通步驟', keyNav: false, onRow: () => {}, rows: steps,
    cols: [
      { k: 't', label: '開通步驟', type: 'html', w: '300px', get: r => `<span class="sl-ck${r.ok ? ' ok' : ''}">${r.ok ? svg('check', 13) : svg('clock', 13)}<span>${esc(r.t)}</span></span>` },
      { k: 'd', label: '要做什麼', type: 'html', get: r => `<span class="sd-q" title="${esc(r.d)}">${esc(r.d)}</span>` },
      { k: 'st', label: '狀態', type: 'html', w: '110px', get: r => r.st }
    ]
  });
  const team = (line.team || []).map(t => ({ key: t.actor, ...t }));
  const teamTbl = ssotTable({
    id: 'slTeam', label: '成員連結', keyNav: false, onRow: () => {}, rows: team, empty: '官方帳號開通後才看得到誰連結了',
    cols: [
      { k: 'who', label: '成員', type: 'html', w: '200px', get: r => `<span class="sd-who">${sdAv(r.actor)}<span>${esc(person(r.actor))}</span></span>` },
      { k: 'line', label: 'LINE', type: 'html', w: '140px', get: r => (r.state === 'linked' ? (r.pushEnabled ? '<span class="ssot-tag ok">已連結</span>' : '<span class="ssot-tag danger">推播失效</span>') : '<span class="ssot-tag muted">未連結</span>') },
      { k: 'push', label: '推播', type: 'html', get: r => esc(r.state !== 'linked' ? '收不到私訊 · 只有站內通知' : r.pushEnabled ? '推播正常' : '封鎖了官方帳號 · 改站內通知') }
    ]
  });
  return `<div class="sl-page">${slHead('組織設定 · 只有負責人看得到', 'LINE 官方帳號', esc(sub), right)}${stepTbl}
    <div class="sl-sech"><span class="sd-lbl b">成員連結</span><span class="sd-hint">${esc(quota)}</span></div>${teamTbl}
    <div class="sl-foot">成員看不到這一頁；只看得到自己的「我的 LINE 與推播」</div></div>`;
}

/* ------------------------------------------------------------------ */
/* S-11 匯入 LINE 對話（只有負責人）                                     */
/* ------------------------------------------------------------------ */
function slReadFile(f) {
  if (!f) return;
  if (!/\.txt$/i.test(f.name || '') && f.type && f.type !== 'text/plain') return toast('只收 LINE 匯出的 .txt');
  if (f.size > 2e6) return toast('檔案超過 2MB。請在 LINE 匯出較短的區間');
  const reader = new FileReader();
  reader.onload = () => sgLoad(String(reader.result || ''));
  reader.readAsText(f);
}
function slLoadRaw() {
  const raw = String(SG.an.raw || '').trim();
  if (!raw) { S.sl.paste = true; runtime._afterRender = () => getById('sgRaw')?.focus(); render(); return toast('先貼上 LINE 的聊天記錄，或選一個 .txt 檔'); }
  sgLoad(raw);
}
function slRunsTable() {
  const adopted = keys => SG.cands.filter(c => keys.includes(c.id) && c.st === 'adopted').length;
  const rows = SG.runs.map((r, i) => ({ key: 'run' + i, r }));
  const dash = '<span class="ssot-dim">—</span>';
  return `<div class="sd-lbl b sl-sec">這一次的分析紀錄（只留在這個分頁）</div>` + ssotTable({
    id: 'slRuns', label: '這一次的分析紀錄', keyNav: false, onRow: () => {}, rows, empty: '還沒有分析過',
    cols: [
      { k: 'at', label: '時間', type: 'html', w: '120px', get: x => esc(x.r.at.slice(5).replace('-', '/')) },
      { k: 'type', label: '動作', type: 'html', w: '130px', get: x => `<span class="ssot-tag ${x.r.found == null ? 'ok' : 'info'}">${esc(x.r.type)}</span>` },
      { k: 'g', label: '對話', type: 'html', get: x => `<span class="sd-q">${esc(x.r.group)}</span>` },
      { k: 'span', label: '區間', type: 'html', w: '130px', get: x => esc((sgWhen(x.r.from) || '—') + (x.r.to && x.r.to !== x.r.from ? '–' + sgWhen(x.r.to) : '')) },
      { k: 'n', label: '則數', type: 'html', w: '60px', get: x => String(x.r.sent) },
      { k: 'm', label: '遮蔽', type: 'html', w: '60px', get: x => (x.r.found == null ? String(x.r.masks) : dash) },
      { k: 'f', label: '找到', type: 'html', w: '60px', get: x => (x.r.found == null ? dash : String(x.r.found)) },
      { k: 'a', label: '已採納', type: 'html', w: '70px', get: x => (x.r.found == null ? dash : String(adopted(x.r.keys))) },
      { k: 'who', label: '誰', type: 'html', w: '120px', get: x => sdWho(x.r.by) }
    ]
  });
}
function slImportEmpty() {
  const demo = initialState.mode === 'showcase';
  const drop = `<div class="sl-drop${S.sl.drag ? ' on' : ''}" data-sl-drop
      ${bind('dragover', event => { event.preventDefault(); if (!S.sl.drag) { S.sl.drag = true; event.currentTarget && event.currentTarget.classList && event.currentTarget.classList.add('on'); } })}
      ${bind('dragleave', (event, element) => { S.sl.drag = false; element.classList.remove('on'); })}
      ${bind('drop', event => { event.preventDefault(); S.sl.drag = false; slReadFile(event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]); })}>
      <span class="sl-drop-ic">${svg('upload', 30)}</span>
      <b>把 LINE「傳送聊天記錄」匯出的 .txt 拖進來，或直接貼上</b>
      <span class="sd-hint">LINE 群組選單 › 其他設定 › 傳送聊天記錄 · 單檔 2MB 內 · 一次最多 ${CV_MAX_DAYS} 天、${CV_MAX_MSGS} 則</span>
      <div class="sl-drop-a"><label class="btn sm sd-soft">${svg('fileTxt', 12)} 選擇 .txt 檔<input type="file" accept=".txt,text/plain" hidden ${bind('change', (event, element) => slReadFile(element.files && element.files[0]))}></label>
        <button type="button" class="btn sm sd-soft${S.sl.paste ? ' on' : ''}" data-sl-paste aria-expanded="${!!S.sl.paste}" ${bind('click', () => { S.sl.paste = !S.sl.paste; runtime._afterRender = () => getById('sgRaw')?.focus(); render(); })}>${svg('clipboard', 12)} 貼上文字</button>
        ${demo ? `<button type="button" class="sd-link" data-sl-demo ${bind('click', () => sgLoad(sgDemoText(), true))}>載入示範對話</button>` : ''}</div>
      <textarea id="sgRaw" class="sl-raw" rows="5" ${S.sl.paste ? '' : 'hidden'} placeholder="或直接貼上 LINE 聊天記錄，再按右上「讀取這段對話」" ${bind('input', (event, element) => { SG.an.raw = element.value; })}>${esc(SG.an.raw)}</textarea>
    </div>`;
  const right = `<div class="sr-head-r"><button type="button" class="btn pri sm" data-sl-read ${bind('click', slLoadRaw)}>讀取這段對話</button></div>`;
  return slHead('還沒有接上群組時的補充入口', '匯入 LINE 對話', '只留在這個分頁：不上傳、不保存；確認後的去識別化版本才可能送給 AI（目前未開放）', right) + drop + slRunsTable();
}
const SL_ATTACH = { image: 1, video: 1, audio: 1, file: 1 };
function slMaskTags(m) {
  if (m.type === 'system' || m.type === 'sticker') return `<span class="ssot-dim">${m.type === 'sticker' ? '不送出' : '—'}</span>`;
  if (m.excluded) return '<span class="ssot-dim">排除</span>';
  const kinds = [...new Set(m.segments.filter(s => s.mask && !s.mask.restored).map(s => s.mask.kind))];
  const sus = m.segments.some(s => s.suspect && !SG.an.kept.includes(s.text));
  return (sus ? '<span class="ssot-tag danger">疑似人名</span>' : '') + kinds.map(k => `<span class="ssot-tag info">${esc(cvMaskLabels[k] || k)}</span>`).join('') + (SL_ATTACH[m.type] ? '<span class="ssot-tag muted">附件佔位</span>' : '');
}
function slSideSeg(n, i) {
  const v = SG.an.sides[n] || 'client';
  const grp = v === 'vendor' || v === 'other' ? 'other' : v;
  const b = (k, label) => `<button type="button" class="${grp === k ? 'on' : ''}" aria-pressed="${grp === k}" ${bind('click', () => sgSide(i, k === 'other' ? (grp === 'other' ? v : 'other') : k))}>${label}</button>`;
  const sub = grp === 'other' ? `<select class="sl-mini" aria-label="${esc(n)} 是哪一種其他" ${bind('change', (event, element) => sgSide(i, element.value))}><option value="other" ${v === 'other' ? 'selected' : ''}>其他</option><option value="vendor" ${v === 'vendor' ? 'selected' : ''}>廠商</option></select>` : '';
  return `<div class="sl-side"><span class="sl-side-n" title="${esc(n)}">${esc(n)}</span><span class="ssot-seg">${b('us', '我方')}${b('client', '客戶')}${b('other', '其他')}</span>${sub}</div>`;
}
/** 將送出的版本：遮蔽塊點一下還原、疑似人名點一下遮蔽（與 sgSegs 相同，但不用字串 onclick）。 */
function slSegs(m) {
  return m.segments.map(seg => {
    if (seg.mask) return `<button type="button" class="sg-mk ${seg.mask.restored ? 'off' : ''}" title="${seg.mask.restored ? '已還原，點一下重新遮蔽' : esc(cvMaskLabels[seg.mask.kind]) + '，點一下還原'}" ${bind('click', event => { event.stopPropagation(); sgToggle('restored', seg.mask.key); })}>${esc(seg.text)}</button>`;
    if (seg.suspect && !SG.an.kept.includes(seg.text)) return `<button type="button" class="sg-sus" title="疑似人名，點一下遮蔽" ${bind('click', event => { event.stopPropagation(); sgAddTerm(seg.text, 'person'); })}>${esc(seg.text)}</button>`;
    return esc(seg.text);
  }).join('');
}
/* 在原文欄選字 → 帶進「補遮蔽」那一格。只填值、不重繪，選取才不會被打斷。 */
listen('mouseup', e => {
  if (S.wb !== 'signal' || S.sr.node !== 'import' || !e.target.closest || !e.target.closest('.sl-orig')) return;
  const sel = selection(), t = String(sel ? sel.toString() : '').trim(), inp = root.querySelector('#sgPick');
  if (inp && t.length >= 2 && t.length <= 40 && !t.includes('\n')) { SG.an.pick = t; inp.value = t; }
});
function slImportLoaded() {
  const an = SG.an, slice = sgSlice(), over = sgOverLimit(slice), res = over ? null : sgDeid();
  const confirmed = !!(res && an.confirmed && an.confirmed.fp === res.fingerprint);
  const stale = !!(res && an.confirmed && !confirmed);
  const leaks = res ? cvFindLeaks(res) : [];
  const sus = res ? sgPending(res) : [];
  const span = an.from ? `${sgWhen(an.from)}–${sgWhen(an.to)}` : '';
  const cap = [an.title, an.demo ? '示範對話' : '', span, `${slice.length} 則`].filter(Boolean).join(' · ');
  const right = `<div class="sr-head-r"><button type="button" class="sd-link" data-sl-reset ${bind('click', sgReset)}>換一段對話</button></div>`;
  const stepN = confirmed ? 3 : 1;
  const caps = ['選取', '去識別化', '確認'].map((t, i) => `<span class="sl-cap${i < stepN ? ' done' : i === stepN ? ' on' : ''}">${svg(i < stepN ? 'check' : 'chevronRight', 12)} ${t}</span>`).join('') + `<span class="sl-cap lock">${svg('lock', 12)} 送出（未開放）</span>`;
  const rows = res ? res.messages.map(m => ({ key: m.id, m })) : [];
  const table = res ? ssotTable({
    id: 'slPair', label: '去識別化對照', keyNav: false, onRow: () => {}, rows,
    cols: [
      { k: 'who', label: '誰 · 何時', type: 'html', w: '130px', get: x => `<span class="sl-who2"><b>${esc(x.m.speaker || '系統')}</b><em>${esc(sgWhen(x.m.at))}</em></span>` },
      { k: 'orig', label: '原文', type: 'html', get: x => `<span class="sl-orig sl-cell" title="${esc((an.byId[x.m.id] || {}).text || '')}">${sgText((an.byId[x.m.id] || {}).text || '')}</span>` },
      { k: 'out', label: '將送出的版本', type: 'html', get: x => (x.m.sent ? `<span class="sl-cell">${slSegs(x.m)}</span>` : `<span class="ssot-dim">${x.m.excluded ? '已排除，不送出' : '不送出'}</span>`) },
      { k: 'mask', label: '遮了什麼', type: 'html', w: '150px', get: x => `<span class="sl-tags">${slMaskTags(x.m)}</span>` },
      {
        k: 'x', label: '', type: 'html', w: '64px',
        get: x => (x.m.type === 'system' || x.m.type === 'sticker' ? '' : `<button type="button" class="sd-link sd-hov" data-sl-ex="${esc(x.m.id)}" ${bind('click', event => { event.stopPropagation(); sgToggle('excluded', x.m.id); })}>${x.m.excluded ? '放回' : '排除'}</button>`)
      }
    ]
  }) : '';
  const kv = (k, v) => `<dt>${esc(k)}</dt><dd>${v}</dd>`;
  const aside = `<aside class="ssot-insp sl-insp sl-imp" aria-label="這一份">
    <div class="sd-tabs"><button type="button" class="on">這一份</button><button type="button" disabled title="AI 分析尚未開放">AI <span class="ssot-tag info">未開放</span></button></div>
    <dl class="ssot-kv">
      ${kv('區間', `<span class="sl-range"><input type="date" aria-label="從" value="${esc(an.from)}" min="${esc(an.min)}" max="${esc(an.max)}" ${bind('change', (event, element) => sgRange('from', element.value))}>–<input type="date" aria-label="到" value="${esc(an.to)}" min="${esc(an.min)}" max="${esc(an.max)}" ${bind('change', (event, element) => sgRange('to', element.value))}></span>`)}
      ${kv('歸到專案', `<select class="sl-sel" aria-label="歸到哪個專案" ${bind('change', (event, element) => { SG.an.proj = element.value; })}>${sgProjOptions(an.proj)}</select>`)}
      ${kv('會送出', res ? `${res.stats.sent} 則 · 約 ${res.stats.chars} 字` : '—')}
    </dl>
    <div class="sd-lbl b">發話者是哪一邊</div>${an.speakers.map(slSideSeg).join('')}
    ${sus.length ? `<div class="sl-sus-h">疑似人名 · 都決定了才能確認</div>${sus.map(t => `<div class="sl-sus" data-sl-sus="${esc(t)}"><b>${esc(t)}</b><button type="button" class="sd-link" ${bind('click', () => sgAddTerm(t, 'person'))}>遮蔽</button><button type="button" class="sd-link" ${bind('click', () => sgKeep(t))}>不是人名</button></div>`).join('')}` : ''}
    <div class="sl-pick"><input type="text" id="sgPick" class="sl-in" value="${esc(an.pick)}" placeholder="補遮蔽：輸入或在原文選取" ${bind('input', (event, element) => { SG.an.pick = element.value; })} ${bind('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); sgAddTerm(SG.an.pick, SG.an.pickKind); } })}>
      <select class="sl-mini" aria-label="這是什麼" ${bind('change', (event, element) => { SG.an.pickKind = element.value; })}>${[['person', '人名'], ['company', '公司'], ['term', '其他']].map(([v, t]) => `<option value="${v}" ${an.pickKind === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <button type="button" class="sd-link" ${bind('click', () => sgAddTerm(SG.an.pick, SG.an.pickKind))}>${svg('plus', 12)} 遮蔽</button></div>
    ${an.terms.length ? `<div class="sl-terms">${an.terms.map((t, i) => `<span class="sg-term">${esc(t.text)}<button type="button" aria-label="移除 ${esc(t.text)}" ${bind('click', () => sgDropTerm(i))}>${svg('x', 10)}</button></span>`).join('')}</div>` : ''}
    <div class="sl-pop-row"><span>保留金額</span>${slSw(an.keepAmounts, '保留金額', on => sgKeepAmounts(on), 'data-sl-amounts')}</div>
    ${over ? `<div class="sl-warn">${svg('warn', 13)} ${esc(over)}</div>` : ''}
    ${leaks.length ? `<div class="sl-warn">${svg('warn', 13)} 送出內容裡還有已遮蔽的原字：${leaks.map(esc).join('、')}。不能確認</div>` : ''}
    ${stale ? `<div class="sl-warn">${svg('warn', 13)} 確認之後內容有變動，要重新確認</div>` : ''}
    <button type="button" class="btn sl-confirm${confirmed ? ' done' : ''}" data-sl-confirm ${!res || confirmed || leaks.length || sus.length ? 'disabled' : ''} ${bind('click', sgConfirm)}>${confirmed ? `${svg('check', 12)} 已確認（指紋 ${esc(res.fingerprint.slice(0, 8))}）` : sus.length ? `已檢查，確認這一份（還有 ${sus.length} 個沒決定）` : '已檢查，確認這一份'}</button>
    <div class="sl-lock">${svg('lock', 13)}<span>送出 AI 分析尚未開放：模型供應商還沒指定前，對話不離開這個分頁。</span></div>
    <button type="button" class="btn sm sd-soft" data-sl-detect ${over ? 'disabled' : ''} ${bind('click', sgDetect)}>${svg('search', 12)} 用規則找出要追的事（本機）</button>
    ${an.found ? `<button type="button" class="sd-link" ${bind('click', srOpenCands)}>找到 ${an.found.total} 則，在「詢問與回覆 › 待確認」${svg('goto', 11)}</button>` : '<div class="sd-hint">找到的進「詢問與回覆 › 待確認」</div>'}
  </aside>`;
  const main = `<div class="ssot-main">${slHead(cap, '去識別化：看過右欄就是會送出的全文', '', right)}<div class="sl-caps">${caps}</div>${over ? `<div class="sl-warn">${svg('warn', 13)} ${esc(over)}</div>` : ''}${table}
    <div class="sl-foot">在原文選字 → 右側「補遮蔽」自動帶入 · 點遮蔽塊可還原 · 每列右邊可排除整則</div></div>`;
  return `<div class="ssot-split open sl-split">${main}${aside}</div>`;
}
function slImportView() { return SG.an.msgs.length ? slImportLoaded() : slImportEmpty(); }

/* ------------------------------------------------------------------ */
/* S-13 全域逾期提示與徽章：資料與規則（給全域外殼用）                    */
/* ------------------------------------------------------------------ */
/** 我要回的：問我，或問公司（全員）而不是我自己問的（S-12：向公司的詢問也算「問我的」）。 */
const slForMe = r => r.to === DB.me || (r.to === '*' && r.from !== DB.me);
/** 逾期未回（滿 24 小時沒有第一則回覆）。一次一則的順序：要我回的在前，同一種等最久的在前。 */
function sigAlerts() {
  return (DB.requests || [])
    .filter(r => rqPending(r) && rqState(r) === 'late' && (slForMe(r) || r.from === DB.me))
    .sort((a, b) => Number(slForMe(b)) - Number(slForMe(a)) || a.sentAt - b.sentAt);
}
/** 訊號徽章：逾期未回＋等我回＋等對方＋今天到期的提醒；紅色＝其中有逾期。不計入的另列。 */
/** 全域外殼的通知鈴在不在（D 線第 24 輪的 global-shell 把 #noticeBtn 改成 .gs-bell 放在左軌）。 */
function slShellBell() { const b = root.querySelector('#noticeBtn.gs-bell'); return !!b && b.isConnected; }
function sigBadge() {
  const pend = (DB.requests || []).filter(r => rqPending(r) && rqState(r) !== 'late');
  const alerts = sigAlerts();
  const today = rqLocalDay(Date.now());
  const late = alerts.length;
  const lateMine = alerts.filter(slForMe).length;
  const waitMe = pend.filter(slForMe).length;
  const waitThem = pend.filter(r => r.from === DB.me && !slForMe(r)).length;
  // 今天到期的提醒：還沒送出的，以及已經送出（站內或 LINE）但本人還沒打開、還沒按完成的——到時間不代表處理了。
  const remindToday = (DB.reminders || []).filter(r => r.who === DB.me && r.at && rqLocalDay(r.at) === today && (r.st === 'pending' || r.st === 'scheduled' || r.st === 'sending' || ((r.st === 'sent' || r.st === 'failed') && !r.seenAt))).length;
  const cands = isOwner() && typeof sgOpenCands === 'function' ? sgOpenCands().length : 0;
  const findings = typeof sdFdRows === 'function' ? sdFdRows().length : 0;
  const notices = typeof ntItems === 'function' ? ntItems().filter(i => !i.seen && i.kind !== 'ask').length : 0;
  // 通知未讀：全域外殼的通知鈴（D 線 G-05，#noticeBtn.gs-bell）在的時候由鈴自己顯示，不算進訊號徽章（同一件事不算兩次）；
  // 外殼還沒上線、鈴被藏起來時仍算進來，否則在其他模組完全看不到有新通知。
  const noticeIn = !slShellBell();
  return { total: late + waitMe + waitThem + remindToday + (noticeIn ? notices : 0), late, lateMine, waitMe, waitThem, remindToday, notices, noticeIn, excluded: { cands, findings, notices: noticeIn ? 0 : notices } };
}
function sigBadgePopHtml(b = sigBadge()) {
  const row = (k, v, red) => `<div class="sl-bp-r"><span>${esc(k)}</span><b class="${red ? 'red' : ''}">${esc(v)}</b></div>`;
  return `<div class="sl-bp-h">訊號 · ${b.total} 件要你處理</div>
    ${row('逾期未回', b.late + (b.lateMine ? `（要你回 ${b.lateMine}）` : ''), b.late > 0)}${row('等我回', String(b.waitMe))}${row('等對方', String(b.waitThem))}${row('今天到期提醒', String(b.remindToday))}${b.noticeIn ? row('通知未讀', String(b.notices)) : ''}
    <div class="sl-bp-x">不算在徽章：${isOwner() ? `LINE 待確認 ${b.excluded.cands} · ` : ''}系統發現 ${b.excluded.findings}${b.noticeIn ? '' : ` · 通知 ${b.notices}（通知另有自己的數字）`}</div>`;
}
/* 現行頂端橫幅改成細條、一次一則（S-13 ②）。全域外殼（D 線第 24 輪）會決定它擺在哪裡。 */
rqAlarmHtml = function () {
  const list = sigAlerts();
  if (!list.length) return '';
  const f = list[0], h = Math.floor(rqAge(f)), mine = slForMe(f);
  const text = mine ? `${person(f.from)} 問「${rqText(f)}」已超過 ${h} 小時沒回` : `你問 ${rqName(f.to)}「${rqText(f)}」已超過 ${h} 小時沒回`;
  const act = mine
    ? `<button type="button" class="sl-bar-a" data-sl-bar="reply" ${bind('click', () => srFocus(f.id))}>現在回覆</button>`
    : `<button type="button" class="sl-bar-a" data-sl-bar="chase" ${bind('click', () => rqNudge(f.id))}>追蹤回覆</button>`;
  const all = `<button type="button" class="sl-bar-a" data-sl-bar="all" ${bind('click', () => { if (space !== 'team') switchSpace('team'); Object.assign(S.sr, { chip: 'late', src: '', to: '', type: '', q: '' }); srGo('rq'); })}>看全部 ${list.length} 件</button>`;
  return `<div class="rq-alarm sl-bar" role="alert">${svg('clock', 14)}<span class="rq-alarm-t">${esc(text)}</span><span class="rq-alarm-a">${act}${all}</span></div>`;
};

/* ------------------------------------------------------------------ */
/* S-12 成員視角                                                       */
/* ------------------------------------------------------------------ */
/* 系統發現：伺服器給的範圍（findingScope）為準；自己負責或審核的任務、自己負責的承諾一定算（剛新增、還沒重新整理的也算）。 */
const slBaseBuildSignals = buildSignals;
buildSignals = function () {
  const all = slBaseBuildSignals();
  const scope = DB.findingScope;
  if (isOwner() || !scope || typeof scope !== 'object') return all;
  const has = (list, id) => Array.isArray(list) && list.includes(id);
  return all.filter(sg => {
    const id = String(sg.id || '');
    let m;
    if (id.startsWith('sig-vch')) return !!scope.voucher;
    if ((m = id.match(/^sig-(?:due|age|blk|ev)-(.+)$/))) { const i = ISS(m[1]); return has(scope.issues, m[1]) || (!!i && (i.owner === DB.me || i.reviewer === DB.me)); }
    if ((m = id.match(/^sig-cmt-(.+)$/))) { const c = (DB.commitments || []).find(x => x.id === m[1]); return has(scope.commitments, m[1]) || (!!c && c.owner === DB.me); }
    if ((m = id.match(/^sig-thr-(.+)$/))) return has(scope.threads, m[1]);
    return true;
  });
};
/* LINE 判讀的待確認是負責人匯入的（匯入只有負責人），成員的表與篩選都不放。 */
const slBaseAllRows = srAllRows;
srAllRows = function () {
  const rows = slBaseAllRows();
  return isOwner() ? rows : rows.filter(x => x.kind !== 'cand');
};
const SL_CHIPS_ALL = SR_CHIPS.slice();
function slSyncChips() {
  const want = isOwner() ? SL_CHIPS_ALL : SL_CHIPS_ALL.filter(c => c[0] !== 'cand');
  if (SR_CHIPS.length !== want.length) SR_CHIPS.splice(0, SR_CHIPS.length, ...want);
  if (!isOwner() && S.sr.chip === 'cand') S.sr.chip = 'all';
}
const slBaseTree = srTree;
srTree = function (rows) {
  const html = slBaseTree(rows);
  return isOwner() ? html : html.replace(/<button[^>]*data-sr-node="(?:official|import)"[^>]*>[\s\S]*?<\/button>/g, '');
};
srLineFlag = function () {
  const line = slLine();
  return line.me.state === 'linked' && !line.me.pushEnabled ? '失效' : '';
};
const slBaseMaster = srMaster;
srMaster = function () {
  const html = slBaseMaster();
  if (isOwner()) return html;
  const chase = rqBlockers().filter(r => r.from === DB.me).length;
  const sum = `${esc(person(DB.me))} 的視角：只列我問的、問我的、我在的群組${chase ? ` · 要追蹤 ${chase} 件` : ''}`;
  return html.replace(/<div class="sr-sum">[\s\S]*?<\/div>/, `<div class="sr-sum" data-sl-member>${sum}</div>`);
};
/* 對方逾期（我問的、超過 24 小時沒回）：點狀態開浮層「追蹤回覆／結案」，追蹤過才能收工。 */
const slStGet = SR_COLS[0].get;
SR_COLS[0].get = x => {
  const html = slStGet(x);
  if (x.kind !== 'req' || x.group !== 'now' || !x.r || x.r.kind === 'promise' || x.asker !== DB.me || rqCanAnswer(x.r)) return html;
  return `<button type="button" class="sl-stbtn" data-sl-chase="${esc(x.id)}" title="追蹤回覆或結案" ${bind('click', (event, element) => { event.stopPropagation(); slChasePop(element, x.id); })}>${html}</button>`;
};
function slChasePop(anchor, id) {
  const r = rqFind(id);
  if (!r) return;
  const done = rqNudgedAfterLate(r);
  const html = `<div class="sd-pop-h">${esc(rqName(r.to))} 已逾期 ${esc(rqOver(r))} 沒回（${r.seenAt ? '已讀' : '未讀'}）</div>
    <div class="sd-pop-a sl-pop-a"><button type="button" class="btn pri sm" data-sd-focus data-sl-chase-go ${bind('click', () => { sdPopClose(); rqNudge(id); })}>${svg('bell', 12)} ${done ? '再追蹤一次' : '追蹤回覆'}</button><button type="button" class="sd-link" data-sl-chase-close ${bind('click', () => { sdPopClose(); rqResolve(id); })}>結案</button></div>
    <div class="sd-hint">${done ? '已追蹤過，可以收工' : '追蹤過才能收工'}；他回了這列會變綠</div>`;
  sdPopOpen(anchor, html, 340, { chase: id });
}

/* ------------------------------------------------------------------ */
/* 掛上訊號模組：設定區三個節點                                           */
/* ------------------------------------------------------------------ */
const slBaseSignal = VIEWS.signal;
VIEWS.signal = tab => {
  if (space !== 'team') return slBaseSignal(tab);
  slSyncChips();
  if (SR_NODE_TAB[S.sr.node] !== tab) S.sr.node = tab === 1 ? 'import' : tab === 2 ? 'handled' : tab === 3 ? 'myline' : 'rq';
  // 成員沒有這兩個節點：不顯示鎖頭，直接回到自己的頁（S-12）。
  if (!isOwner() && (S.sr.node === 'official' || S.sr.node === 'import')) {
    S.sr.node = S.sr.node === 'official' ? 'myline' : 'rq';
    tab = SR_NODE_TAB[S.sr.node];
    S.tab = tab;
  }
  const n = S.sr.node;
  if (n !== 'myline' && n !== 'official' && n !== 'import') return slBaseSignal(tab);
  if (n !== 'import') sgLineEnsure();
  const body = n === 'myline' ? slMyLineView() : n === 'official' ? slOfficialView() : slImportView();
  return `<div class="op-shell sr-shell">${srTree(srAllRows())}<div class="op-main">${body}</div></div>`;
};

/* 徽章：只算 sigBadge 的四項（通知改由右上鈴鐺單獨顯示，同一件事不算兩次）；hover／focus 看分項。 */
root.insertAdjacentHTML('beforeend', '<div class="sl-bp" id="slBadgePop" role="tooltip" hidden></div>');
function slBadgeShow(anchor) {
  const pop = getById('slBadgePop');
  if (!pop || !anchor) return;
  pop.innerHTML = sigBadgePopHtml();
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  const vw = window.innerWidth || 1200, vh = window.innerHeight || 800, h = pop.offsetHeight || 220, w = pop.offsetWidth || 300;
  pop.style.left = Math.max(8, Math.min(r.right + 8, vw - w - 8)) + 'px';
  pop.style.top = Math.max(8, Math.min(r.top, vh - h - 8)) + 'px';
}
function slBadgeHide() { const pop = getById('slBadgePop'); if (pop) pop.hidden = true; }
const slBaseEnhance = enhanceView;
enhanceView = function () {
  slBaseEnhance();
  const rail = [...root.querySelectorAll('#rail .rail-i')].find(e => (e.querySelector('em')?.textContent || '').trim() === '訊號');
  if (!rail) return;
  const b = sigBadge();
  rail.querySelector('.bdg')?.remove();
  rail.classList.toggle('rq-late', b.late > 0);
  if (b.total) rail.insertAdjacentHTML('beforeend', `<i class="bdg ${b.late ? 'rq-bdg' : ''}" data-sl-badge title="${esc(`逾期未回 ${b.late} · 等我回 ${b.waitMe} · 等對方 ${b.waitThem} · 今天到期提醒 ${b.remindToday}${b.noticeIn ? ` · 通知未讀 ${b.notices}` : ''}`)}">${b.total}</i>`);
  if (!rail.dataset.slHover) {
    rail.dataset.slHover = '1';
    rail.addEventListener('mouseenter', () => slBadgeShow(rail));
    rail.addEventListener('mouseleave', slBadgeHide);
    rail.addEventListener('focus', () => slBadgeShow(rail));
    rail.addEventListener('blur', slBadgeHide);
    rail.addEventListener('click', slBadgeHide);
  }
};

/* ⌘K：成員沒有「LINE 待確認」；加「我的 LINE 與推播」。 */
const slBaseCmdk = buildCmdk;
buildCmdk = () => {
  const items = slBaseCmdk().filter(i => isOwner() || !(i.g === '訊號' && i.t === 'LINE 待確認'));
  if (space !== 'team') return items;
  return [...items, { g: '訊號', t: '我的 LINE 與推播', s: '要私訊我的事、每日摘要時間', h: 'LINE 推播 私訊 摘要', ic: 'goto', run: () => srGo('myline') }];
};
