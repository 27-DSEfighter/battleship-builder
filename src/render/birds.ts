import * as THREE from 'three';

// gulls: one instanced mesh, wings flap in bursts then glide, loose circles around the ship; they climb away when the ship comes near (67)
export function createGulls(scene: THREE.Scene, count: number, sun: any) {
  const pos: number[] = [], nor: number[] = [], wing: number[] = [], idx: number[] = [];
  const add = (p: [number, number, number][], n: [number, number, number], w: number) => {
    const b = pos.length / 3;
    p.forEach((v) => { pos.push(...v); nor.push(...n); wing.push(w); });
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  // body: squashed octahedron along +z (forward)
  const bp: [number, number, number][] = [[0, 0.02, 0.42], [0.12, 0.02, 0.02], [0, 0.12, 0.02], [-0.12, 0.02, 0.02], [0, -0.08, 0.02], [0, 0.03, -0.42]];
  for (const [a, b, c] of [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1], [5, 2, 1], [5, 3, 2], [5, 4, 3], [5, 1, 4]] as const) {
    const A = new THREE.Vector3(...bp[a]), B = new THREE.Vector3(...bp[b]), C = new THREE.Vector3(...bp[c]);
    const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A)).normalize();
    const base = pos.length / 3;
    for (const v of [A, B, C]) { pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); wing.push(0); }
    idx.push(base, base + 1, base + 2);
  }
  // wings: inner and outer panel each side, flat, slight dihedral
  for (const s of [1, -1]) {
    add([[s * 0.07, 0.06, 0.16], [s * 0.42, 0.09, 0.14], [s * 0.42, 0.09, -0.14], [s * 0.07, 0.06, -0.12]], [0, 1, 0], s * 1);
    add([[s * 0.42, 0.09, 0.14], [s * 0.86, 0.07, 0.0], [s * 0.82, 0.07, -0.12], [s * 0.42, 0.09, -0.14]], [0, 1, 0], s * 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  geo.setIndex(idx);
  const phase = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) phase[i * 2] = Math.random() * 6.28;
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 2));

  const uni = {
    uTime: { value: 0 },
    uS: { value: sun ? sun.dir.clone().normalize() : new THREE.Vector3(0.5, 0.2, 0.8).normalize() },
    uC: { value: sun ? new THREE.Color().copy(sun.color).multiplyScalar(sun.intensity * 0.55) : new THREE.Color(0.8, 0.8, 0.8) },
    uAmb: { value: new THREE.Color(0.30, 0.36, 0.44) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, side: THREE.DoubleSide,
    vertexShader: `attribute float aWing; attribute vec2 aPhase; uniform float uTime; varying vec3 vN;
      void main(){
        vec3 p = position; float w = aWing;
        if (abs(w) > 0.5) {
          float s = sign(w), k = abs(w), ph = aPhase.x;
          float gate = smoothstep(0.15, 0.65, sin(uTime * 0.75 + ph * 3.7));
          float amp = mix(0.07, 0.62, gate) * (0.75 + 0.25 * sin(ph * 5.0));
          float a1 = s * (sin(uTime * 2.6 + ph) * amp + 0.10);
          float a2 = s * (sin(uTime * 2.6 + ph - 0.7) * amp * 0.95);
          vec2 q = vec2(abs(p.x) - 0.07, p.y - 0.06);
          if (k > 1.5) { vec2 e = vec2(0.35, 0.03), d = q - e; float c2 = cos(a2), s2 = sin(a2); q = e + vec2(d.x * c2 - d.y * s2, d.x * s2 + d.y * c2); }
          float c1 = cos(a1), s1 = sin(a1); q = vec2(q.x * c1 - q.y * s1, q.x * s1 + q.y * c1);
          p = vec3(s * (q.x + 0.07), q.y + 0.06, p.z);
        }
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `uniform vec3 uS, uC, uAmb; varying vec3 vN;
      void main(){
        float l = max(dot(normalize(vN), uS), 0.);
        vec3 base = vec3(0.72, 0.71, 0.67);
        vec3 col = base * (uAmb + uC * (0.25 + l * 0.9)) * mix(0.72, 1.0, smoothstep(-0.2, 0.5, vN.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const im = new THREE.InstancedMesh(geo, mat, count);
  im.frustumCulled = false;
  scene.add(im);

  interface G { cx: number; cz: number; r: number; h: number; a: number; w: number; dir: number; bob: number; scared: number; ox: number; oz: number; sp: number; }
  const gulls: G[] = Array.from({ length: count }, (_, i) => {
    const a = (i % 3) * 2.1 + Math.random() * 0.5;
    return { cx: 0, cz: 0, r: 14 + Math.random() * 26, h: 12 + Math.random() * 24, a: Math.random() * 6.28, w: 0.28 + Math.random() * 0.16, dir: Math.random() < 0.5 ? 1 : -1, bob: Math.random() * 6.28, scared: 0, ox: Math.cos(a) * (20 + Math.random() * 40), oz: Math.sin(a) * (20 + Math.random() * 40), sp: 0.05 + Math.random() * 0.05 };
  });
  const o = new THREE.Object3D();
  let cx = 0, cz = 0, init = false;
  return {
    update(dt: number, t: number, ship: THREE.Vector3, yaw: number) {
      uni.uTime.value = t;
      if (!init) { cx = ship.x; cz = ship.z; init = true; }
      cx += (ship.x - cx) * Math.min(1, dt * 0.25); cz += (ship.z - cz) * Math.min(1, dt * 0.25);
      gulls.forEach((g, i) => {
        const cxx = cx + g.ox * Math.cos(t * g.sp + i) - g.oz * Math.sin(t * g.sp + i) * 0.4;
        const czz = cz + g.oz * Math.cos(t * g.sp + i) + g.ox * Math.sin(t * g.sp + i) * 0.4;
        g.a += g.dir * g.w * dt;
        const px = cxx + Math.cos(g.a) * g.r, pz = czz + Math.sin(g.a) * g.r;
        const d = Math.hypot(px - ship.x, pz - ship.z);
        g.scared = Math.max(0, Math.min(1, g.scared + (d < 42 ? dt * 1.2 : -dt * 0.25)));
        const h = g.h + g.scared * 26 + Math.sin(t * 0.7 + g.bob) * 1.6;
        const yawG = Math.atan2(-Math.sin(g.a) * g.dir, Math.cos(g.a) * g.dir);
        o.position.set(px, h, pz);
        o.rotation.set(0, yawG + (yaw ? 0 : 0), 0);
        o.rotation.z = -0.38 * g.dir;
        o.rotation.x = -0.12 * g.scared - 0.06;
        o.updateMatrix();
        im.setMatrixAt(i, o.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
    },
    setLight(s: any, k: number) { uni.uS.value.copy(s.dir).normalize(); uni.uC.value.copy(s.color).multiplyScalar(s.intensity * 0.55); uni.uAmb.value.setRGB(0.30 * k, 0.36 * k, 0.44 * k); },
    setCount(n: number) { im.count = Math.max(0, Math.min(count, n)); },
  };
}
