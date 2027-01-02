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
  red: paint( { metres: 2.4, local: true, tint: '#63302a', rough: .62, bump: .9, vary: .26, key: 'partRed', hook: rustHook }),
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
/** a rod from point p along direction d, length len: used for angled rangefinder arms and braces */
const rod = (p: [number, number, number], d: [number, number, number], r0: number, r1: number, len: number, n = 10) => {
  const g = new THREE.CylinderGeometry(r1, r0, len, n).translate(0, len / 2, 0);
  const dir = new THREE.Vector3(...d).normalize();
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)).setPosition(p[0], p[1], p[2]));
  return g;
};

/** closed convex solid from a set of 3D points: the 3D convex hull as a lathe-free flat-shaded geometry (Brute-force faces: every triple whose plane has all other points on one side). For 8 box corners this is exactly the 6 quads = 12 tris. */
function convexHull(pts: V3[]): THREE.BufferGeometry {
  const v = pts.map((p) => new THREE.Vector3(...p));
  const pos: number[] = [];
  const n = v.length;
  const seen = new Set<string>();
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const a = v[i], b = v[j], c = v[k];
    const nor = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (nor.lengthSq() < 1e-9) continue;
    let side = 0, coplanar: number[] = [i, j, k];
    for (let m = 0; m < n; m++) { if (m === i || m === j || m === k) continue; const d = nor.dot(new THREE.Vector3().subVectors(v[m], a)); if (Math.abs(d) < 1e-6) coplanar.push(m); else if (side === 0) side = Math.sign(d); else if (Math.sign(d) !== side) { side = 2; break; } }
    if (side === 2) continue; // not a hull face
    // outward normal points away from the interior: flip so the remaining points are on the negative side
    if (side > 0) { nor.negate(); [coplanar[1], coplanar[2]] = [coplanar[2], coplanar[1]]; }
    const key = coplanar.slice().sort((x, y) => x - y).join(',');
    if (seen.has(key)) continue; seen.add(key);
    // order the face vertices by angle around the face centroid in the plane and fan-triangulate
    const ctr = new THREE.Vector3(); coplanar.forEach((m) => ctr.add(v[m])); ctr.multiplyScalar(1 / coplanar.length);
    const ux = new THREE.Vector3().subVectors(v[coplanar[0]], ctr).normalize(), uy = new THREE.Vector3().crossVectors(nor.clone().normalize(), ux);
    const ang = (m: number) => Math.atan2(new THREE.Vector3().subVectors(v[m], ctr).dot(uy), new THREE.Vector3().subVectors(v[m], ctr).dot(ux));
    coplanar.sort((x, y) => ang(x) - ang(y));
    for (let t = 1; t < coplanar.length - 1; t++) for (const m of [coplanar[0], coplanar[t], coplanar[t + 1]]) pos.push(v[m].x, v[m].y, v[m].z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const cnt = pos.length / 3;
  g.setAttribute('crown', new THREE.BufferAttribute(new Float32Array(cnt * 3), 3));
  return g;
}

// ---- turret: barbette drum, sloped gun house from folded sheets, blast bags and tapered steel barrels.
// Each class gets its own silhouette (house proportions, slope, roof slope, barrel spacing, blast bags), modelled loosely on the historical mounts:
//   410 = Yamato type (tall slab-sided house, long barrels, late tall rangefinder arm)
//   380 = Bismarck type (angular house, big flat roof, two rangefinder arms at the rear, hooded muzzle caps)
//   356 = Kongo/Nagato twin (long low house, wide barrel spacing, roof slopes down to the front)
//   203 = heavy cruiser twin (tall, narrow, steep front plate, short rangefinder ears)
//   155 = Mogami triple (small, rounded roof, thin barrels, short blast bags)
//   127 = enclosed destroyer/secondary mount (open base ring, shield with cut-back roof, single short barrel)
//   100 = Type 98 twin dual-purpose (rounded open-backed shield, short barrels close together)
//   40mm = quadruple Bofors (open pedestal mount, sloped apron, four short guns side by side)
interface TurretSpec {
  house?: THREE.Material;
  base?: THREE.Material;
  /** drum radius factor of size */
  drum?: number; drumH?: number;
  /** house half-width / half-depth factors of size */
  hw?: number; hd?: number;
  /** roof: front/back inset from the wall (fraction of house height), and raise at the back (roof slopes down toward the front) */
  taperF?: number; taperR?: number; roofRise?: number;
  /** vertical drop of the roof at the front (sloped face) */
  faceDrop?: number;
  /** barrel spread factor of size, barrel base radius factor, relative barrel length, blast bag size */
  spread?: number; br?: number; lenK?: number; bag?: number;
  /** rangefinder arms: width/depth at the rear, cylinder radius */
  ears?: number; earR?: number;
  /** rounded roof dome (heel of the roof): height factor of house height */
  dome?: number;
  /** muzzle: 0 plain, 1 hooded cap, 2 small step */
  muzzle?: number;
  /** roof hatch / cupola block */
  cupola?: number;
  /** open back (no back wall) */
  openBack?: boolean;
  /** number of roof scuttles */
  scuttles?: number;
  /** roof fitting signature that identifies the class: yamato (long 15 m arms), bismarck (swept arms), kongo (cross-roof drum), cruiser (stub ears), type98 (dome drum), shield (vane) */
  sig?: 'yamato' | 'bismarck' | 'kongo' | 'cruiser' | 'type98' | 'shield';
}
function turret(size: number, h: number, barrels: number, len: number, opt: TurretSpec = {}) {
  const root = new THREE.Group(), yaw = new THREE.Group(), pitch = new THREE.Group();
  yaw.name = 'turret';
  pitch.name = 'barrels';
  const houseMat = opt.house || MAT.grey;
  const drumR = size * (opt.drum ?? 0.44), drumH = opt.drumH ?? 0.8, y0 = drumH;
  const hw = size * (opt.hw ?? 0.40), hd = size * (opt.hd ?? 0.425);
  const tf = opt.taperF ?? 0.10, tb = opt.taperR ?? 0.14;
  const tw = hw - Math.min(h * tf, hw * 0.3), tdF = hd - h * tf, tdR = -hd + h * tb;
  const yRoofF = y0 + h - (opt.faceDrop ?? 0), yRoofR = y0 + h + (opt.roofRise ?? 0);

  const paint: THREE.BufferGeometry[] = [], darkG: THREE.BufferGeometry[] = [];
  // base ring (some mounts sit on an open ring of bolts) + drum
  if (drumH > 0.02) {
    paint.push(withCrown(cyl(drumR, drumR * 1.12, drumH, 28).translate(0, drumH / 2, 0)));
    paint.push(withCrown(new THREE.TorusGeometry(drumR * 1.01, 0.085, 6, 30).rotateX(Math.PI / 2).translate(0, drumH, 0)));
  }

  const bFL: V3 = [hw, y0, hd], bFR: V3 = [-hw, y0, hd], bRL: V3 = [-hw, y0, -hd], bRR: V3 = [hw, y0, -hd];
  const tFL: V3 = [tw, yRoofF, tdF], tFR: V3 = [-tw, yRoofF, tdF], tRL: V3 = [tw, yRoofR, tdR], tRR: V3 = [-tw, yRoofR, tdR];
  // House shell is built as a closed convex solid: the hull of 8 corner points. Front wall, side walls, roof and back wall are all part of one triangulated hull, so roof slope, plan taper and armour thickness (solid, never paper-thin "no side armour") are always sealed, with no gaps at the corners.
  const corners = [bFL, bFR, bRL, bRR, tFL, tFR, tRL, tRR];
  mesh(convexHull(corners), houseMat, yaw);

  // rounded roof (Mogami-style 155 and the Type 98 100mm have a curved roof shell): a bathtub dome sitting on the flat hull roof
  if (opt.dome) {
    const dh = h * opt.dome, r0 = (tdF - tdR) / 2;
    const dome = new THREE.CylinderGeometry(r0, r0, tw * 2, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
    dome.scale(1, dh / r0, 1);
    dome.translate(0, Math.min(yRoofF, yRoofR) + 0.02, (tdF + tdR) / 2);
    paint.push(dome);
  }

  // ---- signature fittings: these are what tell the classes apart from a distance (arms, cupolas, roof drums, sights)
  // roof height along z (linear between the rear and front roof edges)
  const roofY = (z: number) => yRoofR + (yRoofF - yRoofR) * ((z - tdR) / Math.max(1e-3, tdF - tdR));
  if (opt.sig === 'yamato') {
    // 15 m rangefinder: two very long cylindrical arms reaching out past the house sides, with big end drums, braced to the roof
    for (const s of [-1, 1]) {
      const er = 0.33, armLen = 1.9, ey = yRoofR - er * 0.4, ez = tdR + (tdF - tdR) * 0.3;
      paint.push(withCrown(rod([s * (tw - 0.3), ey, ez], [s, 0, 0], er, er, armLen, 16)));
      paint.push(withCrown(rod([s * (tw + armLen - 0.28), ey, ez], [s, 0, 0], er * 1.32, er * 1.32, 0.2, 16)));
      paint.push(withCrown(rod([s * (tw + armLen - 0.07), ey, ez], [s, 0, 0], er * 0.68, er * 0.68, 0.08, 12)));
      paint.push(withCrown(new THREE.BoxGeometry(0.34, er * 2.1, 0.55).translate(s * (tw - 0.12), yRoofR + 0.02, ez)));
    }
    // big armoured control cupola on the rear roof with a flat cap and a periscope
    paint.push(withCrown(cyl(0.52, 0.62, 0.78, 14).translate(-hw * 0.28, yRoofR + 0.39, tdR + 1.15)));
    paint.push(withCrown(cyl(0.66, 0.66, 0.12, 14).translate(-hw * 0.28, yRoofR + 0.82, tdR + 1.15)));
    paint.push(withCrown(cyl(0.1, 0.12, 0.3, 8).translate(-hw * 0.28 + 0.25, yRoofR + 1.0, tdR + 1.15)));
    // shell hoist blisters low on both sides of the house
    for (const s of [-1, 1]) paint.push(withCrown(new THREE.BoxGeometry(0.26, h * 0.34, hd * 0.7).translate(s * (hw + 0.05), y0 + h * 0.28, -hd * 0.15)));
  } else if (opt.sig === 'bismarck') {
    // swept rangefinder arms: cylinders angled outward and forward from the rear roof sides, with capped ends
    for (const s of [-1, 1]) {
      const a = 0.62, dir: [number, number, number] = [s * Math.cos(a), 0.05, Math.sin(a) * 1.0];
      const p0: [number, number, number] = [s * (tw - 0.35), yRoofR + 0.08, tdR + 0.55];
      paint.push(withCrown(rod(p0, dir, 0.25, 0.25, 1.7, 14)));
      paint.push(withCrown(rod([p0[0] + dir[0] * 1.55, p0[1] + dir[1] * 1.55, p0[2] + dir[2] * 1.55], dir, 0.31, 0.31, 0.16, 14)));
      paint.push(withCrown(new THREE.BoxGeometry(0.36, 0.5, 0.5).translate(s * (tw - 0.28), yRoofR + 0.1, tdR + 0.55)));
    }
    // domed cupola with a hatch lid
    paint.push(withCrown(new THREE.SphereGeometry(0.42, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(hw * 0.26, yRoofR, (tdR + tdF) / 2 - 0.2)));
    paint.push(withCrown(cyl(0.42, 0.46, 0.16, 14).translate(hw * 0.26, yRoofR + 0.06, (tdR + tdF) / 2 - 0.2)));
  } else if (opt.sig === 'kongo') {
    // single long rangefinder drum laid across the rear roof on two cradles, dark optics at both ends
    const zr = tdR + 0.85, yr = roofY(zr) + 0.36;
    paint.push(withCrown(cyl(0.28, 0.28, tw * 2 - 0.5, 14).rotateZ(Math.PI / 2).translate(0, yr, zr)));
    for (const s of [-1, 1]) {
      paint.push(withCrown(cyl(0.34, 0.34, 0.14, 14).rotateZ(Math.PI / 2).translate(s * (tw - 0.22), yr, zr)));
      paint.push(withCrown(new THREE.BoxGeometry(0.28, 0.42, 0.46).translate(s * (tw - 0.6), yr - 0.28, zr)));
    }
    // small sighting hood at the front of the roof
    paint.push(withCrown(new THREE.BoxGeometry(0.5, 0.3, 0.4).translate(-hw * 0.3, roofY(tdF - 0.3) + 0.15, tdF - 0.3)));
  } else if (opt.sig === 'cruiser') {
    // stubby rangefinder ears low on the rear sides, with dark lens ends, and a slim tower on the roof
    for (const s of [-1, 1]) {
      const ey = y0 + h * 0.78, ez = tdR + 0.4;
      paint.push(withCrown(rod([s * (tw - 0.1), ey, ez], [s, 0, 0], 0.2, 0.23, 0.62, 12)));
      paint.push(withCrown(rod([s * (tw + 0.6), ey, ez], [s, 0, 0], 0.25, 0.25, 0.08, 12)));
    }
    paint.push(withCrown(cyl(0.18, 0.24, 0.62, 10).translate(0, yRoofR + 0.31, tdR + (tdF - tdR) * 0.3)));
    paint.push(withCrown(new THREE.BoxGeometry(0.5, 0.22, 0.36).translate(0, yRoofR + 0.68, tdR + (tdF - tdR) * 0.3)));
  } else if (opt.sig === 'type98') {
    // Type 98 twin: small rangefinder drum on top of the rounded roof, two dark optic windows at the front of the dome
    const zr = (tdF + tdR) / 2 + 0.6, yr = roofY(zr) + h * (opt.dome ?? 0.45) * 0.86;
    paint.push(withCrown(cyl(0.2, 0.2, 0.9, 12).rotateZ(Math.PI / 2).translate(0, yr + 0.16, zr)));
    for (const s of [-1, 1]) darkG.push(withCrown(cyl(0.1, 0.1, 0.05, 10).rotateZ(Math.PI / 2).translate(s * 0.47, yr + 0.16, zr)));
  } else if (opt.sig === 'shield') {
    // destroyer-type single shield: a tall sighting vane on the roof and a hand-wheel post on the side
    paint.push(withCrown(new THREE.BoxGeometry(0.16, 0.62, 0.3).translate(hw * 0.35, roofY((tdF + tdR) / 2) + 0.31, (tdF + tdR) / 2)));
    for (const s of [-1, 1]) paint.push(withCrown(cyl(0.16, 0.16, 0.07, 10).rotateZ(Math.PI / 2).translate(s * (hw + 0.06), y0 + h * 0.55, -hd * 0.3)));
  } else if (opt.ears) for (const s of [-1, 1]) {
    // generic stub ears (kept for any mount without a designated signature)
    const er = opt.earR ?? 0.28, ey = y0 + h * 0.88, ez = tdR + 0.4;
    paint.push(withCrown(rod([s * (tw - 0.1), ey, ez], [s, 0, 0], er, er, size * opt.ears + 0.3, 12)));
    paint.push(withCrown(rod([s * (tw + size * opt.ears + 0.1), ey, ez], [s, 0, 0], er * 1.12, er * 1.12, 0.1, 12)));
  }
  // roof hatch and scuttles (all classes)
  paint.push(withCrown(new THREE.BoxGeometry(size * 0.14, 0.1, size * 0.14).translate(hw * 0.18, roofY((tdF + tdR) / 2 - size * 0.05) + 0.05, (tdF + tdR) / 2 - size * 0.05)));
  for (let i = 0; i < (opt.scuttles ?? 0); i++) {
    const z = tdR + ((i + 0.5) / (opt.scuttles ?? 1)) * (tdF - tdR);
    paint.push(withCrown(cyl(size * 0.045, size * 0.055, 0.14, 8).translate((i % 2 ? 1 : -1) * hw * 0.4, roofY(z) + 0.07, z)));
  }
  // stiffening ribs low on each side (armour plate joints) and ladder rungs on the rear quarter
  for (const s of [-1, 1]) {
    paint.push(withCrown(new THREE.BoxGeometry(0.08, h * 0.62, 0.18).translate(s * (hw - 0.02), y0 + h * 0.34, -hd * 0.2)));
    paint.push(withCrown(new THREE.BoxGeometry(0.08, 0.12, hd * 0.9).translate(s * (hw - 0.02), y0 + h * 0.22, 0)));
    for (let i = 0; i < 4; i++) darkG.push(withCrown(new THREE.BoxGeometry(0.07, 0.05, 0.34).translate(s * (hw + 0.05), y0 + 0.3 + i * 0.4, tdR - (tdR + hd) * 0.3)));
  }
  // sighting hood (periscope box) sits on the front roof edge, off-centre
  {
    const hz = tdF - 0.55, hy = roofY(hz);
    paint.push(withCrown(new THREE.BoxGeometry(0.4, 0.3, 0.44).translate(-hw * 0.32, hy + 0.15, hz)));
    darkG.push(withCrown(new THREE.BoxGeometry(0.28, 0.14, 0.05).translate(-hw * 0.32, hy + 0.18, hz + 0.23)));
  }
  mesh(mergeGeos(paint), houseMat, yaw);
  if (darkG.length) mesh(mergeGeos(darkG), MAT.dark, yaw);

  // gun ports: one dark slot on the sloped front plate behind all barrels (sits 4 cm proud of the closed front wall)
  const spread = opt.spread ?? 0.22;
  const br = Math.max(0.10, (opt.br ?? 0.055) * size);
  const lenR = len * (opt.lenK ?? 1);
  if (barrels >= 2 && !opt.openBack) {
    const w = (barrels - 1) * size * spread + br * 4.4, ph = br * 4.2;
    const dyF = yRoofF - y0, dzF = tdF - hd, fl = Math.hypot(dyF, dzF) || 1;
    const slot = new THREE.Mesh(new THREE.BoxGeometry(w, ph, 0.14), MAT.black);
    slot.position.set(0, (y0 + yRoofF) / 2 + (-dzF / fl) * 0.30, (hd + tdF) / 2 + (dyF / fl) * 0.30);
    slot.rotation.x = Math.atan2(dzF, dyF);
    slot.castShadow = true;
    yaw.add(slot);
  }
  for (let i = 0; i < barrels; i++) {
    const x = (i - (barrels - 1) / 2) * size * spread;
    const b = new THREE.Group();
    b.position.set(x, 0, 0);
    // barrel: lathe along +z, stepped: breech ring, chase, muzzle swell, bore. Long guns have a visible step about a third along, shorter ones are mostly one taper.
    const long = lenR > 6;
    const pts: [number, number][] = [
      [br * 1.05, 0.0], [br * 1.02, 0.3], [br * 0.94, long ? lenR * 0.30 : lenR * 0.5], [br * 0.80, lenR * 0.82],
    ];
    if (opt.muzzle === 1) { pts.push([br * 0.88, lenR * 0.86], [br * 0.9, lenR * 0.985], [br * 0.62, lenR * 0.985], [br * 0.58, lenR * 0.93]); }
    else if (opt.muzzle === 2) { pts.push([br * 0.84, lenR * 0.9], [br * 0.84, lenR * 0.995], [br * 0.58, lenR * 0.995], [br * 0.56, lenR - 0.4]); }
    else { pts.push([br * 0.84, lenR * 0.86], [br * 0.84, lenR * 0.995], [br * 0.56, lenR * 0.995], [br * 0.54, lenR - 0.45]); }
    pts.push([br * 0.03, lenR - 0.45]);
    const bar = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 16).rotateX(Math.PI / 2);
    mesh(withCrown(bar), STEEL, b);
    // blast bag (canvas bellows) where the barrel leaves the house
    const bs = opt.bag ?? 1;
    const bag = new THREE.LatheGeometry([[br * 1.7 * bs, -0.7 * bs], [br * 1.55 * bs, -0.4 * bs], [br * 1.3 * bs, -0.1 * bs], [br * 1.16 * bs, 0.15 * bs], [br * 1.02 * bs, 0.3 * bs]].map(([r, y]) => new THREE.Vector2(r, y)), 14).rotateX(Math.PI / 2);
    mesh(withCrown(bag), MAT.canvas, b);
    // muzzle node: the fire position is read from here, so a replacement gun model only has to put it at the bore end
    const muzzle = new THREE.Object3D(); muzzle.name = 'muzzle'; muzzle.position.set(0, 0, lenR); b.add(muzzle);
    pitch.add(b);
  }
  pitch.position.set(0, y0 + Math.min(h, yRoofF - y0) * 0.52, size * 0.38);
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

// funnel-top soot: soft dark band fading downward with faint vertical smoke streaks (alpha map)
let sootMap: THREE.CanvasTexture | null = null;
function sootTexture() {
  if (sootMap) return sootMap;
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const x = c.getContext('2d')!, img = x.createImageData(64, 64);
  for (let y = 0; y < 64; y++) for (let xx = 0; xx < 64; xx++) {
    const v = y / 63, u = xx / 63; // v=0 top of the band
    const streak = 0.72 + 0.28 * Math.sin(u * Math.PI * 2 * 9 + Math.sin(u * 37) * 2.2) * Math.sin(u * Math.PI * 2 * 23 + 0.7);
    const a = Math.pow(1 - v, 2.4) * (0.62 + 0.38 * streak) * smooth(0.02, 0.10, v);
    const g = Math.round(255 * Math.max(0, Math.min(1, a * 1.2)));
    const k = (y * 64 + xx) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = g; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  c.style.cssText = '';
  function smooth(a: number, b: number, t: number) { const s = Math.max(0, Math.min(1, (t - a) / (b - a))); return s * s * (3 - 2 * s); }
  sootMap = new THREE.CanvasTexture(c); sootMap.wrapS = THREE.RepeatWrapping; sootMap.wrapT = THREE.ClampToEdgeWrapping;
  return sootMap;
}
const sootMat = new THREE.MeshStandardMaterial({ color: '#0d0e10', alphaMap: null, transparent: true, depthWrite: false, roughness: .95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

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
  // soot blackening: a soft dark band round the top rim of the funnel, fading out downward
  const sm = sootMat.clone(); sm.alphaMap = sootTexture();
  const soot = new THREE.Mesh(new THREE.CylinderGeometry(rTop * 0.99 + 0.05, rTop * 0.97 + 0.05, 2.4, 24, 1, true).translate(xOff, yTop + 1.36 - 1.2, zOff), sm);
  soot.renderOrder = 2; g.add(soot);
  // smoke outlet node: the funnel mouth in the part's own space (the sail loop sprays funnel smoke from here)
  const stack = new THREE.Object3D(); stack.name = 'stack'; stack.position.set(xOff, yTop + 1.3, zOff); g.add(stack);
  return g;
}

function radarMast() {
  const g = new THREE.Group();
  const paint: THREE.BufferGeometry[] = [], darkG: THREE.BufferGeometry[] = [];
  // plinth sitting flat on the deck (the deck is sloped by the sheer, so give the base real area: nobody should read the mast as floating)
  paint.push(withCrown(new THREE.CylinderGeometry(1.25, 1.4, 0.35, 18).translate(0, 0.175, 0)));
  paint.push(withCrown(cyl(1.05, 1.15, 0.42, 18).translate(0, 0.55, 0)));
  // three heavy legs spread from the plinth corners to the platform: each leg is two segments with a knee so it reads as a built tripod, not a floating stick
  const bowlY = 7.6;
  for (const [x, z] of [[0.85, 0.85], [-0.85, 0.85], [0, -1.0]] as const) {
    const a = new THREE.Vector3(x * 0.82, 0.7, z * 0.82), b = new THREE.Vector3(x * 0.42, bowlY - 3.0, z * 0.42), c = new THREE.Vector3(x * 0.14, bowlY, z * 0.14);
    for (const [p, q] of [[a, b], [b, c]] as const) {
      const d = q.clone().sub(p), len = d.length();
      const seg = new THREE.CylinderGeometry(0.13, 0.16, len, 8).translate(0, len / 2, 0);
      seg.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).setPosition(p.x, p.y, p.z));
      paint.push(withCrown(seg));
    }
  }
  // horizontal ring frames tying the legs together at three heights (plus diagonal braces at the bottom bays)
  for (const [y, r] of [[2.2, 1.08], [4.6, 0.82], [7.1, 0.52]] as const) {
    paint.push(withCrown(new THREE.TorusGeometry(r, 0.07, 6, 20).rotateX(Math.PI / 2).translate(0, y, 0)));
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5, x0 = Math.cos(a) * 1.02, z0 = Math.sin(a) * 1.02, x1 = Math.cos(a + 1.05) * 0.86, z1 = Math.sin(a + 1.05) * 0.86;
    const p = new THREE.Vector3(x0, 0.75, z0), q = new THREE.Vector3(x1, 4.5, z1), d = q.clone().sub(p), len = d.length();
    const seg = new THREE.CylinderGeometry(0.05, 0.05, len, 5).translate(0, len / 2, 0);
    seg.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).setPosition(p.x, p.y, p.z));
    darkG.push(withCrown(seg));
  }
  // radar office / platform: a closed drum with a railed rim, so the legs visibly meet it
  paint.push(withCrown(cyl(1.0, 0.9, 1.25, 18).translate(0, bowlY + 0.62, 0)));
  paint.push(withCrown(new THREE.TorusGeometry(1.0, 0.07, 6, 22).rotateX(Math.PI / 2).translate(0, bowlY + 1.25, 0)));
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; paint.push(withCrown(cyl(0.035, 0.035, 0.95, 5).translate(Math.cos(a) * 0.98, bowlY + 1.7, Math.sin(a) * 0.98))); }
  paint.push(withCrown(new THREE.TorusGeometry(0.98, 0.035, 5, 22).rotateX(Math.PI / 2).translate(0, bowlY + 2.15, 0)));
  // mast pole rising from the drum: tapered lower mast, a yard, and the radar antenna mattress on a lattice frame
  paint.push(withCrown(new THREE.CylinderGeometry(0.14, 0.24, 5.2, 10).translate(0, bowlY + 1.25 + 2.6, 0)));
  paint.push(withCrown(new THREE.CylinderGeometry(0.08, 0.12, 2.0, 8).translate(0, bowlY + 1.25 + 5.2 + 0.9, 0)));
  // yardarms
  const yardY = bowlY + 1.25 + 4.0;
  paint.push(withCrown(new THREE.CylinderGeometry(0.06, 0.06, 3.4, 6).rotateZ(Math.PI / 2).translate(0, yardY, 0)));
  // antenna: two end brackets and a horizontal lattice mattress (4 cross bars + 6 vertical staves)
  const antY = yardY + 1.9;
  darkG.push(withCrown(new THREE.BoxGeometry(0.16, 0.16, 0.9).translate(0, antY - 1.0, 0)));
  darkG.push(withCrown(new THREE.BoxGeometry(4.0, 0.2, 0.2).translate(0, antY, 0)));
  darkG.push(withCrown(new THREE.BoxGeometry(4.0, 0.2, 0.2).translate(0, antY + 1.7, 0)));
  for (let i = 0; i < 9; i++) darkG.push(withCrown(new THREE.BoxGeometry(0.07, 1.7, 0.07).translate(-1.85 + i * 0.4625, antY + 0.85, 0)));
  // small navigation lamp and wind vane on the masthead
  darkG.push(withCrown(new THREE.SphereGeometry(0.14, 8, 6).translate(0, bowlY + 1.25 + 5.2 + 2.0, 0)));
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
  const paint: THREE.BufferGeometry[] = [], darkG: THREE.BufferGeometry[] = [];
  // training ring + pedestal
  paint.push(withCrown(cyl(size * 0.34, size * 0.42, 0.45, 18).translate(0, 0.225, 0)));
  paint.push(withCrown(cyl(size * 0.2, size * 0.26, 0.5, 12).translate(0, 0.68, 0)));
  // cradle: a box beam carrying the tubes, with end plates and a centre bridge
  paint.push(withCrown(new THREE.BoxGeometry(size * 0.78, 0.26, len * 0.86).translate(0, 1.0, len * 0.4)));
  paint.push(withCrown(new THREE.BoxGeometry(size * 0.84, 0.16, 0.3).translate(0, 1.08, len * 0.9)));
  paint.push(withCrown(new THREE.BoxGeometry(size * 0.84, 0.16, 0.3).translate(0, 1.08, -len * 0.08)));
  // back blast guards on both sides (open at the rear)
  for (const s of [-1, 1]) paint.push(withCrown(new THREE.BoxGeometry(0.08, 0.9, len * 0.55).translate(s * size * 0.46, 1.35, -len * 0.1)));
  // trainer's sight post at the rear
  darkG.push(withCrown(cyl(0.06, 0.06, 0.8, 6).translate(size * 0.3, 1.5, -len * 0.12)));
  mesh(mergeGeos(paint), MAT.dark, yaw);
  mesh(mergeGeos(darkG), MAT.casing, yaw);
  pitch.position.set(0, 1.2, size * 0.4);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Group();
    // two pairs: upper and lower tier, as on most quadruple mounts (the four tubes sit in a shallow arc)
    const xx = (i - 1.5) * size * 0.185, yy = i === 0 || i === 3 ? -0.22 : 0.22;
    b.position.set(xx, yy, 0);
    const tube = new THREE.LatheGeometry([[0.02, -0.9], [0.26, -0.9], [0.3, -0.6], [0.3, len - 0.9], [0.28, len - 0.82], [0.28, len - 0.74], [0.24, len - 0.74], [0.24, -0.7], [0.02, -0.7]].map(([r, y]) => new THREE.Vector2(r, y)), 12).rotateX(Math.PI / 2);
    mesh(withCrown(tube), MAT.grey, b);
    mesh(withCrown(cyl(0.22, 0.22, 0.08, 10).rotateX(Math.PI / 2).translate(0, 0, len - 0.78)), MAT.black, b);
    const muzzle = new THREE.Object3D(); muzzle.name = 'muzzle'; muzzle.position.set(0, 0, len); b.add(muzzle);
    pitch.add(b);
  }
  yaw.add(pitch); root.add(yaw);
  return root;
}

// ---- quadruple 40 mm Bofors (open pedestal mount): round base ring, conical pedestal, sloped armoured apron with a gap in the middle, cradle, four short guns with flash hiders and a ready-use clip on each side
function bofors40() {
  const root = new THREE.Group(), yaw = new THREE.Group(), pitch = new THREE.Group();
  yaw.name = 'turret'; pitch.name = 'barrels';
  const paint: THREE.BufferGeometry[] = [], darkG: THREE.BufferGeometry[] = [];
  // foundation ring bolted to the deck, pedestal cone
  paint.push(withCrown(cyl(1.05, 1.2, 0.18, 20).translate(0, 0.09, 0)));
  paint.push(withCrown(cyl(0.66, 0.86, 0.78, 18).translate(0, 0.57, 0)));
  paint.push(withCrown(new THREE.TorusGeometry(0.68, 0.06, 6, 20).rotateX(Math.PI / 2).translate(0, 0.96, 0)));
  // sloped apron (the gun shield of the mount): front plate leaning back, side cheeks, open behind
  const so: SheetOpt = { gap: 0.02, thick: 0.05, edge: 0.045, crown: 0.14 };
  const aH = 0.82, aW = 1.12, aD = 0.72;
  const fB: V3 = [aW, 1.02, aD], fB2: V3 = [-aW, 1.02, aD], fT: V3 = [aW * 0.82, 1.02 + aH, aD - 0.34], fT2: V3 = [-aW * 0.82, 1.02 + aH, aD - 0.34];
  paint.push(sheet(MAT.dark, [fB, fB2, fT2, fT], [0, 0.4, 1], so));
  const yT = 1.02 + aH, zTF = aD - 0.34, zTB = zTF - (aD + aD * 0.2);
  for (const s of [-1, 1]) paint.push(sheet(MAT.dark, [[s * aW, 1.02, -aD * 0.2], [s * aW, 1.02, aD], [s * aW * 0.82, yT, zTF], [s * aW * 0.82, yT, zTB]], [s, 0, 0], so));
  // roof plate over the apron, with the range-finder hood on top
  paint.push(sheet(MAT.dark, [fT, fT2, [-aW * 0.82, yT, zTB], [aW * 0.82, yT, zTB]], [0, 1, 0], so));
  paint.push(withCrown(new THREE.BoxGeometry(0.5, 0.16, 0.34).translate(0.34, 1.02 + aH + 0.1, aD - 0.5)));
  // ammunition clips (ready-use racks) hanging either side
  for (const s of [-1, 1]) {
    paint.push(withCrown(new THREE.BoxGeometry(0.22, 0.5, 0.3).translate(s * (aW + 0.1), 1.28, 0.1)));
    paint.push(withCrown(new THREE.BoxGeometry(0.06, 0.1, 0.34).translate(s * (aW + 0.22), 1.56, 0.1)));
  }
  mesh(mergeGeos(paint), MAT.dark, yaw);
  // cradle: the rotating mass behind the apron, visible from the side and rear
  const cradleG: THREE.BufferGeometry[] = [
    withCrown(new THREE.BoxGeometry(1.05, 0.42, 0.62).translate(0, 1.5, 0.12)),
    withCrown(new THREE.BoxGeometry(0.42, 0.36, 0.72).translate(0, 1.32, -0.38)),
  ];
  mesh(mergeGeos(cradleG), MAT.black, yaw);

  pitch.position.set(0, 1.62, aD - 0.12);
  const br = 0.085, len = 2.5;
  const steelG: THREE.BufferGeometry[] = [], jacketG: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Group();
    // four guns in one slightly staggered row, as on the quadruple Bofors
    const bx = (i - 1.5) * 0.36, by = i % 2 ? 0.03 : -0.03;
    b.position.set(bx, by, 0);
    const pts: [number, number][] = [[br * 1.5, 0.0], [br * 1.35, 0.35], [br, 0.55], [br * 0.86, len - 0.55], [br * 1.05, len - 0.52], [br * 1.05, len - 0.36], [br * 0.55, len - 0.36]];
    steelG.push(withCrown(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 12).rotateX(Math.PI / 2).translate(bx, by, 0)));
    // recoil cylinder / water jacket behind each gun
    jacketG.push(withCrown(new THREE.BoxGeometry(0.2, 0.2, 0.5).translate(bx, by, -0.18)));
    const muzzle = new THREE.Object3D(); muzzle.name = 'muzzle'; muzzle.position.set(0, 0, len); b.add(muzzle);
    pitch.add(b);
  }
  mesh(mergeGeos(steelG), MAT.grey, pitch);
  mesh(mergeGeos(jacketG), MAT.dark, pitch);
  yaw.add(pitch); root.add(yaw);
  return root;
}

export function createPartMesh(type: PartType): THREE.Group {
  switch (type) {
    case 'turret_twin_203': return turret(7, 2.4, 2, 6, { drum: 0.46, taperF: 0.13, taperR: 0.2, faceDrop: 0.1, spread: 0.27, br: 0.05, ears: 0.09, sig: 'cruiser', scuttles: 2 });
    case 'turret_triple_380': return turret(8, 3.2, 3, 9, { hw: 0.42, hd: 0.40, taperF: 0.08, taperR: 0.18, faceDrop: 0.38, spread: 0.21, br: 0.055, muzzle: 1, sig: 'bismarck', bag: 0.9 });
    case 'sec_gun_127': return turret(3.6, 1.6, 1, 3, { house: MAT.grey, drum: 0.5, drumH: 0.5, hw: 0.48, hd: 0.46, taperF: 0.2, taperR: 0.22, spread: 0, br: 0.055, sig: 'shield', bag: 0.9 });
    case 'turret_triple_410': return turret(8.4, 3.6, 3, 10.5, { hw: 0.42, hd: 0.42, taperF: 0.05, taperR: 0.06, faceDrop: 0.6, spread: 0.24, br: 0.06, sig: 'yamato', bag: 1.1 });
    case 'turret_twin_356': return turret(7.8, 3, 2, 8.5, { hd: 0.5, taperF: 0.1, taperR: 0.1, roofRise: 0.35, spread: 0.33, br: 0.055, sig: 'kongo', scuttles: 3 });
    case 'turret_triple_155': return turret(6, 2.2, 3, 5, { taperF: 0.05, taperR: 0.12, dome: 0.35, spread: 0.2, br: 0.045, bag: 0.7 });
    case 'turret_twin_100': return turret(3.4, 1.4, 2, 2.8, { drum: 0.5, drumH: 0.35, taperF: 0.06, taperR: 0.1, dome: 0.45, spread: 0.24, br: 0.06, sig: 'type98', bag: 0.6 });
    case 'aa_40mm': return bofors40();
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
