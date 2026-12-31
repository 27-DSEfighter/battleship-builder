export type BattleMode = 'practice' | 'endless' | 'daily';
export interface Vec { x: number; z: number; }
export interface Island extends Vec { r: number; }
export interface Enemy extends Vec {
  yaw: number; hp: number; speed: number; cool: number; reload: number; damage: number; side: 1 | -1;
  template: number; bias: { a: number; s: number }; seen: Vec; shots: number;
  flood: number; // 0–1，魚雷進水程度，會隨損管排水回復
}
export interface Salvo { from: Vec; to: Vec; damage: number; }

export const DAILY_WAVES = 5;
const GUN_RANGE = 550, KEEP = 380, SHELL_SPEED = 80;

/** mulberry32：固定種子亂數 */
export function createRng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 以 UTC 日期為種子，全球同一天同一張圖 */
export const dailySeed = (d = new Date()) => Number(d.toISOString().slice(0, 10).replaceAll('-', ''));

export function generateIslands(rng: () => number): Island[] {
  return Array.from({ length: 5 }, (_, i) => {
    const a = (i / 5) * Math.PI * 2 + rng(), d = 220 + rng() * 260;
    return { x: Math.sin(a) * d, z: Math.cos(a) * d, r: 25 + rng() * 30 };
  });
}

export function spawnWave(wave: number, rng: () => number, around: Vec, islands: Island[]): Enemy[] {
  return Array.from({ length: Math.min(1 + Math.floor((wave - 1) / 2), 4) }, () => {
    let x = 0, z = 0;
    for (let tries = 0; tries < 20; tries++) {
      const a = rng() * Math.PI * 2;
      x = around.x + Math.sin(a) * 650;
      z = around.z + Math.cos(a) * 650;
      if (!islands.some((i) => Math.hypot(i.x - x, i.z - z) < i.r + 60)) break;
    }
    return {
      x, z, yaw: Math.atan2(around.x - x, around.z - z),
      hp: 250 + wave * 60, speed: Math.min(8 + wave * 0.6, 15), cool: 6 + rng() * 4,
      reload: Math.max(8, 12 - wave * 0.4), damage: 18 + wave * 3,
      side: rng() < 0.5 ? 1 : -1, template: 0, flood: 0, seen: { x: 0, z: 0 }, shots: 0,
      // 首輪齊射必有明顯測距誤差
      bias: { a: (rng() < 0.5 ? -1 : 1) * (90 + rng() * 80), s: (rng() < 0.5 ? -1 : 1) * (30 + rng() * 40) },
    };
  });
}

/** 線段是否被島嶼擋住 */
export const blocked = (a: Vec, b: Vec, islands: Island[]) => islands.some((i) => {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((i.x - a.x) * dx + (i.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a.x + dx * t - i.x, a.z + dz * t - i.z) < i.r;
});

/** 移動一步；可開火時回傳齊射 */
export function stepEnemy(e: Enemy, player: Vec, vel: Vec, islands: Island[], dt: number, rng: () => number): Salvo | null {
  e.flood = Math.max(0, e.flood - dt / 25); // 全滿約 25 秒排清
  const speed = e.speed * (1 - 0.6 * e.flood);
  const dist = Math.hypot(player.x - e.x, player.z - e.z);
  const toward = Math.atan2(player.x - e.x, player.z - e.z);
  const clear = !blocked(e, player, islands);
  // 太遠接近、太近拉開、合適距離側舷對敵；視線被擋就繞行
  let want = toward;
  if (!clear) want += e.side * 1.1;
  else if (dist < KEEP - 80) want += Math.PI - e.side * 0.5;
  else if (dist < KEEP + 80) want += e.side * Math.PI / 2;
  // 避開島嶼
  let vx = Math.sin(want), vz = Math.cos(want);
  for (const i of islands) {
    const d = Math.hypot(e.x - i.x, e.z - i.z), margin = i.r + 90;
    if (d >= margin) continue;
    const push = (3 * (margin - d)) / 90;
    vx += ((e.x - i.x) / d) * push;
    vz += ((e.z - i.z) / d) * push;
  }
  const diff = Math.atan2(vx, vz) - e.yaw;
  const turn = Math.atan2(Math.sin(diff), Math.cos(diff));
  e.yaw += Math.max(-0.35 * dt, Math.min(0.35 * dt, turn));
  e.x += Math.sin(e.yaw) * speed * dt;
  e.z += Math.cos(e.yaw) * speed * dt;

  e.cool -= dt;
  if (e.cool > 0 || !clear || dist > GUN_RANGE) return null;
  e.cool = e.reload;
  // 預判：依飛行時間迭代修正目標點
  let to = { ...player };
  for (let k = 0; k < 3; k++) {
    const d = Math.min(Math.hypot(to.x - e.x, to.z - e.z), (SHELL_SPEED * SHELL_SPEED) / 9.8);
    const t = d / (SHELL_SPEED * Math.cos(0.5 * Math.asin((9.8 * d) / SHELL_SPEED ** 2)));
    to = { x: player.x + vel.x * t, z: player.z + vel.z * t };
  }
  // 觀測上一輪落點後修正；目標變速轉向會讓修正失準
  const change = Math.hypot(vel.x - e.seen.x, vel.z - e.seen.z);
  if (e.shots++) { e.bias.a *= 0.6; e.bias.s *= 0.6; }
  e.seen = { ...vel };
  e.bias.a += (rng() - 0.5) * (24 + change * 14);
  e.bias.s += (rng() - 0.5) * (12 + change * 8);
  const dir = Math.atan2(to.x - e.x, to.z - e.z);
  to.x += Math.sin(dir) * e.bias.a + Math.cos(dir) * e.bias.s;
  to.z += Math.cos(dir) * e.bias.a - Math.sin(dir) * e.bias.s;
  return { from: { x: e.x, z: e.z }, to, damage: e.damage };
}
