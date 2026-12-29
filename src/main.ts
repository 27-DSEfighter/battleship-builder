// 暫時的預覽入口；下一步拆到 modes/drydockMode.ts 與 ui/
import { validateBlueprint } from './core/hullMath';
import { clonePreset, PRESETS } from './core/presets';
import type { HullParams } from './core/types';
import { createOcean } from './render/ocean';
import { detectQuality } from './render/quality';
import { createScene } from './render/sceneManager';
import { ShipEntity } from './render/shipEntity';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const q = detectQuality();
const { renderer, scene, camera, controls } = createScene($<HTMLCanvasElement>('#view'), q);
const ocean = createOcean(q.oceanSegments);
const ship = new ShipEntity();
scene.add(ocean.mesh, ship);

let bp = clonePreset(0);
let dirty = true;
const keys: (keyof HullParams)[] = ['length', 'beam', 'height'];
const select = $<HTMLSelectElement>('#preset');
PRESETS.forEach((p, i) => select.add(new Option(p.name, String(i))));
const sync = () => keys.forEach((k) => ($<HTMLInputElement>(`#${k}`).value = String(bp.hull[k])));
select.onchange = () => { bp = clonePreset(Number(select.value)); sync(); dirty = true; };
keys.forEach((k) => {
  const el = $<HTMLInputElement>(`#${k}`);
  el.oninput = () => { bp.hull[k] = Number(el.value); dirty = true; };
});
sync();

renderer.setAnimationLoop((ms) => {
  if (dirty) { // 每幀最多重建一次
    dirty = false;
    const s = ship.rebuild(bp);
    const bad = validateBlueprint(bp).length;
    $('#stats').textContent = [
      `排水量 ${s.displacement.toFixed(0)} t`,
      `吃水 ${s.draft.toFixed(1)} m／干舷 ${s.freeboard.toFixed(1)} m`,
      `GM ${s.gm.toFixed(2)} m`,
      `最高航速 ${s.maxSpeedKn.toFixed(1)} 節`,
      s.overloaded ? '超載：請加大船體或減少零件' : '',
      s.capsizeRisk ? '高翻覆風險：請加寬船體' : '',
      bad ? `${bad} 個零件超出可放置範圍` : '',
    ].filter(Boolean).join('\n');
  }
  ocean.update(ms / 1000);
  controls.update();
  renderer.render(scene, camera);
});
