import { CATALOG } from '../core/catalog';
import { PRESETS } from '../core/presets';
import type { HullParams, PartType } from '../core/types';

export type Tool = PartType | 'erase';
export interface HudActions {
  preset(i: number): void;
  beginHull(): void;
  hull(k: keyof HullParams, v: number): void;
  tool(t: Tool): void;
  rotate(): void;
  mirror(): void;
  undo(): void;
}

const SLIDERS: [keyof HullParams, string, number, number, number][] = [
  ['length', '船長', 80, 200, 4], ['beam', '船寬', 12, 40, 2], ['height', '船高', 6, 18, 1],
];

export function createHud(root: HTMLElement, act: HudActions) {
  const tools: [Tool, string][] = [
    ...Object.values(CATALOG).map((d): [Tool, string] => [d.type, `${d.name}（${d.mass} t）`]),
    ['erase', '拆除'],
  ];
  root.innerHTML = `
    <button id="drawer">展開／收合面板</button>
    <section id="left">
      <select id="preset" aria-label="預設船">${PRESETS.map((p, i) => `<option value="${i}">${p.name}</option>`).join('')}</select>
      ${SLIDERS.map(([k, n, min, max, step]) =>
        `<label>${n}<input data-k="${k}" type="range" min="${min}" max="${max}" step="${step}"></label>`).join('')}
      <p id="stats"></p>
    </section>
    <section id="right">
      <div class="grid">${tools.map(([t, n]) => `<button data-tool="${t}">${n}</button>`).join('')}</div>
      <div class="grid three"><button id="rot">旋轉 (R)</button><button id="mir">對稱 (M)</button><button id="undo">復原</button></div>
      <p id="msg" role="status"></p>
    </section>`;
  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  $('#drawer').onclick = () => root.classList.toggle('closed');
  const select = $<HTMLSelectElement>('#preset');
  select.onchange = () => act.preset(Number(select.value));
  const inputs = [...root.querySelectorAll<HTMLInputElement>('input')];
  inputs.forEach((el) => {
    let editing = false; // 一次拖曳只記一筆復原
    el.oninput = () => {
      if (!editing) { act.beginHull(); editing = true; }
      act.hull(el.dataset.k as keyof HullParams, Number(el.value));
    };
    el.onchange = () => (editing = false);
  });
  const toolButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-tool]')];
  toolButtons.forEach((b) => (b.onclick = () => act.tool(b.dataset.tool as Tool)));
  $('#rot').onclick = act.rotate;
  $('#mir').onclick = act.mirror;
  $('#undo').onclick = act.undo;

  return {
    setHull: (h: HullParams) => inputs.forEach((el) => (el.value = String(h[el.dataset.k as keyof HullParams]))),
    setState(tool: Tool, mirror: boolean) {
      toolButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
      $('#mir').setAttribute('aria-pressed', String(mirror));
    },
    stats: (text: string) => ($('#stats').textContent = text),
    message: (text: string) => ($('#msg').textContent = text),
  };
}
