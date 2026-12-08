/* ==================================================================
   專案 › 總覽（P-06）＋工作項檢查器（P-08）＋計劃（P-09）＋里程碑（P-10）
   新版介面第 9 輪（PLN-077 · docx 第 7 章；Owner 決定 #11 關聯連反向刪、2026-12-05 #1 #2）

   P-06 總覽：一屏。下一步一行（點一下就地改）→ 五個數字（可分配毛利標「系統試算」）→
     期階梯細條（多期每期一條）→「現在要處理」表（每列一個就地動作：通過｜退回、看原因、
     提醒、歸檔、寫結論）→ 最近發生 3 件（「時間流 ›」看完整，視圖列也有）。
     右側檢查器：狀態、負責人、客戶、類型、重要度、對齊目標、期、成員；最新備註與加備註。
   P-08 工作項檢查器：任務表、總覽、計劃選到計劃任務時開。頂端審核條／標為完成；來源一行；
     分頁 屬性｜子任務｜關聯｜活動；所有欄位就地改（取代「編輯任務」視窗）；子任務可勾完成；
     自訂欄位可加、改、刪；關聯刪除連反向（pm-index 的 delRel）；底部刪除。
   P-09 計劃：樹狀表（期 → 階段 → 里程碑 → 任務，進度條、列下 Enter 新增、未分階段分組、
     可把里程碑拖進階段）＋甘特（階段橫條可拖、里程碑菱形、今天紅線）。階段檢查器：種類、
     名稱、所屬期、起訖、推導狀態與規則、完成這個階段、刪除、權限說明。
   P-10 里程碑：一張表（鎖頭＝條文推導、日期待補紅字、對齊目標、狀態）＋檢查器；
     「標為已達成」先開確認：會一起發生什麼（獎金只是系統試算，月結以獎金單確認後才算數）。

   權限一律與伺服器同一條：任務 pmCanWriteIssue（SSOT-10）；期 polishLeads、階段 polishJoins
   （SSOT-13）；里程碑狀態＝參與這個專案的人（Owner 2026-12-05 #2：誰都可以按，獎金只是參考）；
   預算、毛利、獎金金額只給參與者（獎金金額只給負責人與本人）。
   ================================================================== */

var PMV = PMV || {};

S.pmd = S.pmd || { ov: { sel: '', side: 'insp', editNext: false }, pl: { sel: '' }, ms: { sel: '', confirm: '' }, itab: 'attr', qk: 'TODO' };

const pmdMd = d => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(5) : '');
const pmdShort = p => String((p && p.t) || '').split('·')[0].trim() || (p && p.t) || '';
const pmdKv = (label, html, attrs) => (html === '' || html == null ? '' : `<dt>${esc(label)}</dt><dd ${attrs || ''}>${html}</dd>`);
const pmdBtn = (label, fn, cls, attrs) =>
  `<button type="button" class="${cls || 'btn sm'}" ${attrs || ''} ${bind('click', (event, element) => {
    event.stopPropagation();
    fn(element, event);
  })}>${label}</button>`;
/** 點列＝選取；點在列裡的按鈕、輸入框不算。 */
const pmdOnRow = fn =>
  bind('click', (event, element) => {
    if (event.target && event.target.closest && event.target.closest('button,input,select,textarea,a,label')) return;
    fn(element, event);
  });

/* ------------------------------------------------------------------ */
/* 視圖：總覽多一個「時間流」；計劃的視圖列改成 樹狀表｜甘特｜里程碑   */
/* ------------------------------------------------------------------ */
PM_SUBS.overview = [['main', '總覽'], ['flow', '時間流']];
// 「工作」與專案「任務」是同一份清單（重複入口），拿掉；看板・日曆還沒搬進任務，先留著。
PM_SUBS.plan = [['tree', '樹狀表'], ['gantt', '甘特'], ['milestone', '里程碑'], ['views', '看板 · 表格 · 日曆']];
// 里程碑不再借舊的「里程碑 · 目標」那一面，由 P-10 自己畫（舊 nav('project',5) 仍落在這裡）。
delete PM_SUB_LEGACY.milestone;
pmSubsOf = key => PM_SUBS[key] || [];

/** 麵包屑：專案 › 柏翰 › 計劃 › 甘特。點「專案」回總表，點專案名回總覽。 */
/** 已保存：只有連上資料庫時才說「已保存」（示範站不保存，不假裝）。 */
function pmdSaved() {
  if (typeof OP_LIVE === 'undefined' || !OP_LIVE) return '';
  if (OP_STATUS === 'error' || OP_STATUS === 'conflict') return `<span class="pmd-saved err" role="status">${svg('warn', 12)} 沒有保存</span>`;
  if (OP_QUEUE.length || OP_SENDING) return `<span class="pmd-saved" role="status">保存中…</span>`;
  return `<span class="pmd-saved" role="status">${svg('check', 12)} 已保存</span>`;
}
function pmdCrumb(key, nav) {
  const p = P(S.proj);
  if (!p) return '';
  const tab = (PM_TABS.find(t => t[0] === key) || PM_TABS[0])[1];
  const subs = pmSubsOf(key);
  const sub = pmSub(key);
  const subLabel = subs.length > 1 && sub !== subs[0][0] ? (subs.find(s => s[0] === sub) || [])[1] : '';
  const crumb = `<nav class="pmd-crumb" aria-label="位置">${pmdBtn('專案', () => pmList(), 'pmd-cb')}<span aria-hidden="true">›</span>${pmdBtn(
    esc(pmdShort(p)),
    () => pmTab(pmIdx('overview')),
    'pmd-cb',
    `title="${esc(p.t)}"`
  )}<span aria-hidden="true">›</span><span class="pmd-cb-on">${esc(tab)}</span>${subLabel ? `<span aria-hidden="true">›</span><span class="pmd-cb-on">${esc(subLabel)}</span>` : ''}</nav>`;
  return `<div class="pmd-top">${crumb}<span class="pmd-sp"></span>${pmdSaved()}${nav || ''}</div>`;
}
/** 從左樹或總表點進一個專案：落在總覽本身（不是上次停的時間流），檢查器回到專案。 */
const pmdBaseOpen = pmOpen;
pmOpen = pid => {
  delete S.pmSub.overview;
  S.pmd.ov.sel = '';
  S.pmd.ov.editNext = false;
  return pmdBaseOpen(pid);
};
const pmdBaseHead = pmHead;
// 視圖列（總覽｜時間流、樹狀表｜甘特｜里程碑）照 after 圖放到麵包屑那一行的右邊。
pmHead = key => {
  const base = pmdBaseHead(key);
  const m = base.match(/<div class="pm-subnav"[\s\S]*?<\/div>/);
  return pmdCrumb(key, m ? m[0] : '') + (m ? base.replace(m[0], '') : base);
};

function pmdSplit(main, side, cls) {
  return `<div class="ssot-split${side ? ' open' : ''} pmd ${cls || ''}"><div class="ssot-main">${main}</div>${side || ''}</div>`;
}

/* ================================================================== */
/* P-06 總覽                                                           */
/* ================================================================== */

/** 下一步一行：點一下就地改，Enter 存、Esc 取消、離開也存。 */
function pmdNextLine(p) {
  const can = pmCanEditProject(p);
  const ov = S.pmd.ov;
  const editing = can && ov.editNext === p.id;
  const save = el => {
    if (ov.editNext !== p.id) return;
    ov.editNext = false;
    const v = String(el.value || '').trim();
    if (v !== String(p.next || '')) pmmSetBrief(p, { next: v });
    else render();
  };
  const body = editing
    ? `<input type="text" class="pmd-next-in" maxlength="200" data-pmd-next-in aria-label="下一步" value="${esc(p.next || '')}" placeholder="這個專案接下來要做的一件事" ${bind('keydown', (event, element) => {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          ov.editNext = false;
          render();
          return;
        }
        if (event.key !== 'Enter') return;
        event.preventDefault();
        save(element);
      })} ${bind('blur', (event, element) => save(element))}>`
    : `<span class="pmd-next-t">${esc(p.next || '還沒寫下一步')}</span>${
        can
          ? pmdBtn(
              '點一下修改',
              () => {
                ov.editNext = p.id;
                runtime._afterRender = () => {
                  const el = root.querySelector('[data-pmd-next-in]');
                  if (el) {
                    el.focus();
                    el.select();
                  }
                };
                render();
              },
              'pmd-link',
              'data-pmd-next-edit'
            )
          : ''
      }`;
  return `<div class="pmd-next${p.next ? '' : ' none'}" data-pmd-next="${esc(p.id)}"><span class="pmd-next-k">下一步</span>${body}</div>${
    p.desc ? `<p class="pmd-desc">${esc(p.desc)}</p>` : ''
  }`;
}

/** 五個數字。數字 hover 看組成；毛利只給參與者，標「系統試算」。 */
function pmdNums(p) {
  const cur = pmCurrentStage(p.id);
  const ms = pmMilestones(p.id);
  const done = ms.filter(m => m.state === 'done').length;
  // V25：「待處理任務」跟下面「現在要處理」表是同一份（pmdNowTasks）——數字是 1 時表上一定有那一件
  const open = pmdNowTasks(p);
  const later = pmLinked(p.id).filter(x => !x.done).length - open.length;
  const late = open.filter(x => x.late).length;
  const waiting = open.filter(x => x.issue && pmIsReview(x.issue) && x.issue.reviewResult === 'IN_REVIEW').length;
  const bySrc = ['計劃', '營運', '日誌', '會議'].map(g => [g, open.filter(x => PM_SRC_GROUP[x.kind] === g).length]).filter(x => x[1]);
  const unfiled = pmUnfiled(p.id).length;
  const member = pmIsMember(p);
  const items = [
    {
      k: 'stage',
      label: '目前階段',
      value: cur ? pmCycleName(cur.cycle) + ' · ' + cur.stage.label : '未分期',
      tone: cur && cur.state === 'late' ? 'danger' : '',
      tip: cur ? (cur.state === 'late' ? '階段已過結束日，仍有里程碑沒達成' : pmStageMeta(cur.stage)) : '到計劃建立第一期'
    },
    { k: 'ms', label: '里程碑', value: done + ' / ' + ms.length, tip: `已達成 ${done}、未達成 ${ms.length - done}（日期待補 ${ms.filter(m => !m.dueOn).length}）` },
    {
      k: 'todo',
      label: '待處理任務',
      value: String(open.length),
      tone: late ? 'danger' : open.length ? 'warn' : '',
      tip: (bySrc.map(([g, n]) => g + ' ' + n).join('、') || '沒有') + (late || waiting ? `；其中逾期 ${late}、等審核 ${waiting}` : '') + (later > 0 ? `；另有 ${later} 件一週內不到期` : '')
    },
    // 26h：「待整理檔案」是整理專案硬碟的入口，只對可以整理的人畫（只能檢視的成員歸不了檔，伺服器同一條）
    ...(pmCanLinkTo(p) ? [{ k: 'files', label: '待整理檔案', value: String(unfiled), tone: unfiled ? 'warn' : '', tip: unfiled ? '收件匣裡還沒歸檔的檔案' : '收件匣是空的' }] : []),
    pmSeesFinance(p)
      ? { k: 'gross', label: '可分配毛利', value: nt(gross(p.id)), chip: '系統試算', tip: '可分配毛利＝專案收入－外包、素材等扣除項（帳本試算）；月結時以確認文件為準' }
      : { k: 'gross', label: '可分配毛利', value: '', lock: '限參與者', tip: member ? '你在這個專案是「檢視」：金額只給編輯以上的參與者與負責人' : '限參與者查看' }
  ];
  return `<div class="pmd-nums" role="list" aria-label="專案重點數字">${items
    .map(
      i => `<div class="pmd-num" role="listitem" data-pmd-num="${i.k}" title="${esc(i.tip || '')}"><span class="pmd-num-k">${esc(i.label)}</span>${/* 26h：看不到的數字寫出「限參與者」鎖，不只放在 hover */ i.lock ? `<span class="pmd-num-lock" data-pmd-num-lock>${MASK(i.lock)}</span>` : `<b class="pmd-num-v ${i.tone || ''}">${esc(i.value)}</b>`}${
        i.chip ? `<span class="ssot-chip muted pmd-num-chip">${esc(i.chip)}</span>` : ''
      }</div>`
    )
    .join('')}</div>`;
}

/** 期階梯細條：提案→接案→執行→驗收→結案；完成綠、進行藍、逾期紅。多期每期一條。 */
function pmdLadder(p) {
  const cycles = pmCycles(p.id).filter(c => pmStages(c.id).length);
  if (!cycles.length)
    // 26h：建立第一期只有專案負責人做得到（applyPhaseCycle），其他人不給「建立」的入口
    return `<div class="pmd-ladder-none">${esc('這個專案還沒有分期。')}${polishLeads(p.id) ? pmdBtn('到計劃建立第一期', () => pmJump('plan', 'tree', '總覽'), 'pmd-link', 'data-pmd-first-cycle') : ''}</div>`;
  return cycles
    .map((c, ci) => {
      const stages = pmStages(c.id);
      return `<section class="pmd-ladder" data-pmd-ladder="${esc(c.id)}" aria-label="${esc(pmCycleName(c))} 期階梯">
        <div class="pmd-ladder-h"><b>${esc(pmCycleName(c) + (c.title ? '｜' + c.title : ''))}</b><span>${esc([c.startOn, pmdMd(c.endOn)].filter(Boolean).join(' → '))}</span><span class="pmd-sp"></span>${
          ci === 0 ? pmdBtn('計劃 ' + svg('chevronRight', 12), () => pmJump('plan', 'tree', '總覽'), 'pmd-link') : ''
        }</div>
        <div class="pmd-steps" style="grid-template-columns:repeat(${stages.length},minmax(0,1fr))">${stages
          .map(ph => {
            const st = pmStageState(ph);
            return `<button type="button" class="pmd-step ${st}" data-pmd-step="${esc(ph.id)}" title="${esc(ph.label + ' ' + [ph.startOn, ph.endOn].filter(Boolean).join(' → ') + ' · ' + PM_STATE_LABEL[st])}" ${bind('click', () => {
              S.pmd.pl.sel = 'ph:' + ph.id;
              pmJump('plan', 'tree', '總覽');
            })}><span class="pmd-step-t">${svg(PM_STAGE_ICON[st], 12)}${esc(ph.label)}</span><span class="pmd-step-m">${esc(pmStageMeta(ph))}</span><i class="pmd-step-bar"></i></button>`;
          })
          .join('')}</div></section>`;
    })
    .join('');
}

/** 「現在要處理」：待審、已退回、逾期、一週內到期的任務＋收件匣待整理、會議缺結論。 */
function pmdNowTasks(p) {
  const soon = dadd(TODAY, 7);
  const rank = x => (x.late ? 0 : x.issue && pmIsReview(x.issue) && x.issue.reviewResult === 'IN_REVIEW' ? 1 : x.issue && x.issue.reviewResult === 'CHANGES_REQUESTED' ? 2 : 3);
  return pmLinked(p.id)
    .filter(x => !x.done)
    .filter(x => x.late || (x.due && x.due <= soon) || (x.issue && pmIsReview(x.issue) && ['IN_REVIEW', 'CHANGES_REQUESTED'].includes(x.issue.reviewResult)))
    .sort((a, b) => rank(a) - rank(b) || String(a.due || '9999').localeCompare(String(b.due || '9999')));
}
function pmdNowRows(p) {
  const rows = pmdNowTasks(p);
  const extra = [];
  const unfiled = pmUnfiled(p.id);
  // 26h：收件匣待整理與「歸檔」只給可以整理專案硬碟的人；會議缺結論的「寫結論」只給改得了那場會議的人
  if (unfiled.length && pmCanLinkTo(p)) {
    const inbox = pmInbox(p.id);
    extra.push({
      key: 'x:inbox',
      title: '收件匣 ' + unfiled.length + ' 個檔案待整理',
      src: { label: '系統上傳', ic: 'upload' },
      srcText: unfiled.slice(0, 3).map(a => a.name).join('、'),
      who: p.owner ? [p.owner] : [],
      st: { label: '待整理', tone: 'warn' },
      extra: { label: '歸檔', go: () => pmJump('drive', 'tree', '總覽', inbox ? { folder: inbox.id } : null) }
    });
  }
  pmMeetings(p.id)
    .filter(o => o.onDate <= TODAY && !o.recap && pmtCanMeeting(o))
    .forEach(o =>
      extra.push({
        key: 'x:mt:' + o.id,
        title: pmmMd(o.onDate) + ' ' + o.title + ' 缺結論',
        src: { label: '會議', ic: 'users' },
        srcText: '開完了但還沒寫結論',
        who: (o.actorIds || []).slice(0, 1),
        st: { label: '缺結論', tone: 'warn' },
        extra: { label: '寫結論', go: () => pmJump('meeting', null, '總覽', { meeting: o.id }) }
      })
    );
  return rows.concat(extra);
}

/** 每列一個就地動作。 */
function pmdAct(p, x) {
  const go = (label, fn, cls) => pmdBtn(esc(label), fn, 'pmd-act ' + (cls || ''), `data-pmd-act="${esc(label)}"`);
  if (x.extra) return go(x.extra.label, x.extra.go);
  const i = x.issue;
  if (i && pmIsReview(i)) {
    if (i.reviewResult === 'IN_REVIEW') {
      if (i.reviewer === DB.me || isOwner()) return go('通過', () => pmReview(i.id, 'pass'), 'pri') + '<span class="pmd-act-sep">|</span>' + go('退回', () => pmReview(i.id, 'reject'));
      return i.owner === DB.me ? go('看', () => pmdOvPick(x.key)) : go('提醒', () => pmdRemind(x));
    }
    if (i.reviewResult === 'CHANGES_REQUESTED') return go('看原因', () => pmdOvPick(x.key));
  }
  if (x.late && !x.who.includes(DB.me) && x.who.length) return go('提醒', () => pmdRemind(x));
  return go('開啟', () => pmdOvPick(x.key));
}

function pmdOvPick(key) {
  S.pmd.ov.sel = key;
  S.pmd.itab = 'attr';
  render();
}

/** 提醒：在那一件的備註框先打好「@負責人」，由人自己寫完送出（不代發）。 */
function pmdRemind(x) {
  const who = x.who.find(k => k !== DB.me) || x.who[0];
  S.pmd.ov.sel = x.key;
  S.pmd.itab = 'act';
  const draft = 'ssot:' + DB.me + ':' + x.id;
  if (who && !textDrafts.get(draft)) textDrafts.set(draft, '@' + person(who) + ' ');
  runtime._afterRender = () => {
    const el = root.querySelector('.pmd-insp #ssotNoteIn');
    if (el) {
      el.focus();
      el.selectionStart = el.selectionEnd = el.value.length;
    }
  };
  render();
}

const PMD_NOW_COLS = p => [
  { k: 'ck', label: '', type: 'html', w: '30px', get: x => (x.extra ? `<span class="pmd-ck-ic">${svg(x.src.ic, 14)}</span>` : pmmCheck(x)) },
  { k: 'title', label: '事項', type: 'text', get: x => x.title },
  { k: 'src', label: '從哪裡來', type: 'html', w: '120px', get: x => pmmSrc(x) },
  { k: 'who', label: '誰', type: 'person', w: '96px', get: x => x.who },
  { k: 'st', label: '狀態', type: 'html', w: '104px', get: x => (x.extra ? `<span class="ssot-st ${x.st.tone}">${esc(x.st.label)}</span>` : x.late ? `<span class="ssot-st danger">${esc('逾期 ' + pmmLateDays(x.due) + ' 天')}</span>` : pmmStatusCell(x, 'pmdNow')) },
  { k: 'act', label: '', type: 'html', w: '104px', get: x => pmdAct(p, x) }
];

/** 最近發生 3 件。 */
function pmdRecent(p) {
  const flow = pmFlow(p).filter(e => e.d <= TODAY).slice(0, 3);
  const ic = e => ({ chat: 'message', drive: 'upload', meeting: 'users', event: 'calendar' })[String(e.key).split(':')[0]] || 'flag';
  return flow.length
    ? `<div class="pmd-recent">${flow
        .map(
          e => `<button type="button" class="pmd-rc" title="${esc(e.title + (e.summary ? '\n' + e.summary : ''))}" ${bind('click', () => pmFlowPick(e.key))}><span class="pmd-rc-d">${esc(pmdMd(e.d))}</span>${svg(ic(e), 13)}<span class="pmd-rc-t">${esc(
            pmCut(e.title + (e.summary ? '：' + e.summary : ''), 80)
          )}</span></button>`
        )
        .join('')}</div>`
    : '<div class="ssot-dim pmd-none">還沒有事件</div>';
}

function pmdSection(title, more, body, attrs) {
  return `<section class="pmd-sec" ${attrs || ''}><div class="pmd-sec-h"><b>${esc(title)}</b><span class="pmd-sp"></span>${more || ''}</div>${body}</section>`;
}

function pmdOverviewMain(p) {
  const rows = pmdNowRows(p);
  const shown = rows.slice(0, 8);
  const table = ssotTable({
    id: 'pmdNow',
    label: '現在要處理',
    cols: PMD_NOW_COLS(p),
    rows: shown,
    selected: S.pmd.ov.sel,
    keyNav: true,
    empty: '目前沒有需要處理的事：沒有待審、逾期、待整理或缺結論的項目',
    onRow: (x, how) => {
      if (x.extra) {
        if (how && how.open) x.extra.go();
        return;
      }
      pmdOvPick(x.key);
    }
  });
  const all = pmdBtn('全部任務 ' + svg('chevronRight', 12), () => pmJump('tasks', null, '總覽'), 'pmd-link', 'data-pmd-all-tasks');
  return (
    pmdNextLine(p) +
    pmdNums(p) +
    pmdLadder(p) +
    pmdSection('現在要處理', all, table + (rows.length > shown.length ? `<div class="ssot-dim pmd-none">還有 ${rows.length - shown.length} 件，在「全部任務」看</div>` : ''), 'data-pmd-now') +
    pmdSection('最近發生', pmdBtn('時間流 ' + svg('chevronRight', 12), () => pmGo('overview', 'flow'), 'pmd-link', 'data-pmd-flow-link'), pmdRecent(p), 'data-pmd-recent')
  );
}

/** 視圖列「時間流」：完整時間序＋狀態紀錄。 */
function pmdFlowView(p) {
  const flow = pmFlow(p);
  const log = pmStatusLog(p.id);
  return (
    pmBlock(
      '時間流',
      '這個案子到今天為止發生了什麼',
      flow.length ? `<div data-pm-surface="primary">${pmTimeline(flow, { id: 'pmOvFlow', onPick: pmFlowPick })}</div>` : pmEmpty('還沒有任何事件。里程碑、會議、檔案上傳與對話都會依日期出現在這裡。')
    ) + (log.length ? pmBlock('狀態紀錄', '誰在什麼時候把什麼改成什麼、為什麼', `<div class="pm-syslog">${log.slice(0, 20).map(pmStatusLine).join('')}</div>`) : '')
  );
}

/** 右側：專案檢查器（或選到的那一件）。 */
function pmdOvSide(p) {
  const ov = S.pmd.ov;
  const x = ov.sel ? pmLinked(p.id).find(r => r.key === ov.sel) : null;
  if (x)
    return `<aside class="ssot-insp pmd-insp" aria-label="檢查器"><div class="ssot-insp-crumb">${pmdBtn(svg('chevronLeft', 12) + ' 回到專案', () => {
      ov.sel = '';
      render();
    }, 'pmd-link', 'data-pmd-back')}</div>${pmmTaskInsp(p, x)}</aside>`;
  const member = pmIsMember(p);
  const side = member && ov.side === 'notes' ? 'notes' : 'insp';
  const seg = `<span class="ssot-seg pm-side-seg">${[['insp', '檢查器'], ...(member ? [['notes', '備註']] : [])]
    .map(([k, nm]) => `<button type="button" class="${side === k ? 'on' : ''}" aria-pressed="${side === k}" ${bind('click', () => ((ov.side = k), render()))}>${nm}</button>`)
    .join('')}</span>`;
  return `<aside class="ssot-insp pmd-insp" aria-label="${side === 'notes' ? '備註' : '檢查器'}" data-pmd-ov-side="${side}">${seg}${side === 'notes' ? pmdOvNotes(p, 50) : pmdProjInsp(p)}</aside>`;
}

function pmdMembersHtml(p) {
  const names = [`${esc(person(p.owner))}（負責人）`];
  Object.keys(DB.people)
    .filter(w => w !== p.owner)
    .forEach(w => {
      const level = pmMemberLevel(p, w) || (pmMemberAuto(p, w) ? 'edit' : '');
      if (level) names.push(`${esc(person(w))}（${PM_MEMBER_LABEL[level]}）`);
    });
  return names.join('、');
}

function pmdProjInsp(p) {
  const goal = (DB.goals || []).find(g => g.id === p.goal);
  const cur = pmCurrentStage(p.id);
  const cyc = cur ? cur.cycle : pmCycles(p.id).slice(-1)[0];
  const member = pmIsMember(p);
  const kv =
    pmdKv('狀態', pmStatusChip('project', p.id)) +
    pmdKv('負責人', `<span class="ssot-who">${av(p.owner)}${esc(person(p.owner))}</span>`) +
    pmdKv('客戶', esc(p.client || '—')) +
    pmdKv('類型', esc(p.type && p.type !== '未確認' ? p.type : '類型未確認')) +
    pmdKv('重要度', pmmTier(p)) +
    pmdKv('對齊目標', goal ? `<span class="pmd-goal" title="${esc(goal.period + ' · 進度 ' + goal.pct + '%')}">${esc(goal.t)}</span>` : '<span class="ssot-dim">還沒對齊目標</span>') +
    pmdKv('期', cyc ? esc(pmCycleName(cyc) + ' · ' + [pmdMd(cyc.startOn), pmdMd(cyc.endOn)].filter(Boolean).join(' → ')) : '<span class="ssot-dim">未分期</span>') +
    pmdKv('成員', `<span data-pmd-members>${pmdMembersHtml(p)}</span>`);
  return `<dl class="ssot-kv pmd-kv">${kv}</dl>${member ? pmdOvNotes(p, 2) : ''}`;
}

/** 最新備註＋加備註（與「備註」分頁同一串、同一個草稿）。 */
function pmdOvNotes(p, limit) {
  const all = pmmNotes(p).filter(x => x.type !== 'status');
  const list = all.slice(0, limit);
  const draftKey = 'pmnt:' + DB.me + ':' + p.id;
  const more = all.length > list.length || limit <= 2 ? pmdBtn(all.length + ' 則 ' + svg('chevronRight', 12), () => pmTab(pmIdx('notes')), 'pmd-link', 'data-pmd-notes-all') : '';
  const box = `<div class="ssot-nc"><textarea id="ssotNoteIn" rows="2" maxlength="2000" aria-label="加備註" placeholder="加備註…　@ 提及" data-pmd-note-in ${bind('input', (event, element) => {
    textDrafts.set(draftKey, element.value);
    ssotMention(element);
  })} ${bind('keydown', (event, element) => {
    const mention = getById('ssotMention');
    if (mention && !mention.hidden) return ssotNoteKey(event, element, { parent: p.id }, render, draftKey);
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    const text = element.value.trim();
    if (!text) return;
    textDrafts.delete(draftKey);
    ssotAddNote(p.id, text);
    render();
  })}>${esc(textDrafts.get(draftKey) || '')}</textarea><div class="ssot-mention" id="ssotMention" role="listbox" hidden></div></div>`;
  return `<section class="pmd-notes" data-pmd-notes><div class="pmd-sec-h"><b>最新備註</b><span class="pmd-sp"></span>${more}</div>${
    list.map(x => pmmNoteItem(p, x, true)).join('') || '<div class="ssot-dim pmd-none">還沒有備註</div>'
  }${box}</section>`;
}

PMV.overview = function (p) {
  if (!p) return '';
  const sub = pmSub('overview');
  // 剛建立的專案：「開始設定」清單（P-21）照舊，右側仍有檢查器。
  // 第 26c 輪：設定清單（用範本初始化、啟用專案硬碟…）只給帶領人與負責人；其他人看一般總覽，不畫按了只會被擋的引導卡。
  const main = sub === 'flow' ? pmdFlowView(p) : pmIsFresh(p) && pmCanEditProject(p) ? pmBrief(p) + pmSetup(p) : pmdOverviewMain(p);
  return pmdSplit(main, pmdOvSide(p), 'pmd-ov');
};

/* ================================================================== */
/* P-08 工作項檢查器                                                   */
/* ================================================================== */

/** 子任務：舊資料是純字串；勾完成的存成 { t, done:true }，沒勾的維持字串。 */
function pmdSubs(i) {
  return (Array.isArray(i.sub) ? i.sub : []).map(s => (typeof s === 'string' ? { t: s, done: false } : { t: String((s && s.t) || ''), done: !!(s && s.done) }));
}
const pmdSubPack = list => list.map(s => (s.done ? { t: s.t, done: true } : s.t));
/** 其他模組開的舊抽屜還是讀字串：畫的時候換成「名稱（已完成）」，畫完放回去。 */
{
  const baseDrawer = DRAWERS.issue;
  DRAWERS.issue = id => {
    const i = ISS(id);
    if (!i || !Array.isArray(i.sub) || i.sub.every(s => typeof s === 'string')) return baseDrawer(id);
    const keep = i.sub;
    i.sub = pmdSubs(i).map(s => s.t + (s.done ? '（已完成）' : ''));
    try {
      return baseDrawer(id);
    } finally {
      i.sub = keep;
    }
  };
}

/** 就地改任務：一筆 commit，與伺服器 applyIssue 同一條權限。 */
function pmdSetIssue(i, patch, what) {
  if (!i || !pmCanWriteIssue(i)) return deny();
  const keys = Object.keys(patch).filter(k => JSON.stringify(i[k] === undefined ? '' : i[k]) !== JSON.stringify(patch[k] === undefined ? '' : patch[k]));
  if (!keys.length) return;
  const before = {};
  keys.forEach(k => (before[k] = i[k] === undefined ? undefined : JSON.parse(JSON.stringify(i[k]))));
  commit(
    'update',
    '任務',
    i.t,
    () => {
      keys.forEach(k => (i[k] = patch[k]));
      return [what || '已更新'];
    },
    () => keys.forEach(k => (i[k] = before[k]))
  );
}

function pmdIssueBar(i) {
  const bar = (tone, text, acts) => `<div class="pmd-bar ${tone}" data-pmd-bar="${tone}"><div class="pmd-bar-t">${text}</div>${acts && acts.length ? `<div class="pmd-bar-a">${acts.join('')}</div>` : ''}</div>`;
  const due = i.due ? ' · ' + pmdMd(i.due) + ' 到期' : '';
  if (pmIsReview(i)) {
    const r = i.reviewResult || 'PENDING';
    const reviewer = i.reviewer === DB.me || isOwner();
    const mine = i.owner === DB.me || isOwner();
    if (r === 'IN_REVIEW')
      return bar(
        'warn',
        `等 <b>${esc(pmWho(i.reviewer))}</b> 審核${esc(due)}`,
        reviewer
          ? [pmdBtn(svg('check', 12) + ' 通過', () => pmReview(i.id, 'pass'), 'btn sm pri', 'data-pmd-pass'), pmdBtn('退回（寫原因）', () => pmReview(i.id, 'reject'), 'btn sm', 'data-pmd-reject')]
          : ['<span class="ssot-dim">只有審核人能決定</span>']
      );
    if (r === 'CHANGES_REQUESTED')
      return bar('danger', `已退回：${esc(i.reviewNote || '未填原因')}`, mine ? [pmdBtn(svg('send', 12) + ' 重新送審', () => pmReview(i.id, 'submit'), 'btn sm pri', 'data-pmd-submit')] : []);
    if (r === 'PASSED') return bar('ok', `<b>${esc(pmWho(i.reviewer))}</b> 已通過${i.reviewedAt ? ' · ' + esc(pmDay(i.reviewedAt)) : ''}`, []);
    return bar(
      'muted',
      i.reviewer ? `做完送給 <b>${esc(pmWho(i.reviewer))}</b> 審核${esc(due)}` : '還沒指定審核人',
      mine && i.reviewer ? [pmdBtn(svg('send', 12) + ' 送審', () => pmReview(i.id, 'submit'), 'btn sm pri', 'data-pmd-submit')] : []
    );
  }
  const can = progressable(i) || pmCanWriteIssue(i);
  if (i.st === 'Done')
    return bar('ok', `已完成${i.done ? ' · ' + esc(i.done) : ''}`, can ? [pmdBtn('改回', el => pmStatusOpen(el, 'task', i.id), 'btn sm', 'data-pmd-reopen')] : []);
  const acts = can
    ? [
        pmdBtn(
          svg('check', 12) + ' 標為完成',
          () => {
            pmStatusApply('task', i.id, 'Done', '');
            if (!i.ev) toast('這件沒有附證據：完成後記得補上');
          },
          'btn sm pri',
          'data-pmd-done'
        ),
        i.st === 'Todo' ? pmdBtn('開始做', () => pmStatusApply('task', i.id, 'Doing', ''), 'btn sm', 'data-pmd-start') : ''
      ]
    : [];
  return bar('pri', (i.st === 'Todo' ? '還沒開始' : PM_TASK_ST[i.st] || '進行中') + esc(due), acts);
}

function pmdObjectiveOpts(p) {
  const ms = pmMilestones(p.id);
  return (DB.objectives || []).filter(o => ms.some(m => m.id === o.milestoneId)).map(o => [o.id, ((MS(o.milestoneId) || {}).title || '') + ' › ' + o.title]);
}

function pmdIssueAttrs(p, i, x, can) {
  const review = pmIsReview(i);
  const s = sle(i.size);
  const stat = `同尺寸 n=${s.n} · P50 ${s.p50 != null ? s.p50 + ' 天' : '—'} · P85 ${s.p85 != null ? s.p85 + ' 天' : '—'}`;
  const sel = (key, opts, value, label) =>
    `<select class="om-in pmd-in" data-pmd-f="${key}" aria-label="${esc(label)}" ${bind('change', (event, element) => pmdSetIssue(i, { [key]: key === 'pri' ? Number(element.value) : element.value }, label + ' 已更新'))}>${opts
      .map(([v, l]) => `<option value="${esc(v)}" ${String(value || '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`)
      .join('')}</select>`;
  const txt = (key, label, ph) =>
    `<input type="text" class="om-in pmd-in" data-pmd-f="${key}" maxlength="300" aria-label="${esc(label)}" value="${esc(i[key] || '')}" placeholder="${esc(ph || '')}" ${bind('keydown', (event, element) => {
      if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        element.blur();
      }
    })} ${bind('change', (event, element) => pmdSetIssue(i, { [key]: element.value.trim() }, label + ' 已更新'))}>`;
  const ms = i.msId ? MS(i.msId) : null;
  const risk = i.st !== 'Done' && i.started ? agingRisk(i) : '';
  const age =
    i.st === 'Done'
      ? `${cycleOf(i) == null ? '—' : cycleOf(i) + ' 天（Cycle Time）'}`
      : i.started
        ? `<span class="ssot-st ${risk === 'crit' ? 'danger' : risk === 'warn' ? 'warn' : 'ok'}">${ageOf(i)} 天 · ${risk === 'crit' ? '已超過 P85' : risk === 'warn' ? '已超過 P50' : '未超過 P85'}</span>`
        : '<span class="ssot-dim">還沒開始</span>';
  const kind = can
    ? `<span class="ssot-seg" data-pmd-kind>${[['TODO', 'TODO'], ['REVIEW', '審核']]
        .map(
          ([k, nm]) => `<button type="button" class="${(review ? 'REVIEW' : 'TODO') === k ? 'on' : ''}" aria-pressed="${(review ? 'REVIEW' : 'TODO') === k}" ${bind('click', () => {
            if ((review ? 'REVIEW' : 'TODO') === k) return;
            if (k === 'REVIEW') {
              if (!i.reviewer) return toast('先在「審核人」選一個人，再改成審核任務');
              return pmdSetIssue(i, { kind: 'REVIEW', reviewResult: 'PENDING' }, '改成審核任務');
            }
            pmdSetIssue(i, { kind: 'TODO', reviewer: '', reviewResult: '', reviewNote: '', reviewedAt: 0, st: i.st === 'Review' ? 'Doing' : i.st }, '改成 TODO');
          })}>${nm}</button>`
        )
        .join('')}</span>`
    : esc(review ? '審核任務' : 'TODO');
  const cf = i.cf && typeof i.cf === 'object' ? i.cf : {};
  const cfRows = Object.keys(cf)
    .map(
      k => `<div class="pmd-cf" data-pmd-cf="${esc(k)}"><span class="pmd-cf-k">${esc(k)}</span>${
        can
          ? `<input type="text" class="om-in pmd-in" maxlength="200" aria-label="${esc(k)}" value="${esc(cf[k])}" ${bind('change', (event, element) => pmdSetIssue(i, { cf: { ...cf, [k]: element.value } }, '自訂欄位 ' + k + ' 已更新'))}>${pmdBtn(
              svg('x', 11),
              () => {
                const next = { ...cf };
                delete next[k];
                pmdSetIssue(i, { cf: next }, '刪除自訂欄位 ' + k);
              },
              'pmd-x',
              `aria-label="刪除欄位 ${esc(k)}"`
            )}`
          : `<span>${esc(cf[k])}</span>`
      }</div>`
    )
    .join('');
  const cfAdd = can
    ? `<div class="pmd-cf pmd-cf-add"><input type="text" class="om-in pmd-in" data-pmd-cfk="${esc(i.id)}" maxlength="40" aria-label="新欄位名稱" placeholder="欄位名稱"><input type="text" class="om-in pmd-in" data-pmd-cfv="${esc(i.id)}" maxlength="200" aria-label="新欄位的值" placeholder="值" ${bind('keydown', (event, element) => {
        if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        pmdCfAdd(i, element);
      })}>${pmdBtn(svg('plus', 12) + ' 欄位', el => pmdCfAdd(i, el), 'pmd-link', 'data-pmd-cf-add')}</div>`
    : '';
  const src = x ? pmdBtn(pmmSrc(x) + `<span class="pmd-src-t">${esc(ms ? ms.title : x.srcText || '')}</span>`, () => pmdGoPlan('tk:' + i.id), 'pmd-src', `title="${esc('到計劃看這一件：' + (x.srcText || ''))}" data-pmd-src`) : '';
  const objOpts = pmdObjectiveOpts(p);
  return `<dl class="ssot-kv pmd-kv">
    ${pmdKv('專案', pmdBtn(esc(p.t), () => peek('project', i.p), 'pmd-link'))}
    ${pmdKv('來源', src)}
    ${pmdKv('負責人', `${pmOwnerBtn(i)} <span>${esc(i.owner ? person(i.owner) : '未指派')}</span>`)}
    ${pmdKv('種類', kind)}
    ${pmdKv('審核人', can ? sel('reviewer', [['', review ? '（請選一個人）' : '（TODO 不需要）'], ...Object.keys(DB.people).map(k => [k, person(k)])], i.reviewer, '審核人') : esc(i.reviewer ? person(i.reviewer) : '—'))}
    ${pmdKv('狀態', x ? pmmStatusCell(x, 'pmdIs') : pmTaskChip(i))}
    ${pmdKv('期限', can ? `<input type="date" class="om-in pmd-in" data-pmd-f="due" aria-label="期限" value="${esc(i.due || '')}" ${bind('change', (event, element) => pmdSetIssue(i, { due: element.value }, element.value ? '期限 → ' + element.value : '清掉期限'))}>` : esc(i.due || '—'))}
    ${pmdKv('優先級', can ? sel('pri', [1, 2, 3, 4].map(n => [n, n + ' ' + PRI[n][0]]), i.pri || 3, '優先級') : priFlag(i.pri))}
    ${pmdKv('里程碑', can ? sel('msId', [['', '（不掛里程碑）'], ...pmMilestones(p.id).map(m => [m.id, m.title])], i.msId, '里程碑') : esc(ms ? ms.title : '—'))}
    ${pmdKv('對齊目標', can && objOpts.length ? sel('objectiveId', [['', '（沒有目標）'], ...objOpts], i.objectiveId, '對齊目標') : esc((objOpts.find(o => o[0] === i.objectiveId) || [, '—'])[1]))}
    ${pmdKv(
      'Size',
      can
        ? `<span class="ssot-seg" data-pmd-size title="${esc(stat)}">${['S', 'M', 'L']
            .map(z => `<button type="button" class="${i.size === z ? 'on' : ''}" aria-pressed="${i.size === z}" ${bind('click', () => pmdSetIssue(i, { size: z }, 'Size → ' + z))}>${z}</button>`)
            .join('')}</span><span class="ssot-dim pmd-stat">${esc(s.n >= 30 ? 'P50 ' + s.p50 + ' 天' : '樣本不足')}</span>`
        : sizeChip(i.size),
      `title="${esc(stat)}"`
    )}
    ${pmdKv('開始 / 完成', esc((i.started || '—') + ' / ' + (i.done || '—')))}
    ${pmdKv('Age', age, `title="${esc(stat)}" data-pmd-age`)}
    ${pmdKv('完成的樣子', can ? `<textarea class="om-in pmd-in" rows="2" maxlength="500" data-pmd-f="exp" aria-label="完成的樣子" placeholder="另一個人看到什麼，算完成" ${bind('change', (event, element) => pmdSetIssue(i, { exp: element.value.trim() }, '完成的樣子 已更新'))}>${esc(i.exp || '')}</textarea>` : esc(i.exp || '—'))}
    ${pmdKv('Blocker', can ? txt('blocker', 'Blocker', '沒有') : esc(i.blocker || '沒有'))}
    ${pmdKv(
      '證據',
      (can
        ? `<input type="number" min="0" max="999" class="om-in pmd-in pmd-num-in" data-pmd-f="ev" aria-label="證據數" value="${Number(i.ev) || 0}" ${bind('change', (event, element) => pmdSetIssue(i, { ev: Math.max(0, Math.trunc(Number(element.value) || 0)) }, '證據數已更新'))}> 項`
        : esc((Number(i.ev) || 0) + ' 項')) + (Number(i.ev) ? '' : ' <span class="pmd-warn-t">完成前要附</span>'),
      'data-pmd-ev'
    )}
  </dl>
  <div class="pmd-cfs" data-pmd-cfs><div class="pmd-sec-h"><b>自訂欄位</b></div>${cfRows || (can ? '' : '<div class="ssot-dim pmd-none">沒有自訂欄位</div>')}${cfAdd}</div>`;
}

function pmdCfAdd(i, el) {
  const box = el.closest('.pmd-cf-add');
  const k = box && box.querySelector('[data-pmd-cfk]');
  const v = box && box.querySelector('[data-pmd-cfv]');
  const key = k ? k.value.trim() : '';
  if (!key) return toast('先寫欄位名稱');
  pmdSetIssue(i, { cf: { ...(i.cf || {}), [key]: v ? v.value : '' } }, '新增自訂欄位 ' + key);
}

function pmdIssueSubs(i, can) {
  const list = pmdSubs(i);
  const rows = list
    .map(
      (s, n) => `<div class="pmd-sub${s.done ? ' done' : ''}" data-pmd-sub="${n}"><input type="checkbox" class="ssot-pick" aria-label="${esc((s.done ? '改回未完成：' : '標為完成：') + s.t)}" ${s.done ? 'checked' : ''} ${can ? '' : 'disabled'} ${bind('click', event => {
        event.preventDefault();
        if (!can) return deny();
        const next = pmdSubs(i);
        next[n].done = !next[n].done;
        pmdSetIssue(i, { sub: pmdSubPack(next) }, next[n].done ? '子任務完成' : '子任務改回未完成');
      })}><span class="pmd-sub-t">${esc(s.t)}</span>${
        can
          ? pmdBtn(
              svg('x', 11),
              () => {
                const next = pmdSubs(i);
                next.splice(n, 1);
                pmdSetIssue(i, { sub: pmdSubPack(next) }, '刪除子任務');
              },
              'pmd-x',
              `aria-label="刪除子任務 ${esc(s.t)}"`
            )
          : ''
      }</div>`
    )
    .join('');
  const add = can
    ? `<div class="pm-quick">${svg('plus', 12)}<input type="text" data-pmd-sub-in="${esc(i.id)}" maxlength="200" aria-label="新增子任務" placeholder="新增子任務，Enter 建立" ${bind('keydown', (event, element) => {
        if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        const t = element.value.trim();
        if (!t) return;
        runtime._afterRender = () => {
          const again = root.querySelector('[data-pmd-sub-in]');
          if (again) again.focus();
        };
        pmdSetIssue(i, { sub: [...pmdSubPack(pmdSubs(i)), t] }, '新增子任務');
      })}></div>`
    : '';
  const done = list.filter(s => s.done).length;
  return `<div class="pmd-subs" data-pmd-subs><div class="pmd-sec-h"><b>子任務</b><span>${list.length ? done + ' / ' + list.length + ' 完成' : ''}</span></div>${rows || '<div class="ssot-dim pmd-none">還沒有子任務。子任務不獨立計入 WIP。</div>'}${add}</div>`;
}

function pmdIssueRels(i, can) {
  const rows = (i.rel || [])
    .map((r, n) => {
      const ty = RELTY[r.ty] || RELTY.link;
      const o = r.ty === 'doc' ? null : ISS(r.id);
      const tip = o ? (PM_TASK_ST[o.st] || o.st) + (o.owner ? ' · ' + person(o.owner) : '') + (o.due ? ' · ' + o.due : '') : r.ty === 'doc' ? '文件' : '找不到這一件';
      return `<div class="rel pmd-rel" data-pmd-rel="${n}"><span class="ty ${ty[0]}">${esc(ty[1])}</span>${pmdBtn(
        esc(r.t || r.id),
        () => {
          if (r.ty === 'doc') {
            S.doc = r.id;
            nav('commit', 0);
          } else peek('issue', r.id);
        },
        'tt pmd-rel-t',
        `title="${esc(tip)}"`
      )}${can ? pmdBtn(svg('x', 11), () => delRel(i.id, n), 'pmd-x', `aria-label="刪除關聯 ${esc(r.t || '')}"`) : ''}</div>`;
    })
    .join('');
  return `<div class="pmd-rels" data-pmd-rels><div class="pmd-sec-h"><b>關聯</b><span class="pmd-sp"></span>${can ? pmdBtn(svg('plus', 12) + ' 關聯', () => formRel(i.id), 'pmd-link', 'data-pmd-rel-add') : ''}</div>${
    rows || '<div class="ssot-dim pmd-none">還沒有關聯。擋住了／等待中會在對方那一件自動加上反向；刪除時一起刪。</div>'
  }<div class="pmd-sec-h"><b>反向連結</b></div>${blHtml('issue', i.id)}</div>`;
}

function pmdIssueActivity(i) {
  const log = pmStatusLog(i.p, i.id).slice(0, 12);
  return `<div class="pmd-act-log" data-pmd-log>${log.length ? `<div class="pm-syslog">${log.map(pmStatusLine).join('')}</div>` : ''}<div class="ssot-dim pmd-none">${esc((i.created || '') + ' 建立')}</div></div>${ssotNotes({ parent: i.id })}`;
}

function pmdIssueInsp(p, i, x) {
  const can = pmCanWriteIssue(i);
  const subs = pmdSubs(i);
  const rels = (i.rel || []).length;
  const tab = ['attr', 'sub', 'rel', 'act'].includes(S.pmd.itab) ? S.pmd.itab : 'attr';
  const tabs = `<span class="ssot-seg pmd-itabs" role="tablist" aria-label="任務檢查器">${[
    ['attr', '屬性'],
    ['sub', '子任務' + (subs.length ? ' ' + subs.length : '')],
    ['rel', '關聯' + (rels ? ' ' + rels : '')],
    ['act', '活動']
  ]
    .map(
      ([k, nm]) => `<button type="button" role="tab" data-pmd-itab="${k}" class="${tab === k ? 'on' : ''}" aria-selected="${tab === k}" ${bind('click', () => {
        S.pmd.itab = k;
        render();
      })}>${esc(nm)}</button>`
    )
    .join('')}</span>`;
  const title = can
    ? `<input type="text" class="pmd-title-in" maxlength="200" aria-label="任務名稱" value="${esc(i.t)}" ${bind('keydown', (event, element) => {
        if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          element.blur();
        }
      })} ${bind('change', (event, element) => {
        const t = element.value.trim();
        if (!t) {
          element.value = i.t;
          return toast('任務名稱不能空白');
        }
        pmdSetIssue(i, { t }, '改名');
      })}>`
    : `<h4>${esc(i.t)}</h4>`;
  const body = tab === 'sub' ? pmdIssueSubs(i, can) : tab === 'rel' ? pmdIssueRels(i, can) : tab === 'act' ? pmdIssueActivity(i) : pmdIssueAttrs(p, i, x, can);
  return `<div class="pmd-issue" data-pmd-issue="${esc(i.id)}">${tabs}
    <div class="pmd-ih">${title}<span class="ssot-chip ${pmIsReview(i) ? 'info' : 'muted'}">${pmIsReview(i) ? '審核任務' : 'TODO'}</span></div>
    ${pmdIssueBar(i)}
    ${body}
    <div class="pmd-ifoot">${pmdCanDelIssue(i) ? pmdBtn('刪除這個任務', () => delIssue(i.id), 'pmd-del', 'data-pmd-del') : ''}<span class="ssot-dim">${can ? '所有欄位就地改，自動保存' : '你只能看與留言；由負責人、審核人或專案負責人修改'}</span></div>
  </div>`;
}

const pmdBaseTaskInsp = pmmTaskInsp;
pmmTaskInsp = function (p, x) {
  return x && x.issue && ISS(x.issue.id) ? pmdIssueInsp(p, x.issue, x) : pmdBaseTaskInsp(p, x);
};

/** P-10：「尚未掛到目標的工作（補掛目標）」改成任務表的篩選。 */
PM_TK_F.splice(3, 0, ['noobj', '沒有目標', x => !x.done && !!x.issue && !x.issue.objectiveId]);

/* ================================================================== */
/* P-09 計劃：樹狀表                                                   */
/* ================================================================== */

function pmdGoPlan(sel) {
  S.pmd.pl.sel = sel;
  S.pmd.itab = 'attr';
  pmJump('plan', 'tree', (PM_TABS[S.tab] || PM_TABS[0])[1]);
}

/** 一列的進度：里程碑達成比例；期＝底下所有里程碑。沒有里程碑回 null（畫「—」）。 */
function pmdPct(list) {
  if (!list.length) return null;
  return Math.round((list.filter(m => m.state === 'done').length / list.length) * 100);
}
function pmdBar(pct) {
  if (pct == null) return '<span class="ssot-dim">—</span>';
  return `<span class="pmd-prog" title="${pct}%"><i style="width:${pct}%"></i></span><em class="pmd-pct">${pct}%</em>`;
}

/** 里程碑狀態籤：未達成 → 先開確認；已達成 → 改回要寫理由（狀態小視窗）。 */
function pmdMsChip(m, where) {
  const done = m.state === 'done';
  return `<button type="button" class="pm-stc ${done ? 'good' : ''} pmd-msc" data-pmd-msc="${esc(m.id)}" aria-haspopup="dialog" title="${done ? '改回未達成（要寫理由）' : '標為已達成'}" ${bind('click', (event, element) => {
    event.stopPropagation();
    if (done) return pmStatusOpen(element, 'milestone', m.id);
    pmdMsAsk(m, where);
  })}><span>${done ? '已達成' : '未達成'}</span>${svg('chevronRight', 10)}</button>`;
}

const pmdCanMarkMs = m => !!m && (isOwner() || pmIsMember(P(m.projectId)));
/** 交付夾、提醒：可以整理的人（推導的里程碑也可以改這兩欄）。只能檢視的成員不行。 */
const pmdCanTidyMs = m => !!m && (isOwner() || polishJoins(m.projectId));
// 第 42 輪安全複驗：只能檢視的成員不能改里程碑內容（伺服器 applyMilestone 同一條）；標達成另由 pmdCanMarkMs 決定
const pmdCanEditMs = m => !!m && !m.derivedFrom && (isOwner() || (polishJoins(m.projectId) && (!m.author || editable(m) || pmCanEditProject(P(m.projectId)))));
// 里程碑狀態：推導的也能標（伺服器 guardDerived 只擋名稱、日期、階段），參與這個專案的人都能按。
PM_ST.milestone.guard = m => pmdCanMarkMs(m) || (toast('只有參與這個專案的人可以標記里程碑'), false);

function pmdMsAsk(m, where) {
  if (!pmdCanMarkMs(m)) return toast('只有參與這個專案的人可以標記里程碑');
  S.pmd.ms.confirm = m.id;
  if (where === 'plan') S.pmd.pl.sel = 'ms:' + m.id;
  else S.pmd.ms.sel = m.id;
  runtime._afterRender = () => {
    const ok = root.querySelector('[data-pmd-ms-ok]');
    if (ok) ok.focus();
  };
  render();
}

function pmdTreeRow(key, level, cls, cells, attrs) {
  const on = S.pmd.pl.sel === key;
  return `<tr class="pmd-tr ${cls}${on ? ' on' : ''}" data-pmd-row="${esc(key)}" aria-level="${level + 1}" aria-selected="${on}" ${attrs || ''} ${pmdOnRow(() => {
    S.pmd.pl.sel = key;
    S.pmd.itab = 'attr';
    render();
  })}><td class="pmd-tn" style="padding-left:${10 + level * 22}px">${cells[0]}</td><td class="pmd-ts">${cells[1]}</td><td class="pmd-td">${cells[2]}</td><td class="pmd-tp">${cells[3]}</td></tr>`;
}
function pmdFold(key, open) {
  return `<button type="button" class="pm-pl-fold pmd-fold ${open ? 'open' : ''}" aria-expanded="${open}" aria-label="${open ? '收合' : '展開'}" ${bind('click', event => {
    event.stopPropagation();
    pmFoldToggle(key);
  })}>${svg('chevronRight', 12)}</button>`;
}

/** 列下快速新增任務：TODO｜審核，Enter 建立。審核任務沒有審核人時開表單補。 */
function pmdQuickTask(p, msId) {
  const kind = S.pmd.qk === 'REVIEW' ? 'REVIEW' : 'TODO';
  return `<tr class="pmd-tr pmd-q"><td colspan="4" style="padding-left:${10 + 3 * 22}px"><div class="pm-quick pmd-quick">${svg('plus', 12)}<input type="text" data-pmd-q="task:${esc(msId)}" maxlength="200" aria-label="新增任務" placeholder="新增任務，Enter 建立" ${bind('keydown', (event, element) => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    const t = element.value.trim();
    if (!t) return;
    if (!pmCanLinkTo(p) && !isOwner()) return polishRefuse(POLISH_JOIN_ONLY);
    runtime._afterRender = () => {
      const again = root.querySelector(`[data-pmd-q="task:${CSS.escape(msId)}"]`);
      if (again) again.focus();
    };
    if (kind === 'REVIEW') {
      const reviewer = p.owner && p.owner !== DB.me ? p.owner : '';
      if (!reviewer) return formPmTask(null, { kind: 'REVIEW', msId, t });
      return commit('create', '審核任務', t, () => {
        DB.issues.unshift({
          id: nid('ISS'), t, p: p.id, owner: DB.me, size: 'M', pri: 3, st: 'Todo', created: TODAY, started: '', done: '',
          blocker: '', exp: '', ev: 0, rel: [], cf: {}, sub: [], due: '', kind: 'REVIEW', msId, reviewer,
          reviewResult: 'PENDING', reviewNote: '', reviewedAt: 0
        });
        return [`審核人 <b>${esc(person(reviewer))}</b>`];
      });
    }
    commit('create', 'TODO', t, () => {
      DB.issues.unshift({
        id: nid('ISS'), t, p: p.id, owner: DB.me, size: 'M', pri: 3, st: 'Todo', created: TODAY, started: '', done: '',
        blocker: '', exp: '', ev: 0, rel: [], cf: {}, sub: [], due: '', kind: 'TODO', msId, reviewer: '',
        reviewResult: '', reviewNote: '', reviewedAt: 0
      });
      return [`專案工作數 → <b>${pmTasks(p.id).length}</b>`];
    });
  })}><span class="ssot-seg pmd-qk">${[['TODO', 'TODO'], ['REVIEW', '審核']]
    .map(([k, nm]) => `<button type="button" class="${kind === k ? 'on' : ''}" aria-pressed="${kind === k}" ${bind('click', () => ((S.pmd.qk = k), render()))}>${nm}</button>`)
    .join('')}</span></div></td></tr>`;
}
function pmdQuickMs(ph) {
  if (ph && !isOwner() && !polishJoins(ph.projectId)) return '';
  return `<tr class="pmd-tr pmd-q"><td colspan="4" style="padding-left:${10 + 2 * 22}px">${pmQuickInput('ms', ph ? ph.id : '', '新增里程碑，Enter 建立')}</td></tr>`;
}

function pmdTaskRow(t, level) {
  const done = t.st === 'Done';
  const late = !done && t.due && t.due < TODAY;
  const lead = pmIsReview(t)
    ? `<span class="pm-pl-kind" title="審核任務">${svg('checkCircle', 13)}</span>`
    : `<input type="checkbox" class="ssot-pick" aria-label="${esc((done ? '改回：' : '標為完成：') + t.t)}" ${done ? 'checked' : ''} ${bind('click', (event, element) => {
        event.preventDefault();
        event.stopPropagation();
        pmTaskToggle(t.id, element);
      })}>`;
  return pmdTreeRow(
    'tk:' + t.id,
    level,
    'pmd-tk' + (done ? ' done' : ''),
    [`${lead}<span class="pmd-tt">${esc(t.t)}</span>`, pmTaskChip(t), `<span class="${late ? 'pmd-late' : ''}">${esc(pmdMd(t.due) || '—')}</span>`, `<span class="ssot-who">${av(t.owner)}${esc(t.owner ? person(t.owner) : '未指派')}</span>`]
  );
}

function pmdMsRow(p, m, level, quick) {
  const tasks = pmTasksOf(m.id);
  const done = tasks.filter(t => t.st === 'Done').length;
  const key = 'ms:' + m.id;
  const open = S.pmFold[key] !== true;
  const late = m.state !== 'done' && m.dueOn && m.dueOn < TODAY;
  const drag = pmdCanEditMs(m)
    ? `draggable="true" ${bind('dragstart', event => {
        if (event.dataTransfer) {
          event.dataTransfer.setData('text/plain', 'ms:' + m.id);
          event.dataTransfer.effectAllowed = 'move';
        }
      })}`
    : '';
  let out = pmdTreeRow(
    key,
    level,
    'pmd-msr',
    [
      `${tasks.length ? pmdFold(key, open) : '<span class="pmd-fold-sp"></span>'}<span class="pmd-dia ${m.state === 'done' ? 'done' : ''}">${svg('diamond', 11)}</span><span class="pmd-tt">${esc(m.title)}</span>${m.derivedFrom ? `<span class="pmd-lock" title="${esc('由 ' + m.derivedFrom + ' 推導，不能改也不能刪')}">${svg('lock', 11)}</span>` : ''}`,
      pmdMsChip(m, 'plan'),
      m.dueOn ? `<span class="${late ? 'pmd-late' : ''}">${esc(pmdMd(m.dueOn))}</span>` : '<span class="pmd-late">待補</span>',
      `<span class="ssot-dim">${done}/${tasks.length} 任務</span>`
    ],
    drag
  );
  if (open) out += tasks.map(t => pmdTaskRow(t, level + 1)).join('');
  if (quick && pmCanLinkTo(p)) out += pmdQuickTask(p, m.id);
  return out;
}

function pmdStageRow(p, ph, level, sel) {
  const key = 'ph:' + ph.id;
  const ms = pmMsOf(ph.id);
  const open = S.pmFold[key] !== true;
  const drop = `${bind('dragover', event => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  })} ${bind('drop', event => {
    event.preventDefault();
    const v = event.dataTransfer ? event.dataTransfer.getData('text/plain') : '';
    if (v.startsWith('ms:')) pmdSetMs(MS(v.slice(3)), { phaseId: ph.id }, '移到 ' + ph.label);
  })}`;
  let out = pmdTreeRow(
    key,
    level,
    'pmd-ph pm-pl-stage-h',
    [
      `${ms.length ? pmdFold(key, open) : '<span class="pmd-fold-sp"></span>'}<span class="pmd-tt">${esc(ph.label)}</span>`,
      pmStatusChip('stage', ph.id),
      esc([pmdMd(ph.startOn), pmdMd(ph.endOn)].filter(Boolean).join(' → ') || '—'),
      pmdBar(pmdPct(ms))
    ],
    drop
  );
  if (open)
    ms.forEach(m => {
      const quick = sel === key || sel === 'ms:' + m.id || (sel.startsWith('tk:') && (ISS(sel.slice(3)) || {}).msId === m.id);
      out += pmdMsRow(p, m, level + 1, quick);
    });
  if (sel === key) out += pmdQuickMs(ph);
  return out;
}

function pmdCycleRows(p, c, sel) {
  const key = 'cyc:' + c.id;
  const open = S.pmFold[key] !== true;
  const stages = pmStages(c.id);
  const ms = stages.flatMap(ph => pmMsOf(ph.id));
  let out = pmdTreeRow('cy:' + c.id, 0, 'pmd-cy pm-pl-cycle-h', [
    `${pmdFold(key, open)}<b class="pmd-tt">${esc(pmCycleName(c) + (c.title ? '｜' + c.title : ''))}</b>${/* 26h：新增階段只給可以整理的人（伺服器 applyPhase 同一條） */ pmCanLinkTo(p) ? pmdBtn(svg('plus', 11) + ' 階段', () => formPmStage(null, c.id), 'pmd-link pmd-add-stage', 'data-pmd-add-stage') : ''}`,
    pmStatusChip('cycle', c.id),
    esc([pmdMd(c.startOn), pmdMd(c.endOn)].filter(Boolean).join(' → ') || '—'),
    pmdBar(pmdPct(ms))
  ]);
  if (open) out += stages.map(ph => pmdStageRow(p, ph, 1, sel)).join('') || `<tr class="pmd-tr"><td colspan="4" class="ssot-dim" style="padding-left:32px">這一期還沒有階段</td></tr>`;
  return out;
}

function pmdDefaultPlanSel(p) {
  const cur = pmCurrentStage(p.id);
  return cur ? 'ph:' + cur.stage.id : '';
}
function pmdPlanSel(p) {
  const sel = S.pmd.pl.sel || '';
  const [k, id] = [sel.slice(0, 3), sel.slice(3)];
  const ok =
    (k === 'cy:' && pmCycle(id) && pmCycle(id).projectId === p.id) ||
    (k === 'ph:' && pmPhase(id) && pmPhase(id).projectId === p.id) ||
    (k === 'ms:' && MS(id) && MS(id).projectId === p.id) ||
    (k === 'tk:' && ISS(id) && ISS(id).p === p.id);
  if (ok) return sel;
  S.pmd.pl.sel = pmdDefaultPlanSel(p);
  return S.pmd.pl.sel;
}

function pmdPlanHead(p, cap) {
  const cycles = pmCycles(p.id);
  // 安全線 H2 畫面複驗：期與範本初始化只有負責人與專案帶領人（伺服器 applyPhaseCycle 同一條），其他人不給入口
  const lead = pmCanEditProject(p);
  return `<div class="om-head"><div><div class="ssot-cap">${esc(cap)}</div><h3 class="om-title">計劃</h3></div><div class="pm-tk-acts">${
    cycles.length || !lead ? '' : pmdBtn(svg('layers', 13) + ' 用範本初始化', () => pmInitForm(), 'btn', 'data-pmd-init')
  }${lead ? pmdBtn(svg('plus', 13) + ' 新增一期', () => formPmCycle(), 'btn pri', 'data-pmd-new-cycle') : ''}</div></div>`;
}

function pmdPlanTree(p) {
  const sel = pmdPlanSel(p);
  const cycles = pmCycles(p.id);
  const ms = pmMilestones(p.id);
  const stageIds = new Set(DB.phases.filter(ph => ph.projectId === p.id).map(ph => ph.id));
  const looseStages = DB.phases.filter(ph => ph.projectId === p.id && !ph.cycleId);
  const looseMs = ms.filter(m => !m.phaseId || !stageIds.has(m.phaseId));
  const msIds = new Set(ms.map(m => m.id));
  const looseTasks = pmTasks(p.id).filter(t => !t.msId || !msIds.has(t.msId));
  const group = (key, label, n, more) => {
    const open = S.pmFold[key] === true;
    return `<tr class="pmd-tr pmd-grp" data-pmd-grp="${esc(key)}"><td colspan="3">${pmdFold(key, open)}<span>${esc(label)} · ${n}</span></td><td>${more || ''}</td></tr>`;
  };
  let body = cycles.map(c => pmdCycleRows(p, c, sel)).join('');
  if (looseStages.length) {
    body += group('grp:stage', '未分期的階段', looseStages.length);
    if (S.pmFold['grp:stage'] === true) body += looseStages.map(ph => pmdStageRow(p, ph, 1, sel)).join('');
  }
  if (looseMs.length) {
    body += group('grp:ms', '未分階段的里程碑', looseMs.length, '<span class="ssot-dim">拖進階段</span>');
    if (S.pmFold['grp:ms'] === true) body += looseMs.map(m => pmdMsRow(p, m, 1, sel === 'ms:' + m.id)).join('');
  }
  if (looseTasks.length) {
    body += group('grp:task', '未掛里程碑的任務', looseTasks.length, pmdBtn('在任務看全部', () => pmJump('tasks', null, '計劃'), 'pmd-link'));
    if (S.pmFold['grp:task'] === true) body += looseTasks.map(t => pmdTaskRow(t, 1)).join('');
  }
  const table = cycles.length || looseStages.length || looseMs.length || looseTasks.length
    ? `<div class="ssot-tbl-wrap"><table class="ssot-tbl pmd-tree" role="treegrid" aria-label="期、階段、里程碑與任務" data-pmd-tree><thead><tr><th>名稱</th><th style="width:118px">狀態</th><th style="width:130px">起訖 / 期限</th><th style="width:130px">進度</th></tr></thead><tbody>${body}</tbody></table></div>`
    : pmEmpty('還沒有分期。用範本可以一次建好第一期、五個階段與這類案子常見的里程碑。', pmCanEditProject(p) ? pmdBtn(svg('layers', 13) + ' 用範本初始化', () => pmInitForm(), 'btn pri') : '');
  return pmdPlanHead(p, '期 → 階段 → 里程碑 → 任務；狀態都可以點，列下直接打字新增') + table;
}

/* ---------- 右側：期／階段／里程碑／任務 ---------- */
function pmdSetPhase(ph, patch, what) {
  if (!ph) return;
  if (!polishJoins(ph.projectId)) return polishRefuse(POLISH_JOIN_ONLY);
  const next = { ...ph, ...patch };
  if (next.startOn && next.endOn && next.endOn < next.startOn) {
    render();
    return toast('結束日不能早於開始日');
  }
  const before = {};
  Object.keys(patch).forEach(k => (before[k] = ph[k]));
  commit('update', '階段', ph.label, () => {
    Object.assign(ph, patch);
    return [what || '期階梯已更新'];
  }, () => Object.assign(ph, before));
}
function pmdSetCycle(c, patch, what) {
  if (!c) return;
  if (!polishLeads(c.projectId)) return polishRefuse(POLISH_LEAD_ONLY);
  const next = { ...c, ...patch };
  if (next.startOn && next.endOn && next.endOn < next.startOn) {
    render();
    return toast('結束日不能早於開始日');
  }
  const before = {};
  Object.keys(patch).forEach(k => (before[k] = c[k]));
  commit('update', '期', pmCycleName(c), () => {
    Object.assign(c, patch);
    return [what || '期階梯已更新'];
  }, () => Object.assign(c, before));
}
function pmdSetMs(m, patch, what) {
  if (!m) return;
  const keys = Object.keys(patch).filter(k => String(m[k] == null ? '' : m[k]) !== String(patch[k] == null ? '' : patch[k]));
  if (!keys.length) return;
  // 推導的里程碑只能改交付夾與提醒（伺服器 guardDerived 同一條）。
  const free = keys.every(k => k === 'folderId' || k === 'remind');
  if (m.derivedFrom && !free) return toast(`這是由 <b>${esc(m.derivedFrom)}</b> 推導的里程碑，<b>不能改也不能刪</b>；只能標記達成、改交付夾與提醒`);
  if (!free && !pmdCanEditMs(m)) return deny();
  // 第 42 輪：交付夾與提醒也要可以整理的人（只能檢視的成員只能標達成；伺服器 applyMilestone 同一條）
  if (free && !pmdCanTidyMs(m)) return deny();
  const before = {};
  keys.forEach(k => (before[k] = m[k]));
  commit('update', '里程碑', m.title, () => {
    keys.forEach(k => (m[k] = patch[k]));
    return [what || (m.dueOn ? `日曆 <b>${m.dueOn}</b> 的位置已更新` : '日期待補，暫不進日曆')];
  }, () => keys.forEach(k => (m[k] = before[k])));
}

const PMD_PERM = '期的範圍、預算與狀態：只有專案負責人。階段、里程碑、任務：參與這個專案的人。';
/** 期與階段檢查器的權限說明：「檢視」成員照實際做得到的寫（26h）。 */
function pmdPerm(pid) {
  const p = P(pid);
  if (p && typeof pmIsViewOnly === 'function' && pmIsViewOnly(p))
    return '期的範圍與狀態：只有專案負責人。你在這個專案是「檢視」：看得到期、階段、里程碑與任務，可以把任務與里程碑標成完成、寫備註；不能新增或調整，也看不到預算。';
  return PMD_PERM;
}

function pmdDates(obj, can, onSet, labels) {
  if (!can) return esc([obj.startOn, obj.endOn].filter(Boolean).join(' → ') || '—');
  const one = (k, label) =>
    `<input type="date" class="om-in pmd-in pmd-date" data-pmd-f="${k}" aria-label="${esc(label)}" value="${esc(obj[k] || '')}" ${bind('change', (event, element) => {
      if (!element.value) {
        element.value = obj[k] || '';
        return toast(label + '不能空白');
      }
      onSet({ [k]: element.value });
    })}>`;
  return `<span class="pmd-dates">${one('startOn', (labels || '') + '開始')}<span>→</span>${one('endOn', (labels || '') + '結束')}</span>`;
}

function pmdStageInsp(p, ph) {
  const can = polishJoins(ph.projectId);
  const st = pmStageState(ph);
  const ms = pmMsOf(ph.id);
  const tasks = ms.flatMap(m => pmTasksOf(m.id));
  const reviewing = tasks.filter(t => pmIsReview(t) && t.reviewResult === 'IN_REVIEW').length;
  const cycles = pmCycles(p.id);
  const kindSel = can
    ? `<select class="om-in pmd-in" data-pmd-f="stageKind" aria-label="種類" ${bind('change', (event, element) => {
        const k = element.value;
        const patch = { stageKind: k, phase: PM_STAGE_PHASE[k] || 'execution' };
        if (Object.values(PM_STAGE).includes(ph.label)) patch.label = PM_STAGE[k] || ph.label;
        pmdSetPhase(ph, patch, '種類 → ' + (PM_STAGE[k] || k));
      })}>${Object.keys(PM_STAGE)
        .map(k => `<option value="${k}" ${ph.stageKind === k ? 'selected' : ''}>${esc(PM_STAGE[k])}</option>`)
        .join('')}</select>`
    : esc(PM_STAGE[ph.stageKind] || '自訂');
  const label = can
    ? `<input type="text" class="om-in pmd-in" data-pmd-f="label" maxlength="40" aria-label="顯示名稱" value="${esc(ph.label)}" ${bind('change', (event, element) => {
        const v = element.value.trim();
        if (!v) {
          element.value = ph.label;
          return toast('名稱不能空白');
        }
        pmdSetPhase(ph, { label: v }, '改名為 ' + v);
      })}>`
    : esc(ph.label);
  const cyc = can
    ? `<select class="om-in pmd-in" data-pmd-f="cycleId" aria-label="所屬期" ${bind('change', (event, element) => pmdSetPhase(ph, { cycleId: element.value, ordinal: pmStages(element.value).length + 1 }, '移到另一期'))}>${[['', '（未分期）'], ...cycles.map(c => [c.id, pmCycleName(c)])]
        .map(([v, l]) => `<option value="${esc(v)}" ${String(ph.cycleId || '') === v ? 'selected' : ''}>${esc(l)}</option>`)
        .join('')}</select>`
    : esc(ph.cycleId && pmCycle(ph.cycleId) ? pmCycleName(pmCycle(ph.cycleId)) : '未分期');
  return `<div class="pmd-stage" data-pmd-stage="${esc(ph.id)}"><h4>階段 · ${esc(ph.label)}</h4><dl class="ssot-kv pmd-kv">
    ${pmdKv('種類', kindSel)}
    ${pmdKv('顯示名稱', label)}
    ${pmdKv('所屬期', cyc)}
    ${pmdKv('起訖', pmdDates(ph, can, patch => pmdSetPhase(ph, patch, '起訖已更新')))}
    ${pmdKv('狀態', `${pmStatusChip('stage', ph.id)}<span class="ssot-chip muted">推導</span>`)}
    ${pmdKv('里程碑', esc(ms.filter(m => m.state === 'done').length + ' / ' + ms.length + ' 已達成'))}
    ${pmdKv('任務', esc(tasks.length + ' 件' + (reviewing ? '，' + reviewing + ' 件審核中' : '')))}
  </dl>
  <p class="pmd-rule">狀態由日期與里程碑推導：開始日已過＝進行中；結束日已過仍有未達成里程碑＝逾期；里程碑都達成且結束日已過＝已完成。</p>
  <div class="pm-tk-acts">${(st === 'now' || st === 'late') && polishJoins(ph.projectId) ? pmdBtn(svg('check', 12) + ' 完成這個階段', () => pmStageClose(ph.id), 'btn sm pri', 'data-pmd-stage-close') : ''}</div>
  ${can ? pmdBtn(typeof OP_LIVE !== 'undefined' && OP_LIVE ? '刪除階段（里程碑移到「執行」階段）' : '刪除階段（里程碑回到未分階段）', () => pmdStageDelete(ph), 'pmd-del', 'data-pmd-stage-del') : ''}
  <div class="pmd-perm"><b>權限</b><p>${esc(pmdPerm(ph.projectId))}${can || pmIsViewOnly(P(ph.projectId)) ? '' : '你目前只能看。'}</p></div></div>`;
}

function pmdStageDelete(ph) {
  if (!polishJoins(ph.projectId)) return polishRefuse(POLISH_JOIN_ONLY);
  confirmDelete('階段', ph.label, '底下的里程碑不會被刪除，會回到「未分階段」。', () => {
    const moved = DB.milestones.filter(m => m.phaseId === ph.id);
    commit('delete', '階段', ph.label, () => {
      DB.phases = DB.phases.filter(x => x.id !== ph.id);
      moved.forEach(m => (m.phaseId = ''));
      return ['底下的里程碑改為未分階段'];
    });
    S.pmd.pl.sel = '';
  });
}

function pmdCycleInsp(p, c) {
  const lead = polishLeads(c.projectId);
  // 期的預算是金額（26h · Owner #84）：「檢視」成員伺服器不送，這裡寫限閱而不是「—」（「—」會被讀成沒編預算）
  const budget = pmSeesFinance(p)
    ? pmdKv(
        '預算',
        lead
          ? `<input type="number" min="0" class="om-in pmd-in pmd-num-in" data-pmd-f="budget" aria-label="預算" value="${c.budget == null ? '' : Number(c.budget)}" ${bind('change', (event, element) =>
              pmdSetCycle(c, { budget: element.value === '' ? null : Math.max(0, Number(element.value) || 0) }, '預算已更新')
            )}>`
          : esc(c.budget == null ? '—' : nt(c.budget))
      )
    : pmIsMember(p)
      ? pmdKv('預算', MASK('限參與者'))
      : '';
  return `<div class="pmd-cycle" data-pmd-cycle="${esc(c.id)}"><h4>${esc(pmCycleName(c) + (c.title ? '｜' + c.title : ''))}</h4><dl class="ssot-kv pmd-kv">
    ${pmdKv('狀態', pmStatusChip('cycle', c.id))}
    ${pmdKv('起訖', pmdDates(c, lead, patch => pmdSetCycle(c, patch, '這一期的起訖已更新')))}
    ${budget}
    ${pmdKv('階段', esc(pmStages(c.id).length + ' 個'))}
    ${pmdKv('備註', esc(c.note || '—'))}
  </dl><div class="pm-tk-acts">${pmCanLinkTo(p) ? pmdBtn(svg('plus', 12) + ' 階段', () => formPmStage(null, c.id), 'btn sm', 'data-pmd-cycle-add-stage') : ''}${lead ? pmdBtn(svg('pen', 12) + ' 編輯這一期', () => formPmCycle(c.id), 'btn sm') : ''}</div>
  <div class="pmd-perm"><b>權限</b><p>${esc(pmdPerm(c.projectId))}${lead || pmIsViewOnly(P(c.projectId)) ? '' : '這一期的範圍與預算你只能看。'}</p></div></div>`;
}

/** 計劃、里程碑的右側：檢查器｜備註（備註只給參與者，與總覽同一串）。 */
function pmdSideWrap(p, body, attrs) {
  const member = pmIsMember(p);
  const side = member && S.pmd.side === 'notes' ? 'notes' : 'insp';
  const seg = `<span class="ssot-seg pm-side-seg pmd-sseg">${[['insp', '檢查器'], ...(member ? [['notes', '備註']] : [])]
    .map(([k, nm]) => `<button type="button" class="${side === k ? 'on' : ''}" aria-pressed="${side === k}" ${bind('click', () => ((S.pmd.side = k), render()))}>${nm}</button>`)
    .join('')}</span>`;
  return `<aside class="ssot-insp pmd-insp" aria-label="${side === 'notes' ? '備註' : '檢查器'}" ${attrs || ''}>${seg}${side === 'notes' ? pmdOvNotes(p, 50) : body}</aside>`;
}
function pmdPlanSide(p, required) {
  const sel = pmdPlanSel(p);
  const [k, id] = [sel.slice(0, 3), sel.slice(3)];
  let body = '';
  if (k === 'cy:') body = pmdCycleInsp(p, pmCycle(id));
  else if (k === 'ph:') body = pmdStageInsp(p, pmPhase(id));
  else if (k === 'ms:') body = pmdMsInsp(p, MS(id));
  else if (k === 'tk:') {
    const x = pmLinked(p.id).find(r => r.key === 'tk:' + id);
    body = pmdIssueInsp(p, ISS(id), x);
  }
  if (!body) return required ? '' : pmdSideWrap(p, `<div class="ssot-dim pmd-none">選一列看檢查器</div>`);
  return pmdSideWrap(p, body, `data-pmd-pl-side="${esc(sel)}"`);
}

/* ================================================================== */
/* P-09 甘特                                                           */
/* ================================================================== */
const pmdDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

function pmdGantt(p) {
  const cycles = pmCycles(p.id);
  const stages = cycles.flatMap(c => pmStages(c.id));
  const ms = pmMilestones(p.id).filter(m => m.dueOn);
  const dates = [...cycles.flatMap(c => [c.startOn, c.endOn]), ...stages.flatMap(s => [s.startOn, s.endOn]), ...ms.map(m => m.dueOn), TODAY].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d || ''));
  if (!cycles.length) return pmdPlanHead(p, '拖拉橫條改起訖；里程碑是菱形') + pmEmpty('還沒有分期，甘特沒有東西可以畫。', pmCanEditProject(p) ? pmdBtn(svg('layers', 13) + ' 用範本初始化', () => pmInitForm(), 'btn pri') : '');
  const min = dates.reduce((a, b) => (b < a ? b : a));
  const max = dates.reduce((a, b) => (b > a ? b : a));
  const from = min.slice(0, 8) + '01';
  const endMonth = new Date(Date.parse(max.slice(0, 8) + '01T00:00:00Z'));
  endMonth.setUTCMonth(endMonth.getUTCMonth() + 1);
  const to = endMonth.toISOString().slice(0, 10);
  const total = Math.max(1, pmdDays(from, to));
  const x = d => Math.max(0, Math.min(100, (pmdDays(from, d) / total) * 100));
  const months = [];
  for (let d = new Date(Date.parse(from + 'T00:00:00Z')); d.toISOString().slice(0, 10) < to; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 10));
  const can = polishJoins(p.id);
  const bar = (key, a, b, cls, tip, label, draggable) => {
    if (!a || !b) return '';
    const left = x(a);
    const width = Math.max(0.8, x(dadd(b, 1)) - left);
    // 第 42 輪（P-09-b）：可拖的橫條兩端各有一個把手，拖邊緣只改開始或結束；拖中間整條平移。
    const grips = draggable ? `<i class="pmd-gh l" data-pmd-gh="start" aria-hidden="true"></i><i class="pmd-gh r" data-pmd-gh="end" aria-hidden="true"></i>` : '';
    return `<button type="button" class="pmd-gbar ${cls}${draggable ? ' drag-ok' : ''}${S.pmd.pl.sel === key ? ' on' : ''}" data-pmd-gbar="${esc(key)}" style="left:${left}%;width:${width}%" title="${esc(tip)}" aria-label="${esc(label + '：' + tip)}" ${bind('click', () => {
      if (PMD.dragged) return (PMD.dragged = false);
      S.pmd.pl.sel = key;
      S.pmd.pl.gside = key;
      render();
    })} ${draggable ? bind('pointerdown', (event, element) => pmdDragStart(event, element, key, total)) : ''}>${grips}</button>`;
  };
  const rows = [];
  cycles.forEach(c => {
    // 期的起訖只有專案帶領人與負責人能拖（伺服器 applyPhaseCycle 同一條）
    rows.push(`<div class="pmd-grow pmd-gcy"><span class="pmd-gl">${esc(pmCycleName(c))}</span><div class="pmd-gt">${bar('cy:' + c.id, c.startOn, c.endOn, 'cy ' + (c.status || '').toLowerCase(), [c.startOn, c.endOn].join(' → ') + ' · ' + (PM_CYCLE_ST[c.status] || ''), pmCycleName(c), polishLeads(p.id))}</div></div>`);
    pmStages(c.id).forEach(ph => {
      const st = pmStageState(ph);
      const list = pmMsOf(ph.id);
      rows.push(
        `<div class="pmd-grow"><span class="pmd-gl">${esc(ph.label)}</span><div class="pmd-gt">${bar(
          'ph:' + ph.id,
          ph.startOn,
          ph.endOn,
          st,
          [ph.startOn, ph.endOn].join(' → ') + ' · ' + list.filter(m => m.state === 'done').length + '/' + list.length + ' 里程碑 · ' + PM_STATE_LABEL[st],
          ph.label,
          can
        )}</div></div>`
      );
    });
  });
  // 同一天的里程碑往下錯開一行，名稱才不會疊在一起。
  const lane = new Map();
  const laneOf = m => {
    const n = lane.get(m.dueOn) || 0;
    lane.set(m.dueOn, n + 1);
    return n;
  };
  const lanes = ms.map(laneOf);
  const deep = Math.max(1, ...lanes.map(n => n + 1));
  rows.push(
    `<div class="pmd-grow pmd-gms"><span class="pmd-gl">里程碑</span><div class="pmd-gt" style="height:${34 + (deep - 1) * 18}px">${ms
      .map(
        (m, n) => `<button type="button" class="pmd-gdia ${m.state === 'done' ? 'done' : m.dueOn < TODAY ? 'late' : 'open'}" data-pmd-gdia="${esc(m.id)}" style="left:${x(m.dueOn)}%;top:${8 + lanes[n] * 18}px" title="${esc(m.title + ' · ' + m.dueOn + ' · ' + (m.state === 'done' ? '已達成' : '未達成'))}" ${bind('click', () => {
          S.pmd.pl.sel = 'ms:' + m.id;
          S.pmd.pl.gside = 'ms:' + m.id;
          render();
        })}>${svg('diamond', 12)}<span>${esc(pmCut(m.title.split(/\s+/)[0], 8))}</span></button>`
      )
      .join('')}</div></div>`
  );
  const head = `<div class="pmd-ghead"><span class="pmd-gl"></span><div class="pmd-gt">${months.map(d => `<span class="pmd-gm" style="left:${x(d)}%">${Number(d.slice(5, 7))} 月</span>`).join('')}</div></div>`;
  const grid = `<div class="pmd-ggrid" aria-hidden="true">${months.map(d => `<i style="left:${x(d)}%"></i>`).join('')}<b class="pmd-today" style="left:${x(TODAY)}%"><em>今天 ${esc(pmmMd(TODAY))}</em></b></div>`;
  const later = cycles.filter(c => c.status === 'PLANNED');
  return (
    pmdPlanHead(p, can ? '拖拉橫條改起訖；里程碑是菱形，點了看檢查器' : '里程碑是菱形；你只能看，調整階段要參與這個專案') +
    `<div class="pmd-gwrap" data-pmd-gantt><div class="pmd-gantt">${head}<div class="pmd-gbody">${grid}${rows.join('')}</div></div></div>` +
    `<p class="ssot-dim pmd-none">${later.length ? esc(later.map(pmCycleName).join('、') + '（規劃中）可以先排；') : ''}新增一期時依範本把起訖切給各階段，之後每個階段都能改。</p>`
  );
}

const PMD = { dragged: false };
/** 拖橫條：拖中間整條平移；拖左右把手只改開始或結束（第 42 輪 P-09-b）。放開時一次存。
 *  階段：參與這個專案的人（pmdSetPhase）；期：專案帶領人與負責人（pmdSetCycle）。伺服器同一條。 */
function pmdDragStart(event, el, key, total) {
  if (event.button > 0) return;
  const isPh = key.startsWith('ph:');
  const node = isPh ? pmPhase(key.slice(3)) : key.startsWith('cy:') ? pmCycle(key.slice(3)) : null;
  if (!node || !node.startOn || !node.endOn) return;
  const track = el.parentElement;
  const width = track ? track.getBoundingClientRect().width : 0;
  if (!width) return;
  const grip = event.target && event.target.closest ? event.target.closest('[data-pmd-gh]') : null;
  const mode = grip ? grip.getAttribute('data-pmd-gh') : 'move';
  const span = pmdDays(node.startOn, node.endOn);
  const x0 = event.clientX;
  const w0 = el.getBoundingClientRect().width;
  let delta = 0;
  const move = e => {
    let d = Math.round(((e.clientX - x0) / width) * total);
    // 邊緣不能拖過另一端（至少留一天）
    if (mode === 'start') d = Math.min(d, span);
    if (mode === 'end') d = Math.max(d, -span);
    delta = d;
    const px = (delta / total) * width;
    if (mode === 'move') el.style.transform = `translateX(${px}px)`;
    else if (mode === 'start') {
      el.style.transform = `translateX(${px}px)`;
      el.style.width = Math.max(4, w0 - px) + 'px';
    } else el.style.width = Math.max(4, w0 + px) + 'px';
    el.classList.toggle('drag', delta !== 0);
  };
  const up = () => {
    doc.removeEventListener('pointermove', move);
    doc.removeEventListener('pointerup', up);
    el.style.transform = '';
    el.style.width = '';
    if (!delta) return;
    PMD.dragged = true;
    setTimeout(() => (PMD.dragged = false), 0);
    const patch = mode === 'start' ? { startOn: dadd(node.startOn, delta) } : mode === 'end' ? { endOn: dadd(node.endOn, delta) } : { startOn: dadd(node.startOn, delta), endOn: dadd(node.endOn, delta) };
    const name = isPh ? node.label : pmCycleName(node);
    const what =
      mode === 'move'
        ? `${name} ${delta > 0 ? '往後' : '往前'} ${Math.abs(delta)} 天`
        : `${name} ${mode === 'start' ? '開始' : '結束'}改到 ${pmdMd(patch.startOn || patch.endOn)}`;
    if (isPh) pmdSetPhase(node, patch, what);
    else pmdSetCycle(node, patch, what);
  };
  doc.addEventListener('pointermove', move);
  doc.addEventListener('pointerup', up);
}

/* ================================================================== */
/* P-10 里程碑                                                         */
/* ================================================================== */
function pmdObjectives(m) {
  return (DB.objectives || []).filter(o => o.milestoneId === m.id);
}
function pmdGoalCell(m) {
  const objs = pmdObjectives(m);
  if (objs.length)
    return objs
      .map(o => pmdBtn(esc(pmCut(o.title, 14)), () => formObjective(o.id), 'pmd-link pmd-goal-l', `title="${esc(o.title + ' · ' + DB.issues.filter(i => i.objectiveId === o.id && i.st === 'Done').length + '/' + DB.issues.filter(i => i.objectiveId === o.id).length + ' 件完成')}"`))
      .join(' ');
  // 第 42 輪安全複驗：只能檢視的成員不能新增目標（伺服器 applyObjective 同一條）
  return isOwner() || polishJoins(m.projectId) ? pmdBtn('補掛目標', () => formObjective(null, m.id), 'pmd-link dim', 'data-pmd-goal-add') : '<span class="ssot-dim">—</span>';
}

function pmdMsRows(p) {
  const order = new Map(pmCycles(p.id).flatMap(c => pmStages(c.id)).map((ph, n) => [ph.id, n]));
  const rows = pmMilestones(p.id)
    .slice()
    .sort((a, b) => (order.has(a.phaseId) ? order.get(a.phaseId) : 99) - (order.has(b.phaseId) ? order.get(b.phaseId) : 99) || String(a.dueOn || '9999').localeCompare(String(b.dueOn || '9999')))
    .map(m => ({ key: m.id, m, title: m.title }));
  // 舊「交付標準」（只存在專案上的文字）還沒變成里程碑的，列在最後，可以刪。
  const titles = new Set(rows.map(r => r.title));
  (p.delivery || []).forEach((d, n) => {
    if (!titles.has(d)) rows.push({ key: 'dl:' + n, delivery: d, n, title: d });
  });
  return rows;
}

const PMD_MS_COLS = p => [
  { k: 'title', label: '里程碑', type: 'text', get: r => r.title, lock: r => (r.m && r.m.derivedFrom ? r.m.derivedFrom : ''), sub: r => (r.delivery ? '交付標準（舊）' : '') },
  { k: 'ph', label: '階段', type: 'html', w: '72px', get: r => esc(r.m && r.m.phaseId && pmPhase(r.m.phaseId) ? pmPhase(r.m.phaseId).label : '—') },
  { k: 'due', label: '期限', type: 'html', w: '64px', get: r => (r.m ? (r.m.dueOn ? `<span class="${r.m.state !== 'done' && r.m.dueOn < TODAY ? 'pmd-late' : ''}">${esc(pmdMd(r.m.dueOn))}</span>` : '<span class="pmd-late">待補</span>') : '<span class="pmd-late">待補</span>') },
  // 第 42 輪（Owner #63）：里程碑自己的負責人，預設帶領人；帶領人或負責人就地改
  { k: 'own', label: '負責', type: 'html', w: '104px', get: r => (r.m ? pmaMsOwnerCell(r.m, { compact: true }) : '') },
  { k: 'tk', label: '任務', type: 'html', w: '52px', get: r => (r.m ? esc(pmTasksOf(r.m.id).filter(t => t.st === 'Done').length + '/' + pmTasksOf(r.m.id).length) : '—') },
  { k: 'goal', label: '對齊目標', type: 'html', w: '150px', get: r => (r.m ? pmdGoalCell(r.m) : '') },
  {
    k: 'st',
    label: '狀態',
    type: 'html',
    w: '96px',
    get: r => (r.m ? pmdMsChip(r.m, 'ms') : pmCanEditProject(p) || editable(p) ? pmdBtn(svg('trash', 12), () => delDelivery(p.id, r.n), 'pmd-x', `aria-label="刪除交付標準 ${esc(r.delivery)}"`) : '')
  }
];

function pmdMsView(p) {
  const rows = pmdMsRows(p);
  const sel = S.pmd.ms.sel && MS(S.pmd.ms.sel) && MS(S.pmd.ms.sel).projectId === p.id ? S.pmd.ms.sel : '';
  const table = ssotTable({
    id: 'pmdMs',
    label: p.t + ' 的里程碑',
    cols: PMD_MS_COLS(p),
    rows,
    selected: sel,
    compact: !!sel,
    empty: '還沒有里程碑。里程碑是對外承諾的交付點，用右上「新增里程碑」建立。',
    onRow: r => {
      if (!r.m) return;
      S.pmd.ms.sel = r.m.id;
      if (S.pmd.ms.confirm !== r.m.id) S.pmd.ms.confirm = '';
      render();
    }
  });
  // 第 42 輪：「新增里程碑」只給可以整理的人（只能檢視的成員看不到；伺服器 applyMilestone 同一條）
  return `<div class="om-head"><div><div class="ssot-cap">里程碑是對外承諾的交付點；對齊公司目標</div><h3 class="om-title">里程碑</h3></div><div class="pm-tk-acts">${isOwner() || polishJoins(p.id) ? pmdBtn(
    svg('plus', 13) + ' 新增里程碑',
    () => formPmMilestone(null),
    'btn pri',
    'data-pmd-new-ms'
  ) : ''}</div></div>${table}<p class="ssot-dim pmd-none">鎖頭＝由合約條文推導，不能改也不能刪；日期待補的不進日曆。</p>`;
}

function pmdMsSide(p) {
  const id = S.pmd.ms.sel;
  const m = id && MS(id) && MS(id).projectId === p.id ? MS(id) : null;
  if (!m) return pmdSideWrap(p, `<div class="ssot-dim pmd-none">選一個里程碑看檢查器</div>`);
  return pmdSideWrap(p, pmdMsInsp(p, m), `data-pmd-ms-side="${esc(m.id)}"`);
}

/** 「標為已達成」會一起發生的事。獎金金額只給 Owner 與這個專案的負責人（Owner #9）。 */
function pmdMsEffects(p, m) {
  const out = [];
  const bonus = Number(m.bonus) || 0;
  /* bonusHidden：伺服器的可見性關卡（viewer-gate.ts）對不是負責人、也不是帶領人的席位拿掉了金額。
     Owner #79：連「有沒有獎金」都不透露——沒權限的人不論這個里程碑有沒有獎金，都只看到同一句。 */
  const see = (isOwner() || p.owner === DB.me) && m.bonusHidden !== true;
  if (!see) out.push(PMA_BONUS_HIDDEN);
  else if (bonus > 0) out.push(`計入 ${person(p.owner)} 的里程碑獎金（系統試算 ${nt(bonus)}）`);
  else out.push('這個里程碑沒有設定獎金，不影響獎金');
  out.push('月結時以獎金單確認後才算數（這裡的數字只是系統試算）');
  if (m.dueOn && m.dueOn < TODAY) out.push('月結逾期清單移除這一筆');
  out.push(m.dueOn ? '日曆與甘特標為已達成' : '日期待補，不進日曆');
  return out;
}

function pmdMsConfirm(p, m) {
  // G-17：確認用貼著按鈕的小浮層（不推開檢查器內容、不變暗）；Esc 或「取消」關掉，不寫入。
  return `<div class="pmd-confirm pmd-pop" role="dialog" aria-modal="false" ${bind('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    S.pmd.ms.confirm = '';
    render();
  })} aria-label="確認 ${esc(m.title)} 已達成" data-pmd-confirm="${esc(m.id)}"><b>確認 ${esc(m.title)} 已達成？</b><span class="pm-eyebrow">會一起發生</span><ul>${pmdMsEffects(p, m)
    .map(t => `<li>${esc(t)}</li>`)
    .join('')}</ul><p class="ssot-dim">參與這個專案的人都能按；獎金以確認後的獎金單為準。</p><div class="pm-tk-acts">${pmdBtn('取消', () => ((S.pmd.ms.confirm = ''), render()), 'btn sm', 'data-pmd-ms-cancel')}${pmdBtn(
    '確認',
    () => {
      if (!pmdCanMarkMs(m)) return toast('只有參與這個專案的人可以標記里程碑');
      S.pmd.ms.confirm = '';
      pmStatusApply('milestone', m.id, 'done', '');
    },
    'btn sm pri',
    'data-pmd-ms-ok'
  )}</div></div>`;
}

function pmdMsInsp(p, m) {
  if (!m) return '';
  const canEdit = pmdCanEditMs(m);
  const canMark = pmdCanMarkMs(m);
  const tasks = pmTasksOf(m.id);
  const folder = m.folderId ? pmFolder(m.folderId) : null;
  const folders = pmFolders(p.id).filter(f => f.kind !== 'ROOT' && f.kind !== 'INBOX');
  const goal = (DB.goals || []).find(g => g.id === p.goal);
  const inp = (k, label, type) =>
    canEdit
      ? `<input type="${type || 'text'}" class="om-in pmd-in" data-pmd-f="${k}" maxlength="200" aria-label="${esc(label)}" value="${esc(m[k] || '')}" ${bind('keydown', (event, element) => {
          if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            element.blur();
          }
        })} ${bind('change', (event, element) => {
          const v = element.value.trim();
          if (k === 'title' && !v) {
            element.value = m.title;
            return toast('名稱不能空白');
          }
          pmdSetMs(m, { [k]: v }, k === 'dueOn' ? (v ? `日曆 <b>${v}</b> 的位置已更新` : '日期待補，暫不進日曆') : label + ' 已更新');
        })}>`
      : esc(m[k] || (k === 'dueOn' ? '待補' : '—'));
  const stageSel = canEdit
    ? `<select class="om-in pmd-in" data-pmd-f="phaseId" aria-label="階段" ${bind('change', (event, element) => pmdSetMs(m, { phaseId: element.value }, '階段已更新'))}>${pmStageOptions(p.id)
        .map(([v, l]) => `<option value="${esc(v)}" ${String(m.phaseId || '') === v ? 'selected' : ''}>${esc(l)}</option>`)
        .join('')}</select>`
    : esc(m.phaseId && pmPhase(m.phaseId) ? pmPhase(m.phaseId).label : '未分階段');
  const folderHtml =
    (folder ? pmdBtn(svg('folder', 12) + ' ' + esc(pmTrail(folder).map(f => f.name).join(' › ')), () => pmJump('drive', 'tree', '里程碑', { folder: folder.id }), 'pmd-link', 'data-pmd-folder') : '<span class="ssot-dim">沒有連結</span>') +
    (pmdCanTidyMs(m) && folders.length
      ? `<select class="om-in pmd-in" data-pmd-f="folderId" aria-label="交付夾" ${bind('change', (event, element) => pmdSetMs(m, { folderId: element.value }, '交付夾已更新'))}>${[['', '（不連結）'], ...folders.map(f => [f.id, pmTrail(f).slice(1).map(x => x.name).join(' / ')])]
          .map(([v, l]) => `<option value="${esc(v)}" ${String(m.folderId || '') === v ? 'selected' : ''}>${esc(l)}</option>`)
          .join('')}</select>`
      : '');
  const remind = pmdCanTidyMs(m)
    ? `<select class="om-in pmd-in" data-pmd-f="remind" aria-label="提醒" ${bind('change', (event, element) => pmdSetMs(m, { remind: element.value }, '提醒已更新'))}>${opRemindOpts
        .map(o => `<option value="${esc(o)}" ${m.remind === o ? 'selected' : ''}>${esc(o)}</option>`)
        .join('')}</select>`
    : esc(m.remind || '—');
  const objs = pmdObjectives(m);
  const goalHtml =
    (objs.length ? objs.map(o => pmdBtn(esc(o.title), () => formObjective(o.id), 'pmd-link pmd-goal-l')).join('<br>') : '<span class="ssot-dim">還沒有目標</span>') +
    (isOwner() || polishJoins(m.projectId) ? ` ${pmdBtn(svg('plus', 11) + ' 目標', () => formObjective(null, m.id), 'pmd-link', 'data-pmd-obj-add')}` : '') +
    (goal ? `<div class="ssot-dim pmd-goal-ctx" title="${esc(goal.period)}">專案目標：${esc(goal.t)}（${goal.pct}%）</div>` : '');
  const taskList = tasks.length
    ? tasks
        .map(t => `<div class="pmd-mst">${pmdBtn(esc(t.t), () => pmdGoPlan('tk:' + t.id), 'pmd-link pmd-mst-t')}${pmTaskChip(t)}</div>`)
        .join('')
    : '<div class="ssot-dim pmd-none">還沒有掛任務</div>';
  const action =
    m.state === 'done'
      ? pmdBtn('改回未達成', el => pmStatusOpen(el, 'milestone', m.id), 'btn sm', 'data-pmd-ms-undo')
      : pmdBtn(svg('check', 12) + ' 標為已達成', () => pmdMsAsk(m, S.pmd.ms.sel === m.id ? 'ms' : 'plan'), 'btn sm pri', 'data-pmd-ms-done');
  return `<div class="pmd-ms" data-pmd-ms="${esc(m.id)}"><h4>${esc(m.title)}${m.derivedFrom ? ` <span class="ssot-lock">${svg('lock', 11)} ${esc(m.derivedFrom)}</span>` : ''}</h4>
    <dl class="ssot-kv pmd-kv">
      ${pmdKv('名稱', inp('title', '名稱'))}
      ${pmdKv('階段', stageSel)}
      ${pmdKv('期限', canEdit ? inp('dueOn', '期限', 'date') : m.dueOn ? esc(m.dueOn) : '<span class="pmd-late">待補 · 不進日曆</span>')}
      ${pmdKv('負責', pmaMsOwnerCell(m))}
      ${pmdKv('驗收方式', inp('accept', '驗收方式'))}
      ${pmdKv('需求書出處', pmaSrcField(m))}
      ${pmdKv('交付夾', folderHtml)}
      ${pmdKv('提醒', remind)}
      ${pmdKv('對齊目標', goalHtml)}
    </dl>
    <div class="pmd-sec-h"><b>任務 ${tasks.filter(t => t.st === 'Done').length} / ${tasks.length}</b></div>${taskList}
    <div class="pm-tk-acts pmd-anchor" data-pmd-ms-anchor>${action}${S.pmd.ms.confirm === m.id && m.state !== 'done' ? pmdMsConfirm(p, m) : ''}</div>
    ${canEdit ? pmdBtn('刪除里程碑（底下任務回到未掛里程碑）', () => pmdMsDelete(m), 'pmd-del', 'data-pmd-ms-del') : m.derivedFrom ? '<p class="ssot-dim">由合約條文推導：不能改名、改日期、刪除；可以標記達成、改交付夾與提醒。</p>' : ''}</div>`;
}

function pmdMsDelete(m) {
  if (!pmdCanEditMs(m)) return m.derivedFrom ? opGuard(m) : deny();
  confirmDelete('里程碑', m.title, '底下的任務不會被刪除，會回到「未掛里程碑」。', () => {
    commit('delete', '里程碑', m.title, () => {
      DB.milestones = DB.milestones.filter(x => x.id !== m.id);
      DB.objectives = (DB.objectives || []).filter(o => o.milestoneId !== m.id);
      DB.issues.forEach(i => {
        if (i.msId === m.id) i.msId = '';
      });
      return ['底下的任務改為未掛里程碑', '日曆與甘特移除該節點'];
    });
    S.pmd.ms.sel = '';
    S.pmd.pl.sel = '';
  });
}

PMV.plan = function (p) {
  if (!p) return '';
  const sub = pmSub('plan');
  if (sub === 'milestone') return pmdSplit(pmdMsView(p), pmdMsSide(p), 'pmd-msv');
  // 甘特預設整版寬；點了橫條或菱形才開檢查器。
  if (sub === 'gantt') return pmdSplit(pmdGantt(p), S.pmd.pl.gside && S.pmd.pl.gside === S.pmd.pl.sel ? pmdPlanSide(p, true) : '', 'pmd-gv');
  return pmdSplit(pmdPlanTree(p), pmdPlanSide(p), 'pmd-pl');
};

/* P-08：選到計劃任務時，右側只放工作項檢查器（after 圖沒有外層「關聯｜檢查器」）。
   「從其他模組找任務」（P-07）改成檢查器底部一個連結。 */
const pmdBaseTaskSide = pmmTaskSide;
pmmTaskSide = function (p, sel) {
  const tk = S.pmTk;
  if (sel && tk.side === 'insp' && sel.issue && ISS(sel.issue.id))
    return `<aside class="ssot-insp pm-tk-side pmd-insp" aria-label="檢查器">${pmdIssueInsp(p, sel.issue, sel)}${pmdBtn('從其他模組找任務掛進來 ' + svg('chevronRight', 12), () => {
      tk.side = 'link';
      render();
    }, 'pmd-link', 'data-pmd-to-link')}</aside>`;
  return pmdBaseTaskSide(p, sel);
};
const pmdBaseTasks = PMV.tasks;
PMV.tasks = function (p) {
  const out = pmdBaseTasks(p);
  const at = out.lastIndexOf('</div><aside class="ssot-insp');
  // 第 49 輪：常駐說明改成表格取得焦點時才出現的一行快捷鍵（kbdHint）
  const hint = typeof kbdHint === 'function' ? kbdHint([['J / K', '換上下一筆，檢查器跟著換'], ['Esc', '關閉'], ['⇧F10', '動作']], 'pmd-jk') : '<p class="ssot-dim pmd-jk">J / K 換上下一筆，檢查器跟著換；Esc 關閉。</p>';
  return at < 0 ? out : out.slice(0, at) + hint + out.slice(at);
};
doc.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !pmFaceIs('tasks') || S.pmTk.side !== 'insp' || !S.pmTk.sel || S.pmBack.length) return;
  if (pmPopOpen() || S.stack.length || (getById('formModalWrap') && getById('formModalWrap').classList.contains('on')) || root.querySelector('#modalWrap.on, #ssotPopWrap.on')) return;
  const a = shadow.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  e.preventDefault();
  S.pmTk.sel = '';
  S.pmTk.side = 'link';
  render();
}, { signal: controller.signal });

/* 刪除任務與伺服器 applyIssue 同一條：Owner、任務負責人、這個專案的負責人（帶領人）。
   舊 delIssue 用 editable()（只認建立者），帶領人刪不掉、建立者卻刪得掉別人負責的。 */
function pmdCanDelIssue(i) {
  // 安全線 H2 複驗：自己負責的也要可以整理這個專案才能刪（伺服器 applyIssue 同一條）
  return !!i && (isOwner() || pmCanEditProject(P(i.p)) || (i.owner === DB.me && pmCanLinkTo(P(i.p))));
}
delIssue = function (id) {
  const e = ISS(id);
  if (!e) return;
  if (!pmdCanDelIssue(e)) return deny();
  const at = DB.issues.indexOf(e);
  confirmDelete('任務', e.t, `它在 <b>${esc((P(e.p) || {}).t || '')}</b> 底下，並計入 WIP 與流量指標。`, () => {
    closeDrawer();
    commit('delete', 'Issue', e.t, () => {
      DB.issues.splice(DB.issues.indexOf(e), 1);
      return ['專案工作數 −1', `工作台 WIP → <b>${wip()}</b>`];
    }, () => DB.issues.splice(at, 0, e));
  });
};
