
"use strict";
var ENDPOINT = "https://script.google.com/macros/s/AKfycbxO6lz_u4VRalfLfmGfIVCT5vTpPTKRIP2QYVaAsqe28KD_0vlWm0C0jO7fS-jrrGOCxQ/exec";
var pin = "";
var allRecords = [], allOpenings = [], allLabor = [], allFood = [];
var storeFilter = "", rangeMode = "7";
var STORE_COLOR = { "一店":"var(--s1)", "二店":"var(--s2)", "三店":"var(--s3)" };
var STORE_CLASS = { "一店":"s1", "二店":"s2", "三店":"s3" };

function $(id){ return document.getElementById(id); }
function money(n){ return "$" + (parseFloat(n)||0).toFixed(2); }
function round2(n){ return Math.round((parseFloat(n)||0)*100)/100; }
function sum(rows, k){ return round2(rows.reduce(function(a,r){ return a + (parseFloat(r[k])||0); }, 0)); }
function claimsTotal(r){ var cl = (r && r.claims) || []; var s = 0; for (var i = 0; i < cl.length; i++){ s += parseFloat(cl[i] && cl[i].amt) || 0; } return round2(s); }
function claimsTip(r){ var cl = (r && r.claims) || []; var parts = []; for (var i = 0; i < cl.length; i++){ var a = parseFloat(cl[i] && cl[i].amt) || 0; if (a !== 0) parts.push((((cl[i].note || "") + "").trim() || "—") + " " + money(a)); } return parts.join("；"); }
function payoutCell(r){ var tot = claimsTotal(r); if (tot === 0) return "<td>—</td>"; var tip = claimsTip(r).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); return "<td title=\"" + tip + "\">" + money(tot) + "</td>"; }
function payoutSumCell(rs){ var s = 0; rs.forEach(function(r){ s += claimsTotal(r); }); s = round2(s); return "<td>" + (s === 0 ? "—" : money(s)) + "</td>"; }

function isoOf(d){ var m=("0"+(d.getMonth()+1)).slice(-2); var dd=("0"+d.getDate()).slice(-2); return d.getFullYear()+"-"+m+"-"+dd; }
function weekStartOf(dateStr){
  var d = new Date(dateStr + "T12:00:00");
  d.setDate(d.getDate() - d.getDay());
  return isoOf(d);
}
/* 「今日」以多倫多（店的營業日）日期為準，避免台灣時差看到錯天 */
function torontoToday(){
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch(e){
    return isoOf(new Date());
  }
}
/* 多倫多昨日（過了多倫多午夜後，看最近一個完整營業日用） */
function torontoYesterday(){
  var p = torontoToday().split("-");
  var d = new Date(+p[0], +p[1] - 1, +p[2]);
  d.setDate(d.getDate() - 1);
  return isoOf(d);
}
function jsonpGet(url){
  return new Promise(function(resolve, reject){
    var name = "hoja_cb_" + Date.now() + "_" + Math.floor(Math.random()*1000000);
    var s = document.createElement("script");
    var timer = setTimeout(function(){ cleanup(); reject(new Error("timeout")); }, 25000);
    function cleanup(){
      clearTimeout(timer);
      try { delete window[name]; } catch(e){ window[name] = undefined; }
      if (s.parentNode) s.parentNode.removeChild(s);
    }
    window[name] = function(data){ cleanup(); resolve(data); };
    s.onerror = function(){ cleanup(); reject(new Error("load failed")); };
    s.src = url + (url.indexOf("?") >= 0 ? "&" : "?") + "callback=" + name;
    (document.head || document.documentElement).appendChild(s);
  });
}
function loadData(){
  $("load-note").textContent = "讀取中…";
  jsonpGet(ENDPOINT + "?pin=" + encodeURIComponent(pin)).then(function(j){
    if (j && j.auth && j.records){
      allRecords = j.records;
      allOpenings = j.openings ? j.openings : [];
      allLabor = j.labor ? j.labor : [];
      allFood = j.food ? j.food : [];
      $("load-note").textContent = "資料來源：Google 試算表，共 " + allRecords.length + " 筆結帳紀錄。";
      render();
    } else {
      pin = "";
      $("main-view").style.display = "none";
      $("gate").style.display = "block";
      $("pin-flag").textContent = "密碼不正確，請再試一次。";
      $("pin-input").value = "";
    }
  }).catch(function(){
    $("error-box").style.display = "block";
    $("error-text").textContent = "連不到中央資料庫（Load failed）。請確認網路連線後，重新輸入密碼再試。";
    $("load-note").textContent = "";
  });
}
/* 多倫多日期 ±n 天（期間篩選一律以多倫多營業日為準，避免台灣時差差一天） */
function torontoAddDays(n){
  var p = torontoToday().split("-");
  var d = new Date(+p[0], +p[1] - 1, +p[2]);
  d.setDate(d.getDate() + n);
  return isoOf(d);
}
function torontoWeekSunday(){
  var p = torontoToday().split("-");
  var d = new Date(+p[0], +p[1] - 1, +p[2]);
  d.setDate(d.getDate() - d.getDay());
  return isoOf(d);
}
function inRange(rec){
  if (rangeMode === "today"){
    return rec.date === torontoToday();
  }
  if (rangeMode === "yesterday"){
    return rec.date === torontoYesterday();
  }
  if (rangeMode === "7"){
    return rec.date >= torontoWeekSunday();
  }
  if (rangeMode === "prev7"){
    var sun0 = torontoWeekSunday();
    var prevSun = isoOf(new Date(new Date(sun0 + "T12:00:00").getTime() - 7 * 86400000));
    return rec.date >= prevSun && rec.date < sun0;
  }
  if (rangeMode === "7d"){
    return rec.date >= torontoAddDays(-6);
  }
  if (rangeMode === "30d"){
    return rec.date >= torontoAddDays(-29);
  }
  if (rangeMode === "custom"){
    var cf = $("custom-from").value, ct = $("custom-to").value;
    if (cf && rec.date < cf) return false;
    if (ct && rec.date > ct) return false;
    return true;
  }
  return true;
}
function filteredRows(){
  return allRecords.filter(function(r){
    return (!storeFilter || r.store === storeFilter) && inRange(r);
  }).slice().sort(function(a,b){ return a.date < b.date ? -1 : 1; });
}
function findOpening(store, date){
  for (var i = 0; i < allOpenings.length; i++){
    var o = allOpenings[i];
    if (o.store === store && o.date === date) return o;
  }
  return null;
}
function findLabor(store, date){
  for (var i = 0; i < allLabor.length; i++){
    var l = allLabor[i];
    if (l.store === store && l.date === date) return l;
  }
  return null;
}
function filteredLabor(){
  return allLabor.filter(function(l){
    return (!storeFilter || l.store === storeFilter) && inRange(l);
  });
}
/* 人事成本率：只計同時有營業額與人事成本的店日（配對計算，口徑一致） */
function laborPairSums(lrows){
  var labor = 0, net = 0;
  lrows.forEach(function(l){
    var rec = null;
    allRecords.forEach(function(r){ if (r.store === l.store && r.date === l.date) rec = r; });
    if (rec){
      labor = round2(labor + (parseFloat(l.laborCost)||0));
      net = round2(net + (parseFloat(rec.netSales)||0));
    }
  });
  return { labor: labor, net: net };
}
/* Prime Cost 近 4 週滾動：以最新結帳日所屬週為最後一週，往前共 4 週（週日–週六）。
   人事＝該窗內人事成本合計、食材＝該窗內各週食材採購合計、營業額＝該窗內淨營業額合計。 */
function primeWindow(){
  var maxD = "", minD = "";
  allRecords.forEach(function(r){ if (r.date > maxD) maxD = r.date; if (!minD || r.date < minD) minD = r.date; });
  if (!maxD) return null;
  var endSun = weekStartOf(maxD);
  var d = new Date(endSun + "T12:00:00"); d.setDate(d.getDate() - 21);
  var start = isoOf(d);
  /* 結帳資料起步期：窗口不早於第一筆紀錄所屬週，避免採購涵蓋週數多於營業額週數、比率失真 */
  var firstSun = weekStartOf(minD);
  if (firstSun > start) start = firstSun;
  var e = new Date(endSun + "T12:00:00"); e.setDate(e.getDate() + 6);
  return { start: start, end: isoOf(e), endSun: endSun };
}
function primeSums(store, win){
  var net = 0, labor = 0, food = 0;
  allRecords.forEach(function(r){
    if (store && r.store !== store) return;
    if (r.date >= win.start && r.date <= win.end) net = round2(net + (parseFloat(r.netSales)||0));
  });
  allLabor.forEach(function(l){
    if (store && l.store !== store) return;
    if (l.date >= win.start && l.date <= win.end) labor = round2(labor + (parseFloat(l.laborCost)||0));
  });
  allFood.forEach(function(f){
    if (store && f.store !== store) return;
    if (f.weekStart >= win.start && f.weekStart <= win.endSun) food = round2(food + (parseFloat(f.purchases)||0));
  });
  return { net: net, labor: labor, food: food };
}
function renderPrime(){
  var win = primeWindow();
  if (!win){ $("ph-pct").textContent = "—"; $("ph-sub").textContent = "尚無資料"; $("ph-stores").innerHTML = ""; return; }
  var g = primeSums("", win);
  var prime = g.net > 0 ? (g.labor + g.food) / g.net * 100 : null;
  var pctEl = $("ph-pct");
  pctEl.textContent = prime === null ? "—" : prime.toFixed(1) + "%";
  pctEl.style.color = prime === null ? "" : (prime > 65 ? "#fca5a5" : (prime > 60 ? "#fcd34d" : ""));
  $("ph-sub").textContent = g.net > 0 ?
    ("人事 " + money(g.labor) + "（" + (g.labor / g.net * 100).toFixed(1) + "%）＋ 食材 " + money(g.food) + "（" + (g.food / g.net * 100).toFixed(1) + "%）÷ 營業額 " + money(g.net) + "｜" + win.start + " ～ " + win.end) :
    "尚無資料";
  var stores = ["一店", "二店", "三店"];
  $("ph-stores").innerHTML = stores.filter(function(s){ return !storeFilter || s === storeFilter; }).map(function(s){
    var p = primeSums(s, win);
    if (!(p.net > 0)) return '<span class="lh-chip">' + s + ' 無資料</span>';
    var pv = (p.labor + p.food) / p.net * 100;
    return '<span class="lh-chip">' + s + ' <b>' + pv.toFixed(1) + '%</b>（人事 ' + (p.labor / p.net * 100).toFixed(1) + ' ＋ 食材 ' + (p.food / p.net * 100).toFixed(1) + '）</span>';
  }).join("");
}
function render(){
  renderPrime();
  var rows = filteredRows();
  var net = sum(rows,"netSales"), dine = sum(rows,"dineIn"), take = sum(rows,"takeout"),
      tips = sum(rows,"totalTips"), ctips = sum(rows,"cardTips"), env = sum(rows,"envelope");
  var avgTips = net > 0 ? (tips / net * 100) : 0;
  var lp = laborPairSums(filteredLabor());
  $("lh-pct").textContent = lp.net > 0 ? (lp.labor / lp.net * 100).toFixed(1) + "%" : "—";
  $("lh-sub").textContent = lp.labor > 0 ? ("人事成本合計 " + money(lp.labor) + " ÷ 營業額 " + money(lp.net) + "（同時有營業額與人事成本的店日）") : "尚無人事成本資料";
  var days = {};
  rows.forEach(function(r){ days[r.store + "|" + r.date] = true; });
  var kpiDefs = [
    ["淨營業額 Net Sales", money(net)],
    ["內用 Dine In", money(dine)],
    ["外帶 Takeout", money(take)],
    ["小費合計 Total Tips", money(tips)],
    ["平均 Tips%", avgTips.toFixed(2) + "%"],
    ["人事成本合計 Labor", money(lp.labor), "hot"],
    ["人事成本率 Labor %", lp.net > 0 ? (lp.labor / lp.net * 100).toFixed(1) + "%" : "—", "hot"],
    ["Card Tips 合計", money(ctips)],
    ["袋中現金合計 Envelope", money(env)],
    ["有資料天數", Object.keys(days).length + " 天"]
  ];
  $("kpis").innerHTML = kpiDefs.map(function(k){
    return '<div class="kpi' + (k[2] ? ' ' + k[2] : '') + '"><div class="v">' + k[1] + '</div><div class="l">' + k[0] + '</div></div>';
  }).join("");
  var stores = ["一店","二店","三店"];
  var cmp = stores.map(function(st){
    var sr = rows.filter(function(r){ return r.store === st; });
    var lp2 = laborPairSums(allLabor.filter(function(l){ return l.store === st && inRange(l); }));
    return { store: st, net: sum(sr,"netSales"), tips: sum(sr,"totalTips"), days: sr.length, labor: lp2.labor, laborNet: lp2.net };
  });
  $("lh-stores").innerHTML = cmp.filter(function(c){ return !storeFilter || c.store === storeFilter; }).map(function(c){
    if (!(c.labor > 0)) return '<span class="lh-chip">' + c.store + ' 無資料</span>';
    return '<span class="lh-chip">' + c.store + ' <b>' + money(c.labor) + '</b>' + (c.laborNet > 0 ? '（' + (c.labor / c.laborNet * 100).toFixed(1) + '%）' : '') + '</span>';
  }).join("");
  var totalNet = cmp.reduce(function(a,c){ return a + c.net; }, 0) || 1;
  $("cmp-period").textContent = "(" + rows.length + " 筆)";
  $("compare").innerHTML = cmp.map(function(c){
    var pct = Math.round(c.net / totalNet * 100);
    return '<div style="margin-bottom:10px"><span class="store-tag ' + STORE_CLASS[c.store] + '">' + c.store + '</span> ' +
      money(c.net) + ' · ' + pct + '% · ' + c.days + ' 天 · Tips ' + money(c.tips) +
      (c.labor > 0 ? ' · <b>人事 ' + money(c.labor) + (c.laborNet > 0 ? '（' + (c.labor / c.laborNet * 100).toFixed(1) + '%）' : '') + '</b>' : '') +
      '<div class="bar"><div style="width:' + pct + '%;background:' + STORE_COLOR[c.store] + '"></div></div></div>';
  }).join("");
  var body = rows.map(function(r){
    var o = findOpening(r.store, r.date);
    var floatCell = (r.floatTotal === null || r.floatTotal === undefined || r.floatTotal === 0) ? "—" : money(r.floatTotal);
    var floatBad = (r.floatTotal !== null && r.floatTotal !== undefined && r.floatTotal !== 0 && round2(r.floatTotal) !== 250);
    var envCell = (r.envTotal === null || r.envTotal === undefined || r.envTotal === 0 || r.envTotal === "") ? "—" : money(r.envTotal);
    var envBad = (r.envTotal !== null && r.envTotal !== undefined && r.envTotal !== 0 && r.envTotal !== "" && round2(r.envTotal) !== round2(parseFloat(r.envelope)||0));
    var lb = findLabor(r.store, r.date);
    var laborCell = lb ? "<b>" + money(lb.laborCost) + "</b>" + (lb.status === "暫定" ? ' <span class="muted">暫定</span>' : "") : "—";
    var lpBase = (parseFloat(r.netSales)||0) - ((r.store === "二店") ? (parseFloat(r.ckSales)||0) : 0);
    var lpctVal = (lb && lpBase > 0) ? (parseFloat(lb.laborCost)||0) / lpBase * 100 : null;
    var laborPctCell = lpctVal === null ? "—" : '<span style="font-weight:700;color:' + (lpctVal >= 30 ? "#b91c1c" : (lpctVal >= 25 ? "#b45309" : "inherit")) + '">' + lpctVal.toFixed(1) + "%</span>";
    return '<tr><td><span class="store-tag ' + (STORE_CLASS[r.store]||"") + '">' + (r.store||"") + '</span></td>' +
      '<td>' + r.date + '</td><td>' + (o ? money(o.total) : "—") + '</td>' +
      '<td>' + money(r.netSales) + '</td><td>' + laborCell + '</td><td>' + laborPctCell + '</td><td>' + money(r.cashSales) + '</td>' + payoutCell(r) + '<td>' + money(r.cardSales) + '</td>' +
      '<td>' + money(r.takeout) + '</td><td>' + ((parseFloat(r.ckSales)||0) > 0 ? money(r.ckSales) : "—") + '</td><td>' + money(r.cashTips) + '</td><td>' + money(r.cardTips) + '</td>' +
      '<td>' + ((parseFloat(r.tipsPct)||0)*100).toFixed(2) + '%</td>' +
      '<td' + (floatBad ? ' class="flag"' : '') + '>' + floatCell + '</td>' +
      '<td' + (envBad ? ' class="flag"' : '') + '>' + envCell + '</td>' +
      '<td>' + money(r.envelope) + '</td><td>' + (r.server || "") + '</td>' +
      '<td style="white-space:normal;min-width:150px;font-size:13px">' + (r.notes ? String(r.notes).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;") : "—") + '</td></tr>';
  }).join("");
  $("daily-body").innerHTML = body;
  $("daily-empty").style.display = rows.length ? "none" : "block";
  var weeks = {};
  rows.forEach(function(r){
    var key = r.store + "|" + weekStartOf(r.date);
    weeks[key] = weeks[key] || { store: r.store, week: weekStartOf(r.date), days: 0, env: 0, ctips: 0, net: 0, labor: 0 };
    weeks[key].days += 1;
    weeks[key].env = round2(weeks[key].env + (parseFloat(r.envelope)||0));
    weeks[key].ctips = round2(weeks[key].ctips + (parseFloat(r.cardTips)||0));
    weeks[key].pay = round2((weeks[key].pay||0) + claimsTotal(r));
    weeks[key].net = round2(weeks[key].net + (parseFloat(r.netSales)||0));
  });
  filteredLabor().forEach(function(l){
    var key = l.store + "|" + weekStartOf(l.date);
    weeks[key] = weeks[key] || { store: l.store, week: weekStartOf(l.date), days: 0, env: 0, ctips: 0, net: 0, labor: 0, food: 0 };
    weeks[key].labor = round2(weeks[key].labor + (parseFloat(l.laborCost)||0));
  });
  allFood.forEach(function(f){
    if (storeFilter && f.store !== storeFilter) return;
    if (!inRange({ date: f.weekStart })) return;
    var key = f.store + "|" + f.weekStart;
    weeks[key] = weeks[key] || { store: f.store, week: f.weekStart, days: 0, env: 0, ctips: 0, net: 0, labor: 0, food: 0 };
    weeks[key].food = round2((weeks[key].food||0) + (parseFloat(f.purchases)||0));
  });
  var wlist = Object.keys(weeks).map(function(k){ return weeks[k]; })
    .sort(function(a,b){ return a.week < b.week ? -1 : (a.week > b.week ? 1 : (a.store < b.store ? -1 : 1)); });
  $("weekly-body").innerHTML = wlist.map(function(w){
    return '<tr><td><span class="store-tag ' + (STORE_CLASS[w.store]||"") + '">' + w.store + '</span></td>' +
      '<td>' + w.week + ' 起</td><td>' + w.days + '</td><td><strong>' + money(w.env) + '</strong></td><td>' + ((w.pay||0) !== 0 ? money(w.pay) : '—') + '</td><td>' + money(w.ctips) + '</td>' +
      '<td>' + (w.food > 0 ? money(w.food) : "—") + '</td>' +
      '<td>' + (w.labor > 0 ? "<b>" + money(w.labor) + "</b>" : "—") + '</td><td>' + (w.labor > 0 && w.net > 0 ? '<span style="font-weight:700;color:' + ((w.labor / w.net * 100) >= 30 ? "#b91c1c" : ((w.labor / w.net * 100) >= 25 ? "#b45309" : "inherit")) + '">' + (w.labor / w.net * 100).toFixed(1) + '%</span>' : "—") + '</td></tr>';
  }).join("");
}
function exportCSV(){
  var rows = filteredRows();
  var weeks = {};
  rows.forEach(function(r){
    var key = r.store + "|" + weekStartOf(r.date);
    weeks[key] = weeks[key] || { store: r.store, week: weekStartOf(r.date), days: 0, env: 0 };
    weeks[key].days += 1;
    weeks[key].env = round2(weeks[key].env + (parseFloat(r.envelope)||0));
  });
  var lines = ["Store,Week Start,Week End,Days,Envelope Total"];
  Object.keys(weeks).sort().forEach(function(k){
    var w = weeks[k];
    var end = new Date(w.week + "T12:00:00"); end.setDate(end.getDate() + 6);
    lines.push([w.store, w.week, isoOf(end), w.days, w.env.toFixed(2)].join(","));
  });
  var blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "hoja_cash_settlement.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}
function lock(){
  pin = ""; allRecords = []; allOpenings = []; allLabor = []; allFood = [];
  $("main-view").style.display = "none";
  $("error-box").style.display = "none";
  $("gate").style.display = "block";
  $("pin-input").value = "";
  $("pin-flag").textContent = "";
}
$("pin-btn").addEventListener("click", function(){
  pin = $("pin-input").value;
  if (!pin){ $("pin-flag").textContent = "請輸入密碼。"; return; }
  $("pin-flag").textContent = "";
  $("gate").style.display = "none";
  $("main-view").style.display = "block";
  $("error-box").style.display = "none";
  loadData();
});
$("pin-input").addEventListener("keydown", function(e){ if (e.key === "Enter") $("pin-btn").click(); });
$("retry-btn").addEventListener("click", function(){ lock(); });
$("lock-link").addEventListener("click", function(e){ e.preventDefault(); lock(); });
$("csv-btn").addEventListener("click", exportCSV);
document.querySelectorAll("#store-filter button").forEach(function(b){
  b.addEventListener("click", function(){
    storeFilter = b.getAttribute("data-store");
    document.querySelectorAll("#store-filter button").forEach(function(x){ x.classList.toggle("on", x === b); });
    render();
  });
});
document.querySelectorAll("#range-filter button").forEach(function(b){
  b.addEventListener("click", function(){
    rangeMode = b.getAttribute("data-range");
    document.querySelectorAll("#range-filter button").forEach(function(x){ x.classList.toggle("on", x === b); });
    $("custom-range").style.display = rangeMode === "custom" ? "flex" : "none";
    if (rangeMode === "custom" && !$("custom-from").value && !$("custom-to").value){
      var tt = torontoToday();
      $("custom-from").value = tt.slice(0, 8) + "01";
      $("custom-to").value = tt;
    }
    render();
  });
});
$("custom-from").addEventListener("change", function(){ if (rangeMode === "custom") render(); });
$("custom-to").addEventListener("change", function(){ if (rangeMode === "custom") render(); });
