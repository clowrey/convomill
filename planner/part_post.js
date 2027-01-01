// part_post.js - writes part_cam.js's plan as a program: G-code of its own, or the control's
// conversational events. Both make the same holes; only G-code can spiral, order moves and set the
// feed for the cutter's edge as it likes.
import { rawWords } from './holding/block_words.js';
import { dia, GAP, edgeOf, SHARES } from './part_cam.js';
import { turns, byTool, moved, placesOf, alike, cutsAt } from './several-parts/part_copies.js';
import { stickOut } from './tools/part_reach.js';
import { say, placeOf } from './holding/part_clamps.js';
import { stopWords, aside } from './holding/part_moved.js';
import { loadLines } from './other-ways/part_cost.js';
import { inLines, wrapped } from './sides/part_whole_text.js';
import { namedIn } from './tools/tool_name.js';

const BRIEF = 200, LONG = 4e6;      // moves: a longer way over curved faces is written short; letters: so is all of a program that has more
const AGAINST = 'cut against the feed, as set for this shop';
const upper = (s) => String(s).toUpperCase().replace(/[×]/g, 'X').replace(/°/g, ' DEG').replace(/[()$;%]/g, ' ').replace(/[^\x20-\x7E]/g, ' ').replace(/ +/g, ' ').trim();

/** the cuts to make, those of one tool together where the order allows */
function run(plan) {
  const cuts = plan.cuts.filter((c) => !c.skip && c.at.length);
  if (plan.errors.length || cuts.some((c) => c.error || !c.tool)) throw new Error('The plan has errors');
  return cuts;
}
/** the feed a path's move is made at: slower where the cutter is buried, or as the move says (m.s) */
const feedOf = (c, m) => c.feed * ((c.light ? c.light.shares : SHARES)[m.f] || 1) * (m.s || 1);
/** a tool's number as the conversational T word has it: over 99 twice, as T355 would be tool 3 (split_tool() in the translator) */
export const toolWord = (n) => (n > 99 ? String(n).repeat(2) : n);
/** how high the metal stands where a hole begins. gap: so far over it the feed starts, where that is not GAP (part_travel.js) */
const metalUnder = (p) => p.metal ?? p.from - (p.gap ?? GAP);
/** the furthest that a wall's way goes down from one time round to the next. Where it goes round once only, all of its height from `top`, unless that is more than a wall is ever cut at once (`most`):
 *  then something has been there before. (So it is over the first of several, as in narrow places that a thicker cutter has opened) */
function furthestDown(path, top, most) {
  const levels = new Set();
  let z = null;
  for (const m of path) { if (m.g && z !== null && m.x !== undefined && (m.z === undefined || m.z === z)) levels.add(z); z = m.z ?? z; }
  const all = [...levels].filter((v) => v <= top).sort((a, b) => b - a);
  return all.length === 1 ? (top - all[0] <= most ? top - all[0] : 0) : Math.max(0, ...all.slice(1).map((v, i) => all[i] - v));
}
/** how deep a cut goes at once at the most: a light one, a wall, and the last way round a bore, as high as boreWay() takes it */
function deepAtOnce(c) {
  if (c.kind === 'bore') {
    const high = Math.max(0, ...c.at.filter((p) => !p.path).map((p) => metalUnder(p) - p.z));
    return high && c.high ? high / Math.ceil(high / c.high - 1e-6) : high;
  }
  const wall = c.kind === 'walls' || c.kind === 'edge', step = wall || ['outline', 'trim', 'rest', 'pocket'].includes(c.kind) ? c.layer || 0 : 0;
  return Math.max(c.light ? c.light.layer : 0, ...c.at.map((p) => Math.max(c.light ? 0 : Math.min(step, p.from - p.z || 0), wall && p.path && !c.light ? furthestDown(p.path, p.from, 3 * c.tool.diameter) : 0)));
}
/** The tools whose edges have to be long, for the program's head: [[tool, how deep it cuts at once in any of its cuts]]. Those with light cuts, which are deep on purpose, and those that go deeper than the
 *  edges of a usual end mill are long, 2 1/2 times its diameter */
function longEdges(cuts) {
  const deep = new Map();
  for (const c of cuts) if (c.use === 'mill') deep.set(c.tool, Math.max(deep.get(c.tool) || 0, deepAtOnce(c)));
  return [...deep].filter(([t, d]) => d > 2.5 * t.diameter + 1e-6 || cuts.some((c) => c.light && c.tool === t));
}
/** which gear a speed is for, where the spindle has two */
const gearOf = (info, c) => { const s = info.spindle; return s && s.low ? (c.rpm <= s.low ? `LOW GEAR, ${c.rpm} RPM` : `HIGH GEAR, ${c.rpm} RPM`) : ''; };
/** the tool in words; CARBIDE: these speeds are for that, whatever is in the holder. (Which hole a tap is for is not said: the program has its own hole, and that may be another drill's) */
const toolLine = (c, mm) => { const words = namedIn(c.tool.comment).replace(/\b(?:solid )?carbide\b/i, ''), named = c.kind === 'tap' ? words.replace(/ for an? \S+(?: mm)? hole$/i, '') : words; return `T${c.tool.tool} ${mm ? (c.tool.diameter * 25.4).toFixed(2) : dia(c.tool.diameter)} ${edgeOf(c.tool) === 'carbide' ? 'CARBIDE ' : ''}${named.replace(/\s+/g, ' ').trim()}`; };

/**
 * How a bore is milled in G-code, as moves with their feeds: s: times the cut's. Climb milling goes left round inside a hole; against the feed all of it is the same in a mirror
 */
export function boreWay(c, p, against = false) {
  const moves = [], over = against ? -1 : 1, left = against ? 2 : 3, tr = c.tool.diameter / 2, F0 = c.feed;
  let [x, y] = [0, 0];                              // from the bore's middle
  const G0 = (q) => moves.push({ g: 0, ...q }), to = (dx, dy, F, z) => { moves.push({ g: 1, x: p.x + dx, y: p.y + over * dy, ...(z === undefined ? {} : { z }), s: F / F0 }); [x, y] = [dx, dy]; };
  const down = (z, F) => moves.push({ g: 1, z, s: F / F0 }), round = (dx, dy, i, j, F, z) => { moves.push({ g: left, x: p.x + dx, y: p.y + over * dy, ...(z === undefined ? {} : { z }), cx: p.x + x + i, cy: p.y + over * (y + j), s: F / F0, ...(dx === x && dy === y ? { full: true } : {}) }); [x, y] = [dx, dy]; };
  /** on and off the wall along a quarter circle, and a little over its beginning before it comes off: where both are at one place a mark stays (lapped() in part_pockets.js) */
  const wall = (side, rf, F) => {
    const a = Math.min(rf * 0.5, 0.1), w = Math.min(0.06, 0.5 * tr, 0.5 * rf) / rf, [u, v] = [side * Math.cos(w), side * Math.sin(w)];
    to(side * (rf - a), -side * a, F); round(side * rf, 0, 0, side * a, F); round(side * rf, 0, -side * rf, 0, F);
    round(rf * u, rf * v, -side * rf, 0, F);
    round((rf - a) * u - a * v, (rf - a) * v + a * u, -a * u, -a * v, F);
  };
  /** ... from the top down where all of its height at once is too much for so thin a cutter (c.high) */
  const walls = (side, rf, F, metal) => {
    const n = c.high ? Math.max(1, Math.ceil((metal - p.z) / c.high - 1e-6)) : 1;
    if (n > 1) { to(0, 0, c.feed); moves.push({ g: 0, z: Math.min(p.from, metal + 0.02) }); }
    for (let i = 1; i <= n; i++) { if (n > 1) { if (i > 1) to(0, 0, c.feed); down(metal + (p.z - metal) * i / n, c.feed); } wall(side, rf, F); }
  };
  if (c.open) {
    // a drilled hole opened by a smaller end mill: down inside it, out to the wall, a layer at a time; the wall last
    const { r0, rr, rf, fin, halves, layer } = c.open, at = (r) => Math.max(c.feed * r / (r + tr), 0.1 * c.feed), metal = metalUnder(p), count = Math.max(1, Math.ceil((metal - p.z) / layer - 1e-6));
    G0({ x: p.x, y: p.y }); G0({ z: p.from });
    for (let i = 1; i <= count; i++) {
      down(metal + (p.z - metal) * i / count, c.plunge);        // slowly: at the bottom the drill's point left some
      // (and out to the side no faster there: the cone that the drill left stands all round the cutter)
      to(r0, 0, i === count ? Math.min(at(r0), c.plunge) : c.feed);
      let r = r0, side = 1;
      for (let k = 1; k <= halves; k++) { const e = r0 + (rr - r0) * k / halves; round(-side * e, 0, -side * (r + e) / 2, 0, at((r + e) / 2)); r = e; side = -side; }
      round(side * r, 0, -side * r, 0, at(r));
      if (i === count && fin) walls(side, rf, at(rf), metal); else to(0, 0, c.feed);
    }
    return moves;
  }
  const rf = c.d / 2 - tr, fin = rf > 0.03 ? 0.008 : 0, rr = rf - fin;          // roughing leaves fin on the wall
  const rc = Math.min(rr, 0.85 * tr);                 // the helix: no post is left in its middle
  const at = (r) => c.feed * r / (r + tr);            // F is the tool centre's: this keeps the edge's feed
  G0({ x: p.x + rc, y: p.y }); x = rc;
  G0({ z: p.from });
  const turns = Math.max(1, Math.ceil((p.from - p.z) / c.pitch - 1e-6));
  for (let i = 1; i <= turns; i++) round(rc, 0, -rc, 0, at(rc), p.from + (p.z - p.from) * i / turns);
  round(rc, 0, -rc, 0, at(rc));
  // outwards in half circles, the stepover shared between them
  const halves = Math.max(0, Math.ceil(2 * (rr - rc) / c.step - 1e-6));
  let r = rc, side = 1;
  for (let i = 1; i <= halves; i++) { const e = rc + (rr - rc) * i / halves; round(-side * e, 0, -side * (r + e) / 2, 0, at(e)); r = e; side = -side; }
  if (halves) round(side * r, 0, -side * r, 0, at(r));
  if (fin) walls(side, rf, at(rf), metalUnder(p)); else to(0, 0, moves[moves.length - 1].s * F0);
  return moves;
}
/** A pipe thread's cycle has one feed, for the cutter's middle, all the way: its teeth go so much further round the wall, and most of all at the bottom, where the hole is narrowest */
const pipeFeed = (c, p) => { const tr = c.tool.diameter / 2, r = Math.max(0.005, c.major / 2 - 0.03125 * (p.face - p.z) - 0.8 * c.pitch * (1 - Math.sqrt(1 / c.passes)) - tr); return c.feed * r / (r + tr); };

/** G-code. info: {name, setup, origin, mm, coolant: 'M8', 'M7' or '', brief: every way in few letters, as a program that is long gets it anyway} */
export function writeGcode(plan, info) {
  const text = gcodeOf(plan, info);
  return text.length > LONG && !info.brief ? gcodeOf(plan, { ...info, brief: true }) : text;
}
function gcodeOf(plan, info) {
  const k = info.mm ? 25.4 : 1;
  const n = (v) => { const s = (v * k).toFixed(info.mm ? 3 : 4); return /^-0\.?0*$/.test(s) ? '0' : s.replace(/\.?0+$/, '') || '0'; };
  const f = (v) => String(+(v * k).toFixed(info.mm ? 0 : 2));
  const out = [];
  const g = (...w) => out.push(w.join(' '));
  const note = (s) => inLines(s, 200).forEach((t) => out.push(`(${t})`));
  const cuts = run(plan);
  const high = plan.clear + 0.9;

  note(`${info.name}: made from the part`);
  note(`setup ${info.setup}: ${info.origin}`);
  if (info.raw) for (const t of rawWords(plan.stock, info.raw.corner, n)) note(t);
  if (plan.against) note(AGAINST);
  if (plan.ahead) note(plan.ahead);
  if (plan.many) note(plan.many.words);
  for (const t of heldWords(plan, info.mm, 180)) note(t);
  if (boardUnder(plan, info.mm)) note(boardUnder(plan, info.mm));
  for (const [i, c] of cuts.entries()) if (!i || cuts[i - 1].tool !== c.tool) { const q = (plan.sticks || []).find((t) => t.tool === c.tool.tool); note(toolLine(c, info.mm) + (q ? `, sticks out ${stickOut(q.out, info.mm)} or more` : '')); }
  for (const t of loadLines(plan.load)) note(t);
  for (const [t, deep] of longEdges(cuts)) note(`T${t.tool} cuts ${n(deep)} deep at once: its edges must be that long`);
  const copies = plan.copies || null, [[dx0, dy0]] = placesOf(copies);
  for (const t of plan.handTaps) note(`tap by hand: ${t.name} at X${n(t.x + dx0)} Y${n(t.y + dy0)}${copies ? ', and so in every part' : ''}`);
  g('G17 G40 G49 G80 G90 G91.1 G94');
  g(info.mm ? 'G21' : 'G20');
  g('G54');
  g('G64', 'P' + n(0.001));

  let tool = null, id = 9000, vise = 0;
  /** to another vise with a zero of its own: one that is higher may stand on the way, so up over every one of them first */
  const goTo = (k) => {
    if (!copies || !copies.wcs || k === vise) return;
    g('G0', 'Z' + n(high));
    for (const i of [...Array(copies.count).keys()].filter((q) => q !== vise && q !== k).concat(k)) {
      const o = ++id;
      g(['G54', 'G55', 'G56', 'G57', 'G58', 'G59', 'G59.1', 'G59.2', 'G59.3'][i]);
      g(`o${o} if [#5422 LT ${n(high)}]`);
      g('G0', 'Z' + n(high));
      g(`o${o} endif`);
    }
    vise = k;
  };
  /** the tool has done all it does; next: where the one after it begins, at the first vise. It goes back there before the change: nobody
   *  knows how much lower the next one hangs, and it would be on its way over the vises before it is up */
  const off = (next) => {
    if (!tool) return;
    g('G0', 'Z' + n(high));
    if (vise && next) { goTo(0); g(`G0 X${n(next.x)} Y${n(next.y)}`); g('G0', 'Z' + n(high)); } else if (vise) g('G54');
    if (info.coolant) g('M9');
    g('M5');
  };
  let half = 1;
  for (const { c, part, first } of turns(cuts, copies)) {
    if (c.half === 2 && half < 2) {
      // the clamps are moved: up, everything still, out of the way, and it waits
      half = 2;
      off();
      tool = null;
      const p = aside(plan);
      note('Move the clamps to the second places');
      g(`G0 X${n(p.x)} Y${n(p.y)}`);
      // (the control reads no line longer than 255 letters)
      const words = stopWords(plan.second, info.mm).map(upper).join(' ');
      if (words.length > 220) stopWords(plan.second, info.mm, 180).forEach(note);
      g(`(MSG, ${words.length > 220 ? 'THE CLAMPS GO TO THE SECOND PLACES, AS LISTED ABOVE. TIGHTEN THEM, THEN TAKE THE FIRST ONES OFF, ONE AFTER THE OTHER, NEVER ALL AT ONCE' : words})`);
      g('M0');
    }
    if (first && part > 1) note(`part ${part} of ${copies.count}`);
    if (tool !== c.tool) {
      off(c.at[0]);
      tool = c.tool;
      note(toolLine(c, info.mm));
      if (gearOf(info, c)) note(gearOf(info, c));
      g(`T${tool.tool} M6 G43 H${tool.tool}`);
      g(`S${c.rpm} M3`);
      const p = c.at[0];
      const o = ++id;
      // up before across when the new tool hangs lower; across before down when it doesn't
      g(`o${o} if [#5422 LT ${n(high)}]`);
      g('G0', 'Z' + n(high));
      g(`G0 X${n(p.x)} Y${n(p.y)}`);
      g(`o${o} else`);
      g(`G0 X${n(p.x)} Y${n(p.y)}`);
      g('G0', 'Z' + n(high));
      g(`o${o} endif`);
      if (info.coolant) g(info.coolant);
      if (first) note(`part ${part} of ${copies.count}`);
    } else {
      if (first && copies.wcs) goTo(part - 1); else if (first && copies.way === 'vises') g('G0', 'Z' + n(high));       // (no two vises are quite alike)
      g(`S${c.rpm} M3`);
    }
    if (c.ahead) note(c.ahead);
    if (c.tell && part < 2) c.tell.split('. ').forEach(note);
    note(`${c.title}: ${c.at.length}`);
    if (c.close) g('G64', 'P' + n(0.0002));            // a tight size: no corner is cut short (part_tight.js)
    if (c.kind === 'tap') g('M49');                    // feed and speed must keep the pitch: no overrides
    for (const p of c.at) {
      if (c.kind !== 'bore' || p.path) g(`G0 X${n(p.x)} Y${n(p.y)}`);
      (p.path ? path : { face: path, pocket: path, walls: path, outline: path, edge: path, chamfer: path, bevel: path, broken: path, spot: point, drill, sink: dwell, plunge: dwell, bore, ream, tap, thread, npt }[c.kind])(c, p);
      g('G0', 'Z' + n(p.clear ?? c.clear ?? plan.clear));               // (a counterbore's pilot hangs under it)
    }
    if (c.kind === 'tap') g('M48');
    if (c.close) g('G64', 'P' + n(0.001));
  }
  off();
  for (const t of plan.ending || []) note(t);
  if (plan.ending) g('(MSG, MEASURE NOW, WITH THE PART STILL CLAMPED. THE SIZES ARE AT THE END OF THIS PROGRAM)');
  g('M30');
  return out.join('\n') + '\n';

  // a long way over curved faces, or any in a program that is long: tens of thousands of short moves nobody reads one by one. A move
  // that goes on as the one before it is only its numbers then, and of a straight one's only those that change
  function path(c, p) {
    const brief = info.brief || ((c.kind === 'surface' || c.kind === 'bulk') && p.path.length > BRIEF), short = brief ? (v) => v.replace(/^(-?)0\./, '$1.') : (v) => v;
    let [x, y, z, last, mode] = [n(p.x), n(p.y), null, '', 0];
    const [px, py] = [{ v: p.x }, { v: p.y }];
    for (const m of p.path) {
      if (m.says) note(m.says);
      const [X, Y, Z] = [m.x === undefined ? x : n(m.x), m.y === undefined ? y : n(m.y), m.z === undefined ? z : n(m.z)], moved = X !== x || Y !== y || !!m.full;
      // too short to show in the program's decimals: an arc without a length would be read as a full turn (`full`: it is one)
      if (!moved && Z === z) continue;
      const arc = m.g > 1 && moved, how = arc ? m.g : m.g ? 1 : 0, w = brief && how && how === mode ? [] : ['G' + how];
      if (moved && (!brief || arc || X !== x)) w.push('X' + short(X));
      if (moved && (!brief || arc || Y !== y)) w.push('Y' + short(Y));
      if (Z !== z) w.push('Z' + short(Z));
      if (arc) w.push('I' + short(n(m.cx - px.v)), 'J' + short(n(m.cy - py.v)));
      if (m.g) { const F = 'F' + f(feedOf(c, m)); if (F !== last) { w.push(F); last = F; } }
      out.push(w.join(brief ? '' : ' '));
      if (moved) { px.v = m.x; py.v = m.y; }
      [x, y, z, mode] = [X, Y, Z, how];
    }
  }
  function point(c, p) { g('G0', 'Z' + n(p.from)); g(`G1 Z${n(p.z)} F${f(c.feed)}`); }
  function dwell(c, p) {
    // an end mill after its pilot: even steps, and out for the chips each time
    const metal = metalUnder(p), count = c.peck ? Math.max(1, Math.ceil((metal - p.z) / c.peck - 1e-6)) : 1;
    g('G0', 'Z' + n(p.from));
    for (let i = 1; i <= count; i++) {
      if (i > 1) { g('G0', 'Z' + n(p.from)); g('G0', 'Z' + n(metal + (p.z - metal) * (i - 1) / count + 0.02)); }
      g(`G1 Z${n(metal + (p.z - metal) * i / count)} F${f(c.feed)}`);
    }
    g('G4 P0.3');
  }
  function drill(c, p) {
    // the first bite is deeper, then a diameter at a time, cleared to the top each time
    const metal = p.from - (p.gap ?? GAP);
    g('G0', 'Z' + n(p.from));
    let z = metal - p.z <= 3 * c.tool.diameter ? p.z : metal - 2 * c.tool.diameter;
    for (;;) {
      if (z - p.z < 0.3 * c.peck) z = p.z;
      g(`G1 Z${n(z)} F${f(c.feed)}`);
      if (z <= p.z) return;
      g('G0', 'Z' + n(p.from));
      g('G0', 'Z' + n(z + 0.02));
      z -= c.peck;
    }
  }
  function bore(c, p) {
    path(c, { x: NaN, y: NaN, path: p.way || boreWay(c, p, plan.against) });          // (it goes over its place by itself)
  }
  // in and out at the same feed with the spindle turning on: coming out fast, or standing still, it would mark the wall
  function ream(c, p) { g('G0', 'Z' + n(p.from)); g(`G1 Z${n(p.z)} F${f(c.feed)}`); g('G1', 'Z' + n(p.from)); }
  function tap(c, p) {
    g('G0', 'Z' + n(p.from));
    const feed = 'F' + String(+(c.feed * k).toFixed(info.mm ? 2 : 3));
    g(`G1 Z${n(p.z)} ${feed}`);
    g('M4');
    g('G1', 'Z' + n(p.from), feed);
    g('M3');
  }
  function thread(c, p) {
    const tr = c.tool.diameter / 2, P = c.pitch, h = 0.6134 * P;
    const X = (dx) => 'X' + n(p.x + dx), Y = (dy) => 'Y' + n(p.y + dy);
    g('G0', 'Z' + n(p.from));
    g(`G1 Z${n(p.z)} F${f(30)}`);
    for (let i = 1; i <= c.passes; i++) {
      const r = c.major / 2 - h * (1 - Math.sqrt(i / c.passes)) - tr;       // each pass takes about the same metal
      const feed = 'F' + f(c.feed * r / (r + tr));
      if (i > 1) g(`G0 Z${n(p.z)}`);
      // half a circle onto the wall climbing a quarter pitch keeps the tooth in its own groove
      let z = p.z + P / 4;
      g(`G3 ${X(r)} ${Y(0)} Z${n(z)} I${n(r / 2)} J0 ${feed}`);
      for (const stop = p.face + P / 4; z < stop - 1e-6;) { z += P; g(`G3 ${X(r)} ${Y(0)} Z${n(z)} I${n(-r)} J0`); }
      g(`G3 ${X(0)} ${Y(0)} Z${n(z + P / 4)} I${n(-r / 2)} J0`);
    }
  }
  function npt(c, p) {
    const v = [p.x, p.y, c.major, c.pitch, p.face, p.z, p.from, plan.clear].map((q) => `[${n(q)}]`);
    g('o<dp_npt_thread_mill> call', ...v, '[1.7899] [0] [0]', `[${c.passes}] [1] [${f(pipeFeed(c, p))}] [${f(30)}]`);
  }
}

/** where the clamps go, for the program's own comment, in lines no longer than this */
function heldWords({ held = [], second = null }, mm, wide) {
  if (!held.length) return [];
  if (second) return [...heldWords({ held }, mm, wide), ...heldWords({ held: second }, mm, wide).map((t, i) => (i ? t : `moved halfway: ${t}`))];
  const out = [`${held.length} ${held[0].bolt ? 'washer' : 'clamp'}${held.length > 1 ? 's' : ''}${held[0].bolt ? ` with ${held.length > 1 ? 'their screws' : 'its screw'}` : ''} under ${say(Math.max(...held.map((c) => c.h)), mm)} ${mm ? 'mm' : 'in'} high at`];
  held.forEach((c, i) => { const t = placeOf(c, mm) + (i < held.length - 1 ? ',' : ''), last = out.length - 1; if (out[last].length + t.length < wide) out[last] += ` ${t}`; else out.push(t); });
  return out;
}
/** Under a plate that clamps hold is the table: how far the tools go into what lies there, in words, or '' */
export function boardUnder(plan, mm) {
  const cuts = (plan.held || []).length && !plan.held[0].bolt && plan.stock ? plan.cuts.filter((c) => !c.skip) : [], low = cuts.reduce((n, c) => c.at.reduce((m, p) => Math.min(m, ...(p.path ? p.path.filter((q) => q.z !== undefined).map((q) => q.z) : [p.z ?? Infinity])), n), Infinity), deep = cuts.length ? plan.stock.min[2] - low : 0;
  return deep > 0.002 && deep < 1e3 ? `Lay it on a board that may be cut into: the tools go ${mm ? `${(deep * 25.4).toFixed(2)} mm` : `${deep.toFixed(3)} in`} under it` : '';
}
/** The conversational program (.dp). Threads are milled with this console's extended cycles (X14, X19). */
export function writeDp(plan, info) {
  const k = info.mm ? 25.4 : 1;
  const n = (v) => { const s = (v * k).toFixed(info.mm ? 3 : 4).replace(/0+$/, ''); return /^-?0\.$/.test(s) ? '0.' : s; };
  const f = (v) => { const s = (v * k).toFixed(info.mm ? 0 : 2); return s.includes('.') ? s.replace(/0+$/, '') : s + '.'; };
  // a frame's corners may be rounded up to half its width, and no hair more once all three are rounded off
  const frame = (w, h, r) => { const [W, H] = [n(w), n(h)], d = info.mm ? 1000 : 10000; return `X${W}Y${H}R${n(Math.min(Math.max(0, r), Math.floor(Math.min(+W, +H) / 2 * d + 1e-6) / d / k))}`; };
  const cuts = run(plan);
  const out = ['(' + (upper(info.name).replace(/[^A-Z0-9_-]/g, '').slice(0, 8) || 'HOLES') + ')'];
  let seq = 0;
  const e = (ev, words) => out.push(`N${seq += 2}(${ev})${words}$`);
  /** what is too long for one line of the control goes on in the next: nothing is cut off, no tool loses its name */
  const text = (s) => wrapped(s, 60).forEach((t) => e('T', t));
  const high = plan.clear + 0.9;
  if (info.mm) e('S', 'P1');                              // the numbers are mm: without it they would be read as inches
  text('MADE FROM THE PART');
  const setup = `SETUP ${info.setup}: ${info.origin}`;
  (upper(setup).length > 60 ? setup.split(': ') : [setup]).forEach((s) => text(s));
  if (info.raw) for (const t of rawWords(plan.stock, info.raw.corner, (v) => n(v).replace(/\.$/, ''))) text(t);
  // (the control's own cycles for frames and circles go either way: D1 left round, D0 right round, with the cutter on the left (C1) or on the right (C2) of the line)
  const [IN, OUT] = plan.against ? ['C2D0', 'C2D1'] : ['C1D1', 'C1D0'];
  if (plan.against) text(AGAINST);
  if (plan.ahead) plan.ahead.split(': ').forEach((s) => text(s));
  const copies = plan.copies || null, places = placesOf(copies), [[dx0, dy0]] = places;
  if (plan.many) for (const s of plan.many.words.split(/, (?=\d+ across)|: |, (?=[\d.]+ (?:and [\d.]+ )?between)/)) text(s);
  for (const t of heldWords(plan, info.mm, 60)) text(t);
  if (boardUnder(plan, info.mm)) text(boardUnder(plan, info.mm));
  for (const t of loadLines(plan.load)) text(t);
  for (const [t, deep] of longEdges(cuts)) text(`T${t.tool} CUTS ${n(deep).replace(/\.$/, '')} DEEP AT ONCE: ITS EDGES MUST BE THAT LONG`);
  for (const t of plan.handTaps) text(`TAP BY HAND${copies ? ' IN EVERY PART' : ''}: ${t.name} X${n(t.x + dx0)} Y${n(t.y + dy0)}`);
  e('9', 'E1');
  let tool = null, vise = 0;
  const turn = (c) => e('9', `M3S${c.rpm}T${toolWord(tool.tool)}`), over = (c) => e('0', `X${n(c.at[0].x)}Y${n(c.at[0].y)}Z${n(high)}`);
  // before the next tool comes in it goes back to the first vise, from each to the one before it: up over both before it goes across.
  // next: what the next tool cuts first there
  const off = (next) => {
    if (!tool) return;
    e('0', 'Z' + n(high));
    if (next) for (; vise; vise -= 1) { e('9', `E${vise}`); over(next); }
    if (info.coolant) e('9', 'M9');
    e('9', 'M5');
  };
  let half = 1;
  for (const { cuts: list, once } of byTool(cuts)) {
    if (list[0].half === 2 && half < 2) {
      half = 2;
      off();
      tool = null;
      const p = aside(plan);
      e('0', `X${n(p.x)}Y${n(p.y)}Z${n(high)}`);
      for (const t of stopWords(plan.second, info.mm, 58)) text(t);
      e('9', 'M0');
    }
    const c = moved(list[0], dx0, dy0), again = tool === c.tool;
    if (!again) {
      off(c);
      tool = c.tool;
      text(toolLine(c, info.mm));
      if (gearOf(info, c)) text(gearOf(info, c));
      e('9', 'M6T' + toolWord(tool.tool));
      turn(c);
      if (info.coolant) e('9', info.coolant);
      over(c);
    }
    /** the tool's cuts at one part; and the same again from part to part: the control's own Repeat, of the events from here on */
    const all = (cuts, sure) => cuts.forEach((q, i) => { if (i || again || sure) turn(q); cut(q); });
    const row = ({ n: n0, across, deep }, _i, { length }) => {
      if (length > 1) text(`PART ${n0 + 1} OF ${copies.count}`);           // (said more than once: the last row, and those with a neighbour cut before them)
      const from = seq + 2, sure = list.some((q) => q.rpm !== list[0].rpm);
      all(cutsAt(list, copies, n0), sure || n0 > 0);
      if (copies.way === 'vises') e('0', 'Z' + n(high));
      if (across > 1) e('6', `F${from}T${across - 1}X${n(copies.stepX)}`);
      if (deep > 1) e('6', `F${from}T${deep - 1}Y${n(copies.stepY)}`);
    };
    if (!copies || once) all(list.map((q) => moved(q, dx0, dy0)));
    else if (copies.wcs) places.forEach((p, k) => {
      text(`PART ${k + 1} OF ${copies.count}`);
      // up over this vise, to the next one's zero, and there over it
      if (k) { e('0', 'Z' + n(high)); e('9', `E${k + 1}`); vise = k; over(list[0]); }
      all(list.map((q) => moved(q, ...p)), k > 0);
    });
    else alike(list, copies).forEach(row);
  }
  off();
  for (const t of plan.ending || []) text(t);
  e('9', 'M30');
  return out.join('\n') + '\nEND\n';

  /** a cut's name, in one line: the page finds a cut by it (linesOfCuts() in part_cuts.js) */
  function headOf(c) { const n = ` - ${c.at.length}`; return wrapped(c.title, 60 - n.length)[0] + n; }
  function cut(c) {
    if (c.ahead) text(c.ahead);
    if (c.tell) c.tell.split('. ').forEach((x) => text(x));
    text(headOf(c));
    const cyc = { spot: 'G1', drill: 'G1', sink: 'G2L0.3', plunge: 'G2L0.3', ream: 'G5', tap: 'G4' }[c.kind];
    const o = 'O' + n(c.clear ?? plan.clear);
    let last = '';
    for (const p of c.at) {
      const [x, y, z, w] = [p.x, p.y, p.z, p.from].map(n);
      if (cyc) {
        const deep = c.kind === 'drill' && p.from - 0.1 - p.z > 3 * c.tool.diameter;
        const how = `Z${z}W${w}${o}${deep ? `G3K${n(c.peck)}Q${n(0.02)}` : cyc}F${c.kind === 'tap' ? (c.feed * k).toFixed(3) : f(c.feed)}`;
        if (last && how !== last) e('0', 'G0');
        e('0', `X${x}Y${y}${how === last ? '' : how}`);
        last = how;
      } else if (c.kind === 'pocket' && c.rect && !c.light) {
        // the control's own pocket, short of the walls by what the next cut takes
        const q = c.rect, s = c.fin;
        e('0', `X${n(q.x + s)}Y${n(q.y + s)}`);
        e('3', `${frame(q.w - 2 * s, q.h - 2 * s, q.r - s)}Z${z}W${n(p.from + 0.1)}${o}${IN}K${n(c.cycle ?? c.layer)}J${n(c.step)}F${f(c.feed)}P${f(c.down ?? c.feed * 0.4)}G7`);
      } else if (c.kind === 'walls' && c.rect && !c.light) {
        const q = c.rect;
        e('0', `X${n(q.x)}Y${n(q.y)}`);
        e('3', `${frame(q.w, q.h, q.r)}Z${z}W${n(p.from + 0.1)}${o}${IN}K${n(c.layer)}F${f(c.feed)}P${f(c.down ?? c.feed * 0.4)}G0`);
      } else if ((c.kind === 'outline' || c.kind === 'edge') && c.rect && !c.light) {
        // outside, clockwise: the control's frame with the cutter on the left
        const q = c.rect, s = c.kind === 'outline' ? c.fin : 0;
        e('0', `X${n(q.x - s)}Y${n(q.y - s)}`);
        e('3', `${frame(q.w + 2 * s, q.h + 2 * s, q.r + s)}Z${z}W${n(p.from + 0.1)}${o}${OUT}K${n(c.layer)}F${f(c.feed)}P${f(c.down ?? c.feed * 0.4)}G0`);
      } else if (p.path) {
        let [px, py, pz] = ['', '', ''];
        for (const m of p.path) {
          const [X, Y, Z] = [m.x === undefined ? px : n(m.x), m.y === undefined ? py : n(m.y), m.z === undefined ? pz : n(m.z)];
          if (m.says) m.says.split(': ').forEach((s) => text(s));
          const moved = X !== px || Y !== py;
          const words = (moved ? `X${X}Y${Y}` : '') + (Z !== pz ? 'Z' + Z : '');
          if (!words) continue;
          if (m.g === 0) e('0', words);
          else if (m.g > 1 && moved) e('2', `${words}I${n(m.cx)}J${n(m.cy)}D${m.g === 3 ? 1 : 0}F${f(feedOf(c, m))}`);
          else e('1', words + 'F' + f(feedOf(c, m)));
          [px, py, pz] = [X, Y, Z];
        }
      } else if (c.kind === 'bore') {
        // (the cycle goes back to where the tool was when it was called: without this, to the first hole after each one)
        if (!(out.findLast((l) => !/\(T\)/.test(l)) || '').includes(`(0)X${x}Y${y}`)) e('0', `X${x}Y${y}`);
        // (in a hole hardly wider than the cutter its middle goes round a tiny circle, and its edge far quicker than that)
        // (its last way round takes all of the height at once: so much less from the side where that is too much for so thin a cutter)
        const least = 0.008 * Math.min(1, (c.high || Infinity) / Math.max(1e-3, metalUnder(p) - p.z));
        const tiny = 1 - c.tool.diameter / c.d, round1 = tiny < 0.3 ? 1.5 * tiny : 1;
        e('4', `X${x}Y${y}R${n(c.d / 2)}Z${z}W${w}${o}${IN}K${n(c.cycle ?? 0.25 * c.tool.diameter)}J${n(0.5 * c.tool.diameter)}L${n(least)}F${f(c.feed * round1)}P${f(c.plunge)}G7`);
      } else if (c.kind === 'thread') {
        const r = c.major / 2 - c.tool.diameter / 2;
        e('X', `G14X${x}Y${y}L${n(c.major)}K${(c.pitch * k).toFixed(5)}Z${z}R${w}W${n(plan.clear)}M0D0S${c.passes}F${f(c.feed * r / (c.major / 2))}Q${f(12)}`);
      } else {
        e('X', `G19X${x}Y${y}L${n(c.major)}K${(c.pitch * k).toFixed(5)}T${n(p.face)}Z${z}R${w}W${n(plan.clear)}A1.7899M0D0S${c.passes}N1F${f(pipeFeed(c, p))}Q${f(12)}`);
      }
    }
    if (cyc) e('0', 'G0');
  }
}

/** what the conversational program needs that the original control has not got */
export const consoleOnly = (plan) => plan.cuts.some((c) => !c.skip && (c.kind === 'thread' || c.kind === 'npt'));
