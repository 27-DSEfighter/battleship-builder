import * as THREE from 'three';
import { halfBeamAt } from './hullMath';
import type { HullParams, ShipStats } from './types';

export type FloodSide = 'bow' | 'stern' | 'port' | 'starboard';

export interface FloodingStep {
  water: number;
  draft: number;
  gm: number;
  immersion: number;
  foundering: boolean;
  entrySides: FloodSide[];
  /** 正值代表艦艏／左舷較深，負值代表艦艉／右舷較深。 */
  longitudinalBias: number;
  lateralBias: number;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/**
 * 依目前進水量與船體姿態推進一步。water 單位為噸。
 * 船體座標 +Z 為艦艏、+X 為左舷；trim 正值代表艦艏下沉，roll 正值代表左舷下沉。
 */
export function stepFlooding(
  water: number,
  s: ShipStats,
  hull: HullParams,
  roll: number,
  yaw: number,
  trim: number,
  dt: number,
  sinkOffset = 0,
): FloodingStep {
  const load = 1 + water / s.displacement;
  const rawDraft = s.draft * load;
  const draft = Math.min(rawDraft, hull.height);

  // 與 ShipEntity 的 YXZ 旋轉順序一致，計算甲板邊緣旋轉後的世界高度。
  // 將船舶原點下移到吃水位置，再檢查艏、艉、左舷、右舷是否低於海面。
  const originY = -draft * Math.max(0, Math.cos(roll)) - sinkOffset;
  const attitude = new THREE.Quaternion().setFromEuler(new THREE.Euler(trim, yaw, -roll, 'YXZ'));
  const point = new THREE.Vector3();
  const deckEdgeY = (x: number, z: number) =>
    originY + point.set(x, hull.height, z).applyQuaternion(attitude).y;

  // 沿左右舷各取樣整條甲板邊緣，避免艏部斜角進水時只檢查船頭中心而漏判。
  const depths: Record<FloodSide, number> = { bow: 0, stern: 0, port: 0, starboard: 0 };
  const samples = 48;
  for (let i = 0; i <= samples; i++) {
    const z = -hull.length / 2 + (hull.length * i) / samples;
    const halfBeam = halfBeamAt(hull, z);
    const portDepth = Math.max(0, -deckEdgeY(halfBeam, z));
    const starboardDepth = Math.max(0, -deckEdgeY(-halfBeam, z));
    depths.port = Math.max(depths.port, portDepth);
    depths.starboard = Math.max(depths.starboard, starboardDepth);
    if (z > hull.length * 0.2) depths.bow = Math.max(depths.bow, portDepth, starboardDepth);
    if (z < -hull.length * 0.2) depths.stern = Math.max(depths.stern, portDepth, starboardDepth);
  }
  const immersion = Math.max(...Object.values(depths));
  const threshold = Math.max(0.05, immersion * 0.75);

  const longitudinalTotal = depths.bow + depths.stern;
  const lateralTotal = depths.port + depths.starboard;
  const longitudinalBias = longitudinalTotal > 0.05
    ? clamp((depths.bow - depths.stern) / longitudinalTotal, -1, 1)
    : 0;
  const lateralBias = lateralTotal > 0.05
    ? clamp((depths.port - depths.starboard) / lateralTotal, -1, 1)
    : 0;
  const entrySides: FloodSide[] = [];
  if (depths.bow >= threshold && depths.bow > 0) entrySides.push('bow');
  if (depths.stern >= threshold && depths.stern > 0) entrySides.push('stern');
  // 船頭／船尾整體浸水時左右舷會同時變深；只有明顯偏向一舷才標示側面進水。
  if (lateralBias > 0.15 && depths.port >= threshold) entrySides.push('port');
  if (lateralBias < -0.15 && depths.starboard >= threshold) entrySides.push('starboard');

  const rate = immersion > 0
    ? Math.min(0.07, 0.025 * immersion) // 每秒進水量佔排水量的比例
    : -0.004;                           // 甲板邊緣露出水面時緩慢抽水
  const next = Math.max(0, water + rate * s.displacement * dt);
  const ratio = next / s.displacement;
  const nextRawDraft = s.draft * (1 + ratio);

  return {
    water: next,
    draft: Math.min(nextRawDraft, hull.height),
    gm: s.gm - 8 * ratio,               // 自由液面效應使穩度下降
    immersion,
    foundering: nextRawDraft >= hull.height * 0.98, // 預備浮力耗盡
    entrySides,
    longitudinalBias,
    lateralBias,
  };
}
