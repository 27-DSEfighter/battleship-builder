import * as THREE from 'three';
import { CATALOG, footprint, rotatedSlots } from '../core/catalog';
import { findSlot, mirrorOf, placementError, removePart, validateBlueprint } from '../core/hullMath';
import { computeArc, mountY } from '../core/firingArc';
import { clonePreset } from '../core/presets';
import { CELL_SIZE, type PlacedPart, type Rot, type ShipBlueprint } from '../core/types';
import { createArcMesh } from '../render/arcMesh';
import { bindBuildInput, type BuildCommands } from '../input/inputManager';
import { createPartMesh } from '../render/partMeshes';
import type { ShipEntity } from '../render/shipEntity';
import { createHud, type Tool } from '../ui/hudDrydock';

export function createDrydock(canvas: HTMLElement, panel: HTMLElement, camera: THREE.Camera, ship: ShipEntity) {
  let bp = clonePreset(0);
  let tool: Tool = 'turret_twin_203';
  let rot: Rot = 0;
  let mirror = true;
  let dirty = true;
  let active = true;
  let nextId = 0;
  let pointer: [number, number] | null = null;
  const history: ShipBlueprint[] = [];
  const ray = new THREE.Raycaster();
  const ghosts = new THREE.Group();
  ship.add(ghosts);

  const snapshot = () => {
    history.push(structuredClone(bp));
    if (history.length > 20) history.shift();
  };
  const changed = () => { dirty = true; clearGhosts(); };

  function clearGhosts() {
    ghosts.traverse((o) => {
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    });
    ghosts.clear();
  }

  const baseY = (p: PlacedPart) =>
    bp.hull.height + (p.level === 1 ? findSlot(bp.parts, p)?.slot.baseY ?? 0 : 0);

  /** 螢幕點 → 船體局部座標中高度 y 的平面（含傾角） */
  function hit(x: number, y: number, height: number): THREE.Vector3 | null {
    ship.updateMatrixWorld();
    ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
    const local = ray.ray.clone().applyMatrix4(ship.matrixWorld.clone().invert());
    return local.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), new THREE.Vector3());
  }

  const covers = (p: PlacedPart, v: THREE.Vector3) => {
    const f = footprint(p.type, p.rot);
    return Math.abs(v.x / CELL_SIZE - p.gx) <= f.w / 2 && Math.abs(v.z / CELL_SIZE - p.gz) <= f.d / 2;
  };

  /** 指到的零件，高層優先 */
  function pick(x: number, y: number) {
    return [...bp.parts].sort((a, b) => b.level - a.level).find((p) => {
      const v = hit(x, y, baseY(p) + 2);
      return v && covers(p, v);
    });
  }

  /** 依指標位置算出要放的零件（含鏡像），優先吸附到插槽 */
  function candidates(x: number, y: number): { part: PlacedPart; error: string | null }[] {
    if (tool === 'erase') return [];
    let part: PlacedPart | null = null;
    const base = { id: `u${nextId}`, type: tool, rot };
    for (const parent of bp.parts.filter((p) => p.level === 0)) {
      for (const s of rotatedSlots(parent.type, parent.rot)) {
        const v = hit(x, y, bp.hull.height + s.baseY);
        const gx = parent.gx + s.dx, gz = parent.gz + s.dz;
        if (v && Math.abs(v.x / CELL_SIZE - gx) <= s.w / 2 && Math.abs(v.z / CELL_SIZE - gz) <= s.d / 2)
          part ??= { ...base, gx, gz, level: 1 };
      }
    }
    if (!part) {
      const v = hit(x, y, bp.hull.height);
      if (!v) return [];
      const snap = (n: number) => Math.round((n / CELL_SIZE) * 2) / 2 + 0;
      part = { ...base, gx: snap(v.x), gz: snap(v.z), level: 0 };
    }
    const out = [{ part, error: placementError(bp.hull, bp.parts, part) }];
    const twin = mirror ? mirrorOf(part, `u${nextId}m`) : null;
    if (twin) out.push({ part: twin, error: placementError(bp.hull, [...bp.parts, part], twin) });
    return out;
  }

  function showGhosts(list: ReturnType<typeof candidates>) {
    clearGhosts();
    const ok = list.every((c) => !c.error);
    for (const { part } of list) {
      const m = createPartMesh(part.type);
      const material = new THREE.MeshBasicMaterial({
        color: ok ? '#35d07f' : '#ff4d4d', transparent: true, opacity: 0.55, depthWrite: false,
      });
      m.traverse((o) => { if (o instanceof THREE.Mesh) o.material = material.clone(); });
      material.dispose();
      m.position.set(part.gx * CELL_SIZE, baseY(part), part.gz * CELL_SIZE);
      m.rotation.y = (part.rot * Math.PI) / 2;
      ghosts.add(m);
    }
  }

  const commands: BuildCommands = {
    hover(x: number, y: number) { pointer = [x, y]; showGhosts(candidates(x, y)); },
    tap(x: number, y: number) {
      pointer = [x, y];
      if (tool === 'erase') {
        const target = pick(x, y);
        if (!target) return hud.message('這裡沒有可拆除的零件');
        snapshot();
        const twin = mirror && target.gx !== 0 ? bp.parts.find((p) =>
          p.type === target.type && p.level === target.level && p.gz === target.gz && p.gx === -target.gx) : undefined;
        bp.parts = removePart(bp.parts, target.id);
        if (twin) bp.parts = removePart(bp.parts, twin.id);
        hud.message('已拆除');
        return changed();
      }
      const list = candidates(x, y);
      const bad = list.find((c) => c.error);
      const gun = pick(x, y);
      if (bad && gun && CATALOG[gun.type].isTurret) {
        clearGhosts();
        const fan = createArcMesh(computeArc(bp.parts, gun));
        fan.position.set(gun.gx * CELL_SIZE, bp.hull.height + mountY(bp.parts, gun) + 2.5, gun.gz * CELL_SIZE);
        ghosts.add(fan);
        pointer = null;
        return hud.message('綠色為射界');
      }
      if (!list.length) return;
      if (bad) { showGhosts(list); return hud.message(`無法放置：${bad.error}`); }
      snapshot();
      bp.parts.push(...list.map((c) => c.part));
      nextId++;
      hud.message('已放置');
      changed();
    },
    rotate() {
      rot = ((rot + 1) % 4) as Rot;
      hud.message(`朝向：${['艦艏', '左舷', '艦艉', '右舷'][rot]}`);
      if (pointer) showGhosts(candidates(...pointer));
    },
    toggleMirror() { mirror = !mirror; hud.setState(tool, mirror); clearGhosts(); },
    undo() {
      const prev = history.pop();
      if (!prev) return hud.message('沒有可復原的步驟');
      bp = prev; hud.setHull(bp.hull); changed();
    },
  };

  const hud = createHud(panel, {
    preset(i) { snapshot(); bp = clonePreset(i); hud.setHull(bp.hull); changed(); },
    beginHull: snapshot,
    hull(k, v) { bp.hull[k] = v; changed(); },
    tool(t) { tool = t; hud.setState(tool, mirror); clearGhosts(); },
    rotate: () => commands.rotate(),
    mirror: () => commands.toggleMirror(),
    undo: () => commands.undo(),
    drag: (x, y) => commands.hover(x, y),
    drop: (x, y) => commands.tap(x, y),
    cancel: clearGhosts,
  });
  hud.setHull(bp.hull);
  hud.setState(tool, mirror);
  bindBuildInput(canvas, {
    hover: (x, y) => { const p = active ? pick(x, y) : undefined;
      if (active && !(p && CATALOG[p.type].isTurret)) commands.hover(x, y); },
    tap: (x, y) => { if (active) commands.tap(x, y); },
    rotate: () => { if (active) commands.rotate(); },
    toggleMirror: () => { if (active) commands.toggleMirror(); },
    undo: () => { if (active) commands.undo(); },
  });

  let framing = '';
  /** 手機：把畫面中心上移，避免船被底部面板擋住 */
  function frameView() {
    const lift = active && document.body.dataset.mode === 'mobile' ? Math.round(panel.offsetHeight / 2) : 0;
    const key = `${lift}:${innerWidth}:${innerHeight}`;
    if (key === framing) return;
    framing = key;
    const cam = camera as THREE.PerspectiveCamera;
    if (lift) cam.setViewOffset(innerWidth, innerHeight, 0, lift, innerWidth, innerHeight);
    else cam.clearViewOffset();
  }

  return {
    blueprint: () => bp,
    setActive(v: boolean) {
      active = v;
      panel.hidden = !v;
      clearGhosts();
      if (v) dirty = true;
      frameView();
    },
    /** 每幀呼叫；船殼最多每幀重建一次 */
    update() {
      frameView();
      if (!active || !dirty) return;
      dirty = false;
      const s = ship.rebuild(bp);
      const bad = validateBlueprint(bp).length;
      panel.querySelector('#stats')?.classList.toggle('danger', s.capsizeRisk);
      hud.stats([
        `排水量 ${s.displacement.toFixed(0)} t`,
        `吃水 ${s.draft.toFixed(1)} m／干舷 ${s.freeboard.toFixed(1)} m`,
        `GM ${s.gm.toFixed(2)} m`,
        `最高航速 ${s.maxSpeedKn.toFixed(1)} 節`,
        s.overloaded ? '超載：請加大船體或減少零件' : '',
        s.capsizeRisk ? '高翻覆風險：請加寬船體' : '',
        s.gm > 0 && s.gm <= 1 ? '偏晃警示：穩定度偏低' : '',
        s.powerMW ? '' : '未安裝動力煙囪，只能緩慢漂移',
        bad ? `${bad} 個零件超出可放置範圍` : '',
      ].filter(Boolean).join('\n'));
    },
  };
}
