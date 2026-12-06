/* 引擎示範模組（只在 index.html?demo 載入）。照抄這個結構寫自己的模組。 */
(function () {
  'use strict';
  var UI = window.UI, S = UI.S, h = UI.h;
  var ST = [
    { value: 'Todo', label: '待辦', tone: 'neutral' }, { value: 'Doing', label: '進行', tone: 'info' },
    { value: 'Review', label: '審查', tone: 'violet' }, { value: 'Done', label: '完成', tone: 'ok' }
  ];

  function issues(node) {
    return S.issues.filter(function (i) { return !node || node === 'all' || i.p === node || (node === 'mine' && i.owner === S.me); });
  }
  function toneOf(st) { var o = ST.filter(function (x) { return x.value === st; })[0]; return o ? o.tone : 'neutral'; }

  var columns = [
    { key: 't', label: '工作', type: 'text', editable: true, width: 260 },
    { key: 'st', label: '狀態', type: 'select', options: ST, editable: true },
    { key: 'owner', label: '負責', type: 'person', editable: true },
    { key: 'due', label: '到期', type: 'date', editable: true },
    { key: 'ev', label: '佐證', type: 'number', editable: true, sum: true },
    { key: 'p', label: '專案', type: 'rel', get: function (r) { return r.p ? [{ ty: 'project', id: r.p }] : []; } }
  ];

  function issueDetail(rec) {
    return UI.detail({
      title: rec.t, eyebrow: rec.id, record: rec, id: rec.id, ent: '工作',
      onTitle: function (v) { rec.t = v; },
      fields: columns.slice(1, 5),
      tabs: [
        { id: 'sub', label: '子項', render: function () { return rec.sub && rec.sub.length ? UI.list({ id: 'sub', items: rec.sub.map(function (t, i) { return { id: rec.id + '-' + i, t: t }; }), row: function (x) { return { icon: 'dot', title: x.t }; } }) : UI.empty('沒有子項'); } },
        { id: 'act', label: '活動', render: function () { return UI.activity({ ty: 'issue', id: rec.id }); } }
      ]
    });
  }

  UI.register({
    id: 'demo',
    title: '示範',
    icon: 'flask-conical',
    defaultNode: 'all',
    badge: function () { return issues().filter(function (i) { return i.blocker; }).length || null; },
    tree: function () {
      return [
        { group: '工作', items: [
          { id: 'all', label: '全部工作', icon: 'layers', count: S.issues.length },
          { id: 'mine', label: '我的', icon: 'user', count: issues('mine').length }
        ] },
        { group: '專案', items: S.projects.map(function (p) { return { id: p.id, label: p.t, icon: 'folder', count: issues(p.id).length }; }) }
      ];
    },
    views: [
      { id: 'table', label: '表格', icon: 'table-2' }, { id: 'list', label: '清單', icon: 'list' }, { id: 'board', label: '看板', icon: 'square-kanban' },
      { id: 'cal', label: '日曆', icon: 'calendar' }, { id: 'time', label: '時間軸', icon: 'gantt-chart' }
    ],
    actions: function (ctx) {
      return [{ label: '新增工作', icon: 'plus', tonal: true, run: function (btn) { newIssue(btn, ctx.node); } }];
    },
    create: [{ label: '工作', icon: 'circle-dot', run: function (btn) { newIssue(btn); } }],
    commands: function (ctx) { return [{ label: '示範：問一句話', icon: 'message-circle', run: function () { UI.ask({ title: '忽略原因', label: '原因' }).then(function (v) { if (v) UI.toast('收到：' + v); }); } }]; },
    search: function () { return S.issues.map(function (i) { return { label: i.t, sub: i.id, icon: 'circle-dot', open: function () { UI.go('demo', i.p); UI.select({ ty: 'issue', id: i.id, label: i.t }); } }; }); },
    right: function (ctx) {
      return {
        context: function (el) {
          var blocked = issues(ctx.node).filter(function (i) { return i.blocker; });
          el.appendChild(UI.stats([{ label: '卡住', value: blocked.length, tone: blocked.length ? 'danger' : 'ok' }, { label: '未完成', value: issues(ctx.node).filter(function (i) { return i.st !== 'Done'; }).length }]));
          el.appendChild(UI.list({ id: 'blocked', items: blocked, empty: '沒有卡住的事', row: function (i) { return { icon: 'octagon-alert', tone: 'danger', title: i.t, sub: i.blocker }; }, onOpen: function (i) { UI.select({ ty: 'issue', id: i.id, label: i.t }); } }));
        }
      };
    },
    render: function (el, ctx) {
      var rows = issues(ctx.node);
      function openZoom(r, from) { ctx.select({ ty: 'issue', id: r.id, label: r.t }, { reveal: false }); ctx.zoom({ title: r.id, from: from, render: function (box) { box.appendChild(issueDetail(r)); }, onClose: function () { ctx.refresh(); } }); }
      function inspectIt(r) { ctx.inspect({ title: r.id, target: { ty: 'issue', id: r.id, label: r.t }, render: function () { return issueDetail(r); } }); }
      if (ctx.view === 'table') {
        el.appendChild(UI.table({
          id: 'demo-issues', caption: '工作', ent: '工作', columns: columns, rows: function () { return issues(ctx.node); }, onOpen: inspectIt,
          create: function (v) { var r = Object.assign({ id: UI.uid('ISS'), t: '', p: S.projects[0].id, st: 'Todo', owner: S.me, ev: 0, sub: [], rel: [], author: S.me }, v); S.issues.push(r); return r; }
        }));
      } else if (ctx.view === 'list') {
        el.appendChild(UI.list({ id: 'demo-list', items: rows, row: function (r) { return { icon: 'circle-dot', tone: toneOf(r.st), title: r.t, sub: r.id, meta: UI.date.md(r.due), person: r.owner }; }, onOpen: function (r, from) { openZoom(r, from); },
          actions: function (r) { return [{ icon: 'check', label: '完成', run: function () { var old = r.st; ctx.mutate({ ent: '工作', id: r.id, op: '完成', label: r.t, apply: function () { r.st = 'Done'; }, undo: function () { r.st = old; } }); } }]; } }));
      } else if (ctx.view === 'board') {
        el.appendChild(UI.board({
          id: 'demo-board', items: rows, columns: ST.map(function (s) { return { id: s.value, label: s.label, tone: s.tone }; }),
          columnOf: function (r) { return r.st; },
          card: function (r) { return { title: r.t, sub: r.id, person: r.owner, meta: UI.date.md(r.due) }; },
          onMove: function (r, to) { var old = r.st; ctx.mutate({ ent: '工作', id: r.id, op: '移動', label: r.t, refresh: false, apply: function () { r.st = to; }, undo: function () { r.st = old; } }); },
          onOpen: function (r, from) { UI.float({ title: r.id, from: from, render: function (box) { box.appendChild(issueDetail(r)); } }); }
        }));
      } else if (ctx.view === 'cal') {
        el.appendChild(UI.calendar({
          id: 'demo-cal', events: rows.filter(function (r) { return r.due; }).map(function (r) { return { id: r.id, date: r.due, label: r.t, tone: toneOf(r.st) }; }),
          onOpen: function (ev) { UI.open({ ty: 'issue', id: ev.id }); },
          onMove: function (ev, day) { var r = UI.find('issue', ev.id), old = r.due; ev.date = day; ctx.mutate({ ent: '工作', id: r.id, op: '改期', label: r.t, refresh: false, apply: function () { r.due = day; }, undo: function () { r.due = old; } }); },
          onCreate: function (day, from) { newIssue(from, ctx.node, day); }
        }));
      } else {
        el.appendChild(UI.timeline({
          rows: rows.map(function (r) { return { id: r.id, label: r.t, sub: r.id, bars: r.started || r.created ? [{ id: r.id, start: r.started || r.created, end: r.done || r.due || S.today, tone: toneOf(r.st), label: ST.filter(function (x) { return x.value === r.st; })[0].label }] : [], points: r.due ? [{ date: r.due, label: '到期' }] : [] }; }),
          onOpen: function (b, from, row) { UI.open({ ty: 'issue', id: row.id }, { from: from }); }
        }));
      }
    },
    spec: { summary: '引擎示範，不屬於提案。', decisions: [{ title: '換層方式', options: ['浮現', '縮放', '檢查器'], choice: '檢查器', why: '示範。' }] },
    coverage: [{ old: '示範分頁', where: '示範', status: 'done', note: '' }]
  });

  function newIssue(from, node, due) {
    UI.form({
      title: '新增工作', from: from, collection: 'issues', ent: '工作', idPrefix: 'ISS', defaults: { st: 'Todo', ev: 0, sub: [], rel: [] },
      fields: [
        { key: 't', label: '標題', required: true },
        { key: 'p', label: '專案', type: 'select', required: true, options: S.projects.map(function (p) { return { value: p.id, label: p.t }; }), value: node && node.indexOf('PRJ') === 0 ? node : S.projects[0].id },
        { key: 'owner', label: '負責', type: 'person', value: S.me },
        { key: 'due', label: '到期', type: 'date', value: due || '' }
      ]
    });
  }
})();
