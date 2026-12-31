import * as THREE from 'three';

const shared = <T extends THREE.BufferGeometry>(g: T) => { g.userData.shared = true; return g; };
const profile = [[0, -1.5], [0.32, -1.5], [0.38, -1.3], [0.38, 0.4], [0.3, 1], [0.16, 1.42], [0, 1.65]];
const body = shared(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 14).rotateX(Math.PI / 2));
const band = shared(new THREE.CylinderGeometry(0.4, 0.4, 0.25, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.9));
const trail = shared(new THREE.ConeGeometry(0.28, 9, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -6));
const steel = new THREE.MeshStandardMaterial({ color: '#4a4f55', metalness: 0.8, roughness: 0.35, emissive: '#1a0d05' });
const brass = new THREE.MeshStandardMaterial({ color: '#c79a45', metalness: 0.9, roughness: 0.3 });
const glow = new THREE.MeshBasicMaterial({ color: '#ffb060', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });

/** 彈頭朝 +Z；用 lookAt(下一個位置) 對準飛行方向 */
export function createShell(): THREE.Mesh {
  const m = new THREE.Mesh(body, steel);
  m.add(new THREE.Mesh(band, brass), new THREE.Mesh(trail, glow));
  return m;
}
