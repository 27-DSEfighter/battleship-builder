import * as THREE from 'three';
import {
  createRng, dailySeed, DAILY_WAVES, generateIslands, spawnWave, stepEnemy,
  type BattleMode, type Enemy, type Island, type Salvo, type Vec,
} from '../core/battle';
import { PRESETS } from '../core/presets';
import { sfx } from '../render/audio';
import type { Fx } from '../render/fx';
import { ShipEntity } from '../render/shipEntity';

const G = 9.8, V = 80;
interface Foe { data: Enemy; mesh: ShipEntity; length: number; beam: number; y: number; smoke: number; }

export function createBattle(scene: THREE.Scene, fx: Fx) {
  const root = new THREE.Group();
  scene.add(root);
  const mat = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true });
  const sandMat = mat('#b9a274'), rockMat = mat('#3f5a3a'), flagMat = mat('#c0271f');
  const shellMat = new THREE.MeshBasicMaterial({ color: '#ff6a3d' });
  const ball = new THREE.SphereGeometry(1, 8, 6);

  let mode: BattleMode = 'practice', wave = 0, won = false, pause = 0;
  let rng = createRng(1);
  let islands: Island[] = [];
  let enemies: Foe[] = [];
  let shells: { mesh: THREE.Mesh; v: THREE.Vector3; damage: number }[] = [];

  const drop = (o: THREE.Object3D) => {
    o.traverse((c) => { if (c instanceof THREE.Mesh && c.geometry !== ball) c.geometry.dispose(); });
    root.remove(o);
  };
  function clear() {
    [...root.children].forEach(drop);
    enemies = []; shells = []; islands = [];
    wave = 0; won = false; pause = 0;
  }
  const inIsland = (x: number, z: number, pad = 0) => islands.some((i) => Math.hypot(i.x - x, i.z - z) < i.r + pad);

  function nextWave(around: Vec) {
    wave++;
    for (const data of spawnWave(wave, rng, around, islands)) {
      const bp = PRESETS[data.template];
      const mesh = new ShipEntity();
      mesh.rebuild(bp);
      mesh.children[1].visible = false; // 重心球
      mesh.traverse((o) => { if (o instanceof THREE.LineSegments) o.visible = false; });
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4, 7), flagMat);
      flag.position.set(0, bp.hull.height + 16, -bp.hull.length * 0.3);
      mesh.add(flag);
      root.add(mesh);
      enemies.push({ data, mesh, length: bp.hull.length, beam: bp.hull.beam, y: mesh.position.y, smoke: 0 });
    }
  }

  /** 由敵艦各砲塔的砲管實際射出，每發各自散布 */
  function fire(e: Foe, { from, to, damage }: Salvo) {
    const dist = Math.hypot(to.x - from.x, to.z - from.z), aim = Math.atan2(to.x - from.x, to.z - from.z);
    e.mesh.updateMatrixWorld(true);
    e.mesh.traverse((o) => {
      if (o.name !== 'barrels') return;
      for (const b of o.children) {
        const p = o.localToWorld(new THREE.Vector3(b.position.x, 0, b.position.z * 2));
        const d = Math.min(dist * (1 + (rng() - 0.5) * 0.07), (V * V) / G), dir = aim + (rng() - 0.5) * 0.025;
        const vh = V * Math.cos(0.5 * Math.asin(Math.min(1, (G * d) / (V * V)))), t = Math.max(0.1, d / vh);
        const mesh = new THREE.Mesh(ball, shellMat);
        mesh.position.copy(p);
        root.add(mesh);
        shells.push({ mesh, damage, v: new THREE.Vector3(Math.sin(dir) * vh, (0.5 * G * t * t - p.y) / t, Math.cos(dir) * vh) });
      }
      fx.flash(o.localToWorld(new THREE.Vector3(0, 0, 7)));
    });
    sfx.gun(0.35);
  }

  return {
    clear,
    start(m: BattleMode) {
      clear();
      mode = m;
      if (m === 'practice') return;
      rng = createRng(m === 'daily' ? dailySeed() : Date.now());
      islands = generateIslands(rng);
      for (const i of islands) {
        const sand = new THREE.Mesh(new THREE.CylinderGeometry(i.r, i.r * 1.2, 6, 24), sandMat);
        sand.position.set(i.x, 1, i.z);
        root.add(sand);
        for (let k = 0; k < 3; k++) {
          const h = 34 - k * 8;
          const hill = new THREE.Mesh(new THREE.ConeGeometry(i.r * (0.65 - k * 0.12), h, 9), rockMat);
          hill.position.set(i.x + (k - 1) * i.r * 0.3, 4 + h / 2, i.z + (k % 2) * i.r * 0.3);
          root.add(hill);
        }
      }
      nextWave({ x: 0, z: 0 });
    },
    update(dt: number, player: Vec, vel: Vec, length: number, yaw: number): number {
      if (mode === 'practice') return 0;
      for (const e of enemies) {
        const salvo = stepEnemy(e.data, player, vel, islands, dt, rng);
        e.mesh.position.set(e.data.x, e.y - 4 * e.data.flood, e.data.z); // 進水下沉
        e.mesh.rotation.z = 0.22 * e.data.flood * e.data.side; // 側傾
        e.mesh.rotation.y = e.data.yaw;
        const toPlayer = Math.atan2(player.x - e.data.x, player.z - e.data.z) - e.data.yaw;
        e.mesh.traverse((o) => { if (o.name === 'turret') o.rotation.y = toPlayer - o.parent!.rotation.y; });
        if ((e.smoke += dt) > 0.3) { e.smoke = 0; fx.smoke(e.mesh.localToWorld(new THREE.Vector3(0, 24, -8))); }
        if (salvo) fire(e, salvo);
      }
      if (!enemies.length && !won) {
        if (mode === 'daily' && wave >= DAILY_WAVES) won = true;
        else if ((pause += dt) > 3) { pause = 0; nextWave(player); }
      }
      let damage = 0;
      for (let i = shells.length - 1; i >= 0; i--) {
        const s = shells[i], p = s.mesh.position;
        s.v.y -= G * dt;
        p.addScaledVector(s.v, dt);
        const dx = p.x - player.x, dz = p.z - player.z;
        const along = dx * Math.sin(yaw) + dz * Math.cos(yaw), side = dx * Math.cos(yaw) - dz * Math.sin(yaw);
        const hit = p.y < 10 && Math.abs(along) < length / 2 && Math.abs(side) < 12;
        if (hit) damage += s.damage;
        const land = p.y <= 0, rock = p.y < 30 && inIsland(p.x, p.z);
        if (land) { fx.splash(p); sfx.splash(); }
        if (hit || rock) fx.sparks(p);
        if (hit || land || rock) { drop(s.mesh); shells.splice(i, 1); }
      }
      return damage;
    },
    hit(p: THREE.Vector3, damage: number, torpedo: boolean): 'enemy' | 'island' | null {
      if (p.y < 30 && inIsland(p.x, p.z)) return 'island';
      if (p.y > 14) return null;
      for (const [i, e] of enemies.entries()) {
        const local = e.mesh.worldToLocal(p.clone());
        if (Math.abs(local.x) > e.beam / 2 || Math.abs(local.z) > e.length / 2) continue;
        if (torpedo) { e.data.flood = Math.min(1, e.data.flood + 0.35); fx.splash(p); }
        if ((e.data.hp -= damage) <= 0) { fx.sparks(p); fx.splash(p); drop(e.mesh); enemies.splice(i, 1); }
        return 'enemy';
      }
      return null;
    },
    aground: (x: number, z: number) => inIsland(x, z, 20),
    targets: (): THREE.Object3D[] => enemies.map((e) => e.mesh),
    status(hp: number): string {
      if (mode === 'practice') return '';
      if (won) return `每日挑戰完成！剩餘耐久 ${hp}`;
      return `${mode === 'daily' ? `每日 ${wave}/${DAILY_WAVES} 波` : `第 ${wave} 波`}　敵艦 ${enemies.length}${enemies.some((e) => e.data.flood > 0) ? '（進水中）' : ''}　耐久 ${Math.max(0, hp)}`;
    },
  };
}
