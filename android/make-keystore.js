// アップロード用キーストアと keystore.properties をまとめて作る。
// 使い方（android/ で実行）:
//   node make-keystore.js
// パスワードは端末上で非表示入力し、ファイルにだけ書く（チャットやシェル履歴に残さない）。
// 自動化したい場合のみ STORE_PASSWORD 環境変数で渡せる。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const DIR = __dirname;
const KEYSTORE = path.join(DIR, 'study-shorts-upload.jks');
const PROPS = path.join(DIR, 'keystore.properties');
const MIN_LEN = 8;

function findKeytool() {
  const candidates = [];
  if (process.env.JAVA_HOME) candidates.push(path.join(process.env.JAVA_HOME, 'bin', 'keytool.exe'));
  for (const base of ['C:/Program Files/Java', 'C:/Program Files/Eclipse Adoptium', 'C:/Program Files/Microsoft']) {
    if (!fs.existsSync(base)) continue;
    for (const dir of fs.readdirSync(base)) {
      candidates.push(path.join(base, dir, 'bin', 'keytool.exe'));
    }
  }
  const found = candidates.find((p) => fs.existsSync(p));
  if (found) return found;
  const onPath = spawnSync('keytool', ['-help'], { stdio: 'ignore' });
  if (!onPath.error) return 'keytool';
  throw new Error('keytool が見つかりません。JAVA_HOME を設定するか JDK を入れてください。');
}

function ask(question, fallback) {
  // 非対話（CI・パイプ実行）では既定値を使う
  if (!process.stdin.isTTY) {
    console.log(question + fallback);
    return Promise.resolve(fallback);
  }
  const readline = require('readline');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      const trimmed = answer.trim();
      resolve(trimmed || fallback);
    });
  });
}

function askHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
      reject(new Error('パスワード入力を隠せません。cmd.exe か PowerShell の通常ウィンドウで実行してください。'));
      return;
    }
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\n中止しました\n');
          process.exit(130);
        } else if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          cleanup();
          process.stdout.write('\n');
          resolve(value);
          return;
        } else if (ch === '\u007f' || ch === '\b') {
          if (value.length) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
        } else if (ch >= ' ') {
          value += ch;
          process.stdout.write('*');
        }
      }
    };
    stdin.on('data', onData);
  });
}

function runKeytool(keytool, args) {
  const res = spawnSync(keytool, args, { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error('keytool が失敗しました:\n' + (res.stdout || '') + (res.stderr || ''));
  }
  return (res.stdout || '') + (res.stderr || '');
}

async function main() {
  const keytool = findKeytool();
  console.log('keytool:', keytool);

  if (fs.existsSync(KEYSTORE)) throw new Error(KEYSTORE + ' は既にあります。作り直す場合は手動で退避してください。');
  if (fs.existsSync(PROPS)) throw new Error(PROPS + ' は既にあります。作り直す場合は手動で退避してください。');

  const alias = await ask('キーの別名 [studyshorts]: ', 'studyshorts');
  const owner = await ask('証明書の名前（開発者名） [Study Shorts]: ', 'Study Shorts');

  let password = process.env.STORE_PASSWORD;
  if (!password) {
    password = await askHidden('キーストアのパスワード（' + MIN_LEN + '文字以上・画面には出ません）: ');
    const again = await askHidden('もう一度入力: ');
    if (password !== again) throw new Error('パスワードが一致しません。');
  }
  if (password.length < MIN_LEN) throw new Error('パスワードが短すぎます（' + MIN_LEN + '文字以上）。');

  runKeytool(keytool, [
    '-genkeypair', '-v',
    '-keystore', KEYSTORE,
    '-alias', alias,
    '-keyalg', 'RSA',
    '-keysize', '4096',
    '-validity', '10000',
    '-storepass', password,
    '-keypass', password,
    '-dname', 'CN=' + owner + ', O=' + owner + ', C=JP',
  ]);

  fs.writeFileSync(PROPS, [
    '# このファイルはコミットしない（.gitignore 済み）。',
    'storeFile=' + path.basename(KEYSTORE),
    'storePassword=' + password,
    'keyAlias=' + alias,
    'keyPassword=' + password,
    '',
  ].join('\n'), 'utf8');

  const details = runKeytool(keytool, ['-list', '-v', '-keystore', KEYSTORE, '-alias', alias, '-storepass', password]);
  const fingerprints = details.split('\n')
    .map((line) => line.trim())
    .filter((line) => /^(SHA1|SHA256):/.test(line));

  console.log('\n作成しました:');
  console.log('  ' + KEYSTORE);
  console.log('  ' + PROPS);
  for (const line of fingerprints) console.log('  ' + line);
  console.log('\n次にやること:');
  console.log('  1. 上の SHA1 を Google Cloud → OAuth クライアント（Android / com.studyshorts.app）に追加');
  console.log('  2. .jks とパスワードを別々の場所にバックアップ（紛失すると更新版を出せません）');
  console.log('  3. gradle bundleRelease で AAB を作成');
}

main().catch((e) => {
  console.error('\nエラー:', e.message);
  process.exit(1);
});
