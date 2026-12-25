// next_finish.js - "Surface finish" under View: the marks that the teeth leave on what a program cuts, reckoned from its feed, its speed and the number of teeth
// (flute_sweep.js does it exactly, on the graphics card; finish.js by light only, for a card that can't). Only a picture at rest has them: while something moves
// the plain cut is drawn. createFinish() is the part in the 3D view (next_stage.js), createFinishBox() the checkbox and the line of words beside it.
import { cuttingData } from './finish.js';

/** The end of a flat cutter is ground a little hollow, so that only its rim touches the floor. At 0 every floor would be as flat as glass, which none is. Degrees */
export const HOLLOW = 1;
const REST_MS = 200, SLOW_MS = 900;          // so long nothing may move before the marks are made; so long nobody is told that they are being drawn
const RAD = Math.PI / 180;
const MARKS = ['flat', 'ball', 'bull'];

/** The passes of a program that leave marks which can be shown: [{i: which move, pitch: inches a tooth, tool}], and the tools of which nobody has said how many teeth they have.
 *  src: {segments, toolProfiles} */
export function passesOf(src) {
  const passes = [], unsaid = new Set();
  (src.segments || []).forEach((s, i) => {
    const p = (src.toolProfiles || {})[s.tool], cut = MARKS.includes((p && p.shape) || 'flat') && s.start && s.end[2] === s.start[2] && cuttingData(s, p);
    if (!cut) return;
    passes.push({ i, pitch: cut.pitch, tool: s.tool });
    if (!(p && p.flutes)) unsaid.add(s.tool);
  });
  return { passes, unsaid: [...unsaid].sort((a, b) => a - b) };
}

/**
 * A place where the marks can be seen well: on a floor, where they show best, else on a wall that a pass has left. src: {segments, toolTable}; passes: passesOf()'s, only those that are cut;
 * map: the cut from above, {lo, span, w, h, z} (stockHd.heightField()); bottom: of the block. -> {p, az, el, half, pitch, wall}, or null
 */
export function goodPlace(src, passes, map, bottom = -Infinity) {
  if (!map || !passes.length) return null;
  const cell = Math.max(map.span[0] / map.w, map.span[1] / map.h), top = map.lo[2] + map.span[2];
  const z = (x, y) => { const i = Math.floor((x - map.lo[0]) / map.span[0] * map.w), j = Math.floor((y - map.lo[1]) / map.span[1] * map.h); return i < 0 || j < 0 || i >= map.w || j >= map.h ? -Infinity : map.z[j * map.w + i]; };
  // is anything of the piece between p and somebody who looks from (dx, dy, dz)?
  const open = (p, [dx, dy, dz]) => { for (let t = 2.5 * cell; p[2] + dz * t < top; t += cell) if (z(p[0] + dx * t, p[1] + dy * t) > p[2] + dz * t) return false; return true; };
  const step = Math.max(1, Math.floor(passes.length / 3000));
  let best = null;
  for (let n = passes.length - 1; n >= 0; n -= step) {
    const { i, pitch, tool } = passes[n], s = src.segments[i], r = (Number((src.toolTable || {})[tool]) || 0) / 2, pts = s.points && s.points.length > 1 ? s.points : [s.start, s.end], k = Math.floor((pts.length - 1) / 2), a = pts[k], b = pts[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!r || l < 1e-6) continue;
    const m = [0, 1].map((q) => (a[q] + b[q]) / 2), t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], long = Math.min(1, Math.hypot(s.end[0] - s.start[0], s.end[1] - s.start[1]) / 0.3), depth = z(...m), worth = (wall, high) => (wall ? Math.min(1, high / 0.2) : 2) + long + Math.min(1, pitch / 0.004);
    const put = (p, az, el, wall, high) => { const v = worth(wall, high); if (!best || v > best.v + 1e-9) best = { v, p, az, el, half: Math.max(0.02, Math.min(0.3, 26 * pitch)), pitch, wall }; };
    const look = (p, az, els, wall, high) => { for (const el of els) { const c = Math.cos(el * RAD); if (open(p, [Math.cos(az * RAD) * c, Math.sin(az * RAD) * c, Math.sin(el * RAD)])) { put(p, az, el, wall, high); return; } } };
    for (const side of [1, -1]) {
      const out = [-t[1] * side, t[0] * side], up = z(m[0] + out[0] * (r + 1.6 * cell), m[1] + out[1] * (r + 1.6 * cell)), foot = Math.max(s.end[2], bottom), high = up - foot;
      // (the metal stands beside it, and the air is where the cutter was: not the wall of a groove that something else has widened)
      if (high < 0.03 || z(m[0] + out[0] * (r - 1.6 * cell), m[1] + out[1] * (r - 1.6 * cell)) > foot + 0.01) continue;
      look([m[0] + out[0] * r, m[1] + out[1] * r, foot + high / 2], Math.atan2(-out[1], -out[0]) * 180 / Math.PI + 20, [30, 45, 60], true, high);
    }
    if (s.end[2] > bottom && Math.abs(depth - s.end[2]) < 0.004) look([m[0], m[1], s.end[2]], Math.atan2(t[1], t[0]) * 180 / Math.PI + 60, [50, 65, 80], false, 0);
  }
  return best;
}

/**
 * The marks in the 3D view. hd: stock_hd.js; ctx: {viewer, given(): what the view was given to cut ({key, segments, toolTable, toolProfiles}), or null, seen(): the plain cut is in the view, lying still, told(what)}
 * what: {kind: 'teeth' | 'light', state: 'making' | 'drawing' | 'shown' | 'none' | 'cannot', far: one has to zoom in to see them, unsaid: tools}, or null while it is off or something else is in the view
 */
export function createFinish(hd, ctx) {
  let kind = hd ? 'teeth' : '', on = false, making = false, version = '', since = 0, known = { of: null }, last = 'null', ask = 0;
  if (hd && hd.setCalm) { hd.setCalm(true); if (hd.setPeaks) hd.setPeaks(false); }
  const passes = () => { const src = ctx.given(); if (known.of !== src) known = { of: src, ...(src ? passesOf(src) : { passes: [], unsaid: [] }) }; return known; };
  const done = () => { const { passes: all } = passes(), upto = hd.done ?? Infinity; return all.length && all[all.length - 1].i < upto ? all : all.filter((q) => q.i < upto); };
  function tell(what) { const text = JSON.stringify(what); if (text === last) return; last = text; ctx.told(what); }
  /** the shaders for it: made once, while the page goes on */
  function make() {
    if (kind !== 'teeth' || hd.flutesReady || making) return;
    making = true;
    hd.prepareFlutes().then(() => {}, (e) => { if (hd.gone) return; console.warn('the exact tooth marks are off:', e); kind = 'light'; }).then(() => { making = false; ctx.viewer.requestRedraw(); });
  }
  return {
    /** what this display can show of it; '': nothing */
    get kind() { return kind; },
    get on() { return on; },
    set(want) {
      on = !!want && !!kind;
      if (on) make(); else if (hd && hd.finished) hd.setFinish(null);
      since = 0; version = '';
      if (hd) ctx.viewer.requestRedraw();
      if (!on) tell(null);
    },
    /** at every frame */
    tick(now) {
      if (!on) return;
      const src = ctx.given();
      if (!src || !ctx.seen()) { tell(null); version = ''; return; }
      // (a program with a T-slot or dovetail cutter has a shader of its own)
      if (kind === 'teeth' && hd.flutesReady === false) make();
      if (making) { tell({ kind, state: 'making' }); return; }
      const v = `${hd.key} ${hd.version}`;
      if (v !== version) { version = v; since = now; }
      if (now - since < REST_MS) return;
      if (!hd.exact) { tell({ kind, state: 'cannot' }); return; }
      if (!hd.finished) { hd.setFinish(src, new Map(), 1, kind === 'teeth' ? HOLLOW : null); ctx.viewer.requestRedraw(); return; }
      const cut = known.at === version ? known.cut : done(), wide = known.at === version ? known.wide : cut.reduce((n, q) => Math.max(n, q.pitch), 0);
      Object.assign(known, { at: version, cut, wide });
      if (!cut.length) { tell({ kind, state: 'none' }); return; }
      if (!ctx.viewer.fineShown) { ask ||= now; if (now - ask > SLOW_MS) tell({ kind, state: 'drawing' }); return; }
      ask = 0;
      tell({ kind, state: 'shown', far: ctx.viewer.perPixel > 0.3 * wide, unsaid: known.unsaid });
    },
    /** where to look to see them: goodPlace()'s, or null */
    place() { const src = ctx.given(); return on && src && hd.key ? goodPlace(src, done(), hd.heightField(512), hd.bounds ? hd.bounds.min[2] : -Infinity) : null; },
  };
}

/** what is said of it, in one line; what: as createFinish() tells it */
export function finishWords(what) {
  if (!what) return '';
  const { kind, state, unsaid = [], far } = what;
  if (state === 'making') return 'Surface finish: getting ready';
  if (state === 'drawing') return 'Surface finish: being drawn';
  if (state === 'cannot') return 'Surface finish: this program has too many moves for it';
  if (state === 'none') return 'Surface finish: nothing is cut here yet that leaves marks';
  const teeth = unsaid.length ? ` ${unsaid.slice(0, 4).map((t) => `T${t}`).join(', ')}${unsaid.length > 4 ? ' and others' : ''}: 2 teeth taken, the tool table does not say.` : '';
  return `Surface finish: ${kind === 'light' ? 'about how the teeth mark it' : 'the marks of the teeth'}, reckoned from feed, speed and number of teeth. No chatter, tool wear or runout.${teeth}${far ? ' They are fine: zoom in to see them.' : ''}`;
}

/** The checkbox, and the line over the view. boxes: {row: the label with the checkbox in it, line: the element for the words}; ctx: {el, keep, stage} */
export function createFinishBox({ row, line }, { el, keep, stage }) {
  const tick = row.querySelector('input'), words = el('span', ''), zoom = el('button', '', 'Zoom in');
  zoom.title = 'Goes close to a place where they can be seen well. Corner, under View, goes back';
  zoom.onclick = () => stage.lookClose();
  line.replaceChildren(words, zoom);
  row.hidden = !stage.finish.kind;
  line.hidden = true;
  tick.checked = !row.hidden && keep.get('finish', '') === '1';
  const set = () => stage.finish.set(tick.checked);
  tick.onchange = () => { keep.set('finish', tick.checked ? '1' : ''); set(); };
  if (tick.checked) set();
  return { told(what) { line.hidden = !what; words.textContent = finishWords(what); zoom.hidden = !(what && what.state === 'shown' && what.far); } };
}
