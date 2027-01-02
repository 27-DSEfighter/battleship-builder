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
      float rust = 0.; // no streaks: clean warship paint
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.30, .155, .085), rust); }`,
  rough: `roughnessFactor += .10 * smoothstep(.68, .95, vn(vec2(vWp.z * .8 + 13., vWp.y * .35))) * smoothstep(.2, 2.5, vWp.y) * abs(vWn.x);`,
};
const deckHook = {
  pars: '',
  color: `{ float v = vn(vWp.xz * .21 + 4.) * .6 + vn(vWp.xz * .9) * .4; diffuseColor.rgb *= .78 + .36 * v; float worn = smoothstep(.55, .9, vn(vec2(vWp.x * .09, vWp.z * .05) + 9.)); diffuseColor.rgb *= mix(1., .8, worn); }`,
};

// 水線附近的淡淡青苔／水垢帶：只在浪打的吃水線上下幾十公分，帶雜訊與不規則邊緣
const scumHook = {
  pars: 'uniform float uDraft, uDeck;',
  color: `{ float edge = (vn(vec2(vWp.z * .55, vWp.y * 1.6)) - .5) * 0.55;
    float scum = smoothstep(uDraft + 0.55, uDraft - 0.05, vWp.y + edge) * smoothstep(uDraft - 1.9, uDraft - 0.5, vWp.y + edge);
    float n = vn(vec2(vWp.z * .8 + 3., vWp.y * 2.4));
    vec3 algae = diffuseColor.rgb * vec3(.58, .68, .56) + vec3(.012, .020, .012);
    diffuseColor.rgb = mix(diffuseColor.rgb, algae, scum * (.50 + .35 * n)); }`,
};
const upperMat = paint( { metres: 2.8, local: true, tint: '#d4e0e7', rough: .46, bump: 1.0, vary: .28, key: 'hullUpper', uniforms: U, hook: hullHook });
const bandMat = paint( { metres: 1.9, local: true, tint: '#1a1e21', rough: .5, bump: 1.0, vary: .3, key: 'hullBand', uniforms: U, hook: scumHook });
// 暗紅的防污漆（oxide red），比之前的鮭魚紅沉穩
const bottomMat = paint( { metres: 2.3, local: true, tint: '#5a2a22', rough: .72, bump: 1.0, vary: .3, key: 'hullBottom', uniforms: U, hook: scumHook });
const deckMat = surface('wood_floor_worn', { metres: 2.6, local: true, tint: '#b3b89e', rough: .5, bump: 1.0, vary: .3, key: 'hullDeck', hook: deckHook });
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
const chainMat = new THREE.MeshStandardMaterial({ color: "#2a2c2e", roughness: .7, metalness: .6 });
const boatHullMat = new THREE.MeshStandardMaterial({ color: "#d8d6cc", roughness: .82, metalness: .05, side: THREE.DoubleSide });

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
  // the flare fades to zero at the stem itself, so the two sides close on the centreline and the bow needs no cap
  const t = Math.pow(Math.max(0, 1 - Math.min(1, s)), 0.8) * Math.min(1, s / 0.25);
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

/** 水下：舵、兩軸、四葉螺旋槳、艉材（全部收在艉板後方、水線以下，不突出船型） */
function underwaterGear(hull: HullParams, H: number, draft: number): THREE.Group {
  const g = new THREE.Group();
  const L = hull.length, half = L / 2;
  const yP = Math.max(0.35, draft - 0.55); // propeller shaft line, just below the waterline
  // rudder blade behind the transom
  {
    const rh = Math.min(2.4, H * 0.42);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.26, rh, 0.9), bottomMat);
    blade.position.set(0, yP - rh * 0.45, -half - 0.55);
    const stock = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, rh * 0.7, 8), railMat);
    stock.position.set(0, yP + rh * 0.1, -half - 0.1);
    g.add(blade, stock);
  }
  // propellers: hub plus four broad, raked, rounded blades (the shape of a real bronze screw).
  // each screw is a named group so the sail loop can spin it with the ship's speed
  const R = Math.max(0.85, Math.min(1.7, hull.beam * 0.075)); // propeller radius
  const bladePts: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    // wide rounded paddle: root narrow, widest ~60% out, rounded tip
    bladePts.push(new THREE.Vector2(Math.sin(a) * R * 0.33, 0.16 * R + (Math.cos(a) * 0.5 + 0.5) * (R * 0.84)));
  }
  const bladeGeo = new THREE.ExtrudeGeometry(new THREE.Shape(bladePts), { depth: 0.06 * R + 0.04, bevelEnabled: false, curveSegments: 8 });
  bladeGeo.translate(0, 0, -(0.06 * R + 0.04) / 2);
  for (const s of [-1, 1]) {
    const x = s * Math.min(3.4, hull.beam * 0.11);
    const zHub = -half - 0.75;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.9, 8).rotateX(Math.PI / 2), railMat);
    shaft.position.set(x, yP, zHub + 0.35);
    g.add(shaft);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.16, Math.max(0.5, yP * 0.55), 0.5), railMat);
    strut.position.set(x, yP + Math.max(0.25, yP * 0.24), -half - 0.3);
    g.add(strut);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.13, 0.7, 12).rotateX(Math.PI / 2).translate(0, 0, -0.35), propMat);
    hub.position.set(x, yP, zHub + 0.35);
    g.add(hub);
    const screw = new THREE.Group();
    screw.name = 'propeller';
    screw.position.set(x, yP, zHub);
    for (let k = 0; k < 4; k++) {
      const b = new THREE.Mesh(bladeGeo, propMat);
      // rake: tip swept aft, pitch: blade twisted about its radial axis
      b.rotation.set(0, 0.42, (k * Math.PI) / 2);
      b.position.z = -0.3;
      screw.add(b);
    }
    g.add(screw);
  }
  g.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.name = 'underwater';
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

  // ---- portholes along the upper hull side (none in the forepeak, where the anchors sit)
  const ports: [number, number, number][] = [];
  for (let zz = -half + 4; zz <= half - 4; zz += 3.4) {
    if (zz > half - 13) continue;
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

  // ---- anchors: a compact stockless anchor seated on the bow plating, with its hawse pipe just above
  for (const s of [-1, 1]) {
    const zz = half - 7.5, y = Math.max(draft + 1.5, deckY(half - 7.5) - 1.5);
    const x = wAt(y, zz) + 0.1;
    const a = new THREE.Group();
    const shank = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.15, 0.26), blackMat); shank.position.y = 0.0;
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), blackMat); crown.position.y = -0.62; crown.scale.set(0.55, 1, 1.05);
    const flukeL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.55, 0.42), blackMat); flukeL.position.set(0, -0.42, -0.3); flukeL.rotation.x = 0.45;
    const flukeR = flukeL.clone(); flukeR.position.z = 0.3; flukeR.rotation.x = -0.45;
    a.add(shank, crown, flukeL, flukeR);
    a.position.set(s * x, y, zz);
    a.traverse((c) => { c.castShadow = true; });
    g.add(a);
    // hawse pipe (dark opening) above the anchor
    const hy = deckY(zz) - 0.65;
    const hw = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.1, 14).rotateZ(Math.PI / 2), blackMat);
    hw.position.set(s * (wAt(hy, zz) + 0.03), hy, zz + 0.4);
    g.add(hw);
  }

  // ---- 輕微舊化貼花：錨鏈孔下方與甲板排水孔往下流的淡淡鏽痕（貼著船舷曲面的半透明條帶）
  {
    const rc = document.createElement('canvas'); rc.width = 32; rc.height = 128;
    const rx = rc.getContext('2d')!, rimg = rx.createImageData(32, 128);
    for (let y = 0; y < 128; y++) for (let xx = 0; xx < 32; xx++) {
      const v = y / 127, u = xx / 31;
      const streak = 0.55 + 0.45 * Math.sin(u * 37.0 + Math.sin(u * 11.0) * 3.0) * Math.sin(u * 13.0 + 1.0);
      const a = Math.pow(1 - v, 1.6) * streak * Math.min(1, v * 14 + 0.5);
      const k = (y * 32 + xx) * 4;
      rimg.data[k] = 92; rimg.data[k + 1] = 52; rimg.data[k + 2] = 28; rimg.data[k + 3] = Math.max(0, Math.min(255, a * 235));
    }
    rx.putImageData(rimg, 0, 0);
    const rustTex = new THREE.CanvasTexture(rc); rustTex.colorSpace = THREE.SRGBColorSpace;
    const rustMat = new THREE.MeshStandardMaterial({ map: rustTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 1, metalness: 0, opacity: 0.78, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const streak = (s: number, zz: number, yTop: number, len: number, w: number) => {
      const rows = 7, pos: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let j = 0; j < rows; j++) {
        const y = yTop - (len * j) / (rows - 1);
        const x = s * (wAt(Math.max(0, Math.min(H, y)), zz) + 0.035);
        pos.push(x, y, zz - w / 2, x, y, zz + w / 2);
        uv.push(0, j / (rows - 1), 1, j / (rows - 1));
      }
      for (let j = 0; j < rows - 1; j++) { const a = j * 2; if (s > 0) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      const m = new THREE.Mesh(geo, rustMat); m.renderOrder = 1; g.add(m);
    };
    for (const s of [-1, 1]) {
      // below the hawse pipes
      const hz = half - 7.5 + 0.4, hy = deckY(hz) - 0.65;
      streak(s, hz, hy - 0.3, 3.4, 0.9);
      streak(s, hz + 0.3, hy - 0.3, 2.0, 0.5);
      // deck scuppers (deck drains) spaced along the side, below the deck edge
      let k = 0;
      for (let zz = -half + 15; zz < half - 15; zz += 6.8, k++) {
        const r1 = Math.abs(Math.sin(zz * 12.9898) * 43758.5453) % 1, r2 = Math.abs(Math.sin(zz * 78.233) * 12543.21) % 1;
        if (r1 < 0.25) continue;
        streak(s, zz, deckY(zz) - 0.45, 0.9 + r2 * 1.3, 0.38 + r1 * 0.22);
      }
    }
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
    // anchor chain: from the capstan drum out to each hawse pipe on the forecastle deck, links lying on the plating
    const linkGeo = new THREE.TorusGeometry(0.105, 0.034, 6, 10);
    linkGeo.rotateX(Math.PI / 2);
    linkGeo.scale(1, 1, 1.5);
    const chain: [number, number, number, number][] = []; // x, y, z, heading
    for (const s of [-1, 1]) {
      const hz = half - 7.5 + 0.4, hy = deckY(hz) - 0.65, hx = wAt(hy, hz);
      const p0 = new THREE.Vector3(s * 0.95, 0, zz - 0.1);
      const p2 = new THREE.Vector3(s * Math.max(1.2, hx - 0.5), 0, hz - 0.15);
      const p1 = new THREE.Vector3(s * Math.max(1.2, hx - 0.6), 0, zz + (hz - zz) * 0.15);
      const steps = 44;
      let prev: THREE.Vector3 | null = null, acc = 0;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
        const p = new THREE.Vector3(a * p0.x + b * p1.x + c * p2.x, 0, a * p0.z + b * p1.z + c * p2.z);
        if (prev) {
          acc += p.distanceTo(prev);
          if (acc >= 0.22) {

            const mid = prev.clone().add(p).multiplyScalar(0.5);
            const ang = Math.atan2(p.x - prev.x, p.z - prev.z);
            chain.push([mid.x, deckY(mid.z) + 0.085, mid.z, ang]);
          }
        }
        prev = p;
      }
      // the chain dips into the hawse pipe: last two links tip down against the plating
    }
    const cm = new THREE.InstancedMesh(linkGeo, chainMat, chain.length);
    chain.forEach(([x, y, zz2, ang], i) => {
      o.position.set(x, y, zz2);
      o.rotation.set(0, ang, 0);
      // every other link stands on edge (interlocking), the rest lie flat on the plating
      o.rotateX(i % 2 ? Math.PI / 2 : 0);
      o.updateMatrix();
      cm.setMatrixAt(i, o.matrix);
    });
    o.scale.set(1, 1, 1); o.rotation.set(0, 0, 0);
    cm.castShadow = true; cm.receiveShadow = true;
    g.add(cm);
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

  // ---- lifeboats on the deck edge: a double-ended ship's boat (pointed bow, fine stern, swept-up ends), gunwale rail, thwarts and chocks, one each side
  {
    const boatLen = Math.min(8.0, L * 0.07), boatBeam = boatLen * 0.32, boatDepth = boatLen * 0.14;
    // plan half-breadth: 0 at both ends (the hull closes to a stem and a stern post), fullest just aft of midships
    const halfAt = (u: number) => {
      const k = Math.max(0, 1 - u * u);
      return u >= 0 ? Math.pow(k, 0.62) : Math.pow(k, 0.9);
    };
    const riseAt = (u: number) => boatDepth * (u >= 0 ? 0.55 : 0.4) * Math.pow(Math.abs(u), 2.4);
    const hullGeo = (() => {
      const NZ = 22, NT = 12, pos: number[] = [], idx: number[] = [];
      for (let i = 0; i <= NZ; i++) {
        const u = (i / NZ) * 2 - 1, h = halfAt(u), b = (boatBeam / 2) * h;
        const d = boatDepth * (0.35 + 0.65 * Math.min(1, h * 1.2)), rise = riseAt(u);
        for (let j = 0; j <= NT; j++) {
          const t = (j / NT) * Math.PI;
          pos.push(Math.cos(t) * b, -Math.sin(t) * d + rise, u * boatLen / 2);
        }
      }
      for (let i = 0; i < NZ; i++) for (let j = 0; j < NT; j++) {
        const a = i * (NT + 1) + j, b = a + 1, c = a + NT + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx); g.computeVertexNormals();
      return g;
    })();
    const railGeo = (side: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 16; i++) {
        const u = (i / 16) * 2 - 0.96;
        pts.push(new THREE.Vector3(side * (boatBeam / 2) * halfAt(u), riseAt(u), u * boatLen / 2));
      }
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.06, 5, false);
    };
    for (const s of [-1, 1]) {
      const zz = -half + L * 0.16;
      if (hb(zz) < boatBeam * 0.7) continue;
      const boat = new THREE.Group();
      const shell = new THREE.Mesh(hullGeo, boatHullMat);
      boat.add(shell);
      // inner plank shading: a slightly smaller open hull in wood, so the boat reads hollow from above
      // gunwale rails following the sheer of the ends
      for (const sx of [-1, 1]) boat.add(new THREE.Mesh(railGeo(sx), woodMat));
      // stem and stern posts closing the tips
      for (const [uz, hh] of [[1, 0.55], [-1, 0.4]] as const) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, boatDepth * 0.9, 0.14), woodMat);
        post.position.set(0, -boatDepth * 0.35 + riseAt(uz) + (boatDepth * hh) / 2 - boatDepth * 0.1, (uz * boatLen) / 2);
        boat.add(post);
      }
      // thwarts (benches) cut to the width of the hull at their station
      for (const u of [-0.3, 0, 0.3]) {
        const w = boatBeam * halfAt(u) * 1.78;
        const th = new THREE.Mesh(new THREE.BoxGeometry(w, 0.07, 0.34), woodMat);
        th.position.set(0, -boatDepth * 0.26 + riseAt(u), u * boatLen);
        boat.add(th);
      }
      // keel skids and chocks (blocks between boat and deck)
      for (const dz of [-0.3, 0.3]) {
        const blk = new THREE.Mesh(new THREE.BoxGeometry(boatBeam * 0.5, 0.3, 0.5), woodMat);
        blk.position.set(0, -boatDepth * 0.8, dz * boatLen);
        boat.add(blk);
      }
      boat.position.set(s * (hb(zz) - boatBeam * 0.66), deckY(zz) + boatDepth * 0.95 + 0.3, zz);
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
  return g;
}
