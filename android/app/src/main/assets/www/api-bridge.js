/*
 * api-bridge.js — google.script.run compatible shim for the Android app.
 *
 * Replaces the Apps Script backend (Code.gs) with direct calls to the
 * Google Sheets API v4 and Drive API v3, using an OAuth access token
 * supplied by the native layer (window.AndroidBridge).
 *
 * Sheet schema (mirrors Code.gs):
 *   A  question (text, rich-text link, or =IMAGE() formula)
 *   B  answer   (same)
 *   C  registered date (yyyy-MM-dd)
 *   D  rank letter: S/A/B/C/D/E
 *   E-G comments x3
 *   H  Drive folder id/url (rows 2+)
 *   I  background image url (text/link/formula)
 *   J2 background probability (0/1), J4 fixed background flag
 *   K2 login streak,        L2 last login date
 *   M2 average rank,        N2 today count, N4 total count
 *   O2 mastered probability (default 0.05)
 *   P,Q promotion count / target per card row
 *   K1..O1,N3 stat labels   (row 1 and row 3 hold stats, not cards)
 *
 * Book-tree layout is stored in a hidden sheet named `studyshorts_config`.
 */
'use strict';

(function () {
  // ------------------------------------------------------------------
  // Native TTS polyfill: expose a speechSynthesis-compatible object backed
  // by Android TextToSpeech so index.html needs no changes.
  // ------------------------------------------------------------------
  if (window.AndroidBridge && typeof window.AndroidBridge.ttsSpeak === 'function') {
    let ttsSeq = 0;
    const ttsPending = new Map();
    class BridgeUtterance {
      constructor(text) {
        this.text = String(text || '');
        this.lang = '';
        this.rate = 1;
        this.voice = null;
        this.onend = null;
        this.onerror = null;
        this.onstart = null;
      }
    }
    window.SpeechSynthesisUtterance = BridgeUtterance;
    window.speechSynthesis = {
      speak(utterance) {
        const id = 'u' + (++ttsSeq);
        ttsPending.set(id, utterance);
        try {
          window.AndroidBridge.ttsSpeak(utterance.text, utterance.lang || 'ja-JP', utterance.rate || 1, id);
          if (utterance.onstart) try { utterance.onstart(); } catch (e) {}
        } catch (e) {
          ttsPending.delete(id);
          if (utterance.onerror) try { utterance.onerror(e); } catch (e2) {}
        }
      },
      cancel() {
        ttsPending.clear();
        try { window.AndroidBridge.ttsCancel(); } catch (e) {}
      },
      pause() { this.cancel(); },
      resume() {},
      getVoices() {
        return [{ lang: 'ja-JP', name: 'Android ja' }, { lang: 'en-US', name: 'Android en' }];
      },
      get speaking() { return ttsPending.size > 0; },
      get pending() { return false; },
      get paused() { return false; },
    };
    window.__ttsOnEnd = function (id) {
      const u = ttsPending.get(id);
      ttsPending.delete(id);
      if (u && u.onend) try { u.onend(); } catch (e) {}
    };
    window.__ttsOnError = function (id) {
      const u = ttsPending.get(id);
      ttsPending.delete(id);
      if (u && u.onerror) try { u.onerror(); } catch (e) {}
    };
  }

  const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets/';
  const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
  const CONFIG_SHEET = 'studyshorts_config';
  const DETAIL_SETTINGS_SHEET = '詳細設定シート';
  const isSystemSheet = (title) => title === CONFIG_SHEET || title === DETAIL_SETTINGS_SHEET;
  const DETAIL_SETTINGS_ROWS = [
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
  const DETAIL_SETTINGS_DESC = Object.fromEntries(DETAIL_SETTINGS_ROWS.map(([k, , d]) => [k, d]));
  const MAX_COL = 17; // A:Q

  const RANK_GRADE_VALUES = { S: 1, A: 1, B: 2, C: 3, D: 3, E: 3 };
  const RANK_NOTE_PREFIX = 'StudyShorts numeric rank: ';

  // ------------------------------------------------------------------
  // Bridge / token
  // ------------------------------------------------------------------
  const bridge = () => window.AndroidBridge;
  const spreadsheetId = () => String(bridge().getSpreadsheetId() || '');

  // ------------------------------------------------------------------
  // Date helpers (uses the device timezone like Session.getScriptTimeZone)
  // ------------------------------------------------------------------
  function studyToday() {
    return formatDate(new Date());
  }
  function formatDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  function yesterdayKey() {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return formatDate(d);
  }
  function serialToDateKey(serial) {
    // Sheets serial: days since 1899-12-30.
    const ms = Math.round(serial * 86400000);
    const d = new Date(Date.UTC(1899, 11, 30) + ms);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  function validStudyDate(v) {
    if (typeof v === 'number' && Number.isFinite(v)) return true;
    if (typeof v !== 'string') return false;
    const m = v.trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (!m) return false;
    const y = Number(m[1]), mo = Number(m[2]), da = Number(m[3]);
    const d = new Date(Date.UTC(y, mo - 1, da));
    return y >= 1900 && y <= 9999 && d.getUTCFullYear() === y && d.getUTCMonth() === mo - 1 && d.getUTCDate() === da;
  }
  function storedDateKey(cell) {
    const uv = cell && cell.userEnteredValue;
    if (uv && typeof uv.numberValue === 'number' && !uv.stringValue) {
      return serialToDateKey(uv.numberValue);
    }
    const text = String((cell && cell.formattedValue) || '').trim();
    if (!text) return '';
    const normalized = text.replace(/[\/.]/g, '-');
    const m = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return text;
    return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  }

  // ------------------------------------------------------------------
  // HTTP helpers
  // ------------------------------------------------------------------
  async function http(url, opts, allowRetry) {
    const token = bridge().getAccessToken();
    if (!token) throw new Error('No access token');
    const headers = Object.assign({ Authorization: 'Bearer ' + token }, (opts && opts.headers) || {});
    const res = await fetch(url, Object.assign({}, opts, { headers }));
    if (res.status === 401 && allowRetry !== false) {
      bridge().refreshAccessToken();
      return http(url, opts, false);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new Error('HTTP ' + res.status + ': ' + text.slice(0, 300));
      err.status = res.status;
      throw err;
    }
    if (res.status === 204) return null;
    const ct = res.headers.get('content-type') || '';
    return ct.includes('json') ? res.json() : res.text();
  }

  function quoteSheetName(name) {
    return "'" + String(name).replace(/'/g, "''") + "'";
  }

  const CELL_FIELDS = 'formattedValue,userEnteredValue,textFormatRuns.format.link,hyperlink,note';
  const SHEET_FIELDS =
    'sheets(properties(sheetId,title,index,hidden,gridProperties),' +
    'data.rowData.values(' + CELL_FIELDS + '))';

  async function sheetsGet(ranges, fields) {
    const qs = ranges.map((r) => 'ranges=' + encodeURIComponent(r)).join('&');
    return http(SHEETS_API + encodeURIComponent(spreadsheetId()) + '?' + qs +
      '&fields=' + encodeURIComponent(fields));
  }
  async function valuesGet(range) {
    return http(SHEETS_API + encodeURIComponent(spreadsheetId()) +
      '/values/' + encodeURIComponent(range) + '?valueRenderOption=FORMATTED_VALUE');
  }
  async function valuesUpdate(range, values, inputOption) {
    return http(SHEETS_API + encodeURIComponent(spreadsheetId()) +
      '/values/' + encodeURIComponent(range) +
      '?valueInputOption=' + (inputOption || 'USER_ENTERED'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values }),
      });
  }
  async function valuesBatchUpdate(updates, inputOption) {
    return http(SHEETS_API + encodeURIComponent(spreadsheetId()) +
      '/values:batchUpdate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valueInputOption: inputOption || 'USER_ENTERED',
          data: updates.map((u) => ({ range: u.range, values: u.values })),
        }),
      });
  }
  async function batchUpdate(requests) {
    return http(SHEETS_API + encodeURIComponent(spreadsheetId()) + ':batchUpdate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests }),
    });
  }
  function escapeDriveQueryValue(v) {
    return String(v || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }
  async function driveList(folderId) {
    const safeId = escapeDriveQueryValue(folderId);
    const q = `'${safeId}' in parents and trashed = false`;
    const base = DRIVE_API + '?q=' + encodeURIComponent(q) +
      '&pageSize=1000&fields=' + encodeURIComponent('files(id,name,mimeType),nextPageToken') +
      '&supportsAllDrives=true&includeItemsFromAllDrives=true';
    const files = [];
    let token = '';
    for (let i = 0; i < 10; i += 1) {
      const data = await http(base + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
      if (data && Array.isArray(data.files)) files.push.apply(files, data.files);
      token = (data && data.nextPageToken) || '';
      if (!token) break;
    }
    return files;
  }

  // ------------------------------------------------------------------
  // Sheet read model: returns normalized rows of cell objects
  // ------------------------------------------------------------------
  let sheetMetaCache = null;
  async function getSheetMeta() {
    const data = await sheetsGet([], 'sheets.properties.sheetId,sheets.properties.title,' +
      'sheets.properties.index,sheets.properties.hidden,sheets.properties.gridProperties');
    return (data.sheets || []).map((s) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
      index: s.properties.index,
      hidden: s.properties.hidden === true,
      rowCount: (s.properties.gridProperties && s.properties.gridProperties.rowCount) || 1000,
    }));
  }
  async function getSheetId(sheetName) {
    const meta = sheetMetaCache || await getSheetMeta();
    const found = meta.find((s) => s.title === sheetName);
    return found ? found.sheetId : null;
  }
  function invalidateMetaCache() { sheetMetaCache = null; }

  function saveRecentSpreadsheet(id, title) {
    try {
      const b = bridge();
      if (!b || typeof b.getRecentSpreadsheets !== 'function' || typeof b.saveRecentSpreadsheets !== 'function') return;
      const list = JSON.parse(b.getRecentSpreadsheets() || '[]');
      const next = [{ id, title: title || id, updatedAt: Date.now() }]
        .concat((Array.isArray(list) ? list : []).filter((x) => x && x.id !== id))
        .slice(0, 10);
      b.saveRecentSpreadsheets(JSON.stringify(next));
    } catch (_) {}
  }

  // Reads `range` and returns { lastRow, rows: [[cell, ...]] } where each
  // row array is dense up to the requested column count.
  async function readRange(sheetName, a1Range) {
    const data = await sheetsGet(
      [quoteSheetName(sheetName) + '!' + a1Range],
      'sheets.data.startRow,sheets.data.startColumn,sheets.data.rowData.values(' + CELL_FIELDS + ')'
    );
    const grid = data.sheets && data.sheets[0] && data.sheets[0].data && data.sheets[0].data[0];
    const startRow = (grid && grid.startRow) || 0;
    const startCol = (grid && grid.startColumn) || 0;
    const rowData = (grid && grid.rowData) || [];
    return { startRow, startCol, rowData };
  }

  // Convenience: whole-sheet A:Q dense grid { cells[row][col], lastRow }
  async function readSheetGrid(sheetName) {
    const { rowData } = await readRange(sheetName, 'A:Q');
    const rows = rowData.map((r) => (r && r.values) || []);
    let lastRow = rows.length;
    while (lastRow > 0 && !rowHasAnyContent(rows[lastRow - 1])) lastRow -= 1;
    return { rows, lastRow };
  }
  function rowHasAnyContent(cells) {
    for (const c of cells) {
      if (!c) continue;
      if (String(c.formattedValue || '').trim()) return true;
      if (cellLink(c)) return true;
      if (cellFormula(c)) return true;
    }
    return false;
  }
  function cellDisplay(cell) {
    return String((cell && cell.formattedValue) || '');
  }
  function cellFormula(cell) {
    return String((cell && cell.userEnteredValue && cell.userEnteredValue.formulaValue) || '');
  }
  function cellLink(cell) {
    if (!cell) return '';
    if (cell.hyperlink) return String(cell.hyperlink);
    const runs = cell.textFormatRuns || [];
    for (const run of runs) {
      const uri = run && run.format && run.format.link && run.format.link.uri;
      if (uri) return String(uri);
    }
    return '';
  }
  function cellRawValue(cell) {
    const uv = cell && cell.userEnteredValue;
    if (!uv) return '';
    if (uv.stringValue !== undefined) return uv.stringValue;
    if (uv.numberValue !== undefined) return uv.numberValue;
    if (uv.boolValue !== undefined) return uv.boolValue;
    return '';
  }

  // ------------------------------------------------------------------
  // URL helpers (ported from Code.gs)
  // ------------------------------------------------------------------
  function extractDriveFileId(url) {
    const value = String(url || '').trim();
    if (!/(drive|docs)\.google\.com|drive\.usercontent\.google\.com/i.test(value)) return '';
    const m = value.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i) ||
      value.match(/docs\.google\.com\/(?:document|presentation|spreadsheets|drawings)\/d\/([^/?#]+)/i) ||
      value.match(/[?&]id=([^&#]+)/i);
    return m ? decodeURIComponent(m[1]) : '';
  }
  function extractDriveFolderId(value) {
    const text = String(value || '').trim();
    if (!text) return '';
    const folderMatch = text.match(/drive\.google\.com\/drive\/folders\/([^/?#]+)/);
    if (folderMatch) return folderMatch[1];
    const idMatch = text.match(/[?&]id=([^&]+)/);
    if (idMatch) return idMatch[1];
    return /^[A-Za-z0-9_-]{20,}$/.test(text) ? text : '';
  }
  const driveFileImageUrl = (id) => 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w1200';
  const driveFileOpenUrl = (id) => 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view';
  function extractImageFormulaUrl(formula) {
    const text = String(formula || '');
    const m = text.match(/=IMAGE\(\s*"([^"]+)"/i);
    if (m) return m[1];
    const h = text.match(/=HYPERLINK\(\s*"([^"]+)"/i);
    return h ? h[1] : '';
  }
  function normalizeImageUrl(url) {
    const value = String(url || '').trim();
    const fileId = extractDriveFileId(value);
    return fileId ? driveFileImageUrl(fileId) : value;
  }
  const isHttpUrl = (v) => /^https?:\/\//i.test(String(v || ''));

  // ------------------------------------------------------------------
  // Rank helpers (ported)
  // ------------------------------------------------------------------
  function gradeFromNumericRank(rank) {
    return rank <= 1 ? 'A' : rank <= 2 ? 'B' : 'C';
  }
  function gradeFromRank(value) {
    const rank = normalizeRank(value);
    return gradeFromNumericRank(rank);
  }
  function normalizeRank(value) {
    const text = String(value == null ? '' : value).trim().toUpperCase();
    if (Object.prototype.hasOwnProperty.call(RANK_GRADE_VALUES, text)) {
      return RANK_GRADE_VALUES[text];
    }
    const numeric = Number(value);
    const legacy = Number.isFinite(numeric) && numeric >= 1
      ? Math.min(3, Math.max(1, Math.round(numeric))) : 3;
    return RANK_GRADE_VALUES[gradeFromNumericRank(legacy)];
  }
  function rankNote(oldNote) {
    return String(oldNote || '')
      .replace(/(?:^|\n)StudyShorts numeric rank: \d(?:\.\d)?(?=\n|$)/g, '')
      .replace(/^\n|\n$/g, '');
  }
  function normalizeProbability(value) {
    const p = Number(value);
    if (!Number.isFinite(p)) return null;
    return Math.min(1, Math.max(0, p));
  }
  function normalizeSheetNameList(sheetNames) {
    const names = (Array.isArray(sheetNames) ? sheetNames : [sheetNames])
      .map((n) => String(n || '').trim()).filter(Boolean);
    return names.filter((n, i) => names.indexOf(n) === i);
  }

  // ------------------------------------------------------------------
  // Control cells (J2,J4,K2,L2,N2,N4,O2)
  // ------------------------------------------------------------------
  const CONTROL_CELLS = ['J2', 'J4', 'K2', 'L2', 'N2', 'N4', 'O2'];
  async function getSheetControlValues(sheetName) {
    const { rowData } = await readRange(sheetName, 'J1:O4');
    // rowData starts at row 0 (row1), col offset J=9
    const get = (rowIdx1, colLetterIdx0) => {
      const r = rowData[rowIdx1 - 1];
      const cells = (r && r.values) || [];
      return cellRawValue(cells[colLetterIdx0 - 10]);
    };
    return {
      backgroundProbability: get(2, 10),
      fixedBackground: get(4, 10),
      streak: get(2, 11),
      lastLogin: get(2, 12),
      todayPlayCount: get(2, 14),
      totalPlayCount: get(4, 14),
      masteredProbability: get(2, 15),
    };
  }
  async function restoreSheetControlValues(sheetName, c) {
    await valuesBatchUpdate([
      { range: quoteSheetName(sheetName) + '!J2', values: [[c.backgroundProbability ?? '']] },
      { range: quoteSheetName(sheetName) + '!J4', values: [[c.fixedBackground ?? '']] },
      { range: quoteSheetName(sheetName) + '!K2', values: [[c.streak ?? '']] },
      { range: quoteSheetName(sheetName) + '!L2', values: [[c.lastLogin ?? '']] },
      { range: quoteSheetName(sheetName) + '!N2', values: [[c.todayPlayCount ?? '']] },
      { range: quoteSheetName(sheetName) + '!N4', values: [[c.totalPlayCount ?? '']] },
      { range: quoteSheetName(sheetName) + '!O2', values: [[c.masteredProbability ?? '']] },
    ], 'USER_ENTERED');
  }

  async function ensureStatsLabels(sheetName) {
    await valuesBatchUpdate([
      { range: quoteSheetName(sheetName) + '!K1', values: [['ログイン日数']] },
      { range: quoteSheetName(sheetName) + '!L1', values: [['最終ログイン']] },
      { range: quoteSheetName(sheetName) + '!M1', values: [['平均理解度']] },
      { range: quoteSheetName(sheetName) + '!N1', values: [['今日のプレイ枚数']] },
      { range: quoteSheetName(sheetName) + '!N3', values: [['総プレイ枚数']] },
      { range: quoteSheetName(sheetName) + '!O1', values: [['ランク1表示率']] },
    ], 'RAW');
  }

  async function updateSheetStats(sheetName, gridRows) {
    const rows = gridRows || (await readSheetGrid(sheetName)).rows;
    let sum = 0, count = 0;
    for (const cells of rows) {
      const a = cellDisplay(cells[0]).trim();
      const b = cellDisplay(cells[1]).trim();
      if (a || b) { sum += normalizeRank(cellDisplay(cells[3])); count += 1; }
    }
    const averageRank = count > 0 ? Math.round((sum / count) * 1e8) / 1e8 : '';
    const { rowData } = await readRange(sheetName, 'N1:N4');
    const n = (i) => Number(cellRawValue(((rowData[i - 1] || {}).values || [])[0])) || 0;
    if (averageRank === '') {
      await valuesUpdate(quoteSheetName(sheetName) + '!M2', [['']], 'USER_ENTERED');
    } else {
      await valuesUpdate(quoteSheetName(sheetName) + '!M2', [[averageRank]], 'USER_ENTERED');
    }
    return { averageRank, todayPlayCount: n(2), totalPlayCount: n(4) };
  }

  async function ensureStudyDate(sheetName, row) {
    let rowData;
    try {
      ({ rowData } = await readRange(sheetName, 'A' + row + ':C' + row));
    } catch (e) {
      if (e && e.status === 400) return false;
      throw e;
    }
    const cells = (rowData[0] && rowData[0].values) || [];
    if (!rowHasAnyContent(cells.slice(0, 2))) return false;
    const cCell = cells[2];
    const raw = cellRawValue(cCell);
    const valid = typeof raw === 'number' ? validStudyDate(raw)
      : validStudyDate(String(raw || cellDisplay(cCell)));
    if (!valid) {
      await valuesUpdate(quoteSheetName(sheetName) + '!C' + row, [[studyToday()]], 'USER_ENTERED');
    }
    return true;
  }

  // ------------------------------------------------------------------
  // Card media / backgrounds / drive folders
  // ------------------------------------------------------------------
  function cellMedia(cell) {
    const textUrl = cellDisplay(cell).trim();
    const linkUrl = cellLink(cell).trim();
    const formulaUrl = extractImageFormulaUrl(cellFormula(cell));
    const fileId = extractDriveFileId(textUrl) || extractDriveFileId(linkUrl) || extractDriveFileId(formulaUrl);
    const rawUrl = fileId ? driveFileImageUrl(fileId)
      : (isHttpUrl(textUrl) ? textUrl : linkUrl || formulaUrl);
    const image = fileId ? rawUrl : (isHttpUrl(rawUrl) ? normalizeImageUrl(rawUrl) : '');
    return { image, driveUrl: fileId ? driveFileOpenUrl(fileId) : '' };
  }
  function cellBackgroundUrl(cell) {
    const textUrl = cellDisplay(cell).trim();
    const rawUrl = isHttpUrl(textUrl) ? textUrl : cellLink(cell).trim() || extractImageFormulaUrl(cellFormula(cell));
    const normalized = normalizeImageUrl(rawUrl);
    return isHttpUrl(normalized) ? normalized : '';
  }

  // ------------------------------------------------------------------
  // Book tree layout (stored in hidden config sheet, cell A1)
  // ------------------------------------------------------------------
  async function ensureConfigSheet() {
    const meta = await getSheetMeta();
    if (meta.some((s) => s.title === CONFIG_SHEET)) return;
    await batchUpdate([{
      addSheet: { properties: { title: CONFIG_SHEET, hidden: true, gridProperties: { rowCount: 50, columnCount: 2 } } },
    }]);
    invalidateMetaCache();
  }
  function normalizeBookTreeLayout(layout, sheetNames) {
    const valid = normalizeSheetNameList(sheetNames);
    const used = {};
    const rootChildren = [];
    function collect(nodes) {
      (Array.isArray(nodes) ? nodes : []).forEach((node) => {
        if (!node) return;
        if (node.type === 'folder') {
          collect(node.children);
          return;
        }
        const sheetName = String(node.sheetName || '').trim();
        if (!sheetName || !valid.includes(sheetName) || used[sheetName]) return;
        used[sheetName] = true;
        rootChildren.push({ id: `sheet-${sheetName}`, type: 'sheet', name: sheetName, sheetName, children: [] });
      });
    }
    collect(layout && layout.children);
    valid.forEach((name) => {
      if (!used[name]) rootChildren.push({ id: `sheet-${name}`, type: 'sheet', name, sheetName: name, children: [] });
    });
    return { version: 1, children: rootChildren };
  }
  async function readConfigValue(key) {
    const meta = await getSheetMeta();
    if (!meta.some((s) => s.title === CONFIG_SHEET)) return '';
    try {
      const { rowData } = await readRange(CONFIG_SHEET, 'A1:B50');
      for (const row of rowData) {
        const cells = (row && row.values) || [];
        if (cellDisplay(cells[0]).trim() === key) return cellDisplay(cells[1]);
      }
    } catch (e) { /* config sheet may be unreadable */ }
    return '';
  }
  async function writeConfigValue(key, value) {
    await ensureConfigSheet();
    const { rowData } = await readRange(CONFIG_SHEET, 'A1:B50');
    let targetRow = 0;
    let firstEmpty = 0;
    rowData.forEach((row, i) => {
      const cells = (row && row.values) || [];
      const cellKey = cellDisplay(cells[0]).trim();
      if (!targetRow && cellKey === key) targetRow = i + 1;
      if (!firstEmpty && !cellKey) firstEmpty = i + 1;
    });
    const row = targetRow || firstEmpty || (rowData.length + 1);
    await valuesBatchUpdate([
      { range: quoteSheetName(CONFIG_SHEET) + '!A' + row, values: [[key]] },
      { range: quoteSheetName(CONFIG_SHEET) + '!B' + row, values: [[String(value)]] },
    ], 'RAW');
  }

  let detailSettingsCache = null;
  let detailSettingsCacheAt = 0;

  async function ensureDetailSettingsSheet() {
    const meta = await getSheetMeta();
    const existing = meta.find((s) => s.title === DETAIL_SETTINGS_SHEET);
    if (existing) {
      if (existing.hidden) {
        await batchUpdate([{
          updateSheetProperties: {
            properties: { sheetId: existing.sheetId, hidden: false },
            fields: 'hidden',
          },
        }]);
        invalidateMetaCache();
      }
      return { sheetId: existing.sheetId, created: false };
    }
    const created = await batchUpdate([{
      addSheet: {
        properties: {
          title: DETAIL_SETTINGS_SHEET,
          hidden: false,
          gridProperties: { rowCount: 40, columnCount: 3, frozenRowCount: 1 },
        },
      },
    }]);
    invalidateMetaCache();
    const sheetId = created && created.replies && created.replies[0] &&
      created.replies[0].addSheet && created.replies[0].addSheet.properties &&
      created.replies[0].addSheet.properties.sheetId;
    const rows = [['設定項目', '値', '説明'], ...DETAIL_SETTINGS_ROWS];
    await valuesUpdate(quoteSheetName(DETAIL_SETTINGS_SHEET) + `!A1:C${rows.length}`, rows, 'RAW');
    if (sheetId != null) {
      try {
        await batchUpdate([
          {
            repeatCell: {
              range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 3 },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.12, green: 0.25, blue: 0.19 },
                  textFormat: { bold: true, foregroundColor: { red: 0.93, green: 0.97, blue: 0.95 } },
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat)',
            },
          },
          { updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 220 }, fields: 'pixelSize' } },
          { updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: 1, endIndex: 2 }, properties: { pixelSize: 220 }, fields: 'pixelSize' } },
          { updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: 2, endIndex: 3 }, properties: { pixelSize: 440 }, fields: 'pixelSize' } },
        ]);
      } catch (_) {}
    }
    return { sheetId, created: true };
  }

  let lastDetailSettingsCreated = false;

  async function readDetailSettings(forceRefresh) {
    if (!forceRefresh && detailSettingsCache && Date.now() - detailSettingsCacheAt < 5000) {
      return detailSettingsCache;
    }
    const meta = await getSheetMeta();
    lastDetailSettingsCreated = false;
    if (!meta.some((s) => s.title === DETAIL_SETTINGS_SHEET)) {
      const res = await ensureDetailSettingsSheet();
      lastDetailSettingsCreated = Boolean(res && res.created);
    }
    const map = {};
    try {
      const { rowData } = await readRange(DETAIL_SETTINGS_SHEET, 'A1:C40');
      for (let i = 1; i < rowData.length; i += 1) {
        const cells = (rowData[i] && rowData[i].values) || [];
        const key = cellDisplay(cells[0]).trim();
        if (!key) continue;
        map[key] = cellDisplay(cells[1]);
      }
    } catch (_) {}
    detailSettingsCache = map;
    detailSettingsCacheAt = Date.now();
    return map;
  }

  async function writeDetailSettings(updates) {
    if (!updates || typeof updates !== 'object') return;
    const entries = Object.entries(updates).filter(([k]) => Boolean(String(k || '').trim()));
    if (!entries.length) return;
    await ensureDetailSettingsSheet();
    const { rowData } = await readRange(DETAIL_SETTINGS_SHEET, 'A1:C40');
    const rowByKey = {};
    let lastUsedRow = 1;
    rowData.forEach((row, i) => {
      const cells = (row && row.values) || [];
      const k = cellDisplay(cells[0]).trim();
      if (k) {
        rowByKey[k] = i + 1;
        lastUsedRow = Math.max(lastUsedRow, i + 1);
      }
    });
    const batch = [];
    if (!rowData.length || cellDisplay((rowData[0] && rowData[0].values || [])[0]).trim() !== '設定項目') {
      batch.push({ range: quoteSheetName(DETAIL_SETTINGS_SHEET) + '!A1:C1', values: [['設定項目', '値', '説明']] });
    }
    entries.forEach(([key, val]) => {
      let rowNum = rowByKey[key];
      if (!rowNum) {
        lastUsedRow += 1;
        rowNum = lastUsedRow;
        rowByKey[key] = rowNum;
      }
      const existingCells = (rowData[rowNum - 1] && rowData[rowNum - 1].values) || [];
      const desc = cellDisplay(existingCells[2]).trim() || DETAIL_SETTINGS_DESC[key] || '';
      batch.push({
        range: quoteSheetName(DETAIL_SETTINGS_SHEET) + `!A${rowNum}:C${rowNum}`,
        values: [[key, String(val == null ? '' : val), desc]],
      });
    });
    if (batch.length) {
      await valuesBatchUpdate(batch, 'RAW');
      detailSettingsCache = null;
    }
  }

  // ------------------------------------------------------------------
  // Exported API (Code.gs function ports)
  // ------------------------------------------------------------------
  const Api = {};

  Api.getSheetNames = async function () {
    const meta = await getSheetMeta();
    return meta.filter((s) => !isSystemSheet(s.title)).map((s) => s.title);
  };

  Api.createStudyBook = async function (sheetName) {
    const name = String(sheetName == null ? '' : sheetName).trim().slice(0, 100);
    if (!name || isSystemSheet(name)) {
      throw new Error('本の名前を入力してください');
    }
    const existing = await Api.getSheetNames();
    if (existing.includes(name)) {
      throw new Error('同じ名前の本がすでにあります');
    }
    await batchUpdate([{
      addSheet: { properties: { title: name } },
    }]);
    invalidateMetaCache();
    return { ok: true, name, names: await Api.getSheetNames() };
  };

  function replaceSheetNameInLayout(nodes, oldName, newName) {
    return (Array.isArray(nodes) ? nodes : []).map((node) => {
      if (!node) return node;
      if (node.type === 'folder') {
        return Object.assign({}, node, { children: replaceSheetNameInLayout(node.children, oldName, newName) });
      }
      if (node.sheetName === oldName) {
        return Object.assign({}, node, { id: `sheet-${newName}`, name: newName, sheetName: newName });
      }
      return node;
    });
  }

  Api.renameStudyBook = async function (oldName, newName) {
    const prev = String(oldName == null ? '' : oldName).trim();
    const next = String(newName == null ? '' : newName).trim().slice(0, 100);
    if (!prev || !next || isSystemSheet(next)) {
      throw new Error('有効な本の名前を入力してください');
    }
    if (prev === next) {
      const names = await Api.getSheetNames();
      return { ok: true, oldName: prev, name: next, names, layout: await Api.getBookTreeLayout() };
    }
    const meta = await getSheetMeta();
    const target = meta.find((s) => s.title === prev && !isSystemSheet(s.title));
    if (!target) throw new Error('対象の本が見つかりません');
    if (meta.some((s) => s.title === next)) {
      throw new Error('同じ名前の本がすでにあります');
    }
    await batchUpdate([{
      updateSheetProperties: {
        properties: { sheetId: target.sheetId, title: next },
        fields: 'title',
      },
    }]);
    invalidateMetaCache();
    const names = await Api.getSheetNames();
    let layout = null;
    try {
      const raw = await readConfigValue('bookTreeLayout');
      const parsed = raw ? JSON.parse(raw) : null;
      const updated = parsed && Array.isArray(parsed.children)
        ? { version: 1, children: replaceSheetNameInLayout(parsed.children, prev, next) }
        : null;
      layout = normalizeBookTreeLayout(updated, names);
      await writeConfigValue('bookTreeLayout', JSON.stringify(layout));
    } catch (_) {
      layout = normalizeBookTreeLayout(null, names);
    }
    return { ok: true, oldName: prev, name: next, names, layout };
  };

  Api.deleteStudyBook = async function (sheetName) {
    const targetName = String(sheetName == null ? '' : sheetName).trim();
    if (!targetName || isSystemSheet(targetName)) {
      throw new Error('削除する本が見つかりません');
    }
    const meta = await getSheetMeta();
    const visible = meta.filter((s) => !isSystemSheet(s.title));
    const target = visible.find((s) => s.title === targetName);
    if (!target) throw new Error('削除する本が見つかりません');
    if (visible.length <= 1) {
      // Last tab: a spreadsheet can't exist with zero tabs, so the whole
      // spreadsheet (= the shelf) goes to Drive trash instead — recoverable
      // for ~30 days via the Drive UI.
      const oldId = spreadsheetId();
      await http(DRIVE_API + '/' + encodeURIComponent(oldId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true }),
      });
      invalidateMetaCache();
      try {
        const b = bridge();
        const list = JSON.parse(b.getRecentSpreadsheets() || '[]');
        const kept = (Array.isArray(list) ? list : []).filter((x) => x && x.id !== oldId);
        b.saveRecentSpreadsheets(JSON.stringify(kept));
      } catch (_) {}
      let nextShelfId = '';
      try {
        const shelves = await Api.listShelfBooks();
        const next = ((shelves && shelves.shelves) || []).find((s) => s.id !== oldId);
        if (next) {
          const sw = await Api.switchSpreadsheet(next.id);
          nextShelfId = (sw && sw.id) || next.id;
        }
      } catch (_) {}
      if (!nextShelfId) {
        try { bridge().setSpreadsheetId(''); } catch (_) {}
      }
      return { ok: true, deleted: targetName, shelfDeleted: true, nextShelfId, names: [], layout: null };
    }
    await batchUpdate([{
      deleteSheet: { sheetId: target.sheetId },
    }]);
    invalidateMetaCache();
    const names = await Api.getSheetNames();
    let layout = null;
    try {
      const raw = await readConfigValue('bookTreeLayout');
      const parsed = raw ? JSON.parse(raw) : null;
      layout = normalizeBookTreeLayout(parsed, names);
      await writeConfigValue('bookTreeLayout', JSON.stringify(layout));
    } catch (_) {
      layout = normalizeBookTreeLayout(null, names);
    }
    return { ok: true, deleted: targetName, names, layout };
  };

  Api.getSpreadsheetInfo = async function () {
    const id = spreadsheetId();
    const email = (bridge() && typeof bridge().getAccountEmail === 'function') ? String(bridge().getAccountEmail() || '') : '';
    const name = (bridge() && typeof bridge().getAccountName === 'function') ? String(bridge().getAccountName() || '') : '';
    let title = '';
    if (id) {
      try {
        const data = await http(SHEETS_API + encodeURIComponent(id) + '?fields=properties.title');
        title = (data && data.properties && data.properties.title) || '';
      } catch (_) {}
    }
    return { mode: 'android', id, title, email, name };
  };

  const DATA_FOLDER_NAME = 'study_shorts';
  let dataFolderId = null;

  async function driveEnsureDataFolder() {
    if (dataFolderId) return dataFolderId;
    const q = "name='" + DATA_FOLDER_NAME + "' and mimeType='application/vnd.google-apps.folder' and trashed=false";
    const res = await http(DRIVE_API + '?q=' + encodeURIComponent(q) +
      '&fields=' + encodeURIComponent('files(id,name)') + '&pageSize=1', { method: 'GET' });
    const files = (res && res.files) || [];
    if (files.length) { dataFolderId = files[0].id; return dataFolderId; }
    const created = await http(DRIVE_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: DATA_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
    });
    dataFolderId = created.id;
    return dataFolderId;
  }

  async function driveMoveIntoDataFolder(fileId) {
    if (!fileId) return;
    try {
      const folderId = await driveEnsureDataFolder();
      await http(DRIVE_API + '/' + encodeURIComponent(fileId) +
        '?addParents=' + encodeURIComponent(folderId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
    } catch (_) {}
  }

  // Drive v3 pages results; without following nextPageToken the shelf picker
  // silently truncates (observed: a shelf vanished once the account had 30+
  // spreadsheets outside the folder). Follows tokens up to a page cap.
  async function driveListAllFiles(q, orderBy, itemFields, maxPages) {
    const fields = encodeURIComponent('files(' + itemFields + '),nextPageToken');
    const base = DRIVE_API + '?q=' + encodeURIComponent(q) +
      '&orderBy=' + encodeURIComponent(orderBy) +
      '&pageSize=100&fields=' + fields +
      '&supportsAllDrives=true&includeItemsFromAllDrives=true';
    const files = [];
    let token = '';
    for (let i = 0; i < (maxPages || 10); i++) {
      const res = await http(base + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
      if (res && Array.isArray(res.files)) files.push.apply(files, res.files);
      token = (res && res.nextPageToken) || '';
      if (!token) break;
    }
    return files;
  }

  Api.listSpreadsheets = async function () {
    const folderId = await driveEnsureDataFolder();
    driveMoveIntoDataFolder(spreadsheetId());
    const inQ = "'" + folderId + "' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
    const outQ = "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and not '" + folderId + "' in parents";
    const [files, otherFiles] = await Promise.all([
      driveListAllFiles(inQ, 'modifiedTime desc', 'id,name,modifiedTime'),
      driveListAllFiles(outQ, 'modifiedTime desc', 'id,name,modifiedTime'),
    ]);
    return { ok: true, currentId: spreadsheetId(), files, otherFiles };
  };

  // Bookshelf: every spreadsheet in the data folder is a shelf and each of
  // its tabs is a book. Returns shelves with their tab names so the UI can
  // render all shelves at once.
  Api.listShelfBooks = async function () {
    const folderId = await driveEnsureDataFolder();
    const q = "'" + folderId + "' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
    const files = await driveListAllFiles(q, 'name', 'id,name');
    const current = spreadsheetId();
    const shelves = await Promise.all(files.map(async (f) => {
      let sheets = [];
      let hasConfig = false;
      try {
        const meta = await http(SHEETS_API + encodeURIComponent(f.id) +
          '?fields=' + encodeURIComponent('sheets(properties(title,index,hidden))'));
        const props = ((meta && meta.sheets) || [])
          .map((s) => (s && s.properties) || {})
          .sort((a, b) => (a.index || 0) - (b.index || 0));
        hasConfig = props.some((p) => isSystemSheet(p.title));
        sheets = props
          .filter((p) => p.title && !isSystemSheet(p.title))
          .map((p) => p.title);
      } catch (_) {}
      return { id: f.id, title: f.name || f.id, sheets, hasConfig };
    }));
    return { ok: true, currentId: current, shelves };
  };

  Api.checkSpreadsheetCompatibility = async function (fileId) {
    const id = String(fileId || '').trim();
    if (!id) throw new Error('IDが不正です');
    const meta = await http(SHEETS_API + encodeURIComponent(id) +
      '?fields=' + encodeURIComponent('sheets(properties(title))'));
    const titles = ((meta && meta.sheets) || [])
      .map((s) => s && s.properties && s.properties.title);
    return { ok: true, hasConfig: titles.some((t) => isSystemSheet(t)) };
  };

  Api.listBackgroundImages = async function () {
    const folderId = await driveEnsureBgFolder();
    const q = "'" + folderId + "' in parents and mimeType contains 'image/' and trashed=false";
    const files = (await driveListAllFiles(q, 'modifiedTime desc', 'id,name,modifiedTime')).map((f) => ({
      id: f.id,
      name: f.name,
      modifiedTime: f.modifiedTime,
      url: driveFileImageUrl(f.id),
    }));
    return { ok: true, files };
  };

  Api.switchSpreadsheet = async function (idOrUrl) {
    const raw = String(idOrUrl || '').trim();
    const m = raw.match(/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    const id = m ? m[1] : (/^[a-zA-Z0-9-_]{20,}$/.test(raw) ? raw : '');
    if (!id) throw new Error('スプレッドシートのURLまたはIDを確認してください');
    const data = await http(SHEETS_API + encodeURIComponent(id) + '?fields=properties.title');
    const title = (data && data.properties && data.properties.title) || id;
    driveMoveIntoDataFolder(id);
    bridge().setSpreadsheetId(id);
    saveRecentSpreadsheet(id, title);
    invalidateMetaCache();
    return { ok: true, id, title };
  };

  Api.createAndSwitchSpreadsheet = async function (sheetTitle) {
    const title = String(sheetTitle || '').trim() || 'Study Shorts';
    const created = await http('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        properties: { title },
        sheets: [{ properties: { title: 'Book1' } }],
      }),
    });
    const id = created && created.spreadsheetId;
    if (!id) throw new Error('スプレッドシートを作成できませんでした');
    await driveMoveIntoDataFolder(id);
    bridge().setSpreadsheetId(id);
    saveRecentSpreadsheet(id, title);
    invalidateMetaCache();
    return { ok: true, id, title };
  };

  Api.getBookTreeLayout = async function () {
    const names = await Api.getSheetNames();
    const raw = await readConfigValue('bookTreeLayout');
    let layout = null;
    try { layout = raw ? JSON.parse(raw) : null; } catch (e) { layout = null; }
    return normalizeBookTreeLayout(layout, names);
  };

  // One-time migration: reset every card rank to C (first launch after the
  // A/B/C rank change). Flag lives in the hidden config sheet so it runs once
  // per spreadsheet no matter how often the app is reinstalled.
  async function runRankResetOnce(names) {
    let done = '';
    try { done = await readConfigValue('rankResetToC'); } catch (e) { return; }
    if (done) return;
    let allOk = true;
    for (const name of names) {
      try { await Api.setAllStudyRanks('C', name); } catch (e) { allOk = false; }
    }
    if (allOk) {
      try { await writeConfigValue('rankResetToC', 'done'); } catch (e) {}
    }
  }

  // First-run starter template: when the spreadsheet has no cards at all,
  // seed the first sheet with tutorial cards so a brand-new spreadsheet is
  // usable immediately. Runs once per spreadsheet (flagged in config).
  const STARTER_TEMPLATE_ROWS = [
    ['apple', 'りんご', 'サンプルカード（表→裏）', '', ''],
    ['カードをタップ', '答えが表示されます', 'もう一度タップで表に戻る', '', ''],
    ['上にスワイプ', '次のカードへ進みます', '下スワイプで前に戻る', '', ''],
    ['知ってたらUPボタン', 'ランクが上がって出題が減ります', '忘れたらDOWNで増やす', '', ''],
    ['本の ⋮ メニュー', 'カード追加・一括追加・一覧・改名・削除ができます', 'CSV: 表,裏,メモ の順で貼り付け', '', ''],
  ];

  async function ensureStarterTemplate(names) {
    let done = '';
    try { done = await readConfigValue('starterTemplate'); } catch (e) { return; }
    if (done) return;
    let hasCards = false;
    for (const name of names) {
      try {
        const { rowData } = await readRange(name, 'A1:B50');
        if ((rowData || []).some((r) => (r && r.values || []).slice(0, 2).some((c) => cellDisplay(c).trim()))) {
          hasCards = true;
          break;
        }
      } catch (e) { /* treat unreadable sheets as empty */ }
    }
    if (!hasCards && names[0]) {
      const today = studyToday();
      try {
        const values = STARTER_TEMPLATE_ROWS.map((r) => [r[0], r[1], today, 'C', r[2], r[3], r[4]]);
        await valuesBatchUpdate([
          { range: quoteSheetName(names[0]) + `!A1:G${values.length}`, values },
          { range: quoteSheetName(names[0]) + `!P1:Q${values.length}`, values: values.map(() => [0, 0]) },
        ], 'RAW');
        await updateSheetStats(names[0]);
      } catch (e) { /* template is best effort */ }
    }
    try { await writeConfigValue('starterTemplate', 'done'); } catch (e) {}
  }

  Api.getStartupData = async function () {
    const names = await Api.getSheetNames();
    await runRankResetOnce(names);
    await ensureStarterTemplate(names);
    const raw = await readConfigValue('bookTreeLayout');
    let layout = null;
    try { layout = raw ? JSON.parse(raw) : null; } catch (e) { layout = null; }
    return { names, layout: normalizeBookTreeLayout(layout, names) };
  };

  // Cloud-synced app state:
  //   - Visible sheet `詳細設定シート`: human-readable settings with descriptions
  //   - Hidden sheet `studyshorts_config`: internal JSON payloads & flags
  Api.getAppCloudState = async function () {
    let uiPrefs = '';
    let trophies = '';
    let backgrounds = '';
    let dailyRecords = '';
    let localExtras = '';
    let detailSettings = {};
    try { uiPrefs = await readConfigValue('uiPrefs'); } catch (e) {}
    try { trophies = await readConfigValue('trophies'); } catch (e) {}
    try { backgrounds = await readConfigValue('backgrounds'); } catch (e) {}
    try { dailyRecords = await readConfigValue('dailyRecords'); } catch (e) {}
    try { localExtras = await readConfigValue('localExtras'); } catch (e) {}
    try { detailSettings = await readDetailSettings(true); } catch (e) {}
    return {
      uiPrefs,
      trophies,
      backgrounds,
      dailyRecords,
      localExtras,
      detailSettings,
      detailSettingsCreated: lastDetailSettingsCreated,
    };
  };

  Api.saveAppCloudState = async function (key, value, detailUpdates) {
    const allowed = ['uiPrefs', 'trophies', 'backgrounds', 'dailyRecords', 'localExtras'];
    if (!allowed.includes(key)) throw new Error('不明なキーです');
    await writeConfigValue(key, String(value || ''));
    if (detailUpdates && typeof detailUpdates === 'object') {
      try { await writeDetailSettings(detailUpdates); } catch (_) {}
    }
    return { ok: true };
  };

  Api.saveDetailSettings = async function (updates) {
    await writeDetailSettings(updates);
    return { ok: true };
  };

  Api.saveBookTreeLayout = async function (layout) {
    const normalized = normalizeBookTreeLayout(layout, await Api.getSheetNames());
    await writeConfigValue('bookTreeLayout', JSON.stringify(normalized));
    return normalized;
  };

  Api.getStudyItems = async function (sheetName) {
    const meta = await getSheetMeta();
    const visible = meta.filter((s) => !isSystemSheet(s.title));
    const target = visible.find((s) => s.title === (sheetName || '')) || visible[0];
    const resolvedSheetName = target ? target.title : '';
    const syncResult = { folderCount: 0, imageCount: 0, added: 0, removed: 0, errors: [] };

    if (!target) {
      return emptyPayload(resolvedSheetName, syncResult);
    }

    const { rows, lastRow } = await readSheetGrid(resolvedSheetName);
    if (lastRow < 1) return emptyPayload(resolvedSheetName, syncResult);

    const sheetItems = [];
    for (let i = 0; i < lastRow; i += 1) {
      const cells = rows[i] || [];
      const q = cellMedia(cells[0]);
      const a = cellMedia(cells[1]);
      sheetItems.push({
        row: i + 1,
        sheetName: resolvedSheetName,
        question: q.image ? 'Image' : cellDisplay(cells[0]).trim(),
        questionImageUrl: q.image,
        questionDriveUrl: q.driveUrl,
        answer: a.image ? 'Image' : cellDisplay(cells[1]).trim(),
        answerImageUrl: a.image,
        answerDriveUrl: a.driveUrl,
        backgroundUrl: cellBackgroundUrl(cells[8]),
        comments: [4, 5, 6].map((c) => cellDisplay(cells[c]).trim()).filter(Boolean),
        commentCells: [4, 5, 6].map((c) => cellDisplay(cells[c]).trim()),
        registeredDate: cellDisplay(cells[2]).trim(),
        rank: normalizeRank(cellDisplay(cells[3])),
        promotionCount: Math.max(0, Math.floor(Number(cellRawValue(cells[15])) || 0)),
        promotionTarget: Math.max(0, Math.floor(Number(cellRawValue(cells[16])) || 0)),
      });
    }
    const items = sheetItems.filter((it) => it.question || it.questionImageUrl || it.answerImageUrl);

    const rowBackgroundUrls = sheetItems.map((it) => it.backgroundUrl);
    const backgroundUrls = rowBackgroundUrls.filter(isHttpUrl);
    const j2 = cellDisplay((rows[1] || [])[9]).trim();
    const o2 = cellDisplay((rows[1] || [])[14]).trim();
    let detailBgProb = null;
    try {
      const ds = await readDetailSettings(false);
      if (ds && Object.prototype.hasOwnProperty.call(ds, '背景表示確率') && String(ds['背景表示確率']).trim() !== '') {
        detailBgProb = normalizeProbability(ds['背景表示確率']);
      }
    } catch (_) {}
    const backgroundProbability = detailBgProb !== null
      ? detailBgProb
      : (j2 === '' ? 1 : (normalizeProbability(j2) ?? 1));
    const masteredProbability = o2 === '' ? 0.05 : normalizeProbability(o2);

    let rankSum = 0, rankCount = 0;
    sheetItems.forEach((it) => {
      if (it.question || it.answer) { rankSum += it.rank; rankCount += 1; }
    });
    const l2Cell = (rows[1] || [])[11];
    const stats = {
      averageRank: rankCount ? Math.round(rankSum / rankCount * 1e8) / 1e8 : '',
      todayPlayCount: storedDateKey(l2Cell) === studyToday()
        ? Number(cellRawValue((rows[1] || [])[13])) || 0 : 0,
      totalPlayCount: Number(cellRawValue((rows[3] || [])[13])) || 0,
    };

    return {
      items,
      playDate: studyToday(),
      playTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      deckStats: [{
        sheetName: resolvedSheetName,
        cardCount: items.length,
        averageRank: stats.averageRank,
        todayPlayCount: stats.todayPlayCount,
        totalPlayCount: stats.totalPlayCount,
      }],
      backgroundUrls,
      backgroundProbability,
      masteredProbability: masteredProbability == null ? 0.05 : masteredProbability,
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
  };

  function emptyPayload(sheetName, syncResult) {
    const stats = { averageRank: '', todayPlayCount: 0, totalPlayCount: 0 };
    return {
      items: [], playDate: studyToday(),
      playTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      deckStats: [{ sheetName, cardCount: 0, ...stats }],
      backgroundUrls: [], backgroundProbability: 1, masteredProbability: 0.05,
      fixedBackground: true, ...stats,
      driveFolders: syncResult.folderCount, driveImages: syncResult.imageCount,
      driveAdded: syncResult.added, driveRemoved: syncResult.removed, driveErrors: syncResult.errors,
    };
  }

  Api.getStudyItemsForSheets = async function (sheetNames) {
    const uniqueNames = normalizeSheetNameList(sheetNames);
    if (uniqueNames.length <= 1) return Api.getStudyItems(uniqueNames[0] || '');
    const payloads = [];
    for (const name of uniqueNames) payloads.push(await Api.getStudyItems(name));
    const items = [], deckStats = [], backgroundUrls = [], driveErrors = [];
    let driveFolders = 0, driveImages = 0, driveAdded = 0, driveRemoved = 0;
    let todayPlayCount = 0, totalPlayCount = 0, rankSum = 0, rankCount = 0;
    payloads.forEach((payload, i) => {
      const sheetName = uniqueNames[i];
      const stats = (payload.deckStats && payload.deckStats[0]) || {
        sheetName, cardCount: (payload.items || []).length,
        averageRank: payload.averageRank, todayPlayCount: payload.todayPlayCount,
        totalPlayCount: payload.totalPlayCount,
      };
      deckStats.push(Object.assign({}, stats, { sheetName }));
      (payload.items || []).forEach((item) => {
        const rank = Number(item.rank);
        if (Number.isFinite(rank)) { rankSum += rank; rankCount += 1; }
        items.push(Object.assign({}, item, {
          id: `${sheetName}:${item.row}:${item.question}:${item.answer}`, sheetName,
        }));
      });
      (payload.backgroundUrls || []).forEach((u) => { if (u && !backgroundUrls.includes(u)) backgroundUrls.push(u); });
      driveFolders += Number(payload.driveFolders || 0);
      driveImages += Number(payload.driveImages || 0);
      driveAdded += Number(payload.driveAdded || 0);
      driveRemoved += Number(payload.driveRemoved || 0);
      todayPlayCount += Number(payload.todayPlayCount || 0);
      totalPlayCount += Number(payload.totalPlayCount || 0);
      (payload.driveErrors || []).forEach((e) => driveErrors.push(e));
    });
    const averageRank = rankCount ? Math.round(rankSum / rankCount * 1e8) / 1e8 : '';
    return {
      items, playDate: studyToday(),
      playTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      deckStats, backgroundUrls,
      backgroundProbability: payloads[0] ? payloads[0].backgroundProbability : 1,
      masteredProbability: payloads[0] ? payloads[0].masteredProbability : 0.05,
      fixedBackground: true, averageRank, todayPlayCount, totalPlayCount,
      driveFolders, driveImages, driveAdded, driveRemoved, driveErrors,
    };
  };

  Api.recordDailyLogin = async function (sheetName) {
    const sheet = await resolveSheetName(sheetName);
    const { rowData } = await readRange(sheet, 'K2:N4');
    const cell = (r, c) => (((rowData[r - 2] || {}).values) || [])[c - 11] || null;
    const today = studyToday();
    const lastDate = storedDateKey(cell(2, 12));
    let streak = Number(cellRawValue(cell(2, 11))) || 0;
    if (lastDate === today) {
      return { ok: true, streak, today, stats: {
        todayPlayCount: Number(cellRawValue(cell(2, 14))) || 0,
        totalPlayCount: Number(cellRawValue(cell(4, 14))) || 0,
      } };
    }
    streak = lastDate === yesterdayKey() ? streak + 1 : 1;
    await ensureStatsLabels(sheet);
    await valuesBatchUpdate([
      { range: quoteSheetName(sheet) + '!K2', values: [[streak]] },
      { range: quoteSheetName(sheet) + '!L2', values: [[today]] },
      { range: quoteSheetName(sheet) + '!N2', values: [[0]] },
    ], 'USER_ENTERED');
    const stats = await updateSheetStats(sheet);
    return { ok: true, streak, today, stats };
  };

  const playQueues = new Map();
  function enqueueSheetPlay(sheet, task) {
    const prev = playQueues.get(sheet) || Promise.resolve();
    const run = prev.catch(() => {}).then(task);
    const tail = run.finally(() => {
      if (playQueues.get(sheet) === tail) playQueues.delete(sheet);
    });
    playQueues.set(sheet, tail);
    return run;
  }

  Api.recordCardPlay = async function (sheetName, row) {
    const sheet = await resolveSheetName(sheetName);
    return enqueueSheetPlay(sheet, async () => {
      const { rowData } = await readRange(sheet, 'L2:N4');
      const cell = (r, c) => (((rowData[r - 2] || {}).values) || [])[c - 12] || null;
      const today = studyToday();
      const rolledOver = storedDateKey(cell(2, 12)) !== today;
      if (rolledOver) await Api.recordDailyLogin(sheet);
      const targetRow = Number(row);
      if (Number.isInteger(targetRow) && targetRow > 0) {
        await ensureStudyDate(sheet, targetRow);
      }
      const baseToday = rolledOver ? 0 : (Number(cellRawValue(cell(2, 14))) || 0);
      const todayCount = baseToday + 1;
      const totalCount = (Number(cellRawValue(cell(4, 14))) || 0) + 1;
      await valuesBatchUpdate([
        { range: quoteSheetName(sheet) + '!N2', values: [[todayCount]] },
        { range: quoteSheetName(sheet) + '!N4', values: [[totalCount]] },
      ], 'USER_ENTERED');
      return { ok: true, today, todayPlayCount: todayCount, totalPlayCount: totalCount };
    });
  };

  Api.updateStudySkip = async function (row, sheetName) {
    const sheet = await resolveSheetName(sheetName);
    const targetRow = Number(row);
    if (!Number.isInteger(targetRow) || targetRow < 1) return { ok: false };
    return { ok: await ensureStudyDate(sheet, targetRow), row: targetRow };
  };

  Api.updateStudyRank = async function (row, rank, sheetName, promotionCount, promotionTarget, gradeChanged) {
    const targetRow = Number(row);
    const targetRank = normalizeRank(rank);
    if (!targetRow || targetRow < 1) return { ok: false, message: 'invalid row.' };
    const sheet = await resolveSheetName(sheetName);
    if (gradeChanged !== false) {
      await valuesUpdate(quoteSheetName(sheet) + '!D' + targetRow, [[gradeFromRank(targetRank)]], 'RAW');
    }
    await valuesUpdate(quoteSheetName(sheet) + '!P' + targetRow + ':Q' + targetRow,
      [[Math.max(0, Math.floor(Number(promotionCount) || 0)), targetRank <= 1 ? 0 : 1]], 'USER_ENTERED');
    if (gradeChanged === false) return { ok: true, row: targetRow, rank: targetRank };
    const stats = await updateSheetStats(sheet);
    return { ok: true, row: targetRow, rank: targetRank, stats };
  };

  Api.updateStudyCardText = async function (row, sheetName, question, answer, expectedQuestion, expectedAnswer, comments, expectedComments) {
    const targetRow = Number(row);
    const nextQuestion = String(question == null ? '' : question).trim();
    const nextAnswer = String(answer == null ? '' : answer).trim();
    if (!Number.isInteger(targetRow) || targetRow < 1 || !nextQuestion) {
      throw new Error('問題のテキストと有効な行番号が必要です');
    }
    const sheet = await resolveSheetName(sheetName);
    let rowData;
    try {
      ({ rowData } = await readRange(sheet, `A${targetRow}:G${targetRow}`));
    } catch (e) {
      if (e && e.status === 400) throw new Error('カードが見つかりません');
      throw e;
    }
    const cells = (rowData[0] && rowData[0].values) || [];
    if (!rowHasAnyContent(cells.slice(0, 2))) throw new Error('カードが見つかりません');
    const current = [
      cellDisplay(cells[0]).trim() || extractImageFormulaUrl(cellFormula(cells[0])),
      cellDisplay(cells[1]).trim() || extractImageFormulaUrl(cellFormula(cells[1])),
    ];
    const expQ = String(expectedQuestion).trim();
    const expA = String(expectedAnswer).trim();
    if ((current[0] !== expQ && normalizeImageUrl(current[0]) !== normalizeImageUrl(expQ)) ||
        (current[1] !== expA && normalizeImageUrl(current[1]) !== normalizeImageUrl(expA))) {
      throw new Error('カードが変更されています。教材を開き直してください');
    }
    let nextComments = null;
    if (Array.isArray(comments)) {
      if (comments.length !== 3 || !Array.isArray(expectedComments) || expectedComments.length !== 3) {
        throw new Error('コメント欄は3件必要です');
      }
      const currentComments = [4, 5, 6].map((c) => cellDisplay(cells[c]).trim());
      if (currentComments.some((t, i) => t !== String(expectedComments[i] || '').trim())) {
        throw new Error('コメントが変更されています。教材を開き直してください');
      }
      nextComments = comments.map((t) => String(t == null ? '' : t).trim());
    }
    await valuesUpdate(quoteSheetName(sheet) + `!A${targetRow}:B${targetRow}`,
      [[nextQuestion, nextAnswer]], 'RAW');
    if (nextComments) {
      await valuesUpdate(quoteSheetName(sheet) + `!E${targetRow}:G${targetRow}`, [nextComments], 'RAW');
    }
    return { ok: true };
  };

  Api.addStudyCard = async function (sheetName, question, answer, comments) {
    const nextQuestion = String(question == null ? '' : question).trim();
    const nextAnswer = String(answer == null ? '' : answer).trim();
    if (!nextQuestion || !Array.isArray(comments) || comments.length !== 3) {
      throw new Error('問題と3件のコメント欄が必要です');
    }
    const sheet = sheetName;
    const meta = await getSheetMeta();
    const sheetMeta = meta.find((s) => s.title === sheet);
    if (!sheetMeta) throw new Error('追加先の教材が見つかりません');
    const nextComments = comments.map((v) => String(v == null ? '' : v).trim());

    const { rows } = await readSheetGrid(sheet);
    let row = 1;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const cells = (rows[i] || []).slice(0, 7);
      if (rowHasAnyContent(cells)) { row = i + 2; break; }
    }
    const requiredRows = Math.max(row, 4);
    if (requiredRows > sheetMeta.rowCount) {
      const sheetId = sheetMeta.sheetId;
      await batchUpdate([{
        insertDimension: {
          range: { sheetId, dimension: 'ROWS', startIndex: sheetMeta.rowCount, endIndex: requiredRows },
          inheritFromBefore: false,
        },
      }]);
      invalidateMetaCache();
    }
    const today = studyToday();
    await valuesBatchUpdate([
      { range: quoteSheetName(sheet) + `!A${row}:G${row}`, values: [[nextQuestion, nextAnswer, today, 'C', ...nextComments]] },
      { range: quoteSheetName(sheet) + `!P${row}:Q${row}`, values: [[0, 0]] },
    ], 'RAW');
    await updateSheetStats(sheet);
    const qFileId = extractDriveFileId(nextQuestion);
    const aFileId = extractDriveFileId(nextAnswer);
    const qImg = qFileId ? driveFileImageUrl(qFileId) : (/^https?:\/\/.+\.(?:png|jpe?g|webp|gif|avif)(?:[?#].*)?$/i.test(nextQuestion) ? nextQuestion : '');
    const aImg = aFileId ? driveFileImageUrl(aFileId) : (/^https?:\/\/.+\.(?:png|jpe?g|webp|gif|avif)(?:[?#].*)?$/i.test(nextAnswer) ? nextAnswer : '');
    return { ok: true, item: {
      row, sheetName: sheet, question: qImg ? 'Image' : nextQuestion, answer: aImg ? 'Image' : nextAnswer,
      questionText: nextQuestion, answerText: nextAnswer,
      questionImageUrl: qImg, answerImageUrl: aImg,
      questionDriveUrl: qFileId ? driveFileOpenUrl(qFileId) : '',
      answerDriveUrl: aFileId ? driveFileOpenUrl(aFileId) : '',
      registeredDate: today, comments: nextComments.filter(Boolean),
      commentCells: nextComments, rank: 'C',
    } };
  };

  Api.bulkAddStudyCards = async function (sheetName, entries) {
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
    const sheet = sheetName;
    const meta = await getSheetMeta();
    const sheetMeta = meta.find((s) => s.title === sheet);
    if (!sheetMeta) throw new Error('追加先の教材が見つかりません');

    const { rows } = await readSheetGrid(sheet);
    let startRow = 1;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const cells = (rows[i] || []).slice(0, 7);
      if (rowHasAnyContent(cells)) { startRow = i + 2; break; }
    }
    const endRow = startRow + cleaned.length - 1;
    const requiredRows = Math.max(endRow, 4);
    if (requiredRows > sheetMeta.rowCount) {
      await batchUpdate([{
        insertDimension: {
          range: { sheetId: sheetMeta.sheetId, dimension: 'ROWS', startIndex: sheetMeta.rowCount, endIndex: requiredRows },
          inheritFromBefore: false,
        },
      }]);
      invalidateMetaCache();
    }
    const today = studyToday();
    const agValues = cleaned.map((c) => [c.q, c.a, today, 'C', ...c.comments]);
    const pqValues = cleaned.map(() => [0, 0]);
    await valuesBatchUpdate([
      { range: quoteSheetName(sheet) + `!A${startRow}:G${endRow}`, values: agValues },
      { range: quoteSheetName(sheet) + `!P${startRow}:Q${endRow}`, values: pqValues },
    ], 'RAW');
    await updateSheetStats(sheet);
    const items = cleaned.map((c, idx) => {
      const qFileId = extractDriveFileId(c.q);
      const aFileId = extractDriveFileId(c.a);
      const qImg = qFileId ? driveFileImageUrl(qFileId) : (/^https?:\/\/.+\.(?:png|jpe?g|webp|gif|avif)(?:[?#].*)?$/i.test(c.q) ? c.q : '');
      const aImg = aFileId ? driveFileImageUrl(aFileId) : (/^https?:\/\/.+\.(?:png|jpe?g|webp|gif|avif)(?:[?#].*)?$/i.test(c.a) ? c.a : '');
      return {
        row: startRow + idx,
        sheetName: sheet,
        question: qImg ? 'Image' : c.q,
        answer: aImg ? 'Image' : c.a,
        questionText: c.q,
        answerText: c.a,
        questionImageUrl: qImg,
        answerImageUrl: aImg,
        questionDriveUrl: qFileId ? driveFileOpenUrl(qFileId) : '',
        answerDriveUrl: aFileId ? driveFileOpenUrl(aFileId) : '',
        registeredDate: today,
        comments: c.comments.filter(Boolean),
        commentCells: c.comments,
        rank: 'C',
      };
    });
    return { ok: true, added: items.length, items };
  };

  Api.uploadStudyCardImage = async function (mime, base64, folderKey) {
    const safeMime = String(mime || 'image/jpeg').startsWith('image/') ? String(mime) : 'image/jpeg';
    const b64 = String(base64 || '').replace(/^data:[^;]+;base64,/, '');
    if (!b64) throw new Error('画像データが空です');
    const folderId = folderKey === 'background' ? await driveEnsureBgFolder() : await driveEnsureShareFolder();
    const fileId = await driveUploadShareImage(safeMime, b64, folderId);
    if (!fileId) throw new Error('Driveへのアップロードに失敗しました');
    return { ok: true, fileId, url: driveFileImageUrl(fileId), driveUrl: driveFileOpenUrl(fileId) };
  };

  Api.importImageFromUrl = async function (url, folderKey) {
    const raw = String(url || '').trim();
    if (!/^https?:\/\//i.test(raw)) throw new Error('画像URLを確認してください');
    const driveId = extractDriveFileId(raw);
    if (driveId) {
      return { ok: true, fileId: driveId, url: driveFileImageUrl(driveId), driveUrl: driveFileOpenUrl(driveId) };
    }
    if (typeof bridge().fetchImageBase64 !== 'function') throw new Error('画像の取得に対応していません');
    const res = JSON.parse(bridge().fetchImageBase64(raw) || '{}');
    if (!res.ok) throw new Error('画像を取得できませんでした（' + (res.error || 'fetch') + '）');
    const folderId = folderKey === 'background' ? await driveEnsureBgFolder() : await driveEnsureShareFolder();
    const fileId = await driveUploadShareImage(res.mime || 'image/jpeg', res.base64, folderId);
    if (!fileId) throw new Error('Driveへの保存に失敗しました');
    return { ok: true, fileId, url: driveFileImageUrl(fileId), driveUrl: driveFileOpenUrl(fileId) };
  };

  Api.deleteStudyCard = async function (row, sheetName) {
    const targetRow = Number(row);
    if (!targetRow || targetRow < 1) return { ok: false, deleted: 0, message: 'invalid row.' };
    const sheet = await resolveSheetName(sheetName);
    const sheetId = await getSheetId(sheet);
    const meta = await getSheetMeta();
    const sheetMeta = meta.find((s) => s.title === sheet);
    const { lastRow } = await readSheetGrid(sheet);
    if (targetRow > lastRow) return { ok: false, deleted: 0, message: 'row not found.' };
    const controls = await getSheetControlValues(sheet);
    if (sheetMeta && sheetMeta.rowCount <= 4) {
      await batchUpdate([{ insertDimension: {
        range: { sheetId, dimension: 'ROWS', startIndex: sheetMeta.rowCount, endIndex: 5 }, inheritFromBefore: false } }]);
      invalidateMetaCache();
    }
    await batchUpdate([{ deleteDimension: {
      range: { sheetId, dimension: 'ROWS', startIndex: targetRow - 1, endIndex: targetRow } } }]);
    await restoreSheetControlValues(sheet, controls);
    const stats = await updateSheetStats(sheet);
    return { ok: true, row: targetRow, deleted: 1, stats };
  };

  Api.deleteMasteredStudyCardsForSheets = async function (sheetNames) {
    const names = normalizeSheetNameList(sheetNames);
    let deleted = 0;
    for (const name of names) {
      const sheet = await resolveSheetName(name);
      const sheetId = await getSheetId(sheet);
      const { rows, lastRow } = await readSheetGrid(sheet);
      if (lastRow < 1) continue;
      const ranges = [];
      let rowCount = 0;
      rows.slice(0, lastRow).forEach((cells, i) => {
        const hasCard = Boolean(cellDisplay(cells[0]).trim() || cellDisplay(cells[1]).trim());
        if (!hasCard || normalizeRank(cellDisplay(cells[3])) !== 1) return;
        const row = i + 1;
        const prev = ranges[ranges.length - 1];
        if (prev && prev.start + prev.count === row) prev.count += 1;
        else ranges.push({ start: row, count: 1 });
        rowCount += 1;
      });
      if (!rowCount) continue;
      const controls = await getSheetControlValues(sheet);
      const meta = await getSheetMeta();
      const sm = meta.find((s) => s.title === sheet);
      if (sm && sm.rowCount - rowCount < 4) {
        await batchUpdate([{ insertDimension: {
          range: { sheetId, dimension: 'ROWS', startIndex: sm.rowCount, endIndex: sm.rowCount + (4 - (sm.rowCount - rowCount)) },
          inheritFromBefore: false } }]);
        invalidateMetaCache();
      }
      await batchUpdate(ranges.reverse().map((r) => ({ deleteDimension: {
        range: { sheetId, dimension: 'ROWS', startIndex: r.start - 1, endIndex: r.start - 1 + r.count } } })));
      deleted += rowCount;
      await restoreSheetControlValues(sheet, controls);
      await updateSheetStats(sheet);
    }
    return { ok: true, deleted, sheetCount: names.length };
  };

  Api.setAllStudyRanks = async function (rank, sheetName) {
    const sheet = await resolveSheetName(sheetName);
    const targetRank = normalizeRank(rank);
    const { rows, lastRow } = await readSheetGrid(sheet);
    if (lastRow < 1) return { ok: true, count: 0, rank: targetRank };
    const isCard = rows.slice(0, lastRow).map((cells) =>
      Boolean(cellDisplay(cells[0]).trim() || cellDisplay(cells[1]).trim()));
    const count = isCard.filter(Boolean).length;
    // Write rank letters
    const dValues = [], pqValues = [];
    const noteRequests = [];
    for (let i = 0; i < lastRow; i += 1) {
      const cells = rows[i] || [];
      dValues.push([isCard[i] ? gradeFromRank(targetRank) : cellDisplay(cells[3])]);
      pqValues.push(isCard[i] ? [0, 0] : [cellRawValue(cells[15]) || '', cellRawValue(cells[16]) || '']);
      if (isCard[i]) {
        const note = String((cells[3] && cells[3].note) || '');
        if (note.includes(RANK_NOTE_PREFIX)) {
          noteRequests.push(i + 1);
        }
      }
    }
    const sheetId = await getSheetId(sheet);
    await valuesBatchUpdate([
      { range: quoteSheetName(sheet) + `!D1:D${lastRow}`, values: dValues },
      { range: quoteSheetName(sheet) + `!P1:Q${lastRow}`, values: pqValues },
    ], 'USER_ENTERED');
    if (noteRequests.length && sheetId != null) {
      await batchUpdate(noteRequests.map((r) => ({
        updateCells: {
          range: { sheetId, startRowIndex: r - 1, endRowIndex: r, startColumnIndex: 3, endColumnIndex: 4 },
          rows: [{ values: [{ note: rankNote((rows[r - 1][3] || {}).note) }] }],
          fields: 'note',
        },
      })));
    }
    const stats = await updateSheetStats(sheet);
    return { ok: true, count, rank: targetRank, stats };
  };

  Api.setAllStudyRanksForSheets = async function (rank, sheetNames) {
    const names = normalizeSheetNameList(sheetNames);
    let count = 0;
    let rankValue = normalizeRank(rank);
    for (const name of names) {
      const result = await Api.setAllStudyRanks(rankValue, name);
      count += Number(result.count || 0);
      rankValue = result.rank;
    }
    return { ok: true, count, rank: rankValue, sheetCount: names.length };
  };

  Api.deleteBackgroundUrl = async function (backgroundUrl, sheetName) {
    const targetUrl = normalizeImageUrl(backgroundUrl);
    if (!targetUrl) return { ok: false, deleted: 0, message: 'missing background url.' };
    const sheet = await resolveSheetName(sheetName);
    const { rows, lastRow } = await readSheetGrid(sheet);
    if (lastRow < 2) return { ok: true, deleted: 0 };
    let deleted = 0;
    const replacements = [];
    for (let i = 1; i < lastRow; i += 1) {
      const cells = rows[i] || [];
      const normalizedUrl = cellBackgroundUrl(cells[8]);
      if (!normalizedUrl || normalizedUrl !== targetUrl) continue;
      deleted += 1;
      const rowNumber = i + 1;
      const sheetId = await getSheetId(sheet);
      const replacement = await moveNextUnassignedBackgroundToCell(sheet, sheetId, rowNumber, rows, lastRow, targetUrl);
      if (replacement) replacements.push({ row: rowNumber, backgroundUrl: replacement });
      else {
        await batchUpdate([{ updateCells: {
          range: { sheetId, startRowIndex: rowNumber - 1, endRowIndex: rowNumber, startColumnIndex: 8, endColumnIndex: 9 },
          rows: [{ values: [{}] }], fields: 'userEnteredValue,textFormatRuns,hyperlink,note',
        } }]);
        if (rows[rowNumber - 1]) rows[rowNumber - 1][8] = {};
      }
    }
    return { ok: true, deleted, replacements };
  };

  async function moveNextUnassignedBackgroundToCell(sheet, sheetId, targetRow, rows, lastRow, deletedUrl) {
    for (let row = lastRow; row >= targetRow + 1; row -= 1) {
      const cells = rows[row - 1] || [];
      if (rowHasAnyContent(cells.slice(0, 2))) continue; // has card content A:B
      const srcCell = cells[8];
      const normalizedUrl = cellBackgroundUrl(srcCell);
      if (!normalizedUrl || normalizedUrl === deletedUrl) continue;
      // moveTo: copy source cell content/format to target, clear source.
      const moved = {};
      if (srcCell.userEnteredValue) moved.userEnteredValue = srcCell.userEnteredValue;
      if (srcCell.textFormatRuns) moved.textFormatRuns = srcCell.textFormatRuns;
      if (srcCell.hyperlink) moved.hyperlink = srcCell.hyperlink;
      if (srcCell.note) moved.note = srcCell.note;
      await batchUpdate([
        { updateCells: {
          range: { sheetId, startRowIndex: targetRow - 1, endRowIndex: targetRow, startColumnIndex: 8, endColumnIndex: 9 },
          rows: [{ values: [moved] }], fields: 'userEnteredValue,textFormatRuns,hyperlink,note' } },
        { updateCells: {
          range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 8, endColumnIndex: 9 },
          rows: [{ values: [{}] }], fields: 'userEnteredValue,textFormatRuns,hyperlink,note' } },
      ]);
      if (rows[row - 1]) rows[row - 1][8] = {};
      if (rows[targetRow - 1]) rows[targetRow - 1][8] = moved;
      return normalizedUrl;
    }
    return '';
  }

  Api.setFixedBackgroundMode = async function (enabled, sheetName) {
    const sheet = await resolveSheetName(sheetName);
    await valuesUpdate(quoteSheetName(sheet) + '!J4', [[1]], 'USER_ENTERED');
    return { ok: true, fixedBackground: true };
  };

  Api.setBackgroundProbability = async function (probability, sheetName) {
    const raw = String(probability === null || probability === undefined ? '' : probability).trim();
    const parsed = raw === '' ? 1 : normalizeProbability(raw);
    const normalized = parsed === null ? 1 : parsed;
    await writeDetailSettings({ '背景表示確率': String(normalized) });
    return { ok: true, backgroundProbability: normalized };
  };

  // ------------------------------------------------------------------
  // Drive sync
  // ------------------------------------------------------------------
  function isDriveStudyFile(file) {
    const mime = String(file.mimeType || '').toLowerCase();
    const name = String(file.name || '').toLowerCase();
    return mime.startsWith('image/') || mime === 'application/pdf' ||
      /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|pdf)$/i.test(name);
  }

  async function getDriveFolderIds(sheet, rows, lastRow) {
    const ids = [];
    for (let i = 1; i < lastRow; i += 1) {
      const cells = rows[i] || [];
      const text = cellDisplay(cells[7]).trim();
      const id = extractDriveFolderId(text) || extractDriveFolderId(cellLink(cells[7]));
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  }

  function getExistingImageRows(rows, lastRow) {
    const result = { byFileId: {}, byName: {}, driveRows: {}, manualFileIds: {} };
    for (let i = 0; i < lastRow; i += 1) {
      const cells = rows[i] || [];
      const rowNumber = i + 1;
      const name = (cellDisplay(cells[0]).trim() || cellDisplay(cells[1]).trim());
      if (name && !result.byName[name]) result.byName[name] = rowNumber;
      const rowFileIds = [];
      for (let col = 0; col < 2; col += 1) {
        const cell = cells[col];
        const fileId = extractDriveFileId(cellDisplay(cell)) ||
          extractDriveFileId(cellLink(cell)) || extractDriveFileId(extractImageFormulaUrl(cellFormula(cell)));
        if (fileId && !result.byFileId[fileId]) result.byFileId[fileId] = rowNumber;
        if (fileId) rowFileIds.push(fileId);
      }
      const isSyncedDriveRow = rowFileIds.length > 0 && rowFileIds.every((f) => f === rowFileIds[0]);
      if (isSyncedDriveRow) {
        const q = cellDisplay(cells[0]).trim(), a = cellDisplay(cells[1]).trim();
        if (q && q === a) result.driveRows[rowNumber] = rowFileIds[0];
      }
      if (!result.driveRows[rowNumber]) {
        rowFileIds.forEach((f) => { result.manualFileIds[f] = rowNumber; });
      }
    }
    return result;
  }

  async function setLinkedCell(sheetId, row, col, text, url) {
    await batchUpdate([{ updateCells: {
      range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: col - 1, endColumnIndex: col },
      rows: [{ values: [{
        userEnteredValue: { stringValue: String(text || 'Drive image') },
        textFormatRuns: [{ startIndex: 0, format: { link: { uri: url } } }],
      }] }],
      fields: 'userEnteredValue,textFormatRuns',
    } }]);
  }

  async function syncDriveFolderImagesToSheet(sheet) {
    const sheetId = await getSheetId(sheet);
    const { rows, lastRow } = await readSheetGrid(sheet);
    const folderIds = await getDriveFolderIds(sheet, rows, lastRow);
    const errors = [];
    const currentFileIds = {};
    let imageCount = 0, added = 0, removed = 0;
    if (!folderIds.length) return { folderCount: 0, imageCount: 0, added: 0, removed: 0, errors };

    const existing = getExistingImageRows(rows, lastRow);

    for (const folderId of folderIds) {
      try {
        const files = await driveList(folderId);
        for (const file of files) {
          if (!isDriveStudyFile(file)) continue;
          imageCount += 1;
          const fileId = file.id;
          currentFileIds[fileId] = true;
          const name = file.name || 'Drive image';
          const imageUrl = driveFileImageUrl(fileId);
          const existingFileRow = existing.byFileId[fileId] || 0;
          const existingNameRow = existing.byName[name] || 0;
          const existingRow = existingFileRow ||
            (existingNameRow && existing.driveRows[existingNameRow] ? existingNameRow : 0);
          if (existingRow) {
            existing.byFileId[fileId] = existingRow;
            existing.byName[name] = existingRow;
            continue;
          }
          const { lastRow: lr2 } = await readSheetGrid(sheet);
          const row = lr2 + 1;
          const today = studyToday();
          await valuesUpdate(quoteSheetName(sheet) + `!A${row}:D${row}`,
            [[name, name, today, 'C']], 'RAW');
          await setLinkedCell(sheetId, row, 1, name, imageUrl);
          await setLinkedCell(sheetId, row, 2, name, imageUrl);
          existing.byFileId[fileId] = row;
          existing.byName[name] = row;
          added += 1;
        }
      } catch (e) {
        errors.push({ folderId, message: String(e && e.message || e) });
      }
    }

    if (!errors.length) {
      const rowsToDelete = Object.keys(existing.driveRows).map(Number)
        .filter((row) => {
          const fileId = existing.driveRows[row];
          return row > 0 && (!currentFileIds[fileId] || existing.manualFileIds[fileId]);
        }).sort((a, b) => b - a);
      if (rowsToDelete.length) {
        await batchUpdate(rowsToDelete.map((row) => ({ deleteDimension: {
          range: { sheetId, dimension: 'ROWS', startIndex: row - 1, endIndex: row } } })));
        removed = rowsToDelete.length;
      }
    }
    return { folderCount: folderIds.length, imageCount, added, removed, errors };
  }

  async function ensureLetterRanks(sheet) {
    const { rows, lastRow } = await readSheetGrid(sheet);
    if (lastRow < 1) return;
    const fixes = [];
    rows.slice(0, lastRow).forEach((cells, i) => {
      if (!cellDisplay(cells[0]).trim() && !cellDisplay(cells[1]).trim()) return;
      const existing = cellDisplay(cells[3]).trim().toUpperCase();
      if (Object.prototype.hasOwnProperty.call(RANK_GRADE_VALUES, existing)) return;
      fixes.push({ row: i + 1, grade: gradeFromRank(cellDisplay(cells[3])) });
    });
    let start = 0;
    while (start < fixes.length) {
      let end = start + 1;
      while (end < fixes.length && fixes[end].row === fixes[end - 1].row + 1) end += 1;
      await valuesUpdate(
        quoteSheetName(sheet) + `!D${fixes[start].row}:D${fixes[end - 1].row}`,
        fixes.slice(start, end).map((f) => [f.grade]), 'RAW');
      start = end;
    }
  }

  Api.syncStudyImagesForSheets = async function (sheetNames) {
    const names = normalizeSheetNameList(sheetNames);
    const targets = names.length ? names : [await resolveSheetName('')];
    const results = [];
    for (const name of targets) {
      const sheet = await resolveSheetName(name);
      await ensureLetterRanks(sheet);
      const result = await syncDriveFolderImagesToSheet(sheet);
      results.push(Object.assign({ sheetName: sheet }, result));
    }
    return {
      added: results.reduce((s, r) => s + Number(r.added || 0), 0),
      removed: results.reduce((s, r) => s + Number(r.removed || 0), 0),
      results,
    };
  };

  Api.authorizeDriveAccess = async function () { return true; };

  async function resolveSheetName(sheetName) {
    if (sheetName) return sheetName;
    const meta = await getSheetMeta();
    const first = meta.find((s) => !isSystemSheet(s.title));
    return first ? first.title : '';
  }

  // ------------------------------------------------------------------
  // Share-intent bootstrap: the native side stashes shared text/image and
  // calls window.__shareArrived (or we poll at startup). Once index.html's
  // add-card button is enabled, consume the share, upload images to a
  // "StudyShorts" Drive folder, and open the add-card dialog prefilled.
  // ------------------------------------------------------------------
  const SHARE_FOLDER_NAME = 'StudyShorts';
  const BG_FOLDER_NAME = '背景画像';
  let shareFolderId = null;
  let bgFolderId = null;
  let shareHandling = false;

  async function driveEnsureShareFolder() {
    if (shareFolderId) return shareFolderId;
    const q = "name='" + SHARE_FOLDER_NAME + "' and mimeType='application/vnd.google-apps.folder' and trashed=false";
    const res = await http(DRIVE_API + '?q=' + encodeURIComponent(q) +
      '&fields=' + encodeURIComponent('files(id,name)') + '&pageSize=1', { method: 'GET' });
    const files = (res && res.files) || [];
    if (files.length) { shareFolderId = files[0].id; return shareFolderId; }
    const created = await http(DRIVE_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: SHARE_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
    });
    shareFolderId = created.id;
    return shareFolderId;
  }

  async function driveEnsureBgFolder() {
    if (bgFolderId) return bgFolderId;
    const parentId = await driveEnsureDataFolder();
    const q = "name='" + BG_FOLDER_NAME + "' and mimeType='application/vnd.google-apps.folder' and '" + parentId + "' in parents and trashed=false";
    const res = await http(DRIVE_API + '?q=' + encodeURIComponent(q) +
      '&fields=' + encodeURIComponent('files(id,name)') + '&pageSize=1', { method: 'GET' });
    const files = (res && res.files) || [];
    if (files.length) { bgFolderId = files[0].id; return bgFolderId; }
    const created = await http(DRIVE_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: BG_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }),
    });
    bgFolderId = created.id;
    return bgFolderId;
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function driveUploadShareImage(mime, base64, folderId) {
    const targetFolder = folderId || await driveEnsureShareFolder();
    const boundary = 'studyshorts-share-' + Date.now();
    const meta = { name: 'shared-' + Date.now(), mimeType: mime, parents: [targetFolder] };
    const body = new Blob([
      '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
        JSON.stringify(meta) + '\r\n',
      '--' + boundary + '\r\nContent-Type: ' + mime + '\r\nContent-Transfer-Encoding: binary\r\n\r\n',
      base64ToBytes(base64),
      '\r\n--' + boundary + '--',
    ], { type: 'multipart/related; boundary=' + boundary });
    const created = await http(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      { method: 'POST', body });
    return created && created.id;
  }

  function shareTargetReady() {
    const btn = document.getElementById('addCardFromBooks');
    return Boolean(btn && !btn.disabled);
  }

  function openAddCardPrefill(questionText) {
    const btn = document.getElementById('addCardFromBooks');
    if (!btn || btn.disabled) return false;
    btn.click();
    const front = document.getElementById('cardFrontText');
    if (front) { front.value = questionText; front.focus(); }
    return true;
  }

  async function tryConsumeShare() {
    if (shareHandling || !shareTargetReady()) return;
    let raw = '';
    try { raw = window.AndroidBridge.consumePendingShare() || ''; } catch (e) { return; }
    if (!raw) return;
    let share = null;
    try { share = JSON.parse(raw); } catch (e) {}
    if (!share) return;
    shareHandling = true;
    try {
      let prefill = '';
      if (share.type === 'text') {
        prefill = String(share.text || '');
      } else if (share.type === 'image' && share.path) {
        const b64 = window.AndroidBridge.readFileBase64(share.path);
        if (!b64) throw new Error('共有画像を読み込めませんでした');
        const fileId = await driveUploadShareImage(String(share.mime || 'image/jpeg'), b64);
        if (fileId) prefill = 'https://drive.google.com/thumbnail?id=' + fileId;
      }
      if (prefill) openAddCardPrefill(prefill);
    } catch (e) {
      if (typeof window.showToast === 'function') window.showToast('共有コンテンツの取り込みに失敗しました');
      console.error('share import failed', e);
    } finally {
      shareHandling = false;
    }
  }

  if (window.AndroidBridge && typeof window.AndroidBridge.consumePendingShare === 'function') {
    const shareTimer = setInterval(() => {
      if (!shareTargetReady()) return;
      clearInterval(shareTimer);
      tryConsumeShare();
    }, 600);
    setTimeout(() => clearInterval(shareTimer), 60000);
    window.__shareArrived = function () { tryConsumeShare(); };
  }

  // ------------------------------------------------------------------
  // google.script.run shim
  // ------------------------------------------------------------------
  function invoke(method, args, onSuccess, onFailure) {
    const fn = Api[method];
    if (typeof fn !== 'function') {
      const err = new Error('Unknown server function: ' + method);
      if (onFailure) onFailure(err); else console.error(err);
      return;
    }
    Promise.resolve().then(() => fn.apply(null, args)).then(
      (result) => { if (onSuccess) onSuccess(result); },
      (error) => { if (onFailure) onFailure(error); else console.error(error); }
    );
  }

  function makeRunner(handlers) {
    return new Proxy(function () {}, {
      get(_t, prop) {
        if (prop === 'withSuccessHandler') {
          return (cb) => makeRunner({ ok: cb, err: handlers.err });
        }
        if (prop === 'withFailureHandler') {
          return (cb) => makeRunner({ ok: handlers.ok, err: cb });
        }
        if (prop === 'withUserObject') return () => makeRunner(handlers);
        if (typeof prop === 'string') {
          return (...args) => invoke(prop, args, handlers.ok, handlers.err);
        }
        return undefined;
      },
    });
  }

  window.google = window.google || {};
  window.google.script = { run: makeRunner({ ok: null, err: null }) };
})();
