/**
 * HOJA 每日結帳 — Google Apps Script 後台（v3.13：三店共用中央資料庫＋雲端密碼驗證＋人事成本＋食材採購＋中央廚房＋飲料卷＋店長個人帳號）
 * 部署方式：中央資料庫試算表 → 擴充功能 → Apps Script → 貼上本檔案全部內容 →
 * 部署 → 管理部署 → 編輯 → 版本：新版本 → 部署（網址不變）。
 * 資料分兩張工作表：「每日結帳資料」（收店報表）、「開店點算資料」（開店點算）。
 * 兩表第一欄都是店別 store（一店／二店／三店）；同一店同一天重複送出會更新該列，
 * 不同店同一天是不同列，不會互相覆蓋。
 * v3.1 修正：日期與送出時間欄以「純文字」格式寫入，避免試算表自動轉成日期值，
 * 導致前端讀回時日期格式不一致（開店點算自動帶入比對失敗）。
 * v3.2：讀取收店資料（records）需要管理密碼：GET 帶 ?pin= 參數，與指令碼屬性
 * MANAGER_PIN 比對（專案設定 → 指令碼屬性設定，不寫在程式碼裡）。
 * 密碼正確才回傳 records；沒帶或錯誤只回傳 openings（開店點算，員工每日流程要用、
 * 本身不含營業數字）。
 * v3.3：寫入（doPost）也要驗證：POST 內容須帶 pin 欄位且與 MANAGER_PIN 相符，
 * 否則回傳 {ok:false, error:"auth"} 且不寫入任何資料。店裡平板的工具會自動
 * 附上裝置裡存的管理密碼送出，員工無感；外部裝置亂送會被擋下。
 * v3.4：收店紀錄新增留底點算兩欄（floatTotal、floatCountsJSON，欄位 30/31）：
 * 員工晚上把留在錢箱的 $250 零錢逐面額點算後送出；舊紀錄沒有這兩欄，讀回為空。
 * v3.6：新增「人事成本」工作表（每日每店一列：工時、成本、人數、狀態）：
 * 由洋洋每日抓 Homebase／7shifts 打卡資料以「工時×時薪平率」算好後用 type:"labor"
 * POST 寫入（同樣驗 pin、同店同日覆蓋更新）；GET 驗證通過時一併回傳 labor 陣列，
 * 供老闆總覽把人事成本與當日營業額並排顯示。未定案（有人未打下班卡）標 status=暫定。
 * v3.7：收店紀錄新增 Envelope 點算兩欄（envCountsJSON、envTotal，欄位 32/33）：
 * 結帳最後一步，員工把要放進信封的現金逐面額再數一次，與系統算的 Envelope 覈對；
 * 舊紀錄沒有這兩欄，讀回為空。
 * v3.9：新增「食材採購」工作表（每店每週一列：週起始週日、食材採購額、收據張數）：
 * 由洋洋每週從供應商 CRM 收據紀錄彙總（僅食材類廠商）後用 type:"food" POST 寫入
 * （同樣驗 pin、同店同週覆蓋更新）；GET 驗證通過時一併回傳 food 陣列，
 * 供老闆總覽與店長後台計算 Prime Cost（人事%＋食材%）。
 * v3.11：新增「員工時數」工作表（每店每日每位員工一列：姓名、計入工時）：
 * 由洋洋每日抓打卡時連同人事成本以 type:"emphours" POST 寫入（一店一日整批覆蓋），
 * GET 驗證通過時一併回傳 emphours 陣列，供店長後台「員工時數對照」核對小費時數。
 * v3.10：收店紀錄新增中央廚房欄（ckSales，欄位 35）：二店收的一、三店向中央廚房
 * 訂貨 POS「Central Kitchen Sales」，與外帶分開記錄；DineIn 由前端以
 * Net−外帶−中央廚房計算。舊紀錄無此欄，讀回為空。
 * v3.12：新增「飲料卷」與「飲料卷名單」兩張工作表（三店共用；三家店規則不同，
 * 費率與分配方式由前端依店別設定，後端只負責儲存與回傳）：
 * 飲料卷＝每店每日每位員工一列（售卷數、班數），店長在後台以 type:"drinktickets"
 * POST 寫入（一店一日整批覆蓋，先刪舊列再寫，卷數與班數皆 0 的列不寫）；
 * 飲料卷名單＝各店員工名單（顯示名稱、正式姓名、狀態、最後上班日），由洋洋維護。
 * GET 驗證通過時一併回傳 drinktickets（最近 200 天）與 drinkroster（全列），
 * 供店長後台輸入與期間彙總；獎金計算（售卷 $5/張＋共享池 $5/張依當日班數分）在前端。
 * v3.13：店長個人帳號（只有各店正、副店長）：新增「管理者帳號」「登入紀錄」
 * 兩張工作表。帳號以 PIN 的 SHA-256 雜湊（pin|store|name）儲存，不存明碼；
 * 店長用自己的 PIN 登入（POST type:"login"）後，GET 以該 PIN 讀資料時只回
 * 自己店的紀錄，並回傳 who（店別／姓名／職位）；店長送出的飲料卷會強制歸
 * 自己店、並在每列蓋 by（填寫人）。登入與改密碼（type:"changepin"）都記入
 * 「登入紀錄」。共用 MANAGER_PIN 維持全權（Erica 與系統寫入用），行為不變。
 */
var CLOSE_SHEET = "每日結帳資料";
var OPEN_SHEET = "開店點算資料";
var CLOSE_HEADERS = ["store","date","weekday","server","tillTotal","openDiff",
  "claim1Amt","claim1Note","claim2Amt","claim2Note","claim3Amt","claim3Note",
  "actualCash","floatAmt","envelope","closingTill",
  "cashSales","cashTips","cardTips","totalTips",
  "netSales","takeout","dineIn","cardSales","tipsPct",
  "nextDayCount","nextDayServer","submittedAt","countsJSON","floatTotal","floatCountsJSON","envCountsJSON","envTotal","notes","ckSales"];
var OPEN_HEADERS = ["store","date","weekday","counter","total","diffVsFloat","countsJSON","submittedAt"];
var LABOR_SHEET = "人事成本";
var LABOR_HEADERS = ["store","date","hours","laborCost","headcount","status","note","updatedAt"];
var FOOD_SHEET = "食材採購";
var FOOD_HEADERS = ["store","weekStart","purchases","receipts","note","updatedAt"];
/* 以純文字寫入的欄位（0-based 索引）：日期、送出時間 */
var CLOSE_TEXT_COLS = [1, 27];
var OPEN_TEXT_COLS = [1, 7];
var LABOR_TEXT_COLS = [1, 7];
var FOOD_TEXT_COLS = [1, 5];
var EMP_SHEET = "員工時數";
var EMP_HEADERS = ["store","date","name","hours","updatedAt"];
var EMP_TEXT_COLS = [1, 4];
var DRINK_SHEET = "飲料卷";
var DRINK_HEADERS = ["store","date","name","tickets","shifts","submittedAt","by"];
var DRINK_TEXT_COLS = [1, 5];
var ROSTER_SHEET = "飲料卷名單";
var ROSTER_HEADERS = ["store","name","legalName","status","lastDay"];
var ROSTER_TEXT_COLS = [4];
var ACCT_SHEET = "管理者帳號";
var ACCT_HEADERS = ["store","name","role","pinHash","active","createdAt"];
var ACCT_TEXT_COLS = [5];
var LOGIN_SHEET = "登入紀錄";
var LOGIN_HEADERS = ["ts","store","name","action"];
var LOGIN_TEXT_COLS = [0];

function getSheet_(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headers);
  }
  return sh;
}

/* 寫入一列：先把文字欄的儲存格格式設為純文字（@），避免日期字串被自動轉型 */
function writeRow_(sh, rowIdx, row, textCols) {
  textCols.forEach(function(c) {
    sh.getRange(rowIdx, c + 1).setNumberFormat("@");
  });
  sh.getRange(rowIdx, 1, 1, row.length).setValues([row]);
}

/* 同一店＋同一天才視為同一列（不同店同一天是不同列） */
function upsert_(sh, headers, rec, row, textCols) {
  var last = sh.getLastRow();
  var target = -1;
  if (last > 1) {
    var keys = sh.getRange(2, 1, last - 1, 2).getValues();
    for (var i = 0; i < keys.length; i++) {
      var d = keys[i][1];
      var ds = (d instanceof Date) ? Utilities.formatDate(d, "America/Toronto", "yyyy-MM-dd") : String(d);
      if (String(keys[i][0]) === String(rec.store) && ds === rec.date) { target = i + 2; break; }
    }
  }
  if (target > 0) writeRow_(sh, target, row, textCols);
  else writeRow_(sh, last + 1, row, textCols);
}

/* ---------- 店長個人帳號（v3.13） ---------- */
function hashPin_(pin, store, name) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(pin) + "|" + store + "|" + name);
  var hex = "";
  bytes.forEach(function(b) {
    var h = (b & 0xff).toString(16);
    if (h.length === 1) h = "0" + h;
    hex += h;
  });
  return hex;
}

function readAccounts_() {
  var sh = getSheet_(ACCT_SHEET, ACCT_HEADERS);
  var last = sh.getLastRow();
  var out = [];
  if (last > 1) {
    var values = sh.getRange(2, 1, last - 1, ACCT_HEADERS.length).getValues();
    values.forEach(function(r, i) {
      out.push({ row: i + 2, store: String(r[0]), name: String(r[1]), role: String(r[2]),
                 pinHash: String(r[3]), active: r[4] });
    });
  }
  return out;
}

function isActive_(v) {
  return v === true || v === 1 || String(v).toLowerCase() === "true" || String(v) === "是" || String(v) === "1";
}

/* 以 PIN 找帳號（PIN 全系統唯一，建帳號時保證）；回傳帳號列或 null */
function findAccount_(pin) {
  if (!pin) return null;
  var accts = readAccounts_();
  for (var i = 0; i < accts.length; i++) {
    var a = accts[i];
    if (!isActive_(a.active)) continue;
    if (hashPin_(pin, a.store, a.name) === a.pinHash) return a;
  }
  return null;
}

function logAccess_(store, name, action) {
  var sh = getSheet_(LOGIN_SHEET, LOGIN_HEADERS);
  var ts = Utilities.formatDate(new Date(), "America/Toronto", "yyyy-MM-dd HH:mm:ss");
  writeRow_(sh, sh.getLastRow() + 1, [ts, store, name, action], LOGIN_TEXT_COLS);
}

/* 解析請求身分：{kind:"admin"} | {kind:"manager", store, name, role, row} | null */
function resolveIdentity_(pin) {
  var expected = PropertiesService.getScriptProperties().getProperty("MANAGER_PIN");
  if (!!expected && pin === expected) return { kind: "admin" };
  var acct = findAccount_(pin);
  if (acct) return { kind: "manager", store: acct.store, name: acct.name, role: acct.role, row: acct.row };
  return null;
}

function filterStore_(arr, store) {
  return (arr || []).filter(function(o) { return String(o.store) === String(store); });
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var rec = JSON.parse(e.postData.contents);
  var idn = resolveIdentity_(rec.pin);
  if (!idn) {
    return jsonOut_({ ok: false, error: "auth" });
  }
  delete rec.pin;
  if (rec.type === "login") {
    if (idn.kind === "manager") logAccess_(idn.store, idn.name, "login");
    return jsonOut_({ ok: true, who: idn.kind === "admin" ? { role: "admin" }
      : { role: idn.role, store: idn.store, name: idn.name } });
  }
  if (rec.type === "changepin") {
    if (idn.kind !== "manager") return jsonOut_({ ok: false, error: "not_manager" });
    var np = String(rec.newPin || "");
    if (np.length < 4) return jsonOut_({ ok: false, error: "pin_too_short" });
    var mgrPin = PropertiesService.getScriptProperties().getProperty("MANAGER_PIN");
    if (np === mgrPin) return jsonOut_({ ok: false, error: "pin_conflict" });
    var other = findAccount_(np);
    if (other && other.row !== idn.row) return jsonOut_({ ok: false, error: "pin_conflict" });
    var ash = getSheet_(ACCT_SHEET, ACCT_HEADERS);
    ash.getRange(idn.row, 4).setValue(hashPin_(np, idn.store, idn.name));
    logAccess_(idn.store, idn.name, "changepin");
    return jsonOut_({ ok: true });
  }
  /* 系統寫入（人事成本／員工時數／食材採購）只限管理者身分 */
  if ((rec.type === "labor" || rec.type === "emphours" || rec.type === "food") && idn.kind !== "admin") {
    return jsonOut_({ ok: false, error: "forbidden" });
  }
  /* 店長身分送出的資料強制歸自己店，並記名 */
  if (idn.kind === "manager") {
    rec.store = idn.store;
    rec.by = idn.name;
  }
  if (!rec.store) rec.store = "一店";
  if (rec.type === "opening") {
    var osh = getSheet_(OPEN_SHEET, OPEN_HEADERS);
    var orow = OPEN_HEADERS.map(function(h) {
      if (h === "countsJSON") return JSON.stringify(rec.counts || {});
      var v = rec[h];
      return v === null || v === undefined ? "" : v;
    });
    upsert_(osh, OPEN_HEADERS, rec, orow, OPEN_TEXT_COLS);
  } else if (rec.type === "labor") {
    var lsh = getSheet_(LABOR_SHEET, LABOR_HEADERS);
    var lrow = LABOR_HEADERS.map(function(h) {
      var v = rec[h];
      return v === null || v === undefined ? "" : v;
    });
    upsert_(lsh, LABOR_HEADERS, rec, lrow, LABOR_TEXT_COLS);
  } else if (rec.type === "emphours") {
    var esh = getSheet_(EMP_SHEET, EMP_HEADERS);
    replaceEmpDay_(esh, rec);
  } else if (rec.type === "drinktickets") {
    var dsh = getSheet_(DRINK_SHEET, DRINK_HEADERS);
    replaceDrinkDay_(dsh, rec);
  } else if (rec.type === "food") {
    var fsh = getSheet_(FOOD_SHEET, FOOD_HEADERS);
    var frow = FOOD_HEADERS.map(function(h) {
      var v = rec[h];
      return v === null || v === undefined ? "" : v;
    });
    upsert_(fsh, FOOD_HEADERS, { store: rec.store, date: rec.weekStart }, frow, FOOD_TEXT_COLS);
  } else {
    var sh = getSheet_(CLOSE_SHEET, CLOSE_HEADERS);
    var row = CLOSE_HEADERS.map(function(h) {
      if (h === "claim1Amt") return rec.claims && rec.claims[0] ? rec.claims[0].amt : "";
      if (h === "claim1Note") return rec.claims && rec.claims[0] ? rec.claims[0].note : "";
      if (h === "claim2Amt") return rec.claims && rec.claims[1] ? rec.claims[1].amt : "";
      if (h === "claim2Note") return rec.claims && rec.claims[1] ? rec.claims[1].note : "";
      if (h === "claim3Amt") return rec.claims && rec.claims[2] ? rec.claims[2].amt : "";
      if (h === "claim3Note") return rec.claims && rec.claims[2] ? rec.claims[2].note : "";
      if (h === "countsJSON") return JSON.stringify(rec.counts || {});
      if (h === "floatCountsJSON") return JSON.stringify(rec.floatCounts || {});
      if (h === "envCountsJSON") return JSON.stringify(rec.envCounts || {});
      var v = rec[h];
      return v === null || v === undefined ? "" : v;
    });
    upsert_(sh, CLOSE_HEADERS, rec, row, CLOSE_TEXT_COLS);
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true }))
    .setMimeType(ContentService.MimeType.JSON);
}

function readAll_(name, headers, isOpening) {
  var sh = getSheet_(name, headers);
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var last = sh.getLastRow();
  var out = [];
  if (last > 1) {
    var values = sh.getRange(2, 1, last - 1, headers.length).getValues();
    values.forEach(function(r) {
      var o = {};
      headers.forEach(function(h, i) {
        var v = r[i];
        if (v instanceof Date) {
          /* 舊資料若被存成日期值，依試算表時區轉回字串 */
          v = (h === "date") ? Utilities.formatDate(v, tz, "yyyy-MM-dd")
                             : Utilities.formatDate(v, tz, "yyyy-MM-dd HH:mm:ss");
        }
        o[h] = v;
      });
      if (!isOpening) {
        o.claims = [
          { amt: o.claim1Amt, note: o.claim1Note },
          { amt: o.claim2Amt, note: o.claim2Note },
          { amt: o.claim3Amt, note: o.claim3Note }
        ];
      }
      try { o.counts = JSON.parse(o.countsJSON || "{}"); } catch (err) { o.counts = {}; }
      try { o.floatCounts = JSON.parse(o.floatCountsJSON || "{}"); } catch (err) { o.floatCounts = {}; }
      try { o.envCounts = JSON.parse(o.envCountsJSON || "{}"); } catch (err) { o.envCounts = {}; }
      out.push(o);
    });
  }
  return out;
}

function readLabor_() {
  var sh = getSheet_(LABOR_SHEET, LABOR_HEADERS);
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var last = sh.getLastRow();
  var out = [];
  if (last > 1) {
    var values = sh.getRange(2, 1, last - 1, LABOR_HEADERS.length).getValues();
    values.forEach(function(r) {
      var o = {};
      LABOR_HEADERS.forEach(function(h, i) {
        var v = r[i];
        if (v instanceof Date) {
          v = (h === "date") ? Utilities.formatDate(v, tz, "yyyy-MM-dd")
                             : Utilities.formatDate(v, tz, "yyyy-MM-dd HH:mm:ss");
        }
        o[h] = v;
      });
      out.push(o);
    });
  }
  return out;
}

function readFood_() {
  var sh = getSheet_(FOOD_SHEET, FOOD_HEADERS);
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var last = sh.getLastRow();
  var out = [];
  if (last > 1) {
    var values = sh.getRange(2, 1, last - 1, FOOD_HEADERS.length).getValues();
    values.forEach(function(r) {
      var o = {};
      FOOD_HEADERS.forEach(function(h, i) {
        var v = r[i];
        if (v instanceof Date) {
          v = (h === "weekStart") ? Utilities.formatDate(v, tz, "yyyy-MM-dd")
                                  : Utilities.formatDate(v, tz, "yyyy-MM-dd HH:mm:ss");
        }
        o[h] = v;
      });
      out.push(o);
    });
  }
  return out;
}

/* 員工時數：一店一日整批覆蓋（重抓修正時名單可能增減，先刪舊列再寫新列） */
function replaceEmpDay_(sh, rec) {
  var last = sh.getLastRow();
  if (last > 1) {
    var keys = sh.getRange(2, 1, last - 1, 2).getValues();
    for (var i = keys.length - 1; i >= 0; i--) {
      var d = keys[i][1];
      var ds = (d instanceof Date) ? Utilities.formatDate(d, "America/Toronto", "yyyy-MM-dd") : String(d);
      if (String(keys[i][0]) === String(rec.store) && ds === rec.date) sh.deleteRow(i + 2);
    }
  }
  var rows = rec.rows || [];
  rows.forEach(function(r) {
    var row = [rec.store, rec.date, r.name, (r.hours === null || r.hours === undefined) ? "" : r.hours, rec.updatedAt || ""];
    writeRow_(sh, sh.getLastRow() + 1, row, EMP_TEXT_COLS);
  });
}

function readEmp_() {
  var sh = getSheet_(EMP_SHEET, EMP_HEADERS);
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var last = sh.getLastRow();
  var out = [];
  if (last > 1) {
    var values = sh.getRange(2, 1, last - 1, EMP_HEADERS.length).getValues();
    values.forEach(function(r) {
      var o = {};
      EMP_HEADERS.forEach(function(h, i) {
        var v = r[i];
        if (v instanceof Date) {
          v = (h === "date") ? Utilities.formatDate(v, tz, "yyyy-MM-dd")
                             : Utilities.formatDate(v, tz, "yyyy-MM-dd HH:mm:ss");
        }
        o[h] = v;
      });
      out.push(o);
    });
  }
  return out;
}

/* 飲料卷：一店一日整批覆蓋（店長改填時名單可能增減，先刪舊列再寫新列；
   售卷數與班數皆為 0 的列不寫入） */
function replaceDrinkDay_(sh, rec) {
  var last = sh.getLastRow();
  if (last > 1) {
    var keys = sh.getRange(2, 1, last - 1, 2).getValues();
    for (var i = keys.length - 1; i >= 0; i--) {
      var d = keys[i][1];
      var ds = (d instanceof Date) ? Utilities.formatDate(d, "America/Toronto", "yyyy-MM-dd") : String(d);
      if (String(keys[i][0]) === String(rec.store) && ds === rec.date) sh.deleteRow(i + 2);
    }
  }
  var rows = rec.rows || [];
  rows.forEach(function(r) {
    var tk = parseFloat(r.tickets) || 0;
    var sf = parseFloat(r.shifts) || 0;
    if (tk === 0 && sf === 0) return;
    var row = [rec.store, rec.date, r.name, tk, sf, rec.submittedAt || "", rec.by || ""];
    writeRow_(sh, sh.getLastRow() + 1, row, DRINK_TEXT_COLS);
  });
}

function readDrink_() {
  var sh = getSheet_(DRINK_SHEET, DRINK_HEADERS);
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var last = sh.getLastRow();
  var out = [];
  if (last > 1) {
    /* 只回最近 200 天，避免 payload 隨歷史無限長大 */
    var cutoff = Utilities.formatDate(new Date(Date.now() - 200 * 86400000), tz, "yyyy-MM-dd");
    var values = sh.getRange(2, 1, last - 1, DRINK_HEADERS.length).getValues();
    values.forEach(function(r) {
      var o = {};
      DRINK_HEADERS.forEach(function(h, i) {
        var v = r[i];
        if (v instanceof Date) {
          v = (h === "date") ? Utilities.formatDate(v, tz, "yyyy-MM-dd")
                             : Utilities.formatDate(v, tz, "yyyy-MM-dd HH:mm:ss");
        }
        o[h] = v;
      });
      if (String(o.date) >= cutoff) out.push(o);
    });
  }
  return out;
}

function readRoster_() {
  var sh = getSheet_(ROSTER_SHEET, ROSTER_HEADERS);
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var last = sh.getLastRow();
  var out = [];
  if (last > 1) {
    var values = sh.getRange(2, 1, last - 1, ROSTER_HEADERS.length).getValues();
    values.forEach(function(r) {
      var o = {};
      ROSTER_HEADERS.forEach(function(h, i) {
        var v = r[i];
        if (v instanceof Date) v = Utilities.formatDate(v, tz, "yyyy-MM-dd");
        o[h] = v;
      });
      out.push(o);
    });
  }
  return out;
}

function doGet(e) {
  var pin = (e && e.parameter && e.parameter.pin) || "";
  var idn = resolveIdentity_(pin);
  var payload = {
    ok: true,
    auth: !!idn,
    openings: readAll_(OPEN_SHEET, OPEN_HEADERS, true)
  };
  if (idn && idn.kind === "admin") {
    payload.who = { role: "admin" };
    payload.records = readAll_(CLOSE_SHEET, CLOSE_HEADERS, false);
    payload.labor = readLabor_();
    payload.food = readFood_();
    payload.emphours = readEmp_();
    payload.drinktickets = readDrink_();
    payload.drinkroster = readRoster_();
  } else if (idn) {
    /* 店長個人帳號：只回自己店的資料 */
    payload.who = { role: idn.role, store: idn.store, name: idn.name };
    payload.openings = filterStore_(payload.openings, idn.store);
    payload.records = filterStore_(readAll_(CLOSE_SHEET, CLOSE_HEADERS, false), idn.store);
    payload.labor = filterStore_(readLabor_(), idn.store);
    payload.food = filterStore_(readFood_(), idn.store);
    payload.emphours = filterStore_(readEmp_(), idn.store);
    payload.drinktickets = filterStore_(readDrink_(), idn.store);
    payload.drinkroster = filterStore_(readRoster_(), idn.store);
  }
  var json = JSON.stringify(payload);
  var cb = (e && e.parameter && e.parameter.callback) || "";
  if (cb) {
    return ContentService.createTextOutput(cb + "(" + json + ")")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}
