import { paint } from './paint';
import * as THREE from 'three';
import { deckCells, halfBeamAt } from '../core/hullMath';
import { CELL_SIZE, type HullParams } from '../core/types';
// @ts-ignore
import { surface } from '../../kit/look.js';

// uniforms shared by the hull shaders so grime follows the real waterline and deck edge
const U = { uDraft: { value: 6 }, uDeck: { value: 10 } };

const hullHook = {
  pars: 'uniform float uDraft, uDeck;',
  color: `
    { float side = smoothstep(.3, .8, abs(vWn.x));
      float grime = smoothstep(uDraft + 2.4, uDraft + 0.05, vWp.y);
      float salt = vn(vec2(vWp.z * .33, vWp.y * 1.1)) * .5 + vn(vec2(vWp.z * 1.7 + 5., vWp.y * 2.7)) * .5;
      diffuseColor.rgb *= (.88 + .24 * salt) * mix(1., .70, grime * side);
      // anti-fouling red shows through the black boot-top right at the waterline
      float boot = smoothstep(.55, 1., side) * smoothstep(1.05, .55, uDraft + 1.35 - vWp.y) * step(uDraft - .2, vWp.y);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.30, .075, .05), boot * .8);
      float rust = 0.; // no streaks: clean warship paint
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.30, .155, .085), rust); }`,
  rough: `roughnessFactor += .10 * smoothstep(.68, .95, vn(vec2(vWp.z * .8 + 13., vWp.y * .35))) * smoothstep(.2, 2.5, vWp.y) * abs(vWn.x);`,
};
const deckHook = {
  pars: '',
  color: `{ float v = vn(vWp.xz * .21 + 4.) * .6 + vn(vWp.xz * .9) * .4; diffuseColor.rgb *= .78 + .36 * v; float worn = smoothstep(.55, .9, vn(vec2(vWp.x * .09, vWp.z * .05) + 9.)); diffuseColor.rgb *= mix(1., .8, worn); }`,
};

const upperMat = paint( { metres: 2.8, local: true, tint: '#d4e0e7', rough: .46, bump: 1.0, vary: .28, key: 'hullUpper', uniforms: U, hook: hullHook });
const bandMat = paint( { metres: 1.9, local: true, tint: '#1a1e21', rough: .5, bump: 1.0, vary: .3, key: 'hullBand', uniforms: U });
const bottomMat = paint( { metres: 2.3, local: true, tint: '#7a342b', rough: .7, bump: 1.0, vary: .3, key: 'hullBottom', uniforms: U });
const deckMat = surface('wood_floor_worn', { metres: 2.6, local: true, tint: '#f8efdb', rough: .17, bump: 1.0, vary: .3, key: 'hullDeck', hook: deckHook });
const gridMat = new THREE.LineBasicMaterial({ color: '#2c251c', transparent: true, opacity: .5 });
const railMat = new THREE.MeshStandardMaterial({ color: '#3d4348', roughness: .6, metalness: .55 });
const wireMat = new THREE.LineBasicMaterial({ color: '#262a2e', transparent: true, opacity: .5 });
const portGlass = new THREE.MeshPhysicalMaterial({ color: '#0a1015', roughness: .07, metalness: 0, clearcoat: 1, clearcoatRoughness: .04, envMapIntensity: 1.4 });
const portRim = new THREE.MeshStandardMaterial({ color: '#7c858a', roughness: .6, metalness: .5 });
const blackMat = new THREE.MeshStandardMaterial({ color: '#06080a', roughness: .9, metalness: .1, envMapIntensity: .25 });
const ventMat = new THREE.MeshStandardMaterial({ color: '#0a0d10', roughness: .85, metalness: .1, envMapIntensity: .3 });
const canvasMat = new THREE.MeshStandardMaterial({ color: '#c9c6ba', roughness: .92, metalness: 0 });
const woodMat = new THREE.MeshStandardMaterial({ color: '#7a6a52', roughness: .8, metalness: 0 });
const brassMat = new THREE.MeshStandardMaterial({ color: '#8a7642', roughness: .38, metalness: .85, envMapIntensity: 1.1 });
const lensMat = new THREE.MeshPhysicalMaterial({ color: '#d9e4ea', roughness: .05, metalness: 0, clearcoat: 1, envMapIntensity: 1.6 });
const propMat = new THREE.MeshStandardMaterial({ color: '#8a6a3a', roughness: .32, metalness: .9, envMapIntensity: 1.2 });
const wakeFoamMat = new THREE.MeshBasicMaterial({ color: '#dfe8ec', transparent: true, opacity: .28, depthWrite: false, side: THREE.DoubleSide });

type V = [number, number, number];

/** deck sheer: the deck rises toward the bow and, a little less, toward the stern (metres) */
const sheerAt = (hull: HullParams, z: number) => {
  const u = Math.max(-1, Math.min(1, (2 * z) / hull.length));
  return u >= 0 ? 1.1 * u * u : 0.5 * u * u;
};
/** hull section: rounded bilge up to `bilge`, then a straight tumbled-in side; scale 1 at the deck edge */
export function hullWidthScale(hull: HullParams, y: number) {
  const bilge = hull.height * 0.35;
  const yc = Math.max(0, Math.min(hull.height, y));
  return yc < bilge ? (0.9 * yc) / bilge : 0.9 + (0.1 * (yc - bilge)) / (hull.height - bilge);
}
/** bow flare and forefoot rise: extra half-beam added to the upper hull near the stem */
function flareAt(hull: HullParams, z: number, y: number) {
  const half = hull.length / 2, s = (z - half * 0.42) / (half * 0.58);
  if (s <= 0) return 0;
  const t = Math.pow(Math.min(1, s), 2.2);
  const up = Math.max(0, (y - hull.height * 0.2) / (hull.height * 0.8));
  const rise = Math.max(0, 1 - y / (hull.height * 0.32));
  return (hull.beam * 0.09) * t * (0.35 + 0.65 * Math.min(1, up + rise * 0.9));
}

// cloth flag that ripples in the wind (shared time uniform)
const flagT = { value: 0 };
export const tickFlags = (t: number) => { flagT.value = t; };
export function makeFlag(w: number, h: number, colorA: string, colorB: string) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const x = c.getContext('2d')!;
  x.fillStyle = colorA; x.fillRect(0, 0, 128, 64);
  x.fillStyle = colorB; x.fillRect(0, 22, 128, 20);
  x.fillStyle = 'rgba(0,0,0,.22)'; x.fillRect(0, 0, 128, 4); x.fillRect(0, 60, 128, 4);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(w, h, 10, 5);
  geo.rotateY(Math.PI / 2); geo.translate(0, 0, -w / 2);
  const mat = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: .92, metalness: 0 });
  mat.onBeforeCompile = (s: any) => {
    s.uniforms.uFt = flagT;
    s.vertexShader = 'uniform float uFt;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      { float k = clamp(-position.z / ${w.toFixed(2)}, 0., 1.); transformed.y += sin(position.z * 3.2 + uFt * 5.5) * .16 * k + sin(position.z * 6.1 + position.y * 3. + uFt * 8.3) * .05 * k; transformed.x += sin(position.z * 2.4 + uFt * 4.1) * .12 * k; }`);
  };
  mat.customProgramCacheKey = () => 'flag';
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return m;
}

/** 局部座標：龍骨 y=0、甲板中段 y=H（艏艉有舷弧）、吃水線以下為紅色艦底 */
export function buildHull(hull: HullParams, draft: number): THREE.Group {
  const N = 64, L = hull.length, H = hull.height, half = L / 2;
  U.uDraft.value = draft; U.uDeck.value = H;
  const z = (i: number) => -half + (L * i) / N;
  const deckY = (zz: number) => H + sheerAt(hull, zz);
  const point = (i: number, y: number, side: number): V => {
    const zz = z(i), k = Math.min(1, y / H);
    const w = halfBeamAt(hull, Math.min(zz, half)) * hullWidthScale(hull, y) + flareAt(hull, zz, y) * k;
    return [side * w, y + sheerAt(hull, zz), zz];
  };
  const d0 = Math.max(0, Math.min(H, draft)), d1 = Math.max(d0, Math.min(H - 0.8, draft + 2.6));

  const grid = (levels: number[], mat: THREE.Material): THREE.Mesh | null => {
    if (levels.length < 2) return null;
    const M = levels.length, pos: number[] = [], idx: number[] = [];
    for (const side of [-1, 1]) {
      const base = pos.length / 3;
      for (let i = 0; i <= N; i++) for (let j = 0; j < M; j++) pos.push(...point(i, levels[j], side));
      for (let i = 0; i < N; i++) for (let j = 0; j < M - 1; j++) {
        const a = base + i * M + j, b = base + (i + 1) * M + j, c = base + (i + 1) * M + j + 1, d = base + i * M + j + 1;
        if (side > 0) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
      }
    }
    // 艉封板 (flat transom, own vertices so its normal stays -z)
    for (let j = 0; j < M - 1; j++) {
      const y0 = levels[j], y1 = levels[j + 1], base = pos.length / 3;
      pos.push(...point(0, y0, -1), ...point(0, y0, 1), ...point(0, y1, 1), ...point(0, y1, -1));
      idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  };
  const lerp = (a: number, b: number, n: number) => Array.from({ length: n }, (_, k) => a + ((b - a) * (k + 1)) / n);
  const bottomLv = d0 > 0.05 ? [0, ...lerp(0, H * 0.35, 3), ...(d0 > H * 0.35 ? lerp(H * 0.35, d0, 2) : []), d0].filter((v, k, a) => k === 0 || v > a[k - 1] + 0.02) : [];
  const bandLv = d1 > d0 + 0.05 ? [d0, d1] : [];
  const upperLv = H > d1 + 0.05 ? [d1, ...lerp(d1, H, 5), H] : [];

  const g = new THREE.Group();
  for (const [lv, mat] of [[bottomLv, bottomMat], [bandLv, bandMat], [upperLv, upperMat]] as const) {
    const m = grid(lv as number[], mat);
    if (m) g.add(m);
  }

  // deck (indexed strip following the sheer, smooth up normals)
  {
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= N; i++) { pos.push(...point(i, H, -1), ...point(i, H, 1)); }
    for (let i = 0; i < N; i++) { const a = i * 2, b = (i + 1) * 2, c = b + 1, d = a + 1; idx.push(a, b, c, a, c, d); }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    dg.setIndex(idx); dg.computeVertexNormals();
    const deck = new THREE.Mesh(dg, deckMat);
    deck.castShadow = deck.receiveShadow = true;
    g.add(deck);
  }

  // build grid lines (kept: they show where parts may go), seated on the sheered deck
  const lines: V[] = [];
  const h = CELL_SIZE / 2;
  for (const c of deckCells(hull)) {
    const x = c.gx * CELL_SIZE, cz = c.gz * CELL_SIZE, y = deckY(cz) + 0.05;
    const p: V[] = [[x - h, y, cz - h], [x + h, y, cz - h], [x + h, y, cz + h], [x - h, y, cz + h]];
    p.forEach((v, i) => lines.push(v, p[(i + 1) % 4]));
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lines.flat(), 3));
  g.add(new THREE.LineSegments(lg, gridMat));

  g.add(deckDetail(hull, H, draft));
  g.add(underwaterGear(hull, H, draft));
  return g;
}

/** 水下：舵、兩軸、四葉螺旋槳、艉材 */
function underwaterGear(hull: HullParams, H: number, draft: number): THREE.Group {
  const g = new THREE.Group();
  const L = hull.length, half = L / 2;
  const yS = Math.max(0.5, Math.min(H - 0.3, draft + 0.3)), yP = Math.max(0.45, yS - 0.35);
  // rudder with stock
  {
    const r = new THREE.Group();
    const blade = new THREE.BoxGeometry(0.32, H * 0.62, L * 0.055);
    blade.translate(0, 0, 0);
    const m = new THREE.Mesh(blade, bottomMat);
    m.position.set(0, yS, -half + 1.0);
    const stock = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, H * 0.9, 8), railMat);
    stock.position.set(0, H * 0.45 + 0.1, -half + 0.35);
    r.add(m, stock);
    r.children.forEach((c) => { c.castShadow = true; });
    g.add(r);
  }
  // shafts + propellers (each shaft exits through a strut bracket)
  for (const s of [-1, 1]) {
    const x = s * Math.min(4.2, hull.beam * 0.13);
    const zStern = -half + 1.2, zShaft = -half + 1.4, zProp = -half + 0.35;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, L * 0.3, 8).rotateX(Math.PI / 2), railMat);
    shaft.position.set(x, yS + 0.05, zShaft - L * 0.1);
    g.add(shaft);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.4, 0.9), railMat);
    strut.position.set(x, yS + 0.55, zStern - 0.6);
    g.add(strut);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.2, 0.9, 10).rotateX(Math.PI / 2), propMat);
    hub.position.set(x, yP, zProp);
    g.add(hub);
    const bladeGeo = new THREE.BoxGeometry(0.16, 2.3, 0.56);
    bladeGeo.translate(0, 1.15, 0);
    for (let k = 0; k < 4; k++) {
      const b = new THREE.Mesh(bladeGeo, propMat);
      b.position.set(x, yP, zProp - 0.05);
      b.rotation.set(0, 0, (k * Math.PI) / 2 + 0.35);
      b.scale.set(1, 1, 0.75);
      g.add(b);
    }
  }
  // wake foam at the stern waterline (hidden by the wake ribbon once the ship is under way; visible while moored)
  g.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/** railings, portholes, anchors, bollards, capstan, boats, vents, searchlights and ensign */
function deckDetail(hull: HullParams, H: number, draft: number): THREE.Group {
  const g = new THREE.Group();
  const L = hull.length, half = L / 2;
  const hb = (zz: number) => halfBeamAt(hull, Math.max(-half, Math.min(half, zz)));
  const deckY = (zz: number) => H + sheerAt(hull, zz);
  const wAt = (y: number, zz: number) => hb(zz) * hullWidthScale(hull, y) + flareAt(hull, zz, y) * Math.min(1, y / H);
  const o = new THREE.Object3D();

  // ---- railings: stanchions (instanced) + three wires per side, following the sheer
  const postGeo = new THREE.CylinderGeometry(0.035, 0.05, 1.1, 6).translate(0, 0.55, 0);
  const posts: [number, number, number][] = [];
  const wire: number[] = [];
  for (const s of [-1, 1]) {
    let prev: V | null = null;
    for (let zz = -half + 1.6; zz <= half - 1.6; zz += 2.6) {
      const w = wAt(H, zz) - 0.14;
      if (w < 0.7) { prev = null; continue; }
      const x = s * w, y = deckY(zz);
      posts.push([x, y, zz]);
      if (prev) for (const dy of [0.42, 0.78, 1.08]) wire.push(prev[0], prev[1] + dy, prev[2], x, y + dy, zz);
      prev = [x, y, zz];
    }
  }
  const im = new THREE.InstancedMesh(postGeo, railMat, posts.length);
  posts.forEach(([x, y, zz], i) => { o.position.set(x, y, zz); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
  im.castShadow = true; im.receiveShadow = true;
  g.add(im);
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  g.add(new THREE.LineSegments(wg, wireMat));

  // ---- portholes along the upper hull side
  const ports: [number, number, number][] = [];
  for (let zz = -half + 4; zz <= half - 4; zz += 3.4) {
    const y = deckY(zz) - 1.0;
    if (y < draft + 0.7) continue;
    const w = wAt(y, zz);
    if (w < 2.0) continue;
    for (const s of [-1, 1]) ports.push([s * (w + 0.02), y, zz]);
  }
  if (ports.length) {
    const disc = new THREE.CylinderGeometry(0.3, 0.3, 0.08, 14).rotateZ(Math.PI / 2);
    const rim = new THREE.TorusGeometry(0.33, 0.06, 6, 16).rotateY(Math.PI / 2);
    const gi = new THREE.InstancedMesh(disc, portGlass, ports.length), ri = new THREE.InstancedMesh(rim, portRim, ports.length);
    ports.forEach(([x, y, zz], i) => { o.position.set(x, y, zz); o.rotation.set(0, 0, 0); o.updateMatrix(); gi.setMatrixAt(i, o.matrix); ri.setMatrixAt(i, o.matrix); });
    g.add(gi, ri);
  }

  // ---- anchors: stock, shank and two flukes seated against the bow plating
  for (const s of [-1, 1]) {
    const zz = half - 5.0, y = Math.max(draft + 1.6, deckY(half - 5.0) - 1.7);
    const x = wAt(y, zz) + 0.12;
    const a = new THREE.Group();
    const shank = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.9, 0.34), blackMat); shank.position.y = 0.15;
    const stock = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.9, 8).rotateX(Math.PI / 2), blackMat); stock.position.y = 1.05;
    const fluke = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.75, 0.72), blackMat); fluke.position.set(0, -0.95, 0); fluke.rotation.x = 0.32;
    a.add(shank, stock, fluke);
    a.position.set(s * x, y, zz);
    a.rotation.y = s * -0.2;
    a.traverse((c) => { c.castShadow = true; });
    g.add(a);
    // hawse pipe (dark opening) just above the anchor
    const hw = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.1, 14).rotateZ(Math.PI / 2), blackMat);
    hw.position.set(s * (wAt(deckY(zz) - 0.7, zz) + 0.03), deckY(zz) - 0.75, zz + 0.9);
    g.add(hw);
  }

  // ---- bollards (pairs) and capstan
  const bollGeo = new THREE.CylinderGeometry(0.17, 0.22, 0.75, 8).translate(0, 0.375, 0);
  const bol: [number, number, number][] = [];
  for (const zz of [half - 9, half - 22, -half + 10, -half + 24, 0]) {
    const w = wAt(H, zz) - 1.1;
    if (w < 1.2) continue;
    for (const s of [-1, 1]) bol.push([s * w, deckY(zz), zz]);
  }
  const bi = new THREE.InstancedMesh(bollGeo, railMat, bol.length * 2);
  bol.forEach(([x, y, zz], i) => {
    o.position.set(x - 0.3, y, zz); o.updateMatrix(); bi.setMatrixAt(i * 2, o.matrix);
    o.position.set(x + 0.3, y, zz); o.updateMatrix(); bi.setMatrixAt(i * 2 + 1, o.matrix);
  });
  bi.castShadow = true;
  g.add(bi);
  {
    const zz = half - 6.5, y = deckY(zz);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.05, 0.95, 16).translate(0, 0.475, 0), railMat);
    cap.position.set(0, y, zz); cap.castShadow = true; g.add(cap);
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.16, 16).translate(0, 1.02, 0), railMat);
    capTop.position.set(0, y, zz); g.add(capTop);
    // anchor chain: runs from the capstan forward to the port hawse pipe, lying on the deck
    const chainMat = new THREE.MeshStandardMaterial({ color: '#2a2c2e', roughness: .7, metalness: .6 });
    const linkGeo = new THREE.TorusGeometry(0.11, 0.032, 5, 9);
    const n = 22;
    const chain = new THREE.InstancedMesh(linkGeo, chainMat, n);
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1);
      const cx = 0.75 + k * 0.9, cz = zz + k * 3.6, cy = deckY(cz) + 0.1;
      o.position.set(cx, cy, cz); o.rotation.set(Math.PI / 2, k * 1.1, 0); o.scale.set(1, 1.5, 1); o.updateMatrix();
      chain.setMatrixAt(i, o.matrix);
    }
    o.scale.set(1, 1, 1); o.rotation.set(0, 0, 0);
    chain.castShadow = true;
    g.add(chain);
  }

  // ---- dark openings along the upper hull side: doors, vents and boat bays (instanced boxes set just proud of the plating)
  {
    const items: number[][] = []; // x, y, z, w, h
    const zs: [number, number, number][] = [[-half + 6, 1.6, 1.1], [-half + 14, 1.0, 0.7], [-half + 22, 2.4, 1.0], [-half + 30, 0.9, 1.9], [half - 30, 1.1, 1.0], [half - 20, 1.8, 0.9], [half - 12, 0.9, 0.7]];
    for (const s of [-1, 1]) zs.forEach(([zz, w, h], k) => {
      const y = deckY(zz) - 1.1 - (k % 3) * 0.9 + 0.6;
      if (y < draft + 1.5) return;
      const hw = wAt(y, zz);
      if (hw < 2.0) return;
      items.push([s * (hw + 0.02), y, zz, w, h]);
    });
    const im2 = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 1, 1), ventMat, Math.max(1, items.length));
    im2.count = items.length;
    items.forEach(([x, y, zz, w, h], i) => { o.position.set(x, y, zz); o.rotation.set(0, 0, 0); o.scale.set(1, h, w); o.updateMatrix(); im2.setMatrixAt(i, o.matrix); });
    o.scale.set(1, 1, 1);
    g.add(im2);
  }

  // ---- ships' boats on davits, amidships on both sides (procedural: open shell, gunwale, thwarts, two davits)
  {
    const boatLen = Math.min(9.5, L * 0.085), boatBeam = boatLen * 0.34, boatH = boatLen * 0.22;
    // open half-cylinder: axis along Z, flat side up; inside faces visible (back side)
    const shellGeo = new THREE.CylinderGeometry(boatBeam * 0.5, boatBeam * 0.42, boatLen, 14, 1, true, 0, Math.PI);
    shellGeo.rotateZ(Math.PI / 2); shellGeo.rotateX(Math.PI / 2); shellGeo.scale(1, 0.62, 1);
    const gunwaleGeo = new THREE.BoxGeometry(0.1, 0.12, boatLen).translate(0, boatBeam * 0.31, 0);
    const thwartGeo = new THREE.BoxGeometry(boatBeam * 0.86, 0.08, 0.3);
    const davitGeo = new THREE.TorusGeometry(boatBeam * 0.62, 0.085, 5, 10, Math.PI * 0.55);
    for (const s of [-1, 1]) {
      const zz = -half + L * 0.2;
      if (hb(zz) < boatLen * 0.45) continue;
      const boat = new THREE.Group();
      const shellMat = canvasMat.clone(); shellMat.side = THREE.DoubleSide;
      const shell = new THREE.Mesh(shellGeo, shellMat);
      shell.position.y = boatH * 0.3;
      boat.add(shell);
      for (const sx of [-1, 1]) boat.add(new THREE.Mesh(gunwaleGeo, woodMat).translateX(sx * boatBeam * 0.48).translateY(boatH * 0.42));
      for (const dz of [-boatLen * 0.28, 0, boatLen * 0.28]) boat.add(new THREE.Mesh(thwartGeo, woodMat).translateZ(dz).translateY(boatH * 0.1));
      // davits: two arcs on the inboard side, curving out over the boat
      for (const dz of [-boatLen * 0.32, boatLen * 0.32]) {
        const arm = new THREE.Mesh(davitGeo, railMat);
        arm.position.set(-s * boatBeam * 0.2, boatH * 0.45, dz);
        arm.rotation.set(0, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? -Math.PI * 0.45 : Math.PI * 0.45);
        // torus arc centre maps to a point inboard of the gunwale; lift its base to deck level
        arm.position.y = boatH * 0.2 - boatBeam * 0.05;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.6, 6), railMat);
        post.position.set(-s * boatBeam * 0.2, -boatH * 0.35, dz);
        boat.add(arm, post);
      }
      boat.position.set(s * (hb(zz) - boatBeam * 0.95), deckY(zz) + boatH * 0.55 + 0.35, zz);
      boat.traverse((c) => { if (c instanceof THREE.Mesh) { c.castShadow = true; c.receiveShadow = true; } });
      g.add(boat);
    }
  }

  // ---- cowl ventilators (instanced): short stalk with a bent hood, along the deck edges
  {
    const vz = [half - 16, half - 26, -half + 16, -half + 30];
    const items: [number, number, number][] = [];
    for (const zz of vz) {
      const w = wAt(H, zz) - 1.0;
      if (w < 1.4) continue;
      for (const s of [-1, 1]) items.push([s * w, deckY(zz), zz]);
    }
    const stalk = new THREE.CylinderGeometry(0.22, 0.28, 1.15, 8).translate(0, 0.575, 0);
    const hood = new THREE.CylinderGeometry(0.26, 0.34, 0.62, 8, 1, true).rotateX(Math.PI * 0.5).translate(0, 1.32, 0.26);
    const im3 = new THREE.InstancedMesh(stalk, railMat, Math.max(1, items.length * 2));
    const im4 = new THREE.InstancedMesh(hood, railMat, Math.max(1, items.length * 2));
    im3.count = im4.count = items.length * 2;
    items.forEach(([x, y, zz], i) => {
      for (const k of [0, 1]) {
        const dx = k ? -0.7 : 0.7;
        o.position.set(x + dx, y, zz); o.rotation.set(0, k ? Math.PI : 0, 0); o.updateMatrix();
        im3.setMatrixAt(i * 2 + k, o.matrix); im4.setMatrixAt(i * 2 + k, o.matrix);
      }
    });
    o.rotation.set(0, 0, 0);
    im3.castShadow = im4.castShadow = true;
    g.add(im3, im4);
  }

  // ---- searchlights (instanced pairs on the bridge wings' level, aft of the bow)
  {
    const slZ = half - 24, slX = wAt(H, slZ) - 1.2;
    if (slX > 1.5) for (const s of [-1, 1]) {
      const sl = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.9, 10), railMat); base.position.y = 0.45;
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.36, 0.75, 14, 1, true), railMat); lamp.rotation.x = Math.PI / 2; lamp.position.set(0, 1.15, 0.1);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.4, 14), lensMat); lens.position.set(0, 1.15, 0.48);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 6, 16), brassMat); ring.position.set(0, 1.15, 0.45);
      sl.add(base, lamp, lens, ring);
      sl.position.set(s * slX, deckY(slZ), slZ);
      sl.rotation.y = 0;
      sl.traverse((c) => { c.castShadow = true; });
      g.add(sl);
    }
  }

  // ---- jackstaff and ensign at the stern
  {
    const zz = -half + 1.8, y = deckY(zz);
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 5.2, 6).translate(0, 2.6, 0), railMat);
    staff.position.set(0, y, zz); g.add(staff);
    const flag = makeFlag(2.6, 1.6, '#5a1c1c', '#c8c2b4');
    flag.position.set(0, y + 4.2, zz - 0.06);
    g.add(flag);
  }
  void wakeFoamMat;
  return g;
}
