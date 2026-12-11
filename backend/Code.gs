/**
 * HOJA 每日結帳 — Google Apps Script 後台（v3.23：三店共用中央資料庫＋雲端密碼驗證＋人事成本＋食材採購＋中央廚房＋飲料卷＋店長個人帳號）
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
 * v3.14：新增「小費權重」工作表（store／name／sharePct／effectiveFrom），
 * GET 一併回傳 tipsweight（店長只回自己店），供店長後台「員工時數對照」
 * 顯示每位員工的小費 Share %；權重由洋洋依小費名單維護於工作表，不經 POST。
 * v3.16：修正 v3.15 的 Drive OCR 呼叫：Files.insert 的 resource mimeType 須為
 * 圖片本身的型別並帶 convert:true，寫成 google-apps.document 會被 Drive 拒絕
 * （"OCR is not supported for files of type application/vnd.google-apps.document"，
 * 2026-12-04 實測）。
 * v3.15：Z Report 拍照掃描（POST type:"zscan"）：員工在結帳頁拍下 POS 日結報表，
 * 後端把照片存進 Drive「HOJA Z Report 照片」資料夾（檔名 店別_日期_時間），
 * 以 Drive OCR 轉文字後依店別 POS 版面（Toast／Snappy）擷取數字回傳，
 * 前端帶入 POS 欄位並標色供員工當場核對；OCR 文字另存同名 .txt 供日後查核。
 * 收店紀錄新增 zPhoto／zScanned 兩欄（欄位 36/37）記錄照片檔名與是否掃描帶入。
 * 注意：本版需在 Apps Script 編輯器「服務」啟用 Drive API（v2），未啟用時
 * zscan 會回 ocr_unavailable、照片仍會保存，員工改手動輸入即可。
 * v3.17：新增「小費差異」工作表（每店每週多列：日期、員工、差異類型、小費時數、
 * 打卡時數、說明）：由每週小費抓數排程在交叉核對後以 type:"tipsdiff" POST 寫入
 * （僅管理者身分、同店同週整批覆蓋；無差異時送空 rows 清除舊標記）；GET 驗證
 * 通過時一併回傳 tipsdiff 陣列（店長只回自己店），供店長後台「員工時數對照」
 * 標示差異，讓所有人看到同一份數據。
 * v3.18：二店 Snappy 新增付款方式 CKO（Central Kitchen Order，2026-12-06 Erica
 * 回報）：Z Report 掃描在二店多找 CKO 行金額帶入中央廚房欄（ckSales）；CKO 金額
 * 本來就含在 Z Report 的 Takeout 總額裡，故掃描帶入的 takeout 同步扣除 CKO，
 * 避免 dineIn 公式（net − takeout − ck）重複扣一次。手動輸入時同理：外帶欄
 * 填 Takeout − CKO、中央廚房欄填 CKO。
 * v3.19：修正 Z Report 掃描 cardSales 擷取（2026-12-06 一店實測）：Toast 的
 * 「*** CREDIT CARD BREAKDOWN ***」是區段標題、本身沒有金額，舊 findAmt_
 * 會誤取下一行第一張卡別（Amex $660.79）當刷卡實收，正值應為區段 Total
 * $7,163.48（店長發現後手動改回，資料未受影響）。改為優先取該區段的
 * Total（cardBreakdownTotal_：先找區段內行首 Total 同行金額；OCR 把標籤
 * 與金額拆成兩欄時改驗算區段金額——最後一筆等於前面各筆加總即為 Total）；
 * 找不到該區段才退回原 findAmt_ 邏輯，其他 POS 版面（Snappy 等）行為不變。
 * v3.20：補齊 Z Report 掃描其餘三欄（2026-12-06 一店 Toast 實測）：cashSales、
 * cardTips、takeout 改為區段解析＋驗算。PAYMENT DETAILS 區段標籤與金額分行，
 * 整組驗算 Cash＋Credit＋Other＝Total payments 吻合才採用（paymentDetails_），
 * cashSales 不再受裸標籤「Cash」行比對失敗影響；cardTips 取 SERVER TIPOUTS
 * 區段的 Tipped Out 總額，並與標籤／金額對位的 Non-cash tips 交叉驗證
 * （serverTipoutCardTips_）；takeout 取 PAYMENT DETAILS 的 Other，並與
 * OTHER PAYMENTS BREAKDOWN 區段加總驗算交叉確認（otherPaymentsTotal_）。
 * 另修正 cashTips 誤報：舊 /cash\s*tips?/ 會命中 SERVER TIPOUTS 的
 * 「Non-cash tips」行（內含子字串 cash tips）、誤取次行金額 $1,056.61 當
 * 現金小費，改為要求 cash 前面是行首或空白。無區段時全部退回原邏輯，
 * Snappy／CKO 行為不變。
 * v3.21：新增 Snappy（二店）專屬解析 parseSnappy_（2026-12-06 二店實測
 * 三張：11/19、11/21 乾淨版、11/26 背景含螢幕版）。Snappy 版面與 Toast
 * 完全不同且 OCR 品質不穩：金額常被拆到標籤次行、逗號讀成小數點
 * （$5.551.05）、小數點讀成空格（$1.584 21）、標籤與金額交錯成兩股流。
 * 原則：不靠標籤對位、靠驗算方程式認定——Net＝Gross−Discount、
 * Total＝Net＋Tax＋Tips、付款表 CARD＝四卡別金額／小費加總（金額流
 * 允許跳過開頭 0–3 個雜訊 token 對齊）、外帶＝Net−內用（Order Type
 * 區段找 Net＋Tax＝Total 三元組、各組 Net 合計須等於 Net）。偵測到
 * 「Order Channel」區段就走 Snappy 分支，Toast 路徑不變。CKO 付款
 * 方式 12 月才啟用、版面未見實物：偵測到 CKO 時 cashSales／takeout
 * 不自動帶入（留手動），待第一張 CKO 報表再校準。
 * v3.23：新增「零用金」工作表（petty cash）：非營業現金收支改走 petty cash
 * （2026-12-10 Erica 定案，結帳表單已拿掉請款欄）。POST type:"petty_add"
 * 記一筆收入／支出（店長強制自己店、admin 不限），GET 回傳 petty 餘額與
 * 流水（店長只回自己店）；任一店餘額跌破 $100 的那一筆會寄信通知 Erica
 * （只在跌破當下寄一次，SELFTEST 店不寄）。pettySelfTest 可自測。
 */
var CLOSE_SHEET = "每日結帳資料";
var OPEN_SHEET = "開店點算資料";
var CLOSE_HEADERS = ["store","date","weekday","server","tillTotal","openDiff",
  "claim1Amt","claim1Note","claim2Amt","claim2Note","claim3Amt","claim3Note",
  "actualCash","floatAmt","envelope","closingTill",
  "cashSales","cashTips","cardTips","totalTips",
  "netSales","takeout","dineIn","cardSales","tipsPct",
  "nextDayCount","nextDayServer","submittedAt","countsJSON","floatTotal","floatCountsJSON","envCountsJSON","envTotal","notes","ckSales","zPhoto","zScanned"];
var OPEN_HEADERS = ["store","date","weekday","counter","total","diffVsFloat","countsJSON","submittedAt"];
var LABOR_SHEET = "人事成本";
var LABOR_HEADERS = ["store","date","hours","laborCost","headcount","status","note","updatedAt"];
var FOOD_SHEET = "食材採購";
var FOOD_HEADERS = ["store","weekStart","purchases","receipts","note","updatedAt"];
/* 以純文字寫入的欄位（0-based 索引）：日期、送出時間 */
var CLOSE_TEXT_COLS = [1, 27, 35];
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
var WEIGHT_SHEET = "小費權重";
var WEIGHT_HEADERS = ["store","name","sharePct","effectiveFrom"];
var WEIGHT_TEXT_COLS = [3];
var PETTY_SHEET = "零用金";
var PETTY_HEADERS = ["store","date","kind","amount","note","by","time"];
var PETTY_TEXT_COLS = [1, 6];
var PETTY_LOW = 100;
var PETTY_ALERT_EMAIL = "erica1123@gmail.com";
var DIFF_SHEET = "小費差異";
var DIFF_HEADERS = ["store","weekStart","date","name","kind","tipsHours","punchHours","detail","updatedAt"];
var DIFF_TEXT_COLS = [1, 2, 8];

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
  /* 注意：computeDigest 直接吃字串時中文編碼與外部工具（Python hashlib）對不上，
     實測店名含中文會比對失敗；改餵 newBlob 的 UTF-8 位元組，結果即標準 SHA-256。 */
  var raw = Utilities.newBlob(String(pin) + "|" + store + "|" + name).getBytes();
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw);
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
  if (rec.type === "zscan") {
    return jsonOut_(handleZScan_(rec, idn));
  }
  /* 系統寫入（人事成本／員工時數／食材採購）只限管理者身分 */
  if ((rec.type === "labor" || rec.type === "emphours" || rec.type === "food" || rec.type === "tipsdiff") && idn.kind !== "admin") {
    return jsonOut_({ ok: false, error: "forbidden" });
  }
  /* 店長身分送出的資料強制歸自己店，並記名 */
  if (idn.kind === "manager") {
    rec.store = idn.store;
    rec.by = idn.name;
  }
  if (!rec.store) rec.store = "一店";
  if (rec.type === "petty_add") {
    return jsonOut_(handlePettyAdd_(rec));
  }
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
  } else if (rec.type === "tipsdiff") {
    var tsh = getSheet_(DIFF_SHEET, DIFF_HEADERS);
    replaceDiffWeek_(tsh, rec);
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

/* 小費差異：一店一週整批覆蓋（核對重跑時差異可能增減，先刪舊列再寫新列；
   rows 為空陣列＝該週無差異，清除舊標記） */
function replaceDiffWeek_(sh, rec) {
  var last = sh.getLastRow();
  if (last > 1) {
    var keys = sh.getRange(2, 1, last - 1, 2).getValues();
    for (var i = keys.length - 1; i >= 0; i--) {
      var w = keys[i][1];
      var ws = (w instanceof Date) ? Utilities.formatDate(w, "America/Toronto", "yyyy-MM-dd") : String(w);
      if (String(keys[i][0]) === String(rec.store) && ws === rec.weekStart) sh.deleteRow(i + 2);
    }
  }
  var rows = rec.rows || [];
  rows.forEach(function(r) {
    var row = [rec.store, rec.weekStart, r.date || "", r.name || "", r.kind || "",
      (r.tipsHours === null || r.tipsHours === undefined) ? "" : r.tipsHours,
      (r.punchHours === null || r.punchHours === undefined) ? "" : r.punchHours,
      r.detail || "", rec.updatedAt || ""];
    writeRow_(sh, sh.getLastRow() + 1, row, DIFF_TEXT_COLS);
  });
}

function readDiff_() {
  var sh = getSheet_(DIFF_SHEET, DIFF_HEADERS);
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var last = sh.getLastRow();
  var out = [];
  if (last > 1) {
    var values = sh.getRange(2, 1, last - 1, DIFF_HEADERS.length).getValues();
    values.forEach(function(r) {
      var o = {};
      DIFF_HEADERS.forEach(function(h, i) {
        var v = r[i];
        if (v instanceof Date) {
          v = (h === "weekStart" || h === "date") ? Utilities.formatDate(v, tz, "yyyy-MM-dd")
                             : Utilities.formatDate(v, tz, "yyyy-MM-dd HH:mm:ss");
        }
        o[h] = v;
      });
      out.push(o);
    });
  }
  return out;
}

/* 小費權重：全列回傳（列數少）；sharePct 轉數字，effectiveFrom 轉 yyyy-MM-dd 字串 */
function readWeight_() {
  var sh = getSheet_(WEIGHT_SHEET, WEIGHT_HEADERS);
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var last = sh.getLastRow();
  var out = [];
  if (last > 1) {
    var values = sh.getRange(2, 1, last - 1, WEIGHT_HEADERS.length).getValues();
    values.forEach(function(r) {
      var ef = r[3];
      if (ef instanceof Date) ef = Utilities.formatDate(ef, tz, "yyyy-MM-dd");
      out.push({ store: String(r[0]), name: String(r[1]), sharePct: Number(r[2]) || 0, effectiveFrom: String(ef || "") });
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


/* ---------- Z Report 拍照掃描（v3.15） ---------- */
var ZPHOTO_FOLDER = "HOJA Z Report 照片";

function zFolder_() {
  var it = DriveApp.getFoldersByName(ZPHOTO_FOLDER);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(ZPHOTO_FOLDER);
}

function moneyOnLine_(line) {
  var m = String(line).match(/\$?\s?([0-9]{1,3}(?:,[0-9]{3})*\.[0-9]{2}|[0-9]+\.[0-9]{2})/g);
  if (!m || !m.length) return null;
  var last = m[m.length - 1].replace(/[$,\s]/g, "");
  var v = parseFloat(last);
  return isNaN(v) ? null : v;
}

/* 在 OCR 文字裡找標籤行，回傳該行（或緊接下一行）的金額；找不到回 null */
function findAmt_(lines, patterns) {
  for (var i = 0; i < lines.length; i++) {
    for (var p = 0; p < patterns.length; p++) {
      if (patterns[p].test(lines[i])) {
        var v = moneyOnLine_(lines[i]);
        if (v !== null) return v;
        if (i + 1 < lines.length) { v = moneyOnLine_(lines[i + 1]); if (v !== null) return v; }
      }
    }
  }
  return null;
}

/* CREDIT CARD BREAKDOWN 區段的 Total（v3.19）：區段標題行本身沒有金額，
   用 findAmt_ 會誤取下一行第一張卡別的金額。先在區段內（到下一個 ***
   區段標題為止）找行首 Total 的同行金額；OCR 把標籤與金額拆成兩欄時
   （標籤列在標題前、金額列在標題後，Total 標籤不在區段內），改驗算
   區段內金額：最後一筆等於前面各筆加總即為 Total，驗算不過則取區段
   內最大金額（Total 必不小於任一卡別）。找不到區段或區段內無金額
   回 null，由呼叫端退回 findAmt_ 舊邏輯。 */
function cardBreakdownTotal_(lines) {
  var h = -1;
  for (var i = 0; i < lines.length; i++) {
    if (/credit\s*card\s*breakdown/i.test(lines[i])) { h = i; break; }
  }
  if (h < 0) return null;
  var body = [];
  for (var j = h + 1; j < lines.length; j++) {
    if (/\*\*\*/.test(lines[j])) break;
    body.push(lines[j]);
  }
  for (var k = 0; k < body.length; k++) {
    if (/^\s*total\b/i.test(body[k])) {
      var v = moneyOnLine_(body[k]);
      if (v !== null) return v;
    }
  }
  var amts = [];
  for (var m = 0; m < body.length; m++) {
    var a = moneyOnLine_(body[m]);
    if (a !== null) amts.push(a);
  }
  if (!amts.length) return null;
  if (amts.length === 1) return amts[0];
  var sum = 0;
  for (var n = 0; n < amts.length - 1; n++) sum += amts[n];
  var last = amts[amts.length - 1];
  if (Math.abs(Math.round(sum * 100) / 100 - last) < 0.005) return last;
  return Math.max.apply(null, amts);
}

/* 把一行的金額部分去掉、只留正規化後的標籤文字（小寫、去尾端冒號句點），
   用來比對「標籤單獨一行」或「標籤＋金額同行」兩種版面 */
function labelText_(line) {
  return String(line).replace(/-?\$?\s?[0-9][0-9,]*\.[0-9]{2}/g, "")
    .replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "").replace(/[:.]$/, "").toLowerCase();
}

/* 取 *** 區段 *** 的內文行（標題行之後、到下一個 *** 標題為止）；
   找不到標題回 null */
function sectionBody_(lines, headerRe) {
  var h = -1;
  for (var i = 0; i < lines.length; i++) {
    if (headerRe.test(lines[i])) { h = i; break; }
  }
  if (h < 0) return null;
  var body = [];
  for (var j = h + 1; j < lines.length; j++) {
    if (/\*\*\*/.test(lines[j])) break;
    body.push(lines[j]);
  }
  return body;
}

/* PAYMENT DETAILS 區段（v3.20，Toast 版面）：標籤（Cash／Credit／Other／
   Total payments）單獨一行、金額在下一行（或同行）。整組驗算
   Cash＋Credit＋Other＝Total payments 吻合才回傳 {cash, credit, other}
   （other 缺行且 Cash＋Credit＝Total 時 other 為 null）；區段不存在、
   缺 Total 或驗算不合回 null，由呼叫端退回舊邏輯。 */
function paymentDetails_(lines) {
  var body = sectionBody_(lines, /payment\s*details/i);
  if (body === null) return null;
  var labelMap = { "cash": "cash", "credit": "credit", "other": "other",
                   "total payments": "total", "total payment": "total" };
  var vals = {};
  for (var i = 0; i < body.length; i++) {
    var key = labelMap[labelText_(body[i])];
    if (!key || vals[key] !== undefined) continue;
    var v = moneyOnLine_(body[i]);
    if (v === null && i + 1 < body.length) v = moneyOnLine_(body[i + 1]);
    if (v !== null) vals[key] = v;
  }
  if (vals.cash === undefined || vals.credit === undefined || vals.total === undefined) return null;
  var sum = Math.round((vals.cash + vals.credit + (vals.other || 0)) * 100) / 100;
  if (Math.abs(sum - vals.total) >= 0.005) return null;
  return { cash: vals.cash, credit: vals.credit,
           other: (vals.other === undefined ? null : vals.other) };
}

/* SERVER TIPOUTS 區段的刷卡小費（v3.20，Toast 版面）：優先取
   「(Total Tips and Fees Tipped Out: -$X)」整行金額；同時把區段內
   純標籤列與純金額列依序對位，取 Non-cash tips 對應的金額，兩者
   都取到時須一致才採用（不一致回 null，不猜）。金額在報表上是
   負數（付出），moneyOnLine_ 不取負號、回傳即絕對值。區段不存在
   或兩種方法都取不到回 null，由呼叫端退回舊邏輯。 */
function serverTipoutCardTips_(lines) {
  var body = sectionBody_(lines, /server\s*tipouts?/i);
  if (body === null) return null;
  var totalLine = null;
  for (var k = 0; k < body.length; k++) {
    if (/total\s*tips?\s*and\s*fees\s*tipped\s*out/i.test(body[k])) {
      var tv = moneyOnLine_(body[k]);
      if (tv !== null) { totalLine = Math.abs(tv); break; }
    }
  }
  var labels = [], amts = [];
  for (var m = 0; m < body.length; m++) {
    var L = body[m];
    if (/^\s*-?\$?\s?[0-9][0-9,]*\.[0-9]{2}\s*$/.test(L)) {
      var a = moneyOnLine_(L);
      if (a !== null) amts.push(Math.abs(a));
    } else if (moneyOnLine_(L) === null && /[a-z]/i.test(L)) {
      labels.push(L);
    }
  }
  var aligned = null;
  for (var n = 0; n < labels.length; n++) {
    if (/non[-\s]?cash\s*tips?/i.test(labels[n])) {
      if (n < amts.length) aligned = amts[n];
      break;
    }
  }
  if (totalLine !== null && aligned !== null) {
    return (Math.abs(totalLine - aligned) < 0.005) ? totalLine : null;
  }
  if (totalLine !== null) return totalLine;
  return aligned;
}

/* OTHER PAYMENTS BREAKDOWN 區段的 Total（v3.20，Toast 版面）：先找區段內
   行首 Total 的同行金額；OCR 把標籤與金額拆成兩欄時（標籤在標題前、
   金額在標題後），改驗算區段金額：最後一筆等於前面各筆加總才認定
   是 Total，驗算不過回 null（不猜）。找不到區段回 null。 */
function otherPaymentsTotal_(lines) {
  var body = sectionBody_(lines, /other\s*payments?\s*breakdown/i);
  if (body === null) return null;
  for (var k = 0; k < body.length; k++) {
    if (/^\s*total\b/i.test(body[k])) {
      var v = moneyOnLine_(body[k]);
      if (v !== null) return v;
    }
  }
  var amts = [];
  for (var m = 0; m < body.length; m++) {
    var a = moneyOnLine_(body[m]);
    if (a !== null) amts.push(a);
  }
  if (amts.length < 2) return null;
  var sum = 0;
  for (var n = 0; n < amts.length - 1; n++) sum += amts[n];
  var last = amts[amts.length - 1];
  if (Math.abs(Math.round(sum * 100) / 100 - last) < 0.005) return last;
  return null;
}

/* ===== v3.21：Snappy（二店）版面解析 ===== */

/* 金額 token 掃描：回傳 [{v, li}]。正規化 OCR 誤讀：千分位逗號被讀成
   小數點（$5.551.05→5551.05）、小數點被讀成空格（$1.584 21→1584.21）。
   一律要求小數點：印刷金額必有 cents，純整數（訂單數／品項數／數量欄）
   與手寫整數（$94744 之類）一概不收；緊跟 % 的數字（折扣率）排除。 */
function moneyTokens_(lines) {
  var out = [];
  for (var li = 0; li < lines.length; li++) {
    var line = String(lines[li]).replace(/(\d[\d,]*\.\d{3})\s(\d{2})\b/g, "$1.$2");
    /* v3.22：OCR 常把小數點讀成空格（「307 71」＝307.71、「102 21」＝102.21），
       先把「整數＋空格＋兩位小數」併回小數；是否採用仍由各區段驗算把關。 */
    line = line.replace(/(\d[\d,]*)\s(\d{2})\b/g, "$1.$2");
    var re = /-?\$?\s*\d[\d.,]*\d|-?\$?\s*\d/g, m;
    while ((m = re.exec(line)) !== null) {
      if (line.charAt(re.lastIndex) === "%") continue;
      var raw = m[0];
      var s = raw.replace(/[$\s]/g, "");
      var neg = false;
      if (s.charAt(0) === "-") { neg = true; s = s.slice(1); }
      var v = null;
      if (/^\d+\.\d{3}\.\d{2}$/.test(s)) v = parseFloat(s.replace(".", ""));
      else if (/^\d+,\d{2}$/.test(s)) v = parseFloat(s.replace(",", "."));
      else if (/^\d{1,3}(,\d{3})+(\.\d{2})?$/.test(s)) v = parseFloat(s.replace(/,/g, ""));
      else if (/^\d+\.\d{2}$/.test(s)) v = parseFloat(s);
      if (v === null || !isFinite(v)) continue;
      out.push({ v: neg ? -v : v, li: li });
    }
  }
  return out;
}

function tokensIn_(tokens, li0, li1) {
  var out = [];
  for (var i = 0; i < tokens.length; i++)
    if (tokens[i].li >= li0 && tokens[i].li < li1) out.push(tokens[i].v);
  return out;
}

function hasAmt_(vals, target) {
  for (var i = 0; i < vals.length; i++)
    if (Math.abs(vals[i] - target) < 0.005) return true;
  return false;
}

function findLine_(lines, re, from) {
  for (var i = from || 0; i < lines.length; i++)
    if (re.test(String(lines[i]))) return i;
  return -1;
}

/* SALES SUMMARY 區段（v3.21）：回傳 {gross, net, tax, tips, total}。
   Net 用 Gross＋Discount（負值）方程式認定，避免抓到頻道區段的
   Net Sales；Tax／Tips／Total 用 Net＋Tax＋Tips＝Total 三元組認定，
   Tips 身分以付款表驗算值（anchorTips）或 Tips 標籤行最後一個金額消歧，
   消不了歧就留 null 不猜。 */
function snappySummary_(lines, tokens, li0, li1, anchorTips) {
  var vals = tokensIn_(tokens, li0, li1);
  var out = { gross: null, net: null, tax: null, tips: null, total: null };
  var gLi = findLine_(lines, /gross\s*sales/i, li0);
  if (gLi < 0) return out;
  for (var i = 0; i < tokens.length; i++) {
    if (tokens[i].li >= gLi && tokens[i].li <= gLi + 3 && tokens[i].li < li1) {
      out.gross = tokens[i].v; break;
    }
  }
  if (out.gross === null) return out;
  var net = null;
  for (var a = 0; a < vals.length; a++) {
    if (vals[a] >= 0) continue;
    var cand = Math.round((out.gross + vals[a]) * 100) / 100;
    if (hasAmt_(vals, cand)) { net = cand; break; }
  }
  if (net === null) {
    var nLi = findLine_(lines, /net\s*sales/i, li0);
    if (nLi >= 0) {
      var best = null;
      for (var j = 0; j < tokens.length; j++) {
        if (tokens[j].li > nLi && tokens[j].li <= nLi + 4 && tokens[j].li < li1) {
          if (best === null || tokens[j].v > best) best = tokens[j].v;
        }
      }
      net = best;
    }
  }
  if (net === null) return out;
  out.net = net;
  var sols = [];
  for (var x = 0; x < vals.length; x++) {
    if (vals[x] < 0 || vals[x] >= net) continue;
    for (var y = x + 1; y < vals.length; y++) {
      if (vals[y] < 0 || vals[y] >= net) continue;
      var tot = Math.round((net + vals[x] + vals[y]) * 100) / 100;
      if (hasAmt_(vals, tot)) sols.push({ a: vals[x], b: vals[y], total: tot });
    }
  }
  var pick = null;
  function matchTip(tv) {
    if (tv === null || tv === undefined) return null;
    for (var s = 0; s < sols.length; s++) {
      if (Math.abs(sols[s].a - tv) < 0.005) return { tax: sols[s].b, tips: sols[s].a, total: sols[s].total };
      if (Math.abs(sols[s].b - tv) < 0.005) return { tax: sols[s].a, tips: sols[s].b, total: sols[s].total };
    }
    return null;
  }
  pick = matchTip(anchorTips);
  if (!pick) {
    var tLi = findLine_(lines, /^tips\b/i, li0);
    if (tLi >= 0 && tLi < li1) {
      var lineToks = tokensIn_(tokens, tLi, tLi + 1);
      if (lineToks.length) pick = matchTip(lineToks[lineToks.length - 1]);
    }
  }
  if (pick) { out.tax = pick.tax; out.tips = pick.tips; out.total = pick.total; }
  return out;
}

/* 付款表區段（v3.21）：標籤與金額被 OCR 拆成兩股交錯的流。作法：
   金額流依列序配對（CARD 對、卡別對、CASH 對），CARD 金額須等於
   在場卡別金額加總、CARD 小費須等於卡別小費加總才採用；開頭允許
   跳過 0–3 個雜訊 token 對齊（他區段金額竄入）。CASH 對的小費欄
   須為 0 才採用。偵測到 CKO 時 cash 不採用（CKO 列序未知）。 */
function snappyPayment_(lines, tokens, li0) {
  var end = findLine_(lines, /tips\s+for\s+store/i, li0);
  if (end < 0) end = lines.length;
  var vals = tokensIn_(tokens, li0, end);
  var out = { card: null, cardTips: null, cash: null, hasCKO: false };
  function hasLabel(re) {
    for (var j = li0; j < end; j++) if (re.test(String(lines[j]).toUpperCase())) return true;
    return false;
  }
  var brands = 0;
  if (hasLabel(/\bAMEX\b/)) brands++;
  if (hasLabel(/\bDEBIT\b/)) brands++;
  if (hasLabel(/MASTERCARD/)) brands++;
  if (hasLabel(/\bVISA\b/)) brands++;
  out.hasCKO = hasLabel(/\bCKO\b/) || hasLabel(/CENTRAL\s*KITCHEN/);
  if (!brands) return out;
  var need = 2 + brands * 2 + 2;
  for (var off = 0; off <= 3; off++) {
    if (vals.length - off < need) break;
    var cardAmt = vals[off], cardTip = vals[off + 1];
    var sumA = 0, sumT = 0;
    for (var b = 0; b < brands; b++) {
      sumA += vals[off + 2 + b * 2];
      sumT += vals[off + 3 + b * 2];
    }
    if (Math.abs(Math.round(sumA * 100) / 100 - cardAmt) >= 0.005) continue;
    if (Math.abs(Math.round(sumT * 100) / 100 - cardTip) >= 0.005) continue;
    out.card = cardAmt;
    out.cardTips = cardTip;
    var cashAmt = vals[off + 2 + brands * 2];
    var cashTip = vals[off + 3 + brands * 2];
    if (Math.abs(cashTip) < 0.005 && !out.hasCKO) out.cash = cashAmt;
    break;
  }
  return out;
}

/* Order Type 區段（v3.21）：找 Net＋Tax＝Total 的三元組，各組 Net
   合計須等於 Net Sales，外帶＝Net−最大組（內用恒為最大宗）。
   只有一組且該組過半時也採用（區段金額被拆散時）。 */
function snappyTakeout_(tokens, li0, li1, net) {
  var vals = tokensIn_(tokens, li0, li1);
  var triples = [];
  var i = 0;
  while (i + 2 < vals.length) {
    if (vals[i] > 0 && vals[i] < net &&
        Math.abs(vals[i] + vals[i + 1] - vals[i + 2]) < 0.005) {
      triples.push(vals[i]); i += 3;
    } else i++;
  }
  if (!triples.length) return null;
  var sum = 0, mx = 0;
  for (var j = 0; j < triples.length; j++) {
    sum += triples[j];
    if (triples[j] > mx) mx = triples[j];
  }
  sum = Math.round(sum * 100) / 100;
  if (Math.abs(sum - net) < 0.005) return Math.round((net - mx) * 100) / 100;
  if (triples.length === 1 && mx > net / 2) return Math.round((net - mx) * 100) / 100;
  /* 一組的三元組被拆散、只剩 Net 金額在區段內時：殘額須以 token 存在
     且小於內用，才認定分解完整（11/26 背景含螢幕版靠此成立） */
  var resid = Math.round((net - sum) * 100) / 100;
  if (resid > 0 && resid < mx && hasAmt_(vals, resid))
    return Math.round((net - mx) * 100) / 100;
  return null;
}

/* Snappy 版面總成（v3.21）：偵測到 Order Channel 區段時由
   parseZReport_ 分派來這裡。各欄皆經驗算才帶入，驗不過就留空
   （前端手動輸入），不猜。CKO 存在時 takeout 不帶入（真外帶須
   先扣 CKO、而 CKO 金額尚未校準），cashSales 亦不帶入。 */
function parseSnappy_(lines) {
  var f = {};
  var tokens = moneyTokens_(lines);
  var liChannel = findLine_(lines, /order\s*channe/i, 0);
  var liType = findLine_(lines, /order\s*type/i, 0);
  var searchFrom = liType >= 0 ? liType : (liChannel >= 0 ? liChannel : 0);
  var liPay = findLine_(lines, /^\s*TITLE\s*$/i, searchFrom);
  if (liPay < 0) liPay = findLine_(lines, /\bAMOUNT\b.*\bTIPS\b/i, searchFrom);
  var pay = { card: null, cardTips: null, cash: null, hasCKO: false };
  if (liPay >= 0) pay = snappyPayment_(lines, tokens, liPay);
  var sumEnd = liChannel >= 0 ? liChannel : lines.length;
  var sm = snappySummary_(lines, tokens, 0, sumEnd, pay.cardTips);
  if (sm.net !== null) f.netSales = sm.net;
  if (pay.card !== null) f.cardSales = pay.card;
  if (pay.cardTips !== null) f.cardTips = pay.cardTips;
  else if (sm.tips !== null) f.cardTips = sm.tips;
  if (pay.cash !== null) f.cashSales = pay.cash;
  if (sm.net !== null) {
    var t0 = liType, t1 = liPay >= 0 ? liPay : lines.length;
    if (t0 < 0) {
      var dLi = findLine_(lines, /dine[ _]?in/i, liChannel >= 0 ? liChannel : 0);
      if (dLi >= 0 && (liPay < 0 || dLi < liPay)) t0 = dLi;
    }
    if (t0 >= 0 && t1 > t0 && !pay.hasCKO) {
      var tk = snappyTakeout_(tokens, t0, t1, sm.net);
      if (tk !== null) f.takeout = tk;
    }
  }
  return f;
}

function parseZReport_(text, store) {
  var lines = String(text || "").split(/\r?\n/);
  /* v3.21：Snappy 版面（有 Order Channel 區段）走專屬解析 */
  if (/order\s*channe/i.test(text)) return parseSnappy_(lines);
  var f = {};
  var net = findAmt_(lines, [/net\s*sales/i, /淨銷售/, /net\s*amount/i]);
  if (net !== null) f.netSales = net;
  var pd = paymentDetails_(lines);
  var cash = (pd && pd.cash !== null) ? pd.cash
    : findAmt_(lines, [/^\s*cash\s*[:.]?\s/i, /現金銷售/, /cash\s*sales/i]);
  if (cash !== null) f.cashSales = cash;
  var card = cardBreakdownTotal_(lines);
  if (card === null) card = findAmt_(lines, [/credit\s*card/i, /card\s*sales/i, /刷卡/, /credit/i]);
  if (card !== null) f.cardSales = card;
  /* v3.20：cash 前面須是行首或空白，避免命中「Non-cash tips」的子字串 */
  var ct = findAmt_(lines, [/(^|\s)cash\s*tips?/i, /現金小費/]);
  if (ct !== null) f.cashTips = ct;
  var kt = serverTipoutCardTips_(lines);
  if (kt === null) kt = findAmt_(lines, [/card\s*tips?/i, /credit\s*tips?/i, /刷卡小費/]);
  if (kt !== null) f.cardTips = kt;
  if (ct === null && kt === null) {
    var tt = findAmt_(lines, [/total\s*tips?/i, /tips?\s*total/i, /小費總/]);
    if (tt !== null) f.totalTips = tt;
  }
  /* v3.20：takeout＝外送平台合計。PAYMENT DETAILS 的 Other 已由區段加總
     驗算把關；OTHER PAYMENTS BREAKDOWN 區段也在時交叉確認，兩者不一致
     就都不採用（不猜），退回原標籤邏輯 */
  var opTotal = otherPaymentsTotal_(lines);
  var tk = null;
  if (pd && pd.other !== null && opTotal !== null) {
    if (Math.abs(pd.other - opTotal) < 0.005) tk = pd.other;
  } else if (pd && pd.other !== null) {
    tk = pd.other;
  } else if (opTotal !== null) {
    tk = opTotal;
  }
  if (tk === null) tk = findAmt_(lines, [/take\s?out/i, /to\s?go/i, /外帶/]);
  if (store === "二店") {
    var ck = findAmt_(lines, [/CKO/i, /central\s*kitchen/i, /中央廚房/]);
    if (ck !== null) {
      f.ckSales = ck;
      /* CKO 含在 Z Report 的 Takeout 總額內：帶入的外帶先扣掉 CKO 才是真外帶，
         否則 dineIn（net − takeout − ck）會把 CKO 扣兩次 */
      if (tk !== null && tk >= ck) tk = Math.round((tk - ck) * 100) / 100;
    }
  }
  if (tk !== null) f.takeout = tk;
  return f;
}

function handleZScan_(rec, idn) {
  var store = (idn.kind === "manager") ? idn.store : (rec.store || "一店");
  var date = String(rec.date || "");
  if (!rec.image) return { ok: false, error: "no_image" };
  var bytes;
  try { bytes = Utilities.base64Decode(rec.image); }
  catch (err) { return { ok: false, error: "bad_image" }; }
  var ts = Utilities.formatDate(new Date(), "America/Toronto", "HHmmss");
  var name = store + "_" + date + "_" + ts + ".jpg";
  var folder = zFolder_();
  var blob = Utilities.newBlob(bytes, rec.mime || "image/jpeg", name);
  var file = folder.createFile(blob);
  var out = { ok: true, photo: name, fields: {}, ocr: false };
  try {
    if (typeof Drive === "undefined") throw new Error("drive_service_off");
    var res = { title: name.replace(/\.jpg$/i, "") + " (OCR)", mimeType: blob.getContentType(), parents: [{ id: folder.getId() }] };
    var docFile = Drive.Files.insert(res, blob, { ocr: true, ocrLanguage: "en", convert: true });
    var text = DocumentApp.openById(docFile.id).getBody().getText();
    folder.createFile(Utilities.newBlob(text, "text/plain", name.replace(/\.jpg$/i, "") + ".txt"));
    Drive.Files.remove(docFile.id);
    out.ocr = true;
    out.fields = parseZReport_(text, store);
  } catch (err) {
    out.ocrError = String(err && err.message || err);
  }
  return out;
}


/* ---------- 零用金 petty cash（v3.23） ---------- */
function readPetty_() {
  var sh = getSheet_(PETTY_SHEET, PETTY_HEADERS);
  var last = sh.getLastRow();
  var out = [];
  if (last > 1) {
    var values = sh.getRange(2, 1, last - 1, PETTY_HEADERS.length).getValues();
    values.forEach(function(r) {
      var d = r[1];
      var ds = (d instanceof Date) ? Utilities.formatDate(d, "America/Toronto", "yyyy-MM-dd") : String(d);
      out.push({ store: String(r[0]), date: ds, kind: String(r[2]),
                 amount: parseFloat(r[3]) || 0, note: String(r[4] || ""),
                 by: String(r[5] || ""), time: String(r[6] || "") });
    });
  }
  return out;
}
function pettyBalance_(store) {
  var entries = readPetty_();
  var found = false, bal = 0;
  entries.forEach(function(en) {
    if (en.store !== store) return;
    found = true;
    bal += (en.kind === "收入" ? en.amount : -en.amount);
  });
  return found ? Math.round(bal * 100) / 100 : null;
}
function pettyPayload_(onlyStore) {
  var entries = readPetty_();
  var balances = {};
  entries.forEach(function(en) {
    if (balances[en.store] === undefined) balances[en.store] = 0;
    balances[en.store] = Math.round((balances[en.store] + (en.kind === "收入" ? en.amount : -en.amount)) * 100) / 100;
  });
  if (onlyStore) {
    var b2 = {};
    if (balances[onlyStore] !== undefined) b2[onlyStore] = balances[onlyStore];
    return { balances: b2, entries: entries.filter(function(en) { return en.store === onlyStore; }) };
  }
  return { balances: balances, entries: entries };
}
function handlePettyAdd_(rec) {
  var kind = String(rec.kind || "");
  if (kind !== "收入" && kind !== "支出") return { ok: false, error: "bad_kind" };
  var amt = Math.round((parseFloat(rec.amount) || 0) * 100) / 100;
  if (!(amt > 0)) return { ok: false, error: "bad_amount" };
  var date = String(rec.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    date = Utilities.formatDate(new Date(), "America/Toronto", "yyyy-MM-dd");
  }
  var store = String(rec.store || "");
  if (!store) return { ok: false, error: "no_store" };
  var prev = pettyBalance_(store);
  var sh = getSheet_(PETTY_SHEET, PETTY_HEADERS);
  var now = Utilities.formatDate(new Date(), "America/Toronto", "yyyy-MM-dd HH:mm:ss");
  var row = [store, date, kind, amt, String(rec.note || ""), String(rec.by || ""), now];
  writeRow_(sh, sh.getLastRow() + 1, row, PETTY_TEXT_COLS);
  var bal = pettyBalance_(store);
  var low = bal !== null && bal < PETTY_LOW;
  var crossed = low && (prev === null || prev >= PETTY_LOW);
  if (crossed && store !== "SELFTEST") {
    try {
      MailApp.sendEmail(PETTY_ALERT_EMAIL,
        "⚠️ " + store + " petty cash 餘額低於 $100（$" + bal.toFixed(2) + "）",
        store + " 的 petty cash 餘額已降到 $" + bal.toFixed(2) + "，低於 $100。\n" +
        "觸發的一筆：" + date + " " + kind + " $" + amt.toFixed(2) +
        (rec.note ? "（" + String(rec.note) + "）" : "") + " — " + (rec.by || "") + "\n\n" +
        "補錢後請在店長後台的 petty cash 記一筆「收入」，餘額會自動更新。");
    } catch (err) {}
  }
  return { ok: true, balance: bal, low: low };
}
function pettySelfTest() {
  var r1 = handlePettyAdd_({ store: "SELFTEST", kind: "收入", amount: 150, note: "selftest", by: "selftest", date: "2026-01-01" });
  Logger.log("petty add in 150: " + JSON.stringify(r1));
  var r2 = handlePettyAdd_({ store: "SELFTEST", kind: "支出", amount: 60.25, note: "selftest", by: "selftest", date: "2026-01-01" });
  Logger.log("petty add out 60.25: " + JSON.stringify(r2));
  var bal = pettyBalance_("SELFTEST");
  Logger.log("petty balance (expect 89.75): " + bal);
  var bad = handlePettyAdd_({ store: "SELFTEST", kind: "支出", amount: -5, note: "", by: "selftest", date: "2026-01-01" });
  Logger.log("petty bad_amount rejected: " + JSON.stringify(bad));
  var badk = handlePettyAdd_({ store: "SELFTEST", kind: "其他", amount: 5, note: "", by: "selftest", date: "2026-01-01" });
  Logger.log("petty bad_kind rejected: " + JSON.stringify(badk));
  var sh = getSheet_(PETTY_SHEET, PETTY_HEADERS);
  for (var i = sh.getLastRow(); i >= 2; i--) {
    if (String(sh.getRange(i, 1).getValue()) === "SELFTEST") sh.deleteRow(i);
  }
  var pass = r1.ok && r2.ok && Math.abs(bal - 89.75) < 0.001 && !bad.ok && !badk.ok;
  Logger.log(pass ? "pettySelfTest: PASS" : "pettySelfTest: FAIL");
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
    payload.tipsweight = readWeight_();
    payload.tipsdiff = readDiff_();
    payload.petty = pettyPayload_();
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
    payload.tipsweight = filterStore_(readWeight_(), idn.store);
    payload.tipsdiff = filterStore_(readDiff_(), idn.store);
    payload.petty = pettyPayload_(idn.store);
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
