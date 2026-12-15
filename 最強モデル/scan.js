const fs = require('fs');
const s = fs.readFileSync('index.html', 'utf8');
const names = ['__handleAndroidBack','appModalDialog','appModal','bulkAdd','renameSheet','deleteSheet','renameBook','deleteBook','再読み込み','signOut','switchAccount','appDialog','openAppDialog','bookCardMenu','accountRow','listSpreadsheets','drive.files','bulkAddStudyCards','renameStudySheet','deleteStudySheet','getSpreadsheetList','switchSpreadsheet','sheetPicker','spreadsheetPicker','reloadBooks','retryLoad','online'];
for (const n of names) {
  const m = s.split(n).length - 1;
  if (m > 1) console.log(n.padEnd(24), 'x' + (m - 1));
}
const b = fs.readFileSync('android/app/src/main/assets/www/api-bridge.js', 'utf8');
console.log('\napi-bridge functions:');
console.log([...b.matchAll(/function\s+(\w+)\s*\(/g)].map(m => m[1]).join(', '));
console.log('\napi-bridge exposed methods:');
console.log([...b.matchAll(/(\w+)\s*:\s*(?:async\s+)?function|(\w+)\s*\(/g)].length, 'rough count');
const g = fs.readFileSync('Code.gs', 'utf8');
console.log('\nCode.gs functions:');
console.log([...g.matchAll(/function\s+(\w+)\s*\(/g)].map(m => m[1]).join(', '));
