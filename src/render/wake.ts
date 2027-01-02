import * as THREE from 'three';
import { waveTable } from './ocean';
import { waveHeightAt } from './sea';

// the foamy track the ship leaves: a ribbon that widens and fades over a minute, with a churned core and ragged edges
export function createWake(scene: THREE.Scene, sun: any) {
  const MAX = 180, LIFE = 62;
  interface Pt { x: number; z: number; px: number; pz: number; age: number; w0: number; str: number; }
  const pts: Pt[] = [];
  const pos = new Float32Array(MAX * 2 * 3), uv = new Float32Array(MAX * 2 * 2), str = new Float32Array(MAX * 2);
  const idx: number[] = [];
  for (let i = 0; i < MAX - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aStr', new THREE.BufferAttribute(str, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(idx);
  geo.setDrawRange(0, 0);
  const W = waveTable();
  const uni = {
    uT: { value: 0 },
    uCol: { value: new THREE.Color(0.72, 0.78, 0.82) },
    uWA: { value: W.map((w) => new THREE.Vector4(w.dx, w.dz, w.k, w.A)) },
    uWB: { value: W.map((w) => new THREE.Vector2(w.w, w.Q)) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute float aStr; varying vec2 vUv; varying float vStr;
      uniform float uT; uniform vec4 uWA[6]; uniform vec2 uWB[6];
      void main(){ vUv = uv; vStr = aStr; vec3 p = position;
        for (int i = 0; i < 3; i++) { vec4 a = uWA[i]; vec2 b = uWB[i]; p.y += a.w * sin(a.z * dot(a.xy, p.xz) - b.x * uT); }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `uniform float uT; uniform vec3 uCol; varying vec2 vUv; varying float vStr;
      float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
      void main(){
        float u = vUv.x, a = vUv.y, e = abs(u - 0.5) * 2.0;
        float along = a * 34.0;
        float f = n(vec2(u * 6.0, along * 0.9 - uT * 0.22)) * .55 + n(vec2(u * 15.0 + 3., along * 2.4 - uT * 0.34)) * .45;
        float core = smoothstep(0.9, 0.2, e) * (0.5 + 0.5 * f);
        float edge = smoothstep(0.16, 0.0, abs(e - 0.84)) * (0.45 + 0.55 * n(vec2(u * 3.0, along * 1.5 - uT * 0.15)));
        float fade = pow(1.0 - a, 1.5) * smoothstep(0.0, 0.012, a);
        float alpha = clamp(core * 0.55 + edge * 0.6, 0., 1.) * fade * vStr * smoothstep(1.0, 0.72, e);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uCol * (0.72 + 0.32 * f), alpha * 0.5);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  scene.add(mesh);

  let timer = 0, lastX = 0, lastZ = 0, started = false;
  const col = new THREE.Color();
  return {
    clear() { pts.length = 0; geo.setDrawRange(0, 0); started = false; },
    update(dt: number, t: number, s: { x: number; z: number; yaw: number; speed: number; length: number; beam: number; sailing: boolean }) {
      uni.uT.value = t;
      if (sun) {
        const k = Math.max(0.15, sun.dir.y + 0.35);
        col.setRGB(0.26 + sun.color.r * sun.intensity * 0.10 * k, 0.30 + sun.color.g * sun.intensity * 0.10 * k, 0.34 + sun.color.b * sun.intensity * 0.10 * k);
        uni.uCol.value.copy(col);
      }
      for (const p of pts) p.age += dt;
      while (pts.length && pts[pts.length - 1].age > LIFE) pts.pop();
      if (!s.sailing) { started = false; timer = 0; }
      timer += dt;
      const moving = Math.abs(s.speed) > 0.8;
      if (s.sailing && moving && timer > 0.22) {
        timer = 0;
        const back = s.length * 0.47 * Math.sign(s.speed || 1);
        const x = s.x - Math.sin(s.yaw) * back, z = s.z - Math.cos(s.yaw) * back;
        if (!started || Math.hypot(x - lastX, z - lastZ) > 0.6) {
          started = true; lastX = x; lastZ = z;
          pts.unshift({ x, z, px: Math.cos(s.yaw), pz: -Math.sin(s.yaw), age: 0, w0: s.beam * 0.42, str: Math.min(1, Math.abs(s.speed) / 9 + 0.25) });
          if (pts.length > MAX) pts.pop();
        }
      }
      const n = Math.min(pts.length, MAX);
      for (let i = 0; i < n; i++) {
        const p = pts[i], a = Math.min(1, p.age / LIFE), w = p.w0 + p.age * 0.30;
        const y = waveHeightAt(p.x, p.z, t) + 0.28;
        pos.set([p.x + p.px * w, y, p.z + p.pz * w, p.x - p.px * w, y, p.z - p.pz * w], i * 6);
        uv.set([0, a, 1, a], i * 4);
        str[i * 2] = str[i * 2 + 1] = p.str;
      }
      geo.attributes.position.needsUpdate = geo.attributes.uv.needsUpdate = geo.attributes.aStr.needsUpdate = true;
      geo.setDrawRange(0, Math.max(0, n - 1) * 6);
    },
  };
}
