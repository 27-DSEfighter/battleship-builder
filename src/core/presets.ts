import type { HullParams, Level, PartType, PlacedPart, ShipBlueprint } from './types';

type Row = [PartType, number, number, Level?];

const make = (name: string, hull: HullParams, rows: Row[]): ShipBlueprint => ({
  version: 1,
  name,
  hull,
  parts: rows.map(([type, gx, gz, level = 0], i): PlacedPart => ({ id: `p${i}`, type, gx, gz, level, rot: gz < 0 ? 2 : 0 })),
});

const HEAVY: Row[] = [
  ['turret_triple_380', 0, 9],
  ['barbette_tall', 0, 6],
  ['turret_triple_380', 0, 6, 1],
  ['bridge_std', 0, -1],
  ['funnel_boiler', 0, -5],
];

export const PRESETS: ShipBlueprint[] = [
  make('均衡巡洋艦', { length: 128, beam: 24, height: 10 }, [
    ['turret_twin_203', 0, 8],
    ['bridge_std', 0, 3],
    ['funnel_boiler', 0, -2],
    ['turret_twin_203', 0, -9],
    ['sec_gun_127', -2, 0], ['sec_gun_127', 2, 0],
    ['sec_gun_127', -2, -6], ['sec_gun_127', 2, -6],
  ]),
  make('船頭過重測試船', { length: 120, beam: 24, height: 12 }, HEAVY),
  make('頭重腳輕翻覆測試船', { length: 120, beam: 18, height: 12 }, HEAVY),
];

/** 編輯前先複製，避免改到內建資料 */
export const clonePreset = (i: number): ShipBlueprint => structuredClone(PRESETS[i]);
