import * as THREE from 'three';
import type { PartType } from '../core/types';

const mat = (color: string) => new THREE.MeshStandardMaterial({ color, flatShading: true, metalness: 0.45, roughness: 0.5 });
const steel = mat('#8d9ba3'), dark = mat('#3d464d'), red = mat('#a4473a');

function add(parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (r0: number, r1: number, h: number, n = 8) => new THREE.CylinderGeometry(r0, r1, h, n);

/** 子物件命名：turret（偏航）→ barrels（俯仰），供射擊模式取用 */
function turret(size: number, h: number, barrels: number, len: number) {
  const root = new THREE.Group(), yaw = new THREE.Group(), pitch = new THREE.Group();
  yaw.name = 'turret';
  pitch.name = 'barrels';
  add(root, cyl(size * 0.45, size * 0.48, 0.8, 10), dark, 0, 0.4, 0);
  add(yaw, box(size * 0.8, h, size * 0.85), steel, 0, 0.8 + h / 2, 0);
  pitch.position.set(0, 0.8 + h * 0.55, size * 0.4);
  for (let i = 0; i < barrels; i++) {
    const x = (i - (barrels - 1) / 2) * size * 0.22;
    add(pitch, cyl(size * 0.035, size * 0.045, len), dark, x, 0, len / 2).rotation.x = Math.PI / 2;
  }
  yaw.add(pitch);
  root.add(yaw);
  return root;
}

export function createPartMesh(type: PartType): THREE.Group {
  const g = new THREE.Group();
  switch (type) {
    case 'turret_twin_203': return turret(7, 2.4, 2, 6);
    case 'turret_triple_380': return turret(8, 3.2, 3, 9);
    case 'sec_gun_127': return turret(3.6, 1.6, 1, 3);
    case 'turret_triple_410': return turret(8.4, 3.6, 3, 10.5);
    case 'turret_twin_356': return turret(7.8, 3, 2, 8.5);
    case 'turret_triple_155': return turret(6, 2.2, 3, 5);
    case 'turret_twin_100': return turret(3.4, 1.4, 2, 2.8);
    case 'aa_40mm': return turret(3, 0.7, 4, 2);
    case 'torpedo_quad': return turret(4, 0.5, 4, 7);
    case 'bridge_armored':
      add(g, box(7.6, 6, 11.5), dark, 0, 3, 0);
      add(g, cyl(2.6, 3, 5, 8), steel, 0, 8.5, 2);
      add(g, box(6, 0.7, 2.5), steel, 0, 10, 2);
      add(g, cyl(0.25, 0.35, 7), dark, 0, 14, 2);
      break;
    case 'turbine_high':
      add(g, box(7.6, 2, 11.5), steel, 0, 1, 0);
      for (const z of [-2.6, 2.6]) { add(g, cyl(1.8, 2.3, 10, 12), steel, 0, 7, z); add(g, cyl(2, 2, 1.2, 12), dark, 0, 12.4, z); }
      break;
    case 'funnel_small':
      add(g, cyl(1.4, 1.7, 8, 10), steel, 0, 4, 0);
      add(g, cyl(1.6, 1.6, 1, 10), dark, 0, 8.4, 0);
      break;
    case 'radar_mast':
      add(g, cyl(0.25, 0.5, 13), dark, 0, 6.5, 0);
      add(g, box(3.6, 2, 0.3), steel, 0, 13, 0);
      break;
    case 'barbette_tall':
      add(g, cyl(3.6, 4, 3.5, 10), steel, 0, 1.75, 0);
      break;
    case 'bridge_std':
      add(g, box(7, 6, 11), steel, 0, 3, 0);
      add(g, box(5, 4, 4), steel, 0, 8, 2);
      add(g, box(5.2, 0.8, 4.2), dark, 0, 8.5, 2);
      add(g, cyl(0.2, 0.3, 6), dark, 0, 13, 2);
      break;
    case 'funnel_boiler':
      add(g, box(7, 2, 11), steel, 0, 1, 0);
      add(g, cyl(2.2, 2.6, 9, 10), red, 0, 6.5, 0);
      add(g, cyl(2.4, 2.4, 1.2, 10), dark, 0, 11.4, 0);
      break;
  }
  return g;
}
