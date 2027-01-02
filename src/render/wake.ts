import * as THREE from 'three';
import { waveTable } from './ocean';
import { waveHeightAt } from './sea';

// the foamy track the ship leaves: a churned core ribbon (propeller wash) plus the two divergent Kelvin arms at ~19.5 degrees,
// all widening and fading over a minute so the wake bends with the turn and breaks up into cells of foam
export function createWake(scene: THREE.Scene, sun: any) {
  const MAX = 180, LIFE = 62;
  interface Pt { x: number; z: number; px: number; pz: number; age: number; w0: number; str: number; d: number; }
  const pts: Pt[] = [];
  const W = waveTable();
  const waveUni = {
    uT: { value: 0 },
    uWA: { value: W.map((w) => new THREE.Vector4(w.dx, w.dz, w.k, w.A)) },
    uWB: { value: W.map((w) => new THREE.Vector2(w.w, w.Q)) },
  };
  const waveVert = `uniform float uT; uniform vec4 uWA[6]; uniform vec2 uWB[6];
    void disp(inout vec3 p) { for (int i = 0; i < 3; i++) { vec4 a = uWA[i]; vec2 b = uWB[i]; p.y += a.w * sin(a.z * dot(a.xy, p.xz) - b.x * uT); } }`;

  // ---- core ribbon (prop wash)
  const pos = new Float32Array(MAX * 2 * 3), uv = new Float32Array(MAX * 2 * 2), str = new Float32Array(MAX * 2);
  const idx: number[] = [];
  for (let i = 0; i < MAX - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aStr', new THREE.BufferAttribute(str, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(idx);
  geo.setDrawRange(0, 0);
  const uni = { ...waveUni, uCol: { value: new THREE.Color(0.72, 0.78, 0.82) } };
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute float aStr; varying vec2 vUv; varying float vStr;
      ${waveVert}
      void main(){ vUv = uv; vStr = aStr; vec3 p = position; disp(p); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `uniform float uT; uniform vec3 uCol; varying vec2 vUv; varying float vStr;
      float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
      void main(){
        float u = vUv.x, a = vUv.y, e = abs(u - 0.5) * 2.0;
        float along = a * 34.0;
        // cellular foam: two noise octaves multiplied together break the churned water into lacy cells
        float c1 = n(vec2(u * 7.0, along * 0.9 - uT * 0.22)), c2 = n(vec2(u * 17.0 + 3., along * 2.4 - uT * 0.34));
        float f = 0.55 * c1 + 0.45 * c2;
        float cells = smoothstep(0.32, 0.72, c1 * 1.25) * (0.55 + 0.45 * c2);
        float core = smoothstep(0.95, 0.15, e) * (0.35 + 0.65 * cells);
        float edge = smoothstep(0.14, 0.0, abs(e - 0.84)) * (0.4 + 0.6 * n(vec2(u * 3.0, along * 1.5 - uT * 0.15)));
        float fade = pow(1.0 - a, 1.45) * smoothstep(0.0, 0.012, a);
        float alpha = clamp(core * 0.72 + edge * 0.55, 0., 1.) * fade * vStr * smoothstep(1.0, 0.74, e);
        if (alpha < 0.004) discard;
        // fresh wash right behind the stern is white-green, older foam turns pale blue-green and dissolves
        vec3 c = mix(uCol, vec3(0.58, 0.76, 0.72), 0.45 * (1.0 - smoothstep(0.0, 0.22, a)) * cells);
        gl_FragColor = vec4(c * (0.74 + 0.30 * f), alpha * 0.58);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 4;
  scene.add(mesh);

  // ---- Kelvin arms: two diverging foam lines from the bow at half-angle atan(0.354) = 19.5 deg, following the recorded track
  const ap = new Float32Array(MAX * 4 * 3), auv = new Float32Array(MAX * 4 * 2), astr = new Float32Array(MAX * 4);
  const aidx: number[] = [];
  for (let i = 0; i < MAX - 1; i++) for (let k = 0; k < 2; k++) { const a = i * 4 + k * 2; aidx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const ageo = new THREE.BufferGeometry();
  ageo.setAttribute('position', new THREE.BufferAttribute(ap, 3).setUsage(THREE.DynamicDrawUsage));
  ageo.setAttribute('uv', new THREE.BufferAttribute(auv, 2).setUsage(THREE.DynamicDrawUsage));
  ageo.setAttribute('aStr', new THREE.BufferAttribute(astr, 1).setUsage(THREE.DynamicDrawUsage));
  ageo.setIndex(aidx);
  ageo.setDrawRange(0, 0);
  const auni = { ...waveUni, uCol: { value: new THREE.Color(0.72, 0.78, 0.82) } };
  const amat = new THREE.ShaderMaterial({
    uniforms: auni, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute float aStr; varying vec2 vUv; varying float vStr;
      ${waveVert}
      void main(){ vUv = uv; vStr = aStr; vec3 p = position; disp(p); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `uniform float uT; uniform vec3 uCol; varying vec2 vUv; varying float vStr;
      float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
      void main(){
        float u = vUv.x, a = vUv.y;
        float along = a * 42.0;
        float c = n(vec2(u * 3.2 + a * 26.0, along * 1.7 - uT * 0.30)) * 0.55 + n(vec2(u * 9.0 + 5., along * 5.5 - a * 40.0 - uT * 0.5)) * 0.45;
        float band = smoothstep(0.0, 0.42, u) * smoothstep(1.0, 0.58, u);
        float fade = pow(1.0 - a, 1.25) * smoothstep(0.0, 0.02, a);
        // cells: only the foam bubbles show, the rest of the arm is torn open so it does not read as a drawn line
        float alpha = band * smoothstep(0.60, 0.88, c) * (0.4 + 0.6 * n(vec2(u * 14.0, along * 8.0 - uT * 0.7))) * fade * vStr;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(mix(uCol, vec3(0.70, 0.82, 0.84), 0.4) * (0.78 + 0.26 * c), alpha * 0.72);
      }`,
  });
  const amesh = new THREE.Mesh(ageo, amat);
  amesh.frustumCulled = false; amesh.renderOrder = 4;
  scene.add(amesh);

  let timer = 0, lastX = 0, lastZ = 0, started = false;
  const col = new THREE.Color();
  return {
    clear() { pts.length = 0; geo.setDrawRange(0, 0); ageo.setDrawRange(0, 0); started = false; },
    update(dt: number, t: number, s: { x: number; z: number; yaw: number; speed: number; length: number; beam: number; sailing: boolean }) {
      uni.uT.value = auni.uT.value = t;
      if (sun) {
        const k = Math.max(0.15, sun.dir.y + 0.35);
        col.setRGB(0.26 + sun.color.r * sun.intensity * 0.10 * k, 0.30 + sun.color.g * sun.intensity * 0.10 * k, 0.34 + sun.color.b * sun.intensity * 0.10 * k);
        uni.uCol.value.copy(col); auni.uCol.value.copy(col);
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
        const step = started ? Math.hypot(x - lastX, z - lastZ) : 0;
        if (!started || step > 0.6) {
          started = true; lastX = x; lastZ = z;
          for (const p of pts) p.d += step; // every older point slides further behind: its Kelvin arms open wider
          pts.unshift({ x, z, px: Math.cos(s.yaw), pz: -Math.sin(s.yaw), age: 0, w0: s.beam * 0.42, str: Math.min(1, Math.abs(s.speed) / 9 + 0.25), d: 0 });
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
        // Kelvin arms
        const off = 0.354 * p.d + Math.sin(p.d * 0.11 + i * 0.23) * 0.9, hw = 0.9 + 0.055 * p.d;
        const as = p.str * (1.0 - Math.max(0, Math.min(1, (a - 0.75) / 0.25))) * Math.min(1, p.d / 6);
        for (let k = 0; k < 2; k++) {
          const sg = k ? -1 : 1, cx = p.x + p.px * off * sg, cz = p.z + p.pz * off * sg;
          const ay = waveHeightAt(cx, cz, t) + 0.22;
          ap.set([cx + p.px * hw, ay, cz + p.pz * hw, cx - p.px * hw, ay, cz - p.pz * hw], (i * 4 + k * 2) * 3);
          auv.set([0, a, 1, a], (i * 4 + k * 2) * 2);
          astr[i * 4 + k * 2] = astr[i * 4 + k * 2 + 1] = as;
        }
      }
      geo.attributes.position.needsUpdate = geo.attributes.uv.needsUpdate = geo.attributes.aStr.needsUpdate = true;
      ageo.attributes.position.needsUpdate = ageo.attributes.uv.needsUpdate = ageo.attributes.aStr.needsUpdate = true;
      geo.setDrawRange(0, Math.max(0, n - 1) * 6);
      ageo.setDrawRange(0, Math.max(0, n - 1) * 12);
    },
  };
}
