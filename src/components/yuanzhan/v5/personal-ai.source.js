/* ==================================================================
   個人空間 · 個人 AI（AIINPUT-LEGACY-2）

   你自己的 AI，不是公司 AI（AIINPUT-LEGACY-1，RES-040 §3.1）：
   - 只在個人空間出現；圓展空間的側欄沒有它。
   - 只讀你自己的私人資料：私人日誌、私人日誌裡誕生的物件、個人空間的檔案與連結（AIINPUT-LEGACY-3）。
     讀不到公司資料（團隊日誌、專案、金流），也讀不到別人的任何東西。答案裡的依據是「［名稱］」。
   - 對話只存在這個瀏覽器（localStorage，以席位分開），伺服器只記用量（personal_ai_runs）。
   - 額度、頻率、模型錯誤由伺服器照實回覆，畫面照實顯示。
   ================================================================== */

const PAI_API = '/api/company/operating/personal-ai';
/** 只留最近這麼多則：送出時伺服器也只取最近一段，留太多只是佔瀏覽器空間 */
const PAI_KEEP = 80;
const PAI = { msgs: null, draft: '', busy: false };

if (!WB.some(w => w.id === 'pai')) WB.push({ id: 'pai', nm: '個人 AI', ic: 'bot', scn: '', rule: '', tabs: ['對話'] });

function paiStoreKey() { return 'personal-ai:v1:' + DB.me; }
function paiLoad() {
  if (PAI.msgs) return PAI.msgs;
  PAI.msgs = [];
  try {
    const saved = JSON.parse(localStorage.getItem(paiStoreKey()) || '[]');
    if (Array.isArray(saved)) PAI.msgs = saved.filter(m => m && (m.sender === 'user' || m.sender === 'ai') && typeof m.content === 'string').slice(-PAI_KEEP);
  } catch (_) { /* 私密瀏覽或被封鎖：這次只留在記憶體 */ }
  return PAI.msgs;
}
function paiSave() {
  try { localStorage.setItem(paiStoreKey(), JSON.stringify(PAI.msgs.slice(-PAI_KEEP))); } catch (_) { /* 同上 */ }
}
function paiClear() {
  PAI.msgs = [];
  try { localStorage.removeItem(paiStoreKey()); } catch (_) { /* 同上 */ }
  render();
}

async function paiSend(preset) {
  if (PAI.busy) return;
  const input = root.querySelector('#paiInput');
  const text = String(preset ?? (input ? input.value : PAI.draft)).trim();
  if (!text) return;
  const msgs = paiLoad();
  msgs.push({ sender: 'user', type: 'text', content: text, at: Date.now() });
  PAI.draft = '';
  if (input && preset == null) { input.value = ''; paiInput(input); }
  PAI.busy = true;
  paiSave();
  paiRepaint(true);
  let reply;
  try {
    const res = await fetch(PAI_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // 錯誤與示範說明不是 AI 說過的話，不送回去
      body: JSON.stringify({ text, history: msgs.filter(m => !m.err && !m.demo).map(m => ({ sender: m.sender, type: 'text', content: m.content })) }),
    });
    const data = await res.json().catch(() => ({}));
    reply = data.ok ? { content: data.text, demo: !!data.demo } : { content: data.message || data.error || '個人 AI 沒有回答，請再試一次。', err: true };
  } catch (_) {
    reply = { content: '連不上個人 AI，請再試一次。', err: true };
  }
  // 錯誤只顯示（標成 err）：下一次送出時不會被當成 AI 說過的話
  msgs.push(Object.assign({ sender: 'ai', type: 'text', at: Date.now() }, reply));
  PAI.busy = false;
  paiSave();
  paiRepaint(true);
}
function paiInputKey(e) {
  if (e.key !== 'Enter') return;
  e.stopPropagation();
  // Shift+Enter 換行；注音／拼音選字中的 Enter 不是送出
  if (!e.shiftKey && !e.isComposing) { e.preventDefault(); paiSend(); }
}
function paiInput(el) {
  PAI.draft = el.value;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 200) + 'px';
}

function paiMsgHtml(m) {
  if (m.sender === 'user') return `<div class="ja-msg ja-u"><div class="ja-bubble">${esc(m.content).replace(/\n/g, '<br>')}</div></div>`;
  if (m.err) return `<div class="ja-msg ja-a"><div class="ja-st bad">${svg('warn', 12)} ${esc(m.content)}</div></div>`;
  const demo = m.demo ? '<div class="ja-acts"><span class="chip c-w">示範模式</span></div>' : '';
  return `<div class="ja-msg ja-a"><div class="ja-ans">${jaFormat(m.content, () => '')}</div>${demo}</div>`;
}
function paiThreadHtml() {
  const msgs = paiLoad();
  if (!msgs.length && !PAI.busy) {
    return `<div class="ja-start"><div class="ja-start-h">${svg('bot', 18)} 你的個人 AI</div>
      <p class="pai-note">只有你看得到。它讀得到你的私人日誌與個人檔案，讀不到公司資料。</p></div>`;
  }
  return msgs.map(paiMsgHtml).join('') + (PAI.busy ? '<div class="ja-msg ja-a"><div class="ja-think"><i></i><i></i><i></i> 想一下</div></div>' : '');
}
/** 只換對話串與按鈕，不重建輸入框：游標與注音組字不會被打斷。 */
function paiRepaint(toEnd) {
  const thread = root.querySelector('#paiThread');
  if (!thread) { render(); return; }
  thread.innerHTML = paiThreadHtml();
  const send = root.querySelector('#paiSendBtn');
  if (send) send.disabled = PAI.busy;
  const head = root.querySelector('.pai-head');
  if (head) head.hidden = !paiLoad().length;
  if (toEnd) requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
}

function paiView() {
  if (!OP_LIVE) return panel('個人 AI', '', `<div class="note">${svg('lock', 12)} 這個環境是預覽模式，個人 AI 沒有接上。</div>`);
  const hasMsgs = paiLoad().length > 0;
  runtime._afterRender = () => {
    const t = root.querySelector('#paiThread');
    if (t) t.scrollTop = t.scrollHeight;
  };
  return `<div class="ja pai">
    <section class="ja-main">
      <div class="ja-head pai-head" ${hasMsgs ? '' : 'hidden'}><button type="button" class="btn sm" id="paiClearBtn" onclick="paiClear()">${svg('x', 12)} 清除對話</button></div>
      <div class="ja-thread" id="paiThread" role="log" aria-label="和個人 AI 的對話">${paiThreadHtml()}</div>
      <div class="ja-comp">
        <textarea id="paiInput" rows="1" aria-label="問你的個人 AI" placeholder="問你的個人 AI…" title="Enter 送出 · Shift+Enter 換行" oninput="paiInput(this)" onkeydown="paiInputKey(event)">${esc(PAI.draft)}</textarea>
        <div class="ja-comp-b"><button type="button" class="btn sm pri" id="paiSendBtn" ${PAI.busy ? 'disabled' : ''} onclick="paiSend()">${svg('send', 12)} 送出</button></div>
      </div>
    </section></div>`;
}

VIEWS.pai = () => {
  // 重新整理後落在圓展空間：個人 AI 只屬於個人空間
  if (space !== 'personal') { S.wb = 'journal'; S.tab = 0; return VIEWS.journal(0); }
  return paiView();
};

/* ---------- 側欄與 ⌘K：只在個人空間 ---------- */
const paiBaseRenderRail = renderRail;
renderRail = function () {
  paiBaseRenderRail();
  const rail = root.querySelector('#rail');
  if (!rail) return;
  if (space === 'team') {
    rail.querySelectorAll('.rail-i').forEach(b => { if (b.querySelector('em')?.textContent.trim() === '個人 AI') b.remove(); });
    return;
  }
  const first = rail.querySelector('.rail-i');
  if (!first || rail.querySelector('.pai-rail')) return;
  if (S.wb === 'pai') first.classList.remove('on');
  first.insertAdjacentHTML('afterend', `<button type="button" class="rail-i pai-rail ${S.wb === 'pai' ? 'on' : ''}" onclick="nav('pai',0)">${svg('bot')}<em>個人 AI</em></button>`);
};
const paiBaseCmdk = buildCmdk;
buildCmdk = function () {
  const items = paiBaseCmdk();
  if (space !== 'personal') return items.filter(x => x.t !== '個人 AI');
  return [items[0], { g: '個人空間', t: '個人 AI', s: '只有你看得到', run: () => nav('pai', 0) }, ...items.slice(1)];
};
