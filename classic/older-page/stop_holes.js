// stop_holes.js: the outline of a full-screen question layer with holes over the stop keys.
//
// A question (askConfirm in app.js) covers the page so nothing behind it is pressed by
// accident, but E-STOP, MOTION STOP and RESET must stay usable while it is open. The layer is
// clipped with this path ("evenodd": every rectangle after the first is a hole); a clipped-out
// area is not hit by the pointer either, so a press there reaches the key underneath.

export const STOP_KEYS = ['b-estop', 'b-hold', 'b-reset'];

// w, h: size of the layer (the window); rects: {left, top, width, height} of the keys in the
// same coordinates; pad: px of the key's surroundings also left uncovered (its border, a slip).
export function holesPath(w, h, rects, pad = 3) {
  const n = (v) => Math.round(v * 10) / 10;
  let d = `M0 0H${n(w)}V${n(h)}H0Z`;
  for (const r of rects) {
    if (!r || !(r.width > 0) || !(r.height > 0)) continue;   // a hidden key has no box
    const x0 = Math.max(0, r.left - pad), y0 = Math.max(0, r.top - pad);
    const x1 = Math.min(w, r.left + r.width + pad), y1 = Math.min(h, r.top + r.height + pad);
    if (x1 > x0 && y1 > y0) d += `M${n(x0)} ${n(y0)}H${n(x1)}V${n(y1)}H${n(x0)}Z`;
  }
  return d;
}
