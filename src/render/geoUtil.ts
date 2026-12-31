import * as THREE from 'three';

/** plate() writes a `crown` attribute that steel() reads; plain geometries need a zero one to share the shader */
export function withCrown(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  if (!g.attributes.crown) g.setAttribute('crown', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  return g;
}

/** merge several geometries into one non-indexed position+normal+crown geometry (no uv needed: surfaces are tri-planar) */
export function mergeGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let total = 0;
  const parts = list.map((g0) => {
    const g = g0.index ? g0.toNonIndexed() : g0;
    if (!g.attributes.normal) g.computeVertexNormals();
    total += g.attributes.position.count;
    return g;
  });
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), cr = new Float32Array(total * 3);
  let o = 0;
  for (const g of parts) {
    const p = g.attributes.position, n = g.attributes.normal, c = g.attributes.crown;
    pos.set(p.array as Float32Array, o * 3);
    nor.set(n.array as Float32Array, o * 3);
    if (c) cr.set(c.array as Float32Array, o * 3);
    o += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('crown', new THREE.BufferAttribute(cr, 3));
  out.computeBoundingSphere();
  return out;
}

export type V3 = [number, number, number];
export interface SheetOpt { gap?: number; thick?: number; edge?: number; crown?: number; }

/** one folded sheet from plate() (kit/steel.js), geometry only */
// @ts-ignore
import { plate } from '../../kit/steel.js';
export function sheet(mat: THREE.Material, pts: V3[], out: V3, o: SheetOpt = {}): THREE.BufferGeometry {
  const m = plate(pts, mat, { gap: 0.035, thick: 0.075, edge: 0.06, crown: 0.22, out, ...o });
  return m.geometry as THREE.BufferGeometry;
}

/** the six faces of a box as folded sheets with dark joints between them */
export function boxSheets(mat: THREE.Material, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, o: SheetOpt = {}): THREE.BufferGeometry[] {
  return [
    sheet(mat, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], o),
    sheet(mat, [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], o),
    sheet(mat, [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0], o),
    sheet(mat, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], o),
    sheet(mat, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], o),
    sheet(mat, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], o),
  ];
}

/** a closed flat-shaded solid from 8 corners (bottom 4 then top 4, same order) for the dark body behind the sheets */
export function prism(bottom: V3[], top: V3[]): THREE.BufferGeometry {
  const q = (a: V3, b: V3, c: V3, d: V3, out: number[]) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), C = new THREE.Vector3(...c), D = new THREE.Vector3(...d);
    const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A));
    const mid = A.clone().add(B).add(C).add(D).multiplyScalar(0.25);
    const tri = n.dot(new THREE.Vector3(out[0], out[1], out[2])) >= 0 ? [A, B, C, A, C, D] : [A, C, B, A, D, C];
    void mid;
    return tri.flatMap((v) => [v.x, v.y, v.z]);
  };
  const c = [0, 1, 2].map((k) => (bottom[0][k] + bottom[1][k] + bottom[2][k] + bottom[3][k] + top[0][k] + top[1][k] + top[2][k] + top[3][k]) / 8);
  const dir = (a: V3, b: V3, cc: V3, d: V3) => {
    const m = [0, 1, 2].map((k) => (a[k] + b[k] + cc[k] + d[k]) / 4 - c[k]);
    return m;
  };
  const arr: number[] = [
    ...q(bottom[0], bottom[1], bottom[2], bottom[3], dir(bottom[0], bottom[1], bottom[2], bottom[3])),
    ...q(top[0], top[1], top[2], top[3], dir(top[0], top[1], top[2], top[3])),
    ...q(bottom[0], bottom[1], top[1], top[0], dir(bottom[0], bottom[1], top[1], top[0])),
    ...q(bottom[1], bottom[2], top[2], top[1], dir(bottom[1], bottom[2], top[2], top[1])),
    ...q(bottom[2], bottom[3], top[3], top[2], dir(bottom[2], bottom[3], top[3], top[2])),
    ...q(bottom[3], bottom[0], top[0], top[3], dir(bottom[3], bottom[0], top[0], top[3])),
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  g.computeVertexNormals();
  return g;
}
