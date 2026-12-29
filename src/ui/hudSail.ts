export interface SailActions {
  toggle(): void;
  throttle(delta: number): void;
  rudder(v: number): void;
  salvo(): void;
}

export function createSailHud(act: SailActions) {
  const root = document.createElement('div');
  root.id = 'sail';
  root.innerHTML = `
    <button id="go">開始試航</button>
    <p id="sailinfo" role="status" hidden></p>
    <div id="controls" hidden>
      <button id="port">左舵</button><button id="stbd">右舵</button>
      <button id="slow">減速</button><button id="fast">加速</button><button id="salvo">齊射</button>
    </div>`;
  document.body.append(root);
  const $ = (s: string) => root.querySelector<HTMLElement>(s)!;
  $('#go').onclick = () => { $('#go').blur(); act.toggle(); };
  $('#slow').onclick = () => act.throttle(-0.25);
  $('#fast').onclick = () => act.throttle(0.25);
  $('#salvo').onclick = () => { $('#salvo').blur(); act.salvo(); };
  for (const [id, v] of [['#port', -1], ['#stbd', 1]] as const) {
    const el = $(id);
    el.onpointerdown = (e) => { el.setPointerCapture(e.pointerId); act.rudder(v); };
    el.onpointerup = el.onpointercancel = () => act.rudder(0);
  }
  return {
    setSailing(on: boolean) {
      $('#go').textContent = on ? '返回船塢' : '開始試航';
      $('#controls').hidden = $('#sailinfo').hidden = !on;
    },
    info: (text: string) => ($('#sailinfo').textContent = text),
  };
}
