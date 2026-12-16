(function () {
  "use strict";

  var STORAGE_KEY = "quant_simulator_state_v5";
  var EPS = 1e-6;

  // 固定费用规则（A 股）
  var STAMP_DUTY_RATE = 0.0005;    // 印花税 0.05%，仅卖出收取
  var TRANSFER_FEE_RATE = 0.00001; // 过户费 0.001%，买卖双向收取

  function defaultState(principal, rate) {
    return {
      principal: principal,
      rate: rate,
      cash: principal,
      realized: 0,
      positions: {},
      trades: []
    };
  }

  var state = loadState() || defaultState(100000, 0.0003);
  var activeTab = 0;
  var toastTimer = null;

  function $(id) { return document.getElementById(id); }

  function num(id) {
    var v = parseFloat($(id).value);
    return isNaN(v) ? NaN : v;
  }

  function money(v) {
    var sign = v < 0 ? "-" : "";
    return sign + "¥" + Math.abs(v).toLocaleString("zh-CN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function fmtPnl(id, v) {
    var el = $(id);
    el.textContent = money(v);
    el.classList.remove("up", "down", "flat");
    if (v > EPS) el.classList.add("up");
    else if (v < -EPS) el.classList.add("down");
    else el.classList.add("flat");
  }

  function fmtTotalPnl() {
    var v = totalPnl();
    var el = $("totalPnl");
    var pct = state.principal > 0 ? v / state.principal * 100 : 0;
    var pctText = (pct > EPS ? "+" : "") + pct.toFixed(2) + "%";
    el.innerHTML = money(v) + '<span class="pct">(' + pctText + ')</span>';
    el.classList.remove("up", "down", "flat");
    if (v > EPS) el.classList.add("up");
    else if (v < -EPS) el.classList.add("down");
    else el.classList.add("flat");
  }

  function pnlClass(v) { return v > EPS ? "up" : (v < -EPS ? "down" : "flat"); }

  function signedMoney(v) { return (v > EPS ? "+" : "") + money(v); }

  function signedPct(v) { return (v > EPS ? "+" : "") + v.toFixed(2) + "%"; }

  function marketValue() {
    var sum = 0;
    Object.keys(state.positions).forEach(function (k) {
      var p = state.positions[k];
      sum += p.shares * p.lastPrice;
    });
    return sum;
  }

  function unrealized() {
    var sum = 0;
    Object.keys(state.positions).forEach(function (k) {
      var p = state.positions[k];
      if (p.shares > 0) sum += p.shares * p.lastPrice - p.costBasis;
    });
    return sum;
  }

  function totalAssets() { return state.cash + marketValue(); }
  function totalPnl() { return totalAssets() - state.principal; }

  function timeNow() {
    var d = new Date();
    function p(n) { return n < 10 ? "0" + n : "" + n; }
    return (d.getMonth() + 1) + "/" + d.getDate() + " " +
      p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }

  function fileStamp() {
    var d = new Date();
    function p(n) { return n < 10 ? "0" + n : "" + n; }
    return "" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) +
      "_" + p(d.getHours()) + p(d.getMinutes());
  }

  function toast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2300);
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  // 输入解析：名称 + 可选代码，例如 "贵州茅台 600519"
  function parseStock(raw) {
    var parts = String(raw || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return null;
    var code = "";
    if (parts.length > 1 && /^\d{4,8}$/.test(parts[parts.length - 1])) {
      code = parts.pop();
    }
    var name = parts.join(" ");
    if (!name) return null;
    return { name: name, code: code, key: name };
  }

  function getPos(name) {
    if (!name) return null;
    return state.positions[name] || null;
  }

  function ensurePos(stock) {
    var p = state.positions[stock.name];
    if (!p) {
      p = { name: stock.name, code: stock.code, shares: 0, costBasis: 0, lastPrice: 0 };
      state.positions[stock.name] = p;
    } else if (stock.code && !p.code) {
      p.code = stock.code;
    }
    return p;
  }

  function normalizeTrade(t, s) {
    if (typeof t.note !== "string") t.note = "";
    if (typeof t.commission !== "number") t.commission = t.fee || 0;
    ["stamp", "transfer", "qty", "shares", "costBasis", "lastPrice", "realized", "cashFlow", "pnl"]
      .forEach(function (k) { if (typeof t[k] !== "number") t[k] = 0; });
    if (typeof t.price !== "number") t.price = 0;
    if (typeof t.fee !== "number") t.fee = t.commission + t.stamp + t.transfer;
    if (typeof t.principal !== "number") t.principal = s.principal;
    if (typeof t.rate !== "number") t.rate = s.rate;
    if (typeof t.stockName !== "string") t.stockName = "";
    if (typeof t.stockCode !== "string") t.stockCode = "";
    if (typeof t.time !== "string") t.time = "";
    if (typeof t.accountUnreal !== "number") t.accountUnreal = 0;
    if (typeof t.accountAssets !== "number") t.accountAssets = t.cash;
    if (typeof t.positionCount !== "number") t.positionCount = 1;
    return t;
  }

  // 兼容旧版本（单股票）存档
  function normalize(s) {
    if (!s.positions || typeof s.positions !== "object") s.positions = {};
    Object.keys(s.positions).forEach(function (k) {
      var p = s.positions[k];
      if (!p || typeof p.shares !== "number") delete s.positions[k];
    });
    if (!s.positions[s.stockName] && s.shares > 0) {
      s.positions[s.stockName] = {
        name: s.stockName,
        code: s.stockCode || "",
        shares: s.shares,
        costBasis: s.costBasis || 0,
        lastPrice: s.lastPrice || 0
      };
    }
    if (!Array.isArray(s.trades)) s.trades = [];
    s.trades.forEach(function (t) { normalizeTrade(t, s); });
    return s;
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        var old = localStorage.getItem("quant_simulator_state_v4");
        if (!old) return null;
        raw = old;
      }
      var s = JSON.parse(raw);
      if (!s || typeof s.principal !== "number" || typeof s.cash !== "number" ||
          typeof s.rate !== "number") return null;
      if (typeof s.realized !== "number") s.realized = 0;
      return normalize(s);
    } catch (e) { return null; }
  }

  // 记录操作 + 当时账户/该股快照，供 CSV 导出
  function log(type, note, stock, price, qty, commission, stamp, transfer, cashFlow, pnl) {
    var p = stock ? getPos(stock.name) : null;
    state.trades.unshift({
      time: timeNow(),
      type: type,
      note: note || "",
      stockName: stock ? stock.name : "",
      stockCode: stock ? stock.code : (p ? p.code : ""),
      price: price,
      qty: qty,
      commission: commission,
      stamp: stamp,
      transfer: transfer,
      fee: commission + stamp + transfer,
      cashFlow: cashFlow,
      pnl: pnl,
      cash: state.cash,
      shares: p ? p.shares : 0,
      costBasis: p ? p.costBasis : 0,
      lastPrice: p ? p.lastPrice : 0,
      realized: state.realized,
      accountUnreal: unrealized(),
      accountAssets: totalAssets(),
      positionCount: Object.keys(state.positions).length,
      principal: state.principal,
      rate: state.rate
    });
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function renderPositions() {
    var box = $("posList");
    var names = Object.keys(state.positions);
    if (names.length === 0) {
      box.innerHTML = '<div class="pos-row"><div class="pos-empty">暂无持仓，先买入建仓</div></div>';
      return;
    }
    var html = "";
    names.forEach(function (k) {
      var p = state.positions[k];
      var avg = p.shares > 0 ? p.costBasis / p.shares : 0;
      var pnl = p.shares > 0 ? p.shares * p.lastPrice - p.costBasis : 0;
      var pct = p.costBasis > 0 ? pnl / p.costBasis * 100 : 0;
      var label = p.name + (p.code ? " " + p.code : "");
      html += '<div class="pos-row" data-stock="' + esc(label) + '">' +
        '<div><div class="nm">' + esc(p.name) + '</div>' +
        '<div class="code">' + (p.code ? esc(p.code) : "--") + '</div></div>' +
        '<div><span class="lbl">股数</span><b class="val">' + p.shares.toLocaleString("zh-CN") + '</b></div>' +
        '<div><span class="lbl">成本</span><b class="val">' + (avg > 0 ? avg.toFixed(2) : "--") + '</b></div>' +
        '<div><span class="lbl">现价</span><b class="val">' + (p.lastPrice > 0 ? p.lastPrice.toFixed(2) : "--") + '</b></div>' +
        '<div><span class="lbl">浮盈%</span><b class="val ' + pnlClass(pnl) + '">' +
        (p.shares > 0 ? signedPct(pct) : "--") + '</b></div>' +
        '</div>';
    });
    box.innerHTML = html;
  }

  // 持仓下拉：始终从当前持仓生成，自动更新
  function renderStockMenu() {
    var menu = $("stockMenu");
    var names = Object.keys(state.positions);
    if (names.length === 0) {
      menu.innerHTML = '<div class="empty">暂无持仓</div>';
      return;
    }
    menu.innerHTML = names.map(function (k) {
      var p = state.positions[k];
      var label = p.name + (p.code ? " " + p.code : "");
      return '<div class="mi" data-stock="' + esc(label) + '">' +
        '<b>' + esc(p.name) + '</b><span>' + p.shares.toLocaleString("zh-CN") + ' 股 · ' +
        (p.lastPrice > 0 ? p.lastPrice.toFixed(2) : "--") + '</span></div>';
    }).join("");
  }

  function renderHistory() {
    var body = $("historyBody");
    if (state.trades.length === 0) {
      body.innerHTML = '<tr><td colspan="7" class="empty-row">暂无操作记录</td></tr>';
      return;
    }
    var html = "";
    state.trades.forEach(function (t) {
      var tagClass =
        t.type === "买入" ? "tag-buy" :
        t.type === "卖出" ? "tag-sell" :
        t.type === "清仓" ? "tag-clear" :
        t.type === "现价" ? "tag-mark" : "tag-set";
      var isTrade = t.type === "买入" || t.type === "卖出" || t.type === "清仓";
      var showPnl = isTrade && t.type !== "买入";
      var pnlText = showPnl ? signedMoney(t.pnl) : "—";
      var pnlCls = showPnl ? pnlClass(t.pnl) : "flat";
      var stock = t.stockName || (t.note ? "设置" : "—");
      html += "<tr>" +
        "<td>" + esc(t.time) + "</td>" +
        '<td><span class="tag ' + tagClass + '">' + esc(t.type) + "</span></td>" +
        '<td class="stock-cell" title="' + esc(stock) + '">' + esc(stock) + "</td>" +
        "<td>" + (isTrade ? money(t.price) : "—") + "</td>" +
        "<td>" + (isTrade ? t.qty.toLocaleString("zh-CN") : "—") + "</td>" +
        '<td class="' + pnlCls + '">' + pnlText + "</td>" +
        "<td>" + money(t.cash) + "</td>" +
        "</tr>";
    });
    body.innerHTML = html;
  }

  // 交易金额联动：价格 × 数量（清仓用当前持股数）
  function updateAmount() {
    var price = num("tradePrice");
    var qty = num("tradeQty");
    if (activeTab === 2) {
      var stock = parseStock($("tradeStock").value);
      var p = stock ? getPos(stock.name) : null;
      if (p) qty = p.shares;
    }
    var el = $("tradeAmount");
    if (activeTab === 3 || !(price > 0) || !(qty > 0)) {
      el.value = "";
      return;
    }
    el.value = (price * qty).toFixed(2);
  }

  function render() {
    $("totalAssets").textContent = money(totalAssets());
    $("cash").textContent = money(state.cash);
    fmtTotalPnl();
    fmtPnl("realizedPnl", state.realized);
    fmtPnl("unrealizedPnl", unrealized());
    fmtPnl("posFloat", unrealized());
    $("posCount").textContent = Object.keys(state.positions).length + " 只";
    renderPositions();
    renderStockMenu();
    renderHistory();
    updateAmount();
    saveState();
  }

  function doBuy() {
    var stock = parseStock($("tradeStock").value);
    if (!stock) return toast("请输入股票名称（可加代码）");
    var price = num("tradePrice");
    var qty = num("tradeQty");
    if (!(price > 0)) return toast("请输入有效的买入价格");
    if (!(qty > 0) || Math.floor(qty) !== qty) return toast("买入数量必须为正整数");

    var gross = price * qty;
    var commission = gross * state.rate;
    var transfer = gross * TRANSFER_FEE_RATE;
    var fee = commission + transfer;
    if (gross + fee > state.cash + EPS) return toast("现金不足，需要 " + money(gross + fee));

    var p = ensurePos(stock);
    state.cash -= (gross + fee);
    p.costBasis += (gross + fee);
    p.shares += qty;
    p.lastPrice = price;
    log("买入", "", stock, price, qty, commission, 0, transfer, -(gross + fee), 0);

    $("tradePrice").value = "";
    $("tradeQty").value = "";
    render();
    toast("已买入 " + stock.name + " " + qty + " 股，成交额 " + money(gross));
  }

  function doSell(isClear) {
    var stock = parseStock($("tradeStock").value);
    if (!stock) return toast("请输入股票名称（可加代码）");
    var price = num("tradePrice");
    var p = getPos(stock.name);
    if (!(price > 0)) return toast("请输入有效的卖出价格");
    if (!p || p.shares <= EPS) return toast(stock.name + " 当前无持仓可卖");

    var qty = isClear ? p.shares : num("tradeQty");
    if (!(qty > 0) || Math.floor(qty) !== qty) return toast("卖出数量必须为正整数");
    if (qty > p.shares) return toast("卖出数量不能超过持仓 " + p.shares + " 股");

    var avg = p.costBasis / p.shares;
    var gross = price * qty;
    var commission = gross * state.rate;
    var stamp = gross * STAMP_DUTY_RATE;
    var transfer = gross * TRANSFER_FEE_RATE;
    var fee = commission + stamp + transfer;
    var net = gross - fee;
    var pnl = net - avg * qty;

    state.cash += net;
    state.realized += pnl;
    if (qty >= p.shares - EPS) {
      p.shares = 0;
      p.costBasis = 0;
      delete state.positions[stock.name];
    } else {
      p.shares -= qty;
      p.costBasis = avg * p.shares;
    }
    p.lastPrice = price;

    log(isClear ? "清仓" : "卖出", "", stock, price, qty, commission, stamp, transfer, net, pnl);
    $("tradePrice").value = "";
    $("tradeQty").value = "";
    render();
    toast((isClear ? "已清仓 " : "已卖出 ") + stock.name + " " + qty + " 股，本笔盈亏 " + signedMoney(pnl));
  }

  function doMark() {
    var stock = parseStock($("tradeStock").value);
    if (!stock) return toast("请输入股票名称（可加代码）");
    var price = num("tradePrice");
    if (!(price > 0)) return toast("请输入有效的最新价");
    var p = getPos(stock.name);
    if (!p || p.shares <= EPS) return toast(stock.name + " 当前无持仓，请先建仓");
    p.lastPrice = price;
    log("现价", stock.name + " 最新价 " + money(price), stock, price, 0, 0, 0, 0, 0);
    $("tradePrice").value = "";
    render();
    toast(stock.name + " 现价已更新为 " + money(price));
  }

  function applySettings() {
    var p = num("principalInput");
    var c = num("commissionInput");
    if (!(p >= 0)) return toast("请输入有效的本金");
    if (!(c >= 0)) return toast("请输入有效的佣金费率");

    var rate = c / 100;
    if (Math.abs(p - state.principal) > EPS) {
      if (state.trades.length > 0 &&
          !window.confirm("修改本金会重置所有持仓和操作记录，是否继续？")) {
        $("principalInput").value = state.principal;
        return;
      }
      state = defaultState(p, rate);
      render();
      toast("已按新本金重置模拟");
    } else {
      var changed = Math.abs(rate - state.rate) > EPS;
      state.rate = rate;
      if (changed) log("设置", "佣金费率调整为 " + c + "%", null, 0, 0, 0, 0, 0, 0, 0);
      render();
      toast(changed ? "佣金费率已更新为 " + c + "%" : "设置未变化");
    }
  }

  function resetAll() {
    if (!window.confirm("确定重置？将清空所有持仓与操作记录，恢复当前本金设置。")) return;
    state = defaultState(state.principal, state.rate);
    render();
    toast("已重置");
  }

  function csvCell(v) { return '"' + String(v).replace(/"/g, '""') + '"'; }
  function f2(v) { return Number(v).toFixed(2); }

  function exportCsv() {
    if (state.trades.length === 0) return toast("暂无操作记录可导出");

    var headers = [
      "序号", "时间", "股票名称", "股票代码", "操作", "备注",
      "成交价", "数量", "成交额", "佣金费率(%)", "佣金", "印花税", "过户费", "费用合计",
      "资金变动", "该股成交后持股", "该股成本均价", "该股持仓成本", "该股当时现价", "该股持仓市值",
      "本笔盈亏", "累计已实现盈亏", "该股当时浮动盈亏", "当时总资产", "当时总盈亏",
      "账户浮动盈亏", "持仓股票数", "现金余额"
    ];
    var rows = [headers];

    state.trades.slice().reverse().forEach(function (t, i) {
      var mv = t.shares * t.lastPrice;
      var avg = t.shares > 0 ? t.costBasis / t.shares : 0;
      var unreal = t.shares > 0 ? mv - t.costBasis : 0;
      var ta = t.accountAssets || (t.cash + mv);
      rows.push([
        String(i + 1), t.time, t.stockName, t.stockCode, t.type, t.note,
        f2(t.price), String(t.qty), f2(t.price * t.qty), (t.rate * 100).toFixed(4),
        f2(t.commission), f2(t.stamp), f2(t.transfer), f2(t.fee), f2(t.cashFlow),
        String(t.shares), f2(avg), f2(t.costBasis), f2(t.lastPrice), f2(mv),
        f2(t.pnl), f2(t.realized), f2(unreal), f2(ta), f2(ta - t.principal),
        f2(t.accountUnreal), String(t.positionCount), f2(t.cash)
      ]);
    });

    var csv = "\uFEFF" + rows.map(function (r) {
      return r.map(csvCell).join(",");
    }).join("\r\n");

    var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "操作记录_全部股票_" + fileStamp() + ".csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast("已导出 " + state.trades.length + " 条操作记录");
  }

  function bindEnter(id, fn) {
    $(id).addEventListener("keydown", function (e) {
      if (e.key === "Enter") fn();
    });
  }

  var tabPairs = [
    ["tabBuy", "买入 / 建仓", "buy", doBuy],
    ["tabSell", "卖出 / 减仓", "sell", function () { doSell(false); }],
    ["tabClear", "一键清仓", "clear", function () { doSell(true); }],
    ["tabMark", "更新现价", "mark", doMark]
  ];

  function closeStockMenu() { $("stockMenu").classList.remove("show"); }

  function showForm(idx) {
    activeTab = idx;
    tabPairs.forEach(function (pair, i) {
      var tab = $(pair[0]);
      if (i === idx) tab.classList.add("active");
      else tab.classList.remove("active");
    });
    var btn = $("tradeBtn");
    btn.textContent = tabPairs[idx][1];
    btn.className = "action " + tabPairs[idx][2];
    var qty = $("tradeQty");
    if (idx === 2) {
      qty.disabled = true;
      qty.placeholder = "全部持股";
      qty.value = "";
    } else if (idx === 3) {
      qty.disabled = true;
      qty.placeholder = "无需数量";
      qty.value = "";
    } else {
      qty.disabled = false;
      qty.placeholder = "数量";
    }
    // 买入不需要持仓下拉；其余三个标的的下拉自动列出当前持仓
    $("stockDropBtn").classList.toggle("hidden", idx === 0);
    closeStockMenu();
    updateAmount();
  }

  function currentAction() { tabPairs[activeTab][3](); }

  function fillStock(label) {
    $("tradeStock").value = label;
    var name = label.split(" ")[0];
    var p = getPos(name);
    $("tradePrice").value = p && p.lastPrice > 0 ? p.lastPrice.toFixed(2) : "";
    if (activeTab === 2 && p) $("tradeQty").value = String(p.shares);
    closeStockMenu();
    updateAmount();
  }

  function init() {
    $("principalInput").value = state.principal;
    $("commissionInput").value = String(+(state.rate * 100).toFixed(6));

    tabPairs.forEach(function (pair, i) {
      $(pair[0]).addEventListener("click", function () { showForm(i); });
    });
    $("tradeBtn").addEventListener("click", currentAction);
    $("applySettingsBtn").addEventListener("click", applySettings);
    $("exportBtn").addEventListener("click", exportCsv);
    $("resetBtn").addEventListener("click", resetAll);

    $("toggleSettingsBtn").addEventListener("click", function () {
      var panel = $("settingsPanel");
      var hiding = !panel.classList.contains("hidden");
      panel.classList.toggle("hidden", hiding);
      this.textContent = hiding ? "设置" : "收起";
    });

    $("clearStockBtn").addEventListener("click", function () {
      $("tradeStock").value = "";
      closeStockMenu();
      updateAmount();
      $("tradeStock").focus();
    });

    $("stockDropBtn").addEventListener("click", function (e) {
      e.stopPropagation();
      renderStockMenu();
      $("stockMenu").classList.toggle("show");
    });
    $("stockMenu").addEventListener("click", function (e) {
      var item = e.target.closest ? e.target.closest(".mi") : null;
      if (!item) return;
      fillStock(item.getAttribute("data-stock"));
      toast("已带入 " + item.getAttribute("data-stock"));
    });
    document.addEventListener("click", function (e) {
      if (!e.target.closest || !e.target.closest(".stock-wrap")) closeStockMenu();
    });

    $("posList").addEventListener("click", function (e) {
      var row = e.target.closest ? e.target.closest(".pos-row") : null;
      if (!row || !row.getAttribute("data-stock")) return;
      fillStock(row.getAttribute("data-stock"));
      toast("已带入 " + row.getAttribute("data-stock"));
    });

    ["tradePrice", "tradeQty"].forEach(function (id) {
      $(id).addEventListener("input", updateAmount);
    });
    $("tradeStock").addEventListener("input", updateAmount);

    ["tradeStock", "tradePrice", "tradeQty"].forEach(function (id) {
      bindEnter(id, currentAction);
    });
    bindEnter("principalInput", applySettings);
    bindEnter("commissionInput", applySettings);

    render();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // GitHub Pages 等 https 环境下注册 Service Worker，支持添加到手机桌面后离线打开
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator &&
      typeof location !== "undefined" &&
      (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js").catch(function () {});
    });
  }
})();
