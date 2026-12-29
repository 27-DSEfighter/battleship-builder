import * as THREE from 'three';
import { BINS, binYaw } from '../core/firingArc';

export function createArcMesh(arc: boolean[], radius = 26) {
  const pts: number[] = [];
  const half = Math.PI / BINS;
  arc.forEach((clear, i) => {
    if (!clear) return;
    pts.push(0, 0, 0);
    for (const a of [binYaw(i) - half, binYaw(i) + half]) pts.push(Math.sin(a) * radius, 0, Math.cos(a) * radius);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({
    color: '#35d07f', transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false,
  }));
}
