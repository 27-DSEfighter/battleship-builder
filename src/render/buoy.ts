import * as THREE from 'three';

// a real navigation buoy for the target range: red float drum, black waterline band, lattice tower, topmarks and a lamp that blooms (53/86)
export function makeBuoy() {
  const g = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: '#8e3324', roughness: .55, metalness: .35 });
  const dark = new THREE.MeshStandardMaterial({ color: '#15181a', roughness: .6, metalness: .4 });
  const steel = new THREE.MeshStandardMaterial({ color: '#5c6468', roughness: .5, metalness: .6 });
  const lampMat = new THREE.MeshStandardMaterial({ color: '#2a1a06', emissive: '#ffc56a', emissiveIntensity: 4.5, roughness: .3 });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.rotation.z = rz; m.castShadow = m.receiveShadow = true; g.add(m); return m;
  };
  // float drum (lathe), half under water at y = 0
  const drum = new THREE.LatheGeometry([[0.01, -2.4], [2.2, -2.0], [3.0, -1.0], [3.1, -0.1], [2.9, 0.7], [1.9, 1.25], [0.8, 1.45], [0.01, 1.5]].map(([r, y]) => new THREE.Vector2(r, y)), 28);
  add(drum, red);
  add(new THREE.CylinderGeometry(3.13, 3.13, 0.55, 28, 1, true), dark, 0, -0.15, 0);
  add(new THREE.TorusGeometry(2.95, 0.1, 6, 28).rotateX(Math.PI / 2), steel, 0, 0.62, 0);
  // deck ring and hatch
  add(new THREE.CylinderGeometry(1.75, 1.9, 0.16, 20), steel, 0, 1.5, 0);
  add(new THREE.CylinderGeometry(0.62, 0.62, 0.22, 14), dark, 0, 1.66, 0);
  // lattice tower: four legs leaning in, two ring braces, platform
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4, r0 = 1.35, r1 = 0.34, h = 7.2;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, h, 6), steel);
    const mx = Math.cos(a) * (r0 + r1) / 2, mz = Math.sin(a) * (r0 + r1) / 2;
    leg.position.set(mx, 1.6 + h / 2, mz);
    leg.rotation.z = Math.cos(a) * Math.atan2(r0 - r1, h) * -1;
    leg.rotation.x = Math.sin(a) * Math.atan2(r0 - r1, h);
    leg.castShadow = true; g.add(leg);
  }
  for (const [y, r] of [[3.6, 1.08], [6.2, 0.68]] as const) add(new THREE.TorusGeometry(r, 0.055, 5, 16).rotateX(Math.PI / 2), steel, 0, y, 0);
  add(new THREE.CylinderGeometry(0.62, 0.62, 0.1, 14), steel, 0, 8.85, 0);
  // lamp and topmarks (two cones, point up)
  add(new THREE.SphereGeometry(0.3, 14, 10), lampMat, 0, 9.35, 0);
  add(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 12), dark, 0, 9.05, 0);
  add(new THREE.ConeGeometry(0.42, 0.75, 12), red, 0, 10.1, 0);
  add(new THREE.ConeGeometry(0.42, 0.75, 12), red, 0, 11.0, 0);
  add(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6), steel, 0, 10.2, 0);
  return g;
}
