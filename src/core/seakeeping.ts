/** 玩家與敵艦共用的航行、橫搖、進水與沉沒模型 */
import { wrapAngle } from './firingArc';
import { stepFlooding, type FloodSide } from './flooding';
import type { HullParams, ShipStats } from './types';

export interface SeaState {
  speed: number; yaw: number; roll: number; water: number; sink: number; trim: number;
  sinkPitch: number; sinkHeel: number; pitchDir: number; heelDir: number; pitchBias: number; heelBias: number;
  cause: FloodSide[]; capsized: boolean; foundering: boolean;
}

export const newSeaState = (yaw: number, speed: number, trim: number): SeaState => ({
  speed, yaw, trim, roll: 0, water: 0, sink: 0, sinkPitch: 0, sinkHeel: 0, pitchDir: 0, heelDir: 0,
  pitchBias: 0, heelBias: 0, cause: [], capsized: false, foundering: false,
});

/** 推進一步（直接修改 s）；水平位移由呼叫端依 speed／yaw 套用 */
export function stepShip(s: SeaState, stats: ShipStats, hull: HullParams, throttle: number, rudder: number, dt: number) {
  const flood = stepFlooding(s.water, stats, hull, s.roll + s.sinkHeel, s.yaw, s.trim + s.sinkPitch, dt, s.sink);
  s.water = flood.water;
  if (flood.immersion > 0.05) {
    if (Math.abs(flood.longitudinalBias) > Math.abs(s.pitchBias)) s.pitchBias = flood.longitudinalBias;
    if (Math.abs(flood.lateralBias) > Math.abs(s.heelBias)) s.heelBias = flood.lateralBias;
    if (!s.cause.length && flood.entrySides.length) s.cause = [...flood.entrySides];
  }
  if (flood.foundering && !s.foundering) {
    s.foundering = true;
    s.pitchDir = Math.abs(s.pitchBias) > 0.15 ? Math.sign(s.pitchBias) : Math.sign(s.trim || stats.lcg);
    s.heelDir = Math.abs(s.heelBias) > 0.15 ? Math.sign(s.heelBias) : Math.sign(s.roll || stats.heelRad || stats.tcg);
    s.cause = [];
    if (s.pitchDir > 0) s.cause.push('bow'); else if (s.pitchDir < 0) s.cause.push('stern');
    if (s.heelDir > 0) s.cause.push('port'); else if (s.heelDir < 0) s.cause.push('starboard');
  }
  const dead = s.capsized || s.foundering;
  const max = stats.maxSpeedMs / (1 + (2 * s.water) / stats.displacement);
  s.speed += ((dead ? 0 : stats.powerMW ? throttle * max : max) - s.speed) * Math.min(1, dt * 0.25);
  const turn = dead ? 0 : -rudder * (s.speed / (1.5 * hull.length)); // +舵 = 右轉
  s.yaw = wrapAngle(s.yaw + turn * dt);
  const force = s.speed * turn;
  if ((flood.gm <= 0 && Math.abs(force) > 0.3) || Math.abs(s.roll) > 1.05) s.capsized = true;
  const lean = s.capsized ? Math.sign(s.roll || 1) * 1.75 :
    flood.gm > 0 ? stats.heelRad - Math.atan((force * Math.max(0, stats.kg - flood.draft / 2)) / (9.8 * Math.max(0.3, flood.gm))) : -force * 0.8;
  s.roll += (Math.max(-1.75, Math.min(1.75, lean)) - s.roll) * Math.min(1, dt);
  if (s.foundering) {
    s.sink += dt * (0.8 + s.sink * 0.15);
    const tilt = 0.08 + Math.min(1, s.sink / Math.max(1, hull.height * 0.65)) * 0.48;
    const settle = Math.min(1, dt * 1.8);
    s.sinkPitch += (s.pitchDir * tilt - s.sinkPitch) * settle;
    s.sinkHeel += (s.heelDir * tilt * 0.82 - s.sinkHeel) * settle;
  }
  const y = -flood.draft * Math.max(0, Math.cos(s.roll + s.sinkHeel)) - s.sink;
  return { flood, turn, y };
}
