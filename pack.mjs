// pack.mjs: inline the built module bundle and the packed scans into one HTML, then kit/one.mjs turns it into the final single file
import fs from 'node:fs';
import path from 'node:path';
const dist = 'dist';
let h = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const assets = fs.readFileSync(path.join(dist, 'assets.js'), 'utf8');
// classic script with the packed Poly Haven scans
h = h.replace(/<script src="(?:\.\/)?assets\.js"><\/script>/, () => `<script>${assets.replace(/<\/script/gi, '<\\/script')}</script>`);
// the module bundle
h = h.replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/, (m, src) => {
  const code = fs.readFileSync(path.join(dist, src.replace(/^\.\//, '')), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script type="module">\n${code}\n</script>`;
});
if (/src="\.\/assets\//.test(h)) throw new Error('un-inlined script left');
fs.writeFileSync('packed.html', h);
console.log('packed.html', (h.length / 1e6).toFixed(1), 'MB');
