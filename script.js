(function () {
  "use strict";

  var STORAGE_KEY = "quant_simulator_state_v3";
  var EPS = 1e-6;

  // 固定费用规则（A 股）
  var STAMP_DUTY_RATE = 0.0005;    // 印花税 0.05%，仅卖出收取
  var TRANSFER_FEE_RATE = 0.00001; // 过户费 0.001%，买卖双向收取

  function defaultState(principal, rate) {
    return {
      principal: principal,
      rate: rate,
      cash: principal,
      shares: 0,
      costBasis: 0,
      realized: 0,
      lastPrice: 0,
      stockName: "示例股票",
      stockCode: "000001",
      trades: []
    };
  }

  var state = loadState() || defaultState(100000, 0.0003);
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

  function setPnl(id, v) {
    var el = $(id);
    el.textContent = money(v);
    el.classList.remove("up", "down", "flat");
    if (v > EPS) el.classList.add("up");
    else if (v < -EPS) el.classList.add("down");
    else el.classList.add("flat");
  }

  function setPct(id, v) {
    var el = $(id);
    el.textContent = (v > EPS ? "+" : "") + v.toFixed(2) + "%";
    el.classList.remove("up", "down", "flat");
    if (v > EPS) el.classList.add("up");
    else if (v < -EPS) el.classList.add("down");
    else el.classList.add("flat");
  }

  function marketValue() { return state.shares * state.lastPrice; }

  function unrealized() {
    if (state.shares <= 0) return 0;
    return marketValue() - state.costBasis;
  }

  function totalAssets() { return state.cash + marketValue(); }

  function totalPnl() { return totalAssets() - state.principal; }

  function pct() {
    if (state.costBasis <= 0) return 0;
    return unrealized() / state.costBasis * 100;
  }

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
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2400);
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  function normalize(s) {
    if (typeof s.stockName !== "string") s.stockName = "示例股票";
    if (typeof s.stockCode !== "string") s.stockCode = "000001";
    if (!Array.isArray(s.trades)) s.trades = [];
    s.trades.forEach(function (t) {
      if (typeof t.note !== "string") t.note = "";
      if (typeof t.commission !== "number") t.commission = t.fee || 0;
      if (typeof t.stamp !== "number") t.stamp = 0;
      if (typeof t.transfer !== "number") t.transfer = 0;
      if (typeof t.shares !== "number") t.shares = 0;
      if (typeof t.costBasis !== "number") t.costBasis = 0;
      if (typeof t.lastPrice !== "number") t.lastPrice = 0;
      if (typeof t.realized !== "number") t.realized = 0;
      if (typeof t.principal !== "number") t.principal = s.principal;
      if (typeof t.rate !== "number") t.rate = s.rate;
      if (typeof t.stockName !== "string") t.stockName = s.stockName;
      if (typeof t.stockCode !== "string") t.stockCode = s.stockCode;
    });
    return s;
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || typeof s.principal !== "number" || typeof s.cash !== "number" ||
          typeof s.shares !== "number" || typeof s.rate !== "number") return null;
      return normalize(s);
    } catch (e) { return null; }
  }

  // 记录操作 + 当时的账户/行情快照，供 CSV 导出
  function log(type, note, price, qty, commission, stamp, transfer, cashFlow, pnl) {
    state.trades.unshift({
      time: timeNow(),
      type: type,
      note: note || "",
      price: price,
      qty: qty,
      commission: commission,
      stamp: stamp,
      transfer: transfer,
      fee: commission + stamp + transfer,
      cashFlow: cashFlow,
      pnl: pnl,
      cash: state.cash,
      shares: state.shares,
      costBasis: state.costBasis,
      lastPrice: state.lastPrice,
      realized: state.realized,
      principal: state.principal,
      rate: state.rate,
      stockName: state.stockName,
      stockCode: state.stockCode
    });
  }

  function updateStockLabels() {
    var name = state.stockName || "未命名";
    var code = state.stockCode || "";
    $("tradeStock").textContent = name + (code ? " " + code : "");
    $("posName").textContent = name;
    $("posCode").textContent = code;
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
      var pnlText, pnlClass;
      if (!isTrade || t.type === "买入") {
        pnlText = "—";
        pnlClass = "flat";
      } else {
        pnlText = (t.pnl > EPS ? "+" : "") + money(t.pnl);
        pnlClass = t.pnl > EPS ? "up" : (t.pnl < -EPS ? "down" : "flat");
      }
      html += "<tr>" +
        "<td>" + t.time + "</td>" +
        "<td><span class=\"tag " + tagClass + "\">" + t.type + "</span></td>" +
        "<td>" + (isTrade ? money(t.price) : "—") + "</td>" +
        "<td>" + (isTrade ? t.qty.toLocaleString("zh-CN") : "—") + "</td>" +
        "<td>" + (isTrade ? money(t.fee) : "—") + "</td>" +
        "<td class=\"" + pnlClass + "\">" + pnlText + "</td>" +
        "<td>" + money(t.cash) + "</td>" +
        "</tr>";
    });
    body.innerHTML = html;
  }

  function render() {
    $("totalAssets").textContent = money(totalAssets());
    $("cash").textContent = money(state.cash);
    setPnl("totalPnl", totalPnl());
    setPnl("realizedPnl", state.realized);
    setPnl("unrealizedPnl", unrealized());

    $("posShares").textContent = state.shares > 0 ? state.shares.toLocaleString("zh-CN") + " 股" : "0 股";
    $("posAvg").textContent = state.shares > 0 ? money(state.costBasis / state.shares) : "--";
    $("posLast").textContent = state.lastPrice > 0 ? money(state.lastPrice) : "--";
    $("posCost").textContent = money(state.costBasis);
    $("posValue").textContent = money(marketValue());
    setPnl("posPnl", unrealized());
    setPct("posPct", pct());

    $("stockTag").textContent = state.shares > 0 ? "持仓中" : "空仓";
    $("clearHint").textContent = state.shares > 0
      ? "持有 " + state.shares.toLocaleString("zh-CN") + " 股，将全部卖出"
      : "当前无持仓";

    if (document.activeElement !== $("currentPrice")) {
      $("currentPrice").value = state.lastPrice > 0 ? state.lastPrice.toFixed(2) : "";
    }

    updateStockLabels();
    renderHistory();
    saveState();
  }

  function doBuy() {
    var price = num("buyPrice");
    var qty = num("buyQty");
    if (!(price > 0)) return toast("请输入有效的买入价格");
    if (!(qty > 0) || Math.floor(qty) !== qty) return toast("买入数量必须为正整数");

    var gross = price * qty;
    var commission = gross * state.rate;
    var transfer = gross * TRANSFER_FEE_RATE;
    var fee = commission + transfer;
    if (gross + fee > state.cash + EPS) return toast("现金不足，需要 " + money(gross + fee));

    state.cash -= (gross + fee);
    state.costBasis += (gross + fee);
    state.shares += qty;
    state.lastPrice = price;
    log("买入", "", price, qty, commission, 0, transfer, -(gross + fee), 0);

    $("buyPrice").value = "";
    $("buyQty").value = "";
    render();
    toast("已买入 " + qty + " 股，成交额 " + money(gross));
  }

  function doSell(isClear) {
    var price = num(isClear ? "clearPrice" : "sellPrice");
    var qty = isClear ? state.shares : num("sellQty");

    if (!(price > 0)) return toast("请输入有效的卖出价格");
    if (state.shares <= 0) return toast("当前无持仓可卖");
    if (!(qty > 0) || Math.floor(qty) !== qty) return toast("卖出数量必须为正整数");
    if (qty > state.shares) return toast("卖出数量不能超过持仓 " + state.shares + " 股");

    var avg = state.costBasis / state.shares;
    var gross = price * qty;
    var commission = gross * state.rate;
    var stamp = gross * STAMP_DUTY_RATE;
    var transfer = gross * TRANSFER_FEE_RATE;
    var fee = commission + stamp + transfer;
    var net = gross - fee;
    var pnl = net - avg * qty;

    state.cash += net;
    state.realized += pnl;
    if (qty === state.shares) {
      state.shares = 0;
      state.costBasis = 0;
    } else {
      state.shares -= qty;
      state.costBasis = avg * state.shares;
    }
    state.lastPrice = price;

    log(isClear ? "清仓" : "卖出", "", price, qty, commission, stamp, transfer, net, pnl);
    if (!isClear) {
      $("sellPrice").value = "";
      $("sellQty").value = "";
    } else {
      $("clearPrice").value = "";
    }

    render();
    toast((isClear ? "已清仓 " : "已卖出 ") + qty + " 股，本笔盈亏 " +
      (pnl > EPS ? "+" : "") + money(pnl));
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
      if (changed) log("设置", "佣金费率调整为 " + c + "%", 0, 0, 0, 0, 0, 0, 0);
      render();
      toast(changed ? "佣金费率已更新为 " + c + "%" : "设置未变化");
    }
  }

  function updatePrice() {
    var p = num("currentPrice");
    if (!(p > 0)) return toast("请输入有效的最新价");
    state.lastPrice = p;
    log("现价", "最新价更新为 " + money(p), p, 0, 0, 0, 0, 0, 0);
    render();
    toast("最新价已更新为 " + money(p));
  }

  function resetAll() {
    if (!window.confirm("确定重置？将清空所有持仓与操作记录，恢复当前本金设置。")) return;
    state = defaultState(state.principal, state.rate);
    state.stockName = $("stockName").value || state.stockName;
    state.stockCode = $("stockCode").value || state.stockCode;
    render();
    toast("已重置");
  }

  function csvCell(v) { return "\"" + String(v).replace(/"/g, "\"\"") + "\""; }
  function f2(v) { return Number(v).toFixed(2); }

  function exportCsv() {
    if (state.trades.length === 0) return toast("暂无操作记录可导出");

    var headers = [
      "序号", "时间", "股票名称", "股票代码", "操作", "备注",
      "成交价", "数量", "成交额", "佣金费率(%)", "佣金", "印花税", "过户费", "费用合计",
      "资金变动", "成交后持股", "成本均价", "持仓成本", "当时现价", "持仓市值",
      "本笔盈亏", "累计已实现盈亏", "当时浮动盈亏", "当时总资产", "当时总盈亏", "现金余额"
    ];
    var rows = [headers];

    state.trades.slice().reverse().forEach(function (t, i) {
      var mv = t.shares * t.lastPrice;
      var avg = t.shares > 0 ? t.costBasis / t.shares : 0;
      var unreal = t.shares > 0 ? mv - t.costBasis : 0;
      var ta = t.cash + mv;
      rows.push([
        String(i + 1), t.time, t.stockName, t.stockCode, t.type, t.note,
        f2(t.price), String(t.qty), f2(t.price * t.qty), (t.rate * 100).toFixed(4),
        f2(t.commission), f2(t.stamp), f2(t.transfer), f2(t.fee), f2(t.cashFlow),
        String(t.shares), f2(avg), f2(t.costBasis), f2(t.lastPrice), f2(mv),
        f2(t.pnl), f2(t.realized), f2(unreal), f2(ta), f2(ta - t.principal), f2(t.cash)
      ]);
    });

    var csv = "\uFEFF" + rows.map(function (r) {
      return r.map(csvCell).join(",");
    }).join("\r\n");

    var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    var safeName = (state.stockName || "未命名").replace(/[\\/:*?"<>|]/g, "_");
    a.href = url;
    a.download = "操作记录_" + safeName + "_" + fileStamp() + ".csv";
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

  var tabPairs = [["tabBuy", "formBuy"], ["tabSell", "formSell"], ["tabClear", "formClear"]];

  function showForm(activeIdx) {
    tabPairs.forEach(function (pair, i) {
      if (i === activeIdx) {
        $(pair[0]).classList.add("active");
        $(pair[1]).classList.add("active");
      } else {
        $(pair[0]).classList.remove("active");
        $(pair[1]).classList.remove("active");
      }
    });
  }

  function init() {
    $("principalInput").value = state.principal;
    $("commissionInput").value = String(+(state.rate * 100).toFixed(6));
    $("stockName").value = state.stockName;
    $("stockCode").value = state.stockCode;

    ["stockName", "stockCode"].forEach(function (id) {
      $(id).addEventListener("input", function () {
        state.stockName = $("stockName").value;
        state.stockCode = $("stockCode").value;
        updateStockLabels();
        saveState();
      });
    });

    tabPairs.forEach(function (pair, i) {
      $(pair[0]).addEventListener("click", function () { showForm(i); });
    });

    $("applySettingsBtn").addEventListener("click", applySettings);
    $("buyBtn").addEventListener("click", doBuy);
    $("sellBtn").addEventListener("click", function () { doSell(false); });
    $("clearBtn").addEventListener("click", function () { doSell(true); });
    $("updatePriceBtn").addEventListener("click", updatePrice);
    $("resetBtn").addEventListener("click", resetAll);
    $("exportBtn").addEventListener("click", exportCsv);

    bindEnter("buyPrice", doBuy);
    bindEnter("buyQty", doBuy);
    bindEnter("sellPrice", function () { doSell(false); });
    bindEnter("sellQty", function () { doSell(false); });
    bindEnter("clearPrice", function () { doSell(true); });
    bindEnter("currentPrice", updatePrice);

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
