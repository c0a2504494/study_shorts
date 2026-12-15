// Study Shorts 自動セットアップ — clasp で スプレッドシート + Apps Script + デプロイ を一括作成
// 使い方: setup-gas.bat をダブルクリック（または node setup-gas.js）
// 必要なのはブラウザでの同意クリックだけ。
const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = __dirname;
const dist = path.join(root, '.gas-dist');
const CLASP = 'npx --yes @google/clasp';

function run(cmd, opts = {}) {
  const r = spawnSync(cmd, { shell: true, stdio: 'inherit', cwd: dist, ...opts });
  if (r.status !== 0) throw new Error(`failed: ${cmd}`);
}
function out(cmd) {
  return execSync(cmd, { shell: true, cwd: dist, encoding: 'utf8' });
}
function openBrowser(url) {
  const c = process.platform === 'win32' ? `start "" "${url}"`
    : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  try { execSync(c, { shell: true }); } catch (_) {}
}

async function main() {
  console.log('=== Study Shorts セットアップ ===\n');

  fs.mkdirSync(dist, { recursive: true });
  fs.copyFileSync(path.join(root, 'Code.gs'), path.join(dist, 'Code.gs'));
  fs.copyFileSync(path.join(root, 'index.html'), path.join(dist, 'Index.html'));
  fs.copyFileSync(path.join(root, 'gas', 'appsscript.json'), path.join(dist, 'appsscript.json'));
  console.log('[1/4] ファイル準備 OK (.gas-dist/)\n');

  console.log('[2/4] Google ログイン（ブラウザで「許可」をクリック）');
  console.log('      ※初回のみ: https://script.google.com/home/usersettings で');
  console.log('        「Google Apps Script API」を ON にしてから続行してください。\n');
  openBrowser('https://script.google.com/home/usersettings');
  await new Promise((res) => { process.stdout.write('  準備できたら Enter: '); process.stdin.once('data', res); });
  run(`${CLASP} login`);

  console.log('\n[3/4] スプレッドシート + スクリプト作成 → コード送信');
  run(`${CLASP} create --type sheets --title "Study Shorts"`);
  run(`${CLASP} push -f`);

  console.log('\n[4/4] ウェブアプリとしてデプロイ');
  const dep = out(`${CLASP} deploy -d "Study Shorts"`);
  const id = (dep.match(/AKfyc[\w-]+/) || [])[0];
  if (!id) { console.log(dep); throw new Error('deployment ID が取れませんでした'); }
  const url = `https://script.google.com/macros/s/${id}/exec`;

  console.log('\n========================================');
  console.log('セットアップ完了！');
  console.log(`アプリURL: ${url}`);
  console.log('========================================');
  console.log('ブラウザで開く → 権限を「許可」するだけで使えます。');
  console.log('スマホはURLを開いて「ホーム画面に追加」。\n');
  fs.writeFileSync(path.join(dist, 'APP_URL.txt'), url + '\n');
  openBrowser(url);
}

main().catch((e) => {
  console.error('\nエラー:', e.message);
  console.error('Apps Script API が有効か確認: https://script.google.com/home/usersettings');
  process.exit(1);
});
