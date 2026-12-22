// Play ストア掲載用の画像を play-icon.svg から生成する。
// 使い方: node make-store-graphics.js
// 生成物: icon-512.png (512x512), feature-graphic-1024x500.png (1024x500)
// 依存パッケージなし。ローカルの Edge / Chrome をヘッドレスで起動して撮影する。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = __dirname;
const SVG = path.join(DIR, 'play-icon.svg');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'store-graphics-'));

const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
];

function findBrowser() {
  const found = BROWSERS.find((p) => fs.existsSync(p));
  if (!found) throw new Error('Edge / Chrome が見つかりません: ' + BROWSERS.join(', '));
  return found;
}

function shoot(name, html, width, height) {
  const page = path.join(TMP, name + '.html');
  const out = path.join(TMP, name + '.png');
  fs.writeFileSync(page, html, 'utf8');
  execFileSync(findBrowser(), [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--screenshot=' + out,
    '--window-size=' + width + ',' + height,
    'file:///' + page.replace(/\\/g, '/'),
  ], { stdio: 'ignore', timeout: 120000 });
  if (!fs.existsSync(out)) throw new Error('撮影に失敗: ' + name);
  const dest = path.join(DIR, name + '.png');
  fs.copyFileSync(out, dest);
  return dest;
}

function pngSize(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('PNG ではありません: ' + file);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const svgSource = fs.readFileSync(SVG, 'utf8');

// Play のアイコンは角丸なしの正方形で出す（角の透過はストア側で弾かれることがある）。
const squareSvg = svgSource.replace(/rx="(\d+)"/, 'rx="0"');

const page = (body, extraCss = '') => `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
  html, body { margin: 0; padding: 0; background: transparent; }
  ${extraCss}
</style></head><body>${body}</body></html>`;

const icon = shoot('icon-512', page(squareSvg, 'svg { display: block; }'), 512, 512);

// フィーチャーグラフィック: 左にアイコン、右にアプリ名と一言。
const feature = shoot('feature-graphic-1024x500', page(`
<div class="wrap">
  <div class="art">${svgSource.replace('width="512" height="512"', 'width="300" height="300"')}</div>
  <div class="text">
    <div class="title">Study Shorts</div>
    <div class="tagline">覚えるまで、スクロール。</div>
    <div class="sub">Google スプレッドシートがそのまま暗記カードに</div>
  </div>
</div>`, `
  .wrap {
    width: 1024px; height: 500px; display: flex; align-items: center;
    gap: 34px; padding: 0 56px; box-sizing: border-box;
    background: radial-gradient(circle at 18% 30%, #1d4b39 0%, #12231b 46%, #070d0a 100%);
    color: #eff6f1; font-family: "Yu Gothic UI", "Meiryo", system-ui, sans-serif;
  }
  .art { flex: 0 0 auto; line-height: 0; filter: drop-shadow(0 18px 40px rgb(0 0 0 / 55%)); }
  .art svg { display: block; border-radius: 64px; }
  .title { font-size: 78px; font-weight: 800; letter-spacing: -1px; line-height: 1.05; }
  .tagline { margin-top: 14px; font-size: 40px; font-weight: 700; color: #58d6a4; }
  .sub { margin-top: 18px; font-size: 24px; color: #a9c2b6; }
`), 1024, 500);

for (const file of [icon, feature]) {
  const { width, height } = pngSize(file);
  console.log('written', path.relative(DIR, file), width + 'x' + height, fs.statSync(file).size + ' bytes');
}

fs.rmSync(TMP, { recursive: true, force: true });
