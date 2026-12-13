/* 暖账离线版 · IndexedDB 数据层
 * 全部数据只存本机浏览器，不依赖任何网络服务。
 * 对外暴露 window.WLDB（Promise 风格）。
 */
(function (global) {
  'use strict';

  var DB_NAME = 'warmledger_offline';
  var DB_VERSION = 1;
  var _db = null;

  var EXP_CATS = [['🍜', '餐饮'], ['🚕', '交通'], ['🛍️', '购物'], ['🏠', '居住'], ['🎮', '娱乐'], ['☕', '其他']];
  var INC_CATS = [['💰', '工资'], ['🎁', '奖金'], ['📈', '理财'], ['🧧', '红包'], ['🏠', '租金'], ['💼', '兼职']];

  function mkStore(db, name, indexKey) {
    var s = db.createObjectStore(name, { keyPath: 'id', autoIncrement: true });
    if (indexKey) s.createIndex(indexKey, indexKey, { unique: false });
    return s;
  }

  function open() {
    if (_db) return Promise.resolve(_db);
    return new Promise(function (resolve, reject) {
      if (!global.indexedDB) { reject(new Error('当前浏览器不支持本地数据库')); return; }
      var r = indexedDB.open(DB_NAME, DB_VERSION);
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
        if (!db.objectStoreNames.contains('ledgers')) mkStore(db, 'ledgers');
        if (!db.objectStoreNames.contains('members')) mkStore(db, 'members', 'ledgerId');
        if (!db.objectStoreNames.contains('transactions')) mkStore(db, 'transactions', 'ledgerId');
        if (!db.objectStoreNames.contains('categories')) mkStore(db, 'categories');
        if (!db.objectStoreNames.contains('budgets')) mkStore(db, 'budgets');
      };
      r.onsuccess = function () { _db = r.result; resolve(_db); };
      r.onerror = function () { reject(r.error || new Error('打开本地数据库失败')); };
      r.onblocked = function () { reject(new Error('数据库被其他页面占用，请关闭其他标签页后重试')); };
    });
  }

  function rq(request) {
    return new Promise(function (res, rej) {
      request.onsuccess = function () { res(request.result); };
      request.onerror = function () { rej(request.error || new Error('数据库操作失败')); };
    });
  }
  function done(tx) {
    return new Promise(function (res, rej) {
      tx.oncomplete = function () { res(); };
      tx.onerror = function () { rej(tx.error || new Error('事务失败')); };
      tx.onabort = function () { rej(tx.error || new Error('事务被中断')); };
    });
  }
  function all(store, mode) {
    return open().then(function (db) {
      return rq(db.transaction(store, mode || 'readonly').objectStore(store).getAll());
    });
  }
  function byIndex(store, indexKey, value) {
    return open().then(function (db) {
      var idx = db.transaction(store, 'readonly').objectStore(store).index(indexKey);
      return rq(idx.getAll(value));
    });
  }
  function putOne(store, obj) {
    return open().then(function (db) {
      var tx = db.transaction(store, 'readwrite');
      var req = tx.objectStore(store).put(obj);
      var p = done(tx);
      return rq(req).then(function () { return p; });
    });
  }
  function addOne(store, obj) {
    return open().then(function (db) {
      var tx = db.transaction(store, 'readwrite');
      var req = tx.objectStore(store).add(obj);
      var p = done(tx);
      return rq(req).then(function (id) { return p.then(function () { return id; }); });
    });
  }
  function delOne(store, id) {
    return open().then(function (db) {
      var tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(Number(id));
      return done(tx);
    });
  }

  // ---------- meta ----------
  function getMeta(k, fallback) {
    return open().then(function (db) {
      return rq(db.transaction('meta', 'readonly').objectStore('meta').get(k));
    }).then(function (row) { return row ? row.v : fallback; });
  }
  function setMeta(k, v) {
    return putOne('meta', { k: k, v: v });
  }

  // ---------- 账本 ----------
  function listLedgers() {
    return all('ledgers').then(function (rows) { return rows.sort(function (a, b) { return a.id - b.id; }); });
  }
  function addLedger(o) {
    return addOne('ledgers', { name: o.name, icon: o.icon || '📒', type: o.type || 'personal', createdAt: Date.now() });
  }
  function updateLedger(id, patch) {
    return open().then(function (db) {
      var tx = db.transaction('ledgers', 'readwrite');
      var st = tx.objectStore('ledgers');
      return rq(st.get(Number(id))).then(function (row) {
        if (!row) throw new Error('账本不存在');
        Object.keys(patch).forEach(function (k) { row[k] = patch[k]; });
        st.put(row);
        return done(tx).then(function () { return row; });
      });
    });
  }
  function deleteLedger(id) {
    id = Number(id);
    return open().then(function (db) {
      var tx = db.transaction(['ledgers', 'members', 'transactions'], 'readwrite');
      tx.objectStore('ledgers').delete(id);
      [['members'], ['transactions']].forEach(function (pair) {
        var st = tx.objectStore(pair[0]);
        var idx = st.index('ledgerId');
        var req = idx.getAll(id);
        req.onsuccess = function () {
          req.result.forEach(function (row) { st.delete(row.id); });
        };
      });
      return done(tx);
    });
  }

  // ---------- 成员 ----------
  function listMembers(ledgerId) {
    return byIndex('members', 'ledgerId', Number(ledgerId)).then(function (rows) { return rows.sort(function (a, b) { return a.id - b.id; }); });
  }
  function addMember(ledgerId, name, avatar, role) {
    return addOne('members', { ledgerId: Number(ledgerId), name: name, avatar: avatar || '🙂', role: role || 'member' });
  }
  function updateMember(id, patch) {
    return open().then(function (db) {
      var tx = db.transaction('members', 'readwrite');
      var st = tx.objectStore('members');
      return rq(st.get(Number(id))).then(function (row) {
        if (!row) throw new Error('成员不存在');
        Object.keys(patch).forEach(function (k) { row[k] = patch[k]; });
        st.put(row);
        return done(tx).then(function () { return row; });
      });
    });
  }
  function deleteMember(id) { return delOne('members', id); }

  // ---------- 流水 ----------
  function listTransactions(ledgerId) {
    return byIndex('transactions', 'ledgerId', Number(ledgerId)).then(function (rows) {
      return rows.sort(function (a, b) {
        if (a.txDate === b.txDate) return (b.id || 0) - (a.id || 0);
        return a.txDate < b.txDate ? 1 : -1;
      });
    });
  }
  function addTransaction(o) {
    return addOne('transactions', {
      ledgerId: Number(o.ledgerId), kind: o.kind, amount: Number(o.amount),
      category: o.category, note: o.note || '', txDate: o.txDate,
      memberId: o.memberId || null, createdAt: Date.now()
    });
  }
  function updateTransaction(id, patch) {
    return open().then(function (db) {
      var tx = db.transaction('transactions', 'readwrite');
      var st = tx.objectStore('transactions');
      return rq(st.get(Number(id))).then(function (row) {
        if (!row) throw new Error('流水不存在');
        Object.keys(patch).forEach(function (k) { row[k] = patch[k]; });
        st.put(row);
        return done(tx).then(function () { return row; });
      });
    });
  }
  function deleteTransaction(id) { return delOne('transactions', id); }

  // ---------- 分类 ----------
  function listCategories() { return all('categories'); }
  function addCategory(emoji, name, kind) {
    return addOne('categories', { emoji: emoji, name: name, kind: kind || 'exp' });
  }
  function deleteCategory(id) { return delOne('categories', id); }

  // ---------- 预算 ----------
  function getBudget(k) { return getMeta('budget_' + k, 0); }
  function setBudget(k, v) { return setMeta('budget_' + k, Number(v) || 0); }

  // ---------- 统计 ----------
  function stats(ledgerId, month) {
    return listTransactions(ledgerId).then(function (rows) {
      var income = 0, expense = 0, count = 0, rankMap = {}, daily = {};
      rows.forEach(function (t) {
        if (month && String(t.txDate).indexOf(month) !== 0) return;
        count++;
        var amt = Number(t.amount) || 0;
        if (t.kind === 'inc') income += amt; else expense += amt;
        if (t.kind === 'exp') {
          var cat = t.category || '☕ 其他';
          rankMap[cat] = (rankMap[cat] || 0) + amt;
        }
        var d = String(t.txDate).slice(-2);
        if (!daily[d]) daily[d] = { income: 0, expense: 0, count: 0 };
        daily[d][t.kind === 'inc' ? 'income' : 'expense'] += amt;
        daily[d].count++;
      });
      var rank = Object.keys(rankMap).map(function (k) { return { category: k, total: rankMap[k] }; })
        .sort(function (a, b) { return b.total - a.total; });
      return { income: income, expense: expense, balance: income - expense, count: count, rank: rank, daily: daily };
    });
  }

  // 有数据的月份列表（倒序），用于月份选择
  function listMonths(ledgerId) {
    return listTransactions(ledgerId).then(function (rows) {
      var set = {};
      rows.forEach(function (t) { set[String(t.txDate).slice(0, 7)] = 1; });
      return Object.keys(set).sort().reverse();
    });
  }

  // 结算建议：支出按成员均摊，算出谁该给谁
  function settlements(ledgerId, month) {
    var members = null, txs = null;
    return listMembers(ledgerId).then(function (m) { members = m; return listTransactions(ledgerId); })
      .then(function (rows) {
        txs = rows.filter(function (t) {
          return t.kind === 'exp' && (!month || String(t.txDate).indexOf(month) === 0);
        });
        if (!members.length) return [];
        var paid = {}, total = 0;
        members.forEach(function (m) { paid[m.id] = 0; });
        txs.forEach(function (t) {
          total += Number(t.amount) || 0;
          if (paid[t.memberId] !== undefined) paid[t.memberId] += Number(t.amount) || 0;
        });
        var share = total / members.length;
        var net = members.map(function (m) {
          return { id: m.id, name: m.name, avatar: m.avatar, net: (paid[m.id] || 0) - share };
        });
        var creditors = net.filter(function (x) { return x.net > 0.005; }).sort(function (a, b) { return b.net - a.net; });
        var debtors = net.filter(function (x) { return x.net < -0.005; }).sort(function (a, b) { return a.net - b.net; });
        var result = [], i = 0, j = 0;
        while (i < creditors.length && j < debtors.length) {
          var c = creditors[i], d = debtors[j];
          var amt = Math.min(c.net, -d.net);
          if (amt > 0.005) result.push({ from: d.name, fromAvatar: d.avatar, to: c.name, toAvatar: c.avatar, amount: amt });
          c.net -= amt; d.net += amt;
          if (c.net <= 0.005) i++;
          if (d.net >= -0.005) j++;
        }
        return result;
      });
  }

  // ---------- 导入导出 ----------
  function exportLedger(ledgerId) {
    ledgerId = Number(ledgerId);
    return Promise.all([
      listLedgers(), listMembers(ledgerId), listTransactions(ledgerId), listCategories()
    ]).then(function (r) {
      var ledger = r[0].find(function (l) { return l.id === ledgerId; });
      if (!ledger) throw new Error('账本不存在');
      return {
        format: 'warmledger-offline', version: 1, exportedAt: new Date().toISOString(),
        scope: 'ledger', ledger: ledger, members: r[1], transactions: r[2], categories: r[3]
      };
    });
  }

  function exportAll() {
    return Promise.all([listLedgers(), all('members'), all('transactions'), listCategories(), getMeta('profile', null)])
      .then(function (r) {
        return {
          format: 'warmledger-offline', version: 1, exportedAt: new Date().toISOString(),
          scope: 'all', ledgers: r[0], members: r[1], transactions: r[2], categories: r[3], profile: r[4]
        };
      });
  }

  function normalizeImport(data) {
    if (!data || data.format !== 'warmledger-offline') throw new Error('不是有效的暖账备份文件');
    if (data.scope === 'all') {
      if (!Array.isArray(data.ledgers) || !Array.isArray(data.transactions)) throw new Error('备份文件结构不完整');
      return data;
    }
    if (data.scope === 'ledger') {
      if (!data.ledger || !Array.isArray(data.transactions)) throw new Error('账本文件结构不完整');
      return {
        scope: 'all',
        ledgers: [data.ledger],
        members: data.members || [],
        transactions: data.transactions || [],
        categories: data.categories || [],
        profile: null
      };
    }
    throw new Error('不支持的备份类型');
  }

  // 合并导入：重新分配 id，避免与本机数据主键冲突；签名去重防止重复导入
  function importData(data) {
    var d = normalizeImport(data);
    var ledgerMap = {}, memberMap = {}, sig = {}, added = 0;

    // 阶段0：建立现有流水签名，用于去重
    return open().then(function (db) {
      return rq(db.transaction('transactions', 'readonly').objectStore('transactions').getAll());
    }).then(function (exist) {
      exist.forEach(function (t) {
        sig[[t.kind, t.amount, t.category, t.note || '', t.txDate].join('|')] = 1;
      });
      // 阶段1：写账本，拿 id 映射（同名账本复用，避免重复导入产生重名账本）
      return listLedgers();
    }).then(function (existing) {
      var byKey = {};
      existing.forEach(function (l) { byKey[l.name + '|' + l.type] = l.id; });
      var toCreate = (d.ledgers || []).filter(function (l) {
        var key = l.name + '|' + (l.type || 'personal');
        if (byKey[key] !== undefined) { ledgerMap[l.id] = byKey[key]; return false; }
        return true;
      });
      return open().then(function (db) {
        var tx = db.transaction('ledgers', 'readwrite');
        var st = tx.objectStore('ledgers');
        var p = done(tx);
        toCreate.forEach(function (l) {
          var req = st.add({ name: l.name, icon: l.icon || '📒', type: l.type || 'personal', createdAt: l.createdAt || Date.now() });
          req.onsuccess = function () { ledgerMap[l.id] = req.result; };
        });
        return p;
      });
    }).then(function () {
      // 阶段2：写成员，拿 id 映射
      return open();
    }).then(function (db) {
      var tx = db.transaction('members', 'readwrite');
      var st = tx.objectStore('members');
      var p = done(tx);
      (d.members || []).forEach(function (m) {
        var newLid = ledgerMap[m.ledgerId] !== undefined ? ledgerMap[m.ledgerId] : m.ledgerId;
        var req = st.add({ ledgerId: newLid, name: m.name, avatar: m.avatar || '🙂', role: m.role || 'member' });
        req.onsuccess = function () { memberMap[m.id] = req.result; };
      });
      return p;
    }).then(function () {
      // 阶段3：写流水与分类
      return open();
    }).then(function (db) {
      var tx = db.transaction(['transactions', 'categories'], 'readwrite');
      var ts = tx.objectStore('transactions'), cs = tx.objectStore('categories');
      var p = done(tx);
      (d.transactions || []).forEach(function (t) {
        var key = [t.kind, t.amount, t.category, t.note || '', t.txDate].join('|');
        if (sig[key]) return;
        sig[key] = 1;
        ts.add({
          ledgerId: ledgerMap[t.ledgerId] !== undefined ? ledgerMap[t.ledgerId] : t.ledgerId,
          kind: t.kind, amount: Number(t.amount), category: t.category, note: t.note || '',
          txDate: t.txDate,
          memberId: memberMap[t.memberId] !== undefined ? memberMap[t.memberId] : null,
          createdAt: t.createdAt || Date.now()
        });
        added++;
      });
      var known = {};
      (d.categories || []).forEach(function (c) {
        var key = (c.kind || 'exp') + '|' + c.emoji + '|' + c.name;
        if (known[key]) return;
        known[key] = 1;
        cs.add({ emoji: c.emoji, name: c.name, kind: c.kind || 'exp' });
      });
      return p;
    }).then(function () {
      return { ledgers: Object.keys(ledgerMap).length, transactions: added };
    });
  }

  function clearAll() {
    return open().then(function (db) {
      var tx = db.transaction(['ledgers', 'members', 'transactions', 'categories', 'meta'], 'readwrite');
      ['ledgers', 'members', 'transactions', 'categories', 'meta'].forEach(function (s) { tx.objectStore(s).clear(); });
      return done(tx);
    });
  }

  // ---------- 首次播种：全新空白开始，不含任何示例用户数据 ----------
  // 仅建立一个空的「个人账本」作为容器；流水 / 成员 / 预算 / 昵称全部为空。
  // seed_version 用于把旧版（带示例数据）的本机自动迁移到空白版。
  function seed() {
    return getMeta('seed_version', 0).then(function (sv) {
      if (sv >= 2) return false; // 已是空白版，不重复播种
      // 阶段0：清空所有业务表（迁移旧示例数据 / 首次初始化均为干净状态）
      return open().then(function (db) {
        var tx = db.transaction(['ledgers', 'members', 'transactions', 'categories', 'budgets', 'meta'], 'readwrite');
        var p = done(tx);
        ['ledgers', 'members', 'transactions', 'categories', 'budgets'].forEach(function (s) { tx.objectStore(s).clear(); });
        tx.objectStore('meta').delete('profile'); // 让首次引导页重新询问昵称
        return p.then(function () { return true; });
      });
    }).then(function (needSeed) {
      if (!needSeed) return false;
      // 阶段1：只建一个空的个人账本
      return open().then(function (db) {
        var tx = db.transaction('ledgers', 'readwrite'), st = tx.objectStore('ledgers'), p = done(tx);
        st.add({ name: '个人账本', icon: '👛', type: 'personal', createdAt: Date.now() });
        return p;
      }).then(function () { return setMeta('seeded', true); })
        .then(function () { return setMeta('seed_version', 2); })
        .then(function () { return true; });
    });
  }

  global.WLDB = {
    open: open,
    EXP_CATS: EXP_CATS, INC_CATS: INC_CATS,
    getMeta: getMeta, setMeta: setMeta,
    listLedgers: listLedgers, addLedger: addLedger, updateLedger: updateLedger, deleteLedger: deleteLedger,
    listMembers: listMembers, addMember: addMember, updateMember: updateMember, deleteMember: deleteMember,
    listTransactions: listTransactions, addTransaction: addTransaction, updateTransaction: updateTransaction, deleteTransaction: deleteTransaction,
    listCategories: listCategories, addCategory: addCategory, deleteCategory: deleteCategory,
    getBudget: getBudget, setBudget: setBudget,
    stats: stats, listMonths: listMonths, settlements: settlements,
    exportLedger: exportLedger, exportAll: exportAll, importData: importData, clearAll: clearAll,
    seed: seed
  };
})(window);
