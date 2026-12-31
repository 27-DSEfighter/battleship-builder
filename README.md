# 模組化戰艦 — realistic version

A static site: open `index.html` through any web server (GitHub Pages, `npx serve`, etc.).
The single-file `battleship-realistic.html` is the version that also opens by double click without a server.

## Folder layout

| Path | What it is |
|---|---|
| `index.html` | the page (markup only, loads the CSS, the manifest and the game script) |
| `css/style.css` | HUD styling |
| `js/app.js` | the game code + three.js r185, bundled (MIT licence text is at the top of the file) |
| `assets/assets.js` | manifest: asset key → file path, loaded before `js/app.js` |
| `assets/sky/` | HDR sky photo (`kloofendal_48d_partly_cloudy_puresky.hdr`) |
| `assets/textures/` | surface scans: `*_diff.jpg` (colour), `*_nor.jpg` (normals), `*_arm.jpg` (AO/roughness/metal) for `rusty_metal_02`, `wood_floor_worn`, `rock_face_03`, `coast_sand_01` |
| `assets/models/` | scanned rock/cliff models (`.gltf` with embedded textures) |

## Publishing on GitHub Pages

1. Create a repository and upload the **contents of this folder** (keep the folder names).
2. Settings → Pages → Source: *Deploy from a branch*, branch `main`, folder `/ (root)` → Save.
3. The game is served at `https://<user>.github.io/<repo>/`.

Every file is under 6 MB, so the GitHub web uploader accepts them.

## Credits and licences

- Sky photo, textures and rock models: Poly Haven (https://polyhaven.com), CC0 — no credit needed.
- three.js (https://threejs.org), MIT licence.
- Game code and kit: yours / the make-it-realistic kit.
