import type { PartDef, PartType, Rot, SlotDef } from './types';

const def = (
  type: PartType, name: string, w: number, d: number, mass: number,
  cgY: number, height: number, extra: Partial<PartDef> = {},
): PartDef => ({ type, name, w, d, mass, cgY, height, powerMW: 0, isTurret: false, slots: [], ...extra });

export const CATALOG: Record<PartType, PartDef> = {
  turret_twin_203: def('turret_twin_203', '雙聯 203mm 砲塔', 2, 2, 450, 2, 4, { isTurret: true }),
  turret_triple_380: def('turret_triple_380', '三聯 380mm 砲塔', 2, 2, 1600, 2, 5, { isTurret: true }),
  sec_gun_127: def('sec_gun_127', '127mm 副砲', 1, 1, 80, 1.5, 3, { isTurret: true }),
  barbette_tall: def('barbette_tall', '高砲座', 2, 2, 500, 2, 3.5, {
    slots: [{ dx: 0, dz: 0, w: 2, d: 2, baseY: 3.5 }],
  }),
  bridge_std: def('bridge_std', '標準艦橋', 2, 3, 900, 5, 10, {
    slots: [
      { dx: -0.5, dz: -1, w: 1, d: 1, baseY: 6 },
      { dx: 0.5, dz: -1, w: 1, d: 1, baseY: 6 },
    ],
  }),
  funnel_boiler: def('funnel_boiler', '煙囪鍋爐', 2, 3, 600, 5, 12, { powerMW: 45 }),
};

/** 旋轉後的佔格 */
export function footprint(type: PartType, rot: Rot) {
  const { w, d } = CATALOG[type];
  return rot % 2 ? { w: d, d: w } : { w, d };
}

/** 插槽隨母零件旋轉 */
export function rotatedSlots(type: PartType, rot: Rot): SlotDef[] {
  return CATALOG[type].slots.map((s) => {
    const [dx, dz] = [[s.dx, s.dz], [s.dz, -s.dx], [-s.dx, -s.dz], [-s.dz, s.dx]][rot];
    return { ...s, dx, dz, w: rot % 2 ? s.d : s.w, d: rot % 2 ? s.w : s.d };
  });
}
