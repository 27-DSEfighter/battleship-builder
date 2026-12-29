import * as THREE from 'three';

export function createOcean(segments: number) {
  const geometry = new THREE.PlaneGeometry(1600, 1600, segments, segments).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: '#1f5c73', flatShading: true, transparent: true, opacity: 0.85,
  }));
  const pos = geometry.attributes.position;
  return {
    mesh,
    update(t: number) {
      for (let i = 0; i < pos.count; i++)
        pos.setY(i, 0.35 * Math.sin(pos.getX(i) * 0.08 + t) * Math.cos(pos.getZ(i) * 0.06 + t * 0.7));
      pos.needsUpdate = true;
    },
  };
}
