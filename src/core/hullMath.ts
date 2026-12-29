import { footprint, rotatedSlots } from './catalog';
import { CELL_SIZE, type HullParams, type PlacedPart, type Rot, type ShipBlueprint, type SlotDef } from './types';

const EPS = 1e-6;

/** 甲板在縱向位置 z（公尺）的半寬；超出船身回傳 0 */
export function halfBeamAt(hull: HullParams, z: number): number {
  const u = (2 * z) / hull.length;
  if (Math.abs(u) > 1) return 0;
  let k = 1;
  if (u > 0.2) k = 1 - ((u - 0.2) / 0.8) ** 2;               // 尖艏
  else if (u < -0.4) k = 1 - 0.35 * ((-u - 0.4) / 0.6) ** 2; // 方艉
  return (hull.beam / 2) * k;
}

/** 以格為單位的矩形是否完全落在甲板內（半寬曲線為凹，檢查兩端即可） */
export function fitsOnDeck(hull: HullParams, gx: number, gz: number, w: number, d: number): boolean {
  const z0 = (gz - d / 2) * CELL_SIZE;
  const z1 = (gz + d / 2) * CELL_SIZE;
  const half = hull.length / 2;
  if (z0 < -half - EPS || z1 > half + EPS) return false;
  const edge = (Math.abs(gx) + w / 2) * CELL_SIZE;
  return edge <= Math.min(halfBeamAt(hull, z0), halfBeamAt(hull, z1)) + EPS;
}

/** 所有可用的 1x1 格中心（用於畫甲板網格） */
export function deckCells(hull: HullParams): { gx: number; gz: number }[] {
  const nx = Math.ceil(hull.beam / 2 / CELL_SIZE);
  const nz = Math.ceil(hull.length / 2 / CELL_SIZE);
  const cells: { gx: number; gz: number }[] = [];
  for (let ix = -nx; ix < nx; ix++)
    for (let iz = -nz; iz < nz; iz++) {
      const gx = ix + 0.5, gz = iz + 0.5;
      if (fitsOnDeck(hull, gx, gz, 1, 1)) cells.push({ gx, gz });
    }
  return cells;
}

/** level 1 零件所使用的插槽；沒有支撐則回傳 null */
export function findSlot(parts: PlacedPart[], p: PlacedPart): { parent: PlacedPart; slot: SlotDef } | null {
  const me = footprint(p.type, p.rot);
  for (const parent of parts) {
    if (parent.level !== 0) continue;
    for (const slot of rotatedSlots(parent.type, parent.rot)) {
      if (
        Math.abs(parent.gx + slot.dx - p.gx) < EPS &&
        Math.abs(parent.gz + slot.dz - p.gz) < EPS &&
        me.w <= slot.w && me.d <= slot.d
      ) return { parent, slot };
    }
  }
  return null;
}

/** 回傳 null 代表可放置，否則為原因（UI 用來決定綠／紅幽靈） */
export function placementError(hull: HullParams, parts: PlacedPart[], p: PlacedPart): string | null {
  if (!Number.isInteger(p.gx * 2) || !Number.isInteger(p.gz * 2)) return '座標須為 0.5 的倍數';
  const me = footprint(p.type, p.rot);
  const overlap = parts.some((o) => {
    if (o.id === p.id || o.level !== p.level) return false;
    const od = footprint(o.type, o.rot);
    return Math.abs(o.gx - p.gx) < (od.w + me.w) / 2 - EPS &&
           Math.abs(o.gz - p.gz) < (od.d + me.d) / 2 - EPS;
  });
  if (overlap) return '與其他零件重疊';
  if (p.level === 1) return findSlot(parts, p) ? null : '下方沒有合適插槽';
  return fitsOnDeck(hull, p.gx, p.gz, me.w, me.d) ? null : '超出船緣';
}

/** 左右對稱：中軸線上不產生鏡像 */
export function mirrorOf(p: PlacedPart, newId: string): PlacedPart | null {
  return Math.abs(p.gx) < EPS ? null : { ...p, id: newId, gx: -p.gx, rot: ((4 - p.rot) % 4) as Rot };
}

/** 移除零件時一併移除其插槽上的零件 */
export function removePart(parts: PlacedPart[], id: string): PlacedPart[] {
  return parts.filter((p) => p.id !== id && !(p.level === 1 && findSlot(parts, p)?.parent.id === id));
}

/** 船體尺寸改變後用來找出失效零件 */
export function validateBlueprint(bp: ShipBlueprint): string[] {
  return bp.parts.flatMap((p) => {
    const err = placementError(bp.hull, bp.parts, p);
    return err ? [`${p.id}: ${err}`] : [];
  });
}
