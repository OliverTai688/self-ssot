/* ==================================================================
   節奏紀錄與活動的錄音（第 44 輪 · F 線 · Owner 2026-12-07 #68）
   - O-09 節奏的每一次（列內展開）：節奏設定「質性紀錄 ＋ 錄音」時，存過的那一次可以上傳、播放、下載錄音。
   - O-10 活動檢查器：活動可以上傳、播放、下載錄音。
   - 只收音訊、單檔 200 MB；只播放與下載，不做逐字稿；AI 不讀音檔。
   - 誰能聽：上傳的人、參與者、負責人（伺服器每次查；看不到的伺服器不回，畫面也不畫）。
   - 刪除：只有上傳的人，30 天內可還原（伺服器才是準）。
   - 資料庫模式打 /api/company/operating/media；預覽模式只畫標了「示範」的一列，不上傳、不存。
   ================================================================== */

const OMM_API = '/api/company/operating/media';
const OMM_MAX = 200 * 1024 * 1024;
const OMM_EXT = /\.(m4a|mp4a|mp3|wav|webm|ogg|oga|aac)$/i;
const OMM = { lists: {}, loading: {}, busy: {}, play: {}, err: {} };

const ommKey = t => (t.target === 'session' ? 's:' + t.rhythm + '|' + t.date : 'o:' + t.occasion);
const ommQs = t => (t.target === 'session' ? 'target=session&rhythm=' + encodeURIComponent(t.rhythm) + '&date=' + encodeURIComponent(t.date) : 'target=occasion&occasion=' + encodeURIComponent(t.occasion));
const ommSize = b => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const ommMd = iso => {
  const d = new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
  return d.getUTCMonth() + 1 + '/' + d.getUTCDate();
};

async function ommLoad(t) {
  const k = ommKey(t);
  if (OMM.loading[k]) return;
  OMM.loading[k] = true;
  try {
    const res = await fetch(OMM_API + '?' + ommQs(t));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '讀不到錄音。');
    OMM.lists[k] = data;
    OMM.err[k] = '';
  } catch (e) {
    OMM.err[k] = e.message || '讀不到錄音。';
    OMM.lists[k] = OMM.lists[k] || { items: [], canUpload: false, saved: true };
  }
  OMM.loading[k] = false;
  if (root.isConnected) render();
}
async function ommPost(body) {
  const res = await fetch(OMM_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '沒有成功，請再試一次。');
  return data;
}
function ommRefresh(t) {
  delete OMM.lists[ommKey(t)];
  ommLoad(t);
}

/** 上傳：先檢查副檔名與大小 → 伺服器建一列並簽網址 → 直接傳到 R2 → 伺服器對大小與型別。 */
async function ommUpload(t, file) {
  const k = ommKey(t);
  if (!file) return;
  if (!OMM_EXT.test(file.name)) return toast('只收錄音檔（m4a、mp3、wav、webm、ogg、aac）');
  if (file.size > OMM_MAX) return toast('錄音檔最大 200 MB');
  if (OMM.busy[k]) return;
  OMM.busy[k] = '上傳中…';
  render();
  try {
    const start = await ommPost({ action: 'upload', target: t, name: file.name, bytes: file.size, contentType: file.type || '' });
    const put = await fetch(start.uploadUrl, { method: 'PUT', headers: { 'Content-Type': start.contentType }, body: file });
    if (!put.ok) throw new Error('傳到一半中斷了，請重試');
    await ommPost({ action: 'finish', id: start.id });
    toast('錄音已上傳');
  } catch (e) {
    toast(esc(e.message || '上傳沒有成功'));
  }
  OMM.busy[k] = '';
  ommRefresh(t);
}
/** 播放：每次跟伺服器換 5 分鐘的網址（伺服器查權限）。 */
async function ommPlay(t, id) {
  const k = ommKey(t);
  if (OMM.play[k] && OMM.play[k].id === id) {
    OMM.play[k] = null;
    return render();
  }
  try {
    const res = await fetch(OMM_API + '?id=' + encodeURIComponent(id));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '讀不到這一筆錄音');
    OMM.play[k] = { id, url: data.url };
  } catch (e) {
    toast(esc(e.message || '讀不到這一筆錄音'));
  }
  render();
}
async function ommDownload(id) {
  try {
    const res = await fetch(OMM_API + '?id=' + encodeURIComponent(id) + '&download=1');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '讀不到這一筆錄音');
    const a = document.createElement('a');
    a.href = data.url;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (e) {
    toast(esc(e.message || '讀不到這一筆錄音'));
  }
}
async function ommRemove(t, id, restore) {
  try {
    await ommPost({ action: restore ? 'restore' : 'remove', id });
    toast(restore ? '錄音已還原' : '錄音已刪除，30 天內可以還原');
  } catch (e) {
    toast(esc(e.message || '沒有成功'));
  }
  ommRefresh(t);
}

/** 預覽模式：只畫一列示範（沒有實體內容），不上傳、不存。 */
function ommDemo(t) {
  return { demo: true, saved: true, canUpload: false, items: t.target === 'session' && t.date > TODAY ? [] : [{ id: 'demo-' + ommKey(t), filename: t.target === 'session' ? '1on1-錄音.m4a' : '活動錄音.m4a', bytes: 18400000, createdAt: TODAY + 'T02:00:00Z', uploadedBy: DB.me, canRemove: false, canRestore: false, removed: false }] };
}

/** 錄音區塊（O-09 列內展開、O-10 活動檢查器共用）。 */
function ommBlock(t) {
  const k = ommKey(t);
  const live = OP_LIVE;
  if (live && !OMM.lists[k] && !OMM.loading[k]) ommLoad(t);
  const d = live ? OMM.lists[k] : ommDemo(t);
  const busy = OMM.busy[k];
  const head = `<div class="omm-h"><b>錄音</b>${d && d.demo ? '<span class="ssot-chip">示範</span>' : ''}<span class="ssot-dim">只播放與下載</span></div>`;
  if (!d) return `<div class="omm" data-omm="${esc(k)}">${head}<div class="ssot-dim">讀取中…</div></div>`;
  const play = OMM.play[k];
  const rows = (d.items || [])
    .map(m => {
      const btn = (label, fn, attr, cls) => `<button type="button" class="btn sm ${cls || ''}" ${attr || ''} ${bind('click', fn)}>${label}</button>`;
      const acts = m.removed
        ? m.canRestore
          ? btn(`${svg('undo', 12)} 還原`, () => ommRemove(t, m.id, true), 'data-omm-restore')
          : ''
        : (d.demo ? '' : btn(play && play.id === m.id ? '收起' : '播放', () => ommPlay(t, m.id), 'data-omm-play') + btn(`${svg('download', 12)} 下載`, () => ommDownload(m.id), 'data-omm-download')) +
          (m.canRemove ? btn(`${svg('trash', 12)}`, () => ommRemove(t, m.id, false), 'data-omm-remove aria-label="刪除這一筆錄音"') : '');
      const player = play && play.id === m.id ? `<audio class="omm-player" controls preload="metadata" src="${esc(play.url)}" data-omm-player></audio>` : '';
      return `<div class="omm-r${m.removed ? ' removed' : ''}" data-omm-id="${esc(m.id)}"><span class="omm-n" title="${esc(m.filename)}">${svg('clock', 12)}<span>${esc(m.filename)}</span></span><em>${esc(ommSize(m.bytes))} · ${esc(ommMd(m.createdAt))}${m.uploadedBy ? ' · ' + esc(person(m.uploadedBy)) : ''}${m.removed ? ' · 已刪除' : ''}</em><span class="omm-a">${acts}</span>${player}</div>`;
    })
    .join('');
  const upload = !live
    ? ''
    : !d.saved
      ? '<div class="ssot-dim">先存這一次，才能上傳錄音</div>'
      : d.canUpload
        ? `<label class="btn sm omm-up${busy ? ' busy' : ''}" data-omm-upload>${svg('upload', 12)} ${busy ? esc(busy) : '上傳錄音'}<input type="file" accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg,.aac" hidden ${busy ? 'disabled' : ''} ${bind('change', (event, element) => {
            const f = element.files && element.files[0];
            element.value = '';
            ommUpload(t, f);
          })}></label>`
        : '';
  const empty = !rows ? `<div class="ssot-dim">${OMM.err[k] ? esc(OMM.err[k]) : '還沒有錄音'}</div>` : '';
  return `<div class="omm" data-omm="${esc(k)}">${head}${rows}${empty}${upload}</div>`;
}

/* O-09：節奏設定「質性紀錄 ＋ 錄音」時，展開那一次的編輯區下面多一塊錄音。 */
if (typeof omRxEditor === 'function') {
  const ommBaseRx = omRxEditor;
  omRxEditor = function (x, i, can) {
    const out = ommBaseRx(x, i, can);
    if (!(x.expectMedia || []).includes('audio') || i.future) return out;
    const at = out.lastIndexOf('</div>');
    if (at < 0) return out;
    return out.slice(0, at) + ommBlock({ target: 'session', rhythm: x.id, date: i.date }) + out.slice(at);
  };
}

/* O-10：活動檢查器在「事後回顧」上面多一塊錄音。 */
if (typeof omOcInsp === 'function') {
  const ommBaseOc = omOcInsp;
  omOcInsp = function (r) {
    const out = ommBaseOc(r);
    const o = typeof OCC === 'function' ? OCC(r.id) : null;
    const at = out.indexOf('<div class="om-recap">');
    // 和「事後回顧」一樣：活動到了（或過了）才有錄音
    if (!o || at < 0 || (o.endOn && o.endOn > o.onDate ? o.endOn : o.onDate) > TODAY) return out;
    return out.slice(0, at) + ommBlock({ target: 'occasion', occasion: o.id }) + out.slice(at);
  };
}

/* 切換視角（共用帳號）：清掉快取，免得負責人的清單留在成員畫面上。 */
if (typeof switchUser === 'function') {
  const ommBaseSwitch = switchUser;
  switchUser = function () {
    OMM.lists = {};
    OMM.play = {};
    return ommBaseSwitch();
  };
}
