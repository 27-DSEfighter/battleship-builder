import * as THREE from 'three';

interface P { s: THREE.Sprite; v: THREE.Vector3; life: number; max: number; a: number; b: number; g: number; o: number; }

export function createFx(scene: THREE.Scene, limit: number) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const grad = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, '#fff'); grad.addColorStop(0.5, '#fffa'); grad.addColorStop(1, '#fff0');
  x.fillStyle = grad; x.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(c);
  const pool: P[] = [];
  let next = 0, shake = 0;
  limit = Math.max(limit, 400); // 避免黑煙和尾流搶走水花粒子
  const colGeo = new THREE.CylinderGeometry(0.35, 1, 1, 10, 1, true).translate(0, 0.5, 0);
  let columns: { m: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>; life: number }[] = [];
  function column(p: THREE.Vector3) {
    const m = new THREE.Mesh(colGeo, new THREE.MeshBasicMaterial({ color: '#f4fbff', transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(p.x, 0, p.z);
    scene.add(m);
    columns.push({ m, life: 1.4 });
  }
  const remove = (c: (typeof columns)[number]) => { scene.remove(c.m); c.m.material.dispose(); };

  function emit(pos: THREE.Vector3, color: string, n: number, life: number, a: number, b: number,
    spread: number, up: number, g = 0, o = 0.9, glow = false) {
    for (let i = 0; i < n; i++) {
      let p = pool[next];
      if (!p) {
        p = pool[next] = { s: new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false })), v: new THREE.Vector3(), life: 0, max: 1, a: 1, b: 1, g: 0, o: 1 };
        scene.add(p.s);
      }
      next = (next + 1) % limit;
      p.s.material.color.set(color);
      p.s.material.blending = glow ? THREE.AdditiveBlending : THREE.NormalBlending;
      p.s.position.copy(pos);
      p.v.set((Math.random() - 0.5) * spread, up * (0.5 + Math.random()), (Math.random() - 0.5) * spread);
      Object.assign(p, { life: life * (0.7 + Math.random() * 0.6), a, b, g, o });
      p.max = p.life;
      p.s.visible = true;
    }
  }
  return {
    smoke: (p: THREE.Vector3) => emit(p, '#26282b', 1, 4, 4, 18, 3, 5, 0, 0.55),
    flash(p: THREE.Vector3) { emit(p, '#ffb347', 3, 0.15, 10, 18, 4, 1, 0, 1, true); emit(p, '#8d8780', 4, 1.6, 4, 14, 8, 2, 0, 0.6); },
    splash(p: THREE.Vector3) { column(p); emit(p, '#ffffff', 22, 1.8, 6, 14, 10, 30, 30, 1); emit(p, '#e4f3f8', 10, 2.8, 10, 28, 20, 1, 0, 0.8); },
    sparks(p: THREE.Vector3) { emit(p, '#ffcf5a', 18, 0.8, 2.5, 0.5, 40, 16, 35, 1, true); emit(p, '#ff6a1f', 3, 0.4, 8, 20, 4, 2, 0, 1, true); emit(p, '#333', 4, 2, 5, 14, 6, 4, 0, 0.6); },
    wake: (p: THREE.Vector3) => emit(p, '#e6f3f6', 1, 3, 5, 16, 1, 0, 0, 0.5),
    shake(m: number) { shake = Math.min(2.5, shake + m); },
    update(dt: number) {
      shake *= Math.exp(-6 * dt);
      columns = columns.filter((c) => {
        c.life -= dt;
        if (c.life <= 0) { remove(c); return false; }
        const k = 1 - c.life / 1.4;
        c.m.scale.set(3 + k * 3, 1 + 26 * Math.sin(Math.PI * k), 3 + k * 3);
        c.m.material.opacity = 0.9 * (1 - k * k);
        return true;
      });
      for (const p of pool) {
        if (p.life <= 0) continue;
        p.life -= dt;
        p.v.y -= p.g * dt;
        p.s.position.addScaledVector(p.v, dt);
        const k = 1 - Math.max(0, p.life) / p.max;
        p.s.scale.setScalar(p.a + (p.b - p.a) * k);
        p.s.material.opacity = p.o * (1 - k);
        p.s.visible = p.life > 0;
      }
    },
    clear() { columns.forEach(remove); columns = []; pool.forEach((p) => { p.life = 0; p.s.visible = false; }); },
    offset: () => new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake),
  };
}
export type Fx = ReturnType<typeof createFx>;
