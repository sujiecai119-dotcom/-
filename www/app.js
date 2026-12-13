/* 暖账离线版 · 前端逻辑（完全本地，零网络请求） */
(function () {
  'use strict';
  var DB = window.WLDB;
  var EMOJIS = ['👩', '👨', '🧑', '👧', '👦', '🐱', '🐶', '🌸', '🍀', '🌟', '🎨', '📷', '🏕️', '🏠', '👛', '📚'];
  var LEDGER_ICONS = ['📒', '👛', '🏠', '🏕️', '🍜', '🚗', '💼', '🎁', '🌸', '🐱', '⛺', '🎮'];

  var state = {
    profile: { name: '我', avatar: '👩' },
    ledgers: [],
    ledgerId: null,
    customCats: [],
    kind: 'exp',
    cat: '🍜 餐饮',
    payerId: null,
    month: new Date().getFullYear() + '-' + String(new Date().getMonth() + 1).padStart(2, '0')
  };

  var $ = function (id) { return document.getElementById(id); };
  function money(n) { return '¥' + Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }
  function fail(e) { toast((e && e.message) ? e.message : '操作失败'); }

  // ---------- 弹窗 ----------
  function openSheet(html) { $('sheet').innerHTML = html; $('sheetMask').classList.add('show'); }
  function closeSheet() { $('sheetMask').classList.remove('show'); }
  $('sheetMask').addEventListener('click', function (e) { if (e.target === $('sheetMask')) closeSheet(); });

  function emojiGrid(selected, set) {
    return '<div class="emoji-grid">' + EMOJIS.map(function (e) {
      return '<button type="button" data-emoji="' + e + '" class="' + (e === selected ? 'on' : '') + '">' + e + '</button>';
    }).join('') + '</div>';
  }
  function bindEmoji(picked) {
    $('sheet').querySelectorAll('[data-emoji]').forEach(function (b) {
      b.addEventListener('click', function () {
        $('sheet').querySelectorAll('[data-emoji]').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on'); picked.value = b.dataset.emoji;
      });
    });
  }

  // ---------- 分类 ----------
  function loadCategories() { return DB.listCategories().then(function (rows) { state.customCats = rows; }); }
  function renderCats() {
    var base = state.kind === 'exp' ? DB.EXP_CATS : DB.INC_CATS;
    var custom = state.customCats.filter(function (c) { return c.kind === state.kind; });
    var all = base.concat(custom.map(function (c) { return [c.emoji, c.name]; }));
    if (!all.some(function (c) { return (c[0] + ' ' + c[1]) === state.cat; })) state.cat = all[0][0] + ' ' + all[0][1];
    $('catGrid').innerHTML = all.map(function (c) {
      var label = c[0] + ' ' + c[1];
      return '<button class="cat ' + (label === state.cat ? 'on' : '') + '" data-cat="' + esc(label) + '"><span class="em">' + c[0] + '</span><span>' + esc(c[1]) + '</span></button>';
    }).join('') + '<button class="cat" id="addCatBtn"><span class="em">➕</span><span>添加</span></button>';
    $('catGrid').querySelectorAll('[data-cat]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.cat = b.dataset.cat;
        $('catGrid').querySelectorAll('.cat').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
      });
    });
    $('addCatBtn').addEventListener('click', openAddCategory);
  }

  function openAddCategory() {
    var picked = { value: '🐶' };
    openSheet('<h3>添加分类</h3><p class="msub">自定义分类会出现在记一笔里</p>' +
      '<div class="field"><label>选择图标</label>' + emojiGrid(picked.value) + '</div>' +
      '<div class="field"><label>分类名称</label><input id="acName" maxlength="12" placeholder="例如：宠物、健身"></div>' +
      '<div class="sheet-actions"><button class="ghost" id="cancelSheet">取消</button><button class="primary" id="confirmAddCat">添加</button></div>');
    bindEmoji(picked);
    $('cancelSheet').addEventListener('click', closeSheet);
    $('confirmAddCat').addEventListener('click', function () {
      var name = $('acName').value.trim();
      if (!name) { toast('请填写分类名称'); return; }
      DB.addCategory(picked.value, name, state.kind).then(function () {
        return loadCategories();
      }).then(function () {
        state.cat = picked.value + ' ' + name; renderCats(); closeSheet(); toast('分类已添加');
      }).catch(fail);
    });
  }

  document.querySelectorAll('.seg [data-kind]').forEach(function (b) {
    b.addEventListener('click', function () {
      state.kind = b.dataset.kind;
      document.querySelectorAll('.seg [data-kind]').forEach(function (x) { x.classList.toggle('on', x === b); });
      renderCats();
    });
  });

  // ---------- 账本 ----------
  function currentLedger() { return state.ledgers.find(function (l) { return l.id === state.ledgerId; }) || null; }
  function loadLedgers() {
    return DB.listLedgers().then(function (rows) {
      state.ledgers = rows;
      if (!rows.some(function (l) { return l.id === state.ledgerId; })) state.ledgerId = rows.length ? rows[0].id : null;
      renderLedgerStrip();
      return loadLedgerData();
    });
  }
  function renderLedgerStrip() {
    $('ledgerStrip').innerHTML = state.ledgers.map(function (l) {
      return '<button class="ledger-chip ' + (l.id === state.ledgerId ? 'on' : '') + '" data-ledger="' + l.id + '"><span class="em">' + l.icon + '</span>' + esc(l.name) + '</button>';
    }).join('') + '<button class="ledger-chip" id="editLedgerChip">✎ 管理</button>' +
      '<button class="ledger-chip" id="newLedgerChip">＋ 新建</button>';
    $('ledgerStrip').querySelectorAll('[data-ledger]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.ledgerId = Number(btn.dataset.ledger);
        state.payerId = null;
        renderLedgerStrip();
        loadLedgerData().then(renderPayerRow);
      });
    });
    $('newLedgerChip').addEventListener('click', openNewLedger);
    $('editLedgerChip').addEventListener('click', openLedgerManager);
  }

  function openLedgerManager() {
    openSheet('<h3>管理账本</h3><p class="msub">点账本可修改名称图标或删除</p>' +
      state.ledgers.map(function (l) {
        return '<div class="list-item"><div class="li-ico">' + l.icon + '</div><div class="li-main"><b>' + esc(l.name) + '</b><span>' + (l.type === 'shared' ? '共享账本' : '个人账本') + '</span></div><button class="li-btn" data-edit="' + l.id + '">编辑</button></div>';
      }).join('') +
      '<div class="sheet-actions"><button class="ghost" id="cancelSheet">关闭</button></div>');
    $('cancelSheet').addEventListener('click', closeSheet);
    $('sheet').querySelectorAll('[data-edit]').forEach(function (b) {
      b.addEventListener('click', function () { openEditLedger(Number(b.dataset.edit)); });
    });
  }

  function openNewLedger() {
    var picked = { value: '📒' };
    var ic = LEDGER_ICONS.map(function (e) {
      return '<button type="button" data-emojii="' + e + '" class="' + (e === picked.value ? 'on' : '') + '">' + e + '</button>';
    }).join('');
    openSheet('<h3>新建账本</h3><p class="msub">个人账本自己记，共享账本可添加成员一起记</p>' +
      '<div class="field"><label>账本类型</label><select id="nlType"><option value="personal">个人账本</option><option value="shared">共享账本（多人）</option></select></div>' +
      '<div class="field"><label>选择图标</label><div class="emoji-grid" id="nlIcons">' + ic + '</div></div>' +
      '<div class="field"><label>账本名称</label><input id="nlName" maxlength="24" placeholder="例如：周末露营小队"></div>' +
      '<div class="sheet-actions"><button class="ghost" id="cancelSheet">取消</button><button class="primary" id="confirmNewLedger">创建</button></div>');
    $('nlIcons').querySelectorAll('[data-emojii]').forEach(function (b) {
      b.addEventListener('click', function () {
        $('nlIcons').querySelectorAll('button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on'); picked.value = b.dataset.emojii;
      });
    });
    $('cancelSheet').addEventListener('click', closeSheet);
    $('confirmNewLedger').addEventListener('click', function () {
      var name = $('nlName').value.trim();
      if (!name) { toast('请填写账本名称'); return; }
      var type = $('nlType').value;
      DB.addLedger({ name: name, icon: picked.value, type: type }).then(function (id) {
        if (type === 'shared') return DB.addMember(id, state.profile.name, state.profile.avatar, 'owner').then(function () { return id; });
        return id;
      }).then(function (id) {
        state.ledgerId = id; closeSheet(); return loadLedgers();
      }).then(function () { toast('账本已创建'); }).catch(fail);
    });
  }

  function openEditLedger(id) {
    var l = currentLedger();
    if (!l || l.id !== id) { l = state.ledgers.find(function (x) { return x.id === id; }); }
    if (!l) return;
    var picked = { value: l.icon };
    var ic = LEDGER_ICONS.map(function (e) {
      return '<button type="button" data-emojii="' + e + '" class="' + (e === picked.value ? 'on' : '') + '">' + e + '</button>';
    }).join('');
    openSheet('<h3>账本设置</h3><p class="msub">修改图标与名称，或删除账本</p>' +
      '<div class="field"><label>选择图标</label><div class="emoji-grid" id="nlIcons">' + ic + '</div></div>' +
      '<div class="field"><label>账本名称</label><input id="elName" maxlength="24" value="' + esc(l.name) + '"></div>' +
      '<div class="sheet-actions"><button class="ghost" id="cancelSheet">取消</button><button class="primary" id="confirmEditLedger">保存</button></div>' +
      '<div class="sheet-actions"><button class="ghost" id="deleteLedger" style="color:var(--expense)">删除此账本</button></div>');
    $('nlIcons').querySelectorAll('[data-emojii]').forEach(function (b) {
      b.addEventListener('click', function () {
        $('nlIcons').querySelectorAll('button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on'); picked.value = b.dataset.emojii;
      });
    });
    $('cancelSheet').addEventListener('click', closeSheet);
    $('confirmEditLedger').addEventListener('click', function () {
      var name = $('elName').value.trim();
      if (!name) { toast('请填写账本名称'); return; }
      DB.updateLedger(id, { name: name, icon: picked.value }).then(function () {
        closeSheet(); return loadLedgers();
      }).then(function () { toast('已保存'); }).catch(fail);
    });
    $('deleteLedger').addEventListener('click', function () {
      if (!confirm('确定删除「' + l.name + '」及其全部流水吗？此操作不可恢复。')) return;
      DB.deleteLedger(id).then(function () {
        state.ledgerId = null; closeSheet(); return loadLedgers();
      }).then(function () { toast('账本已删除'); }).catch(fail);
    });
  }

  // ---------- 记账 ----------
  function renderPayerRow() {
    var l = currentLedger();
    if (!l || l.type !== 'shared') { $('payerRow').style.display = 'none'; return; }
    DB.listMembers(l.id).then(function (members) {
      if (!members.length) { $('payerRow').style.display = 'none'; state.payerId = null; return; }
      $('payerRow').style.display = 'flex';
      $('payerSelect').innerHTML = members.map(function (m) {
        return '<option value="' + m.id + '">' + m.avatar + ' ' + esc(m.name) + '</option>';
      }).join('');
      var valid = members.some(function (m) { return m.id === state.payerId; });
      if (!valid) state.payerId = members[0].id;
      $('payerSelect').value = String(state.payerId);
    }).catch(fail);
  }
  $('payerSelect').addEventListener('change', function () { state.payerId = Number($('payerSelect').value); });

  function saveTx() {
    if (!state.ledgerId) { toast('请先创建或选择账本'); return; }
    var amount = Number($('amountInput').value);
    if (!amount || amount <= 0) { toast('请输入有效金额'); return; }
    var l = currentLedger();
    var btn = $('saveTxBtn'); btn.disabled = true;
    DB.addTransaction({
      ledgerId: state.ledgerId, kind: state.kind, amount: amount, category: state.cat,
      note: $('noteInput').value.trim(),
      txDate: new Date().getFullYear() + '-' + String(new Date().getMonth() + 1).padStart(2, '0') + '-' + String(new Date().getDate()).padStart(2, '0'),
      memberId: l && l.type === 'shared' ? state.payerId : null
    }).then(function () {
      $('amountInput').value = ''; $('noteInput').value = '';
      return loadLedgerData();
    }).then(function () { toast('已保存'); }).catch(fail).then(function () { btn.disabled = false; });
  }
  $('saveTxBtn').addEventListener('click', saveTx);

  // ---------- 渲染 ----------
  function renderBudget(s) {
    var wrap = $('budgetWrap');
    if (!wrap) {
      wrap = document.createElement('div'); wrap.id = 'budgetWrap'; wrap.className = 'card';
      wrap.style.padding = '12px 16px';
      var panel = document.querySelector('.stat-panel');
      panel.parentNode.insertBefore(wrap, panel.nextSibling);
    }
    DB.getBudget('total').then(function (budget) {
      if (!budget || budget <= 0) { wrap.style.display = 'none'; return; }
      wrap.style.display = 'block';
      var pct = Math.min(100, Math.round(s.expense / budget * 100));
      wrap.innerHTML = '<div class="card-head" style="margin-bottom:8px"><h3 style="font-size:13px">月度预算</h3><span class="sub">' + money(s.expense) + ' / ' + money(budget) + '</span></div>' +
        '<div class="track" style="height:8px;background:var(--surface-2);border-radius:99px;overflow:hidden"><i style="display:block;height:100%;width:' + pct + '%;background:' + (pct >= 90 ? 'var(--expense)' : 'var(--brand)') + ';border-radius:99px"></i></div>' +
        '<p class="muted" style="font-size:11px;margin-top:6px">已用 ' + pct + '%' + (pct >= 100 ? ' · 已超预算' : '') + '</p>';
    });
  }

  function loadLedgerData() {
    if (!state.ledgerId) {
      $('statExpense').textContent = $('statIncome').textContent = $('statBalance').textContent = '¥0.00';
      $('rankList').innerHTML = '<div class="empty">还没有账本，点上方「新建账本」开始</div>';
      $('txList').innerHTML = '<div class="empty">暂无流水</div>';
      $('memberList').innerHTML = '<div class="empty">暂无成员</div>';
      $('settleBox').style.display = 'none';
      return Promise.resolve();
    }
    return Promise.all([
      DB.stats(state.ledgerId, state.month),
      DB.listTransactions(state.ledgerId),
      DB.listMembers(state.ledgerId)
    ]).then(function (r) {
      var s = r[0], txs = r[1], members = r[2];
      var memberMap = {};
      members.forEach(function (m) { memberMap[m.id] = m.name; });
      $('statExpense').textContent = money(s.expense);
      $('statIncome').textContent = money(s.income);
      $('statBalance').textContent = money(s.balance);
      $('monthLabel').textContent = state.month.replace('-', ' 年 ') + ' 月 · 共 ' + s.count + ' 笔';
      $('monthText').textContent = state.month.replace('-', ' 年 ') + ' 月';
      $('rankSub').textContent = state.month + ' 分类排行';
      if (!s.rank.length) $('rankList').innerHTML = '<div class="empty">本月还没有支出记录</div>';
      else {
        var max = s.rank[0].total || 1;
        $('rankList').innerHTML = s.rank.map(function (r) {
          return '<div class="rank-row"><span class="nm">' + esc(r.category) + '</span><div class="track"><i style="width:' + Math.round(r.total / max * 100) + '%"></i></div><span class="vl tnum">' + money(r.total) + '</span></div>';
        }).join('');
      }
      renderTx(txs.filter(function (t) { return String(t.txDate).indexOf(state.month) === 0; }), memberMap);
      renderBudget(s);
      return renderMembers();
    }).catch(fail);
  }

  function renderTx(items, memberMap) {
    memberMap = memberMap || {};
    $('txCount').textContent = items.length + ' 笔';
    if (!items.length) { $('txList').innerHTML = '<div class="empty">本月还没有流水，记一笔试试</div>'; return; }
    $('txList').innerHTML = items.map(function (t) {
      var em = String(t.category || '💳').split(' ')[0];
      var extra = t.note ? esc(t.note) : esc(t.category);
      var who = t.memberId && memberMap[t.memberId] ? ' · ' + esc(memberMap[t.memberId]) : '';
      return '<div class="tx"><div class="ico">' + em + '</div><div class="info"><b>' + extra + '</b><span>' + esc(t.txDate) + ' · ' + esc(t.category) + who + '</span></div>' +
        '<div class="amt ' + (t.kind === 'inc' ? 'inc' : 'exp') + '">' + (t.kind === 'inc' ? '+' : '-') + money(t.amount) + '</div>' +
        '<button class="del" data-del="' + t.id + '" title="删除">✕</button></div>';
    }).join('');
    $('txList').querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!confirm('删除这笔流水？')) return;
        DB.deleteTransaction(b.dataset.del).then(function () { return loadLedgerData(); }).then(function () { toast('已删除'); }).catch(fail);
      });
    });
  }

  function renderMembers() {
    var l = currentLedger();
    if (!l || l.type !== 'shared' || !state.ledgerId) {
      $('memberCard').style.display = 'none'; return Promise.resolve();
    }
    $('memberCard').style.display = 'block';
    $('inviteBtn').style.display = 'inline-block';
    return Promise.all([DB.listMembers(state.ledgerId), DB.settlements(state.ledgerId, state.month)]).then(function (r) {
      var members = r[0], settle = r[1];
      $('memberList').innerHTML = members.length ? members.map(function (m) {
        return '<div class="member-row"><span class="av">' + m.avatar + '</span><span>' + esc(m.name) + '</span><span class="role">' + (m.role === 'owner' ? '创建者' : '成员') + '</span>' +
          '<button class="rm" data-rm="' + m.id + '" title="移除">✕</button></div>';
      }).join('') : '<div class="empty">还没有成员，点右上添加</div>';
      $('memberList').querySelectorAll('[data-rm]').forEach(function (b) {
        b.addEventListener('click', function () {
          if (!confirm('移除该成员？其已记的流水会保留。')) return;
          DB.deleteMember(b.dataset.rm).then(function () { return renderMembers(); }).then(function () { toast('已移除'); }).catch(fail);
        });
      });
      if (settle.length) {
        $('settleBox').style.display = 'block';
        $('settleList').innerHTML = settle.map(function (x) {
          return '<div class="settle-row"><span>' + x.fromAvatar + ' ' + esc(x.from) + '</span><span>→</span><span>' + x.toAvatar + ' ' + esc(x.to) + '</span><b>' + money(x.amount) + '</b></div>';
        }).join('');
      } else $('settleBox').style.display = 'none';
    }).catch(fail);
  }

  // ---------- 月份 ----------
  function shiftMonth(delta) {
    var p = state.month.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1 + delta, 1);
    state.month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    loadLedgerData();
  }
  $('prevMonth').addEventListener('click', function () { shiftMonth(-1); });
  $('nextMonth').addEventListener('click', function () { shiftMonth(1); });

  // ---------- 成员添加 ----------
  $('inviteBtn').addEventListener('click', function () {
    openSheet('<h3>添加成员</h3><p class="msub">成员只保存在本机账本里。要与其他设备同步，请在设置中导出账本文件发给对方导入。</p>' +
      '<div class="field"><label>选择头像</label>' + emojiGrid('🙂') + '</div>' +
      '<div class="field"><label>成员昵称</label><input id="imName" maxlength="16" placeholder="例如：阿哲"></div>' +
      '<div class="sheet-actions"><button class="ghost" id="cancelSheet">取消</button><button class="primary" id="confirmInvite">添加</button></div>');
    var picked = { value: '🙂' }; bindEmoji(picked);
    $('cancelSheet').addEventListener('click', closeSheet);
    $('confirmInvite').addEventListener('click', function () {
      var name = $('imName').value.trim();
      if (!name) { toast('请填写昵称'); return; }
      DB.addMember(state.ledgerId, name, picked.value).then(function () {
        closeSheet(); return renderMembers();
      }).then(function () { toast('成员已添加'); }).catch(fail);
    });
  });

  // ---------- 设置与备份 ----------
  $('settingsBtn').addEventListener('click', openSettings);
  function openSettings() {
    openSheet('<h3>设置与备份</h3><p class="msub">个人资料、预算与数据管理</p>' +
      '<div class="setting-group"><h4>个人资料</h4>' +
        '<div class="field"><label>头像</label>' + emojiGrid(state.profile.avatar) + '</div>' +
        '<div class="field"><label>昵称</label><input id="setName" maxlength="24" value="' + esc(state.profile.name) + '"></div>' +
        '<button class="primary wide" id="saveProfile">保存资料</button></div>' +
      '<div class="setting-group"><h4>月度总预算</h4>' +
        '<div class="field"><input id="setBudget" type="number" min="0" step="0.01" placeholder="例如：6000" value=""></div>' +
        '<button class="primary wide" id="saveBudget">保存预算</button></div>' +
      '<div class="setting-group"><h4>数据备份与迁移</h4>' +
        '<div class="list-item"><div class="li-ico">💾</div><div class="li-main"><b>导出全部数据</b><span>所有账本、流水、成员，存成备份文件</span></div><button class="li-btn" id="exportAll">导出</button></div>' +
        '<div class="list-item"><div class="li-ico">📒</div><div class="li-main"><b>导出当前账本</b><span>只导出正在看的账本，可发给成员</span></div><button class="li-btn" id="exportOne">导出</button></div>' +
        '<div class="list-item"><div class="li-ico">📥</div><div class="li-main"><b>导入备份</b><span>从备份文件恢复，自动跳过重复流水</span></div><button class="li-btn" id="importBtn">导入</button></div>' +
        '<p class="data-tip">换手机时：在旧设备「导出全部数据」，把文件传到新设备后「导入备份」即可。共享账本要让成员看到同一份数据，把「导出当前账本」的文件发给对方导入。</p></div>' +
      '<div class="sheet-actions"><button class="ghost" id="clearData" style="color:var(--expense)">清空所有数据</button></div>');
    var picked = { value: state.profile.avatar }; bindEmoji(picked);
    $('cancelSheet');
    DB.getBudget('total').then(function (b) { if ($('setBudget')) $('setBudget').value = b || ''; });
    $('saveProfile').addEventListener('click', function () {
      var name = $('setName').value.trim();
      if (!name) { toast('请填写昵称'); return; }
      state.profile = { name: name, avatar: picked.value };
      DB.setMeta('profile', state.profile).then(function () {
        $('greeting').textContent = '你好，' + name + ' 👋';
        closeSheet(); toast('资料已保存');
      }).catch(fail);
    });
    $('saveBudget').addEventListener('click', function () {
      DB.setBudget('total', Number($('setBudget').value)).then(function () {
        closeSheet(); return loadLedgerData();
      }).then(function () { toast('预算已保存'); }).catch(fail);
    });
    $('exportAll').addEventListener('click', function () {
      DB.exportAll().then(function (data) {
        download('暖账备份-' + today() + '.json', data);
        toast('已导出全部数据');
      }).catch(fail);
    });
    $('exportOne').addEventListener('click', function () {
      if (!state.ledgerId) { toast('请先选择账本'); return; }
      DB.exportLedger(state.ledgerId).then(function (data) {
        var l = currentLedger();
        download('暖账账本-' + l.name + '-' + today() + '.json', data);
        toast('已导出账本');
      }).catch(fail);
    });
    $('importBtn').addEventListener('click', pickImport);
    $('clearData').addEventListener('click', function () {
      if (!confirm('确定清空本机所有账本与流水吗？建议先导出备份。此操作不可恢复。')) return;
      DB.clearAll().then(function () { location.reload(); }).catch(fail);
    });
  }

  function today() { var d = new Date(); return '' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); }
  function download(name, obj) {
    var blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
  }
  function pickImport() {
    var input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
    input.addEventListener('change', function () {
      var f = input.files && input.files[0]; if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        var data;
        try { data = JSON.parse(reader.result); } catch (e) { toast('文件不是有效的 JSON'); return; }
        DB.importData(data).then(function (r) {
          closeSheet(); state.ledgerId = null;
          return loadLedgers().then(function () {
            toast('导入完成：' + r.ledgers + ' 个账本、' + r.transactions + ' 笔新流水');
          });
        }).catch(fail);
      };
      reader.onerror = function () { toast('读取文件失败'); };
      reader.readAsText(f, 'utf-8');
    });
    input.click();
  }

  // ---------- 导航 ----------
  document.querySelectorAll('[data-nav]').forEach(function (b) {
    b.addEventListener('click', function () {
      var nav = b.dataset.nav;
      if (nav === 'add') { $('amountInput').focus(); window.scrollTo({ top: 240, behavior: 'smooth' }); }
      else if (nav === 'members') { $('memberCard').scrollIntoView({ behavior: 'smooth' }); }
      else if (nav === 'me') { openSettings(); }
      else window.scrollTo({ top: 0, behavior: 'smooth' });
      document.querySelectorAll('[data-nav]').forEach(function (x) { x.classList.toggle('on', x === b); });
    });
  });

  // ---------- 启动 ----------
  function enterApp() {
    $('welcomeMask').classList.remove('show');
    $('app').style.display = 'block';
    $('greeting').textContent = '你好，' + state.profile.name + ' 👋';
    return loadCategories().then(function () { return loadLedgers(); }).then(function () { renderCats(); renderPayerRow(); }).catch(fail);
  }

  $('welcomeStart').addEventListener('click', function () {
    var name = $('welcomeName').value.trim() || '我';
    state.profile = { name: name, avatar: '👩' };
    DB.setMeta('profile', state.profile).then(enterApp).catch(fail);
  });

  function boot() {
    DB.seed().then(function () { return DB.getMeta('profile', null); }).then(function (p) {
      if (p && p.name) state.profile = p;
      if (!p || !p.name) {
        $('app').style.display = 'none';
        $('welcomeMask').classList.add('show');
      } else enterApp();
    }).catch(function (e) {
      toast(e.message || '启动失败');
      $('app').style.display = 'block';
      loadLedgers().catch(function () {});
    });
  }
  boot();

  // Service Worker：网页版用它离线缓存；Capacitor APK 内资源已打包，无需 SW（避免 WebView 内异常）
  if ('serviceWorker' in navigator && !window.Capacitor) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
