// part_inserts.js - cutters with screwed-in inserts, and all others whose end doesn't cut in the middle: what their words say,
// what they can do, and whether a path really lets them do it. Nothing cuts at their centre: metal that comes to lie there is
// pressed on, and the cutter breaks. So they come in from outside, or down a ramp so flat and so long that every place under
// their middle is cut before it touches. Their round corner stays at the foot of a wall; a cutter that comes after it takes it.
// The limits are on the careful side of what makers give for such cutters. Lengths are inches. No page and no GPU here.
import { follow, pen, layersOf } from '../pockets/part_pockets.js';
import { at, lengthOf } from '../pockets/part_offset.js';
import { formUse } from './tool_forms.js';
import { MATERIALS, CARBIDE } from '../speeds-and-feeds/part_materials.js';

const MM = 1 / 25.4;
// the insert's own name tells its shape: APKT, ADMT ...: square shoulders; SEKT, SPKN ...: 45 degrees; RPMT, RDMT ...: round
const CODES = [
  ['shoulder', /\b(?:ap[ehkm][tw]|ap[ck]r|ad[ehkmp][tw]|ao[km]t|ax[km]t|bdmt|xo[em]x|tp[ekm][nrt]|tpgn|ln[emgkh][uxt]|so[ekm]t|an[ghem][xtu]|lo[eg][xu]|xn[gem][xu]|wn[gem][xu]|cc[gm]t|sd[ehkm][tw]|spg?mt|spgt|r390)(?![a-z])[\s-]?([\dt]*)/],
  ['face45', /\b(?:se[ehkm][ntrw]|sp[ek][nr]|sn[eh]x|od[ehm][tw]|of[ekm][rt])(?![a-z])[\s-]?([\dt]*)/],
  ['round', /\br[cdnp][eghkm][gntwx](?![a-z])[\s-]?([\dt]*)/],
];
const NOT = /thread\s*-?\s*mill|\btap\b|\bream|boring|\bbore\b|t-?slot|dovetail|slitting|\bsaw\b|key\s*-?\s*(?:seat|way)|corner\s*-?\s*round|counter\s*-?\s*(?:bore|sink)|\bspot|cent(?:er|re)\s*drill|probe|knurl/;
// (whoever writes "not for plunging" or "never plunge" means it: what says no comes before what says yes)
const NO_CENTER = /\b(?:no|non|not|never|without|cannot|(?:can|won|don|doesn)['’]?t)\b[\s-]*(?:(?:for|to|be|a|any|at|in|on|the|its|made|meant|good|suited|does|cut|cutting)[\s-]+)*(?:cent(?:er|re)|plung)|\bncc\b/, CENTER = /\bcent(?:er|re)[\s-]*cut|\bcan plunge\b|\bplung(?:es|ing)\b/;
// what has inserts, and brazed tips, whatever else is said; and what has a hole through its middle
const MARKED = /\bindexable\b|\binsert(?:s|ed)?\b/, TIPPED = /\btipped\b|\bbrazed\b/, FACES = /face\s*-?\s*mill|fly\s*-?\s*cutter|shell\s*-?\s*(?:end\s*-?\s*)?mill/;
const known = new Map();
/**
 * What a tool's words say of it: {kind, corner: its corner radius, center: it cuts in the middle, said: somebody has said whether it does} or null: an ordinary one
 *   kind: shoulder (90°) | face45 | round (round inserts) | feed (high feed) | face (a face mill, no more is said) | plain (an end mill with nothing in
 *   the middle) | chamfer (a pointed one with inserts) | drill (with inserts)
 */
export function insertOf(tool) {
  const text = String((tool && tool.comment) || ''), p = (tool && tool.profile) || {}, D = Number(tool && tool.diameter) || 0, key = `${text}|${D}|${p.shape}|${p.corner_radius}`;
  if (known.has(key)) return known.get(key);
  if (known.size > 5000) known.clear();
  const r = read(text.toLowerCase(), p, D);
  known.set(key, r);
  return r;
}
function read(low, p, D) {
  const shape = p.shape || (/\bball\b/.test(low) ? 'ball' : /chamfer|v-bit|engrav/.test(low) ? 'chamfer' : /bull|corner rad/.test(low) ? 'bull' : 'flat');       // (words that are just being typed)
  if (NOT.test(low) || shape === 'ball' || shape === 'tslot') return null;
  const [name, code] = CODES.map(([k, re]) => [k, low.match(re)]).find(([, m]) => m) || ['', null];
  const no = NO_CENTER.test(low), center = !no && CENTER.test(low), marked = !!code || MARKED.test(low) || /\bbutton\s*-?\s*(?:cutter|mill)/.test(low), faces = FACES.test(low), wavy = formUse(low) === 'rougher' ? 0.015 : 0;           // (a wavy edge leaves as much on the walls as a round corner of that size would)
  const as = (kind, corner = 0, least = 0) => ({ kind, corner: Math.max(corner, least), center: kind === 'drill' || center, said: no || center });
  if (/\bdrill\b/.test(low)) return marked ? as('drill') : null;
  if (shape === 'chamfer') return marked || no ? as('chamfer') : null;
  const drawn = shape === 'bull' ? p.corner_radius || 0 : 0, digits = code ? code[1] : '';
  if (name === 'round' || (marked && /round[\s-]*inserts?\b|\bbutton\b|toroid|\bcopy(?:ing)?\s*mill/.test(low))) return as('round', drawn || (/^\d{2}/.test(digits) ? +digits.slice(0, 2) / 2 * MM : Math.min(0.197, D / 5)));
  if ((marked || no) && /high[\s-]*feed/.test(low)) return as('feed', drawn || Math.min(0.08, D / 10));
  if (name === 'face45' || (marked && !code && /\b45\s*-?\s*(?:deg|\u00b0)/.test(low))) return as('face45', drawn);
  // (the last two figures of an insert's name are its corner radius in tenths of a millimetre)
  if (name === 'shoulder' || /shoulder\s*-?\s*mill/.test(low) || (marked && !faces)) return as('shoulder', drawn || (/^\d[\dt]\d[\dt]\d{2}$/.test(digits) ? +digits.slice(-2) / 10 * MM : 0.031), wavy);
  if (faces) return as('face', drawn);
  return no || (TIPPED.test(low) && !center && /\bmill/.test(low)) ? as('plain', Math.max(drawn, wavy)) : null;
}
/** does it matter whether it cuts straight down, and has nobody said it yet? For the tools page */
export const asksCenter = (tool) => { const i = insertOf(tool); return !!i && !['drill', 'chamfer', 'face45', 'face'].includes(i.kind); };
/** the words with an answer to that: ", no center" or ", center cutting" at their end, and nothing else about it in them */
export function withCenter(words, yes) {
  const rest = String(words || '').replace(/[,;]?\s*\b(?:(?:no|non|not|without)[\s-]*(?:a\s+)?cent(?:er|re)(?:[\s-]*cut(?:ting)?)?|cent(?:er|re)[\s-]*cut(?:ting)?|(?:no|non|not|never|can|cannot|can't|won't|don't|does|doesn't|does not)[\s-]*(?:for\s+)?plung(?:e|es|ing)|plung(?:es|ing)|ncc)\b/gi, '').trim().replace(/[\s,]+$/, '');
  return `${rest}, ${yes ? 'center cutting' : 'no center'}`;
}
/** a mill that may only come down in a ramp: the planner's own kind of tool, 'insert' */
export const comesFlat = (tool) => { const i = insertOf(tool); return !!i && !i.center && ['shoulder', 'round', 'feed', 'plain'].includes(i.kind); };
/** a tool as the planner has it, with what its words leave out: the corner of its inserts, a drill's nearly flat end. '' as its use: too little is known of it */
export function asInsert(t) {
  const i = insertOf(t), p = t.profile || {};
  if (!i) return t;
  if (i.kind === 'drill') return p.explicit ? t : { ...t, profile: { ...p, shape: 'drill', tip_angle: 170 } };
  if (i.kind === 'chamfer') return !i.center && i.said && !(p.tip_dia > 0) ? { ...t, use: '' } : t;           // (a flat end nobody has said the width of)
  return comesFlat(t) && i.corner ? { ...t, profile: { ...p, shape: 'bull', corner_radius: i.corner } } : t;
}

// ---------------------------------------------------------------- what they can do
// tilt: the steepest straight ramp is this over the diameter (1 in: 1.1° with square shoulders, 2.9° with round inserts)
const TILT = { shoulder: 0.02, round: 0.05, feed: 0.018, plain: 0.03 };
/**
 * {D, corner, flat: how wide its flat end is, hollow: the radius in the middle where nothing cuts, relief: how much higher it is there, slope:
 *  of the steepest straight ramp, hole: the smallest hole it winds down in, step: from way to way}, or null when it is none of these
 */
export function limitsOf(tool) {
  if (!comesFlat(tool)) return null;
  const { kind, corner } = insertOf(tool), D = tool.diameter, flat = D - 2 * corner;
  if (flat < 0.3 * D) return null;                                // (nothing but round corners)
  const hollow = kind === 'plain' ? 0.25 * D : Math.min(0.4 * D, 0.44 * flat), slope = Math.min(0.06, TILT[kind] / D);
  return { kind, D, corner, flat, hollow, slope, relief: 2 * hollow * slope, hole: D + 2 * hollow, step: 0.4 * flat };
}

// surface speed in ft/min, the thickest chip of a tooth, and how deep: a share of the diameter, and no more than most; feed: with high-feed
// inserts. A machine without flood at full pressure, and a light one: the low end of what the inserts' makers give
const CUT = {
  ALUMINUM: { speed: 1000, chip: 0.006, deep: 0.3, most: 0.3, feed: 0.04, drill: [800, 0.004] },
  BRASS: { speed: 500, chip: 0.005, deep: 0.25, most: 0.25, feed: 0.035, drill: [500, 0.004] },
  'MILD STEEL': { speed: 450, chip: 0.005, deep: 0.2, most: 0.2, feed: 0.03, drill: [400, 0.0035] },
  STAINLESS: { speed: 300, chip: 0.004, deep: 0.15, most: 0.12, feed: 0.025, drill: [300, 0.003] },
  PLASTIC: { speed: 800, chip: 0.008, deep: 0.35, most: 0.35, feed: 0.04, drill: [500, 0.005] },
};
/** the others: as fast as solid carbide goes there, with its bite, and as deep for how hard they are as steel */
const cutOf = (mat) => {
  const id = Object.keys(MATERIALS).find((k) => MATERIALS[k].name === mat.name) || 'steel', c = CARBIDE[id], m = MATERIALS[id];
  return CUT[m.name] || { speed: c.mill, chip: Math.min(0.006, c.most), deep: Math.min(0.35, 0.8 * m.deep), most: Math.min(0.3, 0.8 * m.deep), feed: Math.min(0.04, 0.12 * m.deep), drill: [c.drill, Math.min(0.0035, 0.8 * c.most)] };
};
const rounded = (rpm, limit) => Math.min(limit, rpm > 500 ? Math.round(rpm / 50) * 50 : Math.max(20, Math.round(rpm / 10) * 10));
/** a tooth's feed for a chip that thick: under a round or slanting edge the chip is thinner than the feed */
function toothOf(kind, corner, chip, layer) {
  if (kind === 'feed') return Math.min(0.02, 3.5 * chip);
  if (kind !== 'round') return chip;
  const c = Math.max(0, 1 - layer / corner);
  return Math.min(2, 1 / Math.sqrt(Math.max(1e-6, 1 - c * c))) * chip;
}
/** how wide it is where it cuts, layer deep: a round insert's edge is further in there */
const wideAt = (kind, D, corner, layer) => (kind === 'round' && layer < corner ? D - 2 * corner + 2 * Math.sqrt(corner * corner - (corner - layer) ** 2) : D);
/** o: {limit: the highest rpm, power(rpm): horsepower at the cutter, low: the low gear's top speed or 0}; mat: of MATERIALS in part_cam.js */
function turning(mat, tool, layer, o) {
  const { kind, corner } = insertOf(tool), D = tool.diameter, m = cutOf(mat), teeth = (tool.profile && tool.profile.flutes) || 2;
  return { rpm: rounded(12 * m.speed / (Math.PI * wideAt(kind, D, corner, layer)), o.limit), teeth, tooth: toothOf(kind, corner, m.chip * (mat.bite || 1), layer) };
}
/** how deep at a time: what the insert stands, and no more than the spindle turns without starving the teeth */
export function layerFor(mat, tool, o) {
  const { kind, corner } = insertOf(tool), D = tool.diameter, m = cutOf(mat), hard = (mat.bite || 1) ** (0.65 / 0.35);
  if (kind === 'plain') return mat.deep * D;
  let layer = hard * (kind === 'feed' ? m.feed : kind === 'round' ? Math.min(0.4 * corner, 0.45 * m.most) : Math.min(m.deep * D, m.most));
  if (kind === 'feed') layer = Math.min(layer, 0.5 * corner, 0.04);
  for (let i = 0; i < 3; i++) { const t = turning(mat, tool, layer, o); layer = Math.min(layer, Math.max(...[t.rpm, ...(o.low && t.rpm > o.low ? [o.low] : [])].map((r) => o.power(r) / r)) * mat.power / (0.6 * D * 0.75 * t.teeth * t.tooth)); }
  return Math.max(0.015, layer);
}
/** {rpm, feed, tooth, teeth}; area: what it cuts at once, across its way; null: an ordinary end mill's speeds hold */
export function insertSpeeds(mat, use, tool, area, o) {
  const i = insertOf(tool);
  if (i.kind === 'plain') return null;
  const D = tool.diameter, layer = area ? area / ((use === 'face' ? 0.7 : 0.6) * D) : layerFor(mat, tool, o), { rpm: fast, teeth, tooth } = turning(mat, tool, layer, o);
  const feedAt = (r) => Math.max(0.5, Math.min(r * teeth * tooth, 90, o.power(r) * mat.power / (area || 0.6 * D * layer))), slow = o.low && fast > o.low ? Math.floor(o.low / 10) * 10 : 0, rpm = slow && feedAt(slow) > feedAt(fast) ? slow : fast;
  return { rpm, feed: feedAt(rpm), tooth, teeth };
}
/** a drill with inserts: fast, with a thin chip, and in one go: pecking breaks its inserts */
export function insertDrill(mat, d, o) {
  const [speed, turn] = cutOf(mat).drill, rpm = rounded(12 * speed / (Math.PI * d), o.limit);
  return { rpm, feed: Math.max(0.5, Math.min(rpm * turn * (mat.bite || 1), o.power(rpm) * mat.power / (Math.PI / 4 * d * d), 60)) };
}

// ---------------------------------------------------------------- down a ramp
/** Along a closed way a place of the metal lies under the hollow middle for a while. The longest such stretch, inches of the way; Infinity: some
 *  place never comes out from under it, so a post would stay there. Straight on it is as long as the hollow is wide, in a turn longer */
export function longestUnder(loop, hollow) {
  const pts = [], total = loop.reduce((n, e) => n + lengthOf(e), 0), step = Math.min(hollow / 16, 0.03), n = Math.max(12, Math.ceil(total / step)), ds = total / n;
  // evenly along all of it
  for (let i = 0, k = 0, gone = 0; i < n; i++) { const s = i * ds; while (k < loop.length - 1 && gone + lengthOf(loop[k]) < s) { gone += lengthOf(loop[k]); k += 1; } pts.push(at(loop[k], Math.min(1, Math.max(0, (s - gone) / Math.max(1e-9, lengthOf(loop[k])))))); }
  // (a hair more than the hollow itself: these are steps)
  const r = hollow + 0.6 * ds, r2 = r * r, every = Math.max(1, Math.floor(hollow / 4 / ds));
  let most = 2 * r;
  for (let i = 0; i < n; i += every) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n], l = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / l, ny = (x1 - x0) / l;
    for (let a = -0.96; a <= 0.97; a += 0.12) {
      const x = x0 + nx * a * hollow, y = y0 + ny * a * hollow, under = (k) => { const q = pts[((k % n) + n) % n]; return (q[0] - x) ** 2 + (q[1] - y) ** 2 < r2; };
      let [b, c] = [i, i];
      while (c - b < n && under(b - 1)) b -= 1;
      while (c - b < n && under(c + 1)) c += 1;
      if (c - b >= n - 1) return Infinity;
      if ((c - b + 1) * ds > most) most = (c - b + 1) * ds;
    }
  }
  return most;
}
/** how steep it may go down along a closed way, round and round, and once more round at the bottom: 0: not at all. While a place lies under the
 *  hollow the cutter must not come down by more than that is higher; ramp: what the material allows */
export function slopeOn(loop, g, ramp) {
  const long = longestUnder(loop, g.hollow);
  return long === Infinity ? 0 : Math.min(ramp, 0.95 * g.relief / long);
}
/** A round hole cleared like that, hole wide: round and round down to a layer's depth, then outwards in circles; the feed counts at the cutter's
 *  edge. null: too narrow. o: {from, z, gap, clear, layer, ramp, against: turned() in part_pockets.js} */
export function windPath(x, y, hole, g, o) {
  const R = g.D / 2, out = (hole - g.D) / 2, r0 = Math.min(out, 0.475 * g.flat), ways = Math.max(0, Math.ceil((out - r0) / g.step - 1e-6)), round = (r) => ({ cx: x, cy: y, r, a0: 0, sw: (o.against ? -2 : 2) * Math.PI });
  const slope = r0 > g.hollow ? slopeOn([round(r0)], g, o.ramp) : 0, moves = [], go = pen(moves);
  if (!slope) return null;
  const turn = (r, f, z) => { const n = moves.length; go.along(round(r), f, z); for (let i = n; i < moves.length; i++) moves[i].s = r / (r + R); };
  let before = o.from + o.gap;
  go.over(x + r0, y);
  for (const z of layersOf(o.from, o.z, ways ? o.layer : Infinity)) {
    go.up(before);
    const turns = Math.max(1, Math.ceil((before - z) / (slope * 2 * Math.PI * r0) - 1e-6));
    for (let i = 1; i <= turns; i++) turn(r0, 'ramp', before + (z - before) * i / turns);
    turn(r0, 'slot');
    for (let k = 1; k <= ways; k++) { const r = r0 + (out - r0) * k / ways; go.line(x + r, y, 'cut'); turn(r, 'cut'); }
    before = z + 0.02;
    if (ways) { go.up(before); go.over(x + r0, y); }
  }
  go.up(o.clear);
  return moves;
}
/**
 * The last word on a path: cut in a map of heights, the hollow middle never comes down on metal, and nothing is under any of it where it goes
 * straight down. Throws when it does. o: {from: the metal's top, stock: {x0, y0, x1, y1}: where there is any}
 */
export function checkMiddle(path, g, o) {
  const R = g.D / 2, xs = [], ys = [];
  follow(path, (m) => { xs.push(m.x); ys.push(m.y); }, 0.25);
  if (!xs.length) return path;
  const low = (l) => l.reduce((a, b) => Math.min(a, b), Infinity), high = (l) => l.reduce((a, b) => Math.max(a, b), -Infinity), x0 = Math.max(o.stock.x0, low(xs) - R), y0 = Math.max(o.stock.y0, low(ys) - R), x1 = Math.min(o.stock.x1, high(xs) + R), y1 = Math.min(o.stock.y1, high(ys) + R);
  if (x1 <= x0 || y1 <= y0) return path;
  const cell = Math.max(Math.min(0.03, g.D / 26), Math.sqrt((x1 - x0) * (y1 - y0) / 4e5)), nx = Math.ceil((x1 - x0) / cell), ny = Math.ceil((y1 - y0) / cell), map = new Float32Array(nx * ny).fill(o.from);
  if (cell > g.hollow / 4) throw new Error('it is too big a place to be sure of its middle');
  let last = null;
  follow(path, (m) => {
    const still = last && Math.hypot(m.x - last.x, m.y - last.y) < 1e-6;
    const down = still && m.z < last.z - 1e-9;
    last = { x: m.x, y: m.y, z: m.z };
    if (m.z >= o.from || (still && !down)) return;
    // (a place is out from under the hollow a little later than on paper: these are squares)
    const over = m.z + (down ? 0.006 : g.relief + 0.004), in2 = Math.max(0, g.hollow - 0.75 * cell) ** 2, flat = g.flat / 2, all2 = R * R;
    for (let j = Math.max(0, Math.ceil((m.y - R - y0) / cell - 0.5)); j < ny && y0 + (j + 0.5) * cell <= m.y + R; j++) {
      const dy = y0 + (j + 0.5) * cell - m.y, half = Math.sqrt(Math.max(0, all2 - dy * dy)), i1 = Math.min(nx - 1, Math.floor((m.x + half - x0) / cell - 0.5));
      for (let i = Math.max(0, Math.ceil((m.x - half - x0) / cell - 0.5)), c = j * nx + i; i <= i1; i++, c++) {
        if (map[c] <= m.z) continue;
        const dx = x0 + (i + 0.5) * cell - m.x, d2 = dx * dx + dy * dy;
        if (d2 < in2) { if (map[c] > over) throw new Error('its middle, where nothing cuts, would come down on metal'); continue; }
        const d = d2 > flat * flat ? Math.sqrt(d2) - flat : 0, h = m.z + (d ? g.corner - Math.sqrt(Math.max(0, g.corner * g.corner - d * d)) : 0);
        if (map[c] <= h) continue;
        if (down && map[c] > h + 0.006) throw new Error('it would go straight down into metal');
        map[c] = h;
      }
    }
  }, Math.min(0.03, cell));
  return path;
}
