import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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

export interface SailEnv {
  islandKit?: IslandKit | null;
  spray?: any; wake?: any;
  audio?: (dt: number, speedRatio: number, throttle: number, sailing: boolean, power: boolean) => void;
}

const G = 9.8;

interface Gun { type: GunGroup; turret: THREE.Object3D; barrels: THREE.Object3D; arc: boolean[]; base: number; yaw: number; cool: number; reload: number; range: number; damage: number; }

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

  const shells: { mesh: THREE.Mesh; v: THREE.Vector3; damage: number; from: THREE.Vector3; torpedo: boolean }[] = [];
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
  let funnels: THREE.Vector3[] = [], accuracy = 1, smokeTimer = 0;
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
      return [{ type: CATALOG[p.type].gun!.group, turret, barrels, arc, base, yaw: start, cool: 0, reload: CATALOG[p.type].gun!.reload, range: CATALOG[p.type].gun!.range, damage: CATALOG[p.type].gun!.damage }];
    });
    world.visible = active = true;
    hud.setSailing(true);
    hud.setRange(range);
    accuracy = bp.parts.some((p) => p.type === 'radar_mast') ? 0.6 : 1;
    funnels = bp.parts.filter((p) => CATALOG[p.type].powerMW).map((p) => new THREE.Vector3(p.gx * 4, bp.hull.height + 12, p.gz * 4));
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
        const from = g.barrels.localToWorld(new THREE.Vector3(barrel.position.x, 0, barrel.position.z * 2));
        // 每發各自散布：射距 ±1.5%、方位 ±0.3°
        const d = range * (1 + (Math.random() - 0.5) * 0.03 * accuracy);
        const dir = g.yaw + yaw + (Math.random() - 0.5) * 0.0105 * accuracy;
        const elev = 0.5 * Math.asin(Math.min(1, (G * d) / (V0 * V0)));
        const vh = V0 * Math.cos(elev), t = Math.max(0.1, d / vh);
        const mesh = new THREE.Mesh(sphere, shellMat);
        mesh.position.copy(from);
        mesh.scale.setScalar(g.damage > 200 ? 1.1 : 0.8);
        world.add(mesh);
        const torpedo = g.type === 'torpedo';
        const v = torpedo ? new THREE.Vector3(Math.sin(dir) * 35, 0, Math.cos(dir) * 35)
          : new THREE.Vector3(Math.sin(dir) * vh, (0.5 * G * t * t - from.y) / t, Math.cos(dir) * vh);
        if (torpedo) from.y = mesh.position.y = 0.8;
        shells.push({ mesh, damage: Math.round(g.damage / count), from, torpedo, v });
      }
      g.cool = g.reload;
      if (g.type !== 'torpedo') {
        const size = Math.min(1, g.damage / 450);
        fx.flash(g.barrels.localToWorld(new THREE.Vector3(0, 0, 7)));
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
    update(dt: number) {
      clock += dt;
      if (!active) { env.audio?.(dt, 0, 0, false, false); return; }
      if (touch) bearing = Math.atan2(controls.target.x - camera.position.x, controls.target.z - camera.position.z);
      const actualRoll = roll + sinkHeel;
      const actualTrim = trim + sinkPitch;
      const flood = stepFlooding(water, stats, hull, actualRoll, yaw, actualTrim, dt, sink);
      water = flood.water;
      if (flood.immersion > 0.05) {
        // 記住最早／最明顯的進水方向，避免船身逐漸整體沒入後失去方向資訊。
        if (Math.abs(flood.longitudinalBias) > Math.abs(recordedPitchBias)) recordedPitchBias = flood.longitudinalBias;
        if (Math.abs(flood.lateralBias) > Math.abs(recordedHeelBias)) recordedHeelBias = flood.lateralBias;
        if (!floodCause.length && flood.entrySides.length) floodCause = [...flood.entrySides];
      }
      if (flood.foundering && !foundering) {
        foundering = true;
        sinkPitchDirection = Math.abs(recordedPitchBias) > 0.15
          ? Math.sign(recordedPitchBias)
          : Math.sign(trim || stats.lcg);
        sinkHeelDirection = Math.abs(recordedHeelBias) > 0.15
          ? Math.sign(recordedHeelBias)
          : Math.sign(roll || stats.heelRad || stats.tcg);
        // 下沉提示只顯示實際採用的傾斜方向。
        floodCause = [];
        if (sinkPitchDirection > 0) floodCause.push('bow');
        else if (sinkPitchDirection < 0) floodCause.push('stern');
        if (sinkHeelDirection > 0) floodCause.push('port');
        else if (sinkHeelDirection < 0) floodCause.push('starboard');
      }
      const max = stats.maxSpeedMs / (1 + (2 * water) / stats.displacement);
      speed += ((capsized || foundering ? 0 : stats.powerMW ? throttle * max : max) - speed) * Math.min(1, dt * 0.25);
      // +舵 = 右轉 = 偏航減少（+X 為左舷）
      const turn = capsized || foundering ? 0 : -rudder * (speed / (1.5 * length)); // 迴轉半徑約 1.5 倍船長
      yaw = wrapAngle(yaw + turn * dt);
      const before = ship.position.clone();
      ship.position.x += Math.sin(yaw) * speed * dt;
      ship.position.z += Math.cos(yaw) * speed * dt;

      const force = speed * turn; // 向心加速度
      if ((flood.gm <= 0 && Math.abs(force) > 0.3) || Math.abs(roll) > 1.05) capsized = true;
      const lean = capsized ? Math.sign(roll || 1) * 1.75 :
        flood.gm > 0 ? stats.heelRad - Math.atan((force * Math.max(0, stats.kg - flood.draft / 2)) / (G * Math.max(0.3, flood.gm))) : -force * 0.8;
      roll += (Math.max(-1.75, Math.min(1.75, lean)) - roll) * Math.min(1, dt);
      if (foundering) {
        sink += dt * (0.8 + sink * 0.15);
        const progress = Math.min(1, sink / Math.max(1, hull.height * 0.65));
        const tilt = 0.08 + progress * 0.48;
        const settle = Math.min(1, dt * 1.8);
        sinkPitch += (sinkPitchDirection * tilt - sinkPitch) * settle;
        sinkHeel += (sinkHeelDirection * tilt * 0.82 - sinkHeel) * settle;
      }
      const visualRoll = roll + sinkHeel;
      ship.position.y = -flood.draft * Math.max(0, Math.cos(visualRoll)) - sink; // 依橫傾角維持吃水，再逐漸下沉
      ship.rotation.set(trim + sinkPitch, yaw, -visualRoll);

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
          if (!hit) { fx.splash(s.mesh.position); sfx.splash(); }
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
        for (const f of funnels) fx.smoke(ship.localToWorld(f.clone()), vel);
      }
      // wake ribbon, bow spray, engine and sea sound
      env.wake?.update(dt, clock, { x: ship.position.x, z: ship.position.z, yaw, speed: foundering ? speed * 0.2 : speed, length, beam: hull.beam, sailing: true });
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
