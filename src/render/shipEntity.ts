import * as THREE from 'three';
import { findSlot } from '../core/hullMath';
import { computeStats } from '../core/physics';
import { CELL_SIZE, type ShipBlueprint } from '../core/types';
import { buildHull } from './hullBuilder';
import { createPartMesh } from './partMeshes';

export class ShipEntity extends THREE.Group {
  private body = new THREE.Group();
  private cgBall = new THREE.Mesh(
    new THREE.SphereGeometry(1.8, 12, 8),
    new THREE.MeshBasicMaterial({ color: '#ff3b30', depthTest: false, transparent: true }),
  );

  constructor() {
    super();
    this.cgBall.renderOrder = 10;
    this.add(this.body, this.cgBall);
  }

  rebuild(bp: ShipBlueprint) {
    this.body.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) o.geometry.dispose();
    });
    this.body.clear();
    this.body.add(buildHull(bp.hull));
    for (const p of bp.parts) {
      const slot = p.level === 1 ? findSlot(bp.parts, p)?.slot : undefined;
      if (p.level === 1 && !slot) continue;
      const m = createPartMesh(p.type);
      m.position.set(p.gx * CELL_SIZE, bp.hull.height + (slot?.baseY ?? 0), p.gz * CELL_SIZE);
      if (p.gz < 0) m.rotation.y = Math.PI; // 後半部零件朝艉
      this.body.add(m);
    }
    const s = computeStats(bp);
    this.cgBall.position.set(s.tcg, s.kg, s.lcg);
    this.position.y = -s.draft;
    this.rotation.set(s.visualTrimRad, 0, -s.heelRad); // +x 旋轉＝艏沉；-z 旋轉＝向 +X 傾
    return s;
  }
}
