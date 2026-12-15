const fs = require('fs');
let s = fs.readFileSync('index.html', 'utf8');
s = s.replace(/([0-9.]+)dvh/g, (m, n) => Math.round(n * 8.44) + 'px');
s = s.replace(/([0-9.]+)vh/g, (m, n) => Math.round(n * 8.44) + 'px');
const inject = [
  '<style>*{transition:none!important;animation:none!important}</style>',
  '<script>',
  'window.addEventListener("DOMContentLoaded",function(){',
  '  requestAnimationFrame(function(){',
  '    var t=document.getElementById("titleStart");if(t)t.click();',
  '    requestAnimationFrame(function(){',
  '      var b=document.getElementById("toggleBookEdit");if(b)b.click();',
  '      requestAnimationFrame(function(){',
  '        var f=document.querySelector(".book-toggle");if(f)f.click();',
  '        var l=document.getElementById("loadingScreen");if(l)l.classList.remove("visible");',
  '        var ts=document.getElementById("toast");if(ts)ts.classList.remove("visible");',
  '      });',
  '    });',
  '  });',
  '});',
  '</script>',
].join('');
s = s.replace('</body>', inject + '</body>');
fs.writeFileSync('preview-bookshelf.html', s);
console.log('written', s.length);
