// cut_button.js - the one button that starts and stops the machine (the new page and Classic).
//
// What it does now comes from now(): {kind, text, act, off}
//   tap   a step that starts nothing on the machine: on a click
//   hold  starts or continues a cut: only after it was held for HOLD_MS
//   stop  stops the machine: at the touch, not at the release
// So a second tap after a stop, or taps in a row, can never start the machine. Letting go, leaving the
// button, or the page losing the focus ends a hold.
export const HOLD_MS = 600;
const SETTLE_MS = 350;       // a tap meant for the label before is not taken for the new one

/** ctx: {now(), start(), stop()} */
export function createCutButton(b, ctx) {
  let tid = 0;
  let shownAt = -Infinity;
  const release = () => { clearTimeout(tid); tid = 0; b.classList.remove('holding'); };
  const down = () => {
    if (b.disabled || tid) return;
    const m = ctx.now();
    if (!m || m.off) return;
    if (m.kind === 'stop') { ctx.stop(); return; }
    if (m.kind !== 'hold') return;
    b.classList.add('holding');
    tid = setTimeout(() => {
      release();
      const n = ctx.now();
      if (!b.disabled && n && n.kind === 'hold' && !n.off && n.text === m.text) ctx.start();       // still the same as when it was pressed
    }, HOLD_MS);
  };
  b.addEventListener('click', () => {
    const m = ctx.now();
    if (m && m.kind === 'tap' && !m.off && performance.now() - shownAt >= SETTLE_MS) m.act();
  });
  b.addEventListener('pointerdown', (e) => { if (!e.button) down(); });
  for (const n of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(n, release);
  b.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) down(); });
  b.addEventListener('keyup', release);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
  return {
    /** as if it was let go: what it is on goes off the screen */
    release,
    /** show what the button does now */
    render() {
      const m = ctx.now();
      if (!m) { b.disabled = true; return; }
      const face = `${m.kind} ${m.text}`;
      if (b.dataset.face !== face) {
        b.dataset.face = face;
        for (const k of ['tap', 'hold', 'stop']) b.classList.toggle(k, k === m.kind);
        b.firstElementChild.textContent = m.text;
        shownAt = performance.now();
      }
      b.disabled = !!m.off;
    },
  };
}
