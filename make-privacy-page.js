// docs/privacy-policy.md → docs/index.html（GitHub Pages 用の公開ページ）
// 使い方: node make-privacy-page.js
// 依存パッケージなし。見出し・段落・箇条書き・表・強調・コード・リンクのみ対応。
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'docs', 'privacy-policy.md');
const OUT = path.join(__dirname, 'docs', 'index.html');

const escapeHtml = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(src) {
  let s = escapeHtml(src);
  // Markdown リンクは一度退避し、裸の URL をリンク化したあとで戻す
  const slots = [];
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) => {
    slots.push(`<a href="${url}">${text}</a>`);
    return `\u0000${slots.length - 1}\u0000`;
  });
  s = s.replace(/\b(https?:\/\/[^\s<>"]+[^\s<>".,;:)])/g, '<a href="$1">$1</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\u0000(\d+)\u0000/g, (m, n) => slots[Number(n)]);
  return s;
}

function splitRow(row) {
  return row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

function isSeparatorRow(row) {
  const cells = splitRow(row);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function renderTable(rows) {
  const head = splitRow(rows[0]);
  const body = rows.slice(1).filter((r) => !isSeparatorRow(r)).map(splitRow);
  const th = head.map((c) => `<th>${inline(c)}</th>`).join('');
  const tr = body
    .map((cells) => '<tr>' + cells.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>')
    .join('\n        ');
  return `<div class="table-wrap">\n        <table>\n          <thead><tr>${th}</tr></thead>\n          <tbody>${tr}</tbody>\n        </table>\n      </div>`;
}

function render(md) {
  const lines = md
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n');
  const out = [];
  let para = [];
  let i = 0;

  const flushPara = () => {
    if (para.length) {
      out.push(`<p>${inline(para.join(' '))}</p>`);
      para = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*$/.test(line)) {
      flushPara();
      i += 1;
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushPara();
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2].trim())}</h${level}>`);
      i += 1;
      continue;
    }

    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushPara();
      out.push('<hr>');
      i += 1;
      continue;
    }

    if (/^\s*\|/.test(line)) {
      flushPara();
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        rows.push(lines[i]);
        i += 1;
      }
      out.push(renderTable(rows));
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      flushPara();
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i += 1;
      }
      out.push('<ul>\n' + items.map((t) => `  <li>${inline(t)}</li>`).join('\n') + '\n</ul>');
      continue;
    }

    para.push(line.trim());
    i += 1;
  }
  flushPara();
  return out.join('\n');
}

const PAGE = (body) => `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Study Shorts — プライバシーポリシー / Privacy Policy</title>
<meta name="description" content="Study Shorts のプライバシーポリシー（日本語 / English）">
<style>
  :root {
    color-scheme: light dark;
    --bg: #f6fbf8;
    --fg: #12211a;
    --muted: #52685c;
    --card: #ffffff;
    --line: #d6e4dc;
    --accent: #1f8f63;
    --code: #eef5f1;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0b1310;
      --fg: #e8f2ec;
      --muted: #9db3a7;
      --card: #12211a;
      --line: #24382e;
      --accent: #4fd1a0;
      --code: #1b2b23;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 32px 18px 72px;
    background: var(--bg);
    color: var(--fg);
    font-family: system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans JP", sans-serif;
    line-height: 1.75;
    font-size: 15px;
  }
  main {
    max-width: 760px;
    margin: 0 auto;
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 18px;
    padding: 28px 26px 34px;
  }
  h1 { font-size: 24px; line-height: 1.35; margin: 0 0 8px; }
  h2 { font-size: 19px; margin: 34px 0 10px; padding-top: 18px; border-top: 1px solid var(--line); }
  h3 { font-size: 15.5px; margin: 22px 0 6px; color: var(--accent); }
  p { margin: 10px 0; }
  ul { margin: 10px 0; padding-left: 22px; }
  li { margin: 6px 0; }
  hr { border: 0; border-top: 1px solid var(--line); margin: 30px 0; }
  a { color: var(--accent); word-break: break-word; }
  code {
    background: var(--code);
    border-radius: 5px;
    padding: 1px 5px;
    font-size: 13px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  .table-wrap { overflow-x: auto; margin: 14px 0; }
  table { border-collapse: collapse; width: 100%; font-size: 14px; }
  th, td { border: 1px solid var(--line); padding: 8px 10px; text-align: left; vertical-align: top; }
  th { background: var(--code); }
  footer { max-width: 760px; margin: 18px auto 0; color: var(--muted); font-size: 12.5px; text-align: center; }
</style>
</head>
<body>
<main>
${body}
</main>
<footer>Study Shorts — generated from docs/privacy-policy.md</footer>
</body>
</html>
`;

const markdown = fs.readFileSync(SRC, 'utf8');
fs.writeFileSync(OUT, PAGE(render(markdown)), 'utf8');
console.log('written', path.relative(__dirname, OUT), fs.statSync(OUT).size, 'bytes');
