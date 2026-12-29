import * as THREE from 'three';
import { deckCells, halfBeamAt } from '../core/hullMath';
import { CELL_SIZE, type HullParams } from '../core/types';

const hullMat = new THREE.MeshStandardMaterial({ color: '#67757f', flatShading: true, side: THREE.DoubleSide });
const deckMat = new THREE.MeshStandardMaterial({ color: '#a8865f', side: THREE.DoubleSide });
const gridMat = new THREE.LineBasicMaterial({ color: '#3b2f22' });

type V = [number, number, number];
const geo = (tris: V[]) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.computeVertexNormals();
  return g;
};

/** 局部座標：龍骨 y=0、甲板 y=H */
export function buildHull(hull: HullParams): THREE.Group {
  const N = 48, L = hull.length, H = hull.height;
  const ring = (i: number): V[] => {
    const z = -L / 2 + (L * i) / N;
    const b = halfBeamAt(hull, Math.min(z, L / 2));
    return [[-b, H, z], [-b * 0.9, H * 0.35, z], [0, 0, z], [b * 0.9, H * 0.35, z], [b, H, z]];
  };
  const side: V[] = [], deck: V[] = [];
  for (let i = 0; i < N; i++) {
    const a = ring(i), c = ring(i + 1);
    for (let j = 0; j < 4; j++) side.push(a[j], c[j], c[j + 1], a[j], c[j + 1], a[j + 1]);
    deck.push(a[0], c[0], c[4], a[0], c[4], a[4]);
  }
  const s = ring(0); // 艉封板
  for (let j = 1; j < 4; j++) side.push(s[0], s[j], s[j + 1]);

  const lines: V[] = [];
  const h = CELL_SIZE / 2;
  for (const c of deckCells(hull)) {
    const x = c.gx * CELL_SIZE, z = c.gz * CELL_SIZE, y = H + 0.05;
    const p: V[] = [[x - h, y, z - h], [x + h, y, z - h], [x + h, y, z + h], [x - h, y, z + h]];
    p.forEach((v, i) => lines.push(v, p[(i + 1) % 4]));
  }

  const g = new THREE.Group();
  const shell = new THREE.Mesh(geo(side), hullMat);
  const top = new THREE.Mesh(geo(deck), deckMat);
  shell.castShadow = top.receiveShadow = true;
  g.add(shell, top, new THREE.LineSegments(geo(lines), gridMat));
  return g;
}
