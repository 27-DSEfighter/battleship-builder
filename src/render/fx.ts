import * as THREE from 'three';

interface P { s: THREE.Sprite; v: THREE.Vector3; life: number; max: number; a: number; b: number; g: number; o: number; }

/** soft noise puff drawn in code: lumpy cloud shape, luminance in rgb and coverage in alpha */
function puffTexture(n = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d')!, img = x.createImageData(n, n);
  const h = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const nz = (px: number, py: number) => { const i = Math.floor(px), j = Math.floor(py), fx = px - i, fy = py - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (h(i, j) * (1 - sx) + h(i + 1, j) * sx) * (1 - sy) + (h(i, j + 1) * (1 - sx) + h(i + 1, j + 1) * sx) * sy; };
  for (let y = 0; y < n; y++) for (let xx = 0; xx < n; xx++) {
    const u = (xx / n) * 2 - 1, v = (y / n) * 2 - 1, r = Math.hypot(u, v);
    let f = 0, amp = 0.55, fr = 2.6;
    for (let o = 0; o < 5; o++) { f += nz(u * fr + 11.3 + o * 7.1, v * fr + 3.7 + o * 3.3) * amp; amp *= 0.52; fr *= 2.05; }
    const edge = 1 - Math.min(1, r);
    const shape = Math.max(0, Math.min(1, (edge * 1.55 + (f - 0.5) * 1.15 - 0.12) * 2.0));
    const a = shape * shape * (3 - 2 * shape);
    const lum = 0.62 + 0.38 * Math.min(1, f * 1.15);
    const k = (y * n + xx) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = Math.round(lum * 255);
    img.data[k + 3] = Math.round(a * 255);
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
  return t;
}

/** instanced billboards for smoke and foam: each one is a noise puff, lit from the sun side, that grows, drifts and fades */
class Puffs {
  n: number; i = 0; p: Float32Array; v: Float32Array; d: Float32Array; c: Float32Array; g: Float32Array; o: THREE.Mesh;
  constructor(scene: THREE.Scene, max: number, sun: any) {
    this.n = max;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.d = new Float32Array(max * 4); this.c = new Float32Array(max * 3); this.g = new Float32Array(max);
    const geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1) as unknown as THREE.InstancedBufferGeometry);
    geo.instanceCount = max;
    for (const [k, a, s] of [['iP', this.p, 3], ['iV', this.v, 3], ['iD', this.d, 4], ['iC', this.c, 3], ['iG', this.g, 1]] as const)
      geo.setAttribute(k, new THREE.InstancedBufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage));
    const sunDir = sun ? (sun.dir || new THREE.Vector3(0.5, 0.2, 0.8)).clone().normalize() : new THREE.Vector3(0.5, 0.2, 0.8).normalize();
    const sunCol = sun ? new THREE.Color().copy(sun.color).multiplyScalar(sun.intensity * 0.42) : new THREE.Color(0.5, 0.5, 0.5);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { tP: { value: puffTexture(256) }, uS: { value: sunDir }, uC: { value: sunCol }, uAmb: { value: new THREE.Color(0.20, 0.24, 0.30) } },
      vertexShader: `attribute vec3 iP, iV, iC; attribute vec4 iD; attribute float iG; varying vec2 vU; varying vec4 vD; varying vec3 vC, vN, vW;
        void main(){
          float age = 1. - iD.x, s = mix(iD.z, iD.w, pow(age, 0.75));
          vec3 e = normalize(cameraPosition - iP), r = normalize(cross(vec3(0., 1., 0.), e)), u = cross(e, r);
          float a = iD.y * 6.2832 + age * (iD.y - .5) * 1.6, ca = cos(a), sa = sin(a);
          vec2 q = vec2(position.x * ca - position.y * sa, position.x * sa + position.y * ca);
          vW = iP + (r * q.x + u * q.y) * s; vU = position.xy + .5; vD = iD; vC = iC;
          vec2 qq = position.xy * 2.; vN = normalize(r * qq.x + u * qq.y + e * sqrt(max(0., 1. - dot(qq, qq))));
          gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.);
          if (iD.x <= 0.) gl_Position = vec4(9., 9., 9., 1.);
        }`,
      fragmentShader: `uniform sampler2D tP; uniform vec3 uS, uC, uAmb; varying vec2 vU; varying vec4 vD; varying vec3 vC, vN, vW;
        void main(){
          vec4 t = texture2D(tP, vU); float age = 1. - vD.x;
          float a = t.a * smoothstep(0., .10, age) * pow(vD.x, 1.7) * .5;
          if (a < .004) discard;
          float l = max(dot(normalize(vN), uS), 0.);
          float back = pow(max(dot(normalize(vW - cameraPosition), uS), 0.), 4.) * .6;
          vec3 col = vC * (uAmb + uC * (l * .9 + back + .12)) * (.72 + .4 * t.r);
          gl_FragColor = vec4(col, a);
        }`,
    });
    this.o = new THREE.Mesh(geo, m);
    this.o.frustumCulled = false; this.o.renderOrder = 6;
    scene.add(this.o);
  }
  emit(at: THREE.Vector3, vel: THREE.Vector3, life: number, s0: number, s1: number, col: [number, number, number], grav: number) {
    const i = this.i = (this.i + 1) % this.n;
    this.p.set([at.x, at.y, at.z], i * 3); this.v.set([vel.x, vel.y, vel.z], i * 3);
    this.d.set([1, Math.random(), s0, s1], i * 4); this.c.set(col, i * 3); this.g[i] = grav; this.life[i] = life;
  }
  update(dt: number, wind: THREE.Vector3) {
    const { p, v, d, g } = this;
    for (let i = 0; i < this.n; i++) if (d[i * 4] > 0) {
      d[i * 4] = Math.max(0, d[i * 4] - dt / Math.max(0.2, this.life[i] || 1));
      v[i * 3] += (wind.x - v[i * 3]) * dt * 0.35; v[i * 3 + 2] += (wind.z - v[i * 3 + 2]) * dt * 0.35;
      v[i * 3 + 1] += (-g[i] - v[i * 3 + 1] * 0.5) * dt;
      p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
      if (p[i * 3 + 1] < 0.05) { p[i * 3 + 1] = 0.05; v[i * 3 + 1] = Math.abs(v[i * 3 + 1]) * 0.2; }
    }
    for (const a of ['iP', 'iV', 'iD', 'iC', 'iG']) (this.o.geometry.attributes[a] as THREE.BufferAttribute).needsUpdate = true;
  }
  life: number[] = [];
}

export function createFx(scene: THREE.Scene, limit: number, sun?: any) {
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
    const m = new THREE.Mesh(colGeo, new THREE.MeshBasicMaterial({ color: '#dfe9ee', transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.8 }));
    m.position.set(p.x, 0, p.z);
    scene.add(m);
    columns.push({ m, life: 1.4 });
  }
  const remove = (c: (typeof columns)[number]) => { scene.remove(c.m); c.m.material.dispose(); };

  const puffs = new Puffs(scene, 420, sun);
  const wind = new THREE.Vector3(2.4, 0, 0.2);
  let spray: { emit(at: THREE.Vector3, vel: { x: number; y: number; z: number }, amount?: number): void } | null = null;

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
  const tmp = new THREE.Vector3();
  const foam: [number, number, number] = [0.80, 0.86, 0.88], smokeC: [number, number, number] = [0.20, 0.20, 0.21];
  return {
    attachSpray(s: typeof spray) { spray = s; },
    /** funnel smoke: one puff per call; vel = the ship's velocity so the plume is left behind */
    smoke: (p: THREE.Vector3, vel?: THREE.Vector3) => {
      tmp.set((Math.random() - 0.5) * 0.8 + (vel ? vel.x * 0.2 : 0) + 0.6, 4.6 + Math.random() * 2.0, (Math.random() - 0.5) * 0.8 + (vel ? vel.z * 0.2 : 0));
      puffs.emit(p, tmp, 5.5 + Math.random() * 2.2, 1.5 + Math.random(), 11 + Math.random() * 6, smokeC, -0.5);
    },
    flash(p: THREE.Vector3) {
      emit(p, '#ffc066', 6, 0.16, 14, 30, 6, 1.5, 0, 1, true); emit(p, '#ffe2b0', 3, 0.12, 6, 12, 3, 1, 0, 1, true); emit(p, '#8d8780', 4, 1.6, 4, 14, 8, 2, 0, 0.6);
      for (let i = 0; i < 5; i++) puffs.emit(p, tmp.set((Math.random() - 0.5) * 6, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 6), 2.2 + Math.random() * 1.5, 1.2, 7 + Math.random() * 4, [0.42, 0.40, 0.38], -0.3);
    },
    splash(p: THREE.Vector3) {
      column(p);
      for (let i = 0; i < 16; i++) puffs.emit(tmp.set(p.x + (Math.random() - 0.5) * 4, 0.5, p.z + (Math.random() - 0.5) * 4), tmp.clone().set((Math.random() - 0.5) * 5, 9 + Math.random() * 13, (Math.random() - 0.5) * 5), 1.5 + Math.random() * 1.4, 1.6, 9 + Math.random() * 8, foam, 9.5);
      if (spray) for (let i = 0; i < 6; i++) spray.emit(tmp.set(p.x + (Math.random() - 0.5) * 3, 0.3, p.z + (Math.random() - 0.5) * 3), { x: (Math.random() - 0.5) * 6, y: 10 + Math.random() * 8, z: (Math.random() - 0.5) * 6 }, 0.6);
      emit(p, '#ffffff', 22, 1.8, 6, 14, 10, 30, 30, 0.8);
    },
    sparks(p: THREE.Vector3) { emit(p, '#ffcf5a', 18, 0.8, 2.5, 0.5, 40, 16, 35, 1, true); emit(p, '#ff6a1f', 3, 0.4, 8, 20, 4, 2, 0, 1, true); emit(p, '#333', 4, 2, 5, 14, 6, 4, 0, 0.6); },
    /** foam line (torpedo wake, prop wash): thin white puffs on the water */
    wake: (p: THREE.Vector3) => {
      if (spray) spray.emit(p, { x: (Math.random() - 0.5) * 1.2, y: 0.6 + Math.random(), z: (Math.random() - 0.5) * 1.2 }, 0.5);
      if (Math.random() < 0.6) puffs.emit(tmp.set(p.x, 0.25, p.z), tmp.clone().set((Math.random() - 0.5) * 1.2, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 1.2), 2.6 + Math.random() * 1.5, 1.2, 5 + Math.random() * 3, foam, -0.2);
    },
    shake(m: number) { shake = Math.min(2.5, shake + m); },
    update(dt: number) {
      shake *= Math.exp(-6 * dt);
      columns = columns.filter((c) => {
        c.life -= dt;
        if (c.life <= 0) { remove(c); return false; }
        const k = 1 - c.life / 1.4;
        c.m.scale.set(3 + k * 3, 1 + 26 * Math.sin(Math.PI * k), 3 + k * 3);
        c.m.material.opacity = 0.8 * (1 - k * k);
        return true;
      });
      puffs.update(dt, wind);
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
    clear() { columns.forEach(remove); columns = []; pool.forEach((p) => { p.life = 0; p.s.visible = false; }); puffs.d.fill(0); },
    offset: () => new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake),
  };
}
export type Fx = ReturnType<typeof createFx>;
