import * as THREE from 'three';
import { WAVES } from './sea';

// 6 Gerstner waves: length (m), direction offset from the wind (deg). Table lives in sea.ts so effects can read the same heights
export const waveTable = () => WAVES;

/** tileable ripple texture: sum of band-limited sinusoids; rg = slope, b = height */
function rippleTexture(n = 256) {
  const data = new Uint8Array(n * n * 4);
  const waves: [number, number, number, number][] = [];
  let s = 7;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 22; i++) {
    const m = 3 + Math.floor(rnd() * 22), a = rnd() * Math.PI * 2;
    const kx = Math.round(Math.cos(a) * m), ky = Math.round(Math.sin(a) * m);
    if (!kx && !ky) continue;
    waves.push([kx, ky, 1 / Math.pow(Math.hypot(kx, ky), 1.25), rnd() * Math.PI * 2]);
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let h = 0, dx = 0, dy = 0;
    for (const [kx, ky, amp, ph] of waves) {
      const t = (2 * Math.PI * (kx * x + ky * y)) / n + ph;
      h += Math.sin(t) * amp; dx += Math.cos(t) * amp * kx; dy += Math.cos(t) * amp * ky;
    }
    const k = (y * n + x) * 4;
    data[k] = Math.max(0, Math.min(255, 128 + dx * 9));
    data[k + 1] = Math.max(0, Math.min(255, 128 + dy * 9));
    data[k + 2] = Math.max(0, Math.min(255, 128 + h * 60));
    data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 1;
  t.needsUpdate = true;
  return t;
}

const VERT = /* glsl */ `
uniform float uTime;
uniform vec4 uWA[6];   // dir.x, dir.z, k, A
uniform vec2 uWB[6];   // omega, Q
varying vec3 vW;
varying vec2 vXZ;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 p = wp.xz;
  vec3 d = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    vec4 a = uWA[i]; vec2 b = uWB[i];
    float th = a.z * dot(a.xy, p) - b.x * uTime;
    float c = cos(th), s = sin(th);
    d.x += a.w * b.y * a.x * c;
    d.z += a.w * b.y * a.y * c;
    d.y += a.w * s;
  }
  wp.xyz += d;
  vW = wp.xyz; vXZ = p;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec4 uWA[6];
uniform vec2 uWB[6];
uniform sampler2D tSky, tRing, tRip;
uniform float uSkyRot, uSkyI, uEnvI, uSunPow;
uniform vec3 uSunDir, uSunCol, uDeep, uCrest, uSkyAvg;
// ship-relative foam: uShip = (x, z, yaw, speed 0..1), uShipDim = (length, beam, hull height, presence)
uniform vec4 uShip, uShipDim;
varying vec3 vW;
varying vec2 vXZ;

float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + 1.), f.x), f.y); }
vec3 skyCol(vec3 r) {
  vec2 uv = vec2(atan(r.z, r.x) / 6.2831853 + 0.5 - uSkyRot, asin(clamp(r.y, -1., 1.)) / 3.14159265 + 0.5);
  return texture2D(tSky, uv).rgb * uSkyI;
}
vec3 ringCol(vec3 r) { return texture2D(tRing, vec2(atan(r.z, r.x) / 6.2831853 + 0.5, 0.5)).rgb * uSkyI; }

void main() {
  float Sxx = 0., Szz = 0., Sxz = 0., Bx = 0., Bz = 0., hgt = 0.;
  for (int i = 0; i < 4; i++) {
    vec4 a = uWA[i]; vec2 b = uWB[i];
    float th = a.z * dot(a.xy, vXZ) - b.x * uTime;
    float s = sin(th), c = cos(th);
    float qak = b.y * a.z * a.w;
    Sxx += qak * a.x * a.x * s; Szz += qak * a.y * a.y * s; Sxz += qak * a.x * a.y * s;
    Bx += a.w * a.z * a.x * c; Bz += a.w * a.z * a.y * c;
    hgt += a.w * s;
  }
  vec3 Tx = vec3(1. - Sxx, Bx, -Sxz), Tz = vec3(-Sxz, Bz, 1. - Szz);
  vec3 N = normalize(cross(Tz, Tx));

  // fine ripples from a tiling texture: two layers sliding against each other, fading with distance
  float dist = length(vW - cameraPosition);
  float rf = exp(-dist / 380.0);
  vec4 r1 = texture2D(tRip, vXZ * 0.045 + vec2(0.31, 0.18) * uTime);
  vec4 r2 = texture2D(tRip, vXZ * 0.127 + vec2(-0.21, 0.36) * uTime + 0.37);
  vec2 rg = ((r1.rg - 0.5) + (r2.rg - 0.5) * 0.55) * 2.0;
  N = normalize(N + vec3(rg.x, 0., rg.y) * 0.42 * rf);

  vec3 V = normalize(cameraPosition - vW);
  float NdV = max(dot(N, V), 0.0);
  float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.015); R = normalize(R);

  float rough = mix(0.07, 0.88, smoothstep(15.0, 240.0, dist));
  vec3 refl = mix(skyCol(R), ringCol(R), rough);

  // sun: a GGX lobe on top of the photographed sun that already lies in the sky reflection
  vec3 Hh = normalize(V + uSunDir);
  float NdH = max(dot(N, Hh), 0.0);
  float al = rough * rough * 1.5, a2 = al * al;
  float dn = NdH * NdH * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159265 * dn * dn);
  vec3 spec = uSunCol * uSunPow * D * F * 0.22;

  // body colour: deep water, lighter thin crests, some light scattered through them toward the sun
  float hn = clamp(hgt / 2.2, -1., 1.);
  vec3 body = mix(uDeep, uCrest, smoothstep(-0.25, 0.85, hn) * 0.62);
  vec3 amb = uSkyAvg * uEnvI * 1.25 + uSunCol * uSunPow * 0.08;
  body *= amb;
  float toward = pow(max(dot(-V, normalize(vec3(uSunDir.x, 0.22, uSunDir.z))), 0.0), 4.0);
  body += uCrest * toward * max(hn + 0.25, 0.0) * (0.35 + 0.35 * uSunPow) * (uSunCol * 0.5 + 0.5);

  vec3 col = mix(body, refl, F) + spec;

  // thin whitecaps only on the highest crests, gone far away where they would alias
  float fn = r1.b * 0.55 + r2.b * 0.45;
  float foam = smoothstep(0.62, 0.86, hn + (fn - 0.5) * 0.55) * smoothstep(1100.0, 220.0, dist);
  vec3 foamCol = (uSkyAvg * uEnvI * 0.85 + uSunCol * uSunPow * 0.15) * 0.9;

  // ---- ship-relative water: hull-side foam, bow wave and propeller wash, all in the ship's own frame
  float shipFoam = 0.0;
  if (uShipDim.w > 0.5) {
    float cy = cos(uShip.z), sy = sin(uShip.z);
    vec2 rel = vXZ - uShip.xy;
    // ship-local: lz along the keel (+z bow), lx across
    vec2 lp = vec2(cy * rel.x - sy * rel.y, sy * rel.x + cy * rel.y);
    float L = uShipDim.x, B = uShipDim.y, H = uShipDim.z, sp = uShip.w;
    float u = clamp(lp.y / (L * 0.5), -1.0, 1.0);
    // nothing of the hull-relative foam may exist beyond the bow or the stern (otherwise the centreline
    // band runs away to the horizon as a thin white line, because halfB is zero outside the hull length)
    float inHull = 1.0 - smoothstep(0.96, 1.0, abs(lp.y) / (L * 0.5));
    float halfB = B * 0.5 * sqrt(max(0.0, 1.0 - u * u));
    // distance from the waterline hull line (approximate: elliptical plan curve)
    float dHull = abs(lp.x) - halfB * 0.92;
    // hull-side band: thin foam hugging the hull only when the ship is making way
    float sideBand = smoothstep(0.9 * sp + 0.25, 0.0, dHull) * smoothstep(0.02, 0.25, sp) * inHull;
    float bow = smoothstep(L * 0.5 + 1.2 + 4.0 * sp, L * 0.5 - 2.0, lp.y) * smoothstep(L * 0.5 - 12.0, L * 0.5 - 1.0, lp.y);
    float bowW = bow * smoothstep(4.0 * sp + 0.6, 0.0, dHull);
    // Kelvin wake: the narrow divergent V-wave from the stem, opening astern at ~19 degrees
    float aft = (L * 0.5 - lp.y);
    float vW = smoothstep(0.9 + 1.4 * sp, 0.0, abs(abs(lp.x) - aft * 0.34)) * smoothstep(2.0, 16.0, aft) * smoothstep(L * 1.05, L * 0.4, aft);
    float prop = smoothstep(-L * 0.5 + 0.5, -L * 0.5 - 1.0, lp.y) * smoothstep(-L * 0.5 - 12.0, -L * 0.5 - 1.0, lp.y) * smoothstep(1.6 + 1.6 * sp, 0.0, abs(lp.x)) * (0.15 + 0.85 * sp);
    shipFoam = max(max(sideBand * (0.35 + 0.55 * sp), bowW * (0.25 + 0.75 * sp)), max(vW * 0.5 * (0.2 + 0.8 * sp), prop * 0.7));
    shipFoam *= 0.55 + 0.45 * fn;
  }
  foam = max(foam, clamp(shipFoam, 0.0, 1.0) * 0.7);
  col = mix(col, foamCol, foam * 0.42);

  col = min(col, vec3(4.5)); // cap the HDR glints so bloom stays a lamp glow, not a haze over the ship
  gl_FragColor = vec4(col, 1.0);
}`;

export function createOcean(segments: number, sun?: any, skyTex?: THREE.Texture) {
  const N = Math.max(72, Math.min(224, segments + 64)), R = 6000, P = 2.25;
  const positions = new Float32Array((N + 1) * (N + 1) * 3), indices: number[] = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const u = (i / N) * 2 - 1, v = (j / N) * 2 - 1, k = (j * (N + 1) + i) * 3;
    positions[k] = Math.sign(u) * Math.pow(Math.abs(u), P) * R;
    positions[k + 1] = 0;
    positions[k + 2] = Math.sign(v) * Math.pow(Math.abs(v), P) * R;
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
    indices.push(a, c, b, b, c, d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);

  const W = waveTable();
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
  const uniforms = {
    uTime: { value: 0 },
    uWA: { value: W.map((w) => new THREE.Vector4(w.dx, w.dz, w.k, w.A)) },
    uWB: { value: W.map((w) => new THREE.Vector2(w.w, w.Q)) },
    tSky: { value: skyTex || white }, tRing: { value: (sun && sun.ring) || white }, tRip: { value: rippleTexture(256) },
    uSkyRot: { value: 0 }, uSkyI: { value: 1 }, uEnvI: { value: 1 }, uSunPow: { value: 2.5 },
    uSunDir: { value: sun ? sun.dir.clone() : new THREE.Vector3(0.5, 0.2, 0.8).normalize() },
    uSunCol: { value: sun ? sun.color.clone() : new THREE.Color(1, 1, 1) },
    uDeep: { value: new THREE.Color('#10343e') }, uCrest: { value: new THREE.Color('#3a7e79') },
    uSkyAvg: { value: new THREE.Color(0.5, 0.55, 0.6) },
    uShip: { value: new THREE.Vector4(0, 0, 0, 0) },
    uShipDim: { value: new THREE.Vector4(100, 20, 10, 0) },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.FrontSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.receiveShadow = false;
  mesh.castShadow = false;

  return {
    mesh, material, uniforms,
    update(t: number, ox = 0, oz = 0) {
      mesh.position.set(ox, 0, oz);
      uniforms.uTime.value = t;
    },
  };
}
