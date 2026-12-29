export const CELL_SIZE = 4; // 公尺
// 座標：Y=0 海平面、+Z 艦艏、+X 左舷、-X 右舷

export type PartType =
  | 'turret_twin_203' | 'turret_triple_380' | 'sec_gun_127'
  | 'barbette_tall' | 'bridge_std' | 'funnel_boiler'
  | 'turret_triple_410' | 'turret_twin_356' | 'turret_triple_155' | 'turret_twin_100' | 'aa_40mm'
  | 'torpedo_quad' | 'bridge_armored' | 'turbine_high' | 'funnel_small' | 'radar_mast';

export type GunGroup = 'heavy' | 'medium' | 'light' | 'torpedo';

export type Level = 0 | 1;

/** 偏航 = rot × 90°；0 朝艦艏、1 朝 +X、2 朝艦艉、3 朝 -X */
export type Rot = 0 | 1 | 2 | 3;

export interface HullParams { length: number; beam: number; height: number; }

/** gx/gz 為零件幾何中心（格），步進 0.5 */
export interface PlacedPart {
  id: string;
  type: PartType;
  gx: number;
  gz: number;
  level: Level;
  rot: Rot;
}

export interface ShipBlueprint {
  version: 1;
  name: string;
  hull: HullParams;
  parts: PlacedPart[];
}

/** level 1 插槽：dx/dz 為相對母零件中心的格偏移 */
export interface SlotDef { dx: number; dz: number; w: number; d: number; baseY: number; }

export interface PartDef {
  type: PartType;
  name: string;
  w: number;       // X 向格數
  d: number;       // Z 向格數
  mass: number;    // 噸
  cgY: number;     // 零件重心高於安裝面（公尺）
  height: number;  // 遮擋計算用高度（公尺）
  powerMW: number;
  isTurret: boolean;
  gun?: { group: GunGroup; range: number; reload: number; damage: number };
  slots: SlotDef[];
}

export interface ShipStats {
  displacement: number;  // 噸
  draft: number;
  freeboard: number;
  kb: number;
  bm: number;
  kg: number;
  gm: number;
  lcg: number;           // 公尺，+ 朝艦艏
  tcg: number;           // 公尺，+ 朝 +X
  trimRad: number;       // + 為艏沉
  visualTrimRad: number; // 限制 ±8°
  heelRad: number;       // + 為向 +X 側傾
  powerMW: number;
  maxSpeedKn: number;
  maxSpeedMs: number;
  overloaded: boolean;
  capsizeRisk: boolean;
}
