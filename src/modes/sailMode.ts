import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { computeArc, isClear, isGun, stepYaw, wrapAngle } from '../core/firingArc';
import { stepFlooding } from '../core/flooding';
import type { HullParams, PartType, ShipBlueprint, ShipStats } from '../core/types';
import { bindBuildInput } from '../input/inputManager';
import type { ShipEntity } from '../render/shipEntity';
import { createSailHud } from '../ui/hudSail';

const G = 9.8;
const RANGE: Partial<Record<PartType, number>> = { turret_triple_380: 900, turret_twin_203: 600, sec_gun_127: 380 };
const DAMAGE: Partial<Record<PartType, number>> = { turret_triple_380: 400, turret_twin_203: 120, sec_gun_127: 40 };
const RELOAD: Partial<Record<PartType, number>> = { turret_triple_380: 11, turret_twin_203: 6, sec_gun_127: 2.5 };

interface Gun { turret: THREE.Object3D; barrels: THREE.Object3D; arc: boolean[]; base: number; yaw: number; cool: number; reload: number; range: number; damage: number; }

export function createSail(
  canvas: HTMLElement, scene: THREE.Scene, camera: THREE.Camera, controls: OrbitControls,
  ship: ShipEntity, maxParticles: number, dock: { blueprint(): ShipBlueprint; setActive(v: boolean): void },
) {
  let active = false, capsized = false;
  let speed = 0, yaw = 0, throttle = 0, rudder = 0, roll = 0, score = 0;
  let stats: ShipStats;
  let hull: HullParams;
  let water = 0, sink = 0, trim = 0, foundering = false;
  let guns: Gun[] = [];
  let length = 100;
  const aim = new THREE.Vector3(0, 0, 250);
  const world = new THREE.Group();
  world.visible = false;
  scene.add(world);

  const sphere = new THREE.SphereGeometry(1, 8, 6);
  const basic = (color: string) => new THREE.MeshBasicMaterial({ color });
  const shellMat = basic('#ffd25a'), foamMat = basic('#e8f6fa'), buoyMat = basic('#ff5a36');
  const buoys = [[60, 260], [-330, 200], [480, -220]].map(([x, z]) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(4, 6, 14, 8), buoyMat);
    m.position.set(x, 5, z);
    world.add(m);
    return m;
  });
  const marker = new THREE.Mesh(new THREE.RingGeometry(5, 7, 24).rotateX(-Math.PI / 2), basic('#f2b632'));
  world.add(marker);

  const shells: { mesh: THREE.Mesh; v: THREE.Vector3; damage: number; from: THREE.Vector3 }[] = [];
  const column = new THREE.CylinderGeometry(0.6, 1, 1, 8);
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
  const foam: { mesh: THREE.Mesh; life: number }[] = [];
  let foamNext = 0, foamTimer = 0;
  function spawnFoam(x: number, z: number, size: number) {
    let f = foam[foamNext];
    if (!f) { f = foam[foamNext] = { mesh: new THREE.Mesh(sphere, foamMat), life: 0 }; world.add(f.mesh); }
    foamNext = (foamNext + 1) % maxParticles;
    f.life = 3;
    f.mesh.position.set(x, 0.3, z);
    f.mesh.scale.set(size, 0.4, size);
    f.mesh.visible = true;
  }

  function enter() {
    const bp = dock.blueprint();
    dock.setActive(false);
    stats = ship.rebuild(bp);
    length = bp.hull.length;
    hull = { ...bp.hull };
    water = sink = 0;
    foundering = false;
    trim = stats.visualTrimRad;
    speed = yaw = throttle = rudder = roll = score = capsizeTimer = 0;
    report = '';
    capsized = false;
    aim.set(0, 0, 250);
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
      return [{ turret, barrels, arc, base, yaw: start, cool: 0, reload: RELOAD[p.type] ?? 6, range: RANGE[p.type] ?? 600, damage: DAMAGE[p.type] ?? 100 }];
    });
    world.visible = active = true;
    hud.setSailing(true);
  }

  function exit() {
    world.visible = active = false;
    shells.splice(0).forEach((s) => world.remove(s.mesh));
    effects.splice(0).forEach((e) => world.remove(e.mesh));
    foam.forEach((f) => { f.life = 0; f.mesh.visible = false; });
    ship.position.set(0, 0, 0);
    camera.position.sub(controls.target);
    controls.target.set(0, 0, 0);
    dock.setActive(true);
    hud.setSailing(false);
  }

  /** all=false 只發射一座就緒砲塔 */
  function fire(all: boolean) {
    if (!active || capsized || foundering) return;
    ship.updateMatrixWorld();
    for (const g of guns) {
      const from = g.barrels.getWorldPosition(new THREE.Vector3());
      const dx = aim.x - from.x, dz = aim.z - from.z;
      const want = wrapAngle(Math.atan2(dx, dz) - yaw);
      if (g.cool > 0 || !isClear(g.arc, want) || Math.abs(wrapAngle(want - g.yaw)) > 0.06) continue;
      const V0 = Math.sqrt(g.range * G);
      const d = Math.min(Math.hypot(dx, dz), g.range);
      const elev = 0.5 * Math.asin(Math.min(1, (G * d) / (V0 * V0)));
      const vh = V0 * Math.cos(elev), t = Math.max(0.1, d / vh);
      const dir = g.yaw + yaw;
      const mesh = new THREE.Mesh(sphere, shellMat);
      mesh.position.copy(from);
      mesh.scale.setScalar(g.damage > 200 ? 1.4 : 0.9);
      world.add(mesh);
      shells.push({ mesh, damage: g.damage, from: from.clone(), v: new THREE.Vector3(Math.sin(dir) * vh, (0.5 * G * t * t - from.y) / t, Math.cos(dir) * vh) });
      g.barrels.rotation.x = -elev;
      g.cool = g.reload;
      if (!all) break;
    }
  }

  const commands = {
    setThrottle(delta: number) { throttle = Math.max(-0.25, Math.min(1, throttle + delta)); },
    setRudder(v: number) { rudder = v; },
    setAimPoint(x: number, y: number) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
      ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), aim);
    },
    fireSalvo: () => fire(true),
  };

  const hud = createSailHud({
    toggle: () => (active ? exit() : enter()),
    throttle: commands.setThrottle,
    rudder: commands.setRudder,
    salvo: commands.fireSalvo,
  });
  const noop = () => {};
  bindBuildInput(canvas, {
    hover: (x, y) => { if (active) commands.setAimPoint(x, y); },
    tap: (x, y) => {
      if (!active) return;
      commands.setAimPoint(x, y);
      if (matchMedia('(pointer: fine)').matches) fire(false);
    },
    rotate: noop, toggleMirror: noop, undo: noop,
  });
  addEventListener('keydown', (e) => {
    if (!active || e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === 'w') commands.setThrottle(0.25);
    if (k === 's') commands.setThrottle(-0.25);
    if (k === 'a') commands.setRudder(-1);
    if (k === 'd') commands.setRudder(1);
    if (k === ' ') { e.preventDefault(); commands.fireSalvo(); }
  });
  addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if ((k === 'a' && rudder < 0) || (k === 'd' && rudder > 0)) commands.setRudder(0);
  });

  return {
    update(dt: number) {
      if (!active) return;
      const flood = stepFlooding(water, stats, hull, roll, dt);
      water = flood.water;
      foundering ||= flood.foundering;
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
        trim += dt * 0.03 * (stats.lcg >= 0 ? 1 : -1);
      }
      ship.position.y = -flood.draft * Math.max(0, Math.cos(roll)) - sink; // 繞水線橫搖
      ship.rotation.set(trim, yaw, -roll);

      const delta = ship.position.clone().sub(before).setY(0);
      camera.position.add(delta);
      controls.target.set(ship.position.x, 0, ship.position.z);

      foamTimer += dt;
      if (Math.abs(speed) > 1 && foamTimer > 0.15) {
        foamTimer = 0;
        spawnFoam(ship.position.x - Math.sin(yaw) * length / 2, ship.position.z - Math.cos(yaw) * length / 2, 3);
      }
      for (const f of foam) {
        if (f.life <= 0) continue;
        f.life -= dt;
        f.mesh.scale.x = f.mesh.scale.z += dt * 2;
        f.mesh.visible = f.life > 0;
      }

      for (const g of guns) {
        g.cool -= dt;
        const p = g.turret.getWorldPosition(new THREE.Vector3());
        const exact = wrapAngle(Math.atan2(aim.x - p.x, aim.z - p.z) - yaw);
        g.yaw = stepYaw(g.arc, g.yaw, exact, dt * 0.8);
        g.turret.rotation.y = wrapAngle(g.yaw - g.base);
      }

      for (let i = shells.length - 1; i >= 0; i--) {
        const s = shells[i];
        s.v.y -= G * dt;
        s.mesh.position.addScaledVector(s.v, dt);
        const hit = buoys.find((b) => b.visible && s.mesh.position.y < 14 &&
          Math.hypot(b.position.x - s.mesh.position.x, b.position.z - s.mesh.position.z) < 12);
        if (hit) {
          hit.visible = false;
          score++;
          report = `命中！距離 ${Math.hypot(hit.position.x - s.from.x, hit.position.z - s.from.z).toFixed(0)} m，傷害 ${s.damage}`;
          effect(sphere, flashMat, s.mesh.position, new THREE.Vector3(6, 6, 6), 20);
        }
        if (hit || s.mesh.position.y <= 0) {
          spawnFoam(s.mesh.position.x, s.mesh.position.z, 5);
          if (!hit) effect(column, foamMat, s.mesh.position.clone().setY(7), new THREE.Vector3(2, 14, 2), 2);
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
        trim = stats.visualTrimRad;
        camera.position.sub(controls.target);
        controls.target.set(0, 0, 0);
        ship.position.set(0, -stats.draft, 0);
      }
      marker.position.set(aim.x, 1, aim.z);
      const ready = guns.filter((g) => g.cool <= 0).length;
      const flooded = water > 0 ? `\n進水 ${water.toFixed(0)} t${flood.immersion > 0 ? '　甲板入水！' : ''}` : '';
      hud.info(foundering ? '船隻正在沉沒！' : capsized ? `船隻翻覆了！${flooded}` :
        `車速 ${Math.round(throttle * 100)}%　航速 ${(speed / 0.5144).toFixed(1)} 節\n砲塔就緒 ${ready}/${guns.length}　命中 ${score}/3${flooded}\n${report}`);
    },
  };
}
