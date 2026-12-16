(function () {
  "use strict";

  var STORAGE_KEY = "quant_simulator_state_v1";
  var EPS = 1e-6;

  function defaultState(principal, rate) {
    return {
      principal: principal,
      rate: rate,
      cash: principal,
      shares: 0,
      costBasis: 0,
      realized: 0,
      lastPrice: 0,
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

  function marketValue() { return state.shares * state.lastPrice; }

  function unrealized() {
    if (state.shares <= 0) return 0;
    return marketValue() - state.costBasis;
  }

  function totalAssets() { return state.cash + marketValue(); }

  function totalPnl() { return totalAssets() - state.principal; }

  function timeNow() {
    var d = new Date();
    function p(n) { return n < 10 ? "0" + n : "" + n; }
    return (d.getMonth() + 1) + "/" + d.getDate() + " " +
      p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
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

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || typeof s.principal !== "number" || typeof s.cash !== "number" ||
          typeof s.shares !== "number" || typeof s.rate !== "number" ||
          !Array.isArray(s.trades)) return null;
      return s;
    } catch (e) { return null; }
  }

  function addTrade(type, price, qty, fee, cashFlow, pnl) {
    state.trades.unshift({
      time: timeNow(),
      type: type,
      price: price,
      qty: qty,
      fee: fee,
      cashFlow: cashFlow,
      pnl: pnl,
      cash: state.cash
    });
  }

  function renderHistory() {
    var body = $("historyBody");
    if (state.trades.length === 0) {
      body.innerHTML = '<tr><td colspan="8" class="empty">暂无成交记录，先买入建仓吧</td></tr>';
      return;
    }
    var html = "";
    state.trades.forEach(function (t) {
      var tagClass = t.type === "买入" ? "tag-buy" : (t.type === "清仓" ? "tag-clear" : "tag-sell");
      var pnlText, pnlClass;
      if (t.type === "买入") {
        pnlText = "—";
        pnlClass = "flat";
      } else {
        pnlText = (t.pnl > EPS ? "+" : "") + money(t.pnl);
        pnlClass = t.pnl > EPS ? "up" : (t.pnl < -EPS ? "down" : "flat");
      }
      html += "<tr>" +
        "<td>" + t.time + "</td>" +
        "<td><span class=\"tag " + tagClass + "\">" + t.type + "</span></td>" +
        "<td>" + money(t.price) + "</td>" +
        "<td>" + t.qty.toLocaleString("zh-CN") + "</td>" +
        "<td>" + money(t.fee) + "</td>" +
        "<td>" + money(t.cashFlow) + "</td>" +
        "<td class=\"" + pnlClass + "\">" + pnlText + "</td>" +
        "<td>" + money(t.cash) + "</td>" +
        "</tr>";
    });
    body.innerHTML = html;
  }

  function render() {
    $("totalAssets").textContent = money(totalAssets());
    $("cash").textContent = money(state.cash);
    $("marketValue").textContent = money(marketValue());
    setPnl("totalPnl", totalPnl());
    setPnl("realizedPnl", state.realized);
    setPnl("unrealizedPnl", unrealized());

    if (state.shares > 0) {
      $("posEmpty").style.display = "none";
      $("posBody").style.display = "block";
      $("posShares").textContent = state.shares.toLocaleString("zh-CN");
      $("posAvg").textContent = money(state.costBasis / state.shares);
      $("posCost").textContent = money(state.costBasis);
      $("posValue").textContent = money(marketValue());
      setPnl("posPnl", unrealized());
    } else {
      $("posEmpty").style.display = "block";
      $("posBody").style.display = "none";
    }

    if (document.activeElement !== $("currentPrice")) {
      $("currentPrice").value = state.lastPrice > 0 ? state.lastPrice.toFixed(2) : "";
    }

    $("clearHint").textContent = state.shares > 0
      ? "当前持有 " + state.shares.toLocaleString("zh-CN") + " 股，将全部卖出"
      : "当前无持仓";

    renderHistory();
    saveState();
  }

  function doBuy() {
    var price = num("buyPrice");
    var qty = num("buyQty");
    if (!(price > 0)) return toast("请输入有效的买入价格");
    if (!(qty > 0) || Math.floor(qty) !== qty) return toast("买入数量必须为正整数");

    var cost = price * qty;
    var fee = cost * state.rate;
    if (cost + fee > state.cash + EPS) {
      return toast("现金不足，需要 " + money(cost + fee));
    }

    state.cash -= (cost + fee);
    state.costBasis += (cost + fee);
    state.shares += qty;
    state.lastPrice = price;
    addTrade("买入", price, qty, fee, -(cost + fee), 0);

    $("buyPrice").value = "";
    $("buyQty").value = "";
    render();
    toast("已买入 " + qty + " 股，成交额 " + money(cost));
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
    var fee = gross * state.rate;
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

    addTrade(isClear ? "清仓" : "卖出", price, qty, fee, net, pnl);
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
          !window.confirm("修改本金会重置所有持仓和成交记录，是否继续？")) {
        $("principalInput").value = state.principal;
        return;
      }
      state = defaultState(p, rate);
      render();
      toast("已按新本金重置模拟");
    } else {
      state.rate = rate;
      render();
      toast("佣金费率已更新为 " + c + "%");
    }
  }

  function updatePrice() {
    var p = num("currentPrice");
    if (!(p > 0)) return toast("请输入有效的最新价");
    state.lastPrice = p;
    render();
    toast("最新价已更新为 " + money(p));
  }

  function resetAll() {
    if (!window.confirm("确定重置？将清空所有持仓与成交记录，本金恢复为当前设置值。")) return;
    state = defaultState(state.principal, state.rate);
    render();
    toast("已重置");
  }

  function exportCsv() {
    if (state.trades.length === 0) return toast("暂无成交记录可导出");
    var rows = [["时间", "操作", "价格", "数量", "佣金", "资金变动", "本笔盈亏", "现金余额"]];
    state.trades.forEach(function (t) {
      rows.push([
        t.time, t.type, t.price.toFixed(2), String(t.qty), t.fee.toFixed(2),
        t.cashFlow.toFixed(2), t.pnl.toFixed(2), t.cash.toFixed(2)
      ]);
    });
    var csv = "\uFEFF" + rows.map(function (r) {
      return r.map(function (c) { return "\"" + String(c).replace(/"/g, "\"\"") + "\""; }).join(",");
    }).join("\r\n");
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "量化回测成交记录.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast("成交记录已导出");
  }

  function bindEnter(id, fn) {
    $(id).addEventListener("keydown", function (e) {
      if (e.key === "Enter") fn();
    });
  }

  function init() {
    $("principalInput").value = state.principal;
    $("commissionInput").value = String(+(state.rate * 100).toFixed(6));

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
})();
