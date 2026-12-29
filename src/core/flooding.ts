import type { HullParams, ShipStats } from './types';

/** 依目前進水量與橫傾角推進一步。water 單位為噸 */
export function stepFlooding(water: number, s: ShipStats, hull: HullParams, roll: number, dt: number) {
  const load = 1 + water / s.displacement;
  const freeboard = hull.height - s.draft * load;
  const a = Math.abs(roll);
  // 甲板邊緣沒入水面的深度（公尺）
  const immersion = (hull.beam / 2) * Math.sin(a) - freeboard * Math.cos(a);
  const rate = immersion > 0
    ? Math.min(0.07, 0.025 * immersion) // 每秒進水量佔排水量的比例
    : -0.004;                           // 甲板露出水面時抽水
  const next = Math.max(0, water + rate * s.displacement * dt);
  const ratio = next / s.displacement;
  const draft = s.draft * (1 + ratio);
  return {
    water: next,
    draft: Math.min(draft, hull.height),
    gm: s.gm - 8 * ratio,               // 自由液面效應使穩度下降
    immersion,
    foundering: draft >= hull.height * 0.98, // 預備浮力耗盡
  };
}
