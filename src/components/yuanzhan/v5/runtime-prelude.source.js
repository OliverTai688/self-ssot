// One DOM island, one state, deterministic teardown (including React Strict Mode).
const runtime = {};
const doc = root.ownerDocument;
const shadow = root.getRootNode();
const getById = id => root.querySelector('[id="'+CSS.escape(String(id))+'"]');
/* 游標與選取範圍。Shadow DOM 裡的選取，各家瀏覽器給法不同：
 *   · Chromium 有 shadowRoot.getSelection()，直接用。
 *   · WebKit（iPhone／iPad 上所有瀏覽器都是它）沒有。document.getSelection() 回的是一個退到
 *     host 外面的位置，addRange() 對 shadow 內的 range 則完全不作用。於是 caretOff() 永遠是 0、
 *     setCaret() 先 removeAllRanges() 再 addRange() 等於把游標丟掉、貼上因為「游標不在這一行裡」
 *     被整個吃掉 —— 手機上按 Enter 是把整行推到下一行，接著打字沒有反應。
 * WebKit 的正路是 getComposedRanges() 讀、setBaseAndExtent() 寫。這裡包成同一個介面，
 * 引擎那邊用到的五個成員（rangeCount／getRangeAt／removeAllRanges／addRange／toString）不必改。 */
const composedRange = sel => {
  let list = [];
  try { list = sel.getComposedRanges({ shadowRoots: [shadow] }); } catch { list = []; }
  // Safari 17 的第一版簽名是 getComposedRanges(...shadowRoots)，收到物件會丟 TypeError。
  if (!list.length || !shadow.contains(list[0].startContainer)) {
    try { const legacy = sel.getComposedRanges(shadow); if (legacy.length) list = legacy; } catch { /* 新簽名不吃這種寫法 */ }
  }
  const at = list[0];
  if (!at) return null;
  try {
    const range = doc.createRange();
    range.setStart(at.startContainer, at.startOffset);
    range.setEnd(at.endContainer, at.endOffset);
    return range;
  } catch {
    return null;
  }
};
const composedSelection = sel => ({
  get rangeCount() { return composedRange(sel) ? 1 : 0; },
  getRangeAt() {
    const range = composedRange(sel);
    if (!range) throw new DOMException('No selection range', 'IndexSizeError');
    return range;
  },
  removeAllRanges() { sel.removeAllRanges(); },
  addRange(range) { sel.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset); },
  toString() { const range = composedRange(sel); return range ? range.toString() : ''; }
});
const selection = () => {
  if (shadow.getSelection) return shadow.getSelection();
  const sel = doc.getSelection();
  return sel && typeof sel.getComposedRanges === 'function' ? composedSelection(sel) : sel;
};
const controller = new AbortController();
const timers = new Set();
const setTimeout = (fn,ms) => {const id=globalThis.setTimeout(()=>{timers.delete(id);fn()},ms);timers.add(id);return id;};
const clearTimeout = id => {globalThis.clearTimeout(id);timers.delete(id)};
const listen = (type,fn) => root.addEventListener(type,fn,{signal:controller.signal});
let bindId=0;
const handlers = new Map();
const bind = (type, fn) => {const id=String(++bindId);handlers.set(id,{type,fn});return 'data-v5-'+type+'="'+id+'"';};
let active = true;
const wire = () => {
 // 沒有待綁定的處理器就不掃：打字、AI 串流、上傳進度這些 DOM 變更不會新增處理器，
 // 以前每一次都掃全部元素的每個屬性，頁面內容越多越慢。
 if (!handlers.size) return;
 root.querySelectorAll('*').forEach(el=>{
  for(const attr of [...el.attributes]){
   if(!attr.name.startsWith('data-v5-'))continue;
   const h=handlers.get(attr.value);if(!h)continue;
   el.removeAttribute(attr.name);
   el.addEventListener(h.type,e=>{try{h.fn(e,el);wire()}catch(err){if(err instanceof TypeError||err instanceof ReferenceError||err instanceof SyntaxError)console.error('v5 action:',err);const error=root.querySelector('#fErr');if(error){error.textContent=err.message;error.classList.add('on');error.setAttribute('role','alert')}toast('操作未完成：'+esc(err.message||'請檢查輸入'))}});
  }
 });
 // Functions are now owned by their DOM nodes and can be reclaimed with detached nodes.
 handlers.clear();
};
const observer=new MutationObserver(()=>wire());
observer.observe(root,{childList:true,subtree:true});
const destroy=()=>{active=false;observer.disconnect();controller.abort();for(const id of timers)globalThis.clearTimeout(id);timers.clear();handlers.clear();root.replaceChildren()};
/* 示範時鐘（新版介面第 24 輪）：預覽資料的「今天」是固定的參考日（2026-09-12），
 * 但送出詢問、回覆、留言時記的是 Date.now()——頁面寫 9/12，新的一筆卻記成真實的 12/06。
 * 預覽資料時，工作台裡的「現在」＝參考日＋真實的時分秒，兩邊才會是同一天。
 * 正式資料（database）的參考日本來就是今天，不位移。有參數的 new Date(x) 不受影響。
 * initialState.demoClock === false 關掉（jsdom 檢查夾具用真實的 Date.now() 造資料，見 operating-runtime-harness）。 */
const DEMO_CLOCK_SHIFT = (() => {
  const ref = initialState && initialState.referenceDate;
  if (!initialState || initialState.dataSource === 'database' || initialState.demoClock === false || !/^\d{4}-\d{2}-\d{2}$/.test(ref || '')) return 0;
  const real = new globalThis.Date();
  const target = new globalThis.Date(real.getTime());
  target.setFullYear(+ref.slice(0, 4), +ref.slice(5, 7) - 1, +ref.slice(8, 10));
  return target.getTime() - real.getTime();
})();
const Date = DEMO_CLOCK_SHIFT
  ? class DemoDate extends globalThis.Date {
      constructor(...args) { if (args.length) super(...args); else super(globalThis.Date.now() + DEMO_CLOCK_SHIFT); }
      static now() { return globalThis.Date.now() + DEMO_CLOCK_SHIFT; }
    }
  : globalThis.Date;
/* 存檔狀態（第 24 輪 G-13）：留一份最近一次伺服器 store 與送出結果的副本，外殼用它找出
 * 「兩邊都改了同一列」的衝突與被拒的列。只讀回應，不改任何請求。 */
const fetch = (input, init) => {
  const p = globalThis.fetch(input, init);
  const url = String(input || '');
  const method = (init && init.method) || 'GET';
  const tee = key => p.then(res => {
    try {
      const copy = res && typeof res.clone === 'function' ? res.clone() : res;
      // 也留一個 promise：呼叫端（合併、被拒）可以等它讀完，不必猜時序
      if (copy && typeof copy.json === 'function') runtime[key + 'P'] = copy.json().then(j => (runtime[key] = { at: Date.now(), body: JSON.parse(JSON.stringify(j)), sent: init && init.body ? JSON.parse(init.body) : null })).catch(() => null);
    } catch { /* 量不到就算了 */ }
    return res;
  });
  if (/\/api\/company\/operating\/store$/.test(url) && method === 'GET') return tee('_storeSnap');
  if (/\/api\/company\/operating\/commands$/.test(url) && method === 'POST') return tee('_cmdSnap');
  return p;
};
