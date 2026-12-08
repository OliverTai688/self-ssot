/* ==================================================================
   金流 › 節奏 › 財務節奏（F-01）＋節奏項目檢查器（F-02）
   新版介面第 5 輪（PLN-077 · docx 第 7 章；Owner 決定 #24、#25）

   Owner：「需要用一個表格來說明節奏，也就是我可能規定每個月要做哪些事情，會顯示哪些是還沒做完的，
   事情點進去應該通常會是要我傳一個檔案，或是單純讓我打個勾」。

   F-01 一張 ssotTable：每週／每月／雙月／每季／每半年要做的事，這一期的完成狀態。
        完成方式只有三種：
          上傳（upload）   傳一個檔就完成（R2，沿用收件匣的 5 MB／JPG PNG WEBP PDF 規則）
          打勾（check）    勾選＋日期，必要時勾明細（紙本寄件在列內展開）
          系統判斷（system）由現有資料推導（鎖帳、收件匣、待歸帳、對外報告、信用檔案），點了去處理
        分組：逾期 → 本週 → 本月 → 本季與半年 → 已完成（預設只顯示最近 2 筆）。
        負責人打開金流就落在這裡；成員照舊落在收件匣，整頁不出現（Owner #25：看不到的頁面不顯示）。
   F-02 點一列：打勾類在列內展開完成；上傳類在右側檢查器上傳（401 上傳後填數字、和帳並排、
        差異標紅，按一次「確認數字並完成」）；系統判斷類顯示判斷依據與「去處理」。

   資料（只新增，見 prisma/migrations/20261206090000_finance_rhythm）：
     DB.finRhythms  負責人改過或新增的規則；內建規則的預設值在 FR_BUILTIN，同一個 id 覆寫
     DB.finRuns     每一期的完成紀錄 { id: '<規則>|<期間>', rule, period, st: done|uploaded|skipped, on, at, by, note, file }
   紙本寄件與 401 數字仍存在原本的月結紀錄（DB.periods 的 mailing／vat），月結頁讀同一份，不另存第二份。
   規則與紀錄只有負責人能寫（伺服器 applyFinRhythm／applyFinRun），成員讀不到（operating-store-scope.ts）。
   ================================================================== */
if (!Array.isArray(DB.finRhythms)) DB.finRhythms = [];
if (!Array.isArray(DB.finRuns)) DB.finRuns = [];

S.fr = S.fr || { chip: 'all', freq: '', who: '', q: '', sel: '', open: '', insp: '', view: 'table', allDone: false, draft: {}, rule: null };

const FR_FREQ = { weekly: '每週', monthly: '每月', bimonthly: '雙月', quarterly: '每季', semiannual: '每半年' };
const FR_FREQ_ORDER = ['weekly', 'monthly', 'bimonthly', 'quarterly', 'semiannual'];
const FR_HOW = {
  upload: { ic: 'upload', label: '上傳', hint: '傳一個檔就完成，系統順手讀檔' },
  check: { ic: 'check', label: '打勾', hint: '勾選＋日期，必要時勾明細' },
  system: { ic: 'sparkles', label: '系統判斷', hint: '由資料算完成度，點進去就是要處理的地方' }
};
const FR_WD = ['', '週一', '週二', '週三', '週四', '週五', '週六', '週日'];

/**
 * 內建規則：現行散在月結、報告、人事頁的例行事項全部收進來（functions_kept）。
 * 標題裡的 {期} 換成那一期的名稱（9 月、7–8 月、Q3、下半年）。
 * day／offset：期限＝期間結束後第 offset 個月的 day 號（週是星期幾）。
 */
const FR_BUILTIN = [
  { id: 'FR-mail', t: '寄 {期}紙本憑證給記帳士', freq: 'monthly', day: 10, offset: 1, how: 'check', sys: 'mail', note: '封上月帳之前寄出；電子發票 Simpany 會自動同步，不必寄' },
  { id: 'FR-inbox', t: '收件匣清空（待補、待核准）', freq: 'weekly', day: 5, offset: 0, how: 'system', sys: 'inbox', owner: '*' },
  { id: 'FR-unfiled', t: '待歸帳入帳', freq: 'weekly', day: 5, offset: 0, how: 'system', sys: 'unfiled' },
  { id: 'FR-vat', t: '上傳 401 表（{期}）', freq: 'bimonthly', day: 15, offset: 1, how: 'upload', sys: 'vat', note: 'Simpany 申報後，從「稅務申報 → 檔案管理」下載' },
  { id: 'FR-bank', t: '上傳 {期}銀行對帳單', freq: 'monthly', day: 3, offset: 1, how: 'upload', sys: 'bank', note: '月結助理的必要檔；在「對帳」匯入銀行明細也算完成' },
  { id: 'FR-payroll', t: '發放 {期}薪資', freq: 'monthly', day: 5, offset: 1, how: 'upload', sys: 'payroll', note: '依已確認的薪資與獎金單；上傳匯款單' },
  { id: 'FR-close', t: '鎖定 {期}帳', freq: 'monthly', day: 10, offset: 1, how: 'system', sys: 'close', note: '鎖帳清單全部完成才能鎖定' },
  { id: 'FR-report-bank', t: '銀行版對外報告 {期}', freq: 'quarterly', day: 15, offset: 1, how: 'system', sys: 'report-bank', note: '產出並核准後完成' },
  { id: 'FR-report-gov', t: '政府版對外報告 {期}', freq: 'semiannual', day: 31, offset: 1, how: 'system', sys: 'report-gov', note: '產出並核准後完成' },
  { id: 'FR-credit', t: '更新信用檔案（銀行、稅務文件）', freq: 'monthly', day: 10, offset: 0, how: 'system', sys: 'credit', note: '銀行文件 40 天、稅務文件 75 天沒更新就會跳出來' }
];
const FR_BUILTIN_IDS = new Set(FR_BUILTIN.map(b => b.id));
/** 系統判斷的鍵只有內建的這幾個；伺服器同一份清單（operating-commands.service.ts）。 */
const FR_SYS_WITH_HISTORY = new Set(['close', 'mail', 'vat', 'bank', 'payroll', 'report-bank', 'report-gov']);

/* ------------------------------------------------------------------ */
/* 日期與期間                                                          */
/* ------------------------------------------------------------------ */
const frPad = n => String(n).padStart(2, '0');
const frIso = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const frMs = d => Date.parse(d + 'T00:00:00Z');
const frAdd = (d, n) => new Date(frMs(d) + n * 864e5).toISOString().slice(0, 10);
const frDiff = (a, b) => Math.round((frMs(a) - frMs(b)) / 864e5);
const frMd = d => (frIso(d) ? Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10)) : '');
const frMonday = d => frAdd(d, -((new Date(frMs(d)).getUTCDay() + 6) % 7));
/** 'YYYY-MM' 加減 n 個月。 */
function frMonthAdd(m, n) {
  const [y, mo] = m.split('-').map(Number);
  const t = new Date(Date.UTC(y, mo - 1 + n, 1));
  return t.getUTCFullYear() + '-' + frPad(t.getUTCMonth() + 1);
}
const frLastDay = m => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
/** 這一期的最後一個月（週沒有）。 */
function frEndMonth(freq, key) {
  if (freq === 'monthly' || freq === 'bimonthly') return key;
  const y = key.slice(0, 4);
  if (freq === 'quarterly') return y + '-' + frPad(Number(key.slice(6)) * 3);
  if (freq === 'semiannual') return y + '-' + (key.slice(6) === '1' ? '06' : '12');
  return '';
}
function frMonthsOf(freq, key) {
  const end = frEndMonth(freq, key);
  const len = { monthly: 1, bimonthly: 2, quarterly: 3, semiannual: 6 }[freq] || 0;
  return Array.from({ length: len }, (_, i) => frMonthAdd(end, i - len + 1));
}
/** 這一天所在的那一期。 */
function frKeyOf(freq, day) {
  const m = day.slice(0, 7), mo = Number(day.slice(5, 7)), y = day.slice(0, 4);
  if (freq === 'weekly') return 'W' + frMonday(day);
  if (freq === 'monthly') return m;
  if (freq === 'bimonthly') return mo % 2 === 0 ? m : frMonthAdd(m, -1);
  if (freq === 'quarterly') return y + '-Q' + Math.ceil(mo / 3);
  if (freq === 'semiannual') return y + '-H' + (mo <= 6 ? 1 : 2);
  return m;
}
function frPrevKey(freq, key) {
  if (freq === 'weekly') return 'W' + frAdd(key.slice(1), -7);
  if (freq === 'monthly') return frMonthAdd(key, -1);
  if (freq === 'bimonthly') return frMonthAdd(key, -2);
  if (freq === 'quarterly') return frKeyOf('quarterly', frMonthAdd(frEndMonth(freq, key), -3) + '-01');
  if (freq === 'semiannual') return frKeyOf('semiannual', frMonthAdd(frEndMonth(freq, key), -6) + '-01');
  return key;
}
function frKeyLabel(freq, key) {
  if (freq === 'weekly') return frMd(key.slice(1)) + ' 那週';
  if (freq === 'monthly') return Number(key.slice(5)) + ' 月';
  if (freq === 'bimonthly') return Number(frMonthAdd(key, -1).slice(5)) + '–' + Number(key.slice(5)) + ' 月';
  if (freq === 'quarterly') return key.slice(5);
  if (freq === 'semiannual') return key.slice(6) === '1' ? '上半年' : '下半年';
  return key;
}
/** 期限：週是那一週的星期幾；其他是期間結束後第 offset 個月的 day 號（超過月底取月底）。 */
function frDue(rule, key) {
  if (rule.freq === 'weekly') return frAdd(key.slice(1), Math.max(1, Math.min(7, Number(rule.day) || 5)) - 1);
  const m = frMonthAdd(frEndMonth(rule.freq, key), Number(rule.offset) || 0);
  return m + '-' + frPad(Math.min(Math.max(1, Number(rule.day) || 1), frLastDay(m)));
}
function frRuleText(rule) {
  const f = FR_FREQ[rule.freq] || '';
  if (rule.freq === 'weekly') return `${f} · ${FR_WD[rule.day] || '週五'}前`;
  const when = Number(rule.offset) ? '期間結束後下個月' : '當期';
  return `${f} · ${when} ${rule.day} 日前`;
}

/* ------------------------------------------------------------------ */
/* 規則、每一期、完成狀態                                                */
/* ------------------------------------------------------------------ */
/** 內建規則＋負責人改過的值＋自訂規則。 */
function frRules(all) {
  const saved = DB.finRhythms || [];
  const byId = new Map(saved.map(r => [r.id, r]));
  const list = [
    ...FR_BUILTIN.map((b, i) => ({ owner: 'yz', remind: 3, active: true, order: i, ...b, ...(byId.get(b.id) || {}), freq: b.freq, how: b.how, sys: b.sys, since: '', builtin: true })),
    ...saved.filter(r => !FR_BUILTIN_IDS.has(r.id)).map((r, i) => ({ owner: 'yz', remind: 3, active: true, order: 100 + i, ...r, sys: '', builtin: false }))
  ];
  return all ? list : list.filter(r => r.active !== false);
}
const frRule = id => frRules(true).find(r => r.id === id);
const frRunId = (rule, key) => rule.id + '|' + key;
const frRun = (rule, key) => (DB.finRuns || []).find(x => x.id === frRunId(rule, key));
const frTitle = (rule, key) => String(rule.t || '').replace('{期}', frKeyLabel(rule.freq, key));
const frHasPaperRule = () => typeof finPaperTx === 'function' && typeof finMailed === 'function';

/** 系統怎麼判斷這一期：{ done, n, of, text, go, goLabel } —— 只讀現有資料，不另存狀態。 */
function frJudge(rule, key) {
  const m = rule.freq === 'weekly' ? '' : frEndMonth(rule.freq, key);
  const ended = m ? m < TODAY.slice(0, 7) : true;
  switch (rule.sys) {
    case 'close': {
      const checks = typeof cfChecks === 'function' ? cfChecks(m) : [];
      const n = checks.filter(c => c.ok).length;
      const locked = typeof cfLocked === 'function' && cfLocked(m);
      return { done: locked, n: locked ? checks.length : n, of: checks.length, bar: true, text: locked ? `${Number(m.slice(5))} 月已鎖定` : `鎖帳清單 ${n}/${checks.length} 項`, go: () => frGoClose(m), goLabel: '月結', checks };
    }
    case 'mail': {
      const paper = frHasPaperRule() ? finPaperTx(m) : [];
      const mailed = frHasPaperRule() ? finMailed(m) : new Set();
      const todo = paper.filter(t => !mailed.has(t.id));
      const kinds = {};
      todo.forEach(t => (t.v || []).filter(v => typeof FIN_PAPER !== 'undefined' && FIN_PAPER.includes(v)).slice(0, 1).forEach(v => (kinds[v] = (kinds[v] || 0) + 1)));
      const mix = Object.entries(kinds).map(([k, v]) => `${k} ×${v}`).join('、');
      const done = paper.length ? todo.length === 0 : ended;
      const text = !paper.length ? (ended ? '這個月沒有紙本憑證' : '月底後看要寄哪些') : todo.length ? `${todo.length} 張待寄${mix ? '：' + mix : ''}` : `${paper.length}/${paper.length} 已寄出`;
      return { done, n: paper.length - todo.length, of: paper.length, text, todo, paper };
    }
    case 'inbox': {
      const drafts = (DB.intake || []).filter(x => x.st === 'draft').length;
      const wait = typeof cfApprovals === 'function' ? cfApprovals().length : 0;
      const left = drafts + wait;
      return { done: left === 0, n: 0, of: left, text: left ? `還有 ${left} 筆` : '已清空', go: () => cfGo('inbox'), goLabel: '收件匣' };
    }
    case 'unfiled': {
      const left = typeof cfUnfiled === 'function' ? cfUnfiled().length : 0;
      return { done: left === 0, n: 0, of: left, text: left ? `${left} 筆待歸帳` : '沒有待歸帳', go: () => cfGo('ledger'), goLabel: '帳本' };
    }
    case 'report-bank':
    case 'report-gov': {
      const kind = rule.sys === 'report-bank' ? 'bank' : 'gov';
      const range = kind === 'bank' ? `${key.slice(0, 4)} Q${key.slice(6)}` : `${key.slice(0, 4)} ${key.slice(6) === '1' ? '上半年' : '下半年'}`;
      const reps = (typeof finAllReports === 'function' ? finAllReports() : []).filter(r => r.kind === kind && r.range === range);
      const ok = reps.find(r => r.approvedAt);
      return { done: !!ok, n: ok ? 2 : reps.length ? 1 : 0, of: 2, text: ok ? `${frMd(new Date(ok.approvedAt).toISOString().slice(0, 10))} 已核准` : reps.length ? '草稿待核准' : '還沒產出', go: () => cfGo('report'), goLabel: '報告', at: ok ? ok.approvedAt : 0 };
    }
    case 'credit': {
      const stale = typeof finCreditStale === 'function' ? finCreditStale() : [];
      return { done: !stale.length, n: 0, of: stale.length, text: stale.length ? stale.map(c => c.nm).join('、') + '待更新' : '都在期限內', go: () => cfGo('report'), goLabel: '信用檔案室' };
    }
    case 'bank': {
      const rows = (DB.bank || []).filter(b => String(b.d || '').slice(0, 7) === m);
      return { done: rows.length > 0, alt: true, text: rows.length ? `已匯入 ${rows.length} 筆銀行明細` : '', go: () => cfGo('recon'), goLabel: '對帳' };
    }
    case 'vat': {
      const vat = (typeof finPeriodRec === 'function' && finPeriodRec(key)?.vat) || {};
      const filled = vat.sales != null || vat.purchase != null;
      return { done: filled, alt: true, text: filled ? '401 數字已填' : '', go: () => (typeof finGoVat === 'function' ? finGoVat(key) : frGoClose(key)), goLabel: '401 勾稽' };
    }
    default:
      return null;
  }
}
function frGoClose(m) {
  S.cfMonth = m;
  cfGo('close');
}

/**
 * 每條規則這一期（和還沒做完、或剛做完的上一期）。
 * 只能看「現在」的系統判斷（收件匣、待歸帳、信用檔案）只列這一期；能從資料推回去的才列上一期。
 */
function frInstances() {
  const out = [];
  frRules().forEach(rule => {
    const cur = frKeyOf(rule.freq, TODAY);
    const keys = rule.how === 'system' && !FR_SYS_WITH_HISTORY.has(rule.sys) ? [cur] : [frPrevKey(rule.freq, cur), cur];
    keys.forEach(key => {
      const inst = frInstance(rule, key);
      // 新增的規則從建立那天之後到期的那一期才算：不會一建立就把上一期列成逾期。
      if (rule.since && inst.due < rule.since && !inst.run) return;
      // 上一期：沒做完而且逾期 45 天以內才列（更早的不會一直掛在最上面），做完了收進「已完成」。
      if (key !== cur && !inst.done && !inst.skipped && frDiff(TODAY, inst.due) > 45) return;
      out.push(inst);
    });
  });
  return out;
}
function frInstance(rule, key) {
  const due = frDue(rule, key);
  const run = frRun(rule, key);
  const judge = rule.how === 'system' || rule.sys ? frJudge(rule, key) : null;
  const runDone = !!run && run.st === 'done';
  const done = runDone || (!!judge && judge.done);
  const skipped = !!run && run.st === 'skipped';
  const doneOn = runDone ? run.on || (run.at ? new Date(run.at).toISOString().slice(0, 10) : '') : '';
  return { key: frRunId(rule, key), rule, period: key, title: frTitle(rule, key), due, run, judge, done, skipped, doneOn };
}
function frStatus(x) {
  if (x.skipped) return { label: '跳過', tone: 'muted' };
  if (x.done) return { label: x.doneOn ? frMd(x.doneOn) + ' 完成' : '已完成', tone: 'ok' };
  if (x.run && x.run.st === 'uploaded') return { label: '待確認', tone: 'info' };
  const d = frDiff(x.due, TODAY);
  if (d < 0) return { label: `逾期 ${-d} 天`, tone: 'danger' };
  if (d === 0) return { label: '今天', tone: 'warn' };
  if (d <= 7) return { label: `${d} 天後`, tone: 'pri' };
  return { label: '未到', tone: 'muted' };
}
function frGroup(x) {
  if (x.done || x.skipped) return 'done';
  if (x.due < TODAY) return 'late';
  if (x.due <= frAdd(frMonday(TODAY), 6)) return 'week';
  if (x.rule.freq === 'quarterly' || x.rule.freq === 'semiannual') return 'quarter';
  return 'month';
}
function frHowLabel(x) {
  const r = x.rule;
  if (r.sys === 'mail') return '打勾＋寄出日';
  if (r.sys === 'vat') return '上傳 PDF';
  if (r.sys === 'bank') return '上傳對帳單';
  if (r.sys === 'payroll') return '上傳匯款單';
  if (r.sys === 'report-bank' || r.sys === 'report-gov') return '系統判斷 · 產出＋核准';
  return FR_HOW[r.how].label;
}
function frEvidence(x) {
  const j = x.judge;
  // 401：上傳後從這一列進「401 勾稽」（F-18：對照、寫差異原因、確認數字）
  if (x.rule.sys === 'vat' && typeof finGoVat === 'function') {
    const file = x.run && x.run.file;
    return { ic: file ? 'file' : 'sparkles', text: file ? file.name || '檔案' : (j && j.text) || '上傳後填數字，自動和帳本、發票勾稽', go: () => finGoVat(x.period), goLabel: '401 勾稽' };
  }
  if (x.run && x.run.file) return { ic: 'file', text: x.run.file.name || '檔案' };
  if (x.skipped) return { text: '跳過：' + (x.run.note || '') };
  if (x.run && x.run.st === 'done' && x.run.note) return { text: x.run.note };
  if (j && j.bar && !x.done) return { bar: j.of ? Math.round((j.n / j.of) * 100) : 0, text: j.text };
  if (j && j.text) return { text: j.text, go: !x.done ? j.go : null, goLabel: j.goLabel };
  if (x.rule.sys === 'vat' && !x.done) return { ic: 'sparkles', text: '上傳後填數字，自動和帳本、發票勾稽' };
  return { text: x.rule.note || '' };
}

/* ------------------------------------------------------------------ */
/* 寫入（全部走 commit()；伺服器只收負責人的）                            */
/* ------------------------------------------------------------------ */
function frPutRun(x, patch, label, effects) {
  if (!isOwner()) return deny();
  const id = x.key;
  const before = (DB.finRuns || []).find(r => r.id === id);
  const prev = before ? JSON.parse(JSON.stringify(before)) : null;
  const next = { id, rule: x.rule.id, period: x.period, st: 'done', on: TODAY, at: Date.now(), by: DB.me, note: '', file: null, ...(prev || {}), ...patch };
  commit(prev ? 'update' : 'create', '財務節奏', x.title + ' · ' + label, () => {
    DB.finRuns = (DB.finRuns || []).filter(r => r.id !== id).concat([next]);
    return effects || [];
  }, () => {
    DB.finRuns = (DB.finRuns || []).filter(r => r.id !== id).concat(prev ? [prev] : []);
    render();
  });
}
function frUndoRun(x) {
  if (!isOwner()) return deny();
  const prev = (DB.finRuns || []).find(r => r.id === x.key);
  if (!prev) return;
  const copy = JSON.parse(JSON.stringify(prev));
  commit('delete', '財務節奏', x.title + ' · 取消完成', () => {
    DB.finRuns = DB.finRuns.filter(r => r.id !== x.key);
    return ['回到未完成'];
  }, () => {
    DB.finRuns = DB.finRuns.filter(r => r.id !== x.key).concat([copy]);
    render();
  });
}
function frCheckDone(x) {
  const d = S.fr.draft[x.key] || {};
  const on = frIso(d.on) ? d.on : TODAY;
  S.fr.open = '';
  frPutRun(x, { st: 'done', on, note: String(d.note || '').trim().slice(0, 500) }, '打勾完成', [`${frMd(on)} 完成`, '節奏表已更新']);
}
function frSkip(x) {
  const d = S.fr.draft[x.key] || {};
  const why = String(d.skip || '').trim();
  if (!why) return toast('寫一句為什麼這一期跳過');
  S.fr.open = '';
  frPutRun(x, { st: 'skipped', note: why.slice(0, 500), file: null }, '這一期跳過', ['留下原因，紀錄看得到']);
}
/** 紙本寄件（F-02-b）：寫進原本的月結寄件紀錄，月結頁與鎖帳檢查讀的是同一份。 */
function frMarkMailed(x) {
  const m = frEndMonth(x.rule.freq, x.period);
  const picked = [...root.querySelectorAll('input[data-fr-mail="' + CSS.escape(x.key) + '"]:checked')].map(el => el.value);
  if (!picked.length) return toast('勾選這次寄出的紙本憑證');
  const d = S.fr.draft[x.key] || {};
  const sentOn = frIso(d.on) ? d.on : TODAY;
  const note = String(d.note || '').trim().slice(0, 200);
  S.fr.open = '';
  finEditPeriod(m, `紙本憑證寄出 ${picked.length} 張`, rec => {
    const batches = Array.isArray(rec.mailing.batches) ? rec.mailing.batches : [];
    rec.mailing = { ...rec.mailing, batches: [...batches, { sentOn, txns: picked, by: DB.me, at: Date.now(), ...(note ? { note } : {}) }] };
  }, [`${picked.length} 張紙本憑證標記為 ${sentOn} 寄出`, '節奏表與月結檢查讀同一份紀錄']);
}
/** 上傳：沿用收件匣的檔案路徑（cfReadFile：R2、5 MB、JPG／PNG／WEBP／PDF）。401 上傳後先待確認，其他傳了就完成。 */
async function frUpload(x, file) {
  if (!isOwner()) return deny();
  S.fr.busy = x.key;
  // 上一次失敗的那一行先拿掉（重試或換檔）
  if (S.fr.upErr && S.fr.upErr.key === x.key) S.fr.upErr = null;
  render();
  try {
    const meta = await cfReadFile(file);
    const vat = x.rule.sys === 'vat';
    S.fr.busy = '';
    frPutRun(x, { st: vat ? 'uploaded' : 'done', on: TODAY, file: meta }, vat ? '上傳 401 表' : '上傳完成', [vat ? '填好數字、看過差異再按「確認數字並完成」' : '傳了就完成', '節奏表已更新']);
  } catch (e) {
    S.fr.busy = '';
    // 第 26 輪 26b：失敗不再只閃一個 toast——在上傳區原處留一行錯誤＋重試（重試傳同一個檔）。
    // 檔案大小、格式這類可以照著改的訊息照實寫；伺服器或連線的錯誤用一般說法。
    const msg = e && /5 MB|JPG|PNG|WEBP|PDF|已取消/.test(String(e.message || '')) ? e.message : '上傳沒有成功，請再試一次';
    S.fr.upErr = { key: x.key, msg, file };
    render();
  }
}
const FR_VAT_FIELDS = [
  ['sales', '銷售額（未稅）'],
  ['salesTax', '銷項稅額'],
  ['purchase', '進項金額（未稅）'],
  ['purchaseTax', '進項稅額'],
  ['payable', '本期應納（退）稅額']
];
/** 401：數字寫進那個雙數月的月結紀錄（finVatRows 讀它做勾稽），完成紀錄同一筆命令寫進節奏。 */
function frVatConfirm(x) {
  if (!isOwner()) return deny();
  const m = x.period;
  const d = (S.fr.draft[x.key] = S.fr.draft[x.key] || {});
  // 以畫面上目前的欄位值為準（剛打完、還沒離開的那一格也算）。
  root.querySelectorAll('[data-fr-insp="' + CSS.escape(x.key) + '"] input[data-fr-vatk]').forEach(el => (d[el.getAttribute('data-fr-vatk')] = el.value));
  const rec0 = finPeriodRec(m);
  const vat0 = (rec0 && rec0.vat) || {};
  const num = v => (String(v ?? '').trim() === '' ? null : Math.round(Number(v)));
  const next = {};
  FR_VAT_FIELDS.forEach(([k]) => (next[k] = num(d[k] !== undefined ? d[k] : vat0[k])));
  if (Object.values(next).some(v => v != null && !Number.isFinite(v))) return toast('請填數字');
  if (next.sales == null && next.purchase == null) return toast('至少填銷售額或進項金額');
  if (!x.run || !x.run.file) return toast('先上傳這一期的 401 表');
  const existed = !!rec0;
  const beforePeriod = existed ? JSON.parse(JSON.stringify(rec0)) : null;
  const runPrev = JSON.parse(JSON.stringify(x.run));
  commit('update', '財務節奏', x.title + ' · 確認數字並完成', () => {
    const rec = finEnsurePeriod(m);
    rec.vat = { ...rec.vat, ...next, by: DB.me, at: Date.now() };
    DB.finRuns = DB.finRuns.map(r => (r.id === x.key ? { ...r, st: 'done', on: TODAY, at: Date.now(), by: DB.me } : r));
    return ['401 數字已存，月結的勾稽差異表同步更新', '差異原因在月結 › 401 勾稽寫'];
  }, () => {
    if (beforePeriod) Object.assign(finPeriodRec(m), beforePeriod);
    else DB.periods = DB.periods.filter(p => p.id !== m);
    DB.finRuns = DB.finRuns.map(r => (r.id === x.key ? runPrev : r));
    render();
  });
}
/** 規則：只有負責人能新增與修改（Owner #24）。內建規則只能改標題、期限、負責、提醒與停用。 */
function frSaveRule() {
  if (!isOwner()) return deny();
  const f = S.fr.rule;
  if (!f) return;
  const t = String(f.t || '').trim();
  if (!t) return toast('事項要有名稱');
  const builtin = FR_BUILTIN_IDS.has(f.id);
  const base = builtin ? FR_BUILTIN.find(b => b.id === f.id) : null;
  const freq = builtin ? base.freq : FR_FREQ[f.freq] ? f.freq : 'monthly';
  const how = builtin ? base.how : f.how === 'upload' ? 'upload' : 'check';
  const max = freq === 'weekly' ? 7 : 31;
  const row = {
    id: f.id || nid('FR'),
    t: t.slice(0, 120),
    freq,
    day: Math.max(1, Math.min(max, Math.round(Number(f.day)) || (freq === 'weekly' ? 5 : 10))),
    offset: freq === 'weekly' ? 0 : Math.max(0, Math.min(3, Math.round(Number(f.offset)) || 0)),
    how,
    sys: builtin ? base.sys : '',
    owner: f.owner === '*' ? '*' : DB.people[f.owner] ? f.owner : 'yz',
    remind: Math.max(0, Math.min(30, Math.round(Number(f.remind)) || 0)),
    active: f.active !== false,
    order: Number(f.order) || 0,
    note: String(f.note || '').slice(0, 300),
    // 建立日（伺服器以 created_at 為準）：自訂規則從這一天之後到期的期間才列。
    ...(builtin ? {} : { since: frIso(f.since) ? f.since : TODAY })
  };
  const prev = (DB.finRhythms || []).find(r => r.id === row.id);
  const copy = prev ? JSON.parse(JSON.stringify(prev)) : null;
  S.fr.rule = null;
  commit(prev || builtin ? 'update' : 'create', '財務節奏規則', row.t.replace('{期}', ''), () => {
    DB.finRhythms = (DB.finRhythms || []).filter(r => r.id !== row.id).concat([row]);
    return [frRuleText(row) + ' · ' + FR_HOW[row.how].label, row.active ? '節奏表已更新' : '已停用，不會再列出'];
  }, () => {
    DB.finRhythms = (DB.finRhythms || []).filter(r => r.id !== row.id).concat(copy ? [copy] : []);
    render();
  });
}
/** 只有自訂規則能刪（內建的用停用）；做過的每期紀錄留著。 */
function frDeleteRule(id) {
  if (!isOwner() || FR_BUILTIN_IDS.has(id)) return deny();
  const prev = (DB.finRhythms || []).find(r => r.id === id);
  if (!prev) return;
  const copy = JSON.parse(JSON.stringify(prev));
  S.fr.rule = null;
  S.fr.insp = '';
  commit('delete', '財務節奏規則', String(prev.t || '').replace('{期}', ''), () => {
    DB.finRhythms = DB.finRhythms.filter(r => r.id !== id);
    return ['規則已刪除，過去的完成紀錄保留'];
  }, () => {
    DB.finRhythms = DB.finRhythms.filter(r => r.id !== id).concat([copy]);
    render();
  });
}

/* ------------------------------------------------------------------ */
/* 表格（F-01）                                                        */
/* ------------------------------------------------------------------ */
const FR_GROUPS = () => [
  { k: 'late', label: '逾期' },
  { k: 'week', label: `本週（${frMd(frMonday(TODAY))}–${frMd(frAdd(frMonday(TODAY), 6))}）` },
  { k: 'month', label: '本月' },
  { k: 'quarter', label: '本季與半年' },
  { k: 'done', label: '已完成' }
];
const FR_CHIPS = [
  ['all', '全部', () => true],
  ['mine', '我的', x => x.rule.owner === DB.me || x.rule.owner === '*'],
  ['upload', '要上傳', x => x.rule.how === 'upload'],
  ['check', '要打勾', x => x.rule.how === 'check'],
  ['system', '系統判斷', x => x.rule.how === 'system']
];
function frFilter(list, f = S.fr) {
  const chip = (FR_CHIPS.find(c => c[0] === f.chip) || FR_CHIPS[0])[2];
  const q = String(f.q || '').trim().toLowerCase();
  return list.filter(x => chip(x) && (!f.freq || x.rule.freq === f.freq) && (!f.who || x.rule.owner === f.who) && (!q || (x.title + ' ' + (x.rule.note || '')).toLowerCase().includes(q)));
}
function frRows() {
  const all = frInstances().map(x => ({ ...x, group: frGroup(x) }));
  const rank = { late: 0, week: 1, month: 2, quarter: 3, done: 4 };
  all.sort((a, b) => rank[a.group] - rank[b.group] || (a.group === 'done' ? (b.doneOn || '').localeCompare(a.doneOn || '') : a.due.localeCompare(b.due)) || a.title.localeCompare(b.title));
  return all;
}
/** V29：寄紙本這種系統判斷的列，現在打不了勾時回一句原因（方框畫成不可用，展開也寫這句）；可以打勾回 ''。 */
function frBoxLock(x) {
  if (x.rule.sys !== 'mail' || x.done || x.skipped || !x.judge || (x.judge.todo || []).length) return '';
  const m = frEndMonth(x.rule.freq, x.period);
  return `${Number(String(m).slice(5))} 月還沒過完，月底後才知道要寄哪些紙本憑證，現在還不能打勾`;
}
function frBox(x) {
  const lock = frBoxLock(x);
  if (lock) return `<span class="fr-box dis" title="${esc(lock)}" data-fr-lock aria-hidden="true"></span>`;
  return `<span class="fr-box${x.done ? ' on' : x.skipped ? ' skip' : ''}" aria-hidden="true">${x.done ? svg('check', 12) : x.skipped ? svg('skip', 11) : ''}</span>`;
}
function frEvidenceCell(x) {
  const e = frEvidence(x);
  if (e.bar != null) return `<span class="fr-bar" title="${esc(e.text)}"><i style="width:${e.bar}%"></i></span><span class="fr-pct">${e.bar}%</span>`;
  const go = e.go
    ? `<button class="fr-go" type="button" ${bind('click', event => {
        event.stopPropagation();
        e.go();
      })}>${svg('arrowRight', 11)} ${esc(e.goLabel || '去處理')}</button>`
    : '';
  return `<span class="fr-ev">${e.ic ? svg(e.ic, 12) : ''}<span>${esc(e.text || '')}</span></span>${go}`;
}
const FR_COLS = [
  { k: 'box', label: '', type: 'html', w: '28px', get: x => frBox(x) },
  { k: 'title', label: '事項', type: 'text', get: x => x.title, sub: x => (x.rule.freq === 'weekly' || String(x.rule.t || '').includes('{期}') ? '' : frKeyLabel(x.rule.freq, x.period)) },
  { k: 'freq', label: '頻率', type: 'tags', w: '72px', opt: true, get: x => FR_FREQ[x.rule.freq] },
  { k: 'due', label: '期限', type: 'date', w: '64px', get: x => x.due, tone: x => (!x.done && !x.skipped && x.due < TODAY ? 'danger' : '') },
  { k: 'how', label: '怎麼完成', type: 'icon', w: '150px', get: x => ({ ic: FR_HOW[x.rule.how].ic, label: frHowLabel(x) }) },
  { k: 'who', label: '負責', type: 'html', w: '96px', opt: true, get: x => (x.rule.owner === '*' ? '<span class="ssot-dim">全員</span>' : ssotCell({ type: 'person', get: () => x.rule.owner }, x, 'frMaster')) },
  { k: 'st', label: '狀態', type: 'status', w: '96px', get: x => frStatus(x) },
  { k: 'ev', label: '證據／進度', type: 'html', opt: true, get: x => frEvidenceCell(x) }
];

/** 打勾類在列內展開（F-02-b）。 */
function frAfter(x, span) {
  if (S.fr.open !== x.key) return '';
  const d = (S.fr.draft[x.key] = S.fr.draft[x.key] || {});
  const set = k => bind('input', (event, element) => (d[k] = element.value));
  const btn = (label, fn, cls) => `<button class="btn sm ${cls || ''}" type="button" ${bind('click', event => {
    event.stopPropagation();
    fn();
  })}>${label}</button>`;
  let body = '';
  if (x.done || x.skipped) {
    const who = x.run ? person(x.run.by) : '';
    body = `<div class="fr-x-done">${svg(x.done ? 'checkCircle' : 'skip', 13)}<span>${x.skipped ? '這一期跳過：' + esc(x.run.note || '') : x.run ? `${esc(frMd(x.doneOn))} 由 ${esc(who)} 完成${x.run.note ? ' · ' + esc(x.run.note) : ''}` : esc((x.judge && x.judge.text) || '已完成')}</span>${
      x.run ? btn(svg('undo', 12) + ' 取消完成', () => frUndoRun(x)) : ''
    }</div>`;
  } else if (x.rule.sys === 'mail') {
    const j = x.judge;
    const m = frEndMonth(x.rule.freq, x.period);
    const batches = ((typeof finPeriodRec === 'function' && finPeriodRec(m)?.mailing?.batches) || []).slice().reverse();
    const list = (j.todo || [])
      .map(
        t => `<label class="fr-mail"><input type="checkbox" checked value="${esc(t.id)}" data-fr-mail="${esc(x.key)}" aria-label="${esc(t.t)}"><span class="fr-mail-d">${esc(String(t.d || '').slice(5))}</span><span class="fr-mail-t">${esc(t.t)}</span><span class="ssot-tag">${esc(
          (t.v || []).find(v => FIN_PAPER.includes(v)) || '紙本'
        )}</span><span class="ssot-money">${esc(nt(Math.abs(t.amt || 0)))}</span></label>`
      )
      .join('');
    body = j.todo && j.todo.length
      ? `<div class="fr-x-h">勾選這次寄出的紙本憑證</div><div class="fr-mails">${list}</div>
        <div class="fr-x-f"><label>寄出日期 <input type="date" class="om-in" value="${esc(d.on || TODAY)}" aria-label="寄出日期" ${set('on')}></label>
        <label class="grow">寄件備註 <input type="text" class="om-in" maxlength="200" value="${esc(d.note || '')}" placeholder="中華郵政 掛號 12345（選填）" aria-label="寄件備註" ${set('note')}></label>
        ${btn('取消', () => {
          S.fr.open = '';
          render();
        })}${btn(svg('check', 12) + ` 標記已寄出（${j.todo.length} 張）`, () => frMarkMailed(x), 'pri')}</div>`
      : `<div class="fr-x-done" ${frBoxLock(x) ? 'data-fr-lock-why' : ''}>${svg(frBoxLock(x) ? 'clock' : 'inbox', 13)}<span>${esc(frBoxLock(x) || j.text)}</span></div>`;
    if (batches.length) body += `<div class="fr-batches">${batches.map(b => `<span>${esc(b.sentOn)} 寄出 ${b.txns.length} 張 · ${esc(person(b.by))}${b.note ? ' · ' + esc(b.note) : ''}</span>`).join('')}</div>`;
  } else {
    body = `<div class="fr-x-f"><label>完成日期 <input type="date" class="om-in" value="${esc(d.on || TODAY)}" aria-label="完成日期" ${set('on')}></label>
      <label class="grow">備註 <input type="text" class="om-in" maxlength="500" value="${esc(d.note || '')}" placeholder="選填，例如：對照上月 6 筆固定支出" aria-label="備註" ${set('note')}></label>
      ${btn('取消', () => {
        S.fr.open = '';
        render();
      })}${btn(svg('check', 12) + ' 完成', () => frCheckDone(x), 'pri')}</div>
      <div class="fr-x-f fr-x-skip"><label class="grow">這一期不用做？ <input type="text" class="om-in" maxlength="200" value="${esc(d.skip || '')}" placeholder="寫一句原因" aria-label="跳過原因" ${set('skip')}></label>${btn(svg('skip', 12) + ' 跳過這一期', () => frSkip(x))}</div>`;
  }
  return `<tr class="fr-x"><td colspan="${span}"><div class="fr-x-in">${body}</div></td></tr>`;
}

function frOnRow(x, how) {
  S.fr.sel = x.key;
  if (how && how.open) {
    S.fr.rule = null;
    if (x.rule.how === 'check' && !x.rule.sys) {
      S.fr.open = S.fr.open === x.key ? '' : x.key;
      S.fr.insp = '';
    } else if (x.rule.sys === 'mail') {
      S.fr.open = S.fr.open === x.key ? '' : x.key;
      S.fr.insp = '';
    } else {
      S.fr.open = '';
      S.fr.insp = x.key;
    }
  }
  render();
}

function frMaster() {
  const rows = frRows();
  const shown = frFilter(rows).filter(x => x.group !== 'done' || S.fr.allDone || frFilter(rows).filter(y => y.group === 'done').indexOf(x) < 2);
  const left = rows.filter(x => x.group !== 'done');
  const cnt = g => rows.filter(x => x.group === g).length;
  const doneAll = cnt('done');
  const groups = FR_GROUPS().map(g => (g.k === 'done' && doneAll > 2 && !S.fr.allDone ? { ...g, label: `已完成（顯示最近 2 筆，共 ${doneAll}）` } : g));
  const people = [...new Set(frRules().map(r => r.owner).filter(Boolean))];
  const filters = ssotFilters({
    id: 'frMaster',
    chips: FR_CHIPS.map(([k, label]) => ({ label, count: k === 'all' ? null : frFilter(rows, { ...S.fr, chip: k }).filter(x => x.group !== 'done').length, on: S.fr.chip === k, onClick: () => frSet('chip', k) })),
    drops: [
      { label: '頻率', value: S.fr.freq, valueLabel: FR_FREQ[S.fr.freq], options: [{ v: '', label: '全部' }, ...FR_FREQ_ORDER.map(f => ({ v: f, label: FR_FREQ[f] }))], onPick: v => frSet('freq', v) },
      { label: '負責', value: S.fr.who, valueLabel: S.fr.who === '*' ? '全員' : S.fr.who ? person(S.fr.who) : '', options: [{ v: '', label: '全部' }, ...people.map(k => ({ v: k, label: k === '*' ? '全員' : person(k) }))], onPick: v => frSet('who', v) }
    ],
    search: { value: S.fr.q, placeholder: '搜尋', onInput: v => frSet('q', v) }
  });
  const sel = rows.find(x => x.key === S.fr.insp);
  const side = S.fr.rule ? frRuleEditor() : S.fr.insp === '__rules' ? frRuleList() : sel ? frInspector(sel) : '';
  const table =
    S.fr.view === 'cal'
      ? frCalendar(rows)
      : ssotTable({
          id: 'frMaster',
          label: '財務節奏',
          cols: FR_COLS,
          rows: shown,
          groups,
          selected: S.fr.sel,
          compact: !!side,
          empty: '沒有符合篩選的事項',
          after: frAfter,
          onRow: frOnRow
        });
  const pill = (g, label, tone) => (cnt(g) ? `<span class="ssot-st ${tone}">${label} ${cnt(g)}</span>` : '');
  const ym = TODAY.slice(0, 4) + ' 年 ' + Number(TODAY.slice(5, 7)) + ' 月 · 今天 ' + frMd(TODAY) + '（' + '日一二三四五六'[new Date(frMs(TODAY)).getUTCDay()] + '）';
  const seg = `<span class="ssot-seg fr-view" role="tablist" aria-label="檢視">${[
    ['table', '表格'],
    ['cal', '月曆']
  ]
    .map(([k, l]) => `<button type="button" role="tab" aria-selected="${S.fr.view === k}" class="${S.fr.view === k ? 'on' : ''}" ${bind('click', () => frSet('view', k))}>${l}</button>`)
    .join('')}</span>`;
  return `<div class="ssot-split fr-page${side ? ' open' : ''}" data-fr-page><div class="ssot-main">
    <div class="om-head"><div><div class="ssot-cap">${esc(ym)}</div><h3 class="om-title">${left.length ? `這個月要做的事，還差 ${left.length} 件` : '這個月要做的事都完成了'}</h3>
      <div class="fr-pills">${pill('late', '逾期', 'danger')}${pill('week', '本週到期', 'warn')}${pill('month', '本月', 'pri')}${pill('quarter', '本季', 'info')}${pill('done', '已完成', 'ok')}</div></div>
      <div class="fr-acts">${seg}<button class="btn sm" type="button" ${bind('click', () => {
        S.fr.rule = null;
        S.fr.insp = S.fr.insp === '__rules' ? '' : '__rules';
        render();
      })}>${svg('pen', 12)} 編輯規則</button><button class="btn pri sm" type="button" ${bind('click', () => frEditRule(''))}>${svg('plus', 13)} 新增事項</button></div></div>
    ${filters}${table}${S.fr.view === 'table' && typeof kbdHint === 'function' ? kbdHint([['J／K', '上下一列'], ['Enter', '打開'], ['⇧F10', '動作']]) : ''}
    ${S.fr.view === 'table' && doneAll > 2 ? `<button class="fr-more" type="button" ${bind('click', () => frSet('allDone', !S.fr.allDone))}>${S.fr.allDone ? '只顯示最近 2 筆已完成' : `顯示全部已完成（${doneAll}）`}</button>` : ''}
  </div>${side}</div>`;
}
function frSet(k, v) {
  S.fr[k] = v;
  render();
}

/** 月曆（次要視圖）：這個月每天到期的事，看得出哪幾天擠在一起。 */
function frCalendar(rows) {
  const m = TODAY.slice(0, 7);
  const first = m + '-01';
  const start = frMonday(first);
  const days = Array.from({ length: 42 }, (_, i) => frAdd(start, i)).filter((d, i) => i < 35 || d.slice(0, 7) === m);
  const byDay = {};
  frFilter(rows).forEach(x => (byDay[x.due] = byDay[x.due] || []).push(x));
  return `<div class="fr-cal" role="grid" aria-label="月曆">${['一', '二', '三', '四', '五', '六', '日'].map(w => `<div class="fr-cal-h">週${w}</div>`).join('')}${days
    .map(
      d => `<div class="fr-cal-d${d.slice(0, 7) !== m ? ' out' : ''}${d === TODAY ? ' today' : ''}"><span class="fr-cal-n">${Number(d.slice(8))}</span>${(byDay[d] || [])
        .map(x => {
          const s = frStatus(x);
          return `<button type="button" class="fr-cal-i ${s.tone}" title="${esc(x.title + ' · ' + s.label)}" ${bind('click', () => frOnRow(x, { open: true }))}>${esc(x.title)}</button>`;
        })
        .join('')}</div>`
    )
    .join('')}</div>`;
}

/* ------------------------------------------------------------------ */
/* 檢查器（F-02）                                                      */
/* ------------------------------------------------------------------ */
function frHistory(rule) {
  return (DB.finRuns || [])
    .filter(r => r.rule === rule.id && r.st !== 'uploaded')
    .map(r => {
      const due = frDue(rule, r.period);
      const late = r.st === 'done' && r.on ? frDiff(r.on, due) : 0;
      return { ...r, due, late };
    })
    .sort((a, b) => String(b.period).localeCompare(String(a.period)));
}
function frInspector(x) {
  const r = x.rule;
  const s = frStatus(x);
  const kv = (label, html) => (html ? `<dt>${esc(label)}</dt><dd>${html}</dd>` : '');
  const hist = frHistory(r);
  const last = hist.find(h => h.st === 'done' && h.id !== x.key);
  const onTime = hist.filter(h => h.st === 'done');
  const rate = onTime.length ? Math.round((onTime.filter(h => h.late <= 0).length / onTime.length) * 100) : null;
  const btn = (label, fn, cls) => `<button class="btn sm ${cls || ''}" type="button" ${bind('click', () => fn())}>${label}</button>`;
  let main = '';
  if (r.how === 'upload') {
    const f = x.run && x.run.file;
    const busy = S.fr.busy === x.key;
    const file = f
      ? `<div class="fr-file">${svg('file', 16)}<div><b>${esc(f.name || '檔案')}</b><small>${esc([f.at, f.by ? person(f.by) : ''].filter(Boolean).join(' · '))}</small></div>${btn('預覽', () => cfOpenFile(f, { kind: 'rhythm', label: '回到財務節奏' }))}</div>`
      : `<div class="fr-drop${busy ? ' busy' : ''}" ${bind('dragover', event => {
          event.preventDefault();
          event.currentTarget.classList.add('over');
        })} ${bind('dragleave', event => event.currentTarget.classList.remove('over'))} ${bind('drop', event => {
          event.preventDefault();
          const file0 = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
          if (file0) frUpload(x, file0);
        })}>${svg('upload', 18)}<span>${busy ? '上傳中…' : '把檔案拖進來，或'}</span>${busy ? '' : btn('選檔案', () => cfPick(false, file0 => frUpload(x, file0)), 'pri')}<small>JPG、PNG、WEBP、PDF，5 MB 以內</small></div>`;
    const upErr = !busy && S.fr.upErr && S.fr.upErr.key === x.key ? S.fr.upErr : null;
    const errLine = upErr && typeof ssotLoadErr === 'function' ? ssotLoadErr(upErr.msg, upErr.file ? () => frUpload(x, upErr.file) : null, 'data-fr-up-err') : '';
    main += `<div class="fr-sec"><div class="fr-sec-h">上傳的檔</div>${file}${errLine}${f && !x.done ? btn(svg('refresh', 12) + ' 換一個檔', () => cfPick(false, file0 => frUpload(x, file0))) : ''}</div>`;
    if (r.sys === 'vat') main += frVatBlock(x);
    else if (r.sys === 'bank' && !x.done) main += `<div class="fr-sec fr-dim">銀行明細 CSV 在「對帳」匯入；匯入這個月的明細也算完成。${btn(svg('arrowRight', 12) + ' 去對帳匯入', () => cfGo('recon'))}</div>`;
  } else if (x.judge) {
    const j = x.judge;
    const checks = (j.checks || [])
      .map(c => `<div class="fr-chk${c.ok ? ' ok' : ''}">${svg(c.ok ? 'checkCircle' : 'dot', 12)}<span>${esc(c.l)}</span><em>${c.inverse ? (c.of ? '還有 ' + c.of : '—') : c.of ? c.n + '/' + c.of : esc(c.empty || '—')}</em></div>`)
      .join('');
    main += `<div class="fr-sec"><div class="fr-sec-h">判斷依據</div><p class="fr-why">${esc(j.text || '')}</p>${j.bar ? `<span class="fr-bar wide"><i style="width:${j.of ? Math.round((j.n / j.of) * 100) : 0}%"></i></span>` : ''}${
      checks ? `<div class="fr-chks">${checks}</div>` : ''
    }${j.go ? `<div class="fr-row">${btn(svg('arrowRight', 12) + ' 去處理 · ' + esc(j.goLabel || ''), () => j.go(), x.done ? '' : 'pri')}</div>` : ''}</div>`;
  }
  const done = x.done || x.skipped;
  const foot =
    r.how === 'upload' && !done && r.sys !== 'vat'
      ? `<div class="fr-row">${btn('晚點再說', () => frSet('insp', ''))}</div>`
      : x.run && done
        ? `<div class="fr-row">${btn(svg('undo', 12) + ' 取消完成', () => frUndoRun(x))}</div>`
        : '';
  const skip =
    !done && r.how !== 'system'
      ? `<details class="fr-skip"><summary>這一期不用做？</summary><div class="fr-row"><input type="text" class="om-in" maxlength="200" placeholder="寫一句原因" aria-label="跳過原因" ${bind('input', (event, element) => {
          (S.fr.draft[x.key] = S.fr.draft[x.key] || {}).skip = element.value;
        })}>${btn(svg('skip', 12) + ' 跳過', () => frSkip(x))}</div></details>`
      : '';
  const histHtml = hist.length
    ? `<div class="fr-sec"><div class="fr-sec-h">紀錄${rate != null ? ` · 準時率 ${rate}%` : ''}</div><div class="fr-hist">${hist
        .slice(0, 8)
        .map(h => `<span>${esc(frKeyLabel(r.freq, h.period))}</span><span>${h.st === 'skipped' ? '跳過' : esc(frMd(h.on)) + ' 完成'}</span><span class="${h.late > 0 ? 'late' : ''}">${h.st === 'skipped' ? esc(h.note || '') : h.late > 0 ? '晚 ' + h.late + ' 天' : '準時'}</span>`)
        .join('')}</div></div>`
    : '';
  return `<aside class="ssot-insp fr-insp" aria-label="檢查器" data-fr-insp="${esc(x.key)}">
    ${typeof uiInspHead === 'function'
      ? // 第 49 輪 C-15：檢查器標題列共用一個函式——麵包屑、右上 ⋯（同一份動作）、關閉固定在右上
        `<div class="ssot-insp-crumb">${uiInspHead({ icon: FR_HOW[r.how].ic, crumb: '財務節奏 · ' + FR_HOW[r.how].label, obj: { ty: 'finrhythm', id: x.key }, close: () => frSet('insp', '') })}</div>`
      : `<div class="ssot-insp-crumb">${svg(FR_HOW[r.how].ic, 12)} 財務節奏 · ${esc(FR_HOW[r.how].label)}<button class="btn sm" type="button" aria-label="關閉檢查器" ${bind('click', () => frSet('insp', ''))}>${svg('x', 13)}</button></div>`}
    <h4>${esc(x.title)}</h4>
    <div class="fr-chips"><span class="ssot-st ${s.tone}">${esc(s.label)}</span><span class="ssot-tag">${esc(frMd(x.due))} 前</span><span class="ssot-tag">${esc(FR_FREQ[r.freq])}</span></div>
    <dl class="ssot-kv">${kv('規則', esc(frRuleText(r)) + ` <button class="fr-link" type="button" ${bind('click', () => frEditRule(r.id))}>${svg('pen', 11)} 改規則</button>`)}${kv(
      '負責',
      r.owner === '*' ? '全員' : esc(person(r.owner || 'yz'))
    )}${kv('上次', last ? esc(frKeyLabel(r.freq, last.period) + ' · ' + frMd(last.on) + ' 完成（' + (last.late > 0 ? '晚 ' + last.late + ' 天' : '準時') + '）') : '')}${kv('說明', esc(r.note || ''))}</dl>
    ${main}${foot}${skip}${histHtml}
  </aside>`;
}
/** 這兩個月的帳：銷售額看帳本收入（不含代收代付），稅額與進項看匯入的發票；沒有發票就是 null（未匯入）。 */
function frVatOurs(m) {
  const ms = frMonthsOf('bimonthly', m);
  const inMs = d => ms.includes(String(d || '').slice(0, 7));
  const inv = dir => (DB.invoices || []).filter(i => inMs(i.d) && i.dir === dir && i.st !== 'void');
  const sum = (list, k) => (list.length ? list.reduce((a, i) => a + (Number(i[k]) || 0), 0) : null);
  return {
    sales: (DB.txns || []).filter(t => inMs(t.d) && t.amt > 0 && !t.pass).reduce((a, t) => a + t.amt, 0),
    salesTax: sum(inv('sales'), 'tax'),
    purchase: sum(inv('purchase'), 'net'),
    purchaseTax: sum(inv('purchase'), 'tax')
  };
}
function frVatDiff(val, our) {
  const filed = String(val ?? '').trim() === '' ? null : Number(val);
  return filed == null || our == null || !Number.isFinite(filed) ? null : filed - our;
}
function frVatDiffText(diff) {
  return diff == null ? '—' : diff ? (diff > 0 ? '+' : '') + nt(diff) : '一致';
}
function frVatDiffTd(val, our) {
  const diff = frVatDiff(val, our);
  return `<td class="ssot-money fr-vat-d${diff ? ' danger' : ''}">${esc(frVatDiffText(diff))}</td>`;
}
/** 就地更新一列的「差」（不重畫）。 */
function frVatDiffCell(tr, val, our) {
  const td = tr && tr.querySelector('.fr-vat-d');
  if (!td) return;
  const diff = frVatDiff(val, our);
  td.textContent = frVatDiffText(diff);
  td.classList.toggle('danger', !!diff);
}
/** 401：上傳檔＋數字（照檔案填，仍可手改）＋和帳並排、差異標紅＋「確認數字並完成」。 */
function frVatBlock(x) {
  const m = x.period;
  const vat = (finPeriodRec(m) && finPeriodRec(m).vat) || {};
  const d = (S.fr.draft[x.key] = S.fr.draft[x.key] || {});
  // 我們的帳：和月結的 401 勾稽同一套算法（finVatRows），但填數字之前就先算出來並排。
  const ours = typeof finVatRows === 'function' && finVatRows(m);
  const oursBy = frVatOurs(m);
  const rows = FR_VAT_FIELDS.map(([k, label]) => {
    const val = d[k] !== undefined ? d[k] : vat[k] ?? '';
    const our = oursBy[k];
    // 打字時只更新狀態與這一列的「差」，不整頁重畫：重畫會把焦點與還沒存的下一格吃掉。
    return `<tr data-fr-vat="${esc(k)}"><td>${esc(label)}</td><td>${
      x.done
        ? `<span class="ssot-money">${String(val).trim() === '' ? '—' : esc(nt(Number(val)))}</span>`
        : `<input type="number" class="om-in fr-num" data-fr-vatk="${esc(k)}" value="${esc(String(val))}" aria-label="${esc(label)}" ${bind('input', (event, element) => {
            d[k] = element.value;
            frVatDiffCell(element.closest('tr'), element.value, our);
          })}>`
    }</td><td class="ssot-money">${our == null ? '<span class="ssot-dim">—</span>' : esc(nt(our))}</td>${frVatDiffTd(val, our)}</tr>`;
  }).join('');
  const bad = (ours || []).filter(r => r.diff);
  return `<div class="fr-sec"><div class="fr-sec-h">401 表的數字 <span class="ssot-chip">照檔案填，可手改</span></div>
    <table class="fr-vat"><thead><tr><th></th><th>401 表</th><th>我們的帳</th><th>差</th></tr></thead><tbody>${rows}</tbody></table>
    ${bad.length ? `<div class="fr-warn">${svg('warn', 12)} ${bad.length} 列有差異，原因在月結 › 401 勾稽寫 <button class="fr-link" type="button" ${bind('click', () => (typeof finGoVat === 'function' ? finGoVat(m) : frGoClose(m)))}>開 401 勾稽</button></div>` : ''}
    ${x.done ? '' : `<div class="fr-row"><button class="btn sm pri" type="button" ${x.run && x.run.file ? '' : 'disabled'} ${bind('click', () => frVatConfirm(x))}>${svg('check', 12)} 確認數字並完成</button><button class="btn sm" type="button" ${bind('click', () => frSet('insp', ''))}>晚點再說</button></div>`}
  </div>`;
}

/* 規則編輯（F-01 ④）：在右側，不開新頁。 */
function frEditRule(id) {
  if (!isOwner()) return deny();
  const r = id ? frRule(id) : null;
  S.fr.insp = '';
  S.fr.rule = r
    ? { id: r.id, t: r.t, freq: r.freq, day: r.day, offset: r.offset, how: r.how, owner: r.owner || 'yz', remind: r.remind ?? 3, active: r.active !== false, order: r.order, note: r.note || '', since: r.since || '', builtin: !!r.builtin }
    : { id: '', t: '', freq: 'monthly', day: 25, offset: 0, how: 'check', owner: 'yz', remind: 3, active: true, order: 200 + (DB.finRhythms || []).length, note: '', builtin: false };
  render();
}
function frRuleEditor() {
  const f = S.fr.rule;
  const set = (k, rerender) => bind(rerender ? 'change' : 'input', (event, element) => {
    f[k] = element.type === 'checkbox' ? element.checked : element.value;
    if (rerender) render();
  });
  const sel = (k, opts, dis) => `<select class="om-in" aria-label="${esc(k)}" ${dis ? 'disabled' : ''} ${set(k, true)}>${opts.map(([v, l]) => `<option value="${esc(String(v))}" ${String(f[k]) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const weekly = f.freq === 'weekly';
  const days = weekly ? FR_WD.slice(1).map((l, i) => [i + 1, l]) : Array.from({ length: 31 }, (_, i) => [i + 1, i + 1 + ' 日']);
  const people = Object.keys(DB.people || {});
  const lock = f.builtin ? `<span class="ssot-lock">${svg('lock', 11)} 內建規則</span>` : '';
  return `<aside class="ssot-insp fr-insp" aria-label="規則" data-fr-rule="${esc(f.id || 'new')}">
    <div class="ssot-insp-crumb">${svg('pen', 12)} ${f.id ? '規則' : '新增事項'}<button class="btn sm" type="button" aria-label="關閉" ${bind('click', () => frSet('rule', null))}>${svg('x', 13)}</button></div>
    <h4>${esc(String(f.t || '新的財務事項').replace('{期}', ''))} ${lock}</h4>
    <div class="fr-form">
      <label>事項<input type="text" class="om-in" maxlength="120" value="${esc(f.t)}" placeholder="例如：確認本月固定支出都有入帳" aria-label="事項" ${set('t')}><small>寫 {期} 會換成那一期，例如「鎖定 {期}帳」→ 鎖定 9 月帳</small></label>
      <label>頻率${sel('freq', FR_FREQ_ORDER.map(k => [k, FR_FREQ[k]]), f.builtin)}</label>
      <label>期限<span class="fr-two">${weekly ? '' : sel('offset', [[0, '當期'], [1, '期間結束後下個月']])}${sel('day', days)}</span></label>
      <label>怎麼完成${f.builtin ? `<span class="fr-ro">${svg(FR_HOW[f.how].ic, 12)} ${esc(FR_HOW[f.how].label)}</span>` : sel('how', [['check', '打勾'], ['upload', '上傳']])}<small>系統判斷只有內建的幾件（鎖帳、收件匣、待歸帳、對外報告、信用檔案）</small></label>
      <label>負責${sel('owner', [...(f.id === 'FR-inbox' ? [['*', '全員']] : []), ...people.map(k => [k, person(k)])])}</label>
      <label>提醒<span class="fr-two"><input type="number" class="om-in" min="0" max="30" value="${esc(String(f.remind))}" aria-label="提醒天數" ${set('remind')}><span class="fr-dim">天前進訊號</span></span></label>
      <label>說明<input type="text" class="om-in" maxlength="300" value="${esc(f.note)}" aria-label="說明" ${set('note')}></label>
      <label class="fr-cb"><input type="checkbox" ${f.active === false ? '' : 'checked'} aria-label="啟用" ${set('active', true)}> 啟用（停用後不再列出，紀錄保留）</label>
    </div>
    <div class="fr-row"><button class="btn sm pri" type="button" ${bind('click', () => frSaveRule())}>${svg('check', 12)} 儲存</button><button class="btn sm" type="button" ${bind('click', () => frSet('rule', null))}>取消</button>${
      f.id && !f.builtin ? `<button class="btn sm fr-del" type="button" ${bind('click', () => frDeleteRule(f.id))}>${svg('trash', 12)} 刪除</button>` : ''
    }</div>
  </aside>`;
}
function frRuleList() {
  const list = frRules(true);
  return `<aside class="ssot-insp fr-insp" aria-label="規則">
    <div class="ssot-insp-crumb">${svg('pen', 12)} 財務節奏的規則 · ${list.length} 條<button class="btn sm" type="button" aria-label="關閉" ${bind('click', () => frSet('insp', ''))}>${svg('x', 13)}</button></div>
    <div class="fr-rules">${list
      .map(
        r => `<button type="button" class="fr-rule${r.active === false ? ' off' : ''}" ${bind('click', () => frEditRule(r.id))}><span>${esc(String(r.t).replace('{期}', ''))}</span><small>${esc(frRuleText(r))} · ${esc(FR_HOW[r.how].label)}${r.active === false ? ' · 已停用' : ''}</small></button>`
      )
      .join('')}</div>
    <div class="fr-row"><button class="btn sm pri" type="button" ${bind('click', () => frEditRule(''))}>${svg('plus', 12)} 新增事項</button></div>
  </aside>`;
}

/* ------------------------------------------------------------------ */
/* 掛上金流：節奏面（只有負責人）＋負責人的落點                            */
/* ------------------------------------------------------------------ */
// 分頁索引往後加，不插在前面：訊號、指令面板、其他模組的連結都還在用既有索引。
CF_TABS.push(['rhythm', '財務節奏']);
CF_FACES.unshift({ id: 'rhythm', nm: '節奏', sub: '每月 · 必做', from: CF_TABS.length - 1, len: 1 });
if (cfWb) cfWb.tabs = CF_TABS.map(t => t[1]);
/** 負責人打開金流＝財務節奏；成員照舊落在收件匣。 */
cfLanding = function () {
  return isOwner() ? cfIdx('rhythm') : cfIdx('inbox');
};
/** 節奏面成員整個看不到（Owner #25）：面切換器不畫它，深連結轉回收件匣。 */
cfPaintTabs = function () {
  const tabs = $('#tabs');
  if (!tabs) return;
  if (S.wb !== 'money') {
    tabs.classList.remove('cf-tabs');
    return;
  }
  const face = cfFace();
  S.cfFaceTab[face.id] = S.tab;
  tabs.classList.add('cf-tabs');
  const faces = CF_FACES.filter(f => f.id !== 'rhythm' || isOwner());
  tabs.innerHTML = `<div class="cf-faces" role="tablist" aria-label="金流">${faces
    .map(f => {
      const n = cfBadge(f.id);
      return `<button class="cf-face ${f.id === face.id ? 'on' : ''}" role="tab" aria-selected="${f.id === face.id}" data-cf-face="${f.id}" onclick="cfFaceGo('${f.id}')"><b>${f.nm}</b><small>${f.sub}</small>${n ? `<i class="cf-bdg">${n}</i>` : ''}</button>`;
    })
    .join('')}</div><div class="cf-subtabs" role="tablist" aria-label="${face.nm}">${Array.from({ length: face.len }, (_, i) => {
    const idx = face.from + i;
    return `<button class="tab ${S.tab === idx ? 'on' : ''}" role="tab" aria-selected="${S.tab === idx}" onclick="setTab(${idx})">${esc(cfTabLabel(CF_TABS[idx][0], CF_TABS[idx][1]))}</button>`;
  }).join('')}</div>`;
};
/** 節奏面的徽章：逾期的件數（設計 F-01 左樹的「!1」）。 */
const frBaseBadge = cfBadge;
cfBadge = function (face) {
  if (face === 'rhythm') return isOwner() ? frInstances().filter(x => !x.done && !x.skipped && x.due < TODAY).length : 0;
  return frBaseBadge(face);
};
const frBaseMoney = VIEWS.money;
VIEWS.money = tab => {
  if ((CF_TABS[tab] || [])[0] !== 'rhythm') return frBaseMoney(tab);
  if (!isOwner()) {
    setTimeout(() => cfGo('inbox'), 0);
    return '';
  }
  return frMaster();
};

/* 「怎麼完成」欄名 hover 看三種方式（F-02-b ③）。 */
const frBaseEnhance = enhanceView;
enhanceView = function () {
  frBaseEnhance();
  const th = root.querySelector('[data-ssot-tbl="frMaster"] th[data-col="how"]');
  if (th && !th.querySelector('.fr-tip')) {
    th.classList.add('fr-how-h');
    th.tabIndex = 0;
    th.insertAdjacentHTML(
      'beforeend',
      `<span class="fr-tip" role="tooltip"><b>怎麼完成</b>${Object.values(FR_HOW).map(h => `<span>${svg(h.ic, 12)}<em>${esc(h.label)}</em>${esc(h.hint)}</span>`).join('')}</span>`
    );
  }
};
