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
      float grime = smoothstep(uDraft + 2.8, uDraft + 0.1, vWp.y);
      float salt = vn(vec2(vWp.z * .33, vWp.y * 1.1)) * .5 + vn(vec2(vWp.z * 1.3 + 5., vWp.y * 2.7)) * .5;
      diffuseColor.rgb *= (.86 + .28 * salt) * mix(1., .56, grime * side);
      float rc = vWp.z * .8 + 13.0;
      float streak = step(.68, hh(vec2(floor(rc), 2.1))) * smoothstep(.52, .08, abs(fract(rc) - .5 + (vn(vec2(floor(rc), vWp.y * .5)) - .5) * .7));
      float fromTop = smoothstep(uDeck - 6.5, uDeck - .5, vWp.y);
      float low = smoothstep(uDraft + 1.6, uDraft + .05, vWp.y);
      float rust = clamp(streak * fromTop * .55 + low * .5, 0., 1.) * side;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.30, .155, .085), rust * .7); }`,
  rough: `roughnessFactor += .10 * smoothstep(.68, .95, vn(vec2(vWp.z * .8 + 13., vWp.y * .35))) * smoothstep(.2, 2.5, vWp.y) * abs(vWn.x);`,
};
const deckHook = {
  pars: '',
  color: `{ float v = vn(vWp.xz * .21 + 4.) * .6 + vn(vWp.xz * .9) * .4; diffuseColor.rgb *= .78 + .36 * v; float worn = smoothstep(.55, .9, vn(vec2(vWp.x * .09, vWp.z * .05) + 9.)); diffuseColor.rgb *= mix(1., .8, worn); }`,
};

const upperMat = surface('rusty_metal_02', { metres: 2.8, local: true, tint: '#d4e0e7', rough: .46, bump: 1.0, vary: .28, key: 'hullUpper', uniforms: U, hook: hullHook });
const bandMat = surface('rusty_metal_02', { metres: 1.9, local: true, tint: '#1a1e21', rough: .5, bump: 1.0, vary: .3, key: 'hullBand', uniforms: U });
const bottomMat = surface('rusty_metal_02', { metres: 2.3, local: true, tint: '#7a342b', rough: .7, bump: 1.0, vary: .3, key: 'hullBottom', uniforms: U });
const deckMat = surface('wood_floor_worn', { metres: 2.6, local: true, tint: '#f8efdb', rough: .17, bump: 1.0, vary: .3, key: 'hullDeck', hook: deckHook });
const gridMat = new THREE.LineBasicMaterial({ color: '#2c251c', transparent: true, opacity: .5 });
const railMat = new THREE.MeshStandardMaterial({ color: '#3d4348', roughness: .6, metalness: .55 });
const wireMat = new THREE.LineBasicMaterial({ color: '#262a2e', transparent: true, opacity: .85 });
const portGlass = new THREE.MeshPhysicalMaterial({ color: '#0a1015', roughness: .07, metalness: 0, clearcoat: 1, clearcoatRoughness: .04, envMapIntensity: 1.4 });
const portRim = new THREE.MeshStandardMaterial({ color: '#7c858a', roughness: .6, metalness: .5 });
const blackMat = new THREE.MeshStandardMaterial({ color: '#06080a', roughness: .9, metalness: .1, envMapIntensity: .25 });
const ventMat = new THREE.MeshStandardMaterial({ color: '#0a0d10', roughness: .85, metalness: .1, envMapIntensity: .3 });

type V = [number, number, number];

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

/** 局部座標：龍骨 y=0、甲板 y=H；吃水線以下為紅色艦底 */
export function buildHull(hull: HullParams, draft: number): THREE.Group {
  const N = 64, L = hull.length, H = hull.height;
  U.uDraft.value = draft; U.uDeck.value = H;
  const bilge = H * 0.35;
  const widthAt = (y: number) => (y < bilge ? (0.9 * y) / bilge : 0.9 + (0.1 * (y - bilge)) / (H - bilge));
  const z = (i: number) => -L / 2 + (L * i) / N;
  const point = (i: number, y: number, side: number): V => [side * halfBeamAt(hull, Math.min(z(i), L / 2)) * widthAt(y), y, z(i)];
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
  const bottomLv = d0 > 0.05 ? [0, ...lerp(0, bilge, 3), ...(d0 > bilge ? lerp(bilge, d0, 2) : []), d0].filter((v, k, a) => k === 0 || v > a[k - 1] + 0.02) : [];
  const bandLv = d1 > d0 + 0.05 ? [d0, d1] : [];
  const upperLv = H > d1 + 0.05 ? [d1, ...lerp(d1, H, 5), H] : [];

  const g = new THREE.Group();
  for (const [lv, mat] of [[bottomLv, bottomMat], [bandLv, bandMat], [upperLv, upperMat]] as const) {
    const m = grid(lv as number[], mat);
    if (m) g.add(m);
  }

  // deck (indexed strip, smooth up normals)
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

  // build grid lines (kept: they show where parts may go)
  const lines: V[] = [];
  const h = CELL_SIZE / 2;
  for (const c of deckCells(hull)) {
    const x = c.gx * CELL_SIZE, cz = c.gz * CELL_SIZE, y = H + 0.05;
    const p: V[] = [[x - h, y, cz - h], [x + h, y, cz - h], [x + h, y, cz + h], [x - h, y, cz + h]];
    p.forEach((v, i) => lines.push(v, p[(i + 1) % 4]));
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lines.flat(), 3));
  g.add(new THREE.LineSegments(lg, gridMat));

  g.add(deckDetail(hull, H, draft));
  return g;
}

/** railings, portholes, bollards, capstan, hawse pipes, jackstaff and ensign (57 / 59) */
function deckDetail(hull: HullParams, H: number, draft: number): THREE.Group {
  const g = new THREE.Group();
  const L = hull.length, hb = (zz: number) => halfBeamAt(hull, Math.max(-L / 2, Math.min(L / 2, zz)));
  const bilge = H * 0.35;
  const widthAt = (y: number) => (y < bilge ? (0.9 * y) / bilge : 0.9 + (0.1 * (y - bilge)) / (H - bilge));

  // ---- railings: stanchions (instanced) + three wires per side
  const postGeo = new THREE.CylinderGeometry(0.035, 0.05, 1.1, 6).translate(0, 0.55, 0);
  const posts: [number, number, number][] = [];
  const wire: number[] = [];
  for (const s of [-1, 1]) {
    let prev: V | null = null;
    for (let zz = -L / 2 + 1.6; zz <= L / 2 - 1.6; zz += 2.6) {
      const w = hb(zz) - 0.14;
      if (w < 0.7) { prev = null; continue; }
      const x = s * w;
      posts.push([x, H, zz]);
      if (prev) for (const y of [0.42, 0.78, 1.08]) wire.push(prev[0], H + y, prev[2], x, H + y, zz);
      prev = [x, H, zz];
    }
  }
  const im = new THREE.InstancedMesh(postGeo, railMat, posts.length);
  const o = new THREE.Object3D();
  posts.forEach(([x, y, zz], i) => { o.position.set(x, y, zz); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
  im.castShadow = true; im.receiveShadow = true;
  g.add(im);
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  g.add(new THREE.LineSegments(wg, wireMat));

  // ---- portholes along the upper hull side
  const py = Math.min(H - 1.15, H - 0.4);
  const ports: [number, number, number][] = [];
  if (py > draft + 0.7) for (const s of [-1, 1]) for (let zz = -L / 2 + 4; zz <= L / 2 - 4; zz += 3.4) {
    const w = hb(zz);
    if (w < 2.2) continue;
    ports.push([s * (w * widthAt(py) + 0.02), py, zz]);
  }
  if (ports.length) {
    const disc = new THREE.CylinderGeometry(0.3, 0.3, 0.08, 14).rotateZ(Math.PI / 2);
    const rim = new THREE.TorusGeometry(0.33, 0.06, 6, 16).rotateY(Math.PI / 2);
    const gi = new THREE.InstancedMesh(disc, portGlass, ports.length), ri = new THREE.InstancedMesh(rim, portRim, ports.length);
    ports.forEach(([x, y, zz], i) => { o.position.set(x, y, zz); o.rotation.set(0, 0, 0); o.updateMatrix(); gi.setMatrixAt(i, o.matrix); ri.setMatrixAt(i, o.matrix); });
    g.add(gi, ri);
  }

  // ---- bollards (pairs) and capstan near the bow
  const bollGeo = new THREE.CylinderGeometry(0.17, 0.22, 0.75, 8).translate(0, 0.375, 0);
  const bol: [number, number][] = [];
  for (const zz of [L / 2 - 9, L / 2 - 22, -L / 2 + 10, -L / 2 + 24, 0]) {
    const w = hb(zz) - 1.1;
    if (w < 1.2) continue;
    for (const s of [-1, 1]) bol.push([s * w, zz]);
  }
  const bi = new THREE.InstancedMesh(bollGeo, railMat, bol.length * 2);
  bol.forEach(([x, zz], i) => {
    o.position.set(x - 0.3, H, zz); o.updateMatrix(); bi.setMatrixAt(i * 2, o.matrix);
    o.position.set(x + 0.3, H, zz); o.updateMatrix(); bi.setMatrixAt(i * 2 + 1, o.matrix);
  });
  bi.castShadow = true;
  g.add(bi);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.05, 0.95, 16).translate(0, H + 0.475, 0), railMat);
  cap.position.z = L / 2 - 6.5; cap.castShadow = true; g.add(cap);
  const capTop = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.16, 16).translate(0, H + 1.02, 0), railMat);
  capTop.position.z = L / 2 - 6.5; g.add(capTop);

  // ---- hawse pipes at the bow
  for (const s of [-1, 1]) {
    const zz = L / 2 - 6.0, y = Math.max(draft + 1.0, H - 2.0);
    const hw = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.1, 14).rotateZ(Math.PI / 2), blackMat);
    hw.position.set(s * (hb(zz) * widthAt(y) + 0.03), y, zz);
    g.add(hw);
  }

  // ---- dark openings along the upper hull side: doors, vents and boat bays (instanced boxes set just proud of the plating)
  {
    const vy = H - 1.1, items: number[][] = []; // x, y, z, w, h
    for (const s of [-1, 1]) {
      const zs: [number, number, number, number][] = [[-L / 2 + 6, 1.6, 1.1, 0], [-L / 2 + 14, 1.0, 0.7, 1], [-L / 2 + 22, 2.4, 1.0, 2], [-L / 2 + 30, 0.9, 1.9, 3], [L / 2 - 30, 1.1, 1.0, 4], [L / 2 - 20, 1.8, 0.9, 5], [L / 2 - 12, 0.9, 0.7, 6]];
      for (const [zz, w, h, k] of zs) {
        const y = vy - (k % 3) * 0.9 + 0.6;
        if (y < draft + 1.5) continue;
        const hw = hb(zz) * widthAt(y);
        if (hw < 2.0) continue;
        items.push([s * (hw + 0.02), y, zz, w, h]);
      }
    }
    const im2 = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 1, 1), ventMat, items.length);
    items.forEach(([x, y, zz, w, h], i) => { o.position.set(x, y, zz); o.rotation.set(0, 0, 0); o.scale.set(1, h, w); o.updateMatrix(); im2.setMatrixAt(i, o.matrix); });
    o.scale.set(1, 1, 1);
    g.add(im2);
  }

  // ---- jackstaff and ensign at the stern
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 5.2, 6).translate(0, 2.6, 0), railMat);
  staff.position.set(0, H, -L / 2 + 1.8); g.add(staff);
  const flag = makeFlag(2.6, 1.6, '#5a1c1c', '#c8c2b4');
  flag.position.set(0, H + 4.2, -L / 2 + 1.74);
  g.add(flag);
  return g;
}
