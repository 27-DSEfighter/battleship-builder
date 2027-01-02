import * as THREE from 'three';
// @ts-ignore
import { surface, model } from '../../kit/look.js';
// @ts-ignore
import { rock } from '../../kit/look.js';

export interface IslandKit { cliffs: THREE.Group[]; rocks: THREE.Group[]; boulders: THREE.Group[]; }

/** preload the scanned rock models once; islands clone them (shares geometry and textures) */
export async function loadIslandKit(): Promise<IslandKit> {
  const [cliffA, cliffB, rocks, boulders] = await Promise.all([
    model('namaqualand_cliff_01', 64), model('rock_face_01', 46), model('coast_rocks_01', 30), model('rock_07', 6),
  ]);
  return { cliffs: [cliffA, cliffB], rocks: [rocks], boulders: [boulders] };
}

const moundMat = surface('rock_face_03', {
  metres: 8, bump: 1.5, tint: '#cfc8b8', rough: 1, vary: .3, key: 'islandRock',
  hook: {
    color: `{ float wet = smoothstep(2.6, 0.15, vWp.y + (vn(vWp.xz * .3) - .5) * 1.4); diffuseColor.rgb *= mix(1., .40, wet); float moss = smoothstep(.55, .8, vn(vWp.xz * .11 + 3.)) * smoothstep(3., 9., vWp.y); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.55, .68, .42), moss * .6); }`,
    rough: `roughnessFactor = mix(roughnessFactor, .22, smoothstep(2.6, 0.15, vWp.y + (vn(vWp.xz * .3) - .5) * 1.4));`,
  },
});
const sandMat = surface('coast_sand_01', { metres: 4, bump: 1.1, tint: '#c4b393', rough: 1, vary: .3, key: 'islandSand', hook: {
  color: `{ float wet = smoothstep(1.2, 0.0, vWp.y); diffuseColor.rgb *= mix(1., .55, wet); }`,
} });

let foamT = { value: 0 };
const foamMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  uniforms: { uT: foamT, uLit: { value: new THREE.Color(0.75, 0.8, 0.84) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: `uniform float uT; uniform vec3 uLit; varying vec2 vUv;
    float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
    void main(){
      float ang = vUv.x * 6.2832;
      float surge = 0.5 + 0.5 * sin(uT * 0.80 + ang * 0.9 + 1.3);
      float centre = 0.30 + 0.42 * surge;
      float band = smoothstep(0.20, 0.0, abs(vUv.y - centre));
      float f = n(vec2(vUv.x * 70.0, vUv.y * 7.0 - uT * 0.45)) * .6 + n(vec2(vUv.x * 160.0, vUv.y * 16.0 + uT * 0.3)) * .4;
      float a = band * (0.30 + 0.70 * f) + smoothstep(0.16, 0.0, vUv.y) * f * 0.45;
      a = clamp(a, 0., 1.) * smoothstep(1.0, 0.86, vUv.y) * 0.88;
      if (a < 0.004) discard;
      gl_FragColor = vec4(uLit * (0.78 + 0.25 * f), a);
    }`,
});

function foamRing(rIn: number, rOut: number, seg = 72) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(c * rIn, 0, s * rIn, c * rOut, 0, s * rOut);
    uv.push(i / seg, 0, i / seg, 1);
  }
  for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, foamMat);
  m.renderOrder = 3;
  return m;
}

export const setFoamLight = (k: number) => { foamMat.uniforms.uLit.value.setRGB(0.75 * k, 0.8 * k, 0.84 * k); };
export const tickFoam = (t: number) => { foamT.value = t; };

/** one island: sand spit, rock mound broken up by rock(), scanned cliffs and boulders half sunk, foam and wet dark rock at the foot */
export function buildIsland(kit: IslandKit | null, x: number, z: number, r: number, seed: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const rnd = (k: number) => { const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };

  // sand spit just above the waterline
  const sand = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.06, r * 1.22, 2.2, 40, 1).translate(0, -0.55, 0), sandMat);
  sand.receiveShadow = true;
  g.add(sand);

  // rock mound: cone grid pushed around by noise, then rock() breaks it into blocks and ledges
  const h = r * (0.62 + rnd(1) * 0.35);
  const geo = new THREE.CylinderGeometry(r * 0.22, r * 1.02, h, 40, 12, false).translate(0, h / 2 - 2.5, 0);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i), py = p.getY(i), pz = p.getZ(i), a = Math.atan2(pz, px), rr = Math.hypot(px, pz);
    const n = Math.sin(a * 3 + seed) * 0.5 + Math.sin(a * 5 + seed * 2.1 + py * 0.08) * 0.3 + Math.sin(a * 9 + seed * 0.7) * 0.2;
    const k = 1 + n * 0.22 * (1 - Math.max(0, py) / (h + 0.01)) + (rnd(i) - 0.5) * 0.06;
    p.setXYZ(i, px * k, py + Math.sin(a * 4 + seed) * h * 0.06 * (rr / r), pz * k);
  }
  geo.computeVertexNormals();
  rock(geo, { size: Math.max(4, r * 0.17), depth: Math.max(1.5, r * 0.075), flat: 0.62, seed });
  const mound = new THREE.Mesh(geo, moundMat);
  mound.castShadow = mound.receiveShadow = true;
  g.add(mound);

  // scanned cliffs and boulders around the foot (half sunk, turned and scaled a little differently)
  if (kit) {
    const nC = 2 + Math.floor(rnd(2) * 2);
    for (let i = 0; i < nC; i++) {
      const src = kit.cliffs[i % kit.cliffs.length];
      const c = src.clone(true);
      const a = rnd(10 + i) * Math.PI * 2, d = r * (0.34 + rnd(20 + i) * 0.26), s = (r / 34) * (0.75 + rnd(30 + i) * 0.5);
      c.position.set(Math.cos(a) * d, -h * 0.28 * s, Math.sin(a) * d);
      c.rotation.y = rnd(40 + i) * Math.PI * 2;
      c.scale.setScalar(s);
      g.add(c);
    }
    for (let i = 0; i < 2; i++) {
      const c = kit.rocks[0].clone(true);
      const a = rnd(50 + i) * Math.PI * 2, s = (r / 34) * (0.8 + rnd(60 + i) * 0.5);
      c.position.set(Math.cos(a) * r * 0.9, -1.2, Math.sin(a) * r * 0.9);
      c.rotation.y = rnd(70 + i) * Math.PI * 2;
      c.scale.setScalar(s);
      g.add(c);
    }
    for (let i = 0; i < 7; i++) {
      const c = kit.boulders[0].clone(true);
      const a = rnd(80 + i) * Math.PI * 2, d = r * (1.02 + rnd(90 + i) * 0.3), s = 0.5 + rnd(100 + i) * 1.6;
      c.position.set(Math.cos(a) * d, -0.6 * s, Math.sin(a) * d);
      c.rotation.y = rnd(110 + i) * Math.PI * 2;
      c.scale.setScalar(s);
      g.add(c);
    }
  }
  // foam ring where the sea meets the rock, wet dark rock below it comes from the mound shader
  const ring = foamRing(r * 0.92, r * 1.42);
  ring.position.y = 0.32;
  g.add(ring);
  return g;
}
