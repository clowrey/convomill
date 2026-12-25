// part_feature.js - what somebody has pressed in the view, in words that are not the planner's: "4 holes 0.266, right through". The list of cuts goes by cuts, and one hole
// can take four of them (a spot, a drill, a tap, a chamfer); here they are put together again, with those that are alike, the part's own numbers that say how big it is
// (part_sizes.js), and the places in the program where a mark goes. Pure functions: no page (test_next_here.mjs). Lengths are inches unless it says something else.

const HOLE = /^(drill|bore|plunge|ream|tap|thread|npt)$/, ROUND = /^(outline|trim|edge)$/;
const low = (s) => String(s).toLowerCase().replace(/\bnpt\b/g, 'NPT').replace(/\br(?=\d)/g, 'R').replace(/\bm(?=\d)/g, 'M'), up = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const near = (a, b, by = 6e-4) => Math.abs(a - b) < by;
/** the pocket a cut belongs to: its place in the program, with its side; '' for any other cut */
const pocketOf = (key) => { const m = /^([+-][XYZ] )?(?:pocket|walls) (.*?)(?: rest \d+)?$/.exec(key); return m ? `${m[1] || ''}${m[2]}` : ''; };
/** the size at the end of a hole's key: 'drill 0.266', 'pilot 0.201 0.266' */
const holeSize = (key) => Number(/([\d.]+)(?:#\d+)?$/.exec(key)?.[1]) || 0;
const threadOf = (cut) => (cut.thread ? cut.thread : /^(?:TAP|THREAD MILL|THREAD|PIPE TAP) (.+)$/.exec(cut.title)?.[1] || '');

/**
 * The feature that a cut belongs to. rows: [{cut, ...}] of the list (next_cuts.js), key: the cut that was found, holes: the sizes of the part's round holes ({d, n, thread, ream})
 * -> {type: 'hole' | 'pocket' | 'outside' | 'face' | 'edge' | 'curves' | 'text' | 'sink' | 'other', main: the cut that says what it is, cuts: [its cuts, in the order of the list], hole: the row of holes, or null, last: the last cut along its walls, or null}
 */
export function featureOf(rows, key, holes = []) {
  const all = rows.map((r) => r.cut), cut = all.find((c) => c.key === key);
  if (!cut) return null;
  const mine = all.filter((c) => (c.holding || 0) === (cut.holding || 0)), pocket = pocketOf(key), only = (type) => ({ type, main: cut, cuts: [cut], hole: null, last: null });
  if (pocket) {
    const cuts = mine.filter((c) => pocketOf(c.key) === pocket), main = cuts.find((c) => c.kind === 'pocket') || cut;
    return { type: 'pocket', main, cuts, hole: null, last: cuts.find((c) => c.kind === 'walls') || null };
  }
  if (ROUND.test(cut.kind)) { const cuts = mine.filter((c) => ROUND.test(c.kind)); return { type: 'outside', main: cuts.find((c) => c.kind === 'outline') || cut, cuts, hole: null, last: cuts.filter((c) => c.kind === 'edge').pop() || null }; }
  if (HOLE.test(cut.kind)) {
    // which size of hole: by its thread, by what its reamer makes, or by its own size
    const thread = threadOf(cut), size = holeSize(key), reamed = mine.find((c) => c.kind === 'ream' && (c === cut || (cut.notes || []).some((n) => n.includes(`reamed to ${c.title.replace('REAM ', '')} `)))) || null;
    const hole = holes.find((h) => (thread ? h.thread === thread : near(h.d, reamed ? holeSize(reamed.key) : size))) || null, d = hole ? hole.d : reamed ? holeSize(reamed.key) : size, name = hole && hole.thread;
    const cuts = mine.filter((c) => HOLE.test(c.kind) && (c === cut || c === reamed || (name && threadOf(c) === name) || (!threadOf(c) && c.kind !== 'ream' && near(holeSize(c.key), d)) || (reamed && (c.notes || []).some((n) => n.includes(`reamed to ${reamed.title.replace('REAM ', '')} `)))));
    // (a hole of the same size that is reamed and one that is not have each their own drill)
    return { type: 'hole', main: cuts.find((c) => threadOf(c)) || reamed || cuts.find((c) => c.kind === 'drill' && !/pilot /.test(c.key)) || cuts.find((c) => !/pilot /.test(c.key)) || cut, cuts, hole, last: null };
  }
  return only({ face: 'face', chamfer: 'edge', bevel: 'edge', broken: 'edge', rounding: 'edge', surface: 'curves', bulk: 'curves', fillet: 'curves', engrave: 'text', text: 'text', sink: 'sink' }[cut.kind] || 'other');
}

/** What it is. box: the part's {min, max} in the program of its holding, or null; say(inches): a length in the part's unit */
export function featureWords(f, box, say) {
  const { main } = f, size = (/([\d.]+(?: × [\d.]+)?)/.exec(main.title) || ['', ''])[1], n = Math.max(...f.cuts.map((c) => c.n || 1)), z = Math.min(...f.cuts.filter((c) => Number.isFinite(c.z)).map((c) => c.z));
  const drill = f.cuts.find((c) => c.kind === 'drill' && !/pilot /.test(c.key)), d = f.hole ? f.hole.d : holeSize(main.key), open = !!box && z <= box.min[2] + 2e-3;
  // (a drill's point goes deeper than the hole)
  const deep = !box || !Number.isFinite(z) ? '' : open ? 'right through' : `${say(box.max[2] - z - (drill && f.type === 'hole' ? 0.3004 * holeSize(drill.key) : 0))} deep`, withDeep = (s) => [s, deep].filter(Boolean).join(', ');
  if (f.type === 'hole') {
    const thread = (f.hole && f.hole.thread) || f.cuts.map(threadOf).find(Boolean), fit = f.cuts.some((c) => c.kind === 'ream'), what = thread ? `with thread ${thread}` : `${/^COUNTERBORE/.test(main.title) ? size : f.hole ? say(d) : size}${fit ? ', reamed' : ''}`;
    if (/^COUNTERBORE/.test(main.title)) return withDeep(`${n > 1 ? `${n} counterbores` : 'Counterbore'} ${what}`);
    return withDeep(n > 1 ? `${n} holes ${what}` : `Hole ${what}`);
  }
  if (f.type === 'pocket') {
    const name = /(OPEN POCKET|ROUND POCKET|POCKET|WINDOW|SLOT)/.exec(main.title), what = { 'OPEN POCKET': 'Step', 'ROUND POCKET': 'Round pocket', POCKET: 'Pocket', WINDOW: 'Window', SLOT: 'Slot' }[name && name[1]] || 'Pocket';
    return withDeep(`${what} ${size}`);
  }
  if (f.type === 'outside') return `The outside${size ? `, ${size}` : ''}`;
  if (f.type === 'face') return 'The top face';
  if (f.type === 'edge') return main.kind === 'broken' ? 'Sharp edges, broken' : up(low(main.title));
  if (f.type === 'curves') return main.kind === 'surface' ? 'Curved faces' : up(low(main.title));
  return `${n > 1 ? `${n} × ` : ''}${up(low(main.title))}`;
}
/** a cut of it, in a word or two: 'Clear it', 'Last cut along the walls', 'Drill', 'Tap' */
export function stepWords(cut, f) {
  if (/\brest \d+$/.test(cut.key)) return 'Its corners';
  return { pocket: 'Clear it', walls: 'Its walls', outline: 'Round it', trim: 'Trim it', edge: 'Its last cut', drill: /pilot /.test(cut.key) ? 'Drill it first' : 'Drill', bore: 'Bore', plunge: 'Plunge', ream: 'Ream', tap: 'Tap', thread: 'Mill the thread', npt: 'Pipe thread' }[f.type === 'pocket' || f.type === 'outside' || f.type === 'hole' ? cut.kind : ''] || up(low(cut.title));
}
/** the keys of the cuts that are the same thing in another place: the same name, the same kind and the same way up of the part */
export const alikeOf = (rows, cut) => rows.map((r) => r.cut).filter((c) => c.kind === cut.kind && c.title === cut.title && (c.holding || 0) === (cut.holding || 0) && !!c.must === !!cut.must).map((c) => c.key);

/** A press on something that is left out: no move of the program is there. Which cut would make it: its key, or ''. places: placesIn() (next_pick.js); without holdings one with only p in it */
export function leftOutAt(rows, places) {
  for (const { h, p } of places) for (const { cut } of rows) {
    if (!cut.skip || !cut.at || !cut.at.length || (h && cut.holding && cut.holding !== h.n) || p[2] < cut.z - 0.03) continue;
    const middle = pocketOf(cut.key).replace(/^[+-][XYZ] /, '').split(' ').map(Number);
    if (cut.kind === 'pocket' && cut.size ? cut.size.every((s, a) => Math.abs(p[a] - middle[a]) < s / 2 + 0.02) : cut.kind === 'pocket' ? near(p[2], cut.z, 0.025) : HOLE.test(cut.kind) || cut.kind === 'sink' ? cut.at.some(([x, y]) => Math.hypot(p[0] - x, p[1] - y) < (holeSize(cut.kind === 'sink' ? cut.key.replace(/ \d+$/, '') : cut.key) || 0.25) / 2 + 0.02) : false) return cut.key;
  }
  return '';
}

// ------------------------------------------------------------------ how big it is, where the part has that as a number
const number = (text) => { const m = /^(?:(\d+)[ -])?(\d+(?:\.\d+)?|\.\d+)(?:\/(\d+(?:\.\d+)?))?$/.exec(String(text).trim()); return m ? Number(m[1] || 0) + Number(m[2]) / Number(m[3] || 1) : NaN; };
const HINT = { hole: /hole|bore|dia|drill|thread|screw|bolt|pin|ream|tap|shaft|bearing/i, pocket: /pocket|slot|window|recess|step|deep|depth|cut-?out|opening/i, outside: /length|width|long|wide|outside|across|plate|block|^[xy]$|size/i, sink: /sink|head|dia/i };
/** The fields of 1 Part's Sizes that say how big it is. cells: [{id, text, label, title, name, words}] (next_sizes.js), f: featureOf()'s, box: the part, k: the part's units in an inch
 *  -> some of them. One counts when its number is one of the feature's and its name speaks of such a thing: half of them are radii, and a thickness can be as big as a hole */
export function sizesOf(cells, f, box, k) {
  if (f.type === 'text') return cells.filter((c) => c.words).slice(0, 3);
  const hint = HINT[f.type];
  if (!hint) return [];
  const z = Math.min(...f.cuts.filter((c) => Number.isFinite(c.z)).map((c) => c.z)), title = (/([\d.]+)(?: × ([\d.]+))?/.exec(f.main.title) || []).slice(1).filter(Boolean).map(Number), over = f.type === 'pocket' && box ? [(box.max[2] - z) * k] : [];
  const nums = f.type === 'hole' ? [f.hole ? f.hole.d * k : holeSize(f.main.key) * k] : f.type === 'pocket' && f.main.size ? [...f.main.size.map((v) => v * k), ...over] : [...title, ...over], by = k > 2 ? 0.02 : 1.1e-3;
  // (a hole for a thread is said by the thread, and its drill's size is nobody's number)
  if (f.hole && f.hole.thread) return [];
  const is = (c) => { const v = number(c.text), half = /\bradius\b|\br\b|_r$/i.test(`${c.label} ${c.id}`) && f.type === 'hole'; return !c.words && nums.some((n) => near(half ? 2 * v : v, n, by)); };
  // a list of features: the fields of that one of them
  if (cells.some((c) => /^\d+\./.test(c.id))) {
    const first = cells.find((c) => /^\d+\.(?:dia|size\.0|cbore\.dia|csink\.dia)$/.test(c.id) && is(c));
    return first ? cells.filter((c) => c.id.startsWith(`${first.id.split('.')[0]}.`) && /\.(?:dia|depth|size\.\d|r|width)$/.test(c.id)) : [];
  }
  return cells.filter((c) => is(c) && hint.test(`${c.label} ${c.title || ''}`)).slice(0, 4);
}

/** For a part that is a list of features, whose program has no list of cuts: which of them is there. p: the place, inches in the program; k: the spec's units in an inch
 *  -> its number in spec.features, or -1: none, or more than its flat top is there */
export function specAt(spec, p, k) {
  const s = (spec && spec.stock) || {}, off = spec && spec.origin === 'center' ? [s.x / 2, s.y / 2] : [0, 0], [x, y] = [0, 1].map((a) => p[a] * k + off[a]), by = 0.02 * k, from = (q) => (Array.isArray(q) ? Math.hypot(x - q[0], y - q[1]) : Infinity);
  const wide = (f) => {
    if (f.type === 'hole') return (f.at || []).some((q) => from(q) < f.dia / 2 + by) ? f.dia : 0;
    if (f.type === 'bolt_circle') return Math.abs(from(f.center) - f.circle_dia / 2) < f.dia / 2 + by && Array.from({ length: f.count || 0 }, (_v, i) => ((f.start_angle || 0) + i * 360 / f.count) * Math.PI / 180).some((t) => from([f.center[0] + f.circle_dia / 2 * Math.cos(t), f.center[1] + f.circle_dia / 2 * Math.sin(t)]) < f.dia / 2 + by) ? f.dia : 0;
    if (f.type === 'ring') return from(f.center) < f.outer / 2 + by && from(f.center) > (f.inner || 0) / 2 - by ? f.outer : 0;
    if (f.type === 'slot' && Array.isArray(f.from) && Array.isArray(f.to)) { const d = [f.to[0] - f.from[0], f.to[1] - f.from[1]], l = d[0] ** 2 + d[1] ** 2, t = l ? Math.max(0, Math.min(1, ((x - f.from[0]) * d[0] + (y - f.from[1]) * d[1]) / l)) : 0; return from([f.from[0] + t * d[0], f.from[1] + t * d[1]]) < f.width / 2 + by ? f.width : 0; }
    if (f.type === 'pocket' && Array.isArray(f.center)) return Array.isArray(f.size) ? (!f.angle && [x, y].every((v, a) => Math.abs(v - f.center[a]) < f.size[a] / 2 + by) ? Math.max(...f.size) : 0) : f.dia && from(f.center) < f.dia / 2 + by ? f.dia : 0;
    return 0;
  };
  let best = -1, size = Infinity;
  for (const [i, f] of ((spec && spec.features) || []).entries()) { const w = wide(f); if (w && w < size) [best, size] = [i, w]; }
  return best;
}

// ------------------------------------------------------------------ where a mark goes
/** One place for each hole that these moves make, one for anything else: [[x, y, z]] in the program's coordinates. moves: segments of one cut, in their order */
export function marksOf(moves, holes = false, most = 60) {
  const runs = [];
  let run = null;
  for (const s of moves) {
    if (s.type === 'rapid') { if (Math.hypot(s.end[0] - s.start[0], s.end[1] - s.start[1]) > 1e-3) run = null; continue; }
    if (!run) runs.push(run = { lo: [...s.start], hi: [...s.start], from: s.start });
    for (const p of [...(s.points || []), s.start, s.end]) for (let a = 0; a < 3; a++) { run.lo[a] = Math.min(run.lo[a], p[a]); run.hi[a] = Math.max(run.hi[a], p[a]); }
  }
  if (!holes) { const deep = runs.length ? Math.min(...runs.map((r) => r.lo[2])) : 0, r = runs.find((q) => q.lo[2] < deep + 1e-4); return r ? [[r.from[0], r.from[1], Math.min(r.from[2], r.hi[2])]] : []; }
  const out = [];
  for (const r of runs) { const p = [0, 1, 2].map((a) => (a < 2 ? (r.lo[a] + r.hi[a]) / 2 : r.hi[2])); if (!out.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.02)) out.push(p); }
  return out.slice(0, most);
}
