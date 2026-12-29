import { CATALOG } from './catalog';
import { findSlot } from './hullMath';
import { CELL_SIZE, type PlacedPart } from './types';

export const BINS = 180; // 每 2° 一格
const STEP = (Math.PI * 2) / BINS;

/** 正規化到 (-π, π] */
export const wrapAngle = (a: number) => a - Math.PI * 2 * Math.ceil((a - Math.PI) / (Math.PI * 2));
export const binYaw = (i: number) => wrapAngle(i * STEP);
export const isClear = (arc: boolean[], yaw: number) => arc[((Math.round(yaw / STEP) % BINS) + BINS) % BINS];

export const mountY = (parts: PlacedPart[], p: PlacedPart) =>
  p.level === 1 ? findSlot(parts, p)?.slot.baseY ?? 0 : 0;

/** [dx, dz, 寬, 深（格）, 頂高（公尺）] */
function blockers(p: PlacedPart): number[][] {
  if (p.type.startsWith('bridge')) return [[0, 0, 2, 2.75, 6], [0, 0.5, 1.25, 1, 10]];
  if (p.type === 'funnel_boiler' || p.type === 'turbine_high') return [[0, 0, 1.75, 2.75, 2], [0, 0, 1.3, 1.3, 12]];
  const d = CATALOG[p.type];
  return [[0, 0, d.w, d.d, d.height]];
}

/** 2D 射線與矩形（slab 法） */
function hitsRect(yaw: number, x: number, z: number, hx: number, hz: number) {
  let near = 0, far = Infinity;
  for (const [dir, c, h] of [[Math.sin(yaw), x, hx], [Math.cos(yaw), z, hz]]) {
    if (Math.abs(dir) < 1e-9) { if (Math.abs(c) >= h) return false; continue; }
    const a = (c - h) / dir, b = (c + h) / dir;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return far > near;
}

/** true = 該方向（船體局部偏航）可射擊 */
export function computeArc(parts: PlacedPart[], gun: PlacedPart): boolean[] {
  const gunY = mountY(parts, gun) + 2.5;
  const rects: number[][] = [];
  for (const p of parts) {
    if (p.id === gun.id) continue;
    for (const [dx, dz, w, d, h] of blockers(p)) {
      if (mountY(parts, p) + h <= gunY) continue;
      const [rx, rz] = [[dx, dz], [dz, -dx], [-dx, -dz], [-dz, dx]][p.rot];
      rects.push([
        (p.gx + rx - gun.gx) * CELL_SIZE, (p.gz + rz - gun.gz) * CELL_SIZE,
        ((p.rot % 2 ? d : w) * CELL_SIZE) / 2, ((p.rot % 2 ? w : d) * CELL_SIZE) / 2,
      ]);
    }
  }
  return Array.from({ length: BINS }, (_, i) => !rects.some(([x, z, hx, hz]) => hitsRect(binYaw(i), x, z, hx, hz)));
}

/** 只經由可射擊的角度轉向目標；走不到就停住 */
export function stepYaw(arc: boolean[], from: number, to: number, max: number): number {
  if (!isClear(arc, to)) return from;
  const short = wrapAngle(to - from);
  for (const diff of [short, short - Math.sign(short || 1) * Math.PI * 2]) {
    const n = Math.ceil(Math.abs(diff) / STEP);
    let ok = true;
    for (let i = 1; i <= n && ok; i++) ok = isClear(arc, from + (diff * i) / n);
    if (ok) return wrapAngle(from + Math.sign(diff) * Math.min(Math.abs(diff), max));
  }
  return from;
}

export const isGun = (p: PlacedPart) => CATALOG[p.type].isTurret;
