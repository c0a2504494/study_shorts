/**
 * Study Shorts - Google Apps Script Webアプリ版（サーバー側 Code.gs）
 * --------------------------------------------------------------------
 * 使い方:
 * 1. Googleスプレッドシートを開く -> 「拡張機能」->「Apps Script」
 * 2. このファイル全文を Code.gs に貼り付けて保存
 * 3. 左メニューの「＋」->「HTML」-> ファイル名を "Index" (Index.html) にして
 *    gas_web/Index.html の全文を貼り付けて保存
 * 4. 「デプロイ」->「新しいデプロイ」->「ウェブアプリ」で公開
 */

function doGet(e) {
  const params = parseShortcutParams_(e);
  if (hasShortcutData_(params)) {
    return addShortcutItem_(params);
  }

  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Study Shorts')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  return addShortcutItem_(parseShortcutParams_(e));
}

const CONFIG_SHEET_NAME_ = 'studyshorts_config';
const DETAIL_SETTINGS_SHEET_NAME_ = '詳細設定シート';
const DETAIL_SETTINGS_ROWS_ = [
  ['背景表示確率', '1', '背景画像の表示確率（0=非表示、0.5=50%、1=毎回表示）'],
  ['左手モード', 'OFF', '操作ボタンを左側に配置します（ON / OFF）'],
  ['表裏を逆にする', 'OFF', '答えを表にして出題します（ON / OFF）'],
  ['音声読み上げ', 'OFF', '問題・答えを自動で音声読み上げします（ON / OFF）'],
  ['読み上げ速度', '0.82', '音声読み上げの速さ（0.5 / 0.82 / 1 / 1.3）'],
  ['オートスクロール', 'OFF', '表→裏→次のカードへ自動で進みます（ON / OFF）'],
  ['オートスクロール表示時間(秒)', '5', '表・裏それぞれの表示時間（秒：0〜10）'],
  ['学習リマインダー', '', '毎日の通知時刻（例：20:00、空欄でOFF）'],
  ['ブースト方法', '手動', '手動 / 自動（自動は全カードの2・4・8・16番後を予約）'],
  ['秒数指定で毎日記録', 'ON', '目標秒数を突破したらカレンダーに自動記録します（ON / OFF）'],
  ['毎日の目標秒数', '300', '毎日記録を突破する学習秒数（10〜86400秒）'],
  ['読み上げ項目を表示', 'OFF', '学習設定メニューに音声読み上げ項目を表示します（ON / OFF）'],
  ['オートスクロール項目を表示', 'OFF', '学習設定メニューにオートスクロール項目を表示します（ON / OFF）'],
  ['タイマー開始停止ボタン表示', 'OFF', 'スクロール画面に学習タイマー開始・停止ボタンを表示します（ON / OFF）'],
  ['タイマー秒数設定ボタン表示', 'OFF', 'スクロール画面に学習タイマー秒数設定ボタンを表示します（ON / OFF）'],
  ['読み上げ再生ボタン表示', 'OFF', 'スクロール画面に読み上げ再生ボタンを表示します（ON / OFF）'],
  ['チュートリアル完了', '未', '初回チュートリアルを完了済みか（済 / 未）'],
  ['棚の並び順', '', '複数スプレッドシート（棚）の表示順ID（カンマ区切り）'],
  ['今日の学習経過秒数', '', '本日の途中経過学習秒数（YYYY-MM-DD:秒数）'],
  ['背景画像URL一覧', '', 'タイトル画面から登録した共通背景画像URL（改行区切り）'],
  ['トロフィー状況', '', '現在のトロフィー獲得状況（確認用・内部詳細は非表示シート）'],
  ['毎日の記録サマリー', '', '学習カレンダーの達成サマリー（確認用・全履歴は非表示シート）'],
];

function isSystemSheetName_(name) {
  return name === CONFIG_SHEET_NAME_ || name === DETAIL_SETTINGS_SHEET_NAME_;
}

function getSheetNames() {
  return SpreadsheetApp
    .getActiveSpreadsheet()
    .getSheets()
    .map((sheet) => sheet.getName())
    .filter((name) => !isSystemSheetName_(name));
}

function createStudyBook(sheetName) {
  const name = String(sheetName == null ? '' : sheetName).trim().slice(0, 100);
  if (!name || isSystemSheetName_(name)) {
    throw new Error('本の名前を入力してください');
  }
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (spreadsheet.getSheetByName(name)) {
    throw new Error('同じ名前の本がすでにあります');
  }
  const sheet = spreadsheet.insertSheet(name);
  ensureStatsLabels_(sheet);
  return { ok: true, name, names: getSheetNames() };
}

function replaceSheetNameInLayout_(nodes, oldName, newName) {
  return (Array.isArray(nodes) ? nodes : []).map((node) => {
    if (!node) return node;
    if (node.type === 'folder') {
      return Object.assign({}, node, { children: replaceSheetNameInLayout_(node.children, oldName, newName) });
    }
    if (node.sheetName === oldName) {
      return Object.assign({}, node, { id: `sheet-${newName}`, name: newName, sheetName: newName });
    }
    return node;
  });
}

function renameStudyBook(oldName, newName) {
  const prev = String(oldName == null ? '' : oldName).trim();
  const next = String(newName == null ? '' : newName).trim().slice(0, 100);
  if (!prev || !next || isSystemSheetName_(next)) {
    throw new Error('有効な本の名前を入力してください');
  }
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (prev === next) {
    return { ok: true, oldName: prev, name: next, names: getSheetNames(), layout: getBookTreeLayout() };
  }
  const sheet = spreadsheet.getSheetByName(prev);
  if (!sheet || isSystemSheetName_(prev)) {
    throw new Error('対象の本が見つかりません');
  }
  if (spreadsheet.getSheetByName(next)) {
    throw new Error('同じ名前の本がすでにあります');
  }
  sheet.setName(next);
  const names = getSheetNames();
  let layout = null;
  try {
    const raw = readBookTreeLayoutRaw_();
    const parsed = raw ? JSON.parse(raw) : null;
    const updated = parsed && Array.isArray(parsed.children)
      ? { version: 1, children: replaceSheetNameInLayout_(parsed.children, prev, next) }
      : null;
    layout = normalizeBookTreeLayout_(updated, names);
    writeConfigValue_('bookTreeLayout', JSON.stringify(layout));
  } catch (error) {
    layout = normalizeBookTreeLayout_(null, names);
  }
  return { ok: true, oldName: prev, name: next, names, layout };
}

function deleteStudyBook(sheetName) {
  const targetName = String(sheetName == null ? '' : sheetName).trim();
  if (!targetName || isSystemSheetName_(targetName)) {
    throw new Error('削除する本が見つかりません');
  }
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const currentNames = getSheetNames();
  if (currentNames.length <= 1) {
    throw new Error('棚の最後の1冊は削除できません。棚ごと削除する場合はGoogle Drive上でスプレッドシートを削除してください。');
  }
  const sheet = spreadsheet.getSheetByName(targetName);
  if (!sheet) {
    throw new Error('削除する本が見つかりません');
  }
  spreadsheet.deleteSheet(sheet);
  const names = getSheetNames();
  let layout = null;
  try {
    const raw = readBookTreeLayoutRaw_();
    const parsed = raw ? JSON.parse(raw) : null;
    layout = normalizeBookTreeLayout_(parsed, names);
    writeConfigValue_('bookTreeLayout', JSON.stringify(layout));
  } catch (error) {
    layout = normalizeBookTreeLayout_(null, names);
  }
  return { ok: true, deleted: targetName, names, layout };
}

function getSpreadsheetInfo() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return { mode: 'gas', id: ss.getId(), title: ss.getName(), email: '', name: '' };
}

function ensureConfigSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(CONFIG_SHEET_NAME_);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(CONFIG_SHEET_NAME_, spreadsheet.getNumSheets());
  }
  if (!sheet.isSheetHidden()) sheet.hideSheet();
  return sheet;
}

function readConfigValue_(key) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG_SHEET_NAME_);
  if (!sheet) return '';
  const values = sheet.getRange(1, 1, 50, 2).getDisplayValues();
  for (const row of values) {
    if (String(row[0]).trim() === key) return String(row[1]);
  }
  return '';
}

function writeConfigValue_(key, value) {
  const sheet = ensureConfigSheet_();
  const values = sheet.getRange(1, 1, 50, 2).getDisplayValues();
  let targetRow = 0;
  let firstEmpty = 0;
  values.forEach((row, index) => {
    const cellKey = String(row[0]).trim();
    if (!targetRow && cellKey === key) targetRow = index + 1;
    if (!firstEmpty && !cellKey) firstEmpty = index + 1;
  });
  const row = targetRow || firstEmpty || (values.length + 1);
  sheet.getRange(row, 1, 1, 2).setValues([[key, String(value)]]);
}

function readBookTreeLayoutRaw_() {
  const stored = readConfigValue_('bookTreeLayout');
  if (stored) return stored;
  return PropertiesService.getDocumentProperties().getProperty('bookTreeLayout') || '';
}

function getBookTreeLayout() {
  const sheetNames = getSheetNames();
  const raw = readBookTreeLayoutRaw_();
  let layout = null;

  try {
    layout = raw ? JSON.parse(raw) : null;
  } catch (error) {
    layout = null;
  }

  return normalizeBookTreeLayout_(layout, sheetNames);
}

function getStartupData() {
  const names = getSheetNames();
  resetRanksToCOnce_(names);
  ensureStarterTemplate_(names);
  const raw = readBookTreeLayoutRaw_();
  let layout = null;
  try { layout = raw ? JSON.parse(raw) : null; } catch (error) { layout = null; }
  return { names, layout: normalizeBookTreeLayout_(layout, names) };
}

// First-run starter template: when the spreadsheet has no cards at all,
// seed the first sheet with tutorial cards so a brand-new spreadsheet is
// usable immediately. Runs once per spreadsheet (flagged in config).
const STARTER_TEMPLATE_ROWS_ = [
  ['apple', 'りんご', 'サンプルカード（表→裏）', '', ''],
  ['カードをタップ', '答えが表示されます', 'もう一度タップで表に戻る', '', ''],
  ['上にスワイプ', '次のカードへ進みます', '下スワイプで前に戻る', '', ''],
  ['知ってたらUPボタン', 'ランクが上がって出題が減ります', '忘れたらDOWNで増やす', '', ''],
  ['本の ⋮ メニュー', 'カード追加・一括追加・一覧・改名・削除ができます', 'CSV: 表,裏,メモ の順で貼り付け', '', ''],
];

function ensureStarterTemplate_(sheetNames) {
  if (readConfigValue_('starterTemplate')) return;
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let hasCards = false;
  for (const name of sheetNames) {
    const sheet = spreadsheet.getSheetByName(name);
    if (!sheet) continue;
    const lastRow = Math.min(sheet.getLastRow(), 50);
    if (lastRow < 1) continue;
    const values = sheet.getRange(1, 1, lastRow, 2).getDisplayValues();
    if (values.some((row) => String(row[0]).trim() || String(row[1]).trim())) {
      hasCards = true;
      break;
    }
  }
  if (!hasCards && sheetNames[0]) {
    const first = spreadsheet.getSheetByName(sheetNames[0]);
    if (first) {
      const today = studyToday_();
      const rows = STARTER_TEMPLATE_ROWS_.map((r) => [r[0], r[1], today, 'C', r[2], r[3], r[4]]);
      if (first.getMaxRows() < rows.length) {
        first.insertRowsAfter(first.getMaxRows(), rows.length - first.getMaxRows());
      }
      first.getRange(1, 1, rows.length, 7).setValues(rows);
      first.getRange(1, 16, rows.length, 2).setValues(rows.map(() => [0, 0]));
      updateSheetStats_(first);
    }
  }
  writeConfigValue_('starterTemplate', 'done');
}

let lastDetailSettingsCreated_ = false;

function ensureDetailSettingsSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(DETAIL_SETTINGS_SHEET_NAME_);
  lastDetailSettingsCreated_ = false;
  if (!sheet) {
    lastDetailSettingsCreated_ = true;
    sheet = spreadsheet.insertSheet(DETAIL_SETTINGS_SHEET_NAME_, spreadsheet.getNumSheets());
    const rows = [['設定項目', '値', '説明'], ...DETAIL_SETTINGS_ROWS_];
    sheet.getRange(1, 1, rows.length, 3).setValues(rows);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, 3).setFontWeight('bold').setBackground('#1f4030').setFontColor('#edf7f2');
    sheet.setColumnWidth(1, 220);
    sheet.setColumnWidth(2, 220);
    sheet.setColumnWidth(3, 440);
  }
  if (sheet.isSheetHidden()) sheet.showSheet();
  return sheet;
}

function readDetailSettings_() {
  const sheet = ensureDetailSettingsSheet_();
  const lastRow = Math.max(1, Math.min(sheet.getLastRow(), 40));
  const values = sheet.getRange(1, 1, lastRow, 2).getDisplayValues();
  const map = {};
  for (let i = 1; i < values.length; i += 1) {
    const key = String(values[i][0] || '').trim();
    if (!key) continue;
    map[key] = String(values[i][1] || '');
  }
  return map;
}

function writeDetailSettings_(updates) {
  if (!updates || typeof updates !== 'object') return;
  const entries = Object.entries(updates).filter(([k]) => Boolean(String(k || '').trim()));
  if (!entries.length) return;
  const sheet = ensureDetailSettingsSheet_();
  const descMap = {};
  DETAIL_SETTINGS_ROWS_.forEach(([k, , d]) => { descMap[k] = d; });
  const lastRow = Math.max(1, Math.min(sheet.getLastRow(), 40));
  const values = sheet.getRange(1, 1, lastRow, 3).getDisplayValues();
  const rowByKey = {};
  let tail = 1;
  values.forEach((row, idx) => {
    const k = String(row[0] || '').trim();
    if (k) {
      rowByKey[k] = idx + 1;
      tail = Math.max(tail, idx + 1);
    }
  });
  entries.forEach(([key, val]) => {
    let r = rowByKey[key];
    if (!r) {
      tail += 1;
      r = tail;
      rowByKey[key] = r;
    }
    const curDesc = values[r - 1] ? String(values[r - 1][2] || '').trim() : '';
    const desc = curDesc || descMap[key] || '';
    const text = String(val == null ? '' : val);
    const safeText = text.startsWith('=') ? "'" + text : text;
    sheet.getRange(r, 1, 1, 3).setValues([[key, safeText, desc]]);
  });
}

// Cloud-synced app state:
//   - Visible sheet `詳細設定シート`: human-readable settings with descriptions
//   - Hidden sheet `studyshorts_config`: internal JSON payloads & flags
function getAppCloudState() {
  const detailSettings = readDetailSettings_();
  return {
    uiPrefs: readConfigValue_('uiPrefs'),
    trophies: readConfigValue_('trophies'),
    backgrounds: readConfigValue_('backgrounds'),
    dailyRecords: readConfigValue_('dailyRecords'),
    localExtras: readConfigValue_('localExtras'),
    detailSettings,
    detailSettingsCreated: lastDetailSettingsCreated_,
  };
}

function saveAppCloudState(key, value, detailUpdates) {
  const allowed = ['uiPrefs', 'trophies', 'backgrounds', 'dailyRecords', 'localExtras'];
  if (!allowed.includes(key)) throw new Error('不明なキーです');
  writeConfigValue_(key, String(value || ''));
  if (detailUpdates && typeof detailUpdates === 'object') {
    writeDetailSettings_(detailUpdates);
  }
  return { ok: true };
}

function saveDetailSettings(updates) {
  writeDetailSettings_(updates);
  return { ok: true };
}

function resetRanksToCOnce_(sheetNames) {
  if (readConfigValue_('rankResetToC')) return;
  let allOk = true;
  sheetNames.forEach((name) => {
    try {
      setAllStudyRanks('C', name);
    } catch (error) {
      allOk = false;
    }
  });
  if (allOk) writeConfigValue_('rankResetToC', 'done');
}

function saveBookTreeLayout(layout) {
  const normalized = normalizeBookTreeLayout_(layout, getSheetNames());
  writeConfigValue_('bookTreeLayout', JSON.stringify(normalized));
  PropertiesService.getDocumentProperties().deleteProperty('bookTreeLayout');
  return normalized;
}

function authorizeDriveAccess() {
  DriveApp.getRootFolder().getName();
  SpreadsheetApp.getActiveSpreadsheet().getName();
  return true;
}

function getStudyItems(sheetName) {
  const sheet = getTargetSheet_(sheetName);
  const resolvedSheetName = sheet.getName();
  // Keep the first card fetch read-only and fast. Drive folder reconciliation
  // runs separately after cards are already on screen.
  const syncResult = { folderCount: 0, imageCount: 0, added: 0, removed: 0, errors: [] };
  const lastRow = sheet.getLastRow();
  // Only A:Q is used for study data. Ignore unrelated far-right columns.
  const lastColumn = 17;

  if (lastRow < 1) {
    const stats = { averageRank: '', todayPlayCount: 0, totalPlayCount: 0 };
    return {
      items: [],
      playDate: studyToday_(),
      playTimeZone: Session.getScriptTimeZone(),
      deckStats: [{
        sheetName: resolvedSheetName,
        cardCount: 0,
        averageRank: stats.averageRank,
        todayPlayCount: stats.todayPlayCount,
        totalPlayCount: stats.totalPlayCount,
      }],
      backgroundUrls: [],
      backgroundProbability: (() => {
        try {
          const ds = readDetailSettings_();
          if (Object.prototype.hasOwnProperty.call(ds, '背景表示確率') && String(ds['背景表示確率']).trim() !== '') {
            const p = normalizeProbability_(ds['背景表示確率']);
            if (p !== null) return p;
          }
        } catch (error) {}
        return 1;
      })(),
      masteredProbability: 0.05,
      fixedBackground: true,
      averageRank: stats.averageRank,
      todayPlayCount: stats.todayPlayCount,
      totalPlayCount: stats.totalPlayCount,
      driveFolders: syncResult.folderCount,
      driveImages: syncResult.imageCount,
      driveAdded: syncResult.added,
      driveRemoved: syncResult.removed,
      driveErrors: syncResult.errors,
    };
  }

  const values = sheet
    .getRange(1, 1, lastRow, lastColumn)
    .getDisplayValues();
  const cardMedia = getCardMedia_(sheet, lastRow, values);
  const questionImageUrls = cardMedia.questionImages;
  const answerImageUrls = cardMedia.answerImages;
  const questionDriveUrls = cardMedia.questionDriveUrls;
  const answerDriveUrls = cardMedia.answerDriveUrls;
  const rowBackgroundUrls = getRowBackgroundUrlsFast_(sheet, lastRow, values);
  const backgroundUrls = rowBackgroundUrls.filter((url) => /^https?:\/\//i.test(url));
  const rawBackgroundProbability = String(values[1]?.[9] ?? '').trim();
  let detailBgProb = null;
  try {
    const ds = readDetailSettings_();
    if (Object.prototype.hasOwnProperty.call(ds, '背景表示確率') && String(ds['背景表示確率']).trim() !== '') {
      detailBgProb = normalizeProbability_(ds['背景表示確率']);
    }
  } catch (error) {}
  const backgroundProbability = detailBgProb !== null
    ? detailBgProb
    : (rawBackgroundProbability === '' ? 1 : (normalizeProbability_(rawBackgroundProbability) ?? 1));
  const rawMasteredProbability = String(values[1] && values[1][14] || '').trim();
  const masteredProbability = rawMasteredProbability === ''
    ? 0.05
    : normalizeProbability_(rawMasteredProbability);
  const fixedBackground = true;

  const sheetItems = values
    .map((row, index) => {
      const questionImageUrl = questionImageUrls[index] || '';
      const answerImageUrl = answerImageUrls[index] || '';
      return {
        row: index + 1,
        sheetName: resolvedSheetName,
        question: questionImageUrl ? 'Image' : row[0].trim(),
        questionImageUrl,
        questionDriveUrl: questionDriveUrls[index] || '',
        answer: answerImageUrl ? 'Image' : row[1].trim(),
        answerImageUrl,
        answerDriveUrl: answerDriveUrls[index] || '',
        backgroundUrl: rowBackgroundUrls[index] || '',
        comments: row.slice(4, 7).map((comment) => comment.trim()).filter(Boolean),
        commentCells: row.slice(4, 7).map((comment) => comment.trim()),
        registeredDate: row[2].trim(),
        rank: normalizeRank_(row[3]),
        promotionCount: Math.max(0, Math.floor(Number(row[15]) || 0)),
        promotionTarget: Math.max(0, Math.floor(Number(row[16]) || 0)),
      };
    })
    .filter((item) => item.question || item.questionImageUrl || item.answerImageUrl);
  // The same A:Q snapshot contains ranks and today's/total counts.
  // Reading the entire sheet again and rewriting M2 on every open is unnecessary.
  let rankSum = 0;
  let rankCount = 0;
  values.forEach((row) => {
    if (!String(row[0] || row[1] || '').trim()) return;
    rankSum += normalizeRank_(row[3]);
    rankCount += 1;
  });
  const stats = {
    averageRank: rankCount ? Math.round(rankSum / rankCount * 1e8) / 1e8 : '',
    todayPlayCount: storedDateKey_(sheet.getRange('L2'), Session.getScriptTimeZone()) === studyToday_()
      ? Number(values[1]?.[13]) || 0 : 0,
    totalPlayCount: Number(values[3]?.[13]) || 0,
  };

  return {
    items: sheetItems,
    playDate: studyToday_(),
    playTimeZone: Session.getScriptTimeZone(),
    deckStats: [{
      sheetName: resolvedSheetName,
      cardCount: sheetItems.length,
      averageRank: stats.averageRank,
      todayPlayCount: stats.todayPlayCount,
      totalPlayCount: stats.totalPlayCount,
    }],
    backgroundUrls,
    backgroundProbability,
    masteredProbability,
    fixedBackground,
    averageRank: stats.averageRank,
    todayPlayCount: stats.todayPlayCount,
    totalPlayCount: stats.totalPlayCount,
    driveFolders: syncResult.folderCount,
    driveImages: syncResult.imageCount,
    driveAdded: syncResult.added,
    driveRemoved: syncResult.removed,
    driveErrors: syncResult.errors,
  };
}

function getStudyItemsForSheets(sheetNames) {
  const names = Array.isArray(sheetNames)
    ? sheetNames.map((name) => String(name || '').trim()).filter(Boolean)
    : [String(sheetNames || '').trim()].filter(Boolean);
  const uniqueNames = names.filter((name, index) => names.indexOf(name) === index);

  if (uniqueNames.length <= 1) {
    return getStudyItems(uniqueNames[0] || '');
  }

  const payloads = uniqueNames.map((name) => getStudyItems(name));
  const items = [];
  const deckStats = [];
  const backgroundUrls = [];
  const driveErrors = [];
  let driveFolders = 0;
  let driveImages = 0;
  let driveAdded = 0;
  let driveRemoved = 0;
  let todayPlayCount = 0;
  let totalPlayCount = 0;
  let rankSum = 0;
  let rankCount = 0;

  payloads.forEach((payload, payloadIndex) => {
    const sheetName = uniqueNames[payloadIndex];
    const stats = payload.deckStats && payload.deckStats[0]
      ? payload.deckStats[0]
      : {
          sheetName,
          cardCount: (payload.items || []).length,
          averageRank: payload.averageRank,
          todayPlayCount: payload.todayPlayCount,
          totalPlayCount: payload.totalPlayCount,
        };
    deckStats.push(Object.assign({}, stats, { sheetName }));
    (payload.items || []).forEach((item) => {
      const rank = Number(item.rank);
      if (Number.isFinite(rank)) {
        rankSum += rank;
        rankCount += 1;
      }
      items.push(Object.assign({}, item, {
        id: `${sheetName}:${item.row}:${item.question}:${item.answer}`,
        sheetName,
      }));
    });
    (payload.backgroundUrls || []).forEach((url) => {
      if (url && !backgroundUrls.includes(url)) backgroundUrls.push(url);
    });
    driveFolders += Number(payload.driveFolders || 0);
    driveImages += Number(payload.driveImages || 0);
    driveAdded += Number(payload.driveAdded || 0);
    driveRemoved += Number(payload.driveRemoved || 0);
    todayPlayCount += Number(payload.todayPlayCount || 0);
    totalPlayCount += Number(payload.totalPlayCount || 0);
    (payload.driveErrors || []).forEach((error) => {
      driveErrors.push(Object.assign({ sheetName }, error));
    });
  });

  return {
    items,
    sheetNames: uniqueNames,
    playDate: studyToday_(),
    playTimeZone: Session.getScriptTimeZone(),
    deckStats,
    backgroundUrls,
    backgroundProbability: payloads[0] ? payloads[0].backgroundProbability : 1,
    masteredProbability: payloads[0] ? payloads[0].masteredProbability : 0.05,
    fixedBackground: true,
    averageRank: rankCount > 0 ? Math.round((rankSum / rankCount) * 100000000) / 100000000 : '',
    todayPlayCount,
    totalPlayCount,
    driveFolders,
    driveImages,
    driveAdded,
    driveRemoved,
    driveErrors,
  };
}

function setAllStudyRanks(rank, sheetName) {
  const sheet = getTargetSheet_(sheetName);
  const targetRank = normalizeRank_(rank);
  const lastRow = sheet.getLastRow();

  if (lastRow < 1) {
    return { ok: true, count: 0, rank: targetRank };
  }

  const values = sheet.getRange(1, 1, lastRow, 4).getDisplayValues();
  let count = 0;
  const isCard = values.map((row) => Boolean(String(row[0] || row[1] || '').trim()));
  count = isCard.filter(Boolean).length;
  const rankRange = sheet.getRange(1, 4, lastRow, 1);
  const oldNotes = rankRange.getNotes();
  rankRange.setValues(values.map((row, index) => [isCard[index] ? gradeFromRank_(targetRank) : row[3]]));
  rankRange.setNotes(values.map((row, index) => [isCard[index]
    ? rankNote_(oldNotes[index][0], targetRank)
    : oldNotes[index][0]]));
  const progressRange = sheet.getRange(1, 16, lastRow, 2);
  const existingProgress = progressRange.getValues();
  progressRange.setValues(existingProgress.map((row, index) =>
    isCard[index] ? [0, 0] : row));
  const stats = updateSheetStats_(sheet);

  return { ok: true, count, rank: targetRank, stats };
}

function setAllStudyRanksForSheets(rank, sheetNames) {
  const names = normalizeSheetNameList_(sheetNames);
  let count = 0;
  let rankValue = normalizeRank_(rank);

  names.forEach((name) => {
    const result = setAllStudyRanks(rankValue, name);
    count += Number(result.count || 0);
    rankValue = result.rank;
  });

  return { ok: true, count, rank: rankValue, sheetCount: names.length };
}

function deleteRankTwoRows(sheetName) {
  const sheet = getTargetSheet_(sheetName);
  const lastRow = sheet.getLastRow();

  if (lastRow < 1) {
    return { ok: true, deleted: 0 };
  }

  const streak = sheet.getRange('K2').getValue();
  const lastLogin = sheet.getRange('L2').getValue();
  const todayPlayCount = sheet.getRange('N2').getValue();
  const totalPlayCount = sheet.getRange('N4').getValue();
  const values = sheet.getRange(1, 1, lastRow, Math.max(sheet.getLastColumn(), 14)).getDisplayValues();
  let deleted = 0;
  let compacted = 0;

  for (let row = lastRow; row >= 1; row -= 1) {
    const rowValues = values[row - 1];
    const rankValue = String(rowValues[3] || '').trim();
    const hasStudyData = rowValues.slice(0, 10).some((value) => String(value || '').trim());
    const hasStatsData = rowValues.slice(10, 14).some((value) => String(value || '').trim());
    const isRankOne = rankValue && normalizeRank_(rankValue) === 1;
    const isBlankSpacer = !hasStudyData && !hasStatsData;

    if (isRankOne || isBlankSpacer) {
      sheet.deleteRow(row);
      if (isRankOne) {
        deleted += 1;
      } else {
        compacted += 1;
      }
    }
  }
  compacted += compactStudyColumns_(sheet);

  sheet.getRange('K2').setValue(streak);
  sheet.getRange('L2').setValue(lastLogin);
  sheet.getRange('N2').setValue(todayPlayCount);
  sheet.getRange('N4').setValue(totalPlayCount);
  const stats = updateSheetStats_(sheet);

  return { ok: true, deleted, compacted, stats };
}

function deleteRankTwoRowsForSheets(sheetNames) {
  const names = normalizeSheetNameList_(sheetNames);
  let deleted = 0;
  let compacted = 0;

  names.forEach((name) => {
    const result = deleteRankTwoRows(name);
    deleted += Number(result.deleted || 0);
    compacted += Number(result.compacted || 0);
  });

  return { ok: true, deleted, compacted, sheetCount: names.length };
}

function deleteMasteredStudyCardsForSheets(sheetNames) {
  const names = normalizeSheetNameList_(sheetNames);
  let deleted = 0;
  names.forEach((name) => {
    const sheet = getTargetSheet_(name);
    const lastRow = sheet.getLastRow();
    if (lastRow < 1) return;
    const values = sheet.getRange(1, 1, lastRow, 4).getDisplayValues();
    const ranges = [];
    let rowCount = 0;
    values.forEach((valuesRow, index) => {
      const hasCard = Boolean(String(valuesRow[0] || valuesRow[1] || '').trim());
      if (!hasCard || normalizeRank_(valuesRow[3]) !== 1) return;
      const row = index + 1;
      const previous = ranges[ranges.length - 1];
      if (previous && previous.start + previous.count === row) {
        previous.count += 1;
      } else {
        ranges.push({ start: row, count: 1 });
      }
      rowCount += 1;
    });
    if (!rowCount) return;
    const controls = getSheetControlValues_(sheet);
    // Keep control cells available even when every card row is deleted.
    const maxRows = sheet.getMaxRows();
    if (maxRows - rowCount < 4) {
      sheet.insertRowsAfter(maxRows, 4 - (maxRows - rowCount));
    }
    try {
      // Delete from the bottom so earlier row numbers stay valid.
      ranges.reverse().forEach((range) => {
        sheet.deleteRows(range.start, range.count);
        deleted += range.count;
      });
    } finally {
      restoreSheetControlValues_(sheet, controls);
      updateSheetStats_(sheet);
    }
  });
  return { ok: true, deleted, sheetCount: names.length };
}

function deleteStudyCard(row, sheetName) {
  const targetRow = Number(row);

  if (!targetRow || targetRow < 1) {
    return { ok: false, deleted: 0, message: 'invalid row.' };
  }

  const sheet = getTargetSheet_(sheetName);
  const lastRow = sheet.getLastRow();

  if (targetRow > lastRow) {
    return { ok: false, deleted: 0, message: 'row not found.' };
  }

  const controls = getSheetControlValues_(sheet);
  if (sheet.getMaxRows() <= 4) {
    sheet.insertRowsAfter(sheet.getMaxRows(), 5 - sheet.getMaxRows());
  }
  sheet.deleteRow(targetRow);
  restoreSheetControlValues_(sheet, controls);
  const stats = updateSheetStats_(sheet);

  return { ok: true, row: targetRow, deleted: 1, stats };
}

function decrementAllStudyCountsForSheets(sheetNames) {
  const names = normalizeSheetNameList_(sheetNames);
  let updated = 0;

  names.forEach((name) => {
    const result = decrementAllStudyCounts(name);
    updated += Number(result.updated || 0);
  });

  return { ok: true, updated, sheetCount: names.length };
}

function normalizeSheetNameList_(sheetNames) {
  const names = Array.isArray(sheetNames)
    ? sheetNames.map((name) => String(name || '').trim()).filter(Boolean)
    : [String(sheetNames || '').trim()].filter(Boolean);
  return names.filter((name, index) => names.indexOf(name) === index);
}

function normalizeBookTreeLayout_(layout, sheetNames) {
  const validSheetNames = normalizeSheetNameList_(sheetNames);
  const usedSheets = {};
  const rootChildren = [];

  function collect(nodes) {
    (Array.isArray(nodes) ? nodes : []).forEach((node) => {
      if (!node) return;
      if (node.type === 'folder') {
        collect(node.children);
        return;
      }
      const sheetName = String(node.sheetName || '').trim();
      if (!sheetName || !validSheetNames.includes(sheetName) || usedSheets[sheetName]) return;
      usedSheets[sheetName] = true;
      rootChildren.push({
        id: 'sheet-' + sheetName,
        type: 'sheet',
        name: sheetName,
        sheetName: sheetName,
        children: [],
      });
    });
  }

  collect(layout && layout.children);
  validSheetNames.forEach((sheetName) => {
    if (!usedSheets[sheetName]) {
      rootChildren.push({
        id: `sheet-${sheetName}`,
        type: 'sheet',
        name: sheetName,
        sheetName,
        children: [],
      });
    }
  });

  return {
    version: 1,
    children: rootChildren,
  };
}

function getSheetControlValues_(sheet) {
  return {
    backgroundProbability: sheet.getRange('J2').getValue(),
    fixedBackground: sheet.getRange('J4').getValue(),
    streak: sheet.getRange('K2').getValue(),
    lastLogin: sheet.getRange('L2').getValue(),
    todayPlayCount: sheet.getRange('N2').getValue(),
    totalPlayCount: sheet.getRange('N4').getValue(),
    masteredProbability: sheet.getRange('O2').getValue(),
  };
}

function restoreSheetControlValues_(sheet, controls) {
  sheet.getRange('J2').setValue(controls.backgroundProbability);
  sheet.getRange('J4').setValue(controls.fixedBackground);
  sheet.getRange('K2').setValue(controls.streak);
  sheet.getRange('L2').setValue(controls.lastLogin);
  sheet.getRange('N2').setValue(controls.todayPlayCount);
  sheet.getRange('N4').setValue(controls.totalPlayCount);
  sheet.getRange('O2').setValue(controls.masteredProbability);
}

function compactStudyColumns_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return 0;
  }

  let compacted = 0;
  let writeRow = 1;

  for (let readRow = 1; readRow <= lastRow; readRow += 1) {
    const values = sheet.getRange(readRow, 1, 1, 7).getDisplayValues()[0];
    const hasStudyData = values.some((value) => String(value || '').trim());

    if (!hasStudyData) {
      continue;
    }

    if (readRow !== writeRow) {
      sheet.getRange(readRow, 1, 1, 7).moveTo(sheet.getRange(writeRow, 1, 1, 7));
      compacted += 1;
    }

    writeRow += 1;
  }

  return compacted;
}

function deleteBackgroundUrl(backgroundUrl, sheetName) {
  const targetUrl = normalizeImageUrl_(backgroundUrl);
  if (!targetUrl) {
    return { ok: false, deleted: 0, message: 'missing background url.' };
  }

  const sheet = getTargetSheet_(sheetName);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return { ok: true, deleted: 0 };
  }

  const range = sheet.getRange(2, 9, lastRow - 1, 1);
  const displayValues = range.getDisplayValues();
  const richTextValues = range.getRichTextValues();
  const formulas = range.getFormulas();
  let deleted = 0;
  const replacements = [];

  displayValues.forEach((row, index) => {
    const rowNumber = index + 2;
    const textUrl = String(row[0] || '').trim();
    const richText = richTextValues[index] && richTextValues[index][0];
    const linkUrl = String((richText && richText.getLinkUrl()) || '').trim();
    const formulaUrl = extractImageFormulaUrl_(formulas[index] && formulas[index][0]);
    const rawUrl = /^https?:\/\//i.test(textUrl) ? textUrl : linkUrl || formulaUrl;
    const normalizedUrl = normalizeImageUrl_(rawUrl);

    if (normalizedUrl && normalizedUrl === targetUrl) {
      deleted += 1;
      const targetCell = range.getCell(index + 1, 1);
      const replacement = moveNextUnassignedBackgroundToCell_(sheet, targetCell, rowNumber + 1, lastRow, targetUrl);
      if (replacement) {
        replacements.push({ row: rowNumber, backgroundUrl: replacement });
      } else {
        targetCell.clearContent();
      }
      return;
    }
  });

  return { ok: true, deleted, replacements };
}

function setFixedBackgroundMode(enabled, sheetName) {
  const sheet = getTargetSheet_(sheetName);
  const fixed = true;
  sheet.getRange('J4').setValue(fixed ? 1 : '');
  return { ok: true, fixedBackground: fixed };
}

function setBackgroundProbability(probability, sheetName) {
  const rawValue = String(probability === null || probability === undefined ? '' : probability).trim();
  const parsed = rawValue === '' ? 1 : normalizeProbability_(rawValue);
  const normalized = parsed === null ? 1 : parsed;
  writeDetailSettings_({ '背景表示確率': String(normalized) });
  return { ok: true, backgroundProbability: normalized };
}

function moveNextUnassignedBackgroundToCell_(sheet, targetCell, startRow, lastRow, deletedUrl) {
  for (let row = lastRow; row >= startRow; row -= 1) {
    if (rowHasStudyCard_(sheet, row)) {
      continue;
    }

    const sourceCell = sheet.getRange(row, 9);
    const normalizedUrl = getBackgroundCellUrl_(sourceCell);
    if (!normalizedUrl || normalizedUrl === deletedUrl) {
      continue;
    }

    sourceCell.moveTo(targetCell);
    return normalizedUrl;
  }

  return '';
}

function rowHasStudyCard_(sheet, row) {
  const range = sheet.getRange(row, 1, 1, 2);
  const displayValues = range.getDisplayValues()[0] || [];
  const richTextValues = range.getRichTextValues()[0] || [];
  const formulas = range.getFormulas()[0] || [];

  return displayValues.some((value) => String(value || '').trim()) ||
    richTextValues.some((richText) => String((richText && richText.getLinkUrl()) || '').trim()) ||
    formulas.some((formula) => String(formula || '').trim());
}

function getBackgroundCellUrl_(cell) {
  const textUrl = String(cell.getDisplayValue() || '').trim();
  const linkUrl = richTextLinkUrl_(cell.getRichTextValue());
  const formulaUrl = extractImageFormulaUrl_(cell.getFormula());
  let imgUrl = '';
  try { imgUrl = cellImageUrl_(cell.getValue()); } catch (error) {}
  const rawUrl = /^https?:\/\//i.test(textUrl) ? textUrl : (linkUrl || formulaUrl || imgUrl);
  const normalizedUrl = normalizeImageUrl_(rawUrl);
  return /^https?:\/\//i.test(normalizedUrl) ? normalizedUrl : '';
}

function recordDailyLogin(sheetName) {
  const sheet = getTargetSheet_(sheetName);
  const timezone = Session.getScriptTimeZone();
  const today = Utilities.formatDate(new Date(), timezone, 'yyyy-MM-dd');
  const lastDateCell = sheet.getRange('L2');
  const lastDate = storedDateKey_(lastDateCell, timezone);
  let streak = Number(sheet.getRange('K2').getValue()) || 0;

  if (lastDate === today) {
    // Daily login already recorded: avoid formatting/writing L2 and a full
    // rank scan every time the study page is opened.
    const counters = sheet.getRange('N2:N4').getValues();
    return { ok: true, streak, today, stats: {
      todayPlayCount: Number(counters[0][0]) || 0,
      totalPlayCount: Number(counters[2][0]) || 0,
    } };
  }

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = Utilities.formatDate(yesterday, timezone, 'yyyy-MM-dd');
  streak = lastDate === yesterdayKey ? streak + 1 : 1;

  ensureStatsLabels_(sheet);
  sheet.getRange('K2').setValue(streak);
  lastDateCell.setNumberFormat('@').setValue(today);
  sheet.getRange('N2').setValue(0);
  const stats = updateSheetStats_(sheet);

  return { ok: true, streak, today, stats };
}

function recordCardPlay(sheetName, row) {
  const lock = LockService.getDocumentLock();
  lock.waitLock(5000);
  try {
    const sheet = getTargetSheet_(sheetName);
    const timezone = Session.getScriptTimeZone();
    const today = Utilities.formatDate(new Date(), timezone, 'yyyy-MM-dd');
    const lastDate = storedDateKey_(sheet.getRange('L2'), timezone);
    if (lastDate !== today) recordDailyLogin(sheetName);
    const targetRow = Number(row);
    if (Number.isInteger(targetRow) && targetRow > 0 && targetRow <= sheet.getLastRow()) {
      ensureStudyDate_(sheet, targetRow);
    }

    // Read/write both counters together. Do not rewrite static headers,
    // today's date or rescan all ranks for each single card viewed.
    const counterRange = sheet.getRange('N2:N4');
    const counters = counterRange.getValues();
    const todayCount = (Number(counters[0][0]) || 0) + 1;
    const totalCount = (Number(counters[2][0]) || 0) + 1;
    counters[0][0] = todayCount;
    counters[2][0] = totalCount;
    counterRange.setValues(counters);
    return { ok: true, today, todayPlayCount: todayCount, totalPlayCount: totalCount };
  } finally {
    lock.releaseLock();
  }
}

function addStudyCard(sheetName, question, answer, comments) {
  const nextQuestion = String(question == null ? '' : question).trim();
  const nextAnswer = String(answer == null ? '' : answer).trim();
  if (!nextQuestion || !Array.isArray(comments) || comments.length !== 3) {
    throw new Error('問題と3件のコメント欄が必要です');
  }
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sheet) throw new Error('追加先の教材が見つかりません');
  const nextComments = comments.map((value) => String(value == null ? '' : value).trim());
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const lastRow = sheet.getLastRow();
    const values = lastRow ? sheet.getRange(1, 1, lastRow, 7).getDisplayValues() : [];
    let row = 1;
    for (let index = values.length - 1; index >= 0; index -= 1) {
      if (values[index].some((value) => String(value).trim())) {
        row = index + 2;
        break;
      }
    }
    const requiredRows = Math.max(row, 4);
    const maxRows = sheet.getMaxRows();
    if (requiredRows > maxRows) sheet.insertRowsAfter(maxRows, requiredRows - maxRows);
    const textValue = (text) => text.startsWith('=') ? "'" + text : text;
    sheet.getRange(row, 1, 1, 7).setValues([[
      textValue(nextQuestion), textValue(nextAnswer), studyToday_(), 'C', ...nextComments.map(textValue),
    ]]);
    sheet.getRange(row, 16, 1, 2).setValues([[0, 0]]);
    updateSheetStats_(sheet);
    return { ok: true, item: {
      row, sheetName: sheet.getName(), question: nextQuestion, answer: nextAnswer, registeredDate: studyToday_(),
      comments: nextComments.filter(Boolean), commentCells: nextComments, rank: 'C',
    } };
  } finally {
    lock.releaseLock();
  }
}

function bulkAddStudyCards(sheetName, entries) {
  if (!Array.isArray(entries) || !entries.length) {
    throw new Error('追加するカードを入力してください');
  }
  const cleaned = entries
    .map((entry) => {
      const q = String(entry && entry.question != null ? entry.question : '').trim();
      const a = String(entry && entry.answer != null ? entry.answer : '').trim();
      const rawComments = Array.isArray(entry && entry.comments) ? entry.comments : [];
      const comments = [0, 1, 2].map((i) => String(rawComments[i] != null ? rawComments[i] : '').trim());
      return { q, a, comments };
    })
    .filter((entry) => entry.q);
  if (!cleaned.length) {
    throw new Error('有効なカードが見つかりません（表が空の行は追加できません）');
  }
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sheet) throw new Error('追加先の教材が見つかりません');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const lastRow = sheet.getLastRow();
    const values = lastRow ? sheet.getRange(1, 1, lastRow, 7).getDisplayValues() : [];
    let startRow = 1;
    for (let index = values.length - 1; index >= 0; index -= 1) {
      if (values[index].some((value) => String(value).trim())) {
        startRow = index + 2;
        break;
      }
    }
    const endRow = startRow + cleaned.length - 1;
    const requiredRows = Math.max(endRow, 4);
    const maxRows = sheet.getMaxRows();
    if (requiredRows > maxRows) sheet.insertRowsAfter(maxRows, requiredRows - maxRows);
    const today = studyToday_();
    const textValue = (text) => text.startsWith('=') ? "'" + text : text;
    const agValues = cleaned.map((c) => [
      textValue(c.q), textValue(c.a), today, 'C', ...c.comments.map(textValue),
    ]);
    const pqValues = cleaned.map(() => [0, 0]);
    sheet.getRange(startRow, 1, cleaned.length, 7).setValues(agValues);
    sheet.getRange(startRow, 16, cleaned.length, 2).setValues(pqValues);
    updateSheetStats_(sheet);
    const items = cleaned.map((c, idx) => ({
      row: startRow + idx,
      sheetName: sheet.getName(),
      question: c.q,
      answer: c.a,
      registeredDate: today,
      comments: c.comments.filter(Boolean),
      commentCells: c.comments,
      rank: 'C',
    }));
    return { ok: true, added: items.length, items };
  } finally {
    lock.releaseLock();
  }
}

function updateStudyCardText(row, sheetName, question, answer, expectedQuestion, expectedAnswer, comments, expectedComments) {
  const targetRow = Number(row);
  const nextQuestion = String(question == null ? '' : question).trim();
  const nextAnswer = String(answer == null ? '' : answer).trim();
  if (!Number.isInteger(targetRow) || targetRow < 1 || !nextQuestion) {
    throw new Error('問題のテキストと有効な行番号が必要です');
  }
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sheet || targetRow > sheet.getLastRow()) throw new Error('カードが見つかりません');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const range = sheet.getRange(targetRow, 1, 1, 2);
    const current = range.getDisplayValues()[0];
    if (current[0].trim() !== String(expectedQuestion).trim()
      || current[1].trim() !== String(expectedAnswer).trim()) {
      throw new Error('カードが変更されています。教材を開き直してください');
    }
    const commentRange = sheet.getRange(targetRow, 5, 1, 3);
    let nextComments = null;
    if (Array.isArray(comments)) {
      if (comments.length !== 3 || !Array.isArray(expectedComments) || expectedComments.length !== 3) {
        throw new Error('コメント欄は3件必要です');
      }
      const currentComments = commentRange.getDisplayValues()[0];
      if (currentComments.some((text, index) => text.trim() !== String(expectedComments[index] || '').trim())) {
        throw new Error('コメントが変更されています。教材を開き直してください');
      }
      nextComments = comments.map((text) => String(text == null ? '' : text).trim());
    }
    // Store user-entered content as text, including strings beginning with '='.
    range.setValues([[nextQuestion, nextAnswer].map((text) => text.startsWith('=') ? "'" + text : text)]);
    if (nextComments) {
      commentRange.setValues([nextComments.map((text) => text.startsWith('=') ? "'" + text : text)]);
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// C列は初回学習日（登録日）。有効な既存日付を維持し、旧回数や不正な値だけ補完する。
function studyToday_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function validStudyDate_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]') return !isNaN(value.getTime());
  if (typeof value !== 'string') return false;
  const match = value.trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (!match) return false;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return year >= 1900 && year <= 9999 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function ensureStudyDate_(sheet, row) {
  // A:C in one read covers the card check and the date check.
  const values = sheet.getRange(row, 1, 1, 3).getValues()[0];
  if (!values.slice(0, 2).some((value) => String(value || '').trim()) && !rowHasStudyCard_(sheet, row)) return false;
  if (!validStudyDate_(values[2])) sheet.getRange(row, 3).setValue(studyToday_());
  return true;
}

// Compatibility for an older browser still calling the former counter API.
function updateStudySkip(row, sheetName) {
  const sheet = getTargetSheet_(sheetName);
  const targetRow = Number(row);
  if (!Number.isInteger(targetRow) || targetRow < 1 || targetRow > sheet.getLastRow()) return { ok: false };
  return { ok: ensureStudyDate_(sheet, targetRow), row: targetRow };
}

function decrementAllStudyCounts(sheetName) {
  // Legacy clients must never decrement dates in C.
  return { ok: true, updated: 0 };
}

function updateStudyRank(row, rank, sheetName, promotionCount, promotionTarget, gradeChanged) {
  const targetRow = Number(row);
  const targetRank = normalizeRank_(rank);

  if (!targetRow || targetRow < 1) {
    return { ok: false, message: 'invalid row.' };
  }

  const sheet = getTargetSheet_(sheetName);
  // Ordinary Good presses only update counters; skip the rank write and full
  // statistics scan until the grade actually changes.
  if (gradeChanged !== false) {
    sheet.getRange(targetRow, 4).setValue(gradeFromRank_(targetRank));
  }
  sheet.getRange(targetRow, 16, 1, 2).setValues([[
    Math.max(0, Math.floor(Number(promotionCount) || 0)),
    targetRank <= 1 ? 0 : 1,
  ]]);
  if (gradeChanged === false) return { ok: true, row: targetRow, rank: targetRank };
  const stats = updateSheetStats_(sheet);

  return { ok: true, row: targetRow, rank: targetRank, stats };
}

function parseShortcutParams_(e) {
  const params = Object.assign({}, e && e.parameter ? e.parameter : {});
  const body = String(e && e.postData && e.postData.contents || '').trim();

  if (!body) {
    return params;
  }

  try {
    const parsed = JSON.parse(body);
    if (Array.isArray(parsed)) {
      if (!params.data1) params.data1 = JSON.stringify(parsed);
      return params;
    }
    if (parsed && typeof parsed === 'object') {
      Object.keys(parsed).forEach((key) => {
        if (params[key] === undefined) params[key] = parsed[key];
      });
      return params;
    }
  } catch (error) {
    if (!params.data1 && /^\[[\s\S]*\]$/.test(body)) {
      params.data1 = body;
    }
  }

  return params;
}

function hasShortcutData_(params) {
  return Boolean(params && (params.data1 || params.question));
}

function addShortcutItem_(params) {
  const shortcutList = parseShortcutList_(params.data1);
  if (shortcutList) {
    const sheet = getOrCreateSheet_('進行中');
    appendAfterLastValueInColumnA_(sheet, shortcutList);
    const stats = updateSheetStats_(sheet);

    return jsonResponse_({
      ok: true,
      message: 'added to 進行中.',
      row: shortcutList,
      stats,
    });
  }

  const sheet = getTargetSheet_(params.sheet || params.data0);
  const question = String(params.question || params.data1 || '').trim();
  const answer = String(params.answer || params.data2 || '').trim();
  const rank = normalizeRank_(params.rank || params.level || params.dataRank || params.data5 || 3);
  const comments = collectShortcutComments_(params);

  if (!question) {
    return jsonResponse_({
      ok: false,
      message: 'question or data1 is required.',
    });
  }

  const addedRow = appendAfterLastValueInColumnA_(sheet, [question, answer, '', gradeFromRank_(rank)].concat(comments));
  sheet.getRange(addedRow, 16, 1, 2).setValues([[0, 0]]);
  const stats = updateSheetStats_(sheet);

  return jsonResponse_({
    ok: true,
    message: 'added.',
    item: {
      question,
      answer,
      comments,
      rank,
    },
    stats,
  });
}

function parseShortcutList_(value) {
  if (Array.isArray(value)) {
    return normalizeShortcutRow_(value);
  }

  let text = String(value || '').trim();
  if (!text) {
    return null;
  }

  text = text
    .replace(/^```(?:[\w-]+)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const jsonList = parseJsonShortcutList_(text);
  if (jsonList) {
    return jsonList;
  }

  text = text.replace(/^\[/, '').replace(/\]$/, '').trim();

  const labeledList = parseLabeledShortcutList_(text);
  if (labeledList) {
    return labeledList;
  }

  const cleanLine = (line) => String(line || '')
    .replace(/^\s*[-*]\s*/, '')
    .replace(/^\s*\d+[.)]\s*/, '')
    .trim();
  const lines = text
    .split(/\r?\n/)
    .map(cleanLine)
    .filter(Boolean);

  if (lines.length === 7) {
    return normalizeShortcutRow_(lines);
  }

  const dotParts = text
    .split(/\s*[.]\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (dotParts.length >= 7) {
    return normalizeShortcutRow_(dotParts);
  }

  const tabParts = text
    .split(/\t|\s*\|\s*|,/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (tabParts.length >= 7) {
    return normalizeShortcutRow_(tabParts);
  }

  return null;
}

function parseJsonShortcutList_(text) {
  const value = String(text || '').trim();
  const start = value.indexOf('[');
  const end = value.lastIndexOf(']');
  if (start < 0 || end <= start) {
    return null;
  }

  try {
    const parsed = JSON.parse(value.slice(start, end + 1));
    return Array.isArray(parsed) ? normalizeShortcutRow_(parsed) : null;
  } catch (error) {
    return null;
  }
}

function normalizeShortcutRow_(values) {
  if (!Array.isArray(values) || values.length < 7) {
    return null;
  }

  const row = values.slice(0, 6).map((item) => String(item || '').trim());
  row.push(values.slice(6).map((item) => String(item || '').trim()).filter(Boolean).join('\n'));
  return row;
}

function parseLabeledShortcutList_(text) {
  const value = String(text || '').trim();
  if (!value) {
    return null;
  }

  const question = labeledSection_(value, ['\u554f\u984c'], ['\u7b54\u3048']);
  const answerAndRanks = labeledSection_(value, ['\u7b54\u3048'], ['\u89e3\u8aac']);
  const explanation = labeledSection_(value, ['\u89e3\u8aac'], ['\u4f55\u5e74\u306e\u8a71\u304b']);
  const year = labeledSection_(value, ['\u4f55\u5e74\u306e\u8a71\u304b'], ['\u95a2\u9023\u5358\u8a9e']);
  const related = labeledSection_(value, ['\u95a2\u9023\u5358\u8a9e'], []);

  if (!question || !answerAndRanks || !explanation || !year || !related) {
    return null;
  }

  const rankMatch = answerAndRanks.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*$/);
  let answer = answerAndRanks;
  let history = '0';
  let rank = '2';

  if (rankMatch) {
    answer = answerAndRanks.slice(0, rankMatch.index).trim();
    const rankParts = rankMatch[1].split('.');
    history = rankParts[0] || '0';
    rank = rankParts[1] || rankParts[0] || '2';
  }

  return [
    cleanupShortcutField_(question),
    cleanupShortcutField_(answer),
    cleanupShortcutField_(history),
    cleanupShortcutField_(rank),
    cleanupShortcutField_(explanation),
    cleanupShortcutField_(year),
    cleanupShortcutField_(related),
  ];
}

function labeledSection_(text, startLabels, endLabels) {
  const startPattern = startLabels.map(escapeRegExp_).join('|');
  const endPattern = endLabels.map(escapeRegExp_).join('|');
  const pattern = endPattern
    ? new RegExp('(?:^|\\s)(?:' + startPattern + ')\\s*[:\uff1a]\\s*([\\s\\S]*?)(?=\\s*(?:' + endPattern + ')\\s*[:\uff1a])')
    : new RegExp('(?:^|\\s)(?:' + startPattern + ')\\s*[:\uff1a]\\s*([\\s\\S]*)$');
  const match = String(text || '').match(pattern);
  return match ? match[1].trim() : '';
}

function cleanupShortcutField_(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp_(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collectShortcutComments_(params) {
  const comments = [];
  const pushComment = (value) => {
    const comment = String(value || '').trim();
    if (comment) {
      comments.push(comment);
    }
  };

  pushComment(params.comment);
  if (params.comments) {
    String(params.comments)
      .split(/\r?\n|\|\|/)
      .forEach(pushComment);
  }

  Object.keys(params)
    .filter((key) => /^comment\d+$/.test(key))
    .sort((a, b) => Number(a.replace('comment', '')) - Number(b.replace('comment', '')))
    .forEach((key) => pushComment(params[key]));

  Object.keys(params)
    .filter((key) => /^data\d+$/.test(key))
    .sort((a, b) => Number(a.replace('data', '')) - Number(b.replace('data', '')))
    .forEach((key) => {
      const index = Number(key.replace('data', ''));
      if (index === 3 || index === 4 || index >= 6) {
        pushComment(params[key]);
      }
    });

  return comments;
}

function getTargetSheet_(sheetName) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (sheetName && !isSystemSheetName_(sheetName)) {
    const named = spreadsheet.getSheetByName(sheetName);
    if (named) return named;
  }
  const active = spreadsheet.getActiveSheet();
  if (active && !isSystemSheetName_(active.getName())) return active;
  return spreadsheet.getSheets().find((s) => !isSystemSheetName_(s.getName())) || active;
}

function getOrCreateSheet_(sheetName) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  return spreadsheet.getSheetByName(sheetName) || spreadsheet.insertSheet(sheetName);
}

function appendAfterLastValueInColumnA_(sheet, rowValues) {
  const lastRow = Math.max(sheet.getLastRow(), 1);
  const values = sheet.getRange(1, 1, lastRow, Math.max(sheet.getLastColumn(), 10)).getDisplayValues();
  let targetRow = 1;

  for (let index = values.length - 1; index >= 0; index -= 1) {
    if (values[index].some((value) => String(value || '').trim())) {
      targetRow = index + 2;
      break;
    }
  }

  rowValues = rowValues.slice();
  rowValues[2] = studyToday_();
  sheet.getRange(targetRow, 1, 1, rowValues.length).setValues([rowValues]);
  return targetRow;
}

function ensureStatsLabels_(sheet) {
  sheet.getRange('K1').setValue('ログイン日数');
  sheet.getRange('L1').setValue('最終ログイン');
  sheet.getRange('M1').setValue('平均理解度');
  sheet.getRange('N1').setValue('今日のプレイ枚数');
  sheet.getRange('N3').setValue('総プレイ枚数');
  sheet.getRange('O1').setValue('ランク1表示率');
}

function updateSheetStats_(sheet) {
  const lastRow = sheet.getLastRow();
  let sum = 0;
  let count = 0;

  if (lastRow >= 1) {
    const values = sheet.getRange(1, 1, lastRow, 4).getDisplayValues();
    values.forEach((row, index) => {
      const hasCardContent = String(row[0] || row[1] || '').trim();
      if (hasCardContent) {
        sum += normalizeRank_(row[3]);
        count += 1;
      }
    });
  }

  const averageRank = count > 0 ? Math.round((sum / count) * 100000000) / 100000000 : '';
  if (averageRank === '') {
    sheet.getRange('M2').clearContent();
  } else {
    sheet.getRange('M2').setValue(averageRank);
  }

  const todayPlayCount = Number(sheet.getRange('N2').getValue()) || 0;
  const totalPlayCount = Number(sheet.getRange('N4').getValue()) || 0;

  return {
    averageRank,
    todayPlayCount,
    totalPlayCount,
  };
}

function storedDateKey_(range, timezone) {
  const value = range.getValue();
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, timezone, 'yyyy-MM-dd');
  }

  const text = String(range.getDisplayValue() || value || '').trim();
  if (!text) {
    return '';
  }

  const normalized = text.replace(/[\/.]/g, '-');
  const match = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!match) {
    return text;
  }

  return [
    match[1],
    String(match[2]).padStart(2, '0'),
    String(match[3]).padStart(2, '0'),
  ].join('-');
}

// D列はA〜Cの文字ランクです。旧ランク（S〜E）は読み込み時にA〜Cへ移行します。
const RANK_GRADE_VALUES_ = { S: 1, A: 1, B: 2, C: 3, D: 3, E: 3 };
const RANK_NOTE_PREFIX_ = 'StudyShorts numeric rank: ';

function gradeFromRank_(value) {
  const rank = normalizeRank_(value);
  return rank <= 1 ? 'A' : rank <= 2 ? 'B' : 'C';
}

function normalizeRank_(value, note) {
  const text = String(value == null ? '' : value).trim().toUpperCase();
  if (Object.prototype.hasOwnProperty.call(RANK_GRADE_VALUES_, text)) {
    return RANK_GRADE_VALUES_[text];
  }
  // Convert legacy numeric grades to the nearest defined letter band.
  const numeric = Number(value);
  const legacy = Number.isFinite(numeric) && numeric >= 1
    ? Math.min(3, Math.max(1, Math.round(numeric))) : 3;
  return RANK_GRADE_VALUES_[gradeFromNumericRank_(legacy)];
}

function gradeFromNumericRank_(rank) {
  return rank <= 1 ? 'A' : rank <= 2 ? 'B' : 'C';
}

function rankNote_(oldNote, rank) {
  const withoutRank = String(oldNote || '')
    .replace(/(?:^|\n)StudyShorts numeric rank: \d(?:\.\d)?(?=\n|$)/g, '')
    .replace(/^\n|\n$/g, '');
  return withoutRank;
}

function ensureLetterRanks_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 1) return;
  const range = sheet.getRange(1, 1, lastRow, 4);
  const values = range.getDisplayValues();
  const fixes = [];
  values.forEach((row, index) => {
    if (!String(row[0] || row[1] || '').trim()) return;
    const existing = String(row[3] || '').trim().toUpperCase();
    if (Object.prototype.hasOwnProperty.call(RANK_GRADE_VALUES_, existing)) return;
    fixes.push({ row: index + 1, grade: gradeFromRank_(row[3]) });
  });
  // Batch neighboring legacy rows to avoid one Sheets API write per card.
  let start = 0;
  while (start < fixes.length) {
    let end = start + 1;
    while (end < fixes.length && fixes[end].row === fixes[end - 1].row + 1) end += 1;
    sheet.getRange(fixes[start].row, 4, end - start, 1)
      .setValues(fixes.slice(start, end).map((fix) => [fix.grade]));
    start = end;
  }
}

function syncStudyImagesForSheets(sheetNames) {
  const names = normalizeSheetNameList_(sheetNames);
  const targets = names.length ? names : [getTargetSheet_().getName()];
  const results = targets.map((name) => {
    const sheet = getTargetSheet_(name);
    ensureLetterRanks_(sheet); // Migrate old numeric D cells after first paint.
    const result = syncDriveFolderImagesToSheet_(sheet);
    return Object.assign({ sheetName: name }, result);
  });
  return {
    added: results.reduce((sum, result) => sum + Number(result.added || 0), 0),
    removed: results.reduce((sum, result) => sum + Number(result.removed || 0), 0),
    results,
  };
}

function syncDriveFolderImagesToSheet_(sheet) {
  const lastRow = sheet.getLastRow();
  const folderIds = getDriveFolderIds_(sheet, lastRow);
  const errors = [];
  const currentFileIds = {};
  let imageCount = 0;
  let added = 0;
  let removed = 0;

  if (folderIds.length === 0) {
    return { folderCount: 0, imageCount: 0, added: 0, removed: 0, errors };
  }

  const existing = getExistingImageRows_(sheet);

  folderIds.forEach((folderId) => {
    try {
      const folder = DriveApp.getFolderById(folderId);
      const files = folder.getFiles();

      while (files.hasNext()) {
        const file = files.next();
        if (!isDriveStudyFile_(file)) {
          continue;
        }

        imageCount += 1;
        const fileId = file.getId();
        currentFileIds[fileId] = true;
        const name = file.getName() || 'Drive image';
        const imageUrl = driveFileImageUrl_(fileId);
        const existingFileRow = existing.byFileId[fileId] || 0;
        const existingNameRow = existing.byName[name] || 0;
        const existingRow = existingFileRow ||
          (existingNameRow && existing.driveRows[existingNameRow] ? existingNameRow : 0);

        if (existingRow) {
          // Existing links are already synced. Rewriting every rich-text cell
          // on every read was a major source of Drive/Sheets latency.
          existing.byFileId[fileId] = existingRow;
          existing.byName[name] = existingRow;
          continue;
        }

        const row = sheet.getLastRow() + 1;
        sheet.getRange(row, 1, 1, 4).setValues([[name, name, studyToday_(), 'C']]);
        setLinkedCell_(sheet.getRange(row, 1), name, imageUrl);
        setLinkedCell_(sheet.getRange(row, 2), name, imageUrl);
        existing.byFileId[fileId] = row;
        existing.byName[name] = row;
        added += 1;
      }
    } catch (error) {
      errors.push({
        folderId,
        message: String(error && error.message || error),
      });
    }
  });

  if (errors.length === 0) {
    removed = removeStaleDriveRows_(sheet, existing, currentFileIds);
  }

  return {
    folderCount: folderIds.length,
    imageCount,
    added,
    removed,
    errors,
  };
}

function getExistingImageRows_(sheet) {
  const lastRow = sheet.getLastRow();
  const result = { byFileId: {}, byName: {}, driveRows: {}, manualFileIds: {} };

  if (lastRow < 1) {
    return result;
  }

  const range = sheet.getRange(1, 1, lastRow, 2);
  const displayValues = range.getDisplayValues();
  const richTextValues = range.getRichTextValues();
  const formulas = range.getFormulas();

  displayValues.forEach((row, index) => {
    const rowNumber = index + 1;
    const name = String(row[0] || row[1] || '').trim();
    if (name && !result.byName[name]) {
      result.byName[name] = rowNumber;
    }

    const rowFileIds = [];
    for (let column = 0; column < 2; column += 1) {
      const richText = richTextValues[index] && richTextValues[index][column];
      const linkUrl = String((richText && richText.getLinkUrl()) || '').trim();
      const textUrl = String(row[column] || '').trim();
      const formulaUrl = extractImageFormulaUrl_(formulas[index] && formulas[index][column]);
      const fileId = extractDriveFileId_(textUrl) ||
        extractDriveFileId_(linkUrl) ||
        extractDriveFileId_(formulaUrl);
      if (fileId && !result.byFileId[fileId]) {
        result.byFileId[fileId] = rowNumber;
      }
      if (fileId) {
        rowFileIds.push(fileId);
      }
    }

    const isSyncedDriveRow = rowFileIds.length > 0 && rowFileIds.every((fileId) => fileId === rowFileIds[0]);
    if (isSyncedDriveRow) {
      const question = String(row[0] || '').trim();
      const answer = String(row[1] || '').trim();
      if (question && question === answer) {
        result.driveRows[rowNumber] = rowFileIds[0];
      }
    }

    if (!result.driveRows[rowNumber]) {
      rowFileIds.forEach((fileId) => {
        result.manualFileIds[fileId] = rowNumber;
      });
    }
  });

  return result;
}

function removeStaleDriveRows_(sheet, existing, currentFileIds) {
  const rowsToDelete = Object.keys(existing.driveRows)
    .map((row) => Number(row))
    .filter((row) => {
      const fileId = existing.driveRows[row];
      return row > 0 && (!currentFileIds[fileId] || existing.manualFileIds[fileId]);
    })
    .sort((a, b) => b - a);

  rowsToDelete.forEach((row) => sheet.deleteRow(row));
  return rowsToDelete.length;
}

function setLinkedCell_(range, text, url) {
  range.setRichTextValue(
    SpreadsheetApp.newRichTextValue()
      .setText(String(text || 'Drive image'))
      .setLinkUrl(url)
      .build()
  );
}

// Read both card columns once instead of making four sets of rich-text/formula
// calls for question image, answer image, and their Drive links.
function getCardMedia_(sheet, lastRow, displayedValues) {
  const range = sheet.getRange(1, 1, lastRow, 2);
  const values = displayedValues || range.getDisplayValues();
  const rich = range.getRichTextValues();
  const formulas = range.getFormulas();
  const result = {
    questionImages: [], answerImages: [],
    questionDriveUrls: [], answerDriveUrls: [],
  };
  values.forEach((row, index) => {
    for (let column = 0; column < 2; column += 1) {
      const textUrl = String(row[column] || '').trim();
      const richText = rich[index] && rich[index][column];
      const linkUrl = String((richText && richText.getLinkUrl()) || '').trim();
      const formulaUrl = extractImageFormulaUrl_(formulas[index] && formulas[index][column]);
      const fileId = extractDriveFileId_(textUrl) ||
        extractDriveFileId_(linkUrl) || extractDriveFileId_(formulaUrl);
      const url = fileId ? driveFileImageUrl_(fileId)
        : (/^https?:\/\//i.test(textUrl) ? textUrl : linkUrl || formulaUrl);
      const image = fileId ? url : (isImageLikeUrl_(url) ? normalizeImageUrl_(url) : '');
      result[column === 0 ? 'questionImages' : 'answerImages'].push(image);
      result[column === 0 ? 'questionDriveUrls' : 'answerDriveUrls']
        .push(fileId ? driveFileOpenUrl_(fileId) : '');
    }
  });
  return result;
}

function getQuestionImageUrls_(sheet, lastRow) {
  return getColumnImageUrls_(sheet, lastRow, 1);
}

function getAnswerImageUrls_(sheet, lastRow) {
  return getColumnImageUrls_(sheet, lastRow, 2);
}

function getQuestionDriveUrls_(sheet, lastRow) {
  return getColumnDriveUrls_(sheet, lastRow, 1);
}

function getAnswerDriveUrls_(sheet, lastRow) {
  return getColumnDriveUrls_(sheet, lastRow, 2);
}

function getColumnImageUrls_(sheet, lastRow, column) {
  if (lastRow < 1) {
    return [];
  }

  const range = sheet.getRange(1, column, lastRow, 1);
  const displayValues = range.getDisplayValues();
  const richTextValues = range.getRichTextValues();
  const formulas = range.getFormulas();

  return displayValues.map((row, index) => {
    const textUrl = String(row[0] || '').trim();
    const richText = richTextValues[index] && richTextValues[index][0];
    const linkUrl = String((richText && richText.getLinkUrl()) || '').trim();
    const formulaUrl = extractImageFormulaUrl_(formulas[index] && formulas[index][0]);
    const fileId = extractDriveFileId_(textUrl) ||
      extractDriveFileId_(linkUrl) ||
      extractDriveFileId_(formulaUrl);
    if (fileId) {
      return driveFileImageUrl_(fileId);
    }

    const url = /^https?:\/\//i.test(textUrl) ? textUrl : linkUrl || formulaUrl;
    return isImageLikeUrl_(url) ? normalizeImageUrl_(url) : '';
  });
}

function getColumnDriveUrls_(sheet, lastRow, column) {
  if (lastRow < 1) {
    return [];
  }

  const range = sheet.getRange(1, column, lastRow, 1);
  const displayValues = range.getDisplayValues();
  const richTextValues = range.getRichTextValues();
  const formulas = range.getFormulas();

  return displayValues.map((row, index) => {
    const textUrl = String(row[0] || '').trim();
    const richText = richTextValues[index] && richTextValues[index][0];
    const linkUrl = String((richText && richText.getLinkUrl()) || '').trim();
    const formulaUrl = extractImageFormulaUrl_(formulas[index] && formulas[index][0]);
    const fileId = extractDriveFileId_(textUrl) ||
      extractDriveFileId_(linkUrl) ||
      extractDriveFileId_(formulaUrl);
    return fileId ? driveFileOpenUrl_(fileId) : '';
  });
}

function getDriveFolderImageItems_(sheet, lastRow) {
  const folderIds = getDriveFolderIds_(sheet, lastRow);
  const items = [];
  const errors = [];

  folderIds.forEach((folderId) => {
    try {
      const folder = DriveApp.getFolderById(folderId);
      const files = folder.getFiles();

      while (files.hasNext()) {
        const file = files.next();
        if (!isDriveStudyFile_(file)) {
          continue;
        }

        const imageUrl = driveFileImageUrl_(file.getId());
        const driveUrl = driveFileOpenUrl_(file.getId());
        items.push({
          row: 0,
          id: `drive-${file.getId()}`,
          question: file.getName() || 'Drive image',
          questionImageUrl: imageUrl,
          questionDriveUrl: driveUrl,
          answer: imageUrl,
          answerImageUrl: imageUrl,
          answerDriveUrl: driveUrl,
          comments: [],
          skip: 0,
          rank: 3,
          driveFileId: file.getId(),
        });
      }
    } catch (error) {
      errors.push({
        folderId,
        message: String(error && error.message || error),
      });
    }
  });

  return {
    items,
    folderCount: folderIds.length,
    errors,
  };
}

function isDriveStudyFile_(file) {
  const mimeType = String(file.getMimeType() || '').toLowerCase();
  const name = String(file.getName() || '').toLowerCase();
  return mimeType.startsWith('image/') ||
    mimeType === 'application/pdf' ||
    /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|pdf)$/i.test(name);
}

function getDriveFolderIds_(sheet, lastRow) {
  if (lastRow < 2) {
    return [];
  }

  const range = sheet.getRange(2, 8, lastRow - 1, 1);
  const displayValues = range.getDisplayValues();
  const richTextValues = range.getRichTextValues();
  const ids = [];

  displayValues.forEach((row, index) => {
    const text = String(row[0] || '').trim();
    const richText = richTextValues[index] && richTextValues[index][0];
    const linkUrl = String((richText && richText.getLinkUrl()) || '').trim();
    const id = extractDriveFolderId_(text) || extractDriveFolderId_(linkUrl);
    if (id && !ids.includes(id)) {
      ids.push(id);
    }
  });

  return ids;
}

function extractDriveFolderId_(value) {
  const text = String(value || '').trim();
  if (!text) return '';

  const folderMatch = text.match(/drive\.google\.com\/drive\/folders\/([^/?#]+)/);
  if (folderMatch) return folderMatch[1];

  const idMatch = text.match(/[?&]id=([^&]+)/);
  if (idMatch) return idMatch[1];

  return /^[A-Za-z0-9_-]{20,}$/.test(text) ? text : '';
}

function driveFileImageUrl_(fileId) {
  return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(fileId) + '&sz=w1200';
}

function driveFileOpenUrl_(fileId) {
  return 'https://drive.google.com/file/d/' + encodeURIComponent(fileId) + '/view';
}

function extractDriveFileId_(url) {
  const value = String(url || '').trim();
  if (!/(drive|docs)\.google\.com|drive\.usercontent\.google\.com/i.test(value)) {
    return '';
  }

  const driveMatch = value.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i) ||
    value.match(/docs\.google\.com\/(?:document|presentation|spreadsheets|drawings)\/d\/([^/?#]+)/i) ||
    value.match(/[?&]id=([^&#]+)/i);
  return driveMatch ? decodeURIComponent(driveMatch[1]) : '';
}

function extractImageFormulaUrl_(formula) {
  const text = String(formula || '');
  const img = text.match(/=IMAGE\(\s*"([^"]+)"/i);
  if (img) return img[1];
  const hyp = text.match(/=HYPERLINK\(\s*"([^"]+)"/i);
  return hyp ? hyp[1] : '';
}

function richTextLinkUrl_(richText) {
  if (!richText) return '';
  const whole = String(richText.getLinkUrl() || '').trim();
  if (whole) return whole;
  if (typeof richText.getRuns === 'function') {
    const runs = richText.getRuns() || [];
    for (let i = 0; i < runs.length; i += 1) {
      const u = String(runs[i]?.getLinkUrl?.() || '').trim();
      if (u) return u;
    }
  }
  return '';
}

function cellImageUrl_(rawValue) {
  try {
    if (rawValue && typeof rawValue === 'object' && typeof rawValue.getContentUrl === 'function') {
      return String(rawValue.getContentUrl() || '').trim();
    }
  } catch (error) {}
  return '';
}

// Use the already loaded display rows and read column I rich links/formulas/cell images once.
function getRowBackgroundUrlsFast_(sheet, lastRow, values) {
  if (lastRow < 1) return [];
  const range = sheet.getRange(1, 9, lastRow, 1);
  const rich = range.getRichTextValues();
  const formulas = range.getFormulas();
  let rawVals = null;
  try { rawVals = range.getValues(); } catch (error) {}
  return values.map((row, index) => {
    const textUrl = String(row[8] || '').trim();
    const linkUrl = richTextLinkUrl_(rich[index]?.[0]);
    const formulaUrl = extractImageFormulaUrl_(formulas[index]?.[0]);
    const imgUrl = rawVals ? cellImageUrl_(rawVals[index]?.[0]) : '';
    const url = /^https?:\/\//i.test(textUrl) ? textUrl : (linkUrl || formulaUrl || imgUrl);
    const result = normalizeImageUrl_(url);
    return /^https?:\/\//i.test(result) ? result : '';
  });
}

function getBackgroundUrls_(sheet, lastRow) {
  if (lastRow < 2) {
    return [];
  }

  const range = sheet.getRange(2, 9, lastRow - 1, 1);
  const displayValues = range.getDisplayValues();
  const richTextValues = range.getRichTextValues();

  return displayValues
    .map((row, index) => {
      const textUrl = String(row[0] || '').trim();
      const richText = richTextValues[index] && richTextValues[index][0];
      const linkUrl = String((richText && richText.getLinkUrl()) || '').trim();

      const url = /^https?:\/\//i.test(textUrl) ? textUrl : linkUrl;
      return normalizeImageUrl_(url);
    })
    .filter((value) => /^https?:\/\//i.test(value));
}

function getRowBackgroundUrls_(sheet, lastRow) {
  if (lastRow < 1) {
    return [];
  }

  const range = sheet.getRange(1, 9, lastRow, 1);
  const displayValues = range.getDisplayValues();
  const richTextValues = range.getRichTextValues();
  const formulas = range.getFormulas();

  return displayValues.map((row, index) => {
    const textUrl = String(row[0] || '').trim();
    const richText = richTextValues[index] && richTextValues[index][0];
    const linkUrl = String((richText && richText.getLinkUrl()) || '').trim();
    const formulaUrl = extractImageFormulaUrl_(formulas[index] && formulas[index][0]);
    const url = /^https?:\/\//i.test(textUrl) ? textUrl : linkUrl || formulaUrl;
    const normalizedUrl = normalizeImageUrl_(url);
    return /^https?:\/\//i.test(normalizedUrl) ? normalizedUrl : '';
  });
}

function isImageLikeUrl_(url) {
  return /^https?:\/\//i.test(String(url || ''));
}

function normalizeImageUrl_(url) {
  const value = String(url || '').trim();
  const driveFileId = extractDriveFileId_(value);
  if (driveFileId) {
    return driveFileImageUrl_(driveFileId);
  }

  return value;
}

function normalizeProbability_(value) {
  const probability = Number(value);
  if (!Number.isFinite(probability)) {
    return null;
  }
  return Math.min(1, Math.max(0, probability));
}

function parseBooleanSetting_(value) {
  if (value === true) return true;
  if (value === false || value === null || value === undefined) return false;
  const text = String(value).trim().toLowerCase();
  if (!text) return false;
  return ['1', 'true', 'on', 'yes', 'fixed', '固定'].includes(text);
}

function jsonResponse_(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

// ------------------------------------------------------------------
// Card image upload (Web/GAS counterpart of api-bridge uploadStudyCardImage)
// ------------------------------------------------------------------

const SHARE_FOLDER_NAME_ = 'StudyShorts';
const DATA_FOLDER_NAME_ = 'study_shorts';
const BG_FOLDER_NAME_ = '背景画像';

function ensureShareFolder_() {
  const it = DriveApp.getFoldersByName(SHARE_FOLDER_NAME_);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(SHARE_FOLDER_NAME_);
}

function ensureDataFolder_() {
  const it = DriveApp.getFoldersByName(DATA_FOLDER_NAME_);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(DATA_FOLDER_NAME_);
}

function ensureBgFolder_() {
  const parent = ensureDataFolder_();
  const it = parent.getFoldersByName(BG_FOLDER_NAME_);
  if (it.hasNext()) return it.next();
  return parent.createFolder(BG_FOLDER_NAME_);
}


// ブラウザから drive.google.com の画像を直接読めない環境（第三者Cookie制限など）向けの
// フォールバック。自分の権限で読み出して data URL で返す。呼ばれた分だけのコストで済む。
function getImageDataUrl(fileId) {
  const id = String(fileId || '').trim();
  if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) return { ok: false, reason: 'id' };
  try {
    const blob = DriveApp.getFileById(id).getBlob();
    const mime = String(blob.getContentType() || '');
    if (mime.indexOf('image/') !== 0) return { ok: false, reason: 'mime' };
    const bytes = blob.getBytes();
    if (bytes.length > 8 * 1024 * 1024) return { ok: false, reason: 'size' };
    return {
      ok: true,
      dataUrl: 'data:' + mime + ';base64,' + Utilities.base64Encode(bytes),
    };
  } catch (error) {
    return { ok: false, reason: String(error && error.message || error) };
  }
}

function listBackgroundImages() {
  const folder = ensureBgFolder_();
  const it = folder.getFiles();
  const files = [];
  while (it.hasNext()) {
    const file = it.next();
    if (file.isTrashed()) continue;
    const mime = String(file.getMimeType() || '');
    if (mime.indexOf('image/') !== 0) continue;
    const id = file.getId();
    const updated = file.getLastUpdated();
    files.push({
      id,
      name: file.getName(),
      modifiedTime: updated ? updated.toISOString() : '',
      url: driveFileImageUrl_(id),
    });
    if (files.length >= 300) break;
  }
  files.sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)));
  return { ok: true, files };
}

function uploadStudyCardImage(mime, base64, folderKey) {
  const safeMime = String(mime || 'image/jpeg').indexOf('image/') === 0 ? String(mime) : 'image/jpeg';
  const b64 = String(base64 || '').replace(/^data:[^;]+;base64,/, '');
  if (!b64) throw new Error('画像データが空です');
  if (b64.length > 13000000) throw new Error('画像が大きすぎます（10MB以下にしてください）');
  const ext = safeMime === 'image/png' ? 'png' : safeMime === 'image/webp' ? 'webp' : 'jpg';
  const blob = Utilities.newBlob(Utilities.base64Decode(b64), safeMime, 'card-' + Date.now() + '.' + ext);
  const folder = folderKey === 'background' ? ensureBgFolder_() : ensureShareFolder_();
  const file = folder.createFile(blob);
  const fileId = file.getId();
  return { ok: true, fileId, url: driveFileImageUrl_(fileId), driveUrl: driveFileOpenUrl_(fileId) };
}

function importImageFromUrl(url, folderKey) {
  const raw = String(url || '').trim();
  if (!/^https?:\/\//i.test(raw)) throw new Error('画像URLを確認してください');
  const driveId = extractDriveFileId_(raw);
  if (driveId) {
    return { ok: true, fileId: driveId, url: driveFileImageUrl_(driveId), driveUrl: driveFileOpenUrl_(driveId) };
  }
  const res = UrlFetchApp.fetch(raw, { muteHttpExceptions: true, followRedirects: true });
  const code = res.getResponseCode();
  if (code < 200 || code >= 300) throw new Error('画像を取得できませんでした（HTTP ' + code + '）');
  const blob = res.getBlob();
  const mime = String(blob.getContentType() || 'image/jpeg');
  if (mime.indexOf('image/') !== 0) throw new Error('画像ファイルではありません');
  if (blob.getBytes().length > 10 * 1024 * 1024) throw new Error('画像が大きすぎます（10MB以下にしてください）');
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const folder = folderKey === 'background' ? ensureBgFolder_() : ensureShareFolder_();
  const file = folder.createFile(blob.setName('net-' + Date.now() + '.' + ext));
  const fileId = file.getId();
  return { ok: true, fileId, url: driveFileImageUrl_(fileId), driveUrl: driveFileOpenUrl_(fileId) };
}
