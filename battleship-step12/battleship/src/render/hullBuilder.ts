import * as THREE from 'three';
import { deckCells, halfBeamAt } from '../core/hullMath';
import { CELL_SIZE, type HullParams } from '../core/types';

const solid = (color: string) => new THREE.MeshStandardMaterial({ color, flatShading: true, side: THREE.DoubleSide, metalness: 0.3, roughness: 0.55 });
const hullMat = solid('#67757f'), bottomMat = solid('#8e352d'), bandMat = solid('#20272c'), deckMat = solid('#a8865f');
const gridMat = new THREE.LineBasicMaterial({ color: '#3b2f22' });

type V = [number, number, number];
const geo = (tris: V[]) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.computeVertexNormals();
  return g;
};

/** 局部座標：龍骨 y=0、甲板 y=H；吃水線以下為紅色艦底 */
export function buildHull(hull: HullParams, draft: number): THREE.Group {
  const N = 48, L = hull.length, H = hull.height;
  const bilge = H * 0.35;
  const levels = [...new Set([0, bilge, draft, draft + 0.6, H].map((y) => Math.min(H, y)))].sort((a, b) => a - b);
  const widthAt = (y: number) => (y < bilge ? (0.9 * y) / bilge : 0.9 + (0.1 * (y - bilge)) / (H - bilge));
  const z = (i: number) => -L / 2 + (L * i) / N;
  const point = (i: number, y: number, side: number): V =>
    [side * halfBeamAt(hull, Math.min(z(i), L / 2)) * widthAt(y), y, z(i)];

  const bottom: V[] = [], band: V[] = [], upper: V[] = [], deck: V[] = [];
  for (let j = 0; j < levels.length - 1; j++) {
    const y0 = levels[j], y1 = levels[j + 1], mid = (y0 + y1) / 2;
    const out = mid < draft ? bottom : mid < draft + 0.6 ? band : upper;
    for (const side of [-1, 1])
      for (let i = 0; i < N; i++) {
        const a = point(i, y0, side), b = point(i + 1, y0, side), c = point(i + 1, y1, side), d = point(i, y1, side);
        out.push(a, b, c, a, c, d);
      }
    // 艉封板
    const a = point(0, y0, -1), b = point(0, y0, 1), c = point(0, y1, 1), d = point(0, y1, -1);
    out.push(a, b, c, a, c, d);
  }
  for (let i = 0; i < N; i++)
    deck.push(point(i, H, -1), point(i + 1, H, -1), point(i + 1, H, 1), point(i, H, -1), point(i + 1, H, 1), point(i, H, 1));

  const lines: V[] = [];
  const h = CELL_SIZE / 2;
  for (const c of deckCells(hull)) {
    const x = c.gx * CELL_SIZE, cz = c.gz * CELL_SIZE, y = H + 0.05;
    const p: V[] = [[x - h, y, cz - h], [x + h, y, cz - h], [x + h, y, cz + h], [x - h, y, cz + h]];
    p.forEach((v, i) => lines.push(v, p[(i + 1) % 4]));
  }

  const g = new THREE.Group();
  for (const [tris, material] of [[bottom, bottomMat], [band, bandMat], [upper, hullMat], [deck, deckMat]] as const) {
    const mesh = new THREE.Mesh(geo(tris), material);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
  }
  g.add(new THREE.LineSegments(geo(lines), gridMat));
  return g;
}
