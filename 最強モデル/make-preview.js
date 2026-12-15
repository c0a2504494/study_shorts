// Generates preview-<mode>.html from index.html for the html_preview tool
// (which rejects vh/dvh units and needs transitions disabled).
// Usage: node make-preview.js [title|books|study]   (default: title)
const fs = require('fs');
const mode = process.argv[2] || 'title';
let s = fs.readFileSync('index.html', 'utf8');
s = s.replace(/([0-9.]+)dvh/g, (m, n) => Math.round(n * 8.44) + 'px');
s = s.replace(/([0-9.]+)vh/g, (m, n) => Math.round(n * 8.44) + 'px');

const steps = {
  title: [],
  books: [
    'var t=document.getElementById("titleStart");if(t)t.click();',
  ],
  booksEdit: [
    'var t=document.getElementById("titleStart");if(t)t.click();',
    'var b=document.getElementById("toggleBookEdit");if(b)b.click();',
    'var f=document.querySelector(".book-toggle");if(f)f.click();',
  ],
  booksSearch: [
    'var t=document.getElementById("titleStart");if(t)t.click();',
    'var i=document.getElementById("bookSearchInput");if(i){i.value="apple";i.dispatchEvent(new Event("input"));}',
  ],
  study: [
    'var t=document.getElementById("titleStart");if(t)t.click();',
    'var c=document.querySelector(".book-cover");if(c)c.click();',
  ],
  studyRevealed: [
    'var t=document.getElementById("titleStart");if(t)t.click();',
    'var c=document.querySelector(".book-cover");if(c)c.click();',
    'if(typeof setAnswerVisible==="function"){setAnswerVisible(true);if(typeof updateSlides==="function")updateSlides();}',
  ],
  mastery: [
    'var t=document.getElementById("titleStart");if(t)t.click();',
    'var c=document.querySelector(".book-cover");if(c)c.click();',
    'var p=document.querySelector(".profile-action");if(p)p.click();',
  ],
  comments: [
    'var t=document.getElementById("titleStart");if(t)t.click();',
    'var c=document.querySelector(".book-cover");if(c)c.click();',
    'var p=document.querySelector(".comment-action");if(p)p.click();',
  ],
  cardAdd: [
    'var t=document.getElementById("titleStart");if(t)t.click();',
    'var a=document.getElementById("addCardFromBooks");if(a)a.click();',
  ],
  cardTable: [
    'var t=document.getElementById("titleStart");if(t)t.click();',
    'var a=document.getElementById("showCardTable");if(a)a.click();',
  ],
  settings: [
    'var t=document.getElementById("titleStart");if(t)t.click();',
    'var c=document.querySelector(".book-cover");if(c)c.click();',
    'var m=document.getElementById("menuButton");if(m)m.click();',
  ],
};
const chain = (steps[mode] || []).map((c, i) =>
  `      requestAnimationFrame(function(){ ${c} NEXT${i} });`).join('\n');
// build nested rAF chain
let inner = 'var l=document.getElementById("loadingScreen");if(l)l.classList.remove("visible");var ts=document.getElementById("toast");if(ts)ts.classList.remove("visible");';
for (let i = (steps[mode] || []).length - 1; i >= 0; i--) {
  inner = `requestAnimationFrame(function(){ ${steps[mode][i]} ${inner} });`;
}

const inject = [
  '<style>*{transition:none!important;animation:none!important}</style>',
  '<script>',
  'window.addEventListener("DOMContentLoaded",function(){',
  '  requestAnimationFrame(function(){',
  `    ${inner}`,
  '  });',
  '});',
  '</script>',
].join('');
s = s.replace('</body>', inject + '</body>');
const out = `preview-${mode}.html`;
fs.writeFileSync(out, s);
console.log('written', out, s.length);
