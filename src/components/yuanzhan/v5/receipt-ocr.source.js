/* ==================================================================
   收據照本機辨識金額日期（第 26 輪補缺 26d · Owner #81）
   - 收據照依 #44 不送 AI、不記 AI 帳本、不接任何辨識服務：在本人的瀏覽器裡辨識（tesseract.js，
     Web Worker；worker 與核心由自家網域提供，只有辨識模型權重第一次從公開來源下載、之後讀快取）。
   - 收件匣卡片與檢查器的日期欄位下面（緊接金額、日期，在「是什麼／歸屬」之前；26e NB4）多一顆「辨識金額日期」（只有照片才有）。
   - 下載與辨識的進度只就地更新進度列（26e NB3），不整頁重畫：縮圖的短效網址不會因為進度被重抓。
   - 辨識出的金額、日期只當預填：填進這一筆的草稿欄位，本人核對或修改後按原本的確認才存。
     已經填了金額就不覆蓋，只在提示裡說辨識到多少。
   - 跑不動、載入失敗或辨識不到：一行提示，照舊手填。
   ================================================================== */
const RO = { run: null, note: {} };
/* 這次在這台裝置上剛選的檔案：辨識直接讀本機那一份，不必再下載一次。 */
const roLocal = new WeakMap();
const roBaseRead = cfReadFile;
cfReadFile = async function (file) {
  const f = await roBaseRead(file);
  if (f && typeof f === 'object') roLocal.set(f, file);
  return f;
};

const roBaseFields = fcFields;
fcFields = function (x, onEnter) {
  const html = roBaseFields(x, onEnter);
  if (!x || !x.file || !cfIsImage(x.file) || !(x.file.objectKey || x.file.data || roLocal.has(x.file))) return html;
  // 放在日期那一格之後：負責人的歸屬晶片很多時，按鈕與提示仍緊貼金額、日期
  const d = html.indexOf('<span>日期</span>');
  const end = d < 0 ? -1 : html.indexOf('</label>', d);
  if (end >= 0) return html.slice(0, end + 8) + roRow(x) + html.slice(end + 8);
  const at = html.lastIndexOf('</div>');
  return at < 0 ? html + roRow(x) : html.slice(0, at) + roRow(x) + html.slice(at);
};
const roLabel = st => st.phase === 'loading' ? `下載辨識模型 ${Math.round((st.ratio || 0) * 100)}%` : '辨識中…（在你的裝置上）';
/** 進度只改進度列本身（文字與寬度），不呼叫 render()。找不到（換頁了）就算了，下次 render 會依 RO.run 畫回來。 */
function roPaintProgress(st) {
  const pct = Math.round((st.ratio || 0) * 100);
  root.querySelectorAll(`[data-ro-run="${CSS.escape(st.id)}"]`).forEach(box => {
    const label = box.querySelector('[data-ro-label]');
    if (label) label.textContent = roLabel(st);
    const bar = box.querySelector('.ro-bar');
    if (st.phase !== 'loading') { if (bar) bar.remove(); return; }
    const fill = bar && bar.querySelector('i');
    if (fill) fill.style.width = pct + '%';
  });
}

function roRow(x) {
  const st = RO.run && RO.run.id === x.id ? RO.run : null;
  const note = RO.note[x.id];
  const btn = (label, fn, attr, cls) => `<button type="button" class="btn sm ${cls || ''}" ${attr || ''} ${bind('click', fn)}>${label}</button>`;
  if (st && st.phase === 'ask') {
    return `<div class="ro-box" data-ro-ask="${esc(x.id)}"><b>第一次辨識要先下載文字辨識模型（約 ${st.mb} MB）</b><div class="ssot-dim">在這台裝置上辨識，照片不會送到任何服務；只下載一次。</div><div class="ro-acts">${btn('下載並辨識', () => roGo(true), 'data-ro-go', 'pri')}${btn('取消', () => roCancel(), 'data-ro-cancel')}</div></div>`;
  }
  if (st) {
    const pct = Math.round((st.ratio || 0) * 100);
    return `<div class="ro-box ro-run" data-ro-run="${esc(x.id)}" role="status"><span data-ro-label>${esc(roLabel(st))}</span>${st.phase === 'loading' ? `<span class="ro-bar"><i style="width:${pct}%"></i></span>` : ''}${btn('取消', () => roCancel(), 'data-ro-cancel')}</div>`;
  }
  return `<div class="ro-line" data-ro="${esc(x.id)}">${btn(`${svg('search', 12)}辨識金額日期`, () => roStart(x.id), `data-ro-btn="${esc(x.id)}" ${RO.run ? 'disabled' : ''}`, 'ro-btn')}${note ? `<span class="ro-note${note.ok ? '' : ' miss'}" role="status" data-ro-note>${esc(note.text)}</span>` : ''}</div>`;
}

const roFail = (id, why) => {
  RO.note[id] = { ok: false, text: (why ? why + '，' : '') + '請手填金額與日期' };
};
async function roStart(id) {
  if (RO.run) return;
  const x = DB.intake.find(y => y.id === id);
  if (!x || !x.file) return;
  fcReadCard(id);
  delete RO.note[id];
  let mod;
  try {
    mod = await import('@/lib/finance/receipt-ocr/ocr-client');
  } catch {
    roFail(id, '辨識功能載入失敗');
    return render();
  }
  if (!mod.ocrSupported()) {
    roFail(id, '這個瀏覽器跑不動本機辨識');
    return render();
  }
  RO.run = { id, phase: 'ask', mod, mb: mod.OCR_DOWNLOAD_MB, ratio: 0 };
  if (mod.ocrReady()) return roGo(false);
  render();
}
function roCancel() {
  if (RO.run && RO.run.ctrl) RO.run.ctrl.abort();
  RO.run = null;
  render();
}
/** 收據照片拿回本機：剛選的那份直接用；之前傳的用本人的短效網址取回（不經過任何辨識服務）。 */
async function roBlob(f) {
  const local = roLocal.get(f);
  if (local) return local;
  if (f.data) return (await fetch(f.data)).blob();
  const res = await fetch('/api/company/operating/uploads?key=' + encodeURIComponent(f.objectKey));
  if (!res.ok) throw Error('讀不到這張照片');
  const { downloadUrl } = await res.json();
  const img = await fetch(downloadUrl);
  if (!img.ok) throw Error('讀不到這張照片');
  return img.blob();
}
async function roGo(download) {
  const st = RO.run;
  if (!st) return;
  const x = DB.intake.find(y => y.id === st.id);
  if (!x || !x.file) return roCancel();
  const ctrl = new AbortController();
  Object.assign(st, { phase: download ? 'loading' : 'running', ctrl, ratio: 0 });
  render();
  try {
    const blob = await roBlob(x.file);
    if (RO.run !== st) return;
    const { guess } = await st.mod.recognizeReceipt(blob, (ratio, status) => {
      if (RO.run !== st) return;
      const phase = /recogniz/i.test(status) ? 'running' : st.phase;
      if (phase === st.phase && phase === 'running') return;
      st.phase = phase;
      st.ratio = ratio;
      roPaintProgress(st);
    }, ctrl.signal);
    if (RO.run !== st) return;
    RO.run = null;
    roApply(x, guess);
    render();
  } catch (e) {
    const canceled = ctrl.signal.aborted || String((e && e.message) || '') === 'canceled';
    if (RO.run === st) RO.run = null;
    if (!canceled) roFail(st.id, /照片/.test(String((e && e.message) || '')) ? '讀不到這張照片' : '這台裝置辨識失敗');
    render();
  }
}
/** 只當預填：空的金額才填；日期還是上傳當天的預設才換。都放在草稿，按確認才存。 */
function roApply(x, guess) {
  const d = fcReadCard(x.id);
  const filled = [], seen = [];
  if (guess && guess.amount != null) {
    const cur = cfAmtOf(x);
    if (cur == null) {
      d.amt = String(guess.amount);
      filled.push('金額 ' + nt(guess.amount));
    } else if (cur !== guess.amount) seen.push('金額 ' + nt(guess.amount));
  }
  if (guess && guess.date) {
    const cur = fcDateOf(x);
    if (!cur || cur === TODAY || cur === x.d) {
      if (cur !== guess.date) d.d = guess.date;
      filled.push('日期 ' + guess.date);
    } else if (cur !== guess.date) seen.push('日期 ' + guess.date);
  }
  if (!filled.length && !seen.length) return roFail(x.id, '照片裡找不到金額與日期');
  const parts = [];
  if (filled.length) parts.push('本機辨識：' + filled.join('、') + '（已填入，請核對後再確認）');
  if (seen.length) parts.push('也辨識到 ' + seen.join('、') + '，和你填的不同，沒有覆蓋');
  if (guess.amount == null) parts.push('金額請手填');
  else if (!guess.date) parts.push('日期請手填');
  RO.note[x.id] = { ok: true, text: parts.join('；') };
}
