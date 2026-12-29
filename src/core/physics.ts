import { CATALOG } from './catalog';
import { findSlot } from './hullMath';
import { CELL_SIZE, type ShipBlueprint, type ShipStats } from './types';

const RHO = 1.025;          // 海水密度 t/m³
const CB = 0.55;            // 方形係數
const C_IT = 0.6;           // 水線面橫向慣性矩係數
const C_IL = 0.5;           // 水線面縱向慣性矩係數
const ADMIRALTY = 200;      // 遊戲平衡用（kW、節）
const DRIFT_KN = 1.5;
const MAX_VISUAL_TRIM = (8 * Math.PI) / 180;

export function computeStats(bp: ShipBlueprint): ShipStats {
  const { length: L, beam: B, height: H } = bp.hull;
  const hullMass = 0.25 * L * B * H;
  let mass = hullMass;
  let my = hullMass * 0.55 * H; // 相對龍骨的垂直力矩
  let mz = 0, mx = 0, powerMW = 0;

  for (const p of bp.parts) {
    const d = CATALOG[p.type];
    const baseY = p.level === 1 ? findSlot(bp.parts, p)?.slot.baseY ?? 0 : 0;
    mass += d.mass;
    my += d.mass * (H + baseY + d.cgY);
    mz += d.mass * p.gz * CELL_SIZE;
    mx += d.mass * p.gx * CELL_SIZE;
    powerMW += d.powerMW;
  }

  const volume = mass / RHO;
  const draft = mass / (RHO * CB * L * B);
  const freeboard = H - draft;
  const kb = 0.53 * draft;
  const bm = (C_IT * L * B ** 3) / 12 / volume;
  const kg = my / mass;
  const gm = kb + bm - kg;
  const lcg = mz / mass;
  const tcg = mx / mass;

  const gmL = Math.max(1, kb + (C_IL * B * L ** 3) / 12 / volume - kg);
  const trimRad = Math.atan(lcg / gmL);
  const visualTrimRad = Math.max(-MAX_VISUAL_TRIM, Math.min(MAX_VISUAL_TRIM, trimRad));
  const heelRad = gm > 0 ? Math.atan(tcg / gm) : 0; // gm<=0 的翻覆由試航模式處理

  const overloaded = freeboard < 1;
  let maxSpeedKn = DRIFT_KN;
  if (powerMW > 0) {
    maxSpeedKn = Math.cbrt((ADMIRALTY * powerMW * 1000) / mass ** (2 / 3));
    if (overloaded) maxSpeedKn *= 0.7;
  }

  return {
    displacement: mass, draft, freeboard, kb, bm, kg, gm, lcg, tcg,
    trimRad, visualTrimRad, heelRad, powerMW,
    maxSpeedKn, maxSpeedMs: maxSpeedKn * 0.5144,
    overloaded, capsizeRisk: gm <= 0,
  };
}
