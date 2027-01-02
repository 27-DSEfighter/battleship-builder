import { paint } from './paint';
import * as THREE from 'three';
import type { PartType } from '../core/types';
// @ts-ignore
import { surface } from '../../kit/look.js';
// @ts-ignore
import { steel } from '../../kit/steel.js';
import { boxSheets, mergeGeos, prism, sheet, withCrown, type SheetOpt, type V3 } from './geoUtil';

// ---- materials: painted steel plate from a scan (tint only), bare brushed steel from the kit, dark glass, warm lit windows
const rustHook = {
  pars: '',
  color: `
    { float gr = smoothstep(2.6, 0.1, vWp.y); diffuseColor.rgb *= mix(1., .74, gr * .6);
      float rust = smoothstep(.62, .82, vn(vec2(vWp.x * 1.7 + vWp.z * 1.3, vWp.y * 2.2 + 7.))) * smoothstep(5.0, .4, vWp.y);
      float streak = smoothstep(.74, .95, vn(vec2((vWp.x + vWp.z) * 2.6, vWp.y * .3 + 3.))) * smoothstep(.2, 1.6, vWp.y);
      float r = 0.; // 不顯示鏽跡
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .165, .085), r * .7); }`,
  rough: `roughnessFactor += .10 * smoothstep(.62, .82, vn(vec2(vWp.x * 1.7 + vWp.z * 1.3, vWp.y * 2.2 + 7.))) * smoothstep(5.0, .4, vWp.y);`,
};

export const MAT = {
  grey: paint( { metres: 2.2, local: true, tint: '#cfdde6', rough: .44, bump: .8, vary: .24, key: 'partGrey', hook: rustHook }),
  dark: paint( { metres: 1.9, local: true, tint: '#343b41', rough: .52, bump: .8, vary: .26, key: 'partDark', hook: rustHook }),
  red: paint( { metres: 2.4, local: true, tint: '#8a4038', rough: .58, bump: .9, vary: .26, key: 'partRed', hook: rustHook }),
  casing: paint( { metres: 2.0, local: true, tint: '#c6d4dd', rough: .44, bump: .8, vary: .24, key: 'partCasing', hook: rustHook }),
  deck: paint( { metres: 2.0, local: true, tint: '#9aa2a6', rough: .5, bump: .8, vary: .28, key: 'partDeck', hook: rustHook }),
  black: new THREE.MeshStandardMaterial({ color: '#07090b', roughness: .92, metalness: .1 }),
  canvas: new THREE.MeshStandardMaterial({ color: '#2b2a26', roughness: .96, metalness: 0 }),
  glass: new THREE.MeshPhysicalMaterial({ color: '#0b1116', roughness: .06, metalness: 0, clearcoat: 1, clearcoatRoughness: .04, envMapIntensity: 1.6 }),
  lit: new THREE.MeshStandardMaterial({ color: '#2a1c08', emissive: '#ffb45c', emissiveIntensity: 3.4, roughness: .5 }),
  white: new THREE.MeshStandardMaterial({ color: '#c8c5bb', roughness: .82, metalness: .05 }),
  rope: new THREE.MeshStandardMaterial({ color: '#26251f', roughness: .95, metalness: 0 }),
};

/** bare brushed steel for gun barrels and bright fittings. Mirror (kit/steel.js) fills it with the real sea and sky */
export const STEEL = steel({ color: '#a6a8a9', rough: .27, grain: [0, 0, 1], waves: .45, wet: .5, marks: .6, dirt: 0, shine: 1 });

const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D) => {
  const o = new THREE.Mesh(g, m);
  o.castShadow = o.receiveShadow = true;
  parent.add(o);
  return o;
};
const cyl = (r0: number, r1: number, h: number, n = 16, open = false) => new THREE.CylinderGeometry(r0, r1, h, n, 1, open);

// ---- turret: barbette drum, sloped gun house from folded sheets, blast bags and tapered steel barrels
function turret(size: number, h: number, barrels: number, len: number, opt: { house?: THREE.Material; base?: THREE.Material; shield?: boolean } = {}) {
  const root = new THREE.Group(), yaw = new THREE.Group(), pitch = new THREE.Group();
  yaw.name = 'turret';
  pitch.name = 'barrels';
  const houseMat = opt.house || MAT.grey, baseMat = opt.base || MAT.dark;
  const drumH = 0.8, y0 = drumH;
  const hw = size * 0.40, hd = size * 0.425;
  const tw = hw - Math.min(h * 0.10, hw * 0.16), tdF = hd - h * 0.42, tdR = -hd + h * 0.14;

  // drum + ring
  const paint: THREE.BufferGeometry[] = [];
  paint.push(withCrown(cyl(size * 0.44, size * 0.50, drumH, 28).translate(0, drumH / 2, 0)));
  paint.push(withCrown(new THREE.TorusGeometry(size * 0.445, 0.085, 6, 30).rotateX(Math.PI / 2).translate(0, drumH, 0)));

  const bFL: V3 = [hw, y0, hd], bFR: V3 = [-hw, y0, hd], bRL: V3 = [-hw, y0, -hd], bRR: V3 = [hw, y0, -hd];
  const tFL: V3 = [tw, y0 + h, tdF], tFR: V3 = [-tw, y0 + h, tdF], tRL: V3 = [-tw, y0 + h, tdR], tRR: V3 = [tw, y0 + h, tdR];
  const so: SheetOpt = { gap: 0.03, thick: 0.07, edge: 0.055, crown: 0.2 };
  paint.push(sheet(houseMat, [bFL, bFR, tFR, tFL], [0, 0, 1], so));
  paint.push(sheet(houseMat, [bRL, bFL, tFL, tRL], [1, 0, 0], so));
  paint.push(sheet(houseMat, [bFR, bRR, tRR, tFR], [-1, 0, 0], so));
  paint.push(sheet(houseMat, [bRR, bRL, tRL, tRR], [0, 0, -1], so));
  paint.push(sheet(houseMat, [tFL, tFR, tRR, tRL], [0, 1, 0], so));
  // rangefinder ears at the rear of the roof
  if (size >= 6) for (const s of [-1, 1]) paint.push(withCrown(new THREE.CylinderGeometry(0.30, 0.34, 0.9, 12).rotateZ(Math.PI / 2).translate(s * hw * 0.74, y0 + h * 0.86, tdR + hd * 0.16)));
  // roof hatch
  paint.push(withCrown(new THREE.BoxGeometry(size * 0.16, 0.12, size * 0.16).translate(hw * 0.3, y0 + h + 0.07, (tdF + tdR) / 2)));
  mesh(mergeGeos(paint), baseMat === MAT.dark ? houseMat : houseMat, yaw);

  // dark inner body just behind the sheets so the joints look into darkness
  const c = (p: V3, k: number): V3 => [p[0] * k, y0 + h / 2 + (p[1] - y0 - h / 2) * k, (hd + tdR) / 2 + (p[2] - (hd + tdR) / 2) * k];
  const inner = prism([bFL, bFR, bRL, bRR].map((p) => c(p, 0.9)), [tFL, tFR, tRL, tRR].map((p) => c(p, 0.9)));
  mesh(inner, MAT.black, yaw);

  pitch.position.set(0, y0 + h * 0.55, size * 0.4);
  const br = Math.max(0.16, size * 0.055);
  for (let i = 0; i < barrels; i++) {
    const x = (i - (barrels - 1) / 2) * size * 0.22;
    const b = new THREE.Group();
    b.position.set(x, 0, 0);
    // barrel: lathe along +z, stepped: breech ring, chase, muzzle swell, bore
    const pts: [number, number][] = [
      [br * 1.02, 0.0], [br * 1.0, 0.3], [br * 0.9, len * 0.42], [br * 0.78, len * 0.8], [br * 0.86, len * 0.84], [br * 0.86, len * 0.995],
      [br * 0.56, len * 0.995], [br * 0.54, len - 0.5], [br * 0.02, len - 0.5],
    ];
    const bar = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 14).rotateX(Math.PI / 2);
    mesh(withCrown(bar), STEEL, b);
    // blast bag (canvas bellows) where the barrel leaves the house
    const bag = new THREE.LatheGeometry([[br * 1.55, -0.75], [br * 1.5, -0.45], [br * 1.3, -0.15], [br * 1.18, 0.12], [br * 1.02, 0.3]].map(([r, y]) => new THREE.Vector2(r, y)), 14).rotateX(Math.PI / 2);
    mesh(withCrown(bag), MAT.canvas, b);
    // muzzle node: the fire position is read from here, so a replacement gun model only has to put it at the bore end
    const muzzle = new THREE.Object3D(); muzzle.name = 'muzzle'; muzzle.position.set(0, 0, len); b.add(muzzle);
    pitch.add(b);
  }
  yaw.add(pitch);
  root.add(yaw);
  return root;
}

// ---- bridge: two tiers of folded-sheet blocks, real windows, wing platform, railings, director and mast
function bridge(armored: boolean) {
  const g = new THREE.Group();
  const mat = armored ? MAT.dark : MAT.casing;
  const W = armored ? 7.6 : 7.2, D = armored ? 11.5 : 11.4, H1 = 6, W2 = armored ? 5.6 : 5.0, D2 = armored ? 4.4 : 4.0, H2 = armored ? 5 : 4, z2 = 2, y2 = H1;
  const paint: THREE.BufferGeometry[] = [], darkG: THREE.BufferGeometry[] = [], glassG: THREE.BufferGeometry[] = [], litG: THREE.BufferGeometry[] = [];

  // lower block
  paint.push(...boxSheets(mat, -W / 2, 0, -D / 2, W / 2, H1, D / 2, { gap: 0.04, thick: 0.09, edge: 0.07 }));
  // roof deck of the lower tier (slightly overhanging: bridge wings)
  paint.push(withCrown(new THREE.BoxGeometry(W + 1.3, 0.16, D + 1.2).translate(0, H1 - 0.08, 0)));
  // dark interior behind joints
  darkG.push(withCrown(new THREE.BoxGeometry(W - 0.3, H1 - 0.3, D - 0.3).translate(0, H1 / 2, 0)));
  // windows on the forward face of the lower tier (navigation bridge) + a few lit
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 1.25, lit = i === 1 || i === 3;
    const geo = new THREE.BoxGeometry(0.95, 0.85, 0.08).translate(x, 4.75, D / 2 + 0.035);
    (lit ? litG : glassG).push(withCrown(geo));
    paint.push(withCrown(new THREE.BoxGeometry(1.12, 0.1, 0.14).translate(x, 4.25, D / 2 + 0.06)));
    paint.push(withCrown(new THREE.BoxGeometry(1.12, 0.1, 0.14).translate(x, 5.25, D / 2 + 0.06)));
  }
  // side windows of the lower tier
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const z = -3 + i * 2.1, lit = (i === 2 && s > 0);
    (lit ? litG : glassG).push(withCrown(new THREE.BoxGeometry(0.08, 0.7, 1.1).translate(s * (W / 2 + 0.035), 4.7, z)));
  }
  // portholes row (small dark discs) along both sides
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) glassG.push(withCrown(cyl(0.22, 0.22, 0.1, 10).rotateZ(Math.PI / 2).translate(s * (W / 2 + 0.04), 2.9, -4.4 + i * 1.75)));

  // upper tier (pilothouse)
  paint.push(...boxSheets(MAT.casing, -W2 / 2, y2, z2 - D2 / 2, W2 / 2, y2 + H2, z2 + D2 / 2, { gap: 0.035, thick: 0.08, edge: 0.06 }));
  darkG.push(withCrown(new THREE.BoxGeometry(W2 - 0.3, H2 - 0.25, D2 - 0.3).translate(0, y2 + H2 / 2, z2)));
  // pilothouse windows wrap front and sides
  for (let i = 0; i < 4; i++) (i === 2 ? litG : glassG).push(withCrown(new THREE.BoxGeometry(0.95, 0.8, 0.08).translate((i - 1.5) * 1.15, y2 + 2.55, z2 + D2 / 2 + 0.035)));
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) glassG.push(withCrown(new THREE.BoxGeometry(0.08, 0.75, 0.85).translate(s * (W2 / 2 + 0.035), y2 + 2.55, z2 - 1.1 + i * 1.1)));
  // roof + director + rangefinder + mast
  const roofY = y2 + H2;
  paint.push(withCrown(new THREE.BoxGeometry(W2 + 0.9, 0.14, D2 + 0.9).translate(0, roofY + 0.07, z2)));
  paint.push(withCrown(new THREE.CylinderGeometry(0.9, 1.05, 0.9, 14).translate(0, roofY + 0.6, z2 + 0.3)));
  paint.push(withCrown(new THREE.BoxGeometry(2.6, 0.7, 1.1).translate(0, roofY + 1.35, z2 + 0.3)));
  paint.push(withCrown(new THREE.CylinderGeometry(0.14, 0.14, 3.0, 8).rotateZ(Math.PI / 2).translate(0, roofY + 1.35, z2 - 0.6)));
  const mastH = armored ? 7.4 : 6.2;
  paint.push(withCrown(new THREE.CylinderGeometry(0.14, 0.24, mastH, 10).translate(0, roofY + 0.9 + mastH / 2, z2 - 0.2)));
  paint.push(withCrown(new THREE.CylinderGeometry(0.07, 0.07, 3.4, 6).rotateZ(Math.PI / 2).translate(0, roofY + 0.9 + mastH * 0.62, z2 - 0.2)));
  paint.push(withCrown(new THREE.BoxGeometry(2.4, 0.16, 0.16).translate(0, roofY + 0.9 + mastH * 0.86, z2 - 0.2)));
  // railings round the roof
  const posts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) for (let i = 0; i <= 4; i++) posts.push(withCrown(cyl(0.04, 0.04, 0.95, 5).translate(s * (W2 / 2 + 0.38), roofY + 0.6, z2 - D2 / 2 - 0.38 + i * ((D2 + 0.76) / 4))));
  for (let i = 0; i <= 4; i++) posts.push(withCrown(cyl(0.04, 0.04, 0.95, 5).translate(-(W2 / 2 + 0.38) + i * ((W2 + 0.76) / 4), roofY + 0.6, z2 + D2 / 2 + 0.38)));
  darkG.push(...posts);
  // bridge wings: railings round the overhanging lower roof, and a searchlight on each wing
  {
    const yW = H1 + 0.02, xW = W / 2 + 0.62, z0 = -D / 2 - 0.58, z1 = D / 2 + 0.58;
    for (const s of [-1, 1]) for (let i = 0; i <= 6; i++) darkG.push(withCrown(cyl(0.035, 0.035, 0.9, 5).translate(s * xW, yW + 0.45, z0 + i * ((z1 - z0) / 6))));
    for (const s of [-1, 1]) for (let i = 0; i <= 5; i++) darkG.push(withCrown(cyl(0.035, 0.035, 0.9, 5).translate(-xW + i * ((2 * xW) / 5), yW + 0.45, s * (D / 2 + 0.58))));
    // wing searchlights: pedestal, drum lamp, bright lens facing forward
    for (const s of [-1, 1]) {
      const lx = s * (W / 2 + 0.35), lz = D / 2 - 0.6;
      paint.push(withCrown(cyl(0.2, 0.28, 0.55, 10).translate(lx, yW + 0.275, lz)));
      paint.push(withCrown(cyl(0.34, 0.3, 0.62, 12, true).rotateX(Math.PI / 2).translate(lx, yW + 0.82, lz + 0.03)));
      paint.push(withCrown(new THREE.TorusGeometry(0.34, 0.045, 6, 14).translate(lx, yW + 0.82, lz + 0.34)));
      glassG.push(withCrown(new THREE.CircleGeometry(0.31, 12).translate(lx, yW + 0.82, lz + 0.345)));
    }
    // flag lockers and a bell on the wing front
    for (const s of [-1, 1]) paint.push(withCrown(new THREE.BoxGeometry(0.55, 0.5, 0.45).translate(s * (W / 2 + 0.3), yW + 0.25, -D / 2 - 0.28)));
  }
  // signal halyards: four thin lines from the mast yard down to the bridge wings
  for (const s of [-1, 1]) for (const k of [0.62, 1.05]) {
    const a = new THREE.Vector3(s * 1.2, roofY + 0.9 + mastH * k, z2 - 0.2), b = new THREE.Vector3(s * (W / 2 + 0.55), H1 + 0.9, D / 2 - 1);
    const len = a.distanceTo(b);
    const line = mergeGeos([withCrown(cyl(0.012, 0.012, len, 4))]);
    line.translate(0, len / 2, 0);
    line.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())));
    line.translate(a.x, a.y, a.z);
    darkG.push(line);
  }
  // ladders: dark rungs on the rear face of the lower block
  for (let i = 0; i < 9; i++) darkG.push(withCrown(new THREE.BoxGeometry(0.7, 0.06, 0.08).translate(1.6, 0.6 + i * 0.6, -D / 2 - 0.06)));

  mesh(mergeGeos(paint), mat, g);
  mesh(mergeGeos(darkG), MAT.dark, g);
  mesh(mergeGeos(glassG), MAT.glass, g);
  if (litG.length) mesh(mergeGeos(litG), MAT.lit, g);
  return g;
}

// ---- funnel: casing base, raked lathe funnel, black top, steam pipes, guy wires
function funnel(rBase: number, rTop: number, topY: number, casing: [number, number, number, number, number], mat: THREE.Material, zOff = 0, xOff = 0) {
  const g = new THREE.Group();
  const paint: THREE.BufferGeometry[] = [], darkG: THREE.BufferGeometry[] = [];
  const [cw, ch, cd, cy, baseH] = casing;
  paint.push(...boxSheets(MAT.casing, -cw / 2, 0, -cd / 2, cw / 2, ch, cd / 2, { gap: 0.04, thick: 0.09, edge: 0.07 }));
  darkG.push(withCrown(new THREE.BoxGeometry(cw - 0.3, ch - 0.3, cd - 0.3).translate(0, ch / 2, 0)));
  const y0 = ch, yTop = topY - 1.3;
  const pts: [number, number][] = [
    [rBase, y0 - 0.3], [rBase * 0.99, y0 + 0.6], [rTop * 0.95, y0 + (yTop - y0) * 0.45], [rTop * 0.97, yTop], [rTop, yTop + 0.12],
  ];
  paint.push(withCrown(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 24).translate(xOff, 0, zOff)));
  // black top band with an open throat
  darkG.push(withCrown(new THREE.CylinderGeometry(rTop * 0.99, rTop * 0.99, 1.35, 24, 1, true).translate(xOff, yTop + 0.7, zOff)));
  darkG.push(withCrown(new THREE.TorusGeometry(rTop * 0.99, 0.13, 6, 26).rotateX(Math.PI / 2).translate(xOff, yTop + 1.36, zOff)));
  darkG.push(withCrown(new THREE.CircleGeometry(rTop * 0.9, 24).rotateX(-Math.PI / 2).translate(xOff, yTop + 0.9, zOff)));
  // bands round the funnel
  for (const k of [0.35, 0.62]) paint.push(withCrown(new THREE.TorusGeometry(rBase + (rTop - rBase) * k + 0.04, 0.07, 5, 26).rotateX(Math.PI / 2).translate(xOff, y0 + (yTop - y0) * k, zOff)));
  // steam pipes
  paint.push(withCrown(new THREE.CylinderGeometry(0.2, 0.2, yTop - y0 + 1.4, 8).translate(xOff + rTop + 0.35, (yTop + y0) / 2 + 0.7, zOff - 0.4)));
  paint.push(withCrown(new THREE.CylinderGeometry(0.12, 0.12, yTop - y0 + 0.6, 6).translate(xOff - rTop - 0.3, (yTop + y0) / 2 + 0.3, zOff + 0.5)));
  void baseH;
  // ladder rungs up the rear
  for (let i = 0; i < 12; i++) darkG.push(withCrown(new THREE.BoxGeometry(0.55, 0.05, 0.07).translate(xOff + 0.3, y0 + 0.6 + i * 0.55, zOff - (rBase + (rTop - rBase) * ((0.6 + i * 0.55) / (yTop - y0))) - 0.06)));
  mesh(mergeGeos(paint), mat, g);
  mesh(mergeGeos(darkG), MAT.dark, g);
  // smoke outlet node: the funnel mouth in the part's own space (the sail loop sprays funnel smoke from here)
  const stack = new THREE.Object3D(); stack.name = 'stack'; stack.position.set(xOff, yTop + 1.3, zOff); g.add(stack);
  return g;
}

function radarMast() {
  const g = new THREE.Group();
  const paint: THREE.BufferGeometry[] = [], darkG: THREE.BufferGeometry[] = [];
  // tripod legs
  for (const [x, z] of [[0.7, 0.7], [-0.7, 0.7], [0, -0.8]] as const) {
    const leg = new THREE.CylinderGeometry(0.09, 0.13, 13.2, 6).translate(0, 6.6, 0);
    const lean = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(z * 0.055, 0, -x * 0.055)).setPosition(x * 0.45, 0, z * 0.45);
    leg.applyMatrix4(lean);
    paint.push(withCrown(leg));
  }
  // cross braces + platform
  for (const y of [4.2, 8.4]) for (const a of [0, Math.PI / 3, -Math.PI / 3]) darkG.push(withCrown(new THREE.CylinderGeometry(0.045, 0.045, 1.5, 5).rotateZ(Math.PI / 2).rotateY(a).translate(0, y, 0)));
  paint.push(withCrown(new THREE.CylinderGeometry(0.95, 0.95, 0.1, 12).translate(0, 8.5, 0)));
  // mast top: pole, yard and the radar mattress
  paint.push(withCrown(new THREE.CylinderGeometry(0.08, 0.14, 3.2, 8).translate(0, 14.4, 0)));
  paint.push(withCrown(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6).rotateZ(Math.PI / 2).translate(0, 12.4, 0)));
  darkG.push(withCrown(new THREE.BoxGeometry(3.6, 0.22, 0.22).translate(0, 13.0, 0)));
  darkG.push(withCrown(new THREE.BoxGeometry(3.6, 0.22, 0.22).translate(0, 14.6, 0)));
  for (let i = 0; i < 7; i++) darkG.push(withCrown(new THREE.BoxGeometry(0.07, 1.8, 0.07).translate(-1.65 + i * 0.55, 13.8, 0)));
  mesh(mergeGeos(paint), MAT.grey, g);
  mesh(mergeGeos(darkG), MAT.dark, g);
  return g;
}

function barbette() {
  const g = new THREE.Group();
  const paint: THREE.BufferGeometry[] = [], darkG: THREE.BufferGeometry[] = [];
  paint.push(withCrown(new THREE.CylinderGeometry(3.7, 4.0, 3.5, 28).translate(0, 1.75, 0)));
  paint.push(withCrown(new THREE.TorusGeometry(3.72, 0.09, 6, 30).rotateX(Math.PI / 2).translate(0, 3.42, 0)));
  paint.push(withCrown(new THREE.TorusGeometry(3.98, 0.09, 6, 30).rotateX(Math.PI / 2).translate(0, 0.1, 0)));
  // door and ladder rungs
  darkG.push(withCrown(new THREE.BoxGeometry(0.8, 1.7, 0.12).translate(0, 1.15, 3.93)));
  for (let i = 0; i < 6; i++) darkG.push(withCrown(new THREE.BoxGeometry(0.5, 0.05, 0.08).translate(1.5, 0.5 + i * 0.5, 3.86)));
  mesh(mergeGeos(paint), MAT.grey, g);
  mesh(mergeGeos(darkG), MAT.dark, g);
  return g;
}

function torpedoMount(size: number, len: number) {
  const root = new THREE.Group(), yaw = new THREE.Group(), pitch = new THREE.Group();
  yaw.name = 'turret'; pitch.name = 'barrels';
  const paint: THREE.BufferGeometry[] = [];
  paint.push(withCrown(cyl(size * 0.34, size * 0.4, 0.5, 18).translate(0, 0.25, 0)));
  // cradle
  paint.push(withCrown(new THREE.BoxGeometry(size * 0.78, 0.28, len * 0.86).translate(0, 0.62, len * 0.4)));
  mesh(mergeGeos(paint), MAT.dark, yaw);
  pitch.position.set(0, 0.78, size * 0.4);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Group();
    b.position.set((i - 1.5) * size * 0.19, 0, 0);
    const tube = new THREE.LatheGeometry([[0.02, -0.9], [0.26, -0.9], [0.3, -0.6], [0.3, len - 0.9], [0.26, len - 0.8], [0.24, len - 0.8], [0.24, -0.7], [0.02, -0.7]].map(([r, y]) => new THREE.Vector2(r, y)), 12).rotateX(Math.PI / 2);
    mesh(withCrown(tube), MAT.grey, b);
    mesh(withCrown(cyl(0.2, 0.2, 0.1, 10).rotateX(Math.PI / 2).translate(0, 0, len - 0.78)), MAT.black, b);
    const muzzle = new THREE.Object3D(); muzzle.name = 'muzzle'; muzzle.position.set(0, 0, len); b.add(muzzle);
    pitch.add(b);
  }
  yaw.add(pitch); root.add(yaw);
  return root;
}

export function createPartMesh(type: PartType): THREE.Group {
  switch (type) {
    case 'turret_twin_203': return turret(7, 2.4, 2, 6);
    case 'turret_triple_380': return turret(8, 3.2, 3, 9);
    case 'sec_gun_127': return turret(3.6, 1.6, 1, 3, { house: MAT.grey });
    case 'turret_triple_410': return turret(8.4, 3.6, 3, 10.5);
    case 'turret_twin_356': return turret(7.8, 3, 2, 8.5);
    case 'turret_triple_155': return turret(6, 2.2, 3, 5);
    case 'turret_twin_100': return turret(3.4, 1.4, 2, 2.8);
    case 'aa_40mm': return turret(3, 0.7, 4, 2, { house: MAT.dark });
    case 'torpedo_quad': return torpedoMount(4, 7);
    case 'bridge_armored': return bridge(true);
    case 'bridge_std': return bridge(false);
    case 'turbine_high': {
      const g = new THREE.Group();
      g.add(funnel(1.9, 2.2, 12.6, [7.6, 2, 11.5, 0, 2], MAT.grey, -2.7));
      g.add(funnel(1.9, 2.2, 12.6, [7.6, 2, 11.5, 0, 2], MAT.grey, 2.7));
      return g;
    }
    case 'funnel_small':
      return funnel(1.35, 1.55, 8.9, [3.4, 0.7, 6.4, 0, 0.7], MAT.casing);
    case 'funnel_boiler':
      return funnel(2.3, 2.5, 11.9, [7.2, 2, 11.2, 0, 2], MAT.red);
    case 'radar_mast': return radarMast();
    case 'barbette_tall': return barbette();
  }
  return new THREE.Group();
}
