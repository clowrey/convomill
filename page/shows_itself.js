// shows_itself.js - when the finished part in the 3D view may move by itself (simulator/next_stage.js does it, planner/read-program/ending.js says how): not for whoever asked their device for less motion,
// and whoever touches the page is no longer shown anything.

/** what createStage() asks: does this device ask for less motion? */
export const wantsStill = (win) => !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);

/** a press, a key or another number in a field ends it. (The wheel only comes nearer) */
export function touchEnds(doc, settle) {
  for (const e of ['pointerdown', 'keydown', 'input']) doc.addEventListener(e, () => settle(false), { capture: true, passive: true });
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) settle(true); });
}

/** a program that was opened shows itself once. again(name): is it another one than before? It is given to the view twice then: its holdings are known a moment later than its moves */
export function createGreeting({ now = () => performance.now(), most = 6000 } = {}) {
  let was = null, at = 0;
  return { again(name) { if (name !== was) { was = name; at = now(); } return !!name && now() - at < most; }, over() { at = -Infinity; } };
}
