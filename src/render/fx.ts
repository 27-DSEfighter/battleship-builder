import * as THREE from 'three';
import { waveHeightAt } from './sea';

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

/** instanced billboards for smoke and foam: each one is a noise puff, lit from the sun side, that grows, rolls, drifts and fades */
class Puffs {
  n: number; i = 0; p: Float32Array; v: Float32Array; d: Float32Array; c: Float32Array; g: Float32Array; o: THREE.Mesh; u: Record<string, THREE.IUniform>;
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
          // 翻滾：每一團煙沿自身法線持續轉動，轉速與方向由 iD.y 決定（iD.y<.5 反轉）
          float a = iD.y * 6.2832 + age * (iD.y < .5 ? -1. : 1.) * (2.0 + abs(iD.y - .5) * 4.0) * (0.7 + abs(iG) * .6);
          float ca = cos(a), sa = sin(a);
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
    this.u = m.uniforms;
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

// 各物件池上限（粒子永遠不超過這些數量）
const MAX_COL = 10, MAX_RING = 44, MAX_FIRE = 16, MAX_DEB = 28;
const FLAMES = ['#ff8a1e', '#ffa030', '#ff6410', '#ffc45a'];
const FIRE_SMOKE: [number, number, number][] = [[0.075, 0.075, 0.08], [0.11, 0.10, 0.095], [0.16, 0.14, 0.12]];

export function createFx(scene: THREE.Scene, limit: number, sun?: any, opt: { puffs?: number } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const grad = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, '#fff'); grad.addColorStop(0.5, '#fffa'); grad.addColorStop(1, '#fff0');
  x.fillStyle = grad; x.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(c);
  const pool: P[] = [];
  let next = 0, shake = 0, lit = 1; // lit = daylight on effects that carry their own colour (weather)
  const windBase = new THREE.Vector3(2.4, 0, 0.2), wind = windBase.clone();
  limit = Math.max(80, limit); // 品質設定決定精靈池大小（低階機上限下調）
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3();

  // ── 水柱（落彈）物件池 ──
  const colGeo = new THREE.CylinderGeometry(0.35, 1, 1, 10, 1, true).translate(0, 0.5, 0);
  type Col = { m: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>; on: boolean; life: number; max: number; k: number };
  const columns: Col[] = [];
  for (let i = 0; i < MAX_COL; i++) {
    const m = new THREE.Mesh(colGeo, new THREE.MeshBasicMaterial({ color: '#dfe9ee', transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.8 }));
    m.visible = false; m.renderOrder = 3; scene.add(m);
    columns.push({ m, on: false, life: 0, max: 1.4, k: 1 });
  }
  function column(p: THREE.Vector3, k: number, y: number) {
    let c0 = columns.find((q) => !q.on);
    if (!c0) c0 = columns.reduce((a, b) => (a.life < b.life ? a : b)); // 滿了就搶最舊的，數量永遠不超過上限
    c0.on = true; c0.life = c0.max = 1.4; c0.k = k;
    c0.m.material.color.set('#dfe9ee').multiplyScalar(lit);
    c0.m.material.opacity = 0.8;
    c0.m.position.set(p.x, y, p.z);
    c0.m.scale.set(k, 0.01, k);
    c0.m.visible = true;
  }

  // ── 泡沫圈／海面震波環 物件池（同一圈帶噪聲的白色泡沫，從內半徑擴散到外半徑後淡出）──
  const ringGeo = (() => {
    const seg = 48, rIn = 0.55, rOut = 1, pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, c0 = Math.cos(a), s0 = Math.sin(a);
      pos.push(c0 * rIn, 0, s0 * rIn, c0 * rOut, 0, s0 * rOut);
      uv.push(i / seg, 0, i / seg, 1);
    }
    for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  })();
  const ringMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uO: { value: 0.9 }, uT: { value: 0 }, uLit: { value: 1 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform float uO, uT, uLit; varying vec2 vUv;
      float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
      void main(){
        float f = n(vec2(vUv.x * 46.0, vUv.y * 3.0 + uT)) * .6 + n(vec2(vUv.x * 110.0 + 3., vUv.y * 6.0)) * .4;
        float band = smoothstep(0.0, .22, vUv.y) * smoothstep(1.0, .55, vUv.y);
        float a = band * (0.35 + 0.65 * f) * uO;
        if (a < .004) discard;
        gl_FragColor = vec4(vec3(.86, .90, .92) * uLit * (0.82 + 0.2 * f), a * 0.55);
      }`,
  });
  type Ring = { m: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; on: boolean; life: number; max: number; r0: number; r1: number; alpha: number };
  const rings: Ring[] = [];
  for (let i = 0; i < MAX_RING; i++) {
    const m = new THREE.Mesh(ringGeo, ringMat.clone());
    m.visible = false; m.renderOrder = 3; scene.add(m);
    rings.push({ m, on: false, life: 0, max: 1, r0: 1, r1: 2, alpha: 1 });
  }
  function ring(p: THREE.Vector3, y: number, r0: number, r1: number, life: number, alpha: number) {
    let g = rings.find((q) => !q.on);
    if (!g) g = rings.reduce((a, b) => (a.life < b.life ? a : b));
    Object.assign(g, { on: true, life, max: life, r0, r1, alpha });
    g.m.position.set(p.x, y, p.z);
    g.m.scale.setScalar(r0);
    g.m.material.uniforms.uO.value = alpha;
    g.m.material.uniforms.uLit.value = lit;
    g.m.visible = true;
  }

  const puffs = new Puffs(scene, Math.max(120, Math.min(460, opt.puffs ?? limit * 2)), sun);
  let spray: { emit(at: THREE.Vector3, vel: { x: number; y: number; z: number }, amount?: number): void } | null = null;

  /** 取得下一個可用精靈；池滿時回傳 null（不超過上限） */
  function grab(): P | null {
    let p = pool[next];
    if (!p) {
      if (pool.length >= limit) return null;
      p = pool[next] = { s: new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false })), v: new THREE.Vector3(), life: 0, max: 1, a: 1, b: 1, g: 0, o: 1 };
      scene.add(p.s);
    }
    next = (next + 1) % limit;
    return p;
  }
  function emit(pos: THREE.Vector3, color: string, n: number, life: number, a: number, b: number,
    spread: number, up: number, g = 0, o = 0.9, glow = false) {
    for (let i = 0; i < n; i++) {
      const p = grab();
      if (!p) return;
      p.s.material.color.set(color);
      if (!glow) p.s.material.color.multiplyScalar(lit);
      p.s.material.blending = glow ? THREE.AdditiveBlending : THREE.NormalBlending;
      p.s.position.copy(pos);
      p.v.set((Math.random() - 0.5) * spread, up * (0.5 + Math.random()), (Math.random() - 0.5) * spread);
      Object.assign(p, { life: life * (0.7 + Math.random() * 0.6), a, b, g, o });
      p.max = p.life;
      p.s.scale.setScalar(a);
      p.s.material.opacity = o;
      p.s.visible = true;
    }
  }
  /** 同 emit，但速度指定（沿砲管噴的焰舌、焰心） */
  function emitV(pos: THREE.Vector3, color: string, vel: THREE.Vector3, life: number, a: number, b: number, o = 1, glow = true, grav = 0) {
    const p = grab();
    if (!p) return;
    p.s.material.color.set(color);
    if (!glow) p.s.material.color.multiplyScalar(lit);
    p.s.material.blending = glow ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.s.position.copy(pos); p.v.copy(vel);
    Object.assign(p, { life: life * (0.8 + Math.random() * 0.4), a, b, g: grav, o });
    p.max = p.life;
    p.s.scale.setScalar(a);
    p.s.material.opacity = o;
    p.s.visible = true;
  }

  // ── 起火點：跟著艦體移動，持續噴火焰與濃黑煙 ──
  type Fire = { on: boolean; obj: THREE.Object3D | null; local: THREE.Vector3; at: THREE.Vector3; life: number; max: number; acc: number; acc2: number; sm: number; size: number };
  const fires: Fire[] = [];
  for (let i = 0; i < MAX_FIRE; i++) fires.push({ on: false, obj: null, local: new THREE.Vector3(), at: new THREE.Vector3(), life: 0, max: 1, acc: 0, acc2: 0, sm: 0, size: 1 });
  function fire(p: THREE.Vector3, obj?: THREE.Object3D | null, dur = 11, size = 1) {
    const same = fires.filter((f) => f.on && obj && f.obj === obj);
    let f: Fire | undefined;
    if (same.length >= 3) f = same.reduce((a, b) => (a.life < b.life ? a : b)); // 同一艘船最多三團火：刷新最舊的
    else f = fires.find((q) => !q.on);
    if (!f) f = fires.reduce((a, b) => (a.life < b.life ? a : b));
    f.on = true; f.obj = obj ?? null; f.size = size; f.acc = 0; f.acc2 = 0; f.sm = Math.random() * 0.12;
    f.life = f.max = dur * (0.8 + Math.random() * 0.4);
    if (obj) { obj.updateWorldMatrix(true, false); f.local.copy(p); obj.worldToLocal(f.local); } else f.at.copy(p);
  }

  // ── 殘骸（木板／木桶）物件池：下沉時從艦體周圍浮出，隨浪起伏、順風漂走 ──
  const woodMat = new THREE.MeshStandardMaterial({ color: '#6d5c46', roughness: 0.9 });
  const woodDark = new THREE.MeshStandardMaterial({ color: '#55483a', roughness: 0.9 });
  const plankGeo = new THREE.BoxGeometry(1, 1, 1);
  const barrelGeo = new THREE.CylinderGeometry(0.34, 0.34, 1.05, 8);
  type Deb = { m: THREE.Mesh; on: boolean; life: number; max: number; vx: number; vz: number; spinY: number; phase: number };
  const debris: Deb[] = [];
  for (let i = 0; i < MAX_DEB; i++) {
    const barrel = i % 4 === 0;
    const m = new THREE.Mesh(barrel ? barrelGeo : plankGeo, barrel ? woodDark : woodMat);
    m.visible = false; scene.add(m);
    debris.push({ m, on: false, life: 0, max: 1, vx: 0, vz: 0, spinY: 0, phase: 0 });
  }
  function spawnDebris(x: number, z: number, vx: number, vz: number) {
    const d = debris.find((q) => !q.on);
    if (!d) return; // 池滿就不生
    if (d.m.geometry === barrelGeo) d.m.scale.set(1, 0.9 + Math.random() * 0.2, 1);
    else d.m.scale.set(0.4 + Math.random() * 0.3, 0.28 + Math.random() * 0.12, 2.8 + Math.random() * 3.2);
    d.on = true; d.life = d.max = 20 + Math.random() * 10;
    d.vx = vx + (Math.random() - 0.5) * 1.5; d.vz = vz + (Math.random() - 0.5) * 1.5;
    d.spinY = (Math.random() - 0.5) * 0.4;
    d.phase = Math.random() * 6.28;
    d.m.position.set(x, 0.2, z);
    d.m.rotation.set((Math.random() - 0.5) * 0.25, Math.random() * 6.28, (Math.random() - 0.5) * 0.25);
    d.m.visible = true;
    tmp.set(x, 0.2, z); tmp2.set((Math.random() - 0.5) * 1.5, 3 + Math.random() * 2.5, (Math.random() - 0.5) * 1.5);
    puffs.emit(tmp, tmp2, 1.1 + Math.random() * 0.8, 1.2, 4 + Math.random() * 2, [0.86, 0.90, 0.92], 0.6);
  }

  const foam: [number, number, number] = [0.80, 0.86, 0.88], smokeC: [number, number, number] = [0.20, 0.20, 0.21];
  let sinkAcc = 0, debAcc = 0, now = 0;

  return {
    /** new weather: smoke, water columns and foam take the new sun and daylight; wK scales the wind that carries smoke */
    setLight(s: any, k: number, wK = 1) {
      lit = k; wind.copy(windBase).multiplyScalar(wK);
      puffs.u.uS.value.copy(s.dir).normalize();
      puffs.u.uC.value.copy(s.color).multiplyScalar(s.intensity * 0.42);
      puffs.u.uAmb.value.setRGB(0.20 * k, 0.24 * k, 0.30 * k);
    },
    attachSpray(s: typeof spray) { spray = s; },
    /** funnel smoke: one puff per call; vel = the ship's velocity so the plume is left behind */
    smoke: (p: THREE.Vector3, vel?: THREE.Vector3) => {
      tmp.set((Math.random() - 0.5) * 0.8 + (vel ? vel.x * 0.2 : 0) + 0.6, 4.6 + Math.random() * 2.0, (Math.random() - 0.5) * 0.8 + (vel ? vel.z * 0.2 : 0));
      puffs.emit(p, tmp, 5.5 + Math.random() * 2.2, 1.5 + Math.random(), 11 + Math.random() * 6, smokeC, -0.5);
    },
    /** 砲口：依口徑 calibre(m) 分級的火焰、衝擊煙、前噴煙與海面震波；dir = 砲管方向（世界座標），seaY = 砲口下方當下浪高 */
    flash(p: THREE.Vector3, calibre = 0.38, dir?: THREE.Vector3, seaY?: number) {
      const kc = Math.max(0.3, Math.min(1.35, calibre / 0.38));
      const d = tmp3.set(0, 0, 1);
      if (dir && dir.lengthSq() > 1e-6) d.copy(dir).normalize();
      // 火焰核心（加色）
      emit(p, '#ff7418', 6, 0.2, 11 * kc, 27 * kc, 6 * kc, 0.6, 0, 1, true);
      emit(p, '#ffa030', 4, 0.15, 8 * kc, 19 * kc, 3.5 * kc, 0.4, 0, 1, true);
      emit(p, '#ffe2a8', 2, 0.09, 5 * kc, 12 * kc, 2 * kc, 0.3, 0, 1, true);
      // 沿砲管往前噴的焰舌
      for (let i = 0; i < 4; i++) {
        const sp = (55 + Math.random() * 90) * kc;
        tmp.copy(d).multiplyScalar(sp).add(tmp2.set((Math.random() - 0.5) * 8, (Math.random() - 0.3) * 6, (Math.random() - 0.5) * 8));
        emitV(tmp.copy(p).addScaledVector(d, 0.6), i < 2 ? '#ffa030' : '#ff5e10', tmp, 0.18, 8 * kc, 26 * kc);
      }
      // 火星
      emit(p, '#ffcf6a', Math.round(6 + 8 * kc), 0.5, 1.6 * kc, 0.3, 26 * kc, 6, 22, 1, true);
      // 衝擊煙：貼著砲口向四周（垂直砲管）推開的一圈灰白煙
      const nShock = Math.round(5 + 5 * kc);
      for (let i = 0; i < nShock; i++) {
        const a = (i / nShock) * Math.PI * 2 + Math.random() * 0.5;
        tmp2.set(Math.sin(a), 0.15 + Math.random() * 0.25, Math.cos(a)).multiplyScalar((5 + 7 * kc) * (0.7 + Math.random() * 0.6));
        tmp2.addScaledVector(d, 3 + Math.random() * 5);
        tmp.copy(p).addScaledVector(d, 0.8 * kc); tmp.y += (Math.random() - 0.3) * 0.4;
        puffs.emit(tmp, tmp2, 1.3 + Math.random() * 1.1, 1.1 * kc, (5 + 2.2 * kc) * (0.8 + Math.random() * 0.4), [0.62, 0.60, 0.58], -0.25);
      }
      // 往前飄的砲煙
      for (let i = 0; i < 3; i++) {
        tmp2.copy(d).multiplyScalar(16 + Math.random() * 18 * kc).add(tmp.set((Math.random() - 0.5) * 3, (Math.random() - 0.2) * 3, (Math.random() - 0.5) * 3));
        tmp.copy(p).addScaledVector(d, 1.5);
        puffs.emit(tmp, tmp2, 2.0 + Math.random() * 1.4, 1.1 * kc, (5.5 + 3 * kc) * (0.8 + Math.random() * 0.4), [0.42, 0.41, 0.40], -0.35);
      }
      // 海面震波：一圈很薄的水紋從艦旁向外擴散，重砲才明顯
      if (seaY !== undefined) {
        const r1 = 26 + 52 * kc, alpha = 0.10 + 0.20 * Math.min(1, kc);
        ring(tmp.set(p.x, 0, p.z), seaY + 0.07, 5 * kc, r1, 1.1 + 0.5 * kc, alpha);
      }
    },
    /** 落彈水柱：calibre = 砲管口徑（m），waveY = 觸水點當下的浪高 */
    splash(p: THREE.Vector3, calibre = 0.2, waveY = 0) {
      const k = Math.max(0.45, Math.min(2.4, calibre / 0.2));
      const base = new THREE.Vector3(p.x, waveY, p.z);
      column(base, k, waveY);
      ring(base, waveY + 0.06, 3.2 * k, 10.7 * k, 2.6, 0.9);
      for (let i = 0; i < Math.round(10 + 6 * k); i++) puffs.emit(tmp.set(base.x + (Math.random() - 0.5) * 3 * k, waveY + 0.4, base.z + (Math.random() - 0.5) * 3 * k), tmp.clone().set((Math.random() - 0.5) * 5 * k, (9 + Math.random() * 13) * Math.sqrt(k), (Math.random() - 0.5) * 5 * k), 1.5 + Math.random() * 1.4, 1.2 * k, (7 + Math.random() * 6) * k, foam, 9.5);
      if (spray) for (let i = 0; i < Math.round(3 + 3 * k); i++) spray.emit(tmp.set(base.x + (Math.random() - 0.5) * 3 * k, waveY + 0.3, base.z + (Math.random() - 0.5) * 3 * k), { x: (Math.random() - 0.5) * 6 * k, y: (10 + Math.random() * 8) * Math.sqrt(k), z: (Math.random() - 0.5) * 6 * k }, Math.min(1, 0.5 * k));
      emit(base, '#ffffff', Math.round(14 + 6 * k), 1.8, 4 + 2 * k, (10 + 4 * k) * k, 10 * k, 12 + 24 * Math.sqrt(k), 30, 0.8);
    },
    /** 中彈：火花、火星光團與一縷煙 */
    sparks(p: THREE.Vector3) {
      emit(p, '#ffcf5a', 18, 0.8, 2.5, 0.5, 40, 16, 35, 1, true);
      emit(p, '#ff6a1f', 4, 0.4, 8, 20, 4, 2, 0, 1, true);
      for (let i = 0; i < 3; i++) {
        tmp.copy(p); tmp.x += (Math.random() - 0.5) * 2; tmp.y += Math.random() * 1.5; tmp.z += (Math.random() - 0.5) * 2;
        tmp2.set((Math.random() - 0.5) * 3, 2.5 + Math.random() * 2.5, (Math.random() - 0.5) * 3);
        puffs.emit(tmp, tmp2, 1.8 + Math.random() * 1.2, 1.5, 6 + Math.random() * 3, [0.16, 0.15, 0.15], -0.4);
      }
    },
    /** 起火：在 p 點（世界座標）持續燃燒 dur 秒；obj = 船隻物件時火會跟著船移動 */
    fire,
    /** 沉沒：艦體周圍不斷冒泡翻白、偶爾浮出殘骸。每幀呼叫，內部自己計時限流 */
    sink(x: number, z: number, yaw: number, length: number, beam: number, dt: number) {
      const sy = Math.sin(yaw), cy = Math.cos(yaw);
      sinkAcc += dt;
      while (sinkAcc > 0.04) {
        sinkAcc -= 0.04;
        const al = (Math.random() - 0.5) * length * 0.95, sd = (Math.random() - 0.5) * beam * 0.9;
        const px = x + sy * al + cy * sd, pz = z + cy * al - sy * sd, wy = waveHeightAt(px, pz, now);
        tmp.set(px, wy + 0.15, pz); tmp2.set((Math.random() - 0.5) * 1.6, 1.0 + Math.random() * 2.4, (Math.random() - 0.5) * 1.6);
        puffs.emit(tmp, tmp2, 1.6 + Math.random() * 1.6, 1.0, 4.2 + Math.random() * 2.8, foam, 1.2);
        if (Math.random() < 0.6) emit(tmp.set(px + (Math.random() - 0.5) * 1.5, wy + 0.25, pz + (Math.random() - 0.5) * 1.5), '#f2f7f8', 1, 1.3, 1.2, 4.5 + Math.random() * 2.5, 1.4, 2.6, 3, 0.75);
      }
      debAcc += dt;
      if (debAcc > 0.6) {
        debAcc = 0;
        const al = (Math.random() - 0.5) * length * 0.8, side = (Math.random() < 0.5 ? -1 : 1) * (beam * 0.45 + Math.random() * 2.5), fwd = Math.random() < 0.5 ? -1 : 1;
        const px = x + sy * al + cy * side, pz = z + cy * al - sy * side;
        spawnDebris(px, pz, cy * side * 0.5 + sy * fwd * 1.4, -sy * side * 0.5 + cy * fwd * 1.4);
      }
    },
    /** foam line (torpedo wake, prop wash): thin white puffs on the water */
    wake: (p: THREE.Vector3) => {
      if (spray) spray.emit(p, { x: (Math.random() - 0.5) * 1.2, y: 0.6 + Math.random(), z: (Math.random() - 0.5) * 1.2 }, 0.5);
      if (Math.random() < 0.6) puffs.emit(tmp.set(p.x, 0.25, p.z), tmp.clone().set((Math.random() - 0.5) * 1.2, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 1.2), 2.6 + Math.random() * 1.5, 1.2, 5 + Math.random() * 3, foam, -0.2);
    },
    shake(m: number) { shake = Math.min(2.5, shake + m); },
    update(dt: number) {
      now += dt;
      shake *= Math.exp(-6 * dt);
      for (const c0 of columns) {
        if (!c0.on) continue;
        c0.life -= dt;
        if (c0.life <= 0) { c0.on = false; c0.m.visible = false; continue; }
        const k = 1 - c0.life / c0.max, s = c0.k;
        c0.m.scale.set((2.5 + k * 2.5) * s, (1 + 26 * Math.sin(Math.PI * k)) * s, (2.5 + k * 2.5) * s);
        c0.m.material.opacity = 0.8 * (1 - k * k);
      }
      for (const r of rings) {
        if (!r.on) continue;
        r.life -= dt;
        if (r.life <= 0) { r.on = false; r.m.visible = false; continue; }
        const a = 1 - r.life / r.max;
        r.m.scale.setScalar(r.r0 + (r.r1 - r.r0) * (1 - (1 - a) ** 2.2));
        r.m.material.uniforms.uO.value = r.alpha * (1 - a) * (1 - a);
        r.m.material.uniforms.uT.value += dt * 0.5;
      }
      // 起火點：火焰精靈往上衝、黑煙翻滾飄走
      for (const f of fires) {
        if (!f.on) continue;
        f.life -= dt;
        if (f.life <= 0) { f.on = false; continue; }
        const at = f.obj ? f.obj.localToWorld(tmp.copy(f.local)) : tmp.copy(f.at);
        const sz = f.size, fade = Math.min(1, f.life / 1.5);
        // 多層火舌：白黃焰心 → 橘色中層 → 深紅焰尾，每層大小、壽命、上升速度都不同；整體以雜訊閃爍
        const flick = 0.72 + 0.28 * Math.sin(now * 16.0 + f.local.x * 3.1 + f.local.z * 1.7) * Math.sin(now * 6.3 + f.local.z);
        f.acc += dt;
        while (f.acc > 0.03) {
          f.acc -= 0.03;
          const r = Math.random(), jx = (Math.random() - 0.5) * 1.3 * sz, jz = (Math.random() - 0.5) * 1.3 * sz;
          tmp2.copy(at); tmp2.x += jx; tmp2.y += Math.random() * 0.5 * sz; tmp2.z += jz;
          const up = (3.0 + Math.random() * 2.4) * sz * fade, lat = 0.9 * sz;
          tmp.copy(tmp2); tmp.x += (Math.random() - 0.5) * lat + wind.x * 0.12; tmp.y = up; tmp.z += (Math.random() - 0.5) * lat + wind.z * 0.12;
          if (r < 0.30) {        // 焰心：小、亮、短命
            emitV(tmp2, '#fff0b0', tmp, 0.32, 1.5 * sz * flick, 0.35 * sz, 0.9, true, -2.2);
          } else if (r < 0.72) { // 中層橘焰
            emitV(tmp2, '#ff9a22', tmp, 0.55, 2.3 * sz * flick, 0.7 * sz, 0.8, true, -2.6);
          } else {               // 外層深紅焰尾
            emitV(tmp2, '#ff5a12', tmp, 0.78, 2.9 * sz * flick, 1.0 * sz, 0.62, true, -3.0);
          }
        }
        if ((f.acc2 += dt) > 0.15) { // 火焰底部的柔和暖光暈
          f.acc2 = 0;
          tmp2.copy(at); tmp2.y += 0.8 * sz;
          tmp.set((Math.random() - 0.5) * 0.6 + wind.x * 0.1, 1.1 * sz, (Math.random() - 0.5) * 0.6 + wind.z * 0.1);
          emitV(tmp2, '#ff6414', tmp, 0.42, 5.2 * sz * fade * (0.8 + 0.2 * flick), 1.4 * sz, 0.42, true, -0.8);
        }
        f.sm += dt;
        while (f.sm > 0.12 * sz) {
          f.sm -= 0.12 * sz;
          tmp2.copy(at); tmp2.x += (Math.random() - 0.5) * 0.8 * sz; tmp2.y += (0.8 + Math.random() * 0.8) * sz; tmp2.z += (Math.random() - 0.5) * 0.8 * sz;
          tmp.set(at.x + (Math.random() - 0.5) * 1.2 + wind.x * 0.25, (3.6 + Math.random() * 2.2) * Math.sqrt(sz) * (f.life < 2.5 ? 0.45 : 1), at.z + (Math.random() - 0.5) * 1.2 + wind.z * 0.25);
          puffs.emit(tmp2, tmp, 4.2 + Math.random() * 2.6, (1.0 + Math.random() * 0.6) * sz, (7 + Math.random() * 4) * sz, FIRE_SMOKE[(Math.random() * FIRE_SMOKE.length) | 0], -0.9);
        }
      }
      // 殘骸：隨浪起伏、順風漂、最後慢慢沉下去
      for (const d of debris) {
        if (!d.on) continue;
        d.life -= dt;
        if (d.life <= 0) { d.on = false; d.m.visible = false; continue; }
        d.vx += (wind.x * 0.55 - d.vx) * dt * 0.25; d.vz += (wind.z * 0.55 - d.vz) * dt * 0.25;
        const p = d.m.position;
        p.x += d.vx * dt; p.z += d.vz * dt;
        const under = d.life < 4 ? (4 - d.life) * 0.06 : 0;
        p.y = waveHeightAt(p.x, p.z, now) + 0.14 - under;
        d.m.rotation.x = Math.sin(now * 0.9 + d.phase) * 0.2;
        d.m.rotation.z = Math.sin(now * 0.7 + d.phase * 1.3) * 0.22;
        d.m.rotation.y += d.spinY * dt;
      }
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
    clear() {
      for (const c0 of columns) { c0.on = false; c0.m.visible = false; }
      for (const r of rings) { r.on = false; r.m.visible = false; }
      for (const f of fires) f.on = false;
      for (const d of debris) { d.on = false; d.m.visible = false; }
      for (const p of pool) { p.life = 0; p.s.visible = false; }
      puffs.d.fill(0); sinkAcc = debAcc = 0;
    },
    offset: () => new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake),
  };
}
export type Fx = ReturnType<typeof createFx>;
