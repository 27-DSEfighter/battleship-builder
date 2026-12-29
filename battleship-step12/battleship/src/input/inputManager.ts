export interface BuildCommands {
  hover(x: number, y: number): void;
  tap(x: number, y: number): void;
  rotate(): void;
  toggleMirror(): void;
  undo(): void;
}

export function bindBuildInput(el: HTMLElement, cmd: BuildCommands) {
  const active = new Set<number>();
  let start: { x: number; y: number; t: number } | null = null;

  el.addEventListener('pointerdown', (e) => {
    active.add(e.pointerId);
    // 多指（縮放）或右鍵（旋轉視角）不算點擊
    start = active.size === 1 && e.button === 0 ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') cmd.hover(e.clientX, e.clientY);
  });
  const end = (e: PointerEvent) => {
    active.delete(e.pointerId);
    if (e.type === 'pointerup' && start &&
        Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8 && e.timeStamp - start.t < 250)
      cmd.tap(e.clientX, e.clientY);
    start = null;
  };
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);

  addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); cmd.undo(); }
    else if (k === 'r') cmd.rotate();
    else if (k === 'm') cmd.toggleMirror();
  });
}
