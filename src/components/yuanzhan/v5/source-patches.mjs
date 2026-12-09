/** Narrow, reviewable corrections to the archived v5 source. Original file never changes. */
export function patchSource(source) {
 const rep=(a,b)=>{if(!source.includes(a))throw Error('v5 patch no longer matches: '+a.slice(0,100));source=source.replace(a,b)};
 // 工作台 id 走 DB.seq 計數，而 DB.seq 每次載入都從 0 重來：上一次開頁發出的 LC-001，
 // 這一次會被原封不動地再發一次。伺服器的主鍵是由業務 id 推導出來的 UUID，
 // 於是新留言直接覆蓋掉舊留言那一列 —— 集合被讀回來之後，這件事才真的會發生。
 // 加一段每次載入各自不同的字段（時間＋亂數），兩個席位同時寫也不會撞。
 rep("function nid(pre){DB.seq[pre]=(DB.seq[pre]||0)+1;return pre+'-'+String(DB.seq[pre]).padStart(3,'0')}",
  "function nid(pre){DB.seq[pre]=(DB.seq[pre]||0)+1;DB.seq.run=DB.seq.run||Date.now().toString(36).slice(-5)+Math.random().toString(36).slice(2,5);return pre+'-'+DB.seq.run+'-'+String(DB.seq[pre]).padStart(3,'0')}");
 // 第 26 輪補缺 26g：拖曳移行的 ondragover 寫在模板字串最前面（前面沒有空白），產生器的「行內 on* 轉成閉包」比對不到，
 // 留成全域的 ondragover="dragOver(...)"——函式在 mountV5 裡面，瀏覽器在全域找不到 → pageerror「dragOver is not defined」、拖曳移行壞掉。
 // 前面補一個空白，讓它跟其他處理器一樣被編成 bind('dragover', …)。
 rep("const dnd=`ondragover=\"dragOver(event,'${b.id}')\"", "const dnd=` ondragover=\"dragOver(event,'${b.id}')\"");
 // 第 26 輪補缺 26a 修正 1：日誌行 id 是「每頁從 1 起算的序號＋時間末 3 碼」。同一人兩個分頁（或兩台裝置）剛載入、
 // 在同一毫秒各按 Enter，兩行會拿到同一個 id；合併以 id 認行，另一行就被當成同一行的舊內容整個蓋掉。加 3 碼亂數。
 rep("let BSEQ=0; const newBid=()=>'blk'+(++BSEQ)+'_'+Date.now().toString(36).slice(-3);",
  // 第 26 輪補缺 26g：亂數段加寬到 8 碼（crypto.getRandomValues，36^8≈2.8e12）；舊的 3 碼在兩個剛載入的分頁同一毫秒有約 2.6%／50 次會撞。
  // 格式照舊（blk<序號>_<時間 3 碼><亂數>），舊 id 不用轉換；沒有 crypto 的環境退回 Math.random。
  "let BSEQ=0; const newBidRand=()=>{let s='';try{const a=new Uint32Array(2);globalThis.crypto.getRandomValues(a);s=a[0].toString(36).padStart(7,'0').slice(-4)+a[1].toString(36).padStart(7,'0').slice(-4);}catch{s=(Math.random().toString(36).slice(2)+'00000000').slice(0,4)+(Math.random().toString(36).slice(2)+'00000000').slice(0,4);}return s;}; const newBid=()=>'blk'+(++BSEQ)+'_'+Date.now().toString(36).slice(-3)+newBidRand();");
 rep('function bonus(pid){const p=P(pid);return','function bonus(pid){const p=P(pid);if(!p)return 0;return');
 rep('function throughputAvg(){const w=DB.weekly.map(x=>x[1]);return (w.reduce((a,b)=>a+b,0)/w.length)}','function throughputAvg(){const w=DB.weekly.map(x=>x[1]);return w.length?w.reduce((a,b)=>a+b,0)/w.length:0}');
 rep("function jdoc(){\n  if(!DB.journal[S.jday])DB.journal[S.jday]={title:S.jday,blocks:[{id:newBid(),t:'p',ind:0,text:''}]};\n  const d=DB.journal[S.jday]; if(!d.blocks.length)d.blocks.push({id:newBid(),t:'p',ind:0,text:''});\n  return d;\n}","function jdoc(){return currentJournal()}");
 // ARC-042：commit() 是唯一的寫入入口，所以持久化只接這一個點，不是 97 個呼叫點。
 // 快照在 apply() 之前取，比對在之後做；prototype 模式下 opSnapshot() 回 null，整段等於 no-op。
 rep('const eff=apply()||[];','const __opBefore=OP_BASELINE||opSnapshot(); const eff=apply()||[]; stampAuthors(); saveJournalDraft(); recalcLedger(); opEnqueue(op,ent,label,__opBefore,opDetail(eff));');
 rep('function render(){','function render(){\n  saveJournalDraft(); normalizeSelection(); opTouch();');
 rep('renderRail();\n  if(runtime._afterRender)','renderRail(); enhanceView();\n  if(runtime._afterRender)');
 rep('function nav(wb,tab){S.wb=wb;','function nav(wb,tab){saveJournalDraft();S.wb=wb;');
 // PLN-073 T4：舊模組下架後，指向它們的既有連結要先重導，否則 S.wb 會指到不存在的模組。
 rep('function nav(wb,tab){saveJournalDraft();S.wb=wb;','function nav(wb,tab){saveJournalDraft();const _r=opRedirect(wb,tab);wb=_r[0];tab=_r[1];S.wb=wb;');
 rep("owner:'yz',size:'M',pri:'3'","owner:DB.me,size:'M',pri:'3'");
 rep("p:S.proj,pass:'否'","p:P(S.proj)?S.proj:'公司層級',pass:'否'");
 rep("const PH={p:'寫點什麼：# 召喚 component、@ 引用既有物件'","const PH={p:'寫點什麼…　# 物件　@ 提及　! 議題　/ 貼紙'");
 rep("{k:'amt',label:'金額（未稅）',type:'number',req:true,step:'1',hint:'支出請填負數，例如 −28000'}","{k:'amt',label:'金額（未稅）',type:'text',req:true,hint:'支出負數；支援 =SUM(D1:D3)、算術及固定列號公式'}");
 rep("values:e?{...e,pass:e.pass?'是':'否'}","values:e?{...e,amt:e.formula??e.amt,pass:e.pass?'是':'否'}");
  // 新增關聯：反向關聯只寫在自己也能改的那一筆上（D19 之後伺服器會拒絕改別人的工作，整筆命令會被退回）。
  rep('const o=ISS(tid); if(o){','const o=ISS(tid); if(o&&pmCanWriteIssue(o)){');
 rep('const amt=Number(v.amt)||0;','const formula=String(v.amt), result=evaluateRowFormula(formula); if(result.error)throw Error(result.error); const amt=result.value??0;');
 rep('Object.assign(e,{d:v.d,cat:v.cat,t:v.t,amt,p:v.p','Object.assign(e,{d:v.d,cat:v.cat,t:v.t,amt,formula,p:v.p');
 rep("const t={id:nid('TXN'),d:v.d,t:v.t,p:v.p,cat:v.cat,amt,pass:","const t={id:nid('TXN'),d:v.d,t:v.t,p:v.p,cat:v.cat,amt,formula,pass:");
 // 第 26c 輪：專案檢查器與獎金單的「類型」副行改由 pmTypeSub（extensions）畫：沒參與的人寫「限參與者」，沒填比例不畫（原本 NaN% · 上限 undefined%）
 { const a="${fld('類型',`${p.type}<span class=\"sub\">${Math.min(p.rate,p.cap)}% · 上限 ${p.cap}%</span>`)}"; if(source.split(a).length!==3)throw Error('v5 patch no longer matches: 類型副行'); source=source.replaceAll(a,"${fld('類型',`${esc(p.type||'—')}${pmTypeSub(p)}`)}"); }
 // Correct stale v4 tab indexes in v5 links.
 source=source.replaceAll('onclick="setTab(2)\">尚未建立','onclick="setTab(3)\">尚未建立').replaceAll('onclick="setTab(2)\">${p.repo}','onclick="setTab(3)\">${p.repo}').replaceAll('onclick="setTab(3)\">明細','onclick="setTab(4)\">明細').replaceAll("nav('project',3)","nav('project',4)");
 rep("const who=isOwner()?S.tsWho:DB.me;","const who=isOwner()?S.tsWho:DB.me;");
 // Retain the reference control, but do not fabricate legal attendance from task cycle time.
 rep("function estimateAll(who){", "function estimateAll(who){toast('尚無出勤來源可推估；請填寫實際每日時間，再由本人確認。');return;\n");
 rep("function estimateWeek(who,w){", "function estimateWeek(who,w){return 0;\n");
 rep('S.filter===\'mine\'?all.filter(i=>i.owner===\'yz\')',"S.filter==='mine'?all.filter(i=>i.owner===DB.me)");
 // Extend the shared icon table with lucide-equivalent glyphs used by the reply-flow /
 // journal-cockpit extensions, so those features stop drawing emoji as icons.
 rep("clock:'<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>'\n};", "clock:'<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>',\n  check:'<path d=\"M20 6 9 17l-5-5\"/>',\n  moon:'<path d=\"M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z\"/>',\n  warn:'<path d=\"m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z\"/><path d=\"M12 9v4\"/><path d=\"M12 17h.01\"/>',\n  refresh:'<path d=\"M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8\"/><path d=\"M21 3v5h-5\"/>',\n  dot:'<circle cx=\"12\" cy=\"12\" r=\"8\" fill=\"currentColor\" stroke=\"none\"/>',\n  diamond:'<path d=\"M12 3 3 12l9 9 9-9Z\"/>',\n  arrowin:'<path d=\"m7 7 10 10\"/><path d=\"M17 7v10H7\"/>'\n};");
 // journal-cockpit's date nav / #-summon / @-cite buttons, and the timeline-participants
 // list/calendar view toggle + reply "message"/"carried over" icons, reference glyphs
 // that were still missing from the shared icon table (svg(k) silently draws an empty
 // <svg> for an unknown key) -- add the missing lucide-equivalent entries.
 rep("arrowin:'<path d=\"m7 7 10 10\"/><path d=\"M17 7v10H7\"/>'\n};", "arrowin:'<path d=\"m7 7 10 10\"/><path d=\"M17 7v10H7\"/>',\n  chevronLeft:'<path d=\"m15 6-6 6 6 6\"/>',\n  chevronRight:'<path d=\"m9 6 6 6-6 6\"/>',\n  calendar:'<rect x=\"3\" y=\"4\" width=\"18\" height=\"18\" rx=\"2\"/><path d=\"M16 2v4M8 2v4M3 10h18\"/>',\n  cal:'<rect x=\"3\" y=\"4\" width=\"18\" height=\"18\" rx=\"2\"/><path d=\"M16 2v4M8 2v4M3 10h18\"/>',\n  hash:'<path d=\"M4 9h16M4 15h16M10 3 8 21M16 3l-2 18\"/>',\n  at:'<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94\"/>',\n  list:'<path d=\"M8 6h13M8 12h13M8 18h13\"/><path d=\"M3 6h.01M3 12h.01M3 18h.01\"/>',\n  message:'<path d=\"M7.9 20A9 9 0 1 0 4 16.1L2 22Z\"/>',\n  rotate:'<path d=\"M3 12a9 9 0 1 0 2.6-6.4L3 8\"/><path d=\"M3 3v5h5\"/>'\n};");
 // 物件索引（日誌第三分頁）新用到的三個字形。svg() 對未知 key 會靜默畫出空 <svg>，
 // 所以每新增一顆按鈕都要同步補這張表 —— 同 journal-icon-table-missing-keys-fix 的成因。
 rep("rotate:'<path d=\"M3 12a9 9 0 1 0 2.6-6.4L3 8\"/><path d=\"M3 3v5h5\"/>'\n};", "rotate:'<path d=\"M3 12a9 9 0 1 0 2.6-6.4L3 8\"/><path d=\"M3 3v5h5\"/>',\n  search:'<circle cx=\"11\" cy=\"11\" r=\"8\"/><path d=\"m21 21-4.3-4.3\"/>',\n  x:'<path d=\"M18 6 6 18\"/><path d=\"m6 6 12 12\"/>',\n  sort:'<path d=\"m3 16 4 4 4-4\"/><path d=\"M7 20V4\"/><path d=\"M11 4h10\"/><path d=\"M11 8h7\"/><path d=\"M11 12h4\"/>'\n};");
 // 文件型物件（Standup/1:1/會議紀錄/回顧/研究筆記）的家是獨立頁面，不是抽屜；
 // objJump 少了這條分支，索引與駕駛艙點下去都會沒有反應。
 rep("  else if(ty==='decision')openDrawer('decision',rid);\n  else if(ty==='event')openDrawer('event',rid);", "  else if(ty==='decision')openDrawer('decision',rid);\n  else if(ty==='event')openDrawer('event',rid);\n  else if(ty==='doc_object'||ty==='doc')openDocPage(rid);");
 // 召喚當下記下誕生時刻。所有召喚路徑（applySummon / summonObject）最後都收斂到
 // replaceWithObj，所以只需要在這兩個分支寫入，物件索引的「建立時間」才有時分可顯示。
 rep("const nb={id:newBid(),t:'obj',ind:b.ind+0,text:'',obj:{ty,rid}};", "const nb={id:newBid(),t:'obj',ind:b.ind+0,text:'',obj:{ty,rid,bornAt:Date.now()}};");
 rep("b.t='obj';b.obj={ty,rid};", "b.t='obj';b.obj={ty,rid,bornAt:Date.now()};");
 // Chart/heatmap colors were hardcoded to the black theme's palette; read the active
 // theme's CSS custom properties instead so charts redraw correctly in all 4 themes.
 rep("const VC={v1:'#3987e5',v2:'#d95926',v3:'#199e70',v4:'#c98500',\n          good:'#0ca30c',warn:'#fab219',serious:'#ec835a',crit:'#d03b3b',\n          seq:['#184f95','#256abf','#3987e5','#6da7ec','#9ec5f4'],\n          grid:'#252c35',axis:'#39414c',ink:'#99a2af',ink2:'#626b77',surf:'#161a20'};", "const VC={v1:'var(--v1)',v2:'var(--v2)',v3:'var(--v3)',v4:'var(--v4)',\n          good:'var(--st-good)',warn:'var(--st-warn)',serious:'var(--st-serious)',crit:'var(--st-crit)',\n          seq:['var(--seq-1)','var(--seq-2)','var(--seq-3)','var(--seq-4)','var(--seq-5)'],\n          grid:'var(--grid)',axis:'var(--axis)',ink:'var(--text-2)',ink2:'var(--text-3)',surf:'var(--surface-2)'};");
 rep("const GRPCOL={Todo:'#626b77',Doing:'#3987e5',Review:'#a78bf5',Done:'#199e70'};", "const GRPCOL={Todo:'var(--text-3)',Doing:'var(--pri)',Review:'var(--info)',Done:'var(--ok)'};");
 rep("const col=bad?VC.crit:n===0?'#1b2029':VC.seq[Math.max(0,3-Math.min(n,", "const col=bad?VC.crit:n===0?'var(--surface-3)':VC.seq[Math.max(0,3-Math.min(n,");

 rep('function saveForm(){','function saveForm(){\n  if(!FORM)return;');
 rep('c.onSave(vals);','validateForm(c,vals); c.onSave(vals);');
 rep('if(d.after)d.after();','if(d.after)d.after(); enhanceDrawer();');
 for(const name of ['docKey','docInput','docClick','docComposeStart','docComposeEnd','syncAll','toggleTodo','snap','undo','redo','dragBlk','dropBlk','applySummon','replaceWithObj','summonObject','blockMenu','turnInto','dupBlock','delBlock','insertAt']){
  const re=new RegExp('function '+name+'\\(([^)]*)\\)\\{');
  if(!re.test(source))throw Error('Missing journal handler '+name);
  source=source.replace(re,`function ${name}($1){if(!canWriteJournal())return;`);
 }
 const guard=(name,code)=>{const re=new RegExp('function '+name+'\\(([^)]*)\\)\\{');if(!re.test(source))throw Error(name);source=source.replace(re,`function ${name}($1){${code}`)};
 for(const n of ['formIssue','delIssue','formRel','delRel','addSub','delSub','formCF'])guard(n,"if(id&&!editable(ISS(id)))return deny();");
 guard('setIssueStatus',"if(!progressable(ISS(id)))return deny();");
 guard('dropCard',"if(_drag&&!(S.groupBy==='st'?progressable(ISS(_drag)):editable(ISS(_drag))))return deny();");
 for(const n of ['formTxn','delTxn','addVoucher','delVoucher'])guard(n,"if(id&&!editable(TX(id)))return deny();");
 guard('formProject',"if(id&&!editable(P(id)))return deny();");
 guard('formEvent',"if(id&&!editable(EVT(id)))return deny();");
 guard('delEvent',"if(!editable(EVT(id)))return deny();");
 guard('formAlloc',"if(who!==DB.me)return deny();");
 for(const n of ['setDay','confirmWeek','doConfirmWeek','amendWeek'])guard(n,"if(who!==DB.me)return deny();if(tsWeeks(who)[wi]?.st==='locked')return deny();");
 guard('adoptBank',"if(!isOwner())return deny();");
 guard('advReimb',"const target=DB.reimb.find(r=>r.id===id);if(target&&(target.st==='待送'?target.who!==DB.me:!isOwner()))return deny();");
 guard('formReimb',"if(id&&DB.reimb.find(r=>r.id===id)?.who!==DB.me)return deny();");
 guard('formThreadClose',"if(!editable(DB.threads.find(t=>t.id===tid)))return deny();");
 // Dates remain the same in the showcase; calendar rows represent deadlines, not another task record.
 rep('const dues=DB.issues.filter(x=>x.done===ds);','const dues=DB.issues.filter(x=>(x.due||x.done)===ds);');
 // Prototype output must not claim that external links, hashes, or notifications were created.
 source=source.replaceAll("'產生外部報帳連結 yz.app/r/'+Math.random().toString(36).slice(2,8)","'本機報帳預覽已建立，未發布外部連結'");
 source=source.replaceAll('產生外部報帳連結','本機報帳預覽').replaceAll('送出後會產生一個外部連結，對方免帳號即可上傳收據','本階段在本頁示範報帳流程，可附本機憑證，尚未發布外部連結');
 source=source.replaceAll('內容雜湊寫入稽核軌跡','版本快照保留於本頁記憶體').replaceAll('內容雜湊會寫入稽核軌跡','版本快照會保留於本頁記憶體');
 source=source.replaceAll('外部承諾「交付標準」標記完成','外部承諾仍須依證據確認履行');

 source=source.replace("else if(e.key==='Enter')runCmdk(cmdkSel);", "else if(e.key==='Enter'){e.preventDefault();runCmdk(cmdkSel);}");
 source=source.replace("const log={d:v.d,t:v.t,src:v.src,ok:v.ok==='是'};", "const log={d:v.d,t:v.t,src:v.src+' · '+person(DB.me),ok:v.ok==='是',author:DB.me,at:nowts()};");
 source=source.replace('onmousedown="event.preventDefault();applySummon(${i})" onmouseenter="SM.sel=${i};paintSummon()"','onmousedown="event.preventDefault()" onclick="applySummon(${i})" onmouseenter="SM.sel=${i};highlightSummon()"');
 source=source.replace("cmdkSel=${n};filterCmdk(getById('cmdkInput').value)","cmdkSel=${n};highlightCommand()");
 source=source.replaceAll('0 項 · 無 Evidence 不得標記 Done','0 項 · 完成後仍會提醒補 Evidence');

 // Template objects: Standup, 1:1, Meeting, Research, Retro as unified objects with canvas & live preview
 rep("function objHtml(b){\n  const o=b.obj||{};", "function objHtml(b){\n  const o=b.obj||{};\n  if(o.ty==='doc_object'||o.ty==='doc')return renderDocObjectCard(b);");

 const oldTplBlock = "if(TPL[k]){\n    const t=TPL[k];\n    b.text=keep; if(!keep.trim()){arr.splice(i,1)}\n    const at=keep.trim()?i+1:i;\n    const nb=[{id:newBid(),t:'h2',ind:b.ind,text:t.h}];\n    t.secs.forEach(sx=>{nb.push({id:newBid(),t:'h3',ind:b.ind,text:sx});\n                        nb.push({id:newBid(),t:'p',ind:b.ind+1,text:''})});\n    arr.splice(at,0,...nb);\n    commit('create','日誌模板',t.h,()=>[`展開成 <b>${t.secs.length}</b> 個小標題 + 縮排內文`,'每一行都可直接編輯、Tab 再縮排','標題可以自己增減，這就是一般 Template 的長法']);\n    focusB(nb[2].id,0); render(); return;\n  }";
 const newTplBlock = "if(TPL[k]){\n    const docObj=createDocObject(k,S.jday||TODAY,TPL[k],arr);\n    b.text=keep; if(!keep.trim()){arr.splice(i,1)}\n    const at=keep.trim()?i+1:i;\n    const newBlock={id:newBid(),t:'obj',ind:b.ind,obj:{ty:'doc_object',rid:docObj.id}};\n    arr.splice(at,0,newBlock);\n    commit('create','日誌物件',TPL[k].h,()=>[`建立 <b>${TPL[k].h}</b> 獨立物件卡片`,'具備獨立空白畫布專注撰寫，日誌同步即時預覽','點選卡片右上 ↗ 可隨時進入畫布編輯']);\n    render();\n    openDrawer('doc_object',docObj.id);\n    return;\n  }";
 rep(oldTplBlock, newTplBlock);

 // 反向連結也認日誌行上的引用膠囊（b.refs，見 obj-names.source.js）；上下文就是那一行自己的字。
 rep("if(b.t==='obj'&&b.obj&&b.obj.ty===ty&&b.obj.rid===rid){\n        const arr=DB.journal[d].blocks;\n        let ctx='';", "if(b.t==='obj'&&b.obj&&b.obj.ty===ty&&b.obj.rid===rid||Array.isArray(b.refs)&&b.refs.some(r=>r&&r.ty===ty&&r.rid===rid)){\n        const arr=DB.journal[d].blocks;\n        let ctx=b.t!=='obj'&&(b.text||'').trim()?b.text:'';");
 rep("for(let k=n-1;k>=0&&k>=n-3;k--) if(TEXTY","for(let k=n-1;!ctx&&k>=0&&k>=n-3;k--) if(TEXTY");
 rep("DB.events.forEach(e=>push('event',e.id,e.t,`${e.d} · ${e.layer}層`,'timeline'));\n  return out.slice(0,40);", "DB.events.forEach(e=>push('event',e.id,e.t,`${e.d} · ${e.layer}層`,'timeline'));\n  (DB.docObjects||[]).forEach(d=>push('doc_object',d.id,d.title||d.type,`${d.day} · ${person(d.author)}`,'journal'));\n  return out;");

 source=source.replace("g:'模板 · 展開成標題與縮排內文'","g:'物件模板 · 獨立物件與專屬畫布'");
 source=source.replaceAll("ds:'Yesterday / Today / Blocker / Need Decision'","ds:'獨立畫布專注撰寫 · 日誌同步預覽'");
 source=source.replaceAll("ds:'近況 / 進展與證據 / 阻礙 / 需要公司支持 / 下次要做的'","ds:'獨立畫布專注撰寫 · 日誌同步預覽'");
 source=source.replaceAll("ds:'出席 / 議題 / 決議 / 待辦 / 未解問題'","ds:'獨立畫布專注撰寫 · 日誌同步預覽'");
 source=source.replaceAll("ds:'做得好 / 做不好 / 下次改什麼'","ds:'獨立畫布專注撰寫 · 日誌同步預覽'");
 source=source.replaceAll("ds:'問題 / 來源 / 發現 / 對我們的意義'","ds:'獨立畫布專注撰寫 · 日誌同步預覽'");


 // Doc-object sections (Standup/1:1/會議紀錄/回顧/研究筆記) reuse the main journal's block-editing
 // engine unchanged (docKey/docInput/docClick/checkTrigger/applySummon all resolve blocks via
 // blks()). This adds the one extension point they need: an override so blks() can point at a
 // section's own block array while it has focus. See template-objects.source.js for where it's set.
 rep("const blks=()=>jdoc().blocks;", "let BLKS_OVERRIDE=null;\nconst blks=()=>BLKS_OVERRIDE?BLKS_OVERRIDE():jdoc().blocks;");
 rep("function docClick(e){if(!canWriteJournal())return;\n  if(e.target.id!=='doc')return;\n  syncAll();", "function docClick(e){if(!canWriteJournal())return;\n  if(e.target.id!=='doc'&&!(e.target.dataset&&e.target.dataset.docSec))return;\n  syncAll();");

 // 物件段落的書寫面有兩份 DOM（日誌卡片／獨立頁面），回寫必須挑對使用者正在寫的那一份。
 rep("function syncAll(){if(!canWriteJournal())return;\n  root.querySelectorAll('#doc .eb-tx[data-id]').forEach(el=>{\n    const b=bOf(el.dataset.id); if(b&&TEXTY(b.t))b.text=el.innerText.replace(/\\n$/,'');\n  });\n}", "/* 同一組 blocks 會同時長在兩處 DOM：日誌裡的物件卡片，和打開的獨立頁面（抽屜）。\n   舊版只掃 #doc，而且用 bOf() 解析每個 id —— bOf() 會被 BLKS_OVERRIDE 指到『目前有焦點的\n   那一個 section』，於是在抽屜裡寫「結論」時按一次 Enter，syncAll() 就從日誌卡片那一份\n   （還沒重畫、仍然是空的）DOM 把空字串抄回同一個區塊：剛打的字當場消失，接著按\n   「完成並結案」被判定成沒有寫結論，結案失敗。\n   改法：每個書寫面只對自己的 blocks 回寫，而且同一個 section 只認使用者正在寫的那一份。 */\nfunction docSecBlocksOf(el){\n  if(!el||!el.dataset)return null;\n  const d=(DB.docObjects||[]).find(x=>x.id===el.dataset.docId);\n  const sec=d&&d.secs&&d.secs[Number(el.dataset.secIdx)];\n  return sec&&docWritable(d)?ensureSecBlocks(sec):null;\n}\n/* 抽屜開著就以抽屜那一份為準：使用者打字的是它，日誌卡片那一份比 model 舊。 */\nfunction docSecSurface(docId,idx){\n  const all=Array.from(root.querySelectorAll('[data-doc-sec]'))\n    .filter(h=>h.dataset.docId===docId&&h.dataset.secIdx===String(idx));\n  return all.find(h=>h.closest('#drBody'))||all[0]||null;\n}\nfunction syncSurface(host,blocks){\n  if(!host||!blocks)return;\n  const own=host.dataset&&host.dataset.docSec?host:null;\n  host.querySelectorAll('.eb-tx[data-id]').forEach(el=>{\n    if(el.closest('[data-doc-sec]')!==own)return;\n    const b=blocks.find(x=>x.id===el.dataset.id);\n    if(b&&TEXTY(b.t))b.text=(el.innerText??el.textContent??'').replace(/\\n$/,'');\n  });\n}\nfunction syncAll(){if(!canWriteJournal())return;\n  syncSurface(root.querySelector('#doc'),jdoc().blocks);\n  const seen=new Set();\n  root.querySelectorAll('[data-doc-sec]').forEach(host=>{\n    const key=host.dataset.docId+':'+host.dataset.secIdx;\n    if(seen.has(key))return;\n    seen.add(key);\n    const live=docSecSurface(host.dataset.docId,host.dataset.secIdx);\n    syncSurface(live,docSecBlocksOf(live));\n  });\n}");

 // ---- PLN-073 T1 · 三處既有的跨模組關聯改讀 time_spine（畫面輸出不變） ----
 // 1. 時間線清單的層級篩選
 rep('const list=DB.events.filter(e=>!filt||e.layer===filt);','const list=spineEvents(filt);');
 // 2. 時間線日曆格的工作到期日（此行已被上面的 dues patch 改寫過一次）
 rep('const dues=DB.issues.filter(x=>(x.due||x.done)===ds);','const dues=spineTasksOn(ds);');
 // 3. 專案總覽「本專案的關鍵時間」
 rep('DB.events.filter(e=>e.link===p.id).map','spineForProject(p.id).map');

 // 議題物件用到的三個字形，外加 grip：svg() 對未知 key 會靜默畫出一個空 <svg>，
 // 而 flag/grip 早就被 runtime 引用（工作項目卡的優先級、區塊拖曳把手）卻一直不在表裡。
 // 全部用 lucide 的同名字形（viewBox 0 0 24 24、stroke=currentColor）。
 rep("sort:'<path d=\"m3 16 4 4 4-4\"/><path d=\"M7 20V4\"/><path d=\"M11 4h10\"/><path d=\"M11 8h7\"/><path d=\"M11 12h4\"/>'\n};", "sort:'<path d=\"m3 16 4 4 4-4\"/><path d=\"M7 20V4\"/><path d=\"M11 4h10\"/><path d=\"M11 8h7\"/><path d=\"M11 12h4\"/>',\n  flag:'<path d=\"M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z\"/><path d=\"M4 22v-7\"/>',\n  paperclip:'<path d=\"m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48\"/>',\n  send:'<path d=\"m22 2-7 20-4-9-9-4Z\"/><path d=\"M22 2 11 13\"/>',\n  grip:'<circle cx=\"9\" cy=\"6\" r=\"1\"/><circle cx=\"9\" cy=\"12\" r=\"1\"/><circle cx=\"9\" cy=\"18\" r=\"1\"/><circle cx=\"15\" cy=\"6\" r=\"1\"/><circle cx=\"15\" cy=\"12\" r=\"1\"/><circle cx=\"15\" cy=\"18\" r=\"1\"/>'\n};");

 // 收單改版（focus / table 兩種檢視）新用到的字形。icon 一律 lucide，不用 emoji：
 // svg(k) 對未知 key 會靜默畫出空 <svg>，所以每新增一顆按鈕都要同步補這張表。
 rep("grip:'<circle cx=\"9\" cy=\"6\" r=\"1\"/><circle cx=\"9\" cy=\"12\" r=\"1\"/><circle cx=\"9\" cy=\"18\" r=\"1\"/><circle cx=\"15\" cy=\"6\" r=\"1\"/><circle cx=\"15\" cy=\"12\" r=\"1\"/><circle cx=\"15\" cy=\"18\" r=\"1\"/>'\n};", "grip:'<circle cx=\"9\" cy=\"6\" r=\"1\"/><circle cx=\"9\" cy=\"12\" r=\"1\"/><circle cx=\"9\" cy=\"18\" r=\"1\"/><circle cx=\"15\" cy=\"6\" r=\"1\"/><circle cx=\"15\" cy=\"12\" r=\"1\"/><circle cx=\"15\" cy=\"18\" r=\"1\"/>',\n  camera:'<path d=\"M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z\"/><circle cx=\"12\" cy=\"13\" r=\"3\"/>',\n  layers:'<path d=\"m12 2 9 5-9 5-9-5 9-5Z\"/><path d=\"m3 12 9 5 9-5\"/><path d=\"m3 17 9 5 9-5\"/>',\n  skip:'<path d=\"m5 4 10 8-10 8V4Z\"/><path d=\"M19 5v14\"/>',\n  grid:'<rect x=\"3\" y=\"3\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/>',\n  table:'<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\"/><path d=\"M3 9h18M3 15h18M9 3v18\"/>',\n  card:'<rect x=\"2\" y=\"5\" width=\"20\" height=\"14\" rx=\"2\"/><path d=\"M2 10h20\"/>',\n  inbox:'<path d=\"M22 12h-6l-2 3h-4l-2-3H2\"/><path d=\"M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z\"/>',\n  undo:'<path d=\"M9 14 4 9l5-5\"/><path d=\"M20 20v-7a4 4 0 0 0-4-4H4\"/>',\n  arrowRight:'<path d=\"M5 12h14\"/><path d=\"m12 5 7 7-7 7\"/>',\n  download:'<path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/><path d=\"m7 10 5 5 5-5\"/><path d=\"M12 15V3\"/>',\n  maximize:'<path d=\"M8 3H5a2 2 0 0 0-2 2v3\"/><path d=\"M21 8V5a2 2 0 0 0-2-2h-3\"/><path d=\"M3 16v3a2 2 0 0 0 2 2h3\"/><path d=\"M16 21h3a2 2 0 0 0 2-2v-3\"/>',\n  checkCircle:'<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m9 12 2 2 4-4\"/>'\n};");

 // RES-047 專案頁雲端資料夾用到的字形（lucide 同名）。folder 早就被 pmFolderIcon 引用卻一直不在表裡，畫出來是空白。
 rep("checkCircle:'<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m9 12 2 2 4-4\"/>'\n};", "checkCircle:'<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m9 12 2 2 4-4\"/>',\n  folder:'<path d=\"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z\"/>',\n  folderPlus:'<path d=\"M12 10v6\"/><path d=\"M9 13h6\"/><path d=\"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z\"/>',\n  upload:'<path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/><path d=\"m17 8-5-5-5 5\"/><path d=\"M12 3v12\"/>',\n  users:'<path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/><circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M22 21v-2a4 4 0 0 0-3-3.87\"/><path d=\"M16 3.13a4 4 0 0 1 0 7.75\"/>',\n  archive:'<rect x=\"2\" y=\"3\" width=\"20\" height=\"5\" rx=\"1\"/><path d=\"M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8\"/><path d=\"M10 12h4\"/>',\n  external:'<path d=\"M15 3h6v6\"/><path d=\"M10 14 21 3\"/><path d=\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"/>'\n};");

 // SSOT-10（D19）：伺服器只收「用自己的名義」送出的報帳、只讓成員開自己帶的專案、
 // 專案負責人只有負責人能轉移。成員的選單只留自己，免得選了別人才被伺服器拒絕。
 rep("{k:'who',label:'申請人',type:'select',opts:PEOPLE_OPTS(),req:true,half:true}", "{k:'who',label:'申請人',type:'select',opts:isOwner()?PEOPLE_OPTS():PEOPLE_OPTS().filter(o=>o[0]===DB.me),req:true,half:true}");
 rep("{k:'owner',label:'主要執行者',type:'select',opts:PEOPLE_OPTS(),half:true}", "{k:'owner',label:'主要執行者',type:'select',opts:isOwner()?PEOPLE_OPTS():PEOPLE_OPTS().filter(o=>o[0]===DB.me),half:true}");


 // 新版介面第 1 輪（PLN-077 · docx 第 7 章）：共用表格、狀態浮層、備註串用到的字形（lucide 同名）。
 // sparkles＝AI 備註、stickyNote＝人的備註、chevronDown＝可點的狀態籤／篩選、link＝備註來源。
 rep("external:'<path d=\"M15 3h6v6\"/><path d=\"M10 14 21 3\"/><path d=\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"/>'\n};", "external:'<path d=\"M15 3h6v6\"/><path d=\"M10 14 21 3\"/><path d=\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"/>',\n  sparkles:'<path d=\"M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z\"/><path d=\"M20 3v4\"/><path d=\"M22 5h-4\"/><path d=\"M4 17v2\"/><path d=\"M5 18H3\"/>',\n  stickyNote:'<path d=\"M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z\"/><path d=\"M15 3v4a2 2 0 0 0 2 2h4\"/>',\n  chevronDown:'<path d=\"m6 9 6 6 6-6\"/>',\n  link:'<path d=\"M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71\"/><path d=\"M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71\"/>'\n};");
 // 新版介面第 3 輪（P-01／P-18）：表頭排序的向上箭頭、專案備註的釘選（lucide 同名）。
 rep("link:'<path d=\"M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71\"/><path d=\"M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71\"/>'\n};", "link:'<path d=\"M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71\"/><path d=\"M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71\"/>',\n  chevronUp:'<path d=\"m18 15-6-6-6 6\"/>',\n  pin:'<path d=\"M12 17v5\"/><path d=\"M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z\"/>'\n};");
 // 新版介面第 34 輪（B 線 · docx P-19／F-25；RES-048 ART-4）：交易抽屜的「連動 · 獎金單 BS-2026-09-003」是寫死的，
 // 改讀確認文件（finance-confirm.source.js 的 fcfTxnBonusLink；只有負責人、沒有獎金單就不顯示）。
 rep("${t.p==='PRJ-2026-004'?fld('連動',`<span class=\"lnk\" onclick=\"peek('bonus','PRJ-2026-004')\">獎金單 BS-2026-09-003</span>`):''}", "${fcfTxnBonusLink(t)}");
 // 第 49b 輪（C-07）：刪除確認的退路彈窗（只在沒有外殼時才會出現）文案與浮層一致：30 天內從「紀錄」還原。
 rep('刪除後可在通知列按「復原」還原。', '30 天內可以從「紀錄」還原。');
 // 安全線 H2 畫面複驗 B2（第 51 輪）：⌘K／全域「新增 Issue」表單的專案下拉只列可以整理的專案（只能檢視的不列，編輯時保留原本那個），
 // 送出前再檢查一次：只能檢視的專案不建、不出「新增成功」的樂觀提示（伺服器 applyIssue 同一條）。
 rep("{k:'t',label:'標題',req:true,ph:'這件事要完成什麼'},\n      {k:'p',label:'專案',type:'select',opts:PROJ_OPTS(),req:true,half:true},",
  "{k:'t',label:'標題',req:true,ph:'這件事要完成什麼'},\n      {k:'p',label:'專案',type:'select',opts:DB.projects.filter(p=>isOwner()||(e&&p.id===e.p)||typeof pmCanLinkTo!=='function'||pmCanLinkTo(p)).map(p=>[p.id,p.t]),req:true,half:true},");
 rep("}else{\n        const it={id:nid('ISS'),t:v.t,p:v.p,owner:v.owner,",
  "}else{\n        if(!isOwner()&&typeof pmCanLinkTo==='function'&&!pmCanLinkTo(P(v.p)))throw Error('你在這個專案只能檢視，不能新增任務；請選你可以整理的專案');\n        const it={id:nid('ISS'),t:v.t,p:v.p,owner:v.owner,");
 // 第 26l 輪（Owner #90）：可以同時有好幾位成員，週配置總覽列出每一個人（DB.people），不再寫死負責人＋Lily 兩格。
 rep("${['yz','lily'].map(k=>panel('Weekly Capacity · '+person(k),\n          k==='lily'?'對照契約 §2.4'", "${Object.keys(DB.people).map(k=>panel('Weekly Capacity · '+person(k),\n          k!=='yz'?'對照契約 §2.4'");
 // 第 26l 輪：已停用成員以前寫的東西顯示名字（DB.peopleOff，伺服器給），不顯示代號；他們不在 DB.people，指派選單不會出現
 rep("const person=k=>(DB.people[k]||{n:k}).n;", "const person=k=>(DB.people[k]||(DB.peopleOff||{})[k]||{n:k}).n;");
 return source;
}
