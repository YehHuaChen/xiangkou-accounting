/**
 * ============================================
 * LINE 記帳機器人(巷口麵店版)v2 — 單一帳本 + LIFF 記帳表單
 * 架構:LINE Messaging API + Google Apps Script + Google Sheets
 * ============================================
 *
 * 這一版改成「單一帳本」:不用再選公司/私人,記帳時選的「分類」本身
 * 就已經決定了這筆屬於損益表的哪個區塊(營收/銷售成本/營業支出/房屋/生活支出),
 * 不需要再多問一次帳本。
 *
 * 記帳方式改成表單為主:
 *   在 LINE 對話裡打「記帳」→ 機器人回一個連結,點開是手機表單
 *   (帳本不用選、日期用日曆、金額用數字鍵盤、分類跟代墊人用下拉選單)
 *
 * 其他還是用文字指令(不用表單):
 *   分類            → 列出目前所有可用的分類清單(依區塊分組)
 *   本月 / 統計      → 查詢本月統計
 *   刪除            → 刪除「自己」最後一筆記錄
 *   代墊 / 未還款    → 列出目前所有還沒標記「已還」的代墊金額(依帳戶欄位裡的人名分組)
 *   已還 小王        → 把「小王」目前所有未還的代墊記錄,一次標記成已還
 *   同步損益表 / 同步 → 把「這個月」的加總數字寫進損益表 Google Sheet
 *   記帳            → 回覆記帳表單的連結
 *   說明 / help     → 顯示使用說明
 *
 * 分類規則:
 *   - 分類名稱會依照 CATEGORY_MAP 對應到損益表裡的區塊(營收/銷售成本/營業支出/房屋/生活支出)
 *   - 「房屋」區塊比較特殊:租金是收入,三筆房貸是支出,而且損益表裡房貸是存成「負數」,
 *     所以同步時房貸類別會自動轉成負值寫入,租金維持正值(見 CATEGORY_OVERRIDES)
 *   - 「帳戶」欄位是用來記錄「這筆是誰代墊付款的」,不是銀行帳戶或付款方式;
 *     搭配「代墊」「已還」指令方便對帳、公司之後好還款給對方
 *   - 寫入前會自動檢查「同一天+同分類+同金額+同代墊人」是否跟已存在的記錄重複,
 *     重複的話還是會照常記錄,但回覆會多一段提醒,方便發現手滑重複記帳
 *
 * 事前準備(請見「設定說明.md」):
 *   1. 建立一個 Google Sheet 當作「記帳本」,把 ID 填入指令碼屬性 SPREADSHEET_ID
 *   2. 把損益表 xlsx 另存/轉成 Google Sheets,把 ID 填入指令碼屬性 PNL_SPREADSHEET_ID
 *   3. 到 LINE Developers 建立 Messaging API channel,取得 Channel Access Token,
 *      填入指令碼屬性 CHANNEL_ACCESS_TOKEN
 *   4. 部署 → 新增部署作業 → 網頁應用程式,把網址設成 LINE 的 Webhook URL(doPost 用)
 *   5. 建立一個 LIFF App(見設定說明.md),把 LIFF ID 填入指令碼屬性 LIFF_ID
 *      (doGet 回傳的記帳表單,就是靠這個網址在 LINE 裡打開)
 *   6.(選用)在 Apps Script 編輯器手動執行一次 createMonthlySyncTrigger_(),
 *      即可每月自動同步一次損益表,不用每次手動打「同步損益表」
 */

// ------------------------------------------------
// 設定區:記帳本分頁名稱
// ------------------------------------------------

const RECORD_SHEET_NAME = '記帳本';

// ------------------------------------------------
// 設定區:分類對照表(對應損益表裡的區塊)
// ------------------------------------------------
//
// 結構:CATEGORY_MAP[區塊] = [分類項目...]
// 「區塊」名稱要跟損益表 Google Sheet 裡的分頁名稱一致,同步時才找得到對應分頁。
// 分類名稱在不同區塊之間可以重複(例如「天然氣」同時在營業支出跟生活支出),
// 因為記帳表單選分類時,一定是連著「區塊」一起選的,不會混淆。

const CATEGORY_MAP = {
  '營收 (銷售額)': ['現金', '吳柏毅', 'LINE PAY', '其他支付'],
  '銷售成本': [
    '水餃', '中泰', '餛飩', '禾家歡', '杰帆', '菜市場', '麵',
    '十甲旺內臟', '靜宜豬肉', '蛋', '豬耳朵', '百豐',
    '米食家', '彰化', '頭張素料', '新東', '九大', '宥杏', '萬成'
  ],
  '營業支出': [
    '薪水', '租金', '水費', '天然氣', '電費', '電話網路', 'POS',
    '營業雜支', '吳伯毅抽成', 'line抽成', '健保', '設備', '裝潢'
  ],
  '房屋': ['116租金', '118租金', '118房貸', '116房貸', '潭子房貸'],
  '生活支出': [
    '好市多', '飲食', '汽車', '機車', '生活雜支', '旅遊', '貓',
    '天然氣', '串流平台'
  ]
};

// 每個「區塊」預設的收支性質(大部分區塊裡的分類性質一致,例外的寫在 CATEGORY_OVERRIDES)
const SECTION_TYPE = {
  '營收 (銷售額)': '收入',
  '銷售成本': '支出',
  '營業支出': '支出',
  '房屋': '收入', // 預設收入,但「房貸」類別會被下面的 CATEGORY_OVERRIDES 覆蓋成支出
  '生活支出': '支出'
};

// 個別分類的例外規則:
//   type    → 強制覆蓋這個分類的收入/支出性質(不用預設的 SECTION_TYPE)
//   pnlSign → 同步寫回損益表時要乘上的正負號(損益表裡這個分類的儲存格本來就是存負數的話設 -1)
const CATEGORY_OVERRIDES = {
  '118房貸': { type: '支出', pnlSign: -1 },
  '116房貸': { type: '支出', pnlSign: -1 },
  '潭子房貸': { type: '支出', pnlSign: -1 }
};

// 記帳表單裡「帳戶(代墊人)」下拉選單的常用選項。
// 請改成你們實際常用的名字,表單裡最後一定會多一個「其他」讓人手動輸入不在清單裡的名字。
const ACCOUNT_OPTIONS = [
  '公司', '羅-Cube', '羅-好市多', '羅-戶頭/現金',
  '小花-戶頭/現金', '小花-富邦', '小花-玉山', '小花-黑狗'
];

// ------------------------------------------------
// 工具函式:取得設定值 / 記帳本分頁
// ------------------------------------------------

function getProp_(key) {
  const value = PropertiesService.getScriptProperties().getProperty(key);
  if (!value) {
    throw new Error('缺少指令碼屬性設定:' + key + '(請至專案設定 → 指令碼屬性新增)');
  }
  return value;
}

// 同一次執行內重複使用同一個工作表物件，避免重複 openById (每次約 0.3~1 秒)
let _recordSheetCache_ = null;

function getRecordSheet_() {
  if (_recordSheetCache_) return _recordSheetCache_;
  const ss = SpreadsheetApp.openById(getProp_('SPREADSHEET_ID'));
  let sheet = ss.getSheetByName(RECORD_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(RECORD_SHEET_NAME);
    sheet.appendRow(['時間', '使用者ID', '使用者名稱', '類型', '區塊', '分類', '帳戶', '金額', '備註', '已還款']);
    sheet.setFrozenRows(1);
  }
  _recordSheetCache_ = sheet;
  return sheet;
}

// ------------------------------------------------
// 永久編號 (第 11 欄 K 欄「編號」)
// 列號會因刪除而位移，編號永遠不變；刪除/修改一律優先用編號定位
// ------------------------------------------------

const UID_COL = 11;

function newUid_() {
  return 'E' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// 確保表頭有「編號」且每一列都有編號；缺的會一次批次補上 (舊資料第一次讀取時自動補齊)
function ensureUids_(sheet, data) {
  const needHeader = !data[0] || String(data[0][UID_COL - 1] || '') !== '編號';
  let missing = needHeader;
  for (let r = 1; r < data.length && !missing; r++) {
    if (!data[r][UID_COL - 1]) missing = true;
  }
  if (!missing) return data;

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    // 取得鎖之後重新讀取，避免兩個請求同時補編號互相覆蓋
    const fresh = sheet.getDataRange().getValues();
    if (String((fresh[0] || [])[UID_COL - 1] || '') !== '編號') {
      sheet.getRange(1, UID_COL).setValue('編號');
    }
    if (fresh.length > 1) {
      let changed = false;
      const col = [];
      for (let r = 1; r < fresh.length; r++) {
        let v = fresh[r][UID_COL - 1];
        if (!v) { v = newUid_(); changed = true; }
        col.push([v]);
      }
      if (changed) sheet.getRange(2, UID_COL, col.length, 1).setValues(col);
      for (let r = 1; r < fresh.length; r++) {
        while (fresh[r].length < UID_COL) fresh[r].push('');
        fresh[r][UID_COL - 1] = col[r - 1][0];
      }
    }
    if (fresh[0]) {
      while (fresh[0].length < UID_COL) fresh[0].push('');
      fresh[0][UID_COL - 1] = '編號';
    }
    return fresh;
  } finally {
    lock.releaseLock();
  }
}

// 用編號找列號 (找不到回傳 -1)
function findRowByUid_(data, uid) {
  if (!uid) return -1;
  for (let r = data.length - 1; r >= 1; r--) {
    if (String(data[r][UID_COL - 1] || '') === uid) return r + 1;
  }
  return -1;
}

// ------------------------------------------------
// 每月自動備份 (備份到雲端硬碟「巷口記帳備份」資料夾，保留最近 12 個月)
// 第一次請在 Apps Script 編輯器手動執行 setupMonthlyBackup 一次 (會要求授權雲端硬碟)
// ------------------------------------------------

const BACKUP_FOLDER_NAME = '巷口記帳備份';
const BACKUP_KEEP_MONTHS = 12;

function setupMonthlyBackup() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'runMonthlyBackup') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('runMonthlyBackup').timeBased().onMonthDay(1).atHour(3).create();
  const msg = runMonthlyBackup(); // 立即先備份一次，確認可以正常運作
  Logger.log('✅ 已設定每月 1 號凌晨 3 點自動備份。' + msg);
  return msg;
}

function runMonthlyBackup() {
  const folders = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(BACKUP_FOLDER_NAME);
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');

  const targets = [['記帳本', 'SPREADSHEET_ID'], ['損益表', 'PNL_SPREADSHEET_ID']];
  const done = [];
  targets.forEach(function (t) {
    const id = PropertiesService.getScriptProperties().getProperty(t[1]);
    if (!id) return;
    DriveApp.getFileById(id).makeCopy('備份_' + t[0] + '_' + stamp, folder);
    done.push(t[0]);
  });

  // 只保留最近 N 個月 (每種各 N 份)，較舊的移到垃圾桶
  const files = [];
  const it = folder.getFiles();
  while (it.hasNext()) files.push(it.next());
  files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  const keepCount = BACKUP_KEEP_MONTHS * targets.length;
  files.slice(keepCount).forEach(function (f) { f.setTrashed(true); });

  return ' 本次備份：' + done.join('、') + '（' + stamp + '）';
}

// ------------------------------------------------
// 入口一:接收 LINE Webhook(文字指令)
// ------------------------------------------------

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);

    // 處理來自 GitHub Pages 介面的 API 請求
    if (body.action) {
      return handleApiPost_(body);
    }

    // 處理 LINE Webhook 訊息
    const events = body.events || [];
    events.forEach(function (event) {
      if (event.type === 'message' && event.message.type === 'text') {
        handleTextMessage_(event);
      }
    });

    return ContentService.createTextOutput(JSON.stringify({ status: 'ok' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    Logger.log('doPost error: ' + err);
    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

// ------------------------------------------------
// 入口二:提供記帳表單網頁與 REST API
// ------------------------------------------------

function doGet(e) {
  // 如果帶有 action 參數，回傳 JSON API 資料給 GitHub Pages 前端
  if (e && e.parameter && e.parameter.action) {
    return handleApiGet_(e.parameter);
  }

  // 預設直接自動轉跳至 GitHub Pages 全新記帳網頁
  const redirectHtml = '<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0;url=https://yehhuachen.github.io/xiangkou-accounting/"></head><body><p>正在前往巷口麵店記帳… <a href="https://yehhuachen.github.io/xiangkou-accounting/">點此前往</a></p></body></html>';
  return HtmlService.createHtmlOutput(redirectHtml)
    .setTitle('巷口麵店記帳')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// 處理 GET API (查帳、未還款)
function handleApiGet_(params) {
  const action = params.action;

  if (action === 'getEntries') {
    const year = Number(params.year);
    const month = Number(params.month);
    const unreimbursedOnly = String(params.unreimbursedOnly || '') === '1';
    const sheet = getRecordSheet_();
    const data = ensureUids_(sheet, sheet.getDataRange().getValues());
    const entries = [];

    for (let r = 1; r < data.length; r++) {
      const row = data[r];
      const timestamp = row[0];
      if (!(timestamp instanceof Date)) continue;

      if (unreimbursedOnly) {
        const acc = String(row[6] || '').trim();
        const reimb = String(row[9] || '').trim();
        if (!acc || acc === '現金' || acc === '公司' || reimb) continue;
      }

      const rowYear = timestamp.getFullYear();
      const rowMonth = timestamp.getMonth() + 1;

      if (year && month && (rowYear !== year || rowMonth !== month)) {
        continue;
      }

      const rowDay = timestamp.getDate();
      const dateStr = rowYear + '-' + (rowMonth < 10 ? '0' + rowMonth : rowMonth) + '-' + (rowDay < 10 ? '0' + rowDay : rowDay);
      entries.push({
        id: 'row_' + (r + 1),
        rowId: r + 1,
        uid: String(row[UID_COL - 1] || ''),
        date: dateStr,
        userId: String(row[1] || ''),
        displayName: String(row[2] || ''),
        type: String(row[3] || '支出'),
        section: String(row[4] || ''),
        category: String(row[5] || ''),
        account: String(row[6] || '現金'),
        amount: Number(row[7]) || 0,
        note: String(row[8] || ''),
        reimbursed: String(row[9] || '')
      });
    }

    entries.reverse(); // 最新在最前面

    return ContentService.createTextOutput(JSON.stringify({
      success: true,
      entries: entries
    })).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === 'getUnreimbursed') {
    const sheet = getRecordSheet_();
    const data = sheet.getDataRange().getValues();
    const totals = {};

    for (let r = 1; r < data.length; r++) {
      const type = String(data[r][3] || '支出').trim();
      const account = String(data[r][6] || '').trim();
      const amount = Number(data[r][7]) || 0;
      const reimbursed = String(data[r][9] || '').trim();

      if (!account || account === '現金' || account === '公司' || reimbursed) continue;

      if (!totals[account]) {
        totals[account] = { expense: 0, income: 0, net: 0, count: 0 };
      }
      totals[account].count += 1;
      if (type === '收入') {
        totals[account].income += amount;
      } else {
        totals[account].expense += amount;
      }
      totals[account].net = totals[account].expense - totals[account].income;
    }

    return ContentService.createTextOutput(JSON.stringify({
      success: true,
      unreimbursed: totals
    })).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === 'addEntryGet') {
    try {
      const payload = JSON.parse(params.payload);
      const res = submitEntryFromForm(payload);
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ success: false, message: String(err) }))
        .setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === 'deleteEntryGet' || action === 'deleteEntry') {
    try {
      const payload = params.payload ? JSON.parse(params.payload) : params;
      const res = deleteEntryRecord_(payload);
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ success: false, message: String(err) }))
        .setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === 'updateEntryGet') {
    try {
      const res = updateEntryRecord_(JSON.parse(params.payload));
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ success: false, message: String(err) }))
        .setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === 'syncPnL') {
    const year = Number(params.year);
    const month = Number(params.month);
    const resText = syncPnLForMonth_(year, month);
    return ContentService.createTextOutput(JSON.stringify({ success: true, message: resText }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  return ContentService.createTextOutput(JSON.stringify({ success: false, message: 'Unknown action' }))
    .setMimeType(ContentService.MimeType.JSON);
}

// 處理 POST API (新增、刪除、結清)
function handleApiPost_(body) {
  const action = body.action;

  if (action === 'addEntry') {
    const res = submitEntryFromForm(body.payload);
    return ContentService.createTextOutput(JSON.stringify(res))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (action === 'deleteEntry') {
    const res = deleteEntryRecord_(body.payload || body);
    return ContentService.createTextOutput(JSON.stringify(res))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (action === 'markReimbursed') {
    const resText = markReimbursed_(body.personName);
    return ContentService.createTextOutput(JSON.stringify({ success: true, message: resText }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (action === 'markItemsReimbursed') {
    const res = markItemsReimbursed_(body.items);
    return ContentService.createTextOutput(JSON.stringify(res))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (action === 'syncPnL') {
    const year = Number(body.year);
    const month = Number(body.month);
    const resText = syncPnLForMonth_(year, month);
    return ContentService.createTextOutput(JSON.stringify({ success: true, message: resText }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  return ContentService.createTextOutput(JSON.stringify({ success: false, message: 'Unknown post action' }))
    .setMimeType(ContentService.MimeType.JSON);
}

// 給 RecordForm.html 用的設定資料(分類清單、帳戶選項、LIFF ID)
function getFormConfig_() {
  let liffId = '';
  try {
    liffId = getProp_('LIFF_ID');
  } catch (err) {
    liffId = ''; // 還沒設定 LIFF_ID 時,表單會顯示提示,而不是直接噴錯
  }
  return {
    liffId: liffId,
    categories: CATEGORY_MAP,
    accounts: ACCOUNT_OPTIONS
  };
}

// ------------------------------------------------
// 主要邏輯:處理一則文字訊息
// ------------------------------------------------

function handleTextMessage_(event) {
  const replyToken = event.replyToken;
  const userId = event.source.userId;
  const text = event.message.text.trim();

  if (text === '說明' || text.toLowerCase() === 'help') {
    replyToLine_(replyToken, getHelpText_());
    return;
  }

  if (text === '記帳') {
    replyToLine_(replyToken, getRecordFormReplyText_());
    return;
  }

  if (text === '分類') {
    replyToLine_(replyToken, getCategoryListText_());
    return;
  }

  if (text.indexOf('同步') === 0) {
    const remain = text.replace(/^同步(損益表)?\s*/, '').trim();
    if (!remain) {
      const result = syncPnLThisMonth_();
      replyToLine_(replyToken, result);
      return;
    }

    const now = new Date();
    let targetYear = now.getFullYear();
    let targetMonth = now.getMonth() + 1;

    const ymMatch = remain.match(/(\d{4})[年\/\-.](\d{1,2})/);
    if (ymMatch) {
      targetYear = Number(ymMatch[1]);
      targetMonth = Number(ymMatch[2]);
    } else {
      const mMatch = remain.match(/(\d{1,2})月?/);
      if (mMatch) {
        targetMonth = Number(mMatch[1]);
      }
    }

    const result = syncPnLForMonth_(targetYear, targetMonth);
    replyToLine_(replyToken, result);
    return;
  }

  if (text === '本月' || text === '統計') {
    replyToLine_(replyToken, getMonthlySummary_());
    return;
  }

  if (text === '刪除') {
    const result = deleteLastEntry_(userId);
    replyToLine_(replyToken, result);
    return;
  }

  if (text === '代墊' || text === '未還款') {
    const result = getUnreimbursedText_();
    replyToLine_(replyToken, result);
    return;
  }

  if (text.indexOf('已還') === 0) {
    const personName = text.replace(/^已還\s*/, '').trim();
    if (!personName) {
      replyToLine_(replyToken, '請在「已還」後面加上人名,例如:已還 小王');
      return;
    }
    const result = markReimbursed_(personName);
    replyToLine_(replyToken, result);
    return;
  }

  if (text.indexOf('先還') === 0 || text.indexOf('還款') === 0) {
    const parts = text.replace(/^(先還|還款)\s*/, '').trim().split(/\s+/);
    const personName = parts[0];
    const amtStr = parts[1];
    const amt = parseFloat(amtStr);
    if (!personName || isNaN(amt) || amt <= 0) {
      replyToLine_(replyToken, '格式有誤，請輸入：先還 人名 金額\n例如：先還 羅 25000');
      return;
    }
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const dateStr = yyyy + '-' + mm + '-' + dd;

    writeEntry_(userId, 'LINE', {
      date: dateStr,
      type: '收入',
      section: '其他',
      category: '公司還款',
      account: personName,
      amount: amt,
      note: '公司先還款'
    });

    replyToLine_(replyToken, '✅ 已成功記錄先還款 ' + amt.toLocaleString() + ' 元給 ' + personName + '！\n（不會影響損益表，直接從代墊總額扣除）\n輸入「代墊」可查看最新算式與餘額。');
    return;
  }

  // 其他任何打不懂的文字,引導去用表單,而不是再嘗試解析成一筆記帳
  replyToLine_(replyToken,
    '想記帳的話,輸入「記帳」打開記帳表單 📝\n\n' +
    '其他可用指令,輸入「說明」查看');
}

function getRecordFormReplyText_() {
  return '📝 點這裡打開記帳與查帳本:\n👉 https://yehhuachen.github.io/xiangkou-accounting/';
}

// ------------------------------------------------
// 表單送出時呼叫的函式(由 RecordForm.html 的 google.script.run 呼叫)
// ------------------------------------------------
//
// payload 格式:
// {
//   date: 'YYYY-MM-DD',
//   isCustom: false,
//   section: '生活支出', category: '飲食',      // isCustom = false 時使用
//   customCategory: '', customType: '支出',      // isCustom = true 時使用
//   account: '小王', customAccount: '',          // account === '__other__' 時用 customAccount
//   amount: '350',
//   note: '晚餐',
//   userId: 'U...', displayName: '阿明'
// }

function submitEntryFromForm(payload) {
  if (!payload) {
    return { success: false, message: '資料有誤，請重新填寫。' };
  }

  // 0. 唯一性去重保護 (Idempotency Key)：防禦瀏覽器逾時自動重試 (GET Retry) 造成重複寫入試算表
  const cache = CacheService.getScriptCache();
  const idempotencyKey = payload.id ? ('entry_' + payload.id) : null;
  if (idempotencyKey) {
    const cachedResult = cache.get(idempotencyKey);
    if (cachedResult) {
      try {
        return JSON.parse(cachedResult);
      } catch (e) {}
    }
  }

  const amount = parseFloat(payload.amount);
  if (!payload.amount || isNaN(amount) || amount === 0) {
    return { success: false, message: '金額請輸入非 0 的數字。' };
  }

  if (!payload.date) {
    return { success: false, message: '請選擇日期。' };
  }
  const dateParts = payload.date.split('-').map(Number);
  const now = new Date();
  const entryDate = new Date(dateParts[0], dateParts[1] - 1, dateParts[2], now.getHours(), now.getMinutes(), now.getSeconds());
  if (isNaN(entryDate.getTime())) {
    return { success: false, message: '日期格式有問題,請重新選擇。' };
  }

  let section, category, type;
  if (payload.isCustom) {
    category = String(payload.customCategory || '').trim();
    if (!category) {
      return { success: false, message: '請輸入自訂分類的名稱。' };
    }
    if (category === '租金' || category === '116租金' || category === '118租金') {
      section = '房屋';
      type = '收入';
    } else {
      section = '其他';
      type = payload.customType === '收入' ? '收入' : '支出';
    }
  } else {
    section = payload.section;
    category = payload.category;
    if (!section || !category || !CATEGORY_MAP[section] || CATEGORY_MAP[section].indexOf(category) === -1) {
      return { success: false, message: '分類選項有誤,請重新選擇。' };
    }
    const override = CATEGORY_OVERRIDES[category];
    type = (override && override.type) || SECTION_TYPE[section];
  }

  let account = payload.account === '__other__'
    ? String(payload.customAccount || '').trim()
    : String(payload.account || '').trim();

  const note = String(payload.note || '').trim();

  const parsed = {
    date: entryDate,
    section: section,
    type: type,
    category: category,
    account: account,
    amount: amount,
    note: note
  };

  // 帳號/記帳人防呆：有 LINE 暱稱用 LINE 暱稱，否則以選取的帳戶（小花/羅/公司）為主
  const displayName = (payload.displayName && payload.displayName !== '未知使用者')
    ? String(payload.displayName).trim()
    : (account || '記帳人');
  const userId = payload.userId || ('web_' + (account || 'user'));

  const sheet = getRecordSheet_();
  const duplicateInfo = checkDuplicate_(sheet, parsed);
  const newRowNum = writeEntry_(userId, displayName, parsed);

  const dateLabel = Utilities.formatDate(entryDate, Session.getScriptTimeZone(), 'M/d');
  const sign = type === '收入' ? '+' : '-';

  const result = {
    success: true,
    rowId: newRowNum,
    uid: parsed.uid,
    dateLabel: dateLabel,
    section: section,
    category: category,
    account: account,
    amountLabel: (amount < 0 ? '' : sign) + amount,
    note: note
  };

  if (duplicateInfo) {
    result.duplicateWarning =
      duplicateInfo.userName + ' 已經記過一筆一模一樣的(' + dateLabel + ' ' + category + ' $' + amount +
      (account ? '，' + account : '') + '),如果是不小心重複記的,可以到 LINE 打「刪除」撤銷。';
  }

  if (idempotencyKey) {
    try {
      cache.put(idempotencyKey, JSON.stringify(result), 180);
    } catch (e) {}
  }

  return result;
}

// ------------------------------------------------
// 重複記帳偵測(寫入前檢查,避免手滑重複記兩次)
// ------------------------------------------------
//
// 判斷標準:同一天 + 同分類 + 同金額 + 同一個代墊人(帳戶欄位),四個都一樣才算重複。

function checkDuplicate_(sheet, parsed) {
  // 只檢查最近 300 筆（重複記帳幾乎都發生在剛記完），不再整張表 2000+ 列逐列格式化日期
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;
  const startRow = Math.max(2, lastRow - 299);
  const data = sheet.getRange(startRow, 1, lastRow - startRow + 1, 8).getValues();

  const d = parsed.date;
  const ty = d.getFullYear(), tm = d.getMonth(), td = d.getDate();
  const targetAccount = String(parsed.account || '').trim().toLowerCase();

  for (let i = 0; i < data.length; i++) {
    const rowDate = data[i][0];
    if (!(rowDate instanceof Date)) continue;
    if (Number(data[i][7]) !== parsed.amount) continue;
    if (rowDate.getFullYear() !== ty || rowDate.getMonth() !== tm || rowDate.getDate() !== td) continue;
    if (String(data[i][5] || '').trim() !== parsed.category) continue;
    if (String(data[i][6] || '').trim().toLowerCase() !== targetAccount) continue;
    return { userName: data[i][2], account: data[i][6] };
  }
  return null;
}

// ------------------------------------------------
// 寫入 Google Sheets(記帳本)
// ------------------------------------------------

function writeEntry_(userId, displayName, parsed) {
  const sheet = getRecordSheet_();
  if (!parsed.uid) parsed.uid = newUid_();
  sheet.appendRow([
    parsed.date,
    userId,
    displayName,
    parsed.type,
    parsed.section,
    parsed.category,
    parsed.account,
    parsed.amount,
    parsed.note,
    '', // 已還款,新記錄預設空白(未還)
    parsed.uid // 第 11 欄：永久編號
  ]);
  return sheet.getLastRow(); // getLastRow 本身會確保寫入完成，不需額外 flush
}

// ------------------------------------------------
// 刪除該使用者最後一筆記錄(依「記錄在表格裡的位置」判斷最新,不是記帳日期)
// ------------------------------------------------

function deleteLastEntry_(userId) {
  const sheet = getRecordSheet_();
  const data = sheet.getDataRange().getValues();

  for (let row = data.length - 1; row >= 1; row--) {
    if (data[row][1] === userId) {
      sheet.deleteRow(row + 1);
      SpreadsheetApp.flush();
      // 欄位順序:時間,使用者ID,使用者名稱,類型,區塊,分類,帳戶,金額,備註,已還款
      return '🗑️ 已刪除你最後一筆記錄(' + data[row][4] + '):\n' +
        data[row][5] + ' ' + data[row][6] + ' ' + data[row][7] + ' ' + (data[row][8] || '');
    }
  }
  return '沒有找到你的記錄可以刪除喔';
}

// ------------------------------------------------
// 刪除指定記帳紀錄 (支援 rowId 直接刪除 + 特徵防呆反向搜尋)
// ------------------------------------------------

function deleteEntryRecord_(payload) {
  if (!payload) {
    return { success: false, message: '缺少刪除資料' };
  }

  const sheet = getRecordSheet_();
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) {
    return { success: false, message: '記帳本目前無資料' };
  }

  const rowId = typeof payload === 'string' ? payload : (payload.rowId || payload.id);
  const targetCategory = payload.category ? String(payload.category).trim() : null;
  const targetAmount = (payload.amount !== undefined && payload.amount !== null && payload.amount !== '') ? Number(payload.amount) : null;
  const targetDate = payload.date ? String(payload.date).trim() : null;
  const targetAccount = payload.account ? String(payload.account).trim().toLowerCase() : null;

  // 策略 0: 有永久編號就只認編號 (最精準，絕不刪錯)；找不到代表已經被刪除過
  if (payload.uid) {
    const n = findRowByUid_(data, String(payload.uid));
    if (n === -1) {
      return { success: false, message: '找不到該筆紀錄（可能已被刪除）' };
    }
    sheet.deleteRow(n);
    return { success: true, message: '已成功刪除該筆紀錄', deletedRowNum: n };
  }

  // 策略 1: 如果有 rowId (例如 row_1925)，先確認該列特徵是否吻合
  if (rowId && typeof rowId === 'string' && rowId.indexOf('row_') === 0) {
    const rowNum = parseInt(rowId.replace('row_', ''), 10);
    if (rowNum >= 2 && rowNum <= data.length) {
      const rowData = data[rowNum - 1];
      let match = true;
      if (targetCategory && String(rowData[5] || '').trim() !== targetCategory) match = false;
      if (targetAmount !== null && Number(rowData[7]) !== targetAmount) match = false;
      if (targetAccount && String(rowData[6] || '').trim().toLowerCase() !== targetAccount) match = false;

      if (match) {
        sheet.deleteRow(rowNum);
        SpreadsheetApp.flush();
        return { success: true, message: '已成功刪除該筆紀錄', deletedRowNum: rowNum };
      }
    }
  }

  // 策略 2: 若 rowId 未命中或為 local_ID 或列號位移，從最新列往回搜尋特徵符合的紀錄
  if (targetCategory || targetAmount !== null || targetDate) {
    for (let r = data.length - 1; r >= 1; r--) {
      const row = data[r];
      const timestamp = row[0];
      const rowDateStr = (timestamp instanceof Date) 
        ? Utilities.formatDate(timestamp, Session.getScriptTimeZone(), 'yyyy-MM-dd') 
        : String(timestamp || '').slice(0, 10);

      const rowCategory = String(row[5] || '').trim();
      const rowAccount = String(row[6] || '').trim().toLowerCase();
      const rowAmount = Number(row[7]);

      let match = true;
      if (targetCategory && rowCategory !== targetCategory) match = false;
      if (targetAmount !== null && rowAmount !== targetAmount) match = false;
      if (targetDate && rowDateStr !== targetDate) match = false;
      if (targetAccount && rowAccount !== targetAccount) match = false;

      if (match) {
        sheet.deleteRow(r + 1);
        SpreadsheetApp.flush();
        return { success: true, message: '已依特徵匹配成功刪除', deletedRowNum: r + 1 };
      }
    }
  }

  // 策略 3: 保底直接刪除 row_XXX
  if (rowId && typeof rowId === 'string' && rowId.indexOf('row_') === 0) {
    const rowNum = parseInt(rowId.replace('row_', ''), 10);
    if (rowNum >= 2 && rowNum <= sheet.getLastRow()) {
      sheet.deleteRow(rowNum);
      SpreadsheetApp.flush();
      return { success: true, message: '已刪除指定列', deletedRowNum: rowNum };
    }
  }

  return { success: false, message: '找不到符合條件的紀錄' };
}

// ------------------------------------------------
// 修改指定記帳紀錄 (以列號定位，並用原始內容比對防止列號位移改錯列)
// payload: { rowId: 'row_123', original: {date,category,amount,account}, entry: {date,type,section,category,account,amount,note} }
// ------------------------------------------------

function updateEntryRecord_(payload) {
  if (!payload || !payload.entry || !payload.original) {
    return { success: false, message: '缺少修改資料' };
  }
  const e = payload.entry;
  const orig = payload.original;

  const amount = parseFloat(e.amount);
  if (isNaN(amount) || amount === 0) {
    return { success: false, message: '金額請輸入非 0 的數字。' };
  }
  if (!e.date || !e.category) {
    return { success: false, message: '日期與分類不可空白。' };
  }
  const dateParts = String(e.date).split('-').map(Number);
  if (dateParts.length !== 3 || dateParts.some(isNaN)) {
    return { success: false, message: '日期格式有問題。' };
  }

  const tz = Session.getScriptTimeZone();
  const sheet = getRecordSheet_();
  const data = sheet.getDataRange().getValues();

  function rowMatches(row) {
    const ts = row[0];
    const rowDateStr = (ts instanceof Date)
      ? Utilities.formatDate(ts, tz, 'yyyy-MM-dd')
      : String(ts || '').slice(0, 10);
    return rowDateStr === String(orig.date).trim() &&
           String(row[5] || '').trim() === String(orig.category || '').trim() &&
           String(row[6] || '').trim().toLowerCase() === String(orig.account || '').trim().toLowerCase() &&
           Number(row[7]) === Number(orig.amount);
  }

  let rowNum = -1;
  if (payload.uid) {
    // 有永久編號就只認編號
    rowNum = findRowByUid_(data, String(payload.uid));
    if (rowNum === -1) {
      return { success: false, message: '找不到要修改的紀錄(可能已被刪除)' };
    }
  }
  const rid = payload.rowId;
  if (rowNum === -1 && rid && typeof rid === 'string' && rid.indexOf('row_') === 0) {
    const n = parseInt(rid.replace('row_', ''), 10);
    if (n >= 2 && n <= data.length && rowMatches(data[n - 1])) {
      rowNum = n;
    }
  }
  if (rowNum === -1) {
    for (let r = data.length - 1; r >= 1; r--) {
      if (rowMatches(data[r])) {
        rowNum = r + 1;
        break;
      }
    }
  }
  if (rowNum === -1) {
    return { success: false, message: '找不到要修改的紀錄(可能已被刪除或內容已變動)' };
  }

  // 日期沒變就保留原本的時間，日期改了才用新日期
  const oldTs = data[rowNum - 1][0];
  const oldDateStr = (oldTs instanceof Date) ? Utilities.formatDate(oldTs, tz, 'yyyy-MM-dd') : '';
  let newTs;
  if (oldDateStr === String(e.date).trim() && oldTs instanceof Date) {
    newTs = oldTs;
  } else {
    const now = new Date();
    newTs = new Date(dateParts[0], dateParts[1] - 1, dateParts[2], now.getHours(), now.getMinutes(), now.getSeconds());
  }

  sheet.getRange(rowNum, 1).setValue(newTs);
  sheet.getRange(rowNum, 4, 1, 6).setValues([[
    e.type === '收入' ? '收入' : '支出',
    String(e.section || ''),
    String(e.category).trim(),
    String(e.account || '').trim(),
    amount,
    String(e.note || '').trim()
  ]]);
  SpreadsheetApp.flush();

  return { success: true, message: '已成功修改該筆紀錄', rowId: rowNum };
}

// ------------------------------------------------
// 本月統計(依人 + 分類)
// ------------------------------------------------

function getMonthlySummary_() {
  const sheet = getRecordSheet_();
  const data = sheet.getDataRange().getValues();

  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();

  // { 姓名: { 收入: total, 支出: total, categories: {分類: total} } }
  const summary = {};

  for (let row = 1; row < data.length; row++) {
    const [timestamp, userId, name, type, section, category, account, amount] = data[row];
    if (!(timestamp instanceof Date)) continue;
    if (timestamp.getFullYear() !== year || timestamp.getMonth() !== month) continue;

    if (!summary[name]) {
      summary[name] = { 收入: 0, 支出: 0, categories: {} };
    }
    summary[name][type] += amount;

    if (type === '支出') {
      summary[name].categories[category] = (summary[name].categories[category] || 0) + amount;
    }
  }

  const names = Object.keys(summary);
  if (names.length === 0) {
    return '本月還沒有任何記錄喔';
  }

  let text = '📊 ' + (month + 1) + ' 月統計\n';
  let totalExpense = 0;
  let totalIncome = 0;

  names.forEach(function (name) {
    const s = summary[name];
    totalExpense += s['支出'];
    totalIncome += s['收入'];
    text += '\n👤 ' + name + '\n';
    text += '  收入 +' + s['收入'] + ' / 支出 -' + s['支出'] + '\n';

    const cats = Object.keys(s.categories).sort(function (a, b) {
      return s.categories[b] - s.categories[a];
    });
    cats.forEach(function (cat) {
      text += '    ・' + cat + ': ' + s.categories[cat] + '\n';
    });
  });

  text += '\n💰 合計:收入 +' + totalIncome + ' / 支出 -' + totalExpense;
  text += '\n淨額:' + (totalIncome - totalExpense);

  return text;
}

// ------------------------------------------------
// 分類清單查詢(輸入「分類」時回覆)
// ------------------------------------------------

function getCategoryListText_() {
  let text = '📂 目前可用分類\n';

  Object.keys(CATEGORY_MAP).forEach(function (sectionName) {
    text += '\n【' + sectionName + '】\n';
    text += CATEGORY_MAP[sectionName].join('、') + '\n';
  });

  text += '\n記帳請打「記帳」打開表單選擇,不在清單裡的分類可以在表單裡選「其他」手動輸入。';
  return text;
}

// ------------------------------------------------
// 代墊未還款查詢 / 標記已還款
// ------------------------------------------------

function getUnreimbursedText_() {
  const sheet = getRecordSheet_();
  const data = sheet.getDataRange().getValues();
  const totals = {};

  for (let row = 1; row < data.length; row++) {
    const type = String(data[row][3] || '支出').trim();
    const category = String(data[row][5] || '').trim();
    const account = String(data[row][6] || '').trim();
    const amount = Number(data[row][7]) || 0;
    const note = String(data[row][8] || '').trim();
    const reimbursed = String(data[row][9] || '').trim();

    if (!account || account === '現金' || account === '公司' || reimbursed) continue;

    if (!totals[account]) {
      totals[account] = { expense: 0, income: 0, net: 0, count: 0, items: [] };
    }
    totals[account].count += 1;
    if (type === '收入') {
      totals[account].income += amount;
    } else {
      totals[account].expense += amount;
    }
    totals[account].net = totals[account].expense - totals[account].income;
    totals[account].items.push({
      type: type,
      amount: amount,
      category: category,
      note: note
    });
  }

  const names = Object.keys(totals);
  if (names.length === 0) {
    return '目前沒有未結算的代墊紀錄';
  }

  let text = '💸 代墊與代收未結算明細\n';
  names.forEach(function (name) {
    const t = totals[name];
    text += '\n👤 ' + name + ':\n';
    if (t.net > 0) {
      text += '  公司應還款: ' + t.net.toLocaleString() + ' 元\n';
    } else if (t.net < 0) {
      text += '  應繳回公司: ' + Math.abs(t.net).toLocaleString() + ' 元\n';
    } else {
      text += '  已打平 (0 元)\n';
    }

    // 組合算式：相同分類合併加總 (例如：好市多7583 + 裝潢35000 + POS11856)
    const catTotals = {};
    const catOrder = [];

    t.items.forEach(function (it) {
      const cat = (it.category || it.note || '款項').replace(/^巷口麵店\s*\|\s*/i, '').trim();
      const rawAmt = Number(it.amount) || 0;
      const effectiveAmt = (it.type === '收入') ? -rawAmt : rawAmt;
      if (catTotals[cat] === undefined) {
        catTotals[cat] = 0;
        catOrder.push(cat);
      }
      catTotals[cat] += effectiveAmt;
    });

    let formulaParts = [];
    catOrder.forEach(function (cat) {
      const netAmt = catTotals[cat];
      if (netAmt === 0) return;
      if (netAmt < 0) {
        formulaParts.push('-' + cat + Math.abs(netAmt));
      } else {
        formulaParts.push(cat + netAmt);
      }
    });

    let formulaStr = '';
    if (formulaParts.length === 0) {
      formulaStr = '0 = 0';
    } else {
      formulaParts.forEach(function (part, idx) {
        if (idx === 0) {
          formulaStr += part;
        } else if (part.charAt(0) === '-') {
          formulaStr += ' - ' + part.substring(1);
        } else {
          formulaStr += ' + ' + part;
        }
      });
      formulaStr += ' = ' + t.net;
    }

    text += '  📐 算式: ' + formulaStr + '\n';
    text += '  (共 ' + t.count + ' 筆，代墊 ' + t.expense.toLocaleString() + ' / 代收抵扣 ' + t.income.toLocaleString() + ')\n';
  });
  text += '\n要標記已結清，輸入「已還 人名」，例如:已還 ' + names[0];
  return text;
}

function markReimbursed_(personName) {
  const target = personName.trim().toLowerCase();
  const sheet = getRecordSheet_();
  const data = sheet.getDataRange().getValues();
  const now = new Date();
  let count = 0;
  let total = 0;

  for (let row = 1; row < data.length; row++) {
    const account = String(data[row][6] || '').trim();
    const reimbursed = String(data[row][9] || '').trim();

    if (!reimbursed && account.toLowerCase() === target) {
      sheet.getRange(row + 1, 10).setValue(now); // 第 10 欄 = 已還款
      count++;
      total += data[row][7];
    }
  }

  if (count === 0) {
    return '沒有找到「' + personName + '」還沒還款的代墊紀錄喔(名字要跟記帳時選的帳戶欄位一致)';
  }

  return '✅ 已將 ' + personName + ' 的 ' + count + ' 筆代墊記錄標記為已還,共 ' + total + ' 元';
}

// 標記勾選的指定多筆代墊項目為已還款 (優先用永久編號定位，絕不誤標)
function markItemsReimbursed_(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return { success: false, message: '沒有勾選任何項目' };
  }
  const sheet = getRecordSheet_();
  const data = sheet.getDataRange().getValues();
  const now = new Date();
  let count = 0;

  items.forEach(function (it) {
    if (!it) return;
    let rowNum = -1;
    if (it.uid) {
      rowNum = findRowByUid_(data, String(it.uid));
    } else if (it.rowId) {
      const n = parseInt(String(it.rowId).replace('row_', ''), 10);
      if (n >= 2 && n <= data.length) rowNum = n;
    }
    if (rowNum >= 2 && rowNum <= data.length) {
      const reimbursed = String(data[rowNum - 1][9] || '').trim();
      if (!reimbursed) {
        sheet.getRange(rowNum, 10).setValue(now); // 第 10 欄 = 已還款
        data[rowNum - 1][9] = now;
        count++;
      }
    }
  });

  if (count === 0) {
    return { success: false, message: '找不到可結清的未還款項目（可能已經結清過）' };
  }
  return { success: true, count: count, message: '✅ 已將勾選的 ' + count + ' 筆項目標記為已結清' };
}

// ------------------------------------------------
// 每月自動同步:把本月加總數字寫進損益表 Google Sheet
// ------------------------------------------------

function syncPnLThisMonth_() {
  const now = new Date();
  return syncPnLForMonth_(now.getFullYear(), now.getMonth() + 1);
}

function syncPnLForMonth_(year, month) {
  const pnlSs = SpreadsheetApp.openById(getProp_('PNL_SPREADSHEET_ID'));

  // 1) 把記帳本裡「這個月」的資料依「區塊+分類」加總起來
  const totals = {}; // key: 區塊||分類 → 加總金額
  const sheet = getRecordSheet_();
  const data = sheet.getDataRange().getValues();

  for (let row = 1; row < data.length; row++) {
    const [timestamp, , , , section, category, , amount] = data[row];
    if (!(timestamp instanceof Date)) continue;
    if (timestamp.getFullYear() !== year || timestamp.getMonth() + 1 !== month) continue;
    if (!SECTION_TYPE[section]) continue; // 「其他」這種自訂分類,沒有對應的損益表分頁,跳過不同步

    const key = section + '||' + category;
    totals[key] = (totals[key] || 0) + amount;
  }

  // 2) 依序把每個「區塊」(=損益表裡的分頁)所有分類的加總數字寫進對應儲存格
  const sectionNames = Object.keys(SECTION_TYPE);
  const report = [];

  sectionNames.forEach(function (sectionName) {
    const pnlSheet = findSheetFuzzy_(pnlSs, sectionName);
    if (!pnlSheet) {
      report.push('⚠️ 找不到損益表分頁:「' + sectionName + '」,請確認分頁名稱');
      return;
    }

    const colIndex = findMonthColumn_(pnlSheet, year, month);
    if (!colIndex) {
      report.push('⚠️ 「' + sectionName + '」分頁找不到 ' + year + ' 年 ' + month + ' 月的欄位(可能是年度設定不同)');
      return;
    }

    const categoryList = CATEGORY_MAP[sectionName] || [];
    let writtenCount = 0;

    categoryList.forEach(function (category) {
      const rowIndex = findCategoryRow_(pnlSheet, category);
      if (!rowIndex) {
        report.push('⚠️ 「' + sectionName + '」分頁找不到分類列:「' + category + '」');
        return;
      }
      const key = sectionName + '||' + category;
      const rawValue = totals[key] || 0;
      const pnlSign = (CATEGORY_OVERRIDES[category] && CATEGORY_OVERRIDES[category].pnlSign) || 1;
      pnlSheet.getRange(rowIndex, colIndex).setValue(rawValue * pnlSign);
      writtenCount++;
    });

    report.push('✅ ' + sectionName + ':已更新 ' + writtenCount + ' 個分類');
  });

  return '📥 損益表同步完成(' + year + ' 年 ' + month + ' 月)\n\n' + report.join('\n');
}

function findSheetFuzzy_(ss, name) {
  const normalize = function (s) {
    return s.replace(/\s+/g, '').replace(/[()（）]/g, '');
  };
  const target = normalize(name);
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    if (normalize(sheets[i].getName()) === target) {
      return sheets[i];
    }
  }
  for (let i = 0; i < sheets.length; i++) {
    const n = normalize(sheets[i].getName());
    if (n.indexOf(target) !== -1 || target.indexOf(n) !== -1) {
      return sheets[i];
    }
  }
  return null;
}

function findMonthColumn_(sheet, year, month) {
  const lastCol = Math.min(sheet.getLastColumn(), 40);
  const headerRows = sheet.getRange(1, 1, Math.min(sheet.getLastRow(), 10), lastCol).getValues();
  const pattern = /^(\d{4})\s*年\s*(\d{1,2})\s*月$/;

  for (let r = 0; r < headerRows.length; r++) {
    for (let c = 0; c < headerRows[r].length; c++) {
      const cellValue = String(headerRows[r][c] || '').trim();
      const match = cellValue.match(pattern);
      if (match && parseInt(match[1], 10) === year && parseInt(match[2], 10) === month) {
        return c + 1;
      }
    }
  }
  return null;
}

function findCategoryRow_(sheet, category) {
  const lastRow = sheet.getLastRow();
  const values = sheet.getRange(1, 1, lastRow, 3).getValues();
  const target = category.trim().toLowerCase();

  for (let r = 0; r < values.length; r++) {
    for (let c = 0; c < 3; c++) {
      const cellValue = String(values[r][c] || '').trim().toLowerCase();
      if (cellValue === target) {
        return r + 1;
      }
    }
  }
  return null;
}

// ------------------------------------------------
// (選用)建立每月自動同步的時間觸發器
// ------------------------------------------------

function createMonthlySyncTrigger_() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'syncPreviousMonthPnL_') {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  ScriptApp.newTrigger('syncPreviousMonthPnL_')
    .timeBased()
    .onMonthDay(1)
    .atHour(8)
    .create();
}

function syncPreviousMonthPnL_() {
  const now = new Date();
  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  syncPnLForMonth_(prevMonthDate.getFullYear(), prevMonthDate.getMonth() + 1);
}

// ------------------------------------------------
// 回覆訊息給 LINE
// ------------------------------------------------

function replyToLine_(replyToken, text) {
  const token = getProp_('CHANNEL_ACCESS_TOKEN');
  const url = 'https://api.line.me/v2/bot/message/reply';

  const payload = {
    replyToken: replyToken,
    messages: [{ type: 'text', text: text }]
  };

  UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}

// ------------------------------------------------
// 說明文字
// ------------------------------------------------

function getHelpText_() {
  return '🍜 巷口麵店 - 簡易使用說明\n\n' +
    '📝 1. 打開記帳網頁：\n' +
    '輸入「記帳」或點選網址即可開啟手機版記帳頁面\n' +
    '👉 https://yehhuachen.github.io/xiangkou-accounting/\n\n' +
    '💸 2. 查代墊對帳：\n' +
    '輸入「代墊」或「未還款」，機器人會自動列出羅或小花的算式明細！\n\n' +
    '✅ 3. 標記已結清款項：\n' +
    '在群組輸入「已還 羅」或「已還 小花」，即可將該夥伴的代墊款標記已還清。\n\n' +
    '📊 4. 查看本月統計：\n' +
    '輸入「本月」或「統計」查看當前月總花費。\n\n' +
    '🗑️ 5. 刪除最後一筆：\n' +
    '輸入「刪除」可撤銷您最後一次記帳。';
}
