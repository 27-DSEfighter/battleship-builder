import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { stepShip, type SeaState } from '../core/seakeeping';
import { createShell } from '../render/shell';
import { CATALOG } from '../core/catalog';
import { sfx } from '../render/audio';
import type { Fx } from '../render/fx';
import { computeArc, isClear, isGun, stepYaw, wrapAngle } from '../core/firingArc';
import { stepFlooding, type FloodSide } from '../core/flooding';
import type { HullParams, GunGroup, ShipBlueprint, ShipStats } from '../core/types';
import { bindBuildInput } from '../input/inputManager';
import type { ShipEntity } from '../render/shipEntity';
import { createBattle } from './battle';
import { createSailHud, GUN_GROUPS } from '../ui/hudSail';
import type { IslandKit } from '../render/island';
import { makeBuoy } from '../render/buoy';
import { waveHeightAt } from '../render/sea';

export interface SailEnv {
  islandKit?: IslandKit | null;
  spray?: any; wake?: any;
  audio?: (dt: number, speedRatio: number, throttle: number, sailing: boolean, power: boolean) => void;
}

const G = 9.8;

/** 砲管口徑（公尺），只用於水柱大小分級，不影響任何數值 */
/** 各零件的實際砲管口徑（公尺），只用於特效分級（水柱、砲口火焰、震波），不影響任何數值 */
const CAL_M: Partial<Record<string, number>> = {
  turret_triple_410: 0.41, turret_triple_380: 0.38, turret_twin_356: 0.356, turret_twin_203: 0.203,
  turret_triple_155: 0.155, sec_gun_127: 0.127, turret_twin_100: 0.1, aa_40mm: 0.04,
};

interface Gun { type: GunGroup; turret: THREE.Object3D; barrels: THREE.Object3D; arc: boolean[]; base: number; yaw: number; cool: number; reload: number; range: number; damage: number; cal: number; }

export function createSail(
  canvas: HTMLElement, scene: THREE.Scene, camera: THREE.Camera, controls: OrbitControls,
  ship: ShipEntity, fx: Fx, dock: { blueprint(): ShipBlueprint; setActive(v: boolean): void }, env: SailEnv = {},
) {
  let clock = 0;
  let active = false, capsized = false;
  let speed = 0, yaw = 0, throttle = 0, rudder = 0, roll = 0, score = 0;
  let stats: ShipStats;
  let hull: HullParams;
  let water = 0, sink = 0, trim = 0, foundering = false;
  let sinkPitch = 0, sinkHeel = 0, sinkPitchDirection = 0, sinkHeelDirection = 0;
  let recordedPitchBias = 0, recordedHeelBias = 0, floodCause: FloodSide[] = [];
  let guns: Gun[] = [];
  let length = 100;
  let bearing = 0, range = 300;
  let selected: GunGroup | undefined;
  const world = new THREE.Group();
  world.visible = false;
  scene.add(world);

  const sphere = new THREE.SphereGeometry(1, 8, 6);
  const basic = (color: string) => new THREE.MeshBasicMaterial({ color });
  const shellMat = basic('#ffd25a'), buoyMat = basic('#ff5a36');
  const buoys = [[60, 260], [-330, 200], [480, -220]].map(([x, z]) => {
    const m = makeBuoy();
    m.position.set(x, 0, z);
    world.add(m);
    return m;
  });
  void buoyMat;
  // 只顯示方位，不顯示落點
  const marker = new THREE.Mesh(new THREE.BoxGeometry(1, 0.3, 60).translate(0, 0, 110), basic('#f2b632'));
  world.add(marker);

  const shells: { mesh: THREE.Mesh; v: THREE.Vector3; damage: number; from: THREE.Vector3; torpedo: boolean; calibre: number }[] = [];
  const flashMat = basic('#ff8c1a');
  const effects: { mesh: THREE.Mesh; life: number; grow: number }[] = [];
  let report = '', capsizeTimer = 0;
  function effect(geometry: THREE.BufferGeometry, material: THREE.Material, pos: THREE.Vector3, size: THREE.Vector3, grow: number) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(pos);
    mesh.scale.copy(size);
    world.add(mesh);
    effects.push({ mesh, life: 0.8, grow });
  }
  let foamTimer = 0;
  function spawnFoam(x: number, z: number) {
    fx.wake(new THREE.Vector3(x, 1, z));
  }

  const battle = createBattle(scene, fx, env.islandKit ?? null);
  let accuracy = 1, smokeTimer = 0;
  const stackNodes: THREE.Object3D[] = [];
  const propellers: THREE.Object3D[] = [];
  /** degrees per second of the screws at full speed: a fixed pitch screw turns with shaft speed, so spin follows the ship's speed */
  const PROP_SPIN_FULL = 520;
  let hp = 0;
  function restart() {
    hp = Math.round(stats.displacement / 8); // 耐久隨排水量
    const mode = hud.mode();
    battle.start(mode);
    buoys.forEach((b) => (b.visible = mode === 'practice'));
  }

  function enter() {
    const bp = dock.blueprint();
    dock.setActive(false);
    stats = ship.rebuild(bp);
    length = bp.hull.length;
    hull = { ...bp.hull };
    water = sink = sinkPitch = sinkHeel = 0;
    sinkPitchDirection = sinkHeelDirection = recordedPitchBias = recordedHeelBias = 0;
    floodCause = [];
    foundering = false;
    trim = stats.visualTrimRad;
    speed = yaw = throttle = rudder = roll = score = capsizeTimer = 0;
    report = '';
    capsized = false;
    bearing = 0;
    range = 300;
    selected = undefined;
    camera.position.set(0, 75, -190); // 追尾視角：畫面右邊就是右舵方向
    controls.target.set(0, 0, 0);
    buoys.forEach((b) => (b.visible = true));
    guns = bp.parts.filter(isGun).flatMap((p) => {
      const root = ship.getObjectByProperty('name', `part:${p.id}`);
      const turret = root?.getObjectByName('turret'), barrels = root?.getObjectByName('barrels');
      if (!turret || !barrels) return [];
      const arc = computeArc(bp.parts, p);
      const base = (p.rot * Math.PI) / 2;
      let start = wrapAngle(base);
      for (let k = 0; k <= 90 && !isClear(arc, start); k++) start = wrapAngle(base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 45));
      turret.rotation.y = start - base;
      return [{ type: CATALOG[p.type].gun!.group, turret, barrels, arc, base, yaw: start, cool: 0, reload: CATALOG[p.type].gun!.reload, range: CATALOG[p.type].gun!.range, damage: CATALOG[p.type].gun!.damage, cal: CAL_M[p.type] ?? 0.2 }];
    });
    world.visible = active = true;
    hud.setSailing(true);
    hud.setRange(range);
    accuracy = bp.parts.some((p) => p.type === 'radar_mast') ? 0.6 : 1;

    // smoke leaves from each funnel mouth: read the 'stack' node of every powered part (fallback = the old part-centre + 12 m)
    stackNodes.length = 0;
    for (const p of bp.parts) {
      if (!CATALOG[p.type].powerMW) continue;
      const root = ship.getObjectByProperty('name', `part:${p.id}`);
      let found = false;
      root?.traverse((o) => { if (o.name === 'stack') { stackNodes.push(o); found = true; } });
      if (!found) stackNodes.push({ getWorldPosition: (v: THREE.Vector3) => v.set(p.gx * 4, bp.hull.height + 12, p.gz * 4) } as THREE.Object3D);
    }
    propellers.length = 0;
    ship.traverse((o) => { if (o.name === 'propeller') propellers.push(o); });
    restart();
  }

  function exit() {
    world.visible = active = false;
    battle.clear();
    fx.clear();
    env.wake?.clear();
    shells.splice(0).forEach((s) => world.remove(s.mesh));
    effects.splice(0).forEach((e) => world.remove(e.mesh));
    ship.position.set(0, 0, 0);
    camera.position.set(130, 90, 130);
    controls.target.set(0, 0, 0);
    dock.setActive(true);
    hud.setSailing(false);
  }

  /** 觀測員回報：落點相對最近浮標的偏差（只在 200 m 內回報） */
  function spot(from: THREE.Vector3, at: THREE.Vector3) {
    const gap = (b: THREE.Object3D) => Math.hypot(b.position.x - at.x, b.position.z - at.z);
    const t = [...buoys, ...battle.targets()].filter((b) => b.visible).sort((a, b) => gap(a) - gap(b))[0];
    if (!t || gap(t) > 200) return '';
    const ux = t.position.x - from.x, uz = t.position.z - from.z, len = Math.hypot(ux, uz);
    const px = at.x - from.x, pz = at.z - from.z;
    const along = (px * ux + pz * uz) / len - len;
    const side = (pz * ux - px * uz) / len; // 正值 = 偏右
    const r = Math.abs(along) < 10 ? '距離正好' : `${along < 0 ? '近了' : '遠了'} ${Math.abs(along).toFixed(0)} m`;
    const l = Math.abs(side) < 10 ? '方位正好' : `偏${side > 0 ? '右' : '左'} ${Math.abs(side).toFixed(0)} m`;
    return `觀測：${r}，${l}`;
  }

  /** type 未指定時所有就緒砲塔齊射 */
  function fire(type?: GunGroup) {
    if (!active || capsized || foundering) return;
    if (type) selected = type;
    else selected = undefined;
    ship.updateMatrixWorld();
    const want = wrapAngle(bearing - yaw);
    for (const g of guns) {
      if ((type && g.type !== type) || g.cool > 0 || range > g.range) continue;
      if (!isClear(g.arc, want) || Math.abs(wrapAngle(want - g.yaw)) > 0.06) continue;
      const V0 = Math.sqrt(g.range * G);
      g.barrels.rotation.x = -0.5 * Math.asin(Math.min(1, (G * range) / (V0 * V0)));
      g.barrels.updateMatrixWorld(true);
      const count = g.barrels.children.length; // 每根砲管一發
      for (const barrel of g.barrels.children) {
        // fire point = the muzzle node at the bore end (falls back to the old rule for models without one)
        const muzzle = barrel.getObjectByName('muzzle');
        const from = muzzle ? muzzle.getWorldPosition(new THREE.Vector3()) : g.barrels.localToWorld(new THREE.Vector3(barrel.position.x, 0, barrel.position.z * 2));
        // 每發各自散布：射距 ±1.5%、方位 ±0.3°
        const d = range * (1 + (Math.random() - 0.5) * 0.03 * accuracy);
        const dir = g.yaw + yaw + (Math.random() - 0.5) * 0.0105 * accuracy;
        const elev = 0.5 * Math.asin(Math.min(1, (G * d) / (V0 * V0)));
        const vh = V0 * Math.cos(elev), t = Math.max(0.1, d / vh);
        const mesh = createShell();
        mesh.position.copy(from);
        mesh.scale.setScalar(g.damage > 200 ? 1.1 : 0.8);
        world.add(mesh);
        const torpedo = g.type === 'torpedo';
        const v = torpedo ? new THREE.Vector3(Math.sin(dir) * 35, 0, Math.cos(dir) * 35)
          : new THREE.Vector3(Math.sin(dir) * vh, (0.5 * G * t * t - from.y) / t, Math.cos(dir) * vh);
        if (torpedo) from.y = mesh.position.y = 0.8;
        shells.push({ mesh, damage: Math.round(g.damage / count), from, torpedo, calibre: g.cal, v });
      }
      g.cool = g.reload;
      if (g.type !== 'torpedo') {
        const size = Math.min(1, g.damage / 450);
        const first = g.barrels.children[0];
        const mz = first?.getObjectByName('muzzle');
        const fp = mz ? mz.getWorldPosition(new THREE.Vector3()) : g.barrels.localToWorld(new THREE.Vector3(0, 0, 7));
        // muzzle flash / shock smoke / sea shockwave scale with the real bore; the flame aims along the barrel
        const dir = first ? new THREE.Vector3(0, 0, 1).applyQuaternion(first.getWorldQuaternion(new THREE.Quaternion())) : undefined;
        fx.flash(fp, g.cal, dir, waveHeightAt(fp.x, fp.z, clock));
        fx.shake(size * 0.9);
        sfx.gun(size);
      }
    }
  }

  const commands = {
    setThrottle(delta: number) { throttle = Math.max(-0.25, Math.min(1, throttle + delta)); },
    stop() { throttle = 0; },
    setRudder(v: number) { rudder = v; },
    setRange(m: number) { range = Math.max(100, Math.min(900, m)); hud.setRange(range); },
    setAimPoint(x: number, y: number) { // 只取方位
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
      const p = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      if (p) bearing = Math.atan2(p.x - ship.position.x, p.z - ship.position.z);
    },
    fireSalvo: fire,
  };

  const touch = !matchMedia('(pointer: fine)').matches; // 觸控：射擊方位跟著視角

  const hud = createSailHud({
    toggle: () => (active ? exit() : enter()),
    throttle: commands.setThrottle,
    stop: commands.stop,
    rudder: commands.setRudder,
    range: commands.setRange,
    fire: commands.fireSalvo,
  });
  const noop = () => {};
  bindBuildInput(canvas, {
    hover: (x, y) => { if (active && !touch) commands.setAimPoint(x, y); },
    tap: (x, y) => {
      if (!active || touch) return;
      commands.setAimPoint(x, y);
      if (matchMedia('(pointer: fine)').matches) fire(selected);
    },
    rotate: noop, toggleMirror: noop, undo: noop,
  });
  addEventListener('keydown', (e) => {
    if (!active) return;
    const k = e.key.toLowerCase();
    if (k === 'q') commands.setRange(range - 10);
    if (k === 'e') commands.setRange(range + 10);
    if (e.repeat) return;
    if (k === 'w') commands.setThrottle(0.25);
    if (k === 's') commands.setThrottle(-0.25);
    if (k === 'x') commands.stop();
    if (k === 'a') commands.setRudder(-1);
    if (k === 'd') commands.setRudder(1);
    const group = GUN_GROUPS[Number(k) - 1];
    if (group) fire(group[0]);
    if (k === ' ') { e.preventDefault(); fire(); }
  });
  addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if ((k === 'a' && rudder < 0) || (k === 'd' && rudder > 0)) commands.setRudder(0);
  });
  addEventListener('blur', () => commands.setRudder(0));

  return {
    /** 供海面著色器取用：船位、偏航、航速比、船體尺寸 */
    shipInfo() {
      if (!active || !stats || !hull) return { x: ship.position.x, z: ship.position.z, yaw, speed: 0, length: 100, beam: 20, height: 10, sailing: false };
      const maxS = Math.max(0.1, stats.maxSpeedMs);
      return { x: ship.position.x, z: ship.position.z, yaw, speed: Math.min(1, Math.abs(speed) / maxS), length, beam: hull.beam, height: hull.height, sailing: true };
    },
    update(dt: number) {
      clock += dt;
      if (!active) { env.audio?.(dt, 0, 0, false, false); return; }
      if (touch) bearing = Math.atan2(controls.target.x - camera.position.x, controls.target.z - camera.position.z);
      const sea: SeaState = { speed, yaw, roll, water, sink, trim, sinkPitch, sinkHeel, capsized, foundering,
        pitchDir: sinkPitchDirection, heelDir: sinkHeelDirection, pitchBias: recordedPitchBias, heelBias: recordedHeelBias, cause: floodCause };
      const { flood, turn, y } = stepShip(sea, stats, hull, throttle, rudder, dt);
      ({ speed, yaw, roll, water, sink, sinkPitch, sinkHeel, capsized, foundering } = sea);
      // propellers turn with shaft speed (follows actual ship speed, so they stop when the ship is stopped or sinking)
      if (propellers.length && !capsized && !foundering) {
        const spin = (speed / Math.max(0.1, stats.maxSpeedMs)) * PROP_SPIN_FULL * dt;
        for (const pr of propellers) pr.rotation.z += spin;
      }
      sinkPitchDirection = sea.pitchDir; sinkHeelDirection = sea.heelDir;
      recordedPitchBias = sea.pitchBias; recordedHeelBias = sea.heelBias; floodCause = sea.cause;
      const before = ship.position.clone();
      ship.position.x += Math.sin(yaw) * speed * dt;
      ship.position.z += Math.cos(yaw) * speed * dt;
      ship.position.y = y;
      ship.rotation.set(trim + sinkPitch, yaw, -(roll + sinkHeel));

      if (battle.aground(ship.position.x, ship.position.z)) { // 觸島：退回並停車
        ship.position.x = before.x;
        ship.position.z = before.z;
        speed *= -0.3;
        throttle = 0;
      }
      const damage = battle.update(dt, ship.position,
        { x: Math.sin(yaw) * speed, z: Math.cos(yaw) * speed }, length, yaw);
      if (damage && !foundering) {
        hp -= damage;
        report = `中彈！損失 ${damage}`;
        fx.shake(1.5);
        sfx.hit();
        // fire starts where the shell struck, on the deck: the hit point is clamped onto the deck surface inside the deck edge
        const hp0 = battle.lastHit();
        const lp = hp0 ? ship.worldToLocal(hp0.clone()) : new THREE.Vector3((Math.random() - 0.5) * hull.beam * 0.7, 0, (Math.random() - 0.5) * length * 0.7);
        lp.x = Math.max(-hull.beam * 0.42, Math.min(hull.beam * 0.42, lp.x));
        lp.z = Math.max(-length * 0.44, Math.min(length * 0.44, lp.z));
        lp.y = Math.max(lp.y, hull.height - 0.3);
        const hitAt = ship.localToWorld(lp);
        fx.sparks(hitAt);
        fx.fire(hitAt, ship, 9 + Math.random() * 5, 1);
        effect(sphere, flashMat, ship.position.clone().setY(8), new THREE.Vector3(5, 5, 5), 15);
        if (hp <= 0) {
          foundering = true;
          sinkPitchDirection = Math.random() < 0.5 ? 1 : -1;
          floodCause = [sinkPitchDirection > 0 ? 'bow' : 'stern'];
        }
      }
      const delta = ship.position.clone().sub(before).setY(0);
      // 鏡頭跟著艦艏轉
      camera.position.sub(controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn * dt).add(controls.target).add(delta);
      controls.target.set(ship.position.x, 0, ship.position.z);

      foamTimer += dt;
      if (Math.abs(speed) > 1 && foamTimer > 0.15) {
        foamTimer = 0;
        spawnFoam(ship.position.x - Math.sin(yaw) * length / 2, ship.position.z - Math.cos(yaw) * length / 2);
      }

      for (const g of guns) {
        g.cool -= dt;
        g.yaw = stepYaw(g.arc, g.yaw, wrapAngle(bearing - yaw), dt * 0.8);
        g.turret.rotation.y = wrapAngle(g.yaw - g.base);
      }

      for (let i = shells.length - 1; i >= 0; i--) {
        const s = shells[i];
        if (!s.torpedo) s.v.y -= G * dt;
        else fx.wake(s.mesh.position);
        s.mesh.position.addScaledVector(s.v, dt);
        s.mesh.lookAt(s.mesh.position.clone().add(s.v));
        const struck = battle.hit(s.mesh.position, s.damage, s.torpedo);
        if (struck) {
          if (struck === 'enemy') {
            report = s.torpedo ? `魚雷命中！傷害 ${s.damage}，敵艦進水` : `命中敵艦！傷害 ${s.damage}`;
            fx.sparks(s.mesh.position);
            sfx.hit();
            effect(sphere, flashMat, s.mesh.position, new THREE.Vector3(4, 4, 4), 14);
          }
          world.remove(s.mesh);
          shells.splice(i, 1);
          continue;
        }
        const hit = buoys.find((b) => b.visible && s.mesh.position.y < 14 &&
          Math.hypot(b.position.x - s.mesh.position.x, b.position.z - s.mesh.position.z) < 18);
        if (hit) {
          hit.visible = false;
          fx.sparks(s.mesh.position);
          sfx.hit();
          score++;
          report = `命中！距離 ${Math.hypot(hit.position.x - s.from.x, hit.position.z - s.from.z).toFixed(0)} m，傷害 ${s.damage}`;
          effect(sphere, flashMat, s.mesh.position, new THREE.Vector3(6, 6, 6), 20);
        }
        if (hit || s.mesh.position.y <= 0 || (s.torpedo && s.mesh.position.distanceTo(s.from) > 700)) {
          if (!hit) {
            // water column sits on the wave surface at the actual touch point, size follows the calibre
            const wy = waveHeightAt(s.mesh.position.x, s.mesh.position.z, clock);
            fx.splash(s.mesh.position, s.calibre, wy);
            sfx.splash();
          }
          if (!hit) report = spot(s.from, s.mesh.position) || report;
          world.remove(s.mesh);
          shells.splice(i, 1);
        }
      }

      for (let i = effects.length - 1; i >= 0; i--) {
        const e = effects[i];
        e.life -= dt;
        e.mesh.scale.x = e.mesh.scale.z += e.grow * dt;
        if (e.life <= 0) { world.remove(e.mesh); effects.splice(i, 1); }
      }
      if (sink > hull.height + 25 && (capsizeTimer += dt) > 2) { // 沉沒後回到起點
        capsized = foundering = false;
        speed = yaw = throttle = rudder = roll = water = sink = capsizeTimer = 0;
        sinkPitch = sinkHeel = sinkPitchDirection = sinkHeelDirection = 0;
        recordedPitchBias = recordedHeelBias = 0;
        floodCause = [];
        trim = stats.visualTrimRad;
        restart();
        camera.position.sub(controls.target);
        controls.target.set(0, 0, 0);
        ship.position.set(0, -stats.draft, 0);
      }
      if ((smokeTimer += dt) > 0.2 && !foundering) {
        smokeTimer = 0;
        const vel = new THREE.Vector3(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
        for (const st of stackNodes) fx.smoke(st.getWorldPosition(new THREE.Vector3()), vel);
      }
      // wake ribbon, bow spray, engine and sea sound
      env.wake?.update(dt, clock, { x: ship.position.x, z: ship.position.z, yaw, speed: foundering ? speed * 0.2 : speed, length, beam: hull.beam, sailing: true });
      // buoys ride the same swell as the ship: heave from the wave height, pitch and roll from the local slope
      for (const b of buoys) {
        if (!b.visible) continue;
        const bx = b.position.x, bz = b.position.z;
        const hx = waveHeightAt(bx + 1.6, bz, clock) - waveHeightAt(bx - 1.6, bz, clock);
        const hz = waveHeightAt(bx, bz + 1.6, clock) - waveHeightAt(bx, bz - 1.6, clock);
        b.position.y = waveHeightAt(bx, bz, clock) + 0.12;
        b.rotation.x = -Math.atan2(hz, 3.2) * 0.9;
        b.rotation.z = Math.atan2(hx, 3.2) * 0.9;
        const rm = b.userData.ringMat as THREE.ShaderMaterial | undefined;
        if (rm) rm.uniforms.uT.value = clock;
      }
      // sinking / capsized: bubbles boiling around the hull, debris floating up
      if ((foundering || capsized) && sink < hull.height + 20) fx.sink(ship.position.x, ship.position.z, yaw, length, hull.beam, dt);
      if (env.spray && Math.abs(speed) > 1.2) {
        const sp = Math.abs(speed), maxS = Math.max(0.1, stats.maxSpeedMs), amount = Math.min(1, (sp / maxS) ** 2 * 1.1);
        const vx = Math.sin(yaw) * speed, vz = Math.cos(yaw) * speed, side = Math.random() < 0.5 ? 1 : -1;
        env.spray.emit({ x: ship.position.x + Math.sin(yaw) * length * 0.44 + Math.cos(yaw) * side * hull.beam * 0.2, y: 0.5, z: ship.position.z + Math.cos(yaw) * length * 0.44 - Math.sin(yaw) * side * hull.beam * 0.2 },
          { x: vx * 0.55 + Math.cos(yaw) * side * (1.2 + sp * 0.35), y: 1.0 + sp * 0.3, z: vz * 0.55 - Math.sin(yaw) * side * (1.2 + sp * 0.35) }, amount * 0.9);
        env.spray.emit({ x: ship.position.x - Math.sin(yaw) * length * 0.54, y: 0.3, z: ship.position.z - Math.cos(yaw) * length * 0.54 }, { x: vx * 0.22, y: 0.45, z: vz * 0.22 }, amount * 0.25);
      }
      env.audio?.(dt, Math.abs(speed) / Math.max(0.1, stats.maxSpeedMs), throttle, true, stats.powerMW > 0);
      marker.position.set(ship.position.x, 1, ship.position.z);
      marker.rotation.y = bearing;
      for (const [type, name] of GUN_GROUPS) {
        const group = guns.filter((g) => g.type === type);
        const ready = group.filter((g) => g.cool <= 0).length;
        const tooFar = group.length > 0 && range > group[0].range;
        const wait = Math.ceil(Math.min(...group.map((g) => g.cool)));
        const state = !group.length ? '無' : tooFar ? '超出射程' : ready ? `${ready}/${group.length}` : `裝填 ${wait}s`;
        hud.setGun(type, `${name}　${state}`, group.length > 0 && !tooFar, selected === type);
      }
      const sideNames: Record<FloodSide, string> = { bow: '艦艏', stern: '艦艉', port: '左舷', starboard: '右舷' };
      const activeEntries = flood.entrySides.map((side) => sideNames[side]);
      const causeText = activeEntries.length ? activeEntries.join('、') : '';
      const flooded = water > 0
        ? `\n進水 ${water.toFixed(0)} t${causeText ? `　進水位置：${causeText}` : ''}${flood.immersion > 0 ? '　甲板入水！' : ''}`
        : '';
      const sinkText = foundering && floodCause.length
        ? `\n下沉方向：${[...new Set(floodCause)].map((side) => sideNames[side]).join('、')}`
        : '';
      hud.info(foundering ? `船隻正在沉沒！${sinkText}${flooded}` : capsized ? `船隻翻覆了！${flooded}` :
        `車速 ${Math.round(throttle * 100)}%　航速 ${(speed / 0.5144).toFixed(1)} 節\n${battle.status(hp) || `命中 ${score}/3`}${flooded}\n${report}`);
    },
  };
}
