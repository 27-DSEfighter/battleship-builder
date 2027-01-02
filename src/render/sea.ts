// 海面波表與高度取樣：ocean.ts（頂點位移）、wake.ts、fx.ts（水柱基座）共用同一組波，確保特效貼在水面上

export const WIND = 0.46; // 風吹向 (+x, +z)
// first three = the swell that the hull rides (waveHeightAt); the rest are visual-only detail waves with
// non-harmonic lengths and directions spread around the wind so the crests never form parallel stripes
const LEN = [70, 41, 23, 10.7, 5.9, 3.1];
const OFF = [-38, -18, 0, 67, -61, 29].map((d) => (d * Math.PI) / 180);
const QSUM = 0.62, G = 9.81, HSCALE = 70;

export interface Wave { dx: number; dz: number; k: number; A: number; Q: number; w: number; }

export const WAVES: Wave[] = (() => {
  const kA = LEN.map(() => (2 * Math.PI) / HSCALE);
  const q = QSUM / kA.reduce((a, b) => a + b, 0);
  return LEN.map((L, i) => {
    const k = (2 * Math.PI) / L, a = WIND + OFF[i];
    return { dx: Math.cos(a), dz: Math.sin(a), k, A: L / HSCALE, Q: q, w: Math.sqrt(G * k) };
  });
})();

/** 以海面頂點相同的 3 組 Gerstner 波取樣高度（世界座標 y = 0 為靜水面）；以固定點迭代反解水平位移 */
export function waveHeightAt(x: number, z: number, t: number): number {
  let px = x, pz = z;
  for (let it = 0; it < 2; it++) {
    let dx = 0, dz = 0;
    for (let i = 0; i < 3; i++) {
      const w = WAVES[i];
      const c = Math.cos(w.k * (w.dx * px + w.dz * pz) - w.w * t);
      dx += w.Q * w.A * w.dx * c; dz += w.Q * w.A * w.dz * c;
    }
    px = x - dx; pz = z - dz;
  }
  let h = 0;
  for (let i = 0; i < 3; i++) {
    const w = WAVES[i];
    h += w.A * Math.sin(w.k * (w.dx * px + w.dz * pz) - w.w * t);
  }
  return h;
}
