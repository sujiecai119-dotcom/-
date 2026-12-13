/* 暖账 · 离线版交互层
 * 界面与交互完全对齐《暖账-记账软件UI设计方案.html》
 * 所有数据改为本地 IndexedDB（WLDB），不含任何示例用户数据。
 */
(function () {
  'use strict';
  var DB = window.WLDB;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var EMOJIS = ['🐶', '🐱', '🏋️', '✈️', '📚', '💊', '🎁', '🎨', '🐟', '🌱', '🚗', '🏖️', '💍', '👶', '🐣', '🎪', '🧘', '🎸', '☕', '🍰', '🥗', '🛠️', '📷', '🎓'];
  var AVATARS = ['👩', '👨', '🧑', '👧', '👦', '🐱', '🐶', '🌸', '🍀', '🌟', '🎨', '📷'];
  var EXP_CATS = [['🍜', '餐饮'], ['🚕', '交通'], ['🛍️', '购物'], ['🏠', '居住'], ['🎮', '娱乐'], ['☕', '其他']];
  var INC_CATS = [['💰', '工资'], ['🎁', '奖金'], ['📈', '理财'], ['🧧', '红包'], ['🏠', '租金'], ['💼', '兼职']];
  var TEAM_BASE_CATS = [['🍜', '餐饮'], ['🛒', '采购'], ['⛺', '装备'], ['🚐', '交通'], ['🏠', '场地'], ['☕', '其他']];
  var COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)'];
  var now = new Date();
  var S = {
    appMonth: { y: now.getFullYear(), m: now.getMonth() },
    profile: { avatar: '👩', name: '我' },
    customCats: [], budget: { total: 0, cats: {} },
    ledgers: [], members: {}, txs: {},
    currentTeam: null, quickKind: 'exp', teamPayCat: '🍜 餐饮',
    pickedEmoji: EMOJIS[0], nlEmoji: '🏕️', tsEmoji: '🏕️',
    notices: [], importSrc: 'wechat', importRows: []
  };
  function money(n) { return '¥' + Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function fmt(n) { return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function short(n) { return '¥' + Math.round(Number(n || 0)).toLocaleString('zh-CN'); }
  function monthText(y, m) { return y + ' 年 ' + (m + 1) + ' 月'; }
  function monthKey(y, m) { return y + '-' + String(m + 1).padStart(2, '0'); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function avatarCls(i) { return 'a' + ((Number(i) || 0) % 5 + 1); }

  /* ---------- 数据 ---------- */
  function loadAll() {
    return Promise.all([DB.listLedgers(), DB.listCategories(), DB.getMeta('profile', null), DB.getMeta('budget', null)])
      .then(function (r) {
        S.ledgers = r[0] || [];
        S.customCats = (r[1] || []).map(function (c) { return { id: c.id, emoji: c.emoji, name: c.name, kind: c.kind || 'exp' }; });
        if (r[2] && r[2].name) S.profile = r[2];
        if (r[3] && r[3].cats) S.budget = r[3];
        return Promise.all(S.ledgers.map(function (l) {
          return Promise.all([DB.listMembers(l.id), DB.listTransactions(l.id)]).then(function (x) { S.members[l.id] = x[0]; S.txs[l.id] = x[1]; });
        }));
      });
  }
  function refresh(then) { return loadAll().then(function () { renderAll(); if (then) then(); }); }
  function personalLedger() { return S.ledgers.filter(function (l) { return l.type === 'personal'; })[0] || S.ledgers[0]; }
  function sharedLedgers() { return S.ledgers.filter(function (l) { return l.type !== 'personal'; }); }
  function ledgerById(id) { return S.ledgers.filter(function (l) { return String(l.id) === String(id); })[0]; }
  function allTx() {
    var out = [];
    S.ledgers.forEach(function (l) {
      (S.txs[l.id] || []).forEach(function (t) { out.push(Object.assign({}, t, { ledger: l })); });
    });
    return out.sort(function (a, b) { return a.txDate < b.txDate ? 1 : (a.txDate > b.txDate ? -1 : (b.id || 0) - (a.id || 0)); });
  }
  function txOfMonth(y, m, ledgerId) {
    var key = monthKey(y, m);
    return allTx().filter(function (t) { return String(t.txDate).slice(0, 7) === key && (!ledgerId || String(t.ledgerId) === String(ledgerId)); });
  }
  function sum(tx, kind) { return tx.reduce(function (s, t) { return s + (t.kind === kind ? Number(t.amount || 0) : 0); }, 0); }
  function rankOf(tx) {
    var m = {};
    tx.forEach(function (t) { if (t.kind === 'exp') { var c = t.category || '☕ 其他'; m[c] = (m[c] || 0) + Number(t.amount || 0); } });
    return Object.keys(m).map(function (k) { return { name: k, total: m[k] }; }).sort(function (a, b) { return b.total - a.total; });
  }

  /* ---------- 导航与月份 ---------- */
  var TITLES = { dash: '总览看板', personal: '个人记账', team: '多人账本', summary: '账本汇总', settings: '个人设置', charts: '数据图表区', tokens: '设计规范' };
  function go(view) {
    $$('.view').forEach(function (v) { v.classList.remove('active'); });
    var t = $('#view-' + view); if (t) t.classList.add('active');
    var navView = (view === 'summary') ? 'dash' : view;
    $$('.nav-item,.bottom-nav button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === navView); });
    $('#pageTitle').textContent = TITLES[view] || '';
    $('#crumbText').textContent = (view === 'summary') ? '总览看板 / 账本汇总' : (TITLES[view] || '');
    if (view === 'dash' || view === 'summary') {
      $$('[data-dashtab]').forEach(function (b) {
        var on = b.getAttribute('data-dashtab') === (view === 'dash' ? 'overview' : 'summary');
        b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on));
      });
    }
    closeMonthPicker();
    var np = $('#noticePanel'); if (np) np.classList.remove('show');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function setMonth(y, m) {
    if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; }
    S.appMonth.y = y; S.appMonth.m = m;
    $$('[data-monthpill] strong').forEach(function (el) { el.textContent = monthText(y, m); });
    renderAll(); closeMonthPicker();
  }
  function closeMonthPicker() { $('#monthPicker').classList.remove('show'); }
  function openMonthPicker(anchor) {
    var r = anchor.getBoundingClientRect();
    var months = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
    $('#mpBody').innerHTML = '<div class="ym-group"><b>年份</b><div class="ym-grid"><button data-y="' + (S.appMonth.y - 1) + '">‹ ' + (S.appMonth.y - 1) + '</button><button class="on" data-y="' + S.appMonth.y + '">' + S.appMonth.y + '</button><button data-y="' + (S.appMonth.y + 1) + '">' + (S.appMonth.y + 1) + ' ›</button></div></div><div class="ym-group"><b>月份</b><div class="ym-grid">' + months.map(function (mn, i) { return '<button data-m="' + i + '"' + (i === S.appMonth.m ? ' class="on"' : '') + '>' + mn + '</button>'; }).join('') + '</div></div>';
    var mp = $('#monthPicker'); mp.classList.add('show');
    var w = mp.offsetWidth || 310;
    mp.style.left = Math.min(Math.max(12, r.left), Math.max(12, window.innerWidth - w - 12)) + 'px';
    mp.style.top = Math.min(r.bottom + 8, Math.max(12, window.innerHeight - mp.offsetHeight - 12)) + 'px';
    $$('#mpBody [data-y]').forEach(function (b) { b.addEventListener('click', function () { setMonth(Number(b.getAttribute('data-y')), S.appMonth.m); openMonthPicker(anchor); }); });
    $$('#mpBody [data-m]').forEach(function (b) { b.addEventListener('click', function () { setMonth(S.appMonth.y, Number(b.getAttribute('data-m'))); }); });
  }

  /* ---------- 个人流水 ---------- */
  function renderPersonalTx() {
    var list = $('#personalTxList'); if (!list) return;
    var l = personalLedger();
    var rows = l ? txOfMonth(S.appMonth.y, S.appMonth.m, l.id) : [];
    list.innerHTML = rows.length ? rows.map(function (t) {
      var c = String(t.category || '☕ 其他').split(' ');
      var d = Number(String(t.txDate || '').slice(-2)) || 1;
      return '<div class="tx"><div class="tx-icon">' + esc(c[0]) + '</div><div class="tx-main"><strong>' + esc(t.note || c.slice(1).join(' ') || '未命名') + '</strong><span>' + (S.appMonth.m + 1) + '月' + d + '日 · ' + esc(c.slice(1).join(' ') || '其他') + ' · 个人账本</span></div><div class="tx-amt ' + (t.kind === 'inc' ? 'inc' : 'exp') + '">' + (t.kind === 'inc' ? '+' : '-') + money(t.amount) + '</div></div>';
    }).join('') : '<div class="empty" style="padding:24px;text-align:center;font-size:12px;color:var(--ink-3)">本月暂无收支记录，点上方「快速记一笔」开始吧</div>';
    var sub = $('#personalTxSub');
    if (sub) sub.textContent = '共 ' + rows.length + ' 笔记录 · ' + monthText(S.appMonth.y, S.appMonth.m) + '支出 ' + money(sum(rows, 'exp'));
    var hint = $('#personalMonthHint'); if (hint) hint.textContent = monthText(S.appMonth.y, S.appMonth.m);
  }

  /* ---------- 总览 ---------- */
  function renderDonut(wrap, tx) {
    if (!wrap) return;
    var rank = rankOf(tx).slice(0, 6);
    var total = rank.reduce(function (s, r) { return s + r.total; }, 0);
    var donut = $('.donut', wrap), legend = $('.legend', wrap);
    if (!donut || !legend) return;
    var acc = 0, parts = [];
    rank.forEach(function (r, i) { var p = total ? r.total / total * 100 : 0; parts.push(COLORS[i % 6] + ' ' + acc.toFixed(1) + '% ' + (acc + p).toFixed(1) + '%'); acc += p; });
    donut.style.background = parts.length ? 'conic-gradient(' + parts.join(',') + ')' : 'var(--surface-2)';
    var center = $('.donut-center strong', donut); if (center) center.textContent = short(total);
    legend.innerHTML = rank.length ? rank.map(function (r, i) { return '<div class="legend-row"><i class="legend-dot" style="background:' + COLORS[i % 6] + '"></i><span class="nm">' + esc(r.name) + '</span><span class="pc">' + (total ? Math.round(r.total / total * 100) : 0) + '%</span></div>'; }).join('') : '<div class="legend-row" style="color:var(--ink-3)">本月暂无支出数据</div>';
  }
  function renderRecent() {
    var box = $('.view#view-dash .tx-list'); if (!box) return;
    var rows = allTx().slice(0, 4);
    box.innerHTML = rows.length ? rows.map(function (t) {
      var c = String(t.category || '☕ 其他').split(' ');
      return '<div class="tx"><div class="tx-icon">' + esc(c[0]) + '</div><div class="tx-main"><strong>' + esc(t.note || c.slice(1).join(' ') || '未命名') + '</strong><span>' + esc(String(t.txDate).slice(5).replace('-', '月')) + '日 · ' + esc(c.slice(1).join(' ') || '其他') + ' · ' + esc(t.ledger.name) + '</span></div><span class="tag">' + (t.ledger.type === 'personal' ? '个人' : '团队') + '</span><div class="tx-amt ' + (t.kind === 'inc' ? 'inc' : 'exp') + '">' + (t.kind === 'inc' ? '+' : '-') + money(t.amount) + '</div></div>';
    }).join('') : '<div class="empty" style="padding:18px;font-size:12px;color:var(--ink-3)">还没有任何交易，先记一笔吧</div>';
  }
  function renderBudget() {
    var first = $('.view#view-dash .budget-item'); if (!first || !first.parentNode) return;
    var wrap = first.parentNode;
    var keys = Object.keys(S.budget.cats || {});
    if (!keys.length) keys = ['🍜 餐饮', '🛍️ 购物', '🚕 交通'];
    var tx = txOfMonth(S.appMonth.y, S.appMonth.m), spent = {};
    tx.forEach(function (t) { if (t.kind === 'exp') spent[t.category] = (spent[t.category] || 0) + Number(t.amount || 0); });
    wrap.innerHTML = keys.map(function (k) {
      var amt = Number(S.budget.cats[k] || 0), used = spent[k] || 0;
      var pct = amt ? Math.min(100, Math.round(used / amt * 100)) : 0;
      var cls = pct >= 95 ? '' : (pct <= 50 ? 'green' : 'gold');
      return '<div class="budget-item" data-budget="' + esc(k) + '"><div class="budget-top"><b>' + esc(k) + '</b><span class="budget-num">' + short(used) + ' / ' + short(amt) + '</span></div><div class="track"><i class="' + cls + '" style="width:' + pct + '%"></i></div></div>';
    }).join('');
  }
  function renderDashboard() {
    var tx = txOfMonth(S.appMonth.y, S.appMonth.m);
    var inc = sum(tx, 'inc'), exp = sum(tx, 'exp'), bal = inc - exp;
    var prev = txOfMonth(S.appMonth.y, S.appMonth.m - 1);
    var pinc = sum(prev, 'inc'), pexp = sum(prev, 'exp');
    var vals = $$('.stat-panel .stat-row .val');
    if (vals[0]) vals[0].innerHTML = '<span class="cur">¥</span>' + fmt(exp);
    if (vals[1]) vals[1].innerHTML = '<span class="cur">¥</span>' + fmt(inc);
    if (vals[2]) vals[2].innerHTML = '<span class="cur">¥</span>' + fmt(bal);
    function delta(cur, old) {
      if (!old) return { cls: 'good', txt: '本月新增' };
      var p = Math.round((cur - old) / old * 1000) / 10;
      return { cls: p <= 0 ? 'good' : 'bad', txt: (p > 0 ? '↑ ' : '↓ ') + Math.abs(p) + '% 较上月' };
    }
    var trends = $$('.stat-panel .trend');
    if (trends[0]) { var de = delta(exp, pexp); trends[0].className = 'trend ' + de.cls; trends[0].textContent = de.txt; }
    if (trends[1]) { var di = delta(inc, pinc); trends[1].className = 'trend ' + di.cls; trends[1].textContent = di.txt; }
    if (trends[2]) trends[2].textContent = inc ? '👍 储蓄率 ' + Math.round(bal / inc * 100) + '%' : '暂无收入记录';
    var greet = $('#dashGreet'); if (greet) greet.textContent = '早上好，' + (S.profile.name || '我').slice(0, 2) + ' 👋';
    var bars = $('.view#view-dash .bars');
    if (bars) {
      var months = [];
      for (var i = 5; i >= 0; i--) { var d = new Date(S.appMonth.y, S.appMonth.m - i, 1); months.push({ y: d.getFullYear(), m: d.getMonth(), label: (d.getMonth() + 1) + '月' }); }
      var valsM = months.map(function (o) { return sum(txOfMonth(o.y, o.m), 'exp'); });
      var maxM = Math.max.apply(null, valsM.concat([1]));
      bars.innerHTML = months.map(function (o, i) {
        return '<div class="bar-col' + (i === 5 ? ' now' : '') + '"><div class="bar' + (i === 5 ? ' now' : '') + '"' + (i === 5 ? ' data-v="' + short(valsM[i]) + '"' : '') + ' style="height:' + Math.max(3, Math.round(valsM[i] / maxM * 100)) + '%"></div><span>' + o.label + '</span></div>';
      }).join('');
    }
    renderDonut($('.view#view-dash .donut-wrap'), tx); renderRecent(); renderBudget();
  }

  /* ---------- 账本汇总：推拉展开 ---------- */
  function ledgerDetail(l) {
    var tx = txOfMonth(S.appMonth.y, S.appMonth.m, l.id);
    var income = sum(tx, 'inc'), expense = sum(tx, 'exp');
    var rank = rankOf(tx).slice(0, 5);
    var maxR = Math.max.apply(null, rank.map(function (r) { return r.total; }).concat([1]));
    var rankHtml = rank.length ? rank.map(function (r, i) { return '<div class="rank-row"><span class="nm">' + esc(r.name) + '</span><div class="rank-track"><i style="width:' + Math.round(r.total / maxR * 100) + '%;background:' + COLORS[i % 6] + '"></i></div><span class="vl tnum">' + short(r.total) + '</span></div>'; }).join('') : '<div style="font-size:12px;color:var(--ink-3);padding:8px 0">本月暂无支出</div>';
    var totalR = rank.reduce(function (s, r) { return s + r.total; }, 0), acc = 0, parts = [], legend = [];
    rank.forEach(function (r, i) {
      var p = totalR ? r.total / totalR * 100 : 0;
      parts.push(COLORS[i % 6] + ' ' + acc.toFixed(1) + '% ' + (acc + p).toFixed(1) + '%'); acc += p;
      legend.push('<div class="legend-row"><i class="legend-dot" style="background:' + COLORS[i % 6] + '"></i><span class="nm">' + esc(r.name) + '</span><span class="pc">' + (totalR ? Math.round(r.total / totalR * 100) : 0) + '%</span></div>');
    });
    var months = [], maxV = 1;
    for (var i = 4; i >= 0; i--) {
      var d = new Date(S.appMonth.y, S.appMonth.m - i, 1), t = txOfMonth(d.getFullYear(), d.getMonth(), l.id), v = [sum(t, 'inc'), sum(t, 'exp')];
      maxV = Math.max(maxV, v[0], v[1]); months.push({ label: (d.getMonth() + 1) + '月', v: v });
    }
    var bars = months.map(function (m) { return '<div class="cmp-col"><div class="cmp-pair"><div class="cmp-bar" style="height:' + Math.max(2, Math.round(m.v[0] / maxV * 100)) + '%;background:var(--income)"></div><div class="cmp-bar" style="height:' + Math.max(2, Math.round(m.v[1] / maxV * 100)) + '%;background:var(--expense)"></div></div><span>' + m.label + '</span></div>'; }).join('');
    var txs = (S.txs[l.id] || []).slice(0, 3).map(function (t) {
      var c = String(t.category || '☕ 其他').split(' ');
      return '<div class="tx"><div class="tx-icon">' + esc(c[0]) + '</div><div class="tx-main"><strong>' + esc(t.note || c.slice(1).join(' ') || '未命名') + '</strong><span>' + esc(String(t.txDate).slice(5).replace('-', '月')) + '日 · ' + esc(c.slice(1).join(' ') || '其他') + '</span></div><div class="tx-amt ' + (t.kind === 'inc' ? 'inc' : 'exp') + '">' + (t.kind === 'inc' ? '+' : '-') + money(t.amount) + '</div></div>';
    }).join('') || '<div style="font-size:12px;color:var(--ink-3)">暂无流水</div>';
    return '<div class="ld-head"><div style="width:36px;height:36px;border-radius:10px;display:grid;place-items:center;font-size:17px;background:var(--surface-2)">' + esc(l.icon || '📒') + '</div><h3>' + esc(l.name) + ' · 账本详情</h3><div class="ld-stats"><div><small>本月收入</small><b style="color:var(--income)">' + money(income) + '</b></div><div><small>本月支出</small><b style="color:var(--expense)">' + money(expense) + '</b></div><div><small>结余</small><b>' + money(income - expense) + '</b></div></div><button class="ld-close">收起 ✕</button></div>' +
      '<div class="ld-grid"><div><div class="ld-sub">分类支出排行</div>' + rankHtml + '</div><div><div class="ld-sub">支出构成 · 本月</div><div class="donut-wrap"><div class="donut" style="background:' + (parts.length ? 'conic-gradient(' + parts.join(',') + ')' : 'var(--surface-2)') + '"><div class="donut-center"><small>总支出</small><strong>' + short(totalR) + '</strong></div></div><div class="legend">' + (legend.length ? legend.join('') : '<span style="font-size:12px;color:var(--ink-3)">暂无数据</span>') + '</div></div></div></div>' +
      '<div class="ld-sub" style="margin-top:18px">近 5 个月收支对比</div><div class="compare">' + bars + '</div><div class="ld-txs"><div class="ld-sub">最近交易</div><div class="tx-list">' + txs + '</div></div>';
  }
  function renderSummaryCharts() {
    var tx = txOfMonth(S.appMonth.y, S.appMonth.m);
    var rank = rankOf(tx).slice(0, 5), max = Math.max.apply(null, rank.map(function (r) { return r.total; }).concat([1]));
    var box = $('#summaryRankBox');
    if (box) box.innerHTML = rank.length ? rank.map(function (r, i) { return '<div class="rank-row"><span class="nm">' + esc(r.name) + '</span><div class="rank-track"><i style="width:' + Math.round(r.total / max * 100) + '%;background:' + COLORS[i % 6] + '"></i></div><span class="vl tnum">' + short(r.total) + '</span></div>'; }).join('') : '<div style="font-size:12px;color:var(--ink-3)">本月暂无支出数据</div>';
    var cmp = $('.view#view-summary .compare');
    if (cmp) {
      var months = [], top = 1;
      for (var i = 4; i >= 0; i--) {
        var d = new Date(S.appMonth.y, S.appMonth.m - i, 1), t = txOfMonth(d.getFullYear(), d.getMonth()), v = [sum(t, 'inc'), sum(t, 'exp')];
        top = Math.max(top, v[0], v[1]); months.push({ label: (d.getMonth() + 1) + '月', v: v });
      }
      cmp.innerHTML = months.map(function (m) { return '<div class="cmp-col"><div class="cmp-pair"><div class="cmp-bar" style="height:' + Math.max(2, Math.round(m.v[0] / top * 100)) + '%;background:var(--income)"></div><div class="cmp-bar" style="height:' + Math.max(2, Math.round(m.v[1] / top * 100)) + '%;background:var(--expense)"></div></div><span>' + m.label + '</span></div>'; }).join('');
    }
  }
  function renderLedgers() {
    var list = $('#ledgerList'); if (!list) return;
    if (!S.ledgers.length) { list.innerHTML = '<div class="card" style="text-align:center;color:var(--ink-3);font-size:13px;padding:40px">还没有账本，去「多人账本」新建一个吧</div>'; renderSummaryCharts(); return; }
    var openId = null;
    $$('.ledger-item.open', list).forEach(function (x) { openId = x.getAttribute('data-ledger'); });
    list.innerHTML = S.ledgers.map(function (l) {
      var tx = txOfMonth(S.appMonth.y, S.appMonth.m, l.id);
      var net = sum(tx, 'inc') - sum(tx, 'exp');
      var sub = l.type === 'personal' ? '私人 · 仅自己可见 · ' + (S.txs[l.id] || []).length + ' 笔' : '共享 · ' + (S.members[l.id] || []).length + ' 位成员 · ' + (S.txs[l.id] || []).length + ' 笔';
      return '<div class="ledger-item' + (String(openId) === String(l.id) ? ' open' : '') + '" data-ledger="' + l.id + '"><div class="ledger-card" tabindex="0" role="button"><div class="lc-ico">' + esc(l.icon || '📒') + '</div><div class="lc-main"><h4>' + esc(l.name) + '</h4><div class="lc-sub">' + sub + '</div></div><div class="lc-val tnum">' + money(net) + '</div><span class="lc-go">详情 <svg><use href="#i-chev"/></svg></span></div><div class="ledger-detail"><div class="ledger-detail-inner">' + ledgerDetail(l) + '</div></div></div>';
    }).join('');
    $$('.ledger-item', list).forEach(function (item) {
      var card = $('.ledger-card', item), inner = $('.ledger-detail-inner', item);
      function toggle() {
        var willOpen = !item.classList.contains('open');
        $$('.ledger-item', list).forEach(function (x) { x.classList.remove('open'); });
        if (willOpen) { item.classList.add('open'); setTimeout(function () { item.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 120); }
      }
      card.addEventListener('click', toggle);
      card.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
      var close = $('.ld-close', inner);
      if (close) close.addEventListener('click', function (e) { e.stopPropagation(); item.classList.remove('open'); });
    });
    renderSummaryCharts();
  }

  /* ---------- 多人账本 ---------- */
  function settleOf(l) {
    var ms = S.members[l.id] || [];
    var tx = txOfMonth(S.appMonth.y, S.appMonth.m, l.id).filter(function (t) { return t.kind === 'exp'; });
    var paid = {}; ms.forEach(function (m) { paid[m.id] = 0; });
    tx.forEach(function (t) { if (paid[t.memberId] !== undefined) paid[t.memberId] += Number(t.amount || 0); });
    var share = ms.length ? sum(tx, 'exp') / ms.length : 0;
    var plus = [], minus = [];
    ms.forEach(function (m) {
      var net = (paid[m.id] || 0) - share;
      if (net > 0.005) plus.push({ m: m, v: net });
      if (net < -0.005) minus.push({ m: m, v: -net });
    });
    plus.sort(function (a, b) { return b.v - a.v; }); minus.sort(function (a, b) { return b.v - a.v; });
    var out = [], i = 0, j = 0;
    while (i < plus.length && j < minus.length) {
      var v = Math.min(plus[i].v, minus[j].v);
      out.push(minus[j].m.name + ' → ' + plus[i].m.name + ' ' + money(v));
      plus[i].v -= v; minus[j].v -= v;
      if (plus[i].v <= 0.005) i++; if (minus[j].v <= 0.005) j++;
    }
    return out;
  }
  function teamDetailHtml(l) {
    var ms = S.members[l.id] || [], tx = txOfMonth(S.appMonth.y, S.appMonth.m, l.id);
    var total = sum(tx, 'exp');
    var per = ms.length ? total / ms.length : 0;
    var paid = {}; ms.forEach(function (m) { paid[m.id] = 0; });
    tx.forEach(function (t) { if (t.kind === 'exp' && paid[t.memberId] !== undefined) paid[t.memberId] += Number(t.amount || 0); });
    var mine = paid[ms.length ? ms[0].id : ''] || 0;
    var txHtml = tx.filter(function (t) { return t.kind === 'exp'; }).slice(0, 6).map(function (t) {
      var m = ms.filter(function (x) { return String(x.id) === String(t.memberId); })[0];
      var c = String(t.category || '☕ 其他').split(' ');
      return '<div class="tx"><div class="avatar ' + avatarCls(m ? m.id : 1) + '" style="width:38px;height:38px">' + esc(m ? m.name.slice(0, 1) : '我') + '</div><div class="tx-main"><strong>' + esc(t.note || c.slice(1).join(' ') || '团队支出') + '</strong><span>' + esc(m ? m.name : '未指定') + ' 付款 · ' + esc(c.slice(1).join(' ') || '其他') + ' · ' + esc(String(t.txDate).slice(5).replace('-', '月')) + '日</span></div><div class="tx-amt exp">' + money(t.amount) + '</div></div>';
    }).join('') || '<div style="font-size:12px;color:var(--ink-3);padding:10px 0">本月暂无共享流水，点「团队记一笔」开始</div>';
    var maxPaid = Math.max.apply(null, ms.map(function (m) { return paid[m.id] || 0; }).concat([1]));
    var memberHtml = ms.length ? ms.map(function (m) {
      return '<div class="member-row"><div class="avatar ' + avatarCls(m.id) + '" style="width:32px;height:32px">' + esc(m.name.slice(0, 1)) + '</div><span class="nm">' + esc(m.name) + '</span><div class="member-bar"><i style="width:' + Math.round((paid[m.id] || 0) / maxPaid * 100) + '%"></i></div><span class="amt">' + short(paid[m.id] || 0) + '</span></div>';
    }).join('') : '<div style="font-size:12px;color:var(--ink-3);padding:10px 0">还没有成员，点「账本设置」邀请</div>';
    var st = settleOf(l);
    return '<div class="team-head"><div class="team-cover">' + esc(l.icon || '📒') + '</div><div class="team-meta"><h3>' + esc(l.name) + '</h3><p>共享账本 · ' + ms.length + ' 位成员 · 点击上方账本可切换</p></div><div class="members">' + ms.slice(0, 5).map(function (m) { return '<div class="avatar ' + avatarCls(m.id) + '" title="成员">' + esc(m.name.slice(0, 1)) + '</div>'; }).join('') + '</div><div class="team-actions"><button class="btn-ghost" data-team-pay>✍️ 团队记一笔</button><button class="btn-ghost" data-team-settings>⚙️ 账本设置</button></div></div>' +
      '<div class="mini-stats"><div class="mini"><div class="label">本月总支出</div><div class="val tnum">' + money(total) + '</div></div><div class="mini"><div class="label">人均支出</div><div class="val tnum">' + money(per) + '</div></div><div class="mini"><div class="label">我已垫付</div><div class="val tnum" style="color:var(--brand-600)">' + money(mine) + '</div></div></div>' +
      '<div class="chart-grid"><div class="card"><div class="card-head"><div><h3>共享流水</h3><div class="sub">每笔记录都标明付款人与参与成员</div></div></div><div class="tx-list">' + txHtml + '</div></div><div class="card"><div class="card-head"><div><h3>成员支出</h3><div class="sub">按垫付金额排序</div></div></div>' + memberHtml + '<div class="settle"><div class="s-ico">🤝</div><p>结算建议：<b>' + (st.length ? esc(st.join('；')) : '本月无需结算') + '</b><br>离线版按均摊计算，成员可在各自设备看到相同数据</p></div></div></div>';
  }
  function renderTeams() {
    var wrap = $('#teamSwitcher'), detail = $('#teamDetail'); if (!wrap || !detail) return;
    var teams = sharedLedgers();
    if (!teams.length) { S.currentTeam = null; wrap.innerHTML = '<div class="card" style="color:var(--ink-3);font-size:13px">还没有共享账本，点右上角「新建账本」开始</div>'; detail.innerHTML = ''; return; }
    if (!teams.filter(function (t) { return String(t.id) === String(S.currentTeam); }).length) S.currentTeam = teams[0].id;
    wrap.innerHTML = teams.map(function (t) { return '<div class="team-tab' + (String(t.id) === String(S.currentTeam) ? ' active' : '') + '" data-team="' + t.id + '" tabindex="0" role="button"><div class="tc">' + esc(t.icon || '📒') + '</div><div class="tt"><b>' + esc(t.name) + '</b><span>' + (S.members[t.id] || []).length + ' 位成员</span></div><div class="tv tnum">' + short(sum(txOfMonth(S.appMonth.y, S.appMonth.m, t.id), 'exp')) + '</div></div>'; }).join('') + '<div class="team-tab add" id="teamAddInline" tabindex="0" role="button"><div class="tc">＋</div><div class="tt"><b>新建账本</b><span>和朋友一起记</span></div></div>';
    var cur = ledgerById(S.currentTeam);
    detail.innerHTML = teamDetailHtml(cur);
    $$('[data-team]', wrap).forEach(function (tab) {
      function pick() { S.currentTeam = tab.getAttribute('data-team'); renderTeams(); }
      tab.addEventListener('click', pick);
      tab.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    });
    $('#teamAddInline').addEventListener('click', function () { newLedger.open(); });
    var pay = $('[data-team-pay]', detail); if (pay) pay.addEventListener('click', function () { openTeamPay(S.currentTeam); });
    var set = $('[data-team-settings]', detail); if (set) set.addEventListener('click', function () { openTeamSetting(S.currentTeam); });
  }

  /* ---------- 弹窗 ---------- */
  function bindMask(maskId, openId, closeId) {
    var mask = document.getElementById(maskId);
    var api = {
      mask: mask,
      open: function () { mask.classList.add('show'); },
      close: function () { mask.classList.remove('show'); },
      init: function () {
        var op = document.getElementById(openId); if (op) op.addEventListener('click', api.open);
        var cl = document.getElementById(closeId); if (cl) cl.addEventListener('click', api.close);
        mask.addEventListener('click', function (e) { if (e.target === mask) api.close(); });
      }
    };
    return api;
  }
  function fillPicker(el, onPick) {
    el.innerHTML = '';
    EMOJIS.forEach(function (em, i) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = em; if (i === 0) b.classList.add('on');
      b.addEventListener('click', function () { $$('button', el).forEach(function (x) { x.classList.remove('on'); }); b.classList.add('on'); onPick(em); });
      el.appendChild(b);
    });
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') $$('.modal-mask.show').forEach(function (m) { m.classList.remove('show'); }); });
  var modal = bindMask('modalMask', '__none__', 'modalCancel'); modal.init();
  $$('[data-add]').forEach(function (b) { b.addEventListener('click', function () { renderFCat(); modal.open(); }); });
  var catModal = bindMask('catModalMask', 'manageCatBtn', 'catModalClose'); catModal.init();
  var teamPay = bindMask('teamPayMask', '__none__', 'tpCancel'); teamPay.init();
  var newLedger = bindMask('newLedgerMask', 'newLedgerBtn', 'nlCancel'); newLedger.init();
  var teamSetting = bindMask('teamSettingMask', '__none__', 'tsCancel'); teamSetting.init();
  var importMask = bindMask('importMask', 'importBtn', 'importCancel'); importMask.init();

  /* ---------- 自定义分类 ---------- */
  function catsFor(kind) { return S.customCats.filter(function (c) { return c.kind === kind; }); }
  function renderQuickCats() {
    var grid = $('.cat-grid'); if (!grid) return;
    var base = S.quickKind === 'inc' ? INC_CATS : EXP_CATS;
    var html = base.map(function (c, i) { return '<button class="cat' + (i === 0 ? ' sel' : '') + '"><span class="e">' + c[0] + '</span><span>' + c[1] + '</span></button>'; }).join('');
    if (S.quickKind === 'exp') {
      catsFor('exp').forEach(function (c) { html += '<button class="cat dynamic"><span class="e">' + esc(c.emoji) + '</span><span>' + esc(c.name) + '</span></button>'; });
      html += '<button class="cat cat-add" id="addCatBtn"><span class="e">➕</span><span>添加</span></button>';
    }
    grid.innerHTML = html;
    var add = $('#addCatBtn', grid); if (add) add.addEventListener('click', function () { catModal.open(); });
    var hint = $('#kindHint'); if (hint) hint.textContent = S.quickKind === 'inc' ? '收入分类' : '支出分类';
  }
  function renderCatList() {
    var list = $('#catList'); if (!list) return;
    if (!S.customCats.length) { list.innerHTML = '<span style="font-size:12px;color:var(--ink-3)">还没有自定义分类，添加一个吧</span>'; return; }
    list.innerHTML = S.customCats.map(function (c) { return '<span class="cat-chip"><span>' + esc(c.emoji) + '</span>' + esc(c.name) + '<button type="button" data-catdel="' + c.id + '" aria-label="删除">×</button></span>'; }).join('');
    $$('[data-catdel]', list).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = Number(b.getAttribute('data-catdel'));
        DB.deleteCategory(id).then(function () { return refresh(); });
      });
    });
  }
  function renderFCat() {
    var sel = $('#fCat'); if (!sel) return;
    var kind = $('#fKind') && $('#fKind').value === '收入' ? 'inc' : 'exp';
    var base = kind === 'inc' ? INC_CATS : EXP_CATS;
    var html = base.map(function (c) { return '<option>' + c[0] + ' ' + c[1] + '</option>'; }).join('');
    catsFor(kind).forEach(function (c) { html += '<option>' + esc(c.emoji + ' ' + c.name) + '</option>'; });
    sel.innerHTML = html;
  }
  function renderCustomCats() { renderQuickCats(); renderCatList(); renderTeamCatGrid(); renderFCat(); }
  fillPicker($('#emojiPicker'), function (em) { S.pickedEmoji = em; });
  $('#addCatBtn') && $('#addCatBtn').addEventListener('click', function () { catModal.open(); });
  $('#addCatConfirm').addEventListener('click', function () {
    var name = $('#fCatName').value.trim(); if (!name) { alert('请填写分类名称'); return; }
    DB.addCategory(S.pickedEmoji, name, S.quickKind).then(function () {
      $('#fCatName').value = ''; return refresh();
    }).then(function () {
      var b = $('#addCatConfirm'), o = b.textContent; b.textContent = '✓ 已添加 ' + name;
      setTimeout(function () { b.textContent = o; }, 1400);
    });
  });
  $('.cat-grid').addEventListener('click', function (e) {
    var c = e.target.closest('.cat'); if (!c || c.id === 'addCatBtn') return;
    $$('.cat-grid .cat').forEach(function (x) { x.classList.remove('sel'); }); c.classList.add('sel');
  });
  $$('.quick .seg [data-kind]').forEach(function (b) {
    b.addEventListener('click', function () {
      $$('.quick .seg [data-kind]').forEach(function (x) { x.classList.remove('on'); });
      b.classList.add('on'); S.quickKind = b.getAttribute('data-kind'); renderQuickCats();
    });
  });
  function renderTeamCatGrid() {
    var grid = $('#tpCatGrid'); if (!grid) return;
    var cats = TEAM_BASE_CATS.slice();
    catsFor('exp').forEach(function (c) { cats.push([c.emoji, c.name]); });
    grid.innerHTML = cats.map(function (c) { return '<button class="tp-cat' + (S.teamPayCat === c[0] + ' ' + c[1] ? ' on' : '') + '" data-tpcat="' + esc(c[0] + ' ' + c[1]) + '"><span class="e">' + c[0] + '</span>' + esc(c[1]) + '</button>'; }).join('');
    $$('[data-tpcat]', grid).forEach(function (b) { b.addEventListener('click', function () { S.teamPayCat = b.getAttribute('data-tpcat'); renderTeamCatGrid(); }); });
  }

  /* ---------- 记一笔 ---------- */
  function todayInView() {
    var d = new Date();
    if (d.getFullYear() === S.appMonth.y && d.getMonth() === S.appMonth.m) {
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    return monthKey(S.appMonth.y, S.appMonth.m) + '-01';
  }
  function catText(el) {
    if (!el) return '☕ 其他';
    var e = $('.e', el), spans = $$('span', el);
    return (e ? e.textContent : '☕') + ' ' + (spans.length > 1 ? spans[1].textContent : '其他');
  }
  function saveOne(ledgerId, kind, amount, category, note, memberId) {
    if (!ledgerId) { alert('请先创建一个账本'); return Promise.resolve(); }
    return DB.addTransaction({ ledgerId: Number(ledgerId), kind: kind, amount: amount, category: category, note: note || '', txDate: todayInView(), memberId: memberId || null }).then(function () { return refresh(); });
  }
  $('#quickSave').addEventListener('click', function () {
    var box = $('.quick .amount-box input'), amt = Number(box.value);
    if (!amt || amt <= 0) { alert('请输入有效金额'); return; }
    var l = personalLedger();
    saveOne(l && l.id, S.quickKind, amt, catText($('.cat-grid .cat.sel')), $('.q-note').value.trim(), null).then(function () {
      box.value = ''; $('.q-note').value = '';
      var b = $('#quickSave'), o = b.textContent; b.textContent = '✓ 已保存'; setTimeout(function () { b.textContent = o; }, 1400);
    });
  });
  $('#fKind').addEventListener('change', renderFCat);
  $('#modalConfirm').addEventListener('click', function () {
    var amt = Number($('#fAmt').value); if (!amt || amt <= 0) { alert('请输入有效金额'); return; }
    var kind = $('#fKind').value === '收入' ? 'inc' : 'exp';
    var l = personalLedger();
    saveOne(l && l.id, kind, amt, $('#fCat').value, $('#fNote').value.trim(), null).then(function () {
      modal.close(); $('#fAmt').value = ''; $('#fNote').value = '';
    });
  });

  /* ---------- 团队记一笔 ---------- */
  function openTeamPay(id) {
    var teams = sharedLedgers(), l = ledgerById(id); if (!l) return;
    S.currentTeam = id;
    $('#tpLedger').innerHTML = teams.map(function (t) { return '<option value="' + t.id + '"' + (String(t.id) === String(id) ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('');
    var ms = S.members[l.id] || [];
    $('#tpPayer').innerHTML = ms.map(function (m) { return '<option value="' + m.id + '">' + esc(m.name) + '</option>'; }).join('') || '<option value="">暂无成员</option>';
    $('#tpMembers').innerHTML = ms.map(function (m, i) { return '<label><input type="checkbox" value="' + m.id + '"' + (i === 0 ? ' checked' : '') + '> ' + esc(m.name) + '</label>'; }).join('') || '<span style="font-size:12px;color:var(--ink-3)">请先在账本设置中添加成员</span>';
    renderTeamCatGrid(); teamPay.open();
  }
  $('#tpLedger').addEventListener('change', function () { openTeamPay(this.value); });
  $('#tpConfirm').addEventListener('click', function () {
    var amt = Number($('#tpAmt').value); if (!amt || amt <= 0) { alert('请输入有效金额'); return; }
    var l = ledgerById(S.currentTeam); if (!l) { alert('请先选择账本'); return; }
    var payer = $('#tpPayer').value || null;
    saveOne(l.id, 'exp', amt, S.teamPayCat, $('#tpTitle').value.trim() || '团队支出', payer).then(function () {
      teamPay.close(); $('#tpAmt').value = ''; $('#tpTitle').value = '';
    });
  });

  /* ---------- 新建账本 ---------- */
  fillPicker($('#nlIcons'), function (em) { S.nlEmoji = em; });
  $('#nlConfirm').addEventListener('click', function () {
    var name = $('#nlName').value.trim(), cnt = Math.max(2, Math.min(Number($('#nlCount').value) || 3, 20));
    if (!name) { alert('请填写账本名称'); return; }
    DB.addLedger({ name: name, icon: S.nlEmoji, type: 'shared' }).then(function (id) {
      var chain = Promise.resolve();
      for (var i = 0; i < cnt; i++) {
        (function (idx) { chain = chain.then(function () { return DB.addMember(id, idx === 0 ? (S.profile.name || '我') : '成员' + (idx + 1), '🙂', 'member'); }); })(i);
      }
      return chain.then(function () { return id; });
    }).then(function (id) {
      S.currentTeam = id; newLedger.close(); $('#nlName').value = ''; return refresh();
    });
  });

  /* ---------- 账本设置 ---------- */
  fillPicker($('#tsIcons'), function (em) { S.tsEmoji = em; });
  function renderTsMembers() {
    var l = ledgerById(S.currentTeam), box = $('#tsMembers'); if (!l) return;
    var ms = S.members[l.id] || [];
    box.innerHTML = ms.length ? ms.map(function (m, i) { return '<span class="member-chip"><span class="avatar ' + avatarCls(m.id) + '" style="width:22px;height:22px">' + esc(m.name.slice(0, 1)) + '</span>' + esc(m.name) + '<button type="button" data-rm="' + i + '" aria-label="移除成员">×</button></span>'; }).join('') : '<span style="font-size:11px;color:var(--ink-3)">暂无成员</span>';
    $$('[data-rm]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var m = ms[Number(b.getAttribute('data-rm'))];
        DB.deleteMember(m.id).then(function () { return refresh(); }).then(function () { renderTsMembers(); });
      });
    });
  }
  function openTeamSetting(id) {
    var l = ledgerById(id); if (!l) return;
    S.currentTeam = id; S.tsEmoji = l.icon || '🏕️';
    $('#tsName').value = l.name;
    $('#tsInviteLink').textContent = '离线协作：把「个人设置 → 数据备份 → 导出全部数据」得到的备份文件发给对方，对方导入后即可看到此账本与全部流水。';
    renderTsMembers(); teamSetting.open();
  }
  $('#tsInviteBtn').addEventListener('click', function () {
    var n = $('#tsInvite').value.trim(); if (!n) { alert('请输入成员昵称'); return; }
    DB.addMember(S.currentTeam, n, '🙂', 'member').then(function () {
      $('#tsInvite').value = ''; return refresh();
    }).then(function () {
      renderTsMembers(); var b = $('#tsInviteBtn'), o = b.textContent; b.textContent = '✓ 已邀请'; setTimeout(function () { b.textContent = o; }, 1400);
    });
  });
  $('#tsConfirm').addEventListener('click', function () {
    var n = $('#tsName').value.trim(); if (!n) { alert('请填写账本名称'); return; }
    DB.updateLedger(S.currentTeam, { name: n, icon: S.tsEmoji }).then(function () { teamSetting.close(); return refresh(); });
  });

  /* ---------- 个人设置 ---------- */
  function renderSettings() {
    var pick = $('#avatarPick'); if (pick) {
      pick.innerHTML = AVATARS.map(function (a) { return '<button type="button" class="' + (a === S.profile.avatar ? 'on' : '') + '" data-av="' + a + '">' + a + '</button>'; }).join('');
      $$('[data-av]', pick).forEach(function (b) { b.addEventListener('click', function () { S.profile.avatar = b.getAttribute('data-av'); renderSettings(); }); });
    }
    var nameIn = $('#setName'); if (nameIn && document.activeElement !== nameIn) nameIn.value = S.profile.name;
    var totalIn = $('#budgetTotal'); if (totalIn && document.activeElement !== totalIn) totalIn.value = S.budget.total || '';
    var catsBox = $('#budgetCats');
    if (catsBox) {
      catsBox.innerHTML = Object.keys(S.budget.cats || {}).map(function (k) { return '<div class="field" style="margin-bottom:8px"><label>' + esc(k) + '</label><input type="number" min="0" data-bcat="' + esc(k) + '" value="' + (S.budget.cats[k] || 0) + '"></div>'; }).join('') || '<p style="font-size:12px;color:var(--ink-3)">还没有分类预算</p>';
    }
    var chip = $('#userAvatar'); if (chip) chip.textContent = S.profile.avatar;
    var un = $('#userName'); if (un) un.textContent = S.profile.name;
  }
  function applyProfile() {
    var greet = $('#dashGreet'); if (greet) greet.textContent = '早上好，' + (S.profile.name || '我').slice(0, 2) + ' 👋';
    var un = $('#userName'); if (un) un.textContent = S.profile.name;
    var av = $('#userAvatar'); if (av) av.textContent = S.profile.avatar;
    var chipSub = $('.user-info span'); if (chipSub) chipSub.textContent = '个人 + ' + sharedLedgers().length + ' 个共享账本';
  }
  $('#profileSave').addEventListener('click', function () {
    var n = $('#setName').value.trim(); if (!n) { alert('请填写昵称'); return; }
    S.profile.name = n;
    DB.setMeta('profile', S.profile).then(function () { applyProfile(); var b = $('#profileSave'), o = b.textContent; b.textContent = '✓ 已保存'; setTimeout(function () { b.textContent = o; }, 1400); });
  });
  $('#budgetSave').addEventListener('click', function () {
    S.budget.total = Number($('#budgetTotal').value) || 0;
    $$('[data-bcat]').forEach(function (inp) { S.budget.cats[inp.getAttribute('data-bcat')] = Number(inp.value) || 0; });
    DB.setMeta('budget', S.budget).then(function () { return refresh(); }).then(function () { var b = $('#budgetSave'), o = b.textContent; b.textContent = '✓ 已保存'; setTimeout(function () { b.textContent = o; }, 1400); });
  });

  /* ---------- 收支日历：月 / 周 / 年 ---------- */
  var calendars = [];
  function dailyMap() {
    var m = {};
    allTx().forEach(function (t) {
      var d = String(t.txDate || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      if (!m[d]) m[d] = { e: 0, i: 0, t: [] };
      var v = Number(t.amount || 0);
      m[d][t.kind === 'inc' ? 'i' : 'e'] += v;
      m[d].t.push([t.note || t.category || '未命名', (t.kind === 'inc' ? '+' : '-') + fmt(v)]);
    });
    return m;
  }
  function initCalendar(host) {
    var state = { mode: 'month', sel: null };
    host.innerHTML = '<div class="cal-toolbar"><div class="cal-nav"><button data-cal="prev" aria-label="上一周期"><svg><use href="#i-left"/></svg></button><strong class="cal-title" title="点击选择年月"></strong><button data-cal="next" aria-label="下一周期"><svg><use href="#i-right"/></svg></button></div><div class="seg cal-seg"><button class="on" data-mode="month">月汇总</button><button data-mode="week">周汇总</button><button data-mode="year">年汇总</button></div></div><div class="cal-summary"></div><div class="cal-body"></div><div class="cal-detail" style="display:none"></div>';
    var titleEl = $('.cal-title', host), summaryEl = $('.cal-summary', host), bodyEl = $('.cal-body', host), detailEl = $('.cal-detail', host);
    function setSummary(inc, exp, label) {
      summaryEl.innerHTML = '<div class="cin">' + label + '收入<b class="tnum">' + money(inc) + '</b></div><div class="cout">' + label + '支出<b class="tnum">' + money(exp) + '</b></div><div class="cbal">结余<b class="tnum">' + money(inc - exp) + '</b></div>';
    }
    function showDetail(title, rows) {
      detailEl.style.display = 'block';
      if (!rows.length) { detailEl.innerHTML = '<h4>' + title + '</h4><div class="empty">该日期暂无收支记录</div>'; return; }
      var exp = rows.filter(function (r) { return r[1][0] === '-'; }).reduce(function (s, r) { return s + Number(r[1].slice(1).replace(/,/g, '')); }, 0);
      detailEl.innerHTML = '<h4>' + title + '</h4>' + rows.map(function (r) { return '<div class="row"><span>' + esc(r[0]) + '</span><b style="color:' + (r[1][0] === '+' ? 'var(--income)' : 'var(--expense)') + '">' + money(Number(r[1].slice(1).replace(/,/g, ''))) + '</b></div>'; }).join('') + '<div class="row" style="border-top:1px solid var(--line);margin-top:6px;padding-top:8px"><span>当日支出合计</span><b>' + money(exp) + '</b></div>';
    }
    function renderMonth() {
      var dm = dailyMap(), prefix = monthKey(S.appMonth.y, S.appMonth.m);
      var start = new Date(S.appMonth.y, S.appMonth.m, 1).getDay(), days = new Date(S.appMonth.y, S.appMonth.m + 1, 0).getDate();
      var html = '<div class="cal-weekdays"><span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span></div><div class="cal-grid">';
      for (var i = 0; i < start; i++) html += '<div class="cal-cell blank"></div>';
      for (var d = 1; d <= days; d++) {
        var v = dm[prefix + '-' + String(d).padStart(2, '0')];
        var cls = 'cal-cell' + (state.sel === d ? ' sel' : '');
        var mk = v ? '<i class="mk ' + (v.i > 0 && v.e > 0 ? 'both' : (v.i > 0 ? 'inc' : 'exp')) + '"></i>' : '';
        var ln = ''; if (v && v.e > 0) ln += '<div class="ln exp">支 ¥' + fmt(v.e).replace('.00', '') + '</div>'; if (v && v.i > 0) ln += '<div class="ln inc">收 ¥' + fmt(v.i).replace('.00', '') + '</div>';
        html += '<button class="' + cls + '" data-day="' + d + '">' + mk + '<div class="d">' + d + '</div>' + ln + '</button>';
      }
      bodyEl.innerHTML = html + '</div>';
      var inc = 0, exp = 0; $$('[data-day]', bodyEl).forEach(function (b) { var v = dm[prefix + '-' + String(b.getAttribute('data-day')).padStart(2, '0')]; if (v) { inc += v.i; exp += v.e; } });
      setSummary(inc, exp, '本月');
      $$('[data-day]', bodyEl).forEach(function (b) {
        b.addEventListener('click', function () {
          var d = Number(b.getAttribute('data-day')), v = dm[prefix + '-' + String(d).padStart(2, '0')];
          state.sel = d; showDetail(monthText(S.appMonth.y, S.appMonth.m) + ' ' + d + ' 收支详情', v ? v.t : []); renderMonth();
        });
      });
    }
    function renderWeek() {
      var dm = dailyMap(), prefix = monthKey(S.appMonth.y, S.appMonth.m);
      var base = 1 + (state.sel && state.sel <= 28 ? Math.floor((state.sel - 1) / 7) * 7 : 0);
      var html = '<div class="week-grid">', wd = ['日', '一', '二', '三', '四', '五', '六'], inc = 0, exp = 0;
      for (var d = base; d < base + 7; d++) {
        var key = prefix + '-' + String(d).padStart(2, '0'), v = dm[key];
        if (v) { inc += v.i; exp += v.e; }
        html += '<button class="week-cell' + (state.sel === d ? ' sel' : '') + '" data-week="' + d + '"><div class="wd">周' + wd[new Date(S.appMonth.y, S.appMonth.m, d).getDay()] + '</div><div class="dd">' + d + '</div>' + (v && v.i > 0 ? '<div class="ln inc">+' + fmt(v.i).replace('.00', '') + '</div>' : '<div class="ln" style="color:var(--ink-3)">—</div>') + (v && v.e > 0 ? '<div class="ln exp">-' + fmt(v.e).replace('.00', '') + '</div>' : '') + '</button>';
      }
      bodyEl.innerHTML = html + '</div>'; setSummary(inc, exp, '本周');
      $$('[data-week]', bodyEl).forEach(function (b) {
        b.addEventListener('click', function () {
          var d = Number(b.getAttribute('data-week')), v = dm[prefix + '-' + String(d).padStart(2, '0')];
          state.sel = d; showDetail(monthText(S.appMonth.y, S.appMonth.m) + ' ' + d + ' 收支详情', v ? v.t : []); renderWeek();
        });
      });
    }
    function renderYear() {
      var months = [];
      for (var m = 0; m < 12; m++) {
        var tx = txOfMonth(S.appMonth.y, m); months.push({ m: m, inc: sum(tx, 'inc'), exp: sum(tx, 'exp') });
      }
      var max = Math.max.apply(null, months.map(function (x) { return Math.max(x.inc, x.exp); }).concat([1]));
      bodyEl.innerHTML = '<div class="year-grid">' + months.map(function (x) {
        return '<button class="year-cell' + (state.sel === x.m ? ' sel' : '') + '" data-ym="' + x.m + '"><b>' + (x.m + 1) + ' 月</b><div class="ln inc">收 ¥' + fmt(x.inc).replace('.00', '') + '</div><div class="ln exp">支 ¥' + fmt(x.exp).replace('.00', '') + '</div><div class="track" style="margin-top:6px"><i style="width:' + Math.round(x.exp / max * 100) + '%"></i></div></button>';
      }).join('') + '</div>';
      setSummary(months.reduce(function (s, x) { return s + x.inc; }, 0), months.reduce(function (s, x) { return s + x.exp; }, 0), '本年');
      $$('[data-ym]', bodyEl).forEach(function (b) {
        b.addEventListener('click', function () { setMonth(S.appMonth.y, Number(b.getAttribute('data-ym'))); state.mode = 'month'; state.sel = null; detailEl.style.display = 'none'; $$('.cal-seg button', host).forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-mode') === 'month'); }); render(); });
      });
    }
    function renderPicker() {
      detailEl.style.display = 'block';
      var months = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
      detailEl.innerHTML = '<h4>选择年月</h4><div class="ym-cols"><div class="ym-group"><b>年份</b><div class="ym-grid"><button data-y="' + (S.appMonth.y - 1) + '">‹ ' + (S.appMonth.y - 1) + '</button><button class="on" data-y="' + S.appMonth.y + '">' + S.appMonth.y + '</button><button data-y="' + (S.appMonth.y + 1) + '">' + (S.appMonth.y + 1) + ' ›</button></div></div><div class="ym-group"><b>月份</b><div class="ym-grid">' + months.map(function (mn, i) { return '<button data-m="' + i + '"' + (i === S.appMonth.m ? ' class="on"' : '') + '>' + mn + '</button>'; }).join('') + '</div></div></div>';
      $$('[data-y]', detailEl).forEach(function (b) { b.addEventListener('click', function () { setMonth(Number(b.getAttribute('data-y')), S.appMonth.m); renderPicker(); }); });
      $$('[data-m]', detailEl).forEach(function (b) { b.addEventListener('click', function () { setMonth(S.appMonth.y, Number(b.getAttribute('data-m'))); detailEl.style.display = 'none'; }); });
    }
    function render() {
      titleEl.textContent = state.mode === 'year' ? (S.appMonth.y + ' 年') : monthText(S.appMonth.y, S.appMonth.m);
      if (state.mode === 'month') renderMonth(); else if (state.mode === 'week') renderWeek(); else renderYear();
    }
    $('.cal-seg', host).addEventListener('click', function (e) {
      var b = e.target.closest('[data-mode]'); if (!b) return;
      state.mode = b.getAttribute('data-mode'); state.sel = null; detailEl.style.display = 'none';
      $$('.cal-seg button', host).forEach(function (x) { x.classList.remove('on'); }); b.classList.add('on'); render();
    });
    $('[data-cal="prev"]', host).addEventListener('click', function () { if (state.mode === 'year') setMonth(S.appMonth.y - 1, S.appMonth.m); else setMonth(S.appMonth.y, S.appMonth.m - 1); });
    $('[data-cal="next"]', host).addEventListener('click', function () { if (state.mode === 'year') setMonth(S.appMonth.y + 1, S.appMonth.m); else setMonth(S.appMonth.y, S.appMonth.m + 1); });
    titleEl.addEventListener('click', renderPicker);
    calendars.push({ render: render }); render();
  }
  function renderChartsView() {
    var tx = txOfMonth(S.appMonth.y, S.appMonth.m);
    renderDonut($('#view-charts .donut-wrap'), tx);
    var bars = $('#view-charts .bars'); if (!bars) return;
    var months = [];
    for (var i = 5; i >= 0; i--) { var d = new Date(S.appMonth.y, S.appMonth.m - i, 1); months.push({ y: d.getFullYear(), m: d.getMonth(), label: (d.getMonth() + 1) + '月' }); }
    var vals = months.map(function (o) { return sum(txOfMonth(o.y, o.m), 'exp'); }), max = Math.max.apply(null, vals.concat([1]));
    bars.innerHTML = months.map(function (o, i) { return '<div class="bar-col' + (i === 5 ? ' now' : '') + '"><div class="bar' + (i === 5 ? ' now' : '') + '"' + (i === 5 ? ' data-v="' + short(vals[i]) + '"' : '') + ' style="height:' + Math.max(3, Math.round(vals[i] / max * 100)) + '%"></div><span>' + o.label + '</span></div>'; }).join('');
  }

  /* ---------- 通知中心（根据真实数据生成） ---------- */
  function buildNotices() {
    var out = [], tx = txOfMonth(S.appMonth.y, S.appMonth.m);
    sharedLedgers().forEach(function (l) {
      var s = settleOf(l);
      if (s.length) out.push({ i: '🤝', t: l.name + ' 有待结算', p: s.join('；'), time: '本月' });
    });
    var rank = rankOf(tx), over = [];
    Object.keys(S.budget.cats || {}).forEach(function (k) {
      var b = Number(S.budget.cats[k] || 0), used = 0;
      rank.forEach(function (r) { if (r.name === k) used = r.total; });
      if (b > 0 && used >= b * 0.8) over.push(k + ' 已用 ' + Math.round(used / b * 100) + '%');
    });
    if (over.length) out.push({ i: '📊', t: '本月预算提醒', p: over.join('、') + '，注意控制支出。', time: '本月' });
    if (!tx.length) out.push({ i: '🌿', t: '开始记录本月账目', p: '本月还没有任何记录，点底部「记一笔」开始吧。', time: '刚刚' });
    S.notices = out;
  }
  function renderNotices() {
    buildNotices();
    var box = $('#noticeList'); if (!box) return;
    box.innerHTML = S.notices.length ? S.notices.map(function (n) { return '<div class="notice-item"><div class="ni">' + n.i + '</div><div><b>' + esc(n.t) + '</b><p>' + esc(n.p) + '</p><time>' + esc(n.time) + '</time></div></div>'; }).join('') : '<div style="padding:16px;font-size:12px;color:var(--ink-3)">暂无通知</div>';
    var badge = $('#noticeBadge'); badge.style.display = S.notices.length ? 'grid' : 'none'; badge.textContent = S.notices.length;
  }

  /* ---------- 导入微信 / 支付宝 CSV（本地解析） ---------- */
  var STEPS = {
    wechat: '微信：我 → 服务 → 钱包 → 账单 → 右上角「常见问题」→ 下载账单 → 用于个人对账 → 选时间范围，邮件里的压缩包解压后得到 CSV。',
    alipay: '支付宝：我的 → 账单 → 右上角「…」→ 开具交易流水证明 → 用于个人对账 → 选时间范围，下载解压后得到 CSV。'
  };
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (q) { if (ch === '"') { if (text.charAt(i + 1) === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (ch !== '\r') cur += ch;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim(); }); });
  }
  function guessCat(s) {
    var rules = [[/餐饮|咖啡|外卖|美食|饭|奶茶|食品|餐厅|早餐|午餐|晚餐/, '🍜 餐饮'], [/打车|交通|地铁|公交|加油|高铁|机票|停车|出行/, '🚕 交通'], [/购物|超市|服饰|电商|淘宝|京东|日用|盒马/, '🛍️ 购物'], [/房租|物业|水电|燃气|居住/, '🏠 居住'], [/电影|娱乐|游戏|KTV|聚会/, '🎮 娱乐']];
    for (var i = 0; i < rules.length; i++) if (rules[i][0].test(s)) return rules[i][1];
    return '☕ 其他';
  }
  function parseRows(text) {
    var rows = parseCSV(text); if (rows.length < 2) return [];
    var head = rows[0].map(function (h) { return String(h).replace(/\s/g, ''); });
    function find(re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; }
    var ti = find(/交易时间|交易创建时间|时间|日期/), ni = find(/交易对方|商品名称|商品|商户/), ai = find(/金额/), si = find(/收\/支|收支/), ci = find(/商品|备注/);
    if (ti < 0 || ai < 0) return [];
    return rows.slice(1).map(function (r) {
      var raw = String(r[ai] || '').replace(/[¥￥,\s]/g, ''), amt = Math.abs(Number(raw)) || 0;
      var isInc = /收/.test(si >= 0 ? String(r[si] || '') : '') || /^\+/.test(raw);
      var mt = String(r[ti] || '').match(/(20\d{2})[-/年](\d{1,2})[-/月](\d{1,2})/);
      var y = mt ? Number(mt[1]) : S.appMonth.y, mo = mt ? Number(mt[2]) - 1 : S.appMonth.m, d = mt ? Number(mt[3]) : 1;
      var name = (ni >= 0 ? String(r[ni] || '') : '').trim() || '账单导入';
      return { y: y, m: mo, d: d, name: name, amt: isInc ? amt : -amt, cat: guessCat(name + ' ' + (ci >= 0 ? String(r[ci] || '') : '')) };
    }).filter(function (x) { return x.amt > 0; });
  }
  function resetImport() {
    S.importRows = [];
    $('#importPreview').style.display = 'none'; $('#importPreview').innerHTML = '';
    $('#importConfirm').disabled = true; $('#importConfirm').textContent = '导入';
    $('#importFileName').textContent = '支持 .csv / .txt，也可先点「载入示例」体验'; $('#importFile').value = '';
  }
  function renderImportPreview() {
    var box = $('#importPreview');
    if (!S.importRows.length) { resetImport(); return; }
    box.style.display = 'block';
    box.innerHTML = '<table><thead><tr><th>日期</th><th>名称</th><th>分类</th><th>金额</th></tr></thead><tbody>' + S.importRows.slice(0, 6).map(function (r) { return '<tr><td>' + (r.m + 1) + '/' + r.d + '</td><td>' + esc(r.name) + '</td><td>' + esc(r.cat) + '</td><td style="color:' + (r.amt > 0 ? 'var(--income)' : 'var(--expense)') + '">' + (r.amt > 0 ? '+' : '-') + '¥' + r.amt.toFixed(2) + '</td></tr>'; }).join('') + '</tbody></table>';
    var btn = $('#importConfirm'); btn.disabled = false; btn.textContent = '导入 ' + S.importRows.length + ' 笔';
    $('#importFileName').textContent = '已解析 ' + S.importRows.length + ' 笔，预览前 6 笔';
  }
  function setImportStep() { $('#importStep').textContent = STEPS[S.importSrc]; }
  $('#importBtn').addEventListener('click', function () { resetImport(); setImportStep(); });
  $$('.import-tabs button').forEach(function (b) { b.addEventListener('click', function () { $$('.import-tabs button').forEach(function (x) { x.classList.remove('on'); }); b.classList.add('on'); S.importSrc = b.getAttribute('data-src'); setImportStep(); resetImport(); }); });
  $('#importFile').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var text = '';
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(reader.result); }
      catch (e) { try { text = new TextDecoder('gbk').decode(reader.result); } catch (e2) { text = ''; } }
      S.importRows = parseRows(text);
      if (!S.importRows.length) { alert('未识别到有效流水，请确认文件是微信 / 支付宝导出的 CSV'); resetImport(); return; }
      renderImportPreview();
    };
    reader.readAsArrayBuffer(f);
  });
  $('#importDemo').addEventListener('click', function () {
    S.importRows = [
      { y: S.appMonth.y, m: S.appMonth.m, d: 12, name: '星巴克咖啡', amt: -36, cat: '🍜 餐饮' },
      { y: S.appMonth.y, m: S.appMonth.m, d: 11, name: '滴滴出行', amt: -28.5, cat: '🚕 交通' },
      { y: S.appMonth.y, m: S.appMonth.m, d: 10, name: '盒马鲜生', amt: -168.4, cat: '🛍️ 购物' },
      { y: S.appMonth.y, m: S.appMonth.m, d: 5, name: '工资收入', amt: 15000, cat: '💰 工资' }
    ];
    renderImportPreview();
  });
  $('#importConfirm').addEventListener('click', function () {
    var l = personalLedger(); if (!l) { alert('请先创建账本'); return; }
    var chain = Promise.resolve();
    S.importRows.forEach(function (r) {
      chain = chain.then(function () {
        return DB.addTransaction({ ledgerId: l.id, kind: r.amt > 0 ? 'inc' : 'exp', amount: Math.abs(r.amt), category: r.cat, note: r.name, txDate: dayStr(r.y, r.m, r.d), memberId: null });
      });
    });
    chain.then(function () {
      var first = S.importRows[0]; setMonth(first.y, first.m);
      return refresh();
    }).then(function () { importMask.close(); resetImport(); });
  });
  $$('.import-tabs button').forEach(function (b) {
    b.addEventListener('click', function () {
      $$('.import-tabs button').forEach(function (x) { x.classList.remove('on'); });
      b.classList.add('on'); S.importSrc = b.getAttribute('data-src'); $('#importStep').textContent = STEPS[S.importSrc]; resetImport();
    });
  });
  $('#importBtn').addEventListener('click', resetImport);
  $('#importStep').textContent = STEPS.wechat;

  /* ---------- 数据备份 ---------- */
  function download(name, text) {
    var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  $('#exportDataBtn').addEventListener('click', function () {
    DB.exportAll().then(function (data) { download('暖账备份-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(data, null, 2)); });
  });
  $('#importDataBtn').addEventListener('click', function () { $('#backupFile').click(); });
  $('#backupFile').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var data;
      try { data = JSON.parse(reader.result); } catch (e) { alert('备份文件不是有效的 JSON'); return; }
      DB.importData(data).then(function (r) { return refresh(); }).then(function () { alert('导入完成，已合并数据'); });
    };
    reader.readAsText(f); this.value = '';
  });
  $('#clearDataBtn').addEventListener('click', function () {
    if (!confirm('确定要清空本机全部账本数据吗？此操作不可恢复，建议先导出备份。')) return;
    DB.clearAll().then(function () { return DB.seed(); }).then(function () { S.currentTeam = null; return refresh(); }).then(function () { alert('已清空，账本已恢复为空白状态'); });
  });

  /* ---------- 总渲染与静态事件 ---------- */
  function renderAll() {
    $$('[data-monthpill] strong').forEach(function (el) { el.textContent = monthText(S.appMonth.y, S.appMonth.m); });
    applyProfile();
    renderDashboard(); renderPersonalTx(); renderLedgers(); renderTeams(); renderSettings(); renderChartsView(); renderNotices();
    calendars.forEach(function (c) { c.render(); });
  }
  $$('[data-view]').forEach(function (b) { b.addEventListener('click', function () { go(b.getAttribute('data-view')); }); });
  $$('[data-dashtab]').forEach(function (b) { b.addEventListener('click', function () { go(b.getAttribute('data-dashtab') === 'overview' ? 'dash' : 'summary'); }); });
  $$('[data-goto]').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); go(a.getAttribute('data-goto')); }); });
  var themeBtn = $('#themeBtn');
  var savedTheme = localStorage.getItem('warmledger_theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);
  themeBtn.querySelector('span').textContent = savedTheme === 'dark' ? '切换浅色模式' : '切换深色模式';
  themeBtn.addEventListener('click', function () {
    var r = document.documentElement, dark = r.getAttribute('data-theme') === 'dark';
    r.setAttribute('data-theme', dark ? 'light' : 'dark');
    localStorage.setItem('warmledger_theme', dark ? 'light' : 'dark');
    themeBtn.querySelector('span').textContent = dark ? '切换深色模式' : '切换浅色模式';
  });
  $$('[data-monthpill]').forEach(function (pill) {
    $$('[data-mstep]', pill).forEach(function (b) { b.addEventListener('click', function () { setMonth(S.appMonth.y, S.appMonth.m + Number(b.getAttribute('data-mstep'))); }); });
    var title = $('strong', pill);
    if (title) { title.title = '点击选择年月'; title.addEventListener('click', function (e) { e.stopPropagation(); openMonthPicker(title); }); }
  });
  $('#mpClose').addEventListener('click', closeMonthPicker);
  document.addEventListener('click', function (e) {
    if (!$('#monthPicker').contains(e.target) && !(e.target.closest && e.target.closest('[data-monthpill] strong'))) closeMonthPicker();
  });
  var noticeBtn = $('#noticeBtn'), noticePanel = $('#noticePanel');
  noticeBtn.addEventListener('click', function (e) {
    e.stopPropagation(); var will = !noticePanel.classList.contains('show');
    noticePanel.classList.toggle('show', will); noticeBtn.setAttribute('aria-expanded', String(will));
  });
  $('#noticeReadAll').addEventListener('click', function () { noticePanel.classList.remove('show'); noticeBtn.setAttribute('aria-expanded', 'false'); $('#noticeBadge').style.display = 'none'; });
  document.addEventListener('click', function (e) { if (!noticePanel.contains(e.target) && e.target !== noticeBtn) noticePanel.classList.remove('show'); });
  $('#welcomeStart').addEventListener('click', function () {
    var n = $('#welcomeName').value.trim() || '我';
    S.profile = { avatar: '👩', name: n };
    DB.setMeta('profile', S.profile).then(function () { $('#welcomeMask').classList.remove('show'); return refresh(); });
  });

  /* ---------- 启动 ---------- */
  $$('[data-calendar]').forEach(initCalendar);
  renderQuickCats();
  DB.seed()
    .then(function () { return DB.getMeta('profile', null); })
    .then(function (p) { if (!p || !p.name) $('#welcomeMask').classList.add('show'); return loadAll(); })
    .then(function () { renderAll(); })
    .catch(function (err) { console.error(err); alert('本地数据初始化失败：' + (err && err.message ? err.message : err)); });
  if ('serviceWorker' in navigator && !window.Capacitor) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
})();
