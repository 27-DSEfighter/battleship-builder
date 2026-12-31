// split.mjs: break the packed single-file build into a static site folder (index.html, css, js, assets/sky, assets/textures, assets/models)
import fs from 'node:fs';
import path from 'node:path';
const out = path.resolve('../battleship-realistic');
const dist = path.resolve('dist');
fs.rmSync(out, { recursive: true, force: true });
for (const d of ['css', 'js', 'assets/sky', 'assets/textures', 'assets/models']) fs.mkdirSync(path.join(out, d), { recursive: true });

// 1) assets: decode every packed entry to its own file
const packed = JSON.parse(fs.readFileSync(path.join(dist, 'assets.js'), 'utf8').replace(/^[^{]*/, '').replace(/;\s*$/, ''));
const MODELS = new Set(['namaqualand_cliff_01', 'coast_rocks_01', 'rock_face_01', 'rock_07']);
const TEX = new Set(['rusty_metal_02', 'wood_floor_worn', 'rock_face_03', 'coast_sand_01']); // scans the game actually uses
const SKY = 'kloofendal_48d_partly_cloudy_puresky';
const manifest = {}; const files = [];
for (const [k, v] of Object.entries(packed)) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(v);
  if (!m) throw new Error('not a data uri: ' + k);
  const buf = Buffer.from(m[2], 'base64');
  let rel, ext;
  if (/_(diff|nor|arm)$/.test(k)) { if (!TEX.has(k.replace(/_(diff|nor|arm)$/, ''))) { files.push(['(skipped, unused) ' + k, buf.length]); continue; } ext = 'jpg'; rel = `assets/textures/${k}.${ext}`; }
  else if (k === SKY) { ext = 'hdr'; rel = `assets/sky/${k}.${ext}`; }
  else if (MODELS.has(k)) { ext = 'gltf'; rel = `assets/models/${k}.${ext}`; }
  else { files.push(['(skipped, unused) ' + k, buf.length]); continue; }
  fs.writeFileSync(path.join(out, rel), buf);
  manifest[k] = rel; files.push([rel, buf.length]);
}
fs.writeFileSync(path.join(out, 'assets/assets.js'), '// manifest: key -> file for every packed Poly Haven scan (CC0). Loaded before the game script.\nglobalThis.ASSETS = ' + JSON.stringify(manifest, null, 1) + ';\n');

// 2) css out of the built html
let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const sm = /<style>([\s\S]*?)<\/style>/.exec(html);
if (!sm) throw new Error('no style block');
fs.writeFileSync(path.join(out, 'css/style.css'), sm[1].trim() + '\n');
html = html.replace(sm[0], '<link rel="stylesheet" href="./css/style.css">');

// 3) the game bundle -> js/app.js (with the three.js licence notice kept on top)
const js = /<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/.exec(html);
if (!js) throw new Error('no module script');
const lic = fs.readFileSync('node_modules/three/LICENSE', 'utf8').trim().replace(/--+/g, '-');
const code = fs.readFileSync(path.join(dist, js[1].replace(/^\.\//, '')), 'utf8');
fs.writeFileSync(path.join(out, 'js/app.js'), `/* This file bundles three.js (https://threejs.org), MIT licensed:\n${lic}\n*/\n` + code + '\n');
html = html.replace(js[0], '<script type="module" src="./js/app.js"></script>');

// 4) the classic assets script -> manifest
const as = /<script src="(?:\.\/)?assets\.js"><\/script>/.exec(html);
if (!as) throw new Error('no assets script tag');
html = html.replace(as[0], '<script src="./assets/assets.js"></script>');
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
files.push(['index.html', Buffer.byteLength(html)], ['css/style.css', fs.statSync(path.join(out, 'css/style.css')).size], ['js/app.js', fs.statSync(path.join(out, 'js/app.js')).size], ['assets/assets.js', fs.statSync(path.join(out, 'assets/assets.js')).size]);
files.sort((a, b) => b[1] - a[1]);
let total = 0;
for (const [f, n] of files) { total += n; console.log((n / 1e6).toFixed(2).padStart(7), 'MB ', f); }
console.log('total', (total / 1e6).toFixed(1), 'MB');
