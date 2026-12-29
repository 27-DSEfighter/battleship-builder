import type { GunGroup, PartDef, PartType, Rot, SlotDef } from './types';

const def = (
  type: PartType, name: string, w: number, d: number, mass: number,
  cgY: number, height: number, extra: Partial<PartDef> = {},
): PartDef => ({ type, name, w, d, mass, cgY, height, powerMW: 0, isTurret: false, slots: [], ...extra });

const armed = (group: GunGroup, range: number, reload: number, damage: number) =>
  ({ isTurret: true, gun: { group, range, reload, damage } });

export const CATALOG: Record<PartType, PartDef> = {
  turret_twin_203: def('turret_twin_203', '雙聯 203mm 砲塔', 2, 2, 450, 2, 4, armed('medium', 600, 6, 120)),
  turret_triple_380: def('turret_triple_380', '三聯 380mm 砲塔', 2, 2, 1600, 2, 5, armed('heavy', 900, 11, 400)),
  sec_gun_127: def('sec_gun_127', '127mm 副砲', 1, 1, 80, 1.5, 3, armed('light', 380, 2.5, 40)),
  turret_triple_410: def('turret_triple_410', '三聯 410mm 砲塔', 2, 2, 2200, 2.2, 5, armed('heavy', 900, 15, 540)),
  turret_twin_356: def('turret_twin_356', '雙聯 356mm 砲塔', 2, 2, 1100, 2, 4.5, armed('heavy', 800, 9, 260)),
  turret_triple_155: def('turret_triple_155', '三聯 155mm 砲塔', 2, 2, 220, 1.8, 3.5, armed('medium', 500, 4, 105)),
  turret_twin_100: def('turret_twin_100', '雙聯 100mm 高平砲', 1, 1, 50, 1.3, 2.5, armed('light', 340, 1.8, 36)),
  aa_40mm: def('aa_40mm', '四聯 40mm 機砲', 1, 1, 15, 1, 2, armed('light', 220, 0.8, 16)),
  torpedo_quad: def('torpedo_quad', '四聯魚雷發射管', 1, 2, 60, 1, 2, armed('torpedo', 900, 20, 200)),
  bridge_armored: def('bridge_armored', '裝甲艦橋', 2, 3, 1600, 5, 10, { slots: [
    { dx: -0.5, dz: -1, w: 1, d: 1, baseY: 6 }, { dx: 0.5, dz: -1, w: 1, d: 1, baseY: 6 }] }),
  turbine_high: def('turbine_high', '高輸出渦輪', 2, 3, 850, 4, 12, { powerMW: 80 }),
  funnel_small: def('funnel_small', '輕型煙囪', 1, 2, 250, 4, 9, { powerMW: 18 }),
  radar_mast: def('radar_mast', '射控雷達（散布減少）', 1, 1, 30, 8, 14),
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
