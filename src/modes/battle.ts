import * as THREE from 'three';
import {
  createRng, dailySeed, DAILY_WAVES, generateIslands, spawnWave, stepEnemy,
  type BattleMode, type Enemy, type Island, type Salvo, type Vec,
} from '../core/battle';
import { createPartMesh } from '../render/partMeshes';

const G = 9.8, V = 80;

export function createBattle(scene: THREE.Scene) {
  const root = new THREE.Group();
  scene.add(root);
  const mat = (color: string) => new THREE.MeshStandardMaterial({ color, flatShading: true });
  const hullMat = mat('#7d4a45'), sandMat = mat('#c2ad7a'), rockMat = mat('#4f6b45');
  const shellMat = new THREE.MeshBasicMaterial({ color: '#ff6a3d' });

  let mode: BattleMode = 'practice', wave = 0, won = false, pause = 0;
  let rng = createRng(1);
  let islands: Island[] = [];
  let enemies: { data: Enemy; mesh: THREE.Group }[] = [];
  let shells: { mesh: THREE.Mesh; v: THREE.Vector3; damage: number }[] = [];

  const drop = (o: THREE.Object3D) => {
    o.traverse((c) => { if (c instanceof THREE.Mesh) c.geometry.dispose(); });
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
      const mesh = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 70), hullMat);
      hull.position.y = 1;
      mesh.add(hull);
      for (const z of [18, -18]) {
        const t = createPartMesh('turret_twin_203');
        t.position.set(0, 5, z);
        if (z < 0) t.rotation.y = Math.PI;
        mesh.add(t);
      }
      mesh.position.set(data.x, 0, data.z);
      root.add(mesh);
      enemies.push({ data, mesh });
    }
  }

  function fire({ from, to, damage }: Salvo) {
    const dx = to.x - from.x, dz = to.z - from.z;
    const d = Math.min(Math.hypot(dx, dz), (V * V) / G), dir = Math.atan2(dx, dz);
    const vh = V * Math.cos(0.5 * Math.asin(Math.min(1, (G * d) / (V * V)))), t = Math.max(0.1, d / vh);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 6), shellMat);
    mesh.position.set(from.x, 9, from.z);
    root.add(mesh);
    shells.push({ mesh, damage, v: new THREE.Vector3(Math.sin(dir) * vh, (0.5 * G * t * t - 9) / t, Math.cos(dir) * vh) });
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
        const sand = new THREE.Mesh(new THREE.CylinderGeometry(i.r, i.r * 1.1, 6, 12), sandMat);
        const hill = new THREE.Mesh(new THREE.ConeGeometry(i.r * 0.75, 30, 8), rockMat);
        sand.position.set(i.x, 1, i.z);
        hill.position.set(i.x, 18, i.z);
        root.add(sand, hill);
      }
      nextWave({ x: 0, z: 0 });
    },
    /** 回傳本幀玩家受到的傷害 */
    update(dt: number, player: Vec, vel: Vec, length: number, yaw: number): number {
      if (mode === 'practice') return 0;
      for (const e of enemies) {
        const salvo = stepEnemy(e.data, player, vel, islands, dt, rng);
        e.mesh.position.set(e.data.x, 0, e.data.z);
        e.mesh.rotation.y = e.data.yaw;
        if (salvo) fire(salvo);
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
        const hit = p.y < 14 && Math.abs(along) < length / 2 && Math.abs(side) < 14;
        if (hit) damage += s.damage;
        if (hit || p.y <= 0 || (p.y < 30 && inIsland(p.x, p.z))) { drop(s.mesh); shells.splice(i, 1); }
      }
      return damage;
    },
    /** 玩家砲彈碰撞 */
    hit(p: THREE.Vector3, damage: number): 'enemy' | 'island' | null {
      if (p.y < 30 && inIsland(p.x, p.z)) return 'island';
      if (p.y > 14) return null;
      for (const [i, e] of enemies.entries()) {
        const local = e.mesh.worldToLocal(p.clone());
        if (Math.abs(local.x) > 10 || Math.abs(local.z) > 38) continue;
        if ((e.data.hp -= damage) <= 0) { drop(e.mesh); enemies.splice(i, 1); }
        return 'enemy';
      }
      return null;
    },
    aground: (x: number, z: number) => inIsland(x, z, 20),
    targets: (): THREE.Object3D[] => enemies.map((e) => e.mesh),
    status(hp: number): string {
      if (mode === 'practice') return '';
      if (won) return `每日挑戰完成！剩餘耐久 ${hp}`;
      return `${mode === 'daily' ? `每日 ${wave}/${DAILY_WAVES} 波` : `第 ${wave} 波`}　敵艦 ${enemies.length}　耐久 ${Math.max(0, hp)}`;
    },
  };
}
