// timeline_drag.js - the time line under a mouse or a finger. A mouse says where it is several times for one picture, and each time cost a look through the whole program. So the first word is taken at once, and of
// all that come before the next picture only the last one counts.
/** t: the time line's element; seek(share): goes there, 0 to 1; hold(on): it is being dragged */
export function dragTimeline(t, seek, hold = () => {}, { ask = requestAnimationFrame, stop = cancelAnimationFrame } = {}) {
  let next = null, waits = 0;
  const at = (e) => { const r = t.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  const to = (share) => { if (waits) { next = share; return; } waits = ask(picture); seek(share); };
  function picture() { waits = 0; if (next === null) return; const share = next; next = null; to(share); }
  t.onpointerdown = (e) => { t.setPointerCapture(e.pointerId); hold(true); to(at(e)); t.onpointermove = (m) => to(at(m)); };
  // (let go: it is where the hand was last, whether there was a picture of it or not)
  t.onpointerup = t.onpointercancel = () => { if (!t.onpointermove) return; t.onpointermove = null; if (waits) { stop(waits); waits = 0; } if (next !== null) { const share = next; next = null; seek(share); } hold(false); };
}
