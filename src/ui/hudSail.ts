import type { BattleMode } from '../core/battle';
import type { PartType } from '../core/types';

export const GUN_GROUPS: [PartType, string][] = [
  ['turret_triple_380', '380'], ['turret_twin_203', '203'], ['sec_gun_127', '127'],
];

export interface SailActions {
  toggle(): void;
  throttle(delta: number): void;
  stop(): void;
  rudder(v: number): void;
  range(m: number): void;
  fire(type?: PartType): void; // 不指定 = 全部齊射
}

export function createSailHud(act: SailActions) {
  const root = document.createElement('div');
  root.id = 'sail';
  root.innerHTML = `
    <button id="go">開始試航</button>
    <select id="mode" aria-label="模式"><option value="practice">打靶</option><option value="endless">無盡波次</option><option value="daily">每日挑戰</option></select>
    <p id="sailinfo" role="status" hidden></p>
    <div id="controls" hidden>
      <div class="aim">射距 <output id="rangeText"></output><button id="near">−10</button><input id="range" type="range" min="100" max="900" step="10" aria-label="射距"><button id="far">+10</button></div>
      <div class="row">${GUN_GROUPS.map(([t], i) => `<button data-gun="${t}">${i + 1}</button>`).join('')}<button id="salvo">全部齊射</button></div>
      <div class="row"><button id="port">◀ 左舵</button><button id="slow">減速</button><button id="halt">停車</button><button id="fast">加速</button><button id="stbd">右舵 ▶</button></div>
    </div>`;
  document.body.append(root);
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const click = (s: string, f: () => void) => { const b = $(s); b.onclick = () => { b.blur(); f(); }; };
  click('#go', act.toggle);
  click('#slow', () => act.throttle(-0.25));
  click('#fast', () => act.throttle(0.25));
  click('#halt', act.stop);
  click('#salvo', () => act.fire());
  click('#near', () => act.range(Number($<HTMLInputElement>('#range').value) - 10));
  click('#far', () => act.range(Number($<HTMLInputElement>('#range').value) + 10));
  GUN_GROUPS.forEach(([t]) => click(`[data-gun="${t}"]`, () => act.fire(t)));
  const slider = $<HTMLInputElement>('#range');
  slider.oninput = () => act.range(Number(slider.value));
  for (const [id, v] of [['#port', -1], ['#stbd', 1]] as const) {
    const el = $(id);
    el.onpointerdown = (e) => { el.setPointerCapture(e.pointerId); act.rudder(v); };
    el.onpointerup = el.onpointercancel = () => act.rudder(0);
  }
  return {
    setSailing(on: boolean) {
      $('#go').textContent = on ? '返回船塢' : '開始試航';
      $('#mode').hidden = on;
      $('#controls').hidden = $('#sailinfo').hidden = !on;
    },
    mode: () => $<HTMLSelectElement>('#mode').value as BattleMode,
    setRange(m: number) { slider.value = String(m); $('#rangeText').textContent = `${m} m`; },
    setGun(type: PartType, text: string, enabled: boolean, selected: boolean) {
      const b = $<HTMLButtonElement>(`[data-gun="${type}"]`);
      b.textContent = text;
      b.disabled = !enabled;
      b.setAttribute('aria-pressed', String(selected));
    },
    info: (text: string) => ($('#sailinfo').textContent = text),
  };
}
