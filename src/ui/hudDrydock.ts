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
  drag(x: number, y: number): void;
  drop(x: number, y: number): void;
  cancel(): void;
}

const SLIDERS: [keyof HullParams, string, number, number, number][] = [
  ['length', '船長', 80, 200, 4], ['beam', '船寬', 12, 40, 2], ['height', '船高', 6, 18, 1],
];

export function createHud(root: HTMLElement, act: HudActions) {
  const tools: [Tool, string][] = [
    ...Object.values(CATALOG).map((d): [Tool, string] => [d.type, `${d.name}（${d.mass} t）`]),
  ];
  root.innerHTML = `
    <section id="left">
      <select id="preset" aria-label="預設船">${PRESETS.map((p, i) => `<option value="${i}">${p.name}</option>`).join('')}</select>
      ${SLIDERS.map(([k, n, min, max, step]) =>
        `<label>${n}<input data-k="${k}" type="range" min="${min}" max="${max}" step="${step}"></label>`).join('')}
      <p id="stats"></p>
    </section>
    <section id="right">
      <div class="grid parts">${tools.map(([t, n]) => `<button data-tool="${t}">${n}</button>`).join('')}</div>
      <div class="actions"><button id="rot">旋轉</button><button id="mir">對稱</button><button data-tool="erase">拆除</button><button id="undo">復原</button><button id="hullbtn" aria-pressed="false">船體</button></div>
      <p id="msg" role="status"></p>
    </section>`;
  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  $('#hullbtn').onclick = () => $('#hullbtn').setAttribute('aria-pressed', String(root.classList.toggle('hull-open')));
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
  // 手機：從零件列往上拖到甲板；水平滑動仍是捲動清單
  const LIFT = 60; // 預覽顯示在手指上方
  root.querySelectorAll<HTMLButtonElement>('.parts button').forEach((b) => {
    let from: number | null = null, dragging = false;
    b.onpointerdown = (e) => { if (e.pointerType !== 'mouse') from = e.clientY; dragging = false; };
    b.onpointermove = (e) => {
      if (from === null) return;
      if (!dragging && from - e.clientY > 16) { dragging = true; act.tool(b.dataset.tool as Tool); }
      if (dragging) act.drag(e.clientX, e.clientY - LIFT);
    };
    b.onpointerup = (e) => {
      if (dragging) {
        const y = e.clientY - LIFT;
        if (y < root.getBoundingClientRect().top) act.drop(e.clientX, y);
        else act.cancel();
      }
      from = null;
    };
    b.onpointercancel = () => { if (dragging) act.cancel(); from = null; };
  });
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
