import * as THREE from 'three';

/** 程序化可平鋪的波紋法線貼圖 */
function ripples(n = 256) {
  const data = new Uint8Array(n * n * 4);
  const waves = [[3, 1, 1], [-2, 5, 0.6], [7, -4, 0.35], [11, 9, 0.2], [-17, 6, 0.12]];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let dx = 0, dy = 0;
      for (const [a, b, amp] of waves) {
        const c = Math.cos((2 * Math.PI * (a * x + b * y)) / n) * amp / Math.hypot(a, b);
        dx += a * c; dy += b * c;
      }
      const v = new THREE.Vector3(-dx * 0.35, -dy * 0.35, 1).normalize();
      data.set([(v.x + 1) * 127.5, (v.y + 1) * 127.5, (v.z + 1) * 127.5, 255], (y * n + x) * 4);
    }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export function createOcean(segments: number) {
  const SIZE = 4000, REPEAT = 60;
  const geometry = new THREE.PlaneGeometry(SIZE, SIZE, segments, segments).rotateX(-Math.PI / 2);
  const normalMap = ripples();
  normalMap.repeat.set(REPEAT, REPEAT);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: '#14566e', roughness: 0.7, metalness: 0.05, envMapIntensity: 0.3, normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45), transparent: true, opacity: 0.96,
  }));
  const pos = geometry.attributes.position;
  return {
    mesh,
    update(t: number, ox = 0, oz = 0) {
      mesh.position.set(ox, 0, oz);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + ox, z = pos.getZ(i) + oz;
        pos.setY(i, 0.5 * Math.sin(x * 0.05 + t) + 0.35 * Math.sin(z * 0.037 + t * 0.8) + 0.2 * Math.sin((x + z) * 0.11 + t * 1.7));
      }
      pos.needsUpdate = true;
      geometry.computeVertexNormals();
      normalMap.offset.set((ox / SIZE) * REPEAT + t * 0.015, (-oz / SIZE) * REPEAT + t * 0.01);
    },
  };
}
