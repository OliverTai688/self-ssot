/* ── 日誌「今天」：提案 C 雙人駕駛艙（journal-ui-proposals.html · C）──────────────
   · 標題列一行：日誌 ‹ 日期 › 📅 [今天｜回顧｜標籤流] …… 「我開始一天了」時間
   · 左欄＝自己（編輯中，唯一可寫的 #doc），右欄＝對方（唯讀，點任一行即可留言）
   · 行內留言掛在該行下方；整頁留言縮成駕駛艙底部一行輸入框
   · 右側駕駛艙：今日統計、回覆追蹤、今天誕生的物件（標出來源行）、正在做的事與完成的小事（/doing、/done，見 journal-stickers）、今日脈絡
   只作用在圓展空間的「今天」分頁；個人空間與回顧／標籤流沿用原本畫面。

   新版介面第 6 輪（docx J-01／J-02／J-03）改成主從並排：自己的畫布寬、是唯一能寫的地方；
   同事欄較窄較淡、唯讀；右側駕駛艙變成分頁面板（今天／回覆）。節奏、小提示、日期跳轉、
   來源條與鍵盤在 journal-desk.source.js；這裡只留兩欄本身與組合。
   ───────────────────────────────────────────────────────────────────────── */
/* 這幾個集合是從伺服器讀回來的（database 模式）。無條件指派會把剛讀回來的內容
   蓋成空的，看起來就像「重新整理就消失」—— 其實是存進去了、載入後又被清掉。 */
DB.lineComments=DB.lineComments||[];
/* 今日脈絡：一筆事件一列（kind：start 開始一天／close 收工／act 其他動作），
   宇星與 Lily 的動作合流成同一條時間軸。原本是只活在記憶體裡的 {日期:[...]}，
   重新整理就回到空白；改成可逐列比對的陣列之後，它跟日誌走同一條寫入管線，
   會被保存、也會在另一個席位寫入時合併進來。

   一列上有兩個時間概念，不能混：
     day + t  掛在哪一天、在那一天的什麼時刻 —— t 是寫下那一刻的時鐘
     at       真正寫下的時刻（epoch ms）
   明天回到今天的日誌補一筆，day 是今天、t 卻是明天的時鐘：那個時刻在今天的
   時間軸上沒發生過。at 與 day 不同天就是補記，畫面分區顯示，不混進當天的序列。
   沒有 at 的是這個欄位上線前的列（伺服器會用 createdAt 頂上）。 */
DB.dayLogs=DB.dayLogs||[];
/* 收工時刻是脈絡上的一個事件；replies 的 DB.dayClose 只是它的查詢索引，開頁時重建。 */
for(const r of DB.dayLogs)if(r.kind==='close')(DB.dayClose[r.w]??={})[r.day]=r.t;
/* 「幾分鐘前更新」只在這一次瀏覽期間有意義；沒有 live 值時改由脈絡的最後一筆推回來。 */
DB.journalEdits={};
let jcRendering=false, jcLineOpen='', jcFocus='';
const jcDrafts=new Map();
const JC_TYPES={issue:['工作','c-p'],txn:['金流','c-w'],project:['專案','c-i'],decision:['決策','c-o'],event:['事件','c-t']};
/* 文件物件的標籤不能寫死在這張表裡：型別是 doc_object，但對外的名字由該物件的 meta 決定
   （議題指派了負責人就叫任務）。表裡查不到就回退到型別 key，至少不會印出 undefined。 */
function jcObjChip(o){
 if(o.ty==='doc_object'){
  const d=(DB.docObjects||[]).find(x=>x.id===o.rid);
  if(!d)return['已刪除','c-n'];
  const m=metaOf(d);return[docObjectLabel(d,m),m.chip||'c-n'];
 }
 // 檔案（截圖、聲音、影片、附件）與連結：標籤與名稱交給 obj-names.source.js 的共用查表。
 if((o.ty==='asset'||o.ty==='link')&&typeof objFind==='function')return objFind(o.ty,o.rid)?[objRefLabel(o.ty,o.rid),o.ty==='link'?'c-t':'c-o']:['已刪除','c-n'];
 return JC_TYPES[o.ty]||[o.ty,'c-n'];
}
function jcNow(){return nowts().slice(0,5)}
function jcDayRows(day=S.jday){return DB.dayLogs.filter(r=>r.day===day)}
/* 回傳有沒有真的新增一列：呼叫端要據此決定重畫與排保存。 */
function jcLog(text,w=DB.me,day=S.jday,kind='act'){
 const t=jcNow();
 // 同一分鐘的同一句話只留一筆：連續存檔會重複觸發，脈絡不該被同一件事洗版。
 if(DB.dayLogs.some(r=>r.day===day&&r.w===w&&r.t===t&&r.text===text))return false;
 // at 只在建立時寫一次，之後不再動：它記的是這件事發生的那一刻，不是這一列最後被碰的時候。
 DB.dayLogs.push({id:nid('DL'),day,w,t,kind,text,at:Date.now()});
 return true;
}
/* 一列是不是回頭補的。沒有 at 的舊列當作當天：分不出來的時候不要憑空標成補記。 */
function jcDayOf(ms){const d=new Date(ms);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function jcLate(r){return r.at?jcDayOf(r.at)!==r.day:false}
/* 補記那一列印真實的日期時間；印 t 等於把別天的時鐘說成是這一天的。 */
function jcStamp(ms){const d=new Date(ms);return (d.getMonth()+1)+'/'+d.getDate()+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')}
function jcStartAt(who,day=S.jday){return DB.dayLogs.find(r=>r.day===day&&r.w===who&&r.kind==='start')?.t||''}
/* 「開始一天」只記在今天。回頭看舊日子時打字，會在那一天補出一筆開工、時間還是
   補記當下的時鐘 —— 那是純噪音，而且 jcStartAt 與 DB.dayClose 這兩個索引都吃它。 */
function jcStart(who=DB.me,day=S.jday){return day===TODAY&&!jcStartAt(who,day)?jcLog('開始一天',who,day,'start'):false}
/* 對方最後一次有動靜的時刻。重整之後沒有 live 值，但脈絡上還留著那一筆。 */
function jcTouched(who,day=S.jday){
 const live=DB.journalEdits[who]?.[day];
 if(live)return live;
 const rows=jcDayRows(day).filter(r=>r.w===who);
 if(!rows.length)return 0;
 // 有 at 就用它：補記那一列的 t 是別天的時鐘，拼上 day 會算出一個沒發生過的時刻，
 // 「幾分鐘前更新」就跟著錯。取最大值而不是最後一列，因為補記不一定排在最後。
 return rows.reduce((max,r)=>Math.max(max,r.at||Date.parse(day+'T'+r.t+':00')||0),0);
}
if(initialState.mode==='showcase'){
 DB.dayLogs=[
  {id:'DL-DEMO-1',day:TODAY,w:'yz',t:'09:12',kind:'start',text:'開始一天'},
  {id:'DL-DEMO-2',day:TODAY,w:'lily',t:'09:40',kind:'start',text:'開始一天'},
  {id:'DL-DEMO-3',day:TODAY,w:'yz',t:'10:05',kind:'act',text:'召喚「工作」'},
  {id:'DL-DEMO-4',day:TODAY,w:'lily',t:'10:20',kind:'act',text:'留言'}];
 DB.journalEdits={lily:{[TODAY]:Date.now()-3*60e3},yz:{[TODAY]:Date.now()}};
 const first=journals.team.yz[TODAY]?.blocks.find(b=>TEXTY(b.t)&&b.text.trim()&&b.t!=='h2'&&b.t!=='h3');
 if(first)DB.lineComments.push({id:'LC-DEMO-1',author:'yz',day:TODAY,blockId:first.id,w:'lily',x:'這個我有相關資料，我來整理？',ts:'10:20'});
}
function jcPeer(){return Object.keys(DB.people).find(w=>w!==DB.me)}
function jcDoc(who,day=S.jday){return journals.team[who]?.[day]||null}
function jcWeek(d){return '週'+'日一二三四五六'[new Date(d+'T00:00:00Z').getUTCDay()]}
function jcAgo(ms){if(!ms)return '尚未更新';const m=Math.round((Date.now()-ms)/60e3);return m<1?'剛剛':m<60?m+' 分鐘前':Math.floor(m/60)+' 小時前'}
function jcShort(w){const n=person(w);return /[\u4e00-\u9fff]/.test(n)&&n.length>2?n.slice(-2):n}
function jcKFmt(n){n=Math.abs(n);return !n?'—':n>=1000?(Math.round(n/100)/10).toString().replace(/\.0$/,'')+'k':String(n)}

/* ---- 行內留言 ---- */
function jcLineKey(author,id){return author+':'+id}
function jcComments(author,id){return DB.lineComments.filter(c=>c.author===author&&c.blockId===id&&c.day===S.jday)}
function jcOpenLine(author,id){const k=jcLineKey(author,id);jcLineOpen=jcLineOpen===k?'':k;if(jcLineOpen)runtime._afterRender=()=>root.querySelector('[data-jc-input="'+k+'"]')?.focus();render()}
/* 行內留言也能引用物件（obj-names.source.js 的共用引用輸入），key 是 'lc:'+作者:行。 */
const jcRefKey=k=>'lc:'+k;
function jcSendLine(author,id){
 const k=jcLineKey(author,id),x=(jcDrafts.get(k)||'').trim(),refs=orRefsOf(jcRefKey(k));if(!x&&!refs.length)return toast('請先輸入留言或引用一個物件');
 const allBlocks=jcDoc(author)?.blocks||(author===DB.me?jdoc()?.blocks:[]);
 // 那一行可能不在日誌的行裡，而是在嵌入的文件物件（Standup、任務…）的段落裡。只找日誌
 // 會找不到，命令紀錄上這筆留言的名稱就是空的，事後查不出是留在哪一行。
 const b=allBlocks?.find(b=>b.id===id)||rqFindDocLine({blockId:id})?.block;
 jcDrafts.delete(k);jcLineOpen='';orClear(jcRefKey(k));
 commit('create','行內留言',((b?.text||'').trim()||x).slice(0,24),()=>{DB.lineComments.push({id:nid('LC'),author,day:S.jday,blockId:id,w:DB.me,x,ts:jcNow(),...(refs.length?{refs}:{})});return['留言掛在 '+person(author)+' 的這一行下方：'+esc((x||refs.map(f=>objRefName(f.ty,f.rid)).join('、')).slice(0,120))]});
 render();
}
function jcDeleteLine(cid){const c=DB.lineComments.find(c=>c.id===cid);if(!c||c.w!==DB.me)return deny();DB.lineComments=DB.lineComments.filter(x=>x!==c);render()}
function jcLineHtml(author,b){
 const k=jcLineKey(author,b.id),list=jcComments(author,b.id),open=jcLineOpen===k,rk=jcRefKey(k);
 if(!list.length&&!open)return '';
 if(open)orBind(rk,{get:()=>jcDrafts.get(k)||'',set:v=>jcDrafts.set(k,v),focus:()=>root.querySelector('[data-jc-input="'+k+'"]')});
 const pad=`margin-left:${Math.min(5,b.ind||0)*24+28}px`;
 return `<div class="jc-lcs" contenteditable="false" style="${pad}">${list.map(c=>`
  <div class="jc-lc ${DB.people[c.w]?.cls||''}">
   <span class="av rq-av xs ${DB.people[c.w]?.cls||''}">${DB.people[c.w]?.s||c.w}</span>
   <div class="jc-lc-content">
    <div class="jc-lc-top"><b class="jc-lc-author">${esc(person(c.w))}</b><span class="jc-lc-m">${c.ts}</span>
     <span class="jc-lc-actions"><button class="jc-link" onclick="event.stopPropagation();jcOpenLine('${author}','${b.id}')">回覆</button>${c.w===DB.me?`<button class="jc-link dgr" onclick="event.stopPropagation();jcDeleteLine('${c.id}')">刪除</button>`:''}</span>
    </div>
    ${c.x?`<div class="jc-lc-text">${esc(c.x)}</div>`:''}${orChips(c.refs)}
   </div>
  </div>`).join('')}
  ${open?`<div class="jc-lc-in"><span class="av rq-av xs ${DB.people[DB.me]?.cls||''}">${DB.people[DB.me]?.s||'我'}</span><textarea rows="1" class="rq-ta" data-jc-input="${k}" aria-label="行內留言" placeholder="回覆對話串…（Enter 送出 · Shift+Enter 換行 · @ 引用物件 · Esc 取消）" oninput="jcDrafts.set('${k}',this.value);orInput('${rk}',this.value);this.style.height='auto';this.style.height=Math.min(this.scrollHeight,160)+'px';" onkeydown="if(orKey(event,'${rk}'))return;if(event.key==='Enter'){event.stopPropagation();if(!event.shiftKey&&!event.isComposing){event.preventDefault();jcSendLine('${author}','${b.id}')}}if(event.key==='Escape'){event.preventDefault();jcOpenLine('${author}','${b.id}')}">${esc(jcDrafts.get(k)||'')}</textarea>${orButton(rk)}<button class="btn sm pri" onclick="event.stopPropagation();jcSendLine('${author}','${b.id}')">送出</button><button class="btn sm" onclick="event.stopPropagation();jcOpenLine('${author}','${b.id}')">取消</button></div>${orTray(rk)}`:(list.length?`<div class="jc-lc-reply-bar"><button class="jc-link" onclick="event.stopPropagation();jcOpenLine('${author}','${b.id}')">${svg('message',11)} 回覆此行對話串</button></div>`:'')}</div>`;
}
const jcBaseEb=ebHtml;
ebHtml=function(b){const html=jcBaseEb(b);return jcRendering&&TEXTY(b.t)?html+jcLineHtml(DB.me,b):html};

/* ---- 對方欄（唯讀） ---- */
function jcPeerBlock(author,b){
 const ind=`ind${Math.min(5,b.ind||0)}`;
 if(b.t==='divider')return `<div class="eb ${ind}"><div class="eb-div"></div></div>`;
 if(b.t==='obj')return `<div class="eb ${ind} jc-ro" data-t="obj" data-jc-bid="${b.id}">${objHtml(b)}</div>`;
 if(!b.text.trim())return '';
 const bul=(b.t==='bullet'||(b.t==='p'&&b.ind>0))?'<span class="eb-bul">•</span>':'';
 const ck=b.t==='todo'?`<span class="eb-ck ${b.done?'on':''}">${svg('check')}</span>`:'';
 const r=b.req&&rqFind(b.req),st=r&&!r.resolvedAt?(r.firstReplyAt?'replied':rqState(r)==='late'?'late':'ask'):b.today?'today':'';
 const pills=b.req||b.today?`<span class="rq-pills">${rqLinePills(b)}</span>`:'';
 return `<div class="eb ${ind} jc-ro ${stkOf(b)?'stk-on':''} ${lkHas(b)?'has-links':''} ${st?'rq-line rq-'+st:''}" data-t="${b.t}" data-jc-bid="${b.id}" title="點一下在這行下方留言" onclick="jcOpenLine('${author}','${b.id}')">${bul}${ck}<div class="eb-tx ${b.t==='todo'&&b.done?'done':''}">${esc(b.text)}</div>${stkHtml(b)}${pills}${lkRoChips(b)}</div>${rqLineRecord(b)}${jcLineHtml(author,b)}`;
}
function jcPeerColumn(peer){
 const d=jcDoc(peer),blocks=(d?.blocks||[]).map(b=>jcPeerBlock(peer,b)).join(''),nm=esc(jcShort(peer));
 // 同事欄（J-01 ③）：較淡、唯讀；欄頭「換人」；欄底一行說清楚這一欄能做什麼。
 return `<section class="jc-col jd-peer" id="jcPeer" data-author="${peer}">
  <div class="jc-col-h">${rqAv(peer,'md')}<b>${nm}</b><span class="jc-col-m">· 唯讀 · ${jcAgo(jcTouched(peer))}</span><span class="sp"></span>${jdPeerSwitch(peer)}</div>
  <div class="jc-col-b"><div class="doc jc-doc">${blocks}${rqDecidedHtml(peer,S.jday)}</div>
  ${blocks?'':`<div class="jc-hint">${S.jday===TODAY?'還沒開始寫':'那天沒有寫'}</div>`}</div>
  <div class="jd-peer-f">你不能改 ${nm} 的日誌；點任一行留言</div></section>`;
}
function jcFocusPage(){const el=root.querySelector('#journalReply');if(el){el.focus();el.scrollIntoView({block:'nearest'})}}

/* ---- 自己的欄（可編輯） ---- */
function jcMyColumn(){
 const d=jdoc();
 jcRendering=true;
 let blocks;try{blocks=d.blocks.map(ebHtml).join('')}finally{jcRendering=false}
 const carried=DB.todayIssues.filter(t=>t.author===DB.me&&t.deferred&&!t.doneAt&&t.day===S.jday);
 const carry=carried.length?`<div class="rq-carrybar">${carried.map(t=>`<button class="rq-pill today" onclick="rqCompleteToday('${t.id}')" title="點一下標記完成">${svg('rotate', 11)} 從昨天帶來 · ${esc(t.text)}</button>`).join('')}</div>`:'';
 return `<section class="jc-col" id="jcMine" data-author="${DB.me}">
  <div class="jc-col-h doc-bar">${rqAv(DB.me,'md')}<b>${esc(jcShort(DB.me))}</b><span class="jc-col-m">· 你 · ${S.jday===TODAY?'編輯中':S.jday<TODAY?'可補記':'預先寫'}</span><span class="sp"></span>
   <button class="btn sm jd-ico" aria-label="召喚" title="# 召喚物件" onclick="insertAt('#')">${svg('plus', 14)}</button><button class="btn sm jd-ico" aria-label="引用" title="@ 引用既有物件或通知對方" onclick="insertAt('@')">${svg('at', 14)}</button><button class="btn sm jd-ico" aria-label="附件" title="上傳圖片、文件、音訊或影片" onclick="astOpenPicker('')">${svg('upload', 14)}</button></div>
  <div class="jc-col-b">${carry}${jdStartHtml()}<div class="doc" id="doc" onclick="docClick(event)" onkeydown="docKey(event)" oninput="docInput(event)" oncompositionstart="docComposeStart()" oncompositionend="docComposeEnd(event)">${blocks}${rqIncomingHtml()}</div></div></section>`;
}

/* ---- 右側駕駛艙 ---- */
function jcObjects(){
 const out=[];
 for(const who of Object.keys(DB.people)){const d=jcDoc(who);(d?.blocks||[]).forEach((b,i)=>{if(b.t==='obj'&&b.obj)out.push({who,line:i+1,o:b.obj})})}
 return out;
}
function jcObjName(o){if((o.ty==='asset'||o.ty==='link')&&typeof objFind==='function')return objFind(o.ty,o.rid)?objRefName(o.ty,o.rid):'已刪除';if(o.ty==='doc_object'){const d=(DB.docObjects||[]).find(x=>x.id===o.rid);return d?docObjectName(d):'已刪除'}const x=o.ty==='issue'?ISS(o.rid):o.ty==='txn'?TX(o.rid):o.ty==='project'?P(o.rid):o.ty==='decision'?DB.decisions.find(y=>y.id===o.rid):EVT(o.rid);return x?.t||'已刪除'}
function jcStats(objs){
 let done=0,total=0,money=0;
 for(const who of Object.keys(DB.people))(jcDoc(who)?.blocks||[]).forEach(b=>{if(b.t==='todo'&&b.text.trim()){total++;if(b.done)done++}});
 let hidden=0;
 objs.forEach(({o})=>{if(o.ty==='issue'){const i=ISS(o.rid);if(i){total++;if(i.st==='Done')done++}}if(o.ty==='txn'){const t=TX(o.rid);if(t&&canSeeTxn(t))money+=Math.abs(t.amt);else if(!isOwner())hidden++}});
 // 那天的統計（第 6 輪 carry）：不是今天就不叫「今日」。成員看不到的交易不算進金額，整格顯示「—（看不到）」（J-16）。
 const label=S.jday===TODAY?'今日物件':'那天物件';
 const cash=hidden&&!money?`<div><b class="gold">—</b><span>金流（看不到）</span></div>`:`<div><b class="gold">${jcKFmt(money)}</b><span>金流</span></div>`;
 return `<div class="jc-stats"><div><b>${objs.length}</b><span>${label}</span></div><div><b class="ok">${total?done+'/'+total:'—'}</b><span>承諾完成</span></div>${cash}</div>`;
}
// 名字從 e.w 印出來，不寫進 text：這樣同一條時間軸上看得出哪一筆是誰的。
function jcTlRow(e,stamp){return `<div class="${e.w}"><span class="jc-tl-t">${esc(stamp)}</span> <span class="jc-tl-w">${esc(jcShort(e.w))}</span> ${esc(e.text)}</div>`}
/* 當天寫的照時刻排在上面；回頭補的收到下面一區，印真實的日期時間。
   補記的 t 是補記當下的時鐘，照它插進當天的序列裡，等於造出一個沒發生過的順序 ——
   系統只知道你何時寫的，不知道那件事屬於當天的哪個時點，所以不猜，分開放。 */
function jcTimeline(){
 const rows=jcDayRows(S.jday);
 const live=rows.filter(r=>!jcLate(r)).sort((a,b)=>(a.t||'').localeCompare(b.t||'')).slice(-14);
 const late=rows.filter(r=>jcLate(r)).sort((a,b)=>a.at-b.at).slice(-8);
 if(!live.length&&!late.length)return '<div class="rq-empty">沒有</div>';
 const body=live.length?`<div class="jc-tl">${live.map(e=>jcTlRow(e,e.t)).join('')}</div>`:'<div class="rq-empty">這一天當下沒有動靜</div>';
 if(!late.length)return body;
 return body+`<div class="jc-tl-late"><div class="jc-tl-late-t">事後補記 · ${late.length} 筆</div><div class="jc-tl">${late.map(e=>jcTlRow(e,jcStamp(e.at))).join('')}</div></div>`;
}
function jcPageKey(){return 'team:page:'+S.jday}
function jcPageComments(){
 const list=DB.journalComments.filter(c=>c.parent===jcPageKey());
 return list.map(c=>`<div class="jc-pc"><span class="av rq-av xs ${DB.people[c.w].cls}">${DB.people[c.w].s}</span><div><b>${esc(person(c.w))}</b> <span class="rq-meta">${c.ts}</span><div class="jc-pc-x">${esc(c.x)}</div></div>${c.w===DB.me?`<button class="jc-link" onclick="deleteJournalComment('${c.id}')">刪除</button>`:''}</div>`).join('');
}
function jcSendPage(){
 const el=root.querySelector('#journalReply'),x=(el?.value||'').trim();if(!x)return toast('請先輸入留言');
 textDrafts.delete(jcPageKey());
 commit('create','日誌留言',x.slice(0,24),()=>{DB.journalComments.push({id:nid('JC'),parent:jcPageKey(),w:DB.me,ts:nowts(),x});return['整頁留言，雙方都看得到']});
}
/* 右側不再是一長條駕駛艙：分頁面板（今天／回覆），內容在 journal-desk.source.js 的 jdSideHtml()。 */
function jcCockpit(){return jdSideHtml()}

/* ---- 組合 ---- */
const jcBaseJournal=VIEWS.journal;
VIEWS.journal=function(tab){
 if(tab!==0||space!=='team')return jcBaseJournal(tab);
 if(journalAuthor!==DB.me){saveJournalDraft();journalAuthor=DB.me}
 // 設計說明（guide）移到使用手冊：產品頁不放規則說明（AGENTS §15）。
 // 並排＝自己＋同事兩欄；專注＝收起同事欄；畫面太窄時同事改到右側面板的分頁。
 const peer=jcPeer(),side=!!peer&&JD.view==='side'&&!jdNarrow();
 return `<div class="jc jd ${side?'jd-two':'jd-one'}${JD.tree?' jd-tree-on':''}">${JD.tree?jdTreeHtml():''}<div class="jd-canvas">${jdArriveHtml()}<div class="jd-cols">${jcMyColumn()}${side?jcPeerColumn(peer):''}</div></div>${jcCockpit()}</div>`;
};
/* ---- 日期選擇器：日曆 icon 展開月曆，點一下就跳到那天的日誌 ---- */
let jcPickerOn=false,jcPickerMonth='';
const JC_WEEKDAYS='日一二三四五六';
function jcMonthOf(d){return d.slice(0,7)}
function jcMonthShift(m,n){const d=new Date(m+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,7)}
/* 有內容的日子在月曆上點一個點，讓人一眼看出哪幾天寫過。 */
function jcWrittenDays(){
 const s=new Set();
 for(const who of Object.keys(DB.people)){
  const book=journals.team[who]||{};
  for(const day of Object.keys(book)){
   const blocks=book[day]?.blocks||[];
   if(blocks.some(b=>b.t==='obj'||(b.text||'').trim()||(b.refs&&b.refs.length)))s.add(day);
  }
 }
 for(const r of DB.dayLogs)s.add(r.day);
 for(const c of DB.lineComments)s.add(c.day);
 return s;
}
function jcTogglePicker(){jcPickerOn=!jcPickerOn;jcPickerMonth=jcMonthOf(S.jday);render()}
function jcClosePicker(){if(!jcPickerOn)return;jcPickerOn=false;render()}
function jcPickerShift(n){jcPickerMonth=jcMonthShift(jcPickerMonth||jcMonthOf(S.jday),n);render()}
function jcPickDay(d){jcPickerOn=false;JD.arrive=null;if(d===S.jday)return render();saveJournalDraft();S.jday=d;jcLineOpen='';render()}
function jcPickerHtml(){
 if(!jcPickerOn)return '';
 const m=jcPickerMonth||jcMonthOf(S.jday);
 const first=new Date(m+'-01T00:00:00Z');
 const lead=first.getUTCDay();
 const total=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
 const written=jcWrittenDays();
 let cells='';
 for(let i=0;i<lead;i++)cells+='<span class="jc-dp-pad"></span>';
 for(let i=1;i<=total;i++){
  const d=m+'-'+String(i).padStart(2,'0');
  const by=jdWrittenBy(d);
  const cls='jc-dp-d'+(d===S.jday?' on':'')+(d===TODAY?' today':'')+(written.has(d)?' has':'');
  // 點分兩色：誰寫過那一天（J-03 ②）；hover 看那天的摘要（③）。
  cells+=`<button class="${cls}" data-jd-day="${d}" aria-label="${d} ${jcWeek(d)}${by.length?' · '+by.map(w=>jcShort(w)).join('、')+'寫過':''}" ${bind('mouseenter',(event,element)=>jdDayPop(d,element))} ${bind('mouseleave',()=>jdPopLater())} ${bind('focus',(event,element)=>jdDayPop(d,element))} ${bind('blur',()=>jdPopLater())} onclick="jcPickDay('${d}')">${i}${by.length?`<span class="jd-dots${by.length>1?' both':''}">${by.map(w=>`<i class="jd-dot ${DB.people[w]?.cls||''}"></i>`).join('')}</span>`:''}</button>`;
 }
 return `<div class="jc-dp-bd" aria-hidden="true" onclick="jcClosePicker()"></div>
 <div class="jc-dp" id="jcPicker" role="dialog" aria-label="選擇日誌日期">
  <div class="jc-dp-h"><button class="btn sm" aria-label="上個月" onclick="jcPickerShift(-1)">${svg('chevronLeft',13)}</button><b>${m.slice(0,4)} 年 ${m.slice(5)} 月</b><button class="btn sm" aria-label="下個月" onclick="jcPickerShift(1)">${svg('chevronRight',13)}</button></div>
  <div class="jc-dp-w">${JC_WEEKDAYS.split('').map(w=>`<span>${w}</span>`).join('')}</div>
  <div class="jc-dp-g">${cells}</div>
  <div class="jd-legend">${Object.keys(DB.people).map(w=>`<span><i class="jd-dot ${DB.people[w]?.cls||''}"></i>${esc(jcShort(w))}寫過</span>`).join('')}</div>
  ${jdJumpInputHtml()}
  <div class="jc-dp-f"><button class="btn sm" onclick="jcPickDay('${TODAY}')">${svg('rotate',12)} 今天</button><span class="jd-keys"><kbd>←</kbd><kbd>→</kbd> 前後一天 <kbd>T</kbd> 今天 <kbd>⌘K</kbd> 打日期</span><button class="btn sm" onclick="jcClosePicker()">關閉</button></div>
 </div>`;
}
function jcShift(n){jcPickerOn=false;JD.arrive=null;saveJournalDraft();S.jday=dadd(S.jday,n);jcLineOpen='';render()}
function jcToday(){jcPickerOn=false;JD.arrive=null;saveJournalDraft();S.jday=TODAY;jcLineOpen='';render()}
// 其他地方要「看對方的日誌」時，改為停在同一個畫面、捲到對方欄。
switchJournalAuthor=function(who){saveJournalDraft();closeSummon();closeDrawer(true);if(space==='team'&&who!==DB.me){jcFocus=who;journalAuthor=DB.me;JD.peer=who;JD.view='side'}else journalAuthor=who;UNDO=[];REDO=[];render()};
const jcBaseInput=docInput;
docInput=function(e){
 jcBaseInput(e);
 if(space!=='team'||COMPOSING)return;
 (DB.journalEdits[DB.me]??={})[S.jday]=Date.now();
 // 打字中不能 render()（游標會被重建掉），所以直接排保存。每一次輸入都要排，不是只有
 // 「開始一天」那一下：先前只有當天第一個字會排，之後打的字只留在記憶體裡，要等下一次
 // 剛好有東西 render() 才會被存；這段空窗裡一旦併回伺服器現況，字就被整列換掉。
 jcStart();opTouch();
};
/* 中文輸入法：組字中的 input 事件被略過，確定的字是在 compositionend 才寫回 model，
   所以保存也要在這裡排，否則只用注音／拼音打字的人永遠排不到自動保存。 */
const jcBaseComposeEnd=docComposeEnd;
docComposeEnd=function(e){
 jcBaseComposeEnd(e);
 if(space!=='team')return;
 (DB.journalEdits[DB.me]??={})[S.jday]=Date.now();
 jcStart();opTouch();
};
const jcBaseCommit=commit;
const JC_SHARED_LOG={'請求':'發出請求','決策卡':'發出決策卡','今日議題':'標記今日議題','請求回覆':'回覆請求','決策回覆':'做出決定','請求結案':'結案請求','行內留言':'留言','日誌留言':'留言'};
function jcCommitLog(op,ent){
 if(ent==='收工')return jcLog('收工',DB.me,TODAY,'close');
 // 標記與完成走同一個 ent，靠 op 分開；否則脈絡上兩件事會長得一模一樣。
 if(ent==='今日議題')return jcLog(op==='create'?'標記今日議題':'完成今日議題',DB.me,TODAY);
 if(JC_SHARED_LOG[ent])return jcLog(JC_SHARED_LOG[ent],DB.me,ent==='行內留言'||ent==='日誌留言'?S.jday:TODAY);
 if(S.wb==='journal')return jcLog(`${op==='create'?'召喚':'更新'}「${ent}」`);
 return false;
}
/* 記在 base commit 之後，不是之前。
   commit() 是先取快照再 apply()，在那之前寫進去的脈絡列會一起落進基準線裡，
   於是永遠比不出差異、也就永遠不會被保存 —— 正是「重新整理就消失」的那個成因。
   之後補一次 render()，讓新的一列立刻出現在右欄。 */
commit=function(op,ent,label,apply,undo){
 const out=jcBaseCommit(op,ent,label,apply,undo);
 if(space==='team'&&jcCommitLog(op,ent))render();
 return out;
};
const jcBaseSummonObject=summonObject;
summonObject=function(...args){if(jcStart())opTouch();return jcBaseSummonObject(...args)};

/* ---- 標題列：日誌 ‹ 日期 › 📅 [分頁] …「我開始一天了」時間 ---- */
const jcBaseEnhance=enhanceView;
enhanceView=function(){
 jcBaseEnhance();
 const on=S.wb==='journal'&&space==='team';
 root.querySelector('.wbhead')?.classList.toggle('jc-head',on);
 root.querySelector('#jcDate')?.remove();
 if(!on){jcPickerOn=false;return}
 if(S.tab===0)$('#wbName').insertAdjacentHTML('afterend',`<div class="jc-date" id="jcDate"><button class="btn sm jc-ico" aria-label="前一天" onclick="jcShift(-1)">${svg('chevronLeft', 13)}</button><b>${S.jday} ${jcWeek(S.jday)}</b><button class="btn sm jc-ico" aria-label="後一天" onclick="jcShift(1)">${svg('chevronRight', 13)}</button><button class="btn sm jc-ico jc-dp-btn${jcPickerOn?' on':''}" aria-label="選擇日期" aria-expanded="${jcPickerOn?'true':'false'}" title="選擇日期 · 跳到那天的日誌" onclick="jcTogglePicker()">${svg('calendar', 13)}</button>${S.jday!==TODAY?`<button class="btn sm jc-today" aria-label="回到今天" onclick="jcToday()">${svg('rotate', 12)} 回到今天</button>`:''}${jcPickerHtml()}</div>`);
 const start=jcStartAt(DB.me,S.jday);
 $('#wbRule').textContent=start||'尚未開始';
 $('#wbRule').classList.toggle('jc-started',!!start);
 if(jcFocus){const who=jcFocus;jcFocus='';const col=root.querySelector('#jcPeer');if(col&&col.dataset.author===who){col.scrollIntoView({block:'nearest',inline:'center'});col.classList.add('rq-flash')}}
};
// 換人時收起尚未送出的行內留言與決策卡，避免殘留在另一個人的畫面。
const jcSwitchUser=switchUser;
switchUser=function(){jcLineOpen='';jcPickerOn=false;rqDecision=null;rqOpenReply.clear();return jcSwitchUser()};
