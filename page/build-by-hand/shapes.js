// shapes.js - the ready-made shapes of Build: a motor's holes, a bearing's seat, an O-ring's groove, a dowel's hole and the like, right from the first moment. The sizes come from
// shapes_data.js; this file makes something of them: what is asked, the cuts in the form's unit, the lines of the script, what comes out in words. No page here (test_shapes.mjs).
// In a form such a shape is {kind: 'made', row: its line of the table, x, y, angle, and the answers}. It carries its line, so a part that is opened again needs no table and stays as it was.
//   asksMade(form, s)            what is asked, as asks() of build_design.js
//   makeOf(form, s, v, base)     v: the answers in numbers -> {ops, outline, notes, wrong, sizes, title}: see there
//   newMade(form, row, plate)    one with good answers;  apartOf(form, s, made): the same as plain holes and pockets
//   findShapes(data, text), ringsRound(data, hole, side)   looking for one in the panel (next_ready.js)
import { SCREWS, perInch, shown, unitOf } from './build_design.js';
import { THREADS } from '../../planner/read-program/part_cuts.js';
import { newOwn } from './own_blocks.js';

export const isMade = (s) => !!s && s.kind === 'made';
const IN = 25.4, R2 = Math.SQRT2;
/** what the shapes of a kind are called in the script */
const BASE = { motor: 'motor', bearing: 'bearing', bush: 'bushing', oring: 'o_ring', orm: 'o_ring', pin: 'pin', fan: 'fan', hex: 'nut', bslot: 'bolt_slot', bore: 'round', row: 'rail', four: 'mount', two: 'mount', grid: 'grid', flange: 'flange' };
export const baseOf = (s) => (s.row.t === 'hex' && /head/.test(s.row.n) ? 'bolt_head' : { button: 'button', gland: 'gland', socket: 'socket', magnet: 'magnet', wire: 'insert', rivet: 'rivet_nut', clinch: 'clinch_nut', tslot: 'profile', handle: 'handle', hinge: 'hinge', vesa: 'screen' }[s.row.f] || BASE[s.row.t]);

// ------------------------------------------------------------------ fits: ISO 286, in 0.001 mm: [up to this size, lower, upper]. As in shapes_data.js, which the test holds against it
export const FITS = {
  H6: [[3, 0, 6], [6, 0, 8], [10, 0, 9], [18, 0, 11], [30, 0, 13], [50, 0, 16], [80, 0, 19], [120, 0, 22], [180, 0, 25]],
  H7: [[3, 0, 10], [6, 0, 12], [10, 0, 15], [18, 0, 18], [30, 0, 21], [50, 0, 25], [80, 0, 30], [120, 0, 35], [180, 0, 40]],
  G7: [[3, 2, 12], [6, 4, 16], [10, 5, 20], [18, 6, 24], [30, 7, 28], [50, 9, 34], [80, 10, 40], [120, 12, 47], [180, 14, 54]],
  N7: [[3, -14, -4], [6, -16, -4], [10, -19, -4], [18, -23, -5], [30, -28, -7], [50, -33, -8], [80, -39, -9], [120, -45, -10], [180, -52, -12]],
};
/** the limits of a fit for a size in mm: [least, most] beside it, in mm */
export const fitOf = (cls, mm) => { const q = FITS[cls].find(([to]) => mm <= to + 1e-9); return q ? [q[1] / 1000, q[2] / 1000] : null; };
/** how much smaller than its name a ball bearing may be outside, mm (normal class); it is never bigger */
const RING = [[18, 0.008], [30, 0.009], [50, 0.011], [80, 0.013], [120, 0.015]];

// ------------------------------------------------------------------ screws
const MORE = { M2: 2.4, 'M2.5': 2.9, M16: 17.5, '9/16': 0.625, '5/8': 0.6875 };
const bare = (name) => name.replace(/-.*$/, '');
const screwOf = (name) => SCREWS.find((q) => q.name === bare(name)) || null;
const isMm = (name) => name[0] === 'M';
/** the thread that a screw of this name has: M4 -> M4x0.7 */
export const threadFor = (name) => THREADS.find((q) => q.name === name || (name === '#10' ? q.name === '#10-32' : q.name.startsWith(`${name}${isMm(name) ? 'x' : '-'}`))) || THREADS[0];
const pick = (key, label, list, more) => ({ key, label, kind: 'pick', list, ...more });
const size = (key, name, label, more) => ({ key, name, label, kind: 'length', ...more });
const many = (key, name, label) => ({ key, name, label, kind: 'count' });
const at = (what) => ['x', 'y'].map((q) => ({ key: q, name: q, label: `${what}${q.toUpperCase()}`, kind: 'place' }));
const turned = { key: 'angle', name: 'angle', label: 'Turned, degrees', kind: 'angle', none: 0 };
const WAYS = { thread: ['thread', 'Threaded'], through: ['through', 'Plain, for the screws'], sunk: ['sunk', 'Plain, screw heads sunk'] };
const waysOf = (r) => ({ plate: ['thread', 'through'], motor: ['through', 'sunk'], block: ['through', 'sunk'], nut: ['through', 'sunk'], either: ['thread', 'through', 'sunk'], tapped: ['thread'] }[r.s.th || 'either'].filter((w) => w !== 'sunk' || r.s.sc.some(screwOf)).map((w) => WAYS[w]));
const screws = (r) => [...(waysOf(r).length > 1 ? [pick('holes', 'Holes', waysOf(r))] : []), ...(r.s.sc.length > 1 ? [pick('screw', 'Screws', r.s.sc.map((q) => [q, q]))] : [])];

/** What is asked about a ready-made shape: only what the table can't know */
export function asksMade(form, s) {
  const r = s.row, q = r.s, mid = at('Middle, ');
  if (r.t === 'motor') return [...screws(r), pick('ring', 'Ring of the motor', [['through', 'Hole right through'], ['depth', 'Sunk to a depth']]), ...(s.ring === 'depth' ? [size('depth', 'ring_depth', 'How deep'), size('shaft', 'shaft_hole', 'Hole for the shaft', { none: 0 })] : []), ...mid, turned];
  if (r.t === 'fan') return [pick('holes', 'Holes', [WAYS.through, WAYS.thread]), ...(s.holes === 'thread' ? [pick('screw', 'Screws', q.sc.map((n) => [n, n]))] : []), size('open', 'opening', 'Opening for the air'), ...mid, turned];
  if (r.t === 'bearing') return [pick('fit', 'How does it fit?', [['press', 'Press', 'The ring must not turn in the bore. For a housing or wheel that turns.'], ['slide', 'Slide', 'Goes in by hand. For a shaft that turns, the usual one.'], ['loose', 'Loose', 'For a hot shaft, or when the bearing must move along it.']], { cards: true }),
    ...(q.sealed ? [pick('seal', 'The bearing is', [['open', 'Open'], ['sealed', 'With shields or seals']])] : []), pick('seat', 'Bore', [['shoulder', 'To a shoulder'], ['through', 'Right through']]), ...(s.seat === 'through' ? [] : [size('depth', 'depth', 'How deep'), size('under', 'under', 'Hole under it')]), ...mid, ...(q.clip && s.seat !== 'through' ? [pick('clip', 'Circlip groove', [['no', 'No'], ['yes', 'Yes']])] : [])];
  if (r.t === 'bush') return [...(bodies(r).length > 1 ? [pick('body', 'Its body measures', bodies(r).map((b, i) => [String(i), b.words]))] : []), ...(q.fl ? [pick('flange', 'Flange', [['on', 'Lies on top'], ['sunk', 'Sunk flush']])] : []), ...mid];
  if (r.t === 'oring' || r.t === 'orm') return [pick('side', 'Pressure comes from', [['in', 'Inside'], ['out', 'Outside, or vacuum inside']]), ...(r.t === 'orm' ? [size('inner', 'ring_inside', 'Ring, inside diameter')] : []), ...(q.gas ? [pick('wide', 'Groove', [['normal', 'Normal'], ['narrow', 'Narrow, for gas']])] : []), ...mid];
  if (r.t === 'pin') return [pick('fit', 'How does it fit?', [['press', 'Press', 'The pin stays in this part.'], ['slide', 'Slip', 'This part comes off the pin by hand.']], { cards: true }), pick('goes', 'How deep', [['through', 'Through'], ['depth', 'To a depth']]), ...(s.goes === 'depth' ? [size('depth', 'depth', 'Depth')] : []), ...mid];
  if (r.t === 'hex') return [pick('corners', 'Corners', [['drilled', 'Drilled, so that it goes in'], ['round', 'Round pocket: hold it with a wrench']]), size('depth', 'depth', 'How deep'), pick('bolt', 'Hole for the bolt', [['yes', 'Through'], ['no', 'None']]), ...mid, turned];
  if (r.t === 'bslot') return [pick('room', 'Width', [['0', 'Close'], ['1', 'Normal'], ['2', 'Loose']]), size('long', 'travel', 'The bolt can move by'), ...mid, turned];
  if (r.t === 'bore') return [...(q.d2 ? [pick('metal', 'Material', [['soft', 'Aluminum'], ['hard', 'Steel']])] : []), ...(q.blind ? [pick('goes', 'How deep', [['through', 'Through'], ['depth', 'To a depth']]), ...(s.goes === 'depth' ? [size('depth', 'depth', 'Depth')] : [])] : []), ...mid];
  if (r.t === 'row') return [...screws(r), many('n', 'count', 'How many holes'), ...(q.steps ? [many('steps', 'steps', `Apart, times ${q.gap} mm`)] : []), ...at('First hole, '), turned];
  if (r.t === 'grid') return [many('nx', 'columns', 'How many along X'), many('ny', 'rows', 'How many along Y'), ...at('First hole, '), turned];
  if (r.t === 'flange') return [pick('holes', 'Holes', [WAYS.through, WAYS.thread]), size('open', 'opening', 'Opening in the middle', { none: 0 }), ...mid, turned];
  return [...screws(r), ...mid, turned];
}
/** bronze bushings in inches: what their body measures, and the hole for that */
const bodies = (r) => (r.s.body || []).map(([a, b, lo, hi]) => ({ lo, hi, words: `${a} to ${b}` })).concat(r.s.om && r.s.body ? [{ lo: r.s.om[0], hi: r.s.om[1], words: `${r.s.out}, plain size` }] : []);

/** The cuts of a ready-made shape, v: what numbers() made of its answers, base: its name in the script. ->
 *  ops: [{k: 'round', 'ring', 'hex' or 'slot', pts: where, places: the same in Python (more than one), d, wide.. : {v: in the form's unit, t: in Python}, deep: null (through) or {v, t}, thread, small: a screw's
 *       hole, field: whose fault it is when it is too deep, what: its name in words}], the big ones first; what lies in another one begins at its floor
 *  middle: drawn at the middle of what a size may be, not at its name: so two of one size with different fits are two sizes for the planner.
 *  grooves: in the wall of the first one: {bore, dia, wide, top}; outline: figures that are only seen; holds: [[what, {v, t}, Python of what it may be off, [least, most]]]; sizes: [name, Python] of its line in the script; notes, wrong: [{key, text, warn}] */
export function makeOf(form, s, v, base, middle = false) {
  const r = s.row, q = r.s, k = perInch(form), unit = unitOf(form), by = (u) => (u === unit ? 1 : u === 'mm' ? 1 / IN : IN), turn = (v.angle || 0) * Math.PI / 180, [co, si] = [Math.cos(turn), Math.sin(turn)];
  const sizes = [], notes = [], wrong = [], outline = [], holds = [], ops = [], grooves = [], num = (n) => String(+n.toFixed(6));
  /** a number of the table by its name in the script, as it stands there: 22 / 25.4 */
  const std = (name, n, u = r.u) => { if (!sizes.some(([m]) => m === name)) sizes.push([name, u === unit ? num(n) : `${num(n)} ${u === 'mm' ? '/' : '*'} 25.4`]); return { v: n * by(u), t: `${base}["${name}"]`, of: { name, n, u } }; };
  const own = (key, name = key) => ({ v: v[key], t: `${base}_${name}` });
  const put = ([x, y]) => [v.x + co * x - si * y, v.y + si * x + co * y], mid = [[v.x, v.y]], fig = (f) => outline.push({ at: mid[0], ...(f.w ? { r: 0, angle: v.angle || 0 } : {}), ...f });
  const op = (o) => { ops.push({ deep: null, pts: mid, ...o }); return ops.at(-1); };
  const t = (n, more = 0) => String(+n.toFixed((k > 1 ? 3 : 4) + more)), say = (n, u = r.u) => (u === unit ? `${t(n)} ${unit}` : `${+n.toFixed(u === 'mm' ? 3 : 4)} ${u} (${t(n * by(u))} ${unit})`);          // (as the standard has it first)
  const span = (lo, hi, u = r.u) => (u === unit ? `${t(lo)} to ${t(hi)} ${unit}` : `${t(lo * by(u))} to ${t(hi * by(u))} ${unit} (${+lo.toFixed(4)} to ${+hi.toFixed(4)} ${u})`);
  /** the screws' holes at these places: threaded, plain, or with their heads sunk */
  const holes = (pts, places, sc = s.screw || q.sc[0], way = s.holes || waysOf(r)[0][0]) => {
    const h = screwOf(sc), u = isMm(sc) ? 'mm' : 'in', list = { pts: pts.map(put), places, small: true, what: 'screw holes' };
    if (way === 'thread') { const th = threadFor(sc); op({ ...list, k: 'round', thread: th.name, d: { v: th.drill * k, t: '' }, wall: th.major * k }); return; }
    if (way === 'sunk' && h) op({ ...list, k: 'round', d: std('head', h.head, u), deep: std('head_depth', h.sink, u), what: 'screw heads' });
    const free = q.hole && !(way === 'sunk') ? std('hole', q.hole) : std('hole', h ? h.hole : MORE[bare(sc)], u);
    op({ ...list, k: 'round', d: free });
  };
  const FOUR = [[-1, -1], [1, -1], [1, 1], [-1, 1]], four = (x, y, a, b) => [FOUR.map(([i, j]) => [i * x, j * y]), `[(i * ${a}, j * ${b}) for i, j in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]`], square = (half, a) => four(half, half, a, a);
  /** a size that must be right: said of the drawn one, lo and hi beside it in the table's unit. cls: a fit by its name */
  const hold = (what, d, lo, hi, u = r.u, cls = '') => {
    if (middle && d.of) {
      const c = (lo + hi) / 2 * by(u), n = d.of.n + c / by(d.of.u);
      d.v += c;
      sizes.find(([m]) => m === d.of.name)[1] = d.of.u === unit ? num(n) : `${num(n)} ${d.of.u === 'mm' ? '/' : '*'} 25.4`;
      [lo, hi, cls] = [(lo - hi) / 2, (hi - lo) / 2, ''];
    }
    holds.push([what, d, cls ? `"${cls}"` : u === unit ? `tol(${num(lo)}, ${num(hi)})` : `tol(${num(lo)} ${u === 'mm' ? '/' : '*'} 25.4, ${num(hi)} ${u === 'mm' ? '/' : '*'} 25.4)`, [lo * by(u), hi * by(u)]]);
  };
  const over = (f) => outline.push(f);

  if (r.t === 'motor') {
    const a = q.bc ? std('bolt_circle', q.bc) : std('holes_apart', q.sq), half = q.bc ? a.v / 2 / R2 : a.v / 2, ring = std('ring_hole', q.pd + (q.h7 ? 0 : q.over));
    const deep = s.ring === 'depth' ? own('depth', 'ring_depth') : null;
    op({ k: 'round', d: ring, deep, field: 'depth', what: 'ring' });
    if (deep) {
      // (none: something else is in the middle, a bearing for its shaft)
      if (v.shaft > 0) op({ k: 'round', d: own('shaft', 'shaft_hole'), what: 'hole for the shaft' });
      if (v.depth < q.ph * by(r.u) - 1e-9) wrong.push({ key: 'depth', text: `The ring of the motor can be ${say(q.ph)} high: go deeper than that` });
      if (v.shaft >= ring.v) wrong.push({ key: 'shaft', text: `Less than the ring's hole, which is ${t(ring.v)}` }); else if (v.shaft > 0 && v.shaft <= q.sh * by(r.u)) wrong.push({ key: 'shaft', text: `The shaft is ${say(q.sh)} thick: more than that` });
    }
    const lim = q.h7 ? fitOf('H7', q.pd) : [0, q.room];
    hold('hole', ring, lim[0], lim[1], r.u, q.h7 ? 'H7' : '');
    holes(...square(half, q.bc ? `${a.t} / 8 ** 0.5` : `${a.t} / 2`));
    notes.push(`Hole for the ring: ${span(q.pd + (q.h7 ? 0 : q.over) + lim[0], q.pd + (q.h7 ? 0 : q.over) + lim[1])}. It puts the motor in the middle.`);
    fig({ w: q.face * by(r.u), h: q.face * by(r.u) });
  } else if (r.t === 'fan') {
    const a = std('holes_apart', q.sq);
    op({ k: 'round', d: own('open', 'opening'), what: 'opening' });
    holes(...square(a.v / 2, `${a.t} / 2`));
    fig({ w: q.face * by('mm'), h: q.face * by('mm'), r: 0.04 * q.face * by('mm') });
    if (v.open > q.sq * R2 * by('mm') - (q.hole + 1) * by('mm')) wrong.push({ key: 'open', text: 'That runs into the screws of the fan' });
  } else if (r.t === 'bearing') {
    const cls = { press: 'N7', slide: 'H7', loose: 'G7' }[s.fit] || 'H7', [lo, hi] = fitOf(cls, q.out), od = q.say ? std('outside', q.out / IN, 'in') : std('outside', q.out), wide = (s.seal === 'sealed' && q.sealed) || q.wide, less = RING.find(([to]) => q.out <= to)[1], tight = -lo, free = hi + less;
    const deep = s.seat === 'through' ? null : own('depth');
    const op1 = op({ k: 'round', d: od, deep, field: 'depth', what: 'seat' });
    hold('hole', od, lo, hi, 'mm', cls);
    if (deep) {
      op({ k: 'round', d: own('under'), what: 'hole under it' });
      const least = q.least * by('mm'), most = q.under * by('mm');
      if (v.under >= od.v - 1e-6) wrong.push({ key: 'under', text: `Less than the bearing, which is ${say(q.out, 'mm')}` });
      else if (v.under > most + 1e-4 * k) wrong.push({ key: 'under', warn: true, text: `Over ${t(most)} the ring has too little to stand on` });
      else if (v.under < least - 1e-4 * k) wrong.push({ key: 'under', warn: true, text: `Under ${t(least)} it can rub on the inner ring` });
    }
    const um = (n) => (k > 1 ? `${+n.toFixed(3)} mm` : `${+(n / IN).toFixed(4)} in`);
    notes.push(`The bore becomes ${span(q.out + lo, q.out + hi, 'mm')}, ${cls}. ${tight > 0 ? `From ${um(tight)} tight to ${um(free)} loose.` : `${tight < 0 ? um(-tight) : 0} to ${um(free)} loose.`}`);
    notes.push(`${q.say ? `${q.say}, ` : ''}${say(wide, 'mm')} wide. ${deep ? `The corner at the shoulder may be ${say(q.r, 'mm')} round, no more.` : ''}`.trim());
    if (s.fit === 'press') notes.push('In aluminum a press fit gets loose when it is hot.');
    if (deep && s.clip === 'yes' && q.clip) {
      const [gd, up, gw, more, edge] = q.clip, dia = std('groove', gd + up / 2, 'mm'), wd = std('groove_wide', gw + more / 2, 'mm'), high = std('bearing_wide', wide, 'mm'), top = v.depth - high.v - wd.v;
      op1.wall = dia.v;
      if (top < edge * by('mm') - 1e-4 * k) wrong.push({ key: 'depth', text: `With the groove over it the bearing has to go ${t((wide + gw + more / 2 + edge) * by('mm'))} deep or more` });
      else grooves.push({ bore: od, dia, wide: wd, top: { v: top, t: `${deep.t} - ${high.t} - ${wd.t}` } });
      notes.push(`Groove: ${span(gd, gd + up, 'mm')} across, ${span(gw, gw + more, 'mm')} wide, right over the bearing. It takes a key seat cutter with a head ${t((gw + more / 2) * by('mm'))} high or less.`);
    } else if (deep && v.depth < wide * by('mm') - 1e-4 * k) notes.push(`It stands out by ${t(wide * by('mm') - v.depth)}.`);
    over({ at: mid[0], d: q.bore * by('mm') });
  } else if (r.t === 'bush') {
    const b = bodies(r)[Number(s.body) || 0], lim = b ? [b.lo - q.out, b.hi - q.out] : q.lim ? q.lim.map((n) => n - q.out) : fitOf(q.cls, q.out), od = std('outside', q.out);
    if (s.flange === 'sunk') op({ k: 'round', d: std('flange_pocket', q.fl), deep: std('flange_thick', q.ft), what: 'flange' });
    op({ k: 'round', d: od, what: 'bore' });
    hold('hole', od, lim[0], lim[1], r.u, q.cls || '');
    notes.push(`To press in: the bore becomes ${span(q.out + lim[0], q.out + lim[1])}${q.cls ? `, ${q.cls}` : ''}.`);
    over({ at: mid[0], d: q.shaft * by(r.u) });
    if (q.fl) over({ at: mid[0], d: q.fl * by(r.u) });
  } else if (r.t === 'oring' || r.t === 'orm') {
    const metric = r.t === 'orm', inner = metric ? v.inner : q.id * by('in'), ct = q.cord * by(r.u), wide = (s.wide === 'narrow' && q.gas) || q.wide, m = ([a, b]) => (a + b) / 2, deep = std('depth', m(q.deep)), width = std('width', m(wide));
    // the ring leans on the wall away from the pressure: that wall is what goes by the ring
    let od, lim;
    if (s.side === 'out') {
      lim = metric ? [0.01 * inner, 0.03 * inner] : [0, Math.max(q.idUp, 0.001) * by('in')];
      const id = metric ? { v: 1.02 * inner, t: `1.02 * ${base}_ring_inside` } : std('inside', q.id + Math.max(q.idUp, 0.001) / 2);
      od = { v: id.v + 2 * width.v, t: `${id.t} + 2 * ${width.t}` };
      op({ k: 'ring', d: od, wide: width, deep, what: 'groove', inside: id });
      hold('boss', id, -(lim[1] - lim[0]) / 2 / by(r.u), (lim[1] - lim[0]) / 2 / by(r.u));
      notes.push(`Groove: inside ${t(inner + lim[0])} to ${t(inner + lim[1])}, ${span(...wide)} wide, ${span(...q.deep)} deep.`);
    } else {
      const full = metric ? inner + 2 * ct : q.od * by('in');
      lim = metric ? [-0.01 * full, 0] : [-Math.max(q.odLess, 0.001) * by('in'), 0];
      od = metric ? { v: 0.995 * full, t: `0.995 * (${base}_ring_inside + 2 * ${std('cord', q.cord).t})` } : std('outside', q.od - Math.max(q.odLess, 0.001) / 2);
      op({ k: 'ring', d: od, wide: width, deep, what: 'groove' });
      hold('pocket', od, (lim[0] - lim[1]) / 2 / by(r.u), (lim[1] - lim[0]) / 2 / by(r.u));
      notes.push(`Groove: outside ${t(full + lim[0])} to ${t(full)}, ${span(...wide)} wide, ${span(...q.deep)} deep.`);
      if (q.small) wrong.push({ key: 'side', text: 'This ring is too small for pressure from inside: hardly anything would be left in its middle' });
    }
    if (s.wide === 'narrow' && q.gas) notes.push('A thick ring fills this groove to the brim. Take the normal one when you are not sure.');
    if (od.v - 2 * width.v < 0.02 * k && !wrong.length) wrong.push({ key: metric ? 'inner' : 'side', text: 'Nothing would be left in the middle of the groove' });
    const c = [q.cord - q.ct, q.cord + q.ct];
    notes.push(`The ring is ${metric ? '' : `${say(q.id)} inside, `}${say(q.cord)} thick, and is squeezed by ${Math.round((1 - q.deep[1] / c[0]) * 100)} to ${Math.round((1 - q.deep[0] / c[1]) * 100)} %. The face that closes it lies flat on the part.`);
    over({ at: mid[0], d: od.v - width.v });
  } else if (r.t === 'pin') {
    const lim = (s.fit === 'press' ? q.press : q.slip).map((n) => n - q.d), d = std('pin', q.d), deep = s.goes === 'depth' ? own('depth') : null;
    // (a plain hole that has to be right: the planner takes a reamer whose own size is within the limits, else it is bored)
    op({ k: 'round', d, deep, field: 'depth', small: true, what: 'hole' });
    const cls = r.u === 'mm' ? (s.fit === 'press' ? 'M7' : 'F7') : '';          // (the table's limits are those: the test holds them together)
    hold('hole', d, lim[0], lim[1], r.u, cls);
    notes.push(`The hole becomes ${span(q.d + lim[0], q.d + lim[1])}${cls ? `, ${cls}` : ''}. The pin itself is ${span(...q.pin)}.`);
    if (deep && v.depth < q.deep * by(r.u) - 1e-9) wrong.push({ key: 'depth', warn: true, text: `A pin needs ${t(q.deep * by(r.u))} or more in each part` });
  } else if (r.t === 'hex') {
    const af = std('across_flats', q.af + q.over), deep = own('depth'), cor = 2 / Math.sqrt(3), u = isMm(q.bolt) ? 'mm' : 'in', h = screwOf(q.bolt);
    if (s.corners === 'round') op({ k: 'round', d: { v: af.v * cor, t: `${af.t} * 1.1547` }, deep, field: 'depth', what: 'pocket' });
    else {
      // a hole in each corner that reaches a little over it: what a round cutter leaves there is gone
      const drill = std('corner_drill', cornerDrill(q.af, r.u)), out = { v: (af.v * cor - drill.v) / 2 + 0.12 * drill.v, t: `(${af.t} * 1.1547 / 2 - 0.38 * ${`${base}["corner_drill"]`})` };
      op({ k: 'hex', wide: af, deep, field: 'depth', angle: v.angle || 0, r: drill.v / 2, what: 'pocket' });
      op({ k: 'round', d: drill, deep, field: 'depth', pts: [0, 60, 120, 180, 240, 300].map((g) => put([out.v * Math.cos(g * Math.PI / 180), out.v * Math.sin(g * Math.PI / 180)])), places: `[(${out.t} * cos(radians(a)), ${out.t} * sin(radians(a))) for a in range(0, 360, 60)]`, small: true, corner: true, what: 'corners' });
    }
    if (s.bolt !== 'no') op({ k: 'round', d: std('hole', h ? h.hole : MORE[q.bolt], u), small: true, what: 'hole for the bolt' });
    const flush = q.deep * by(r.u);
    notes.push(`${say(q.af)} across the flats, and ${say(q.over)} of room. Flush at ${say(q.deep)} deep${q.plain ? `; the head of a plain hex bolt needs ${say(q.plain)}` : ''}.`);
    if (v.depth < flush - 1e-4 * k) notes.push(`It stands out by ${t(flush - v.depth)}.`);
  } else if (r.t === 'bslot') {
    const w = std('width', q.w[Number(s.room)] ?? q.w[1]);
    op({ k: 'slot', wide: w, long: { v: v.long + w.v, t: `${base}_travel + ${w.t}` }, angle: v.angle || 0, what: 'slot' });
    notes.push(`${say(q.w[Number(s.room)] ?? q.w[1])} wide, ${t(v.long + w.v)} ${unit} long from end to end.`);
  } else if (r.t === 'bore') {
    const d = std(q.mag ? 'hole' : 'diameter', s.metal === 'hard' && q.d2 ? q.d2 : q.d), deep = s.goes === 'depth' ? own('depth') : null;
    op({ k: 'round', d, deep, field: 'depth', small: d.v < 0.6 * k, what: 'hole' });
    notes.push(`Hole ${say(s.metal === 'hard' && q.d2 ? q.d2 : q.d)}.${q.edge ? ` Its middle is ${say(q.edge)} or more from the edge, and the plate is ${say(q.sheet)} thick or more.` : ''}`);
    if (q.next) over({ at: mid[0], d: q.next * by(r.u) });
  } else if (r.t === 'row') {
    const gap = std('holes_apart', q.gap * (q.steps ? v.steps : 1)), n = v.n;
    holes(Array.from({ length: n }, (_v, i) => [i * gap.v, 0]), `[(i * ${gap.t}, 0) for i in range(${base}_count)]`);
    const long = (n - 1) * gap.v + (q.steps ? 25 * by('mm') : gap.v);
    if (n > 60) wrong.push({ key: 'n', text: '60 holes at most' });
    fig({ at: put([(n - 1) * gap.v / 2, 0]), w: long, h: q.wide * by(r.u) });
    notes.push(`${q.steps ? `${v.steps} x ${q.gap} mm: ` : ''}${say(q.gap * (q.steps ? v.steps : 1))} from hole to hole.`);
  } else if (r.t === 'grid') {
    const gap = std('holes_apart', q.gap), all = Array.from({ length: v.nx * v.ny }, (_v, i) => [(i % v.nx) * gap.v, Math.floor(i / v.nx) * gap.v]), places = `[(i * ${gap.t}, j * ${gap.t}) for j in range(${base}_rows) for i in range(${base}_columns)]`;
    if (v.nx * v.ny > 400) { wrong.push({ key: 'nx', text: `${v.nx * v.ny} holes are too many: 400 at most` }); all.length = 0; }
    if (q.sc) holes(all, places); else if (all.length) op({ k: 'round', d: std('hole', q.d), pts: all.map(put), places, small: true, what: 'holes' });
    notes.push(`${say(q.gap)} from hole to hole, ${q.sc ? q.sc[0] : say(q.d)}.`);
  } else if (r.t === 'flange') {
    const a = std('bolt_circle', q.bc);
    if (v.open > 0) op({ k: 'round', d: own('open', 'opening'), what: 'opening' });
    holes(...square(a.v / 2 / R2, `${a.t} / 8 ** 0.5`));
    fig({ d: q.out * by(r.u) });
    notes.push(`Four holes on ${say(q.bc)}, for ${q.sc[0]}${isMm(q.sc[0]) ? '' : ' in'} bolts. The flange is ${say(q.out)} outside.`);
  } else {
    const a = std(r.t === 'two' ? 'holes_apart' : 'along', q.a), b = r.t === 'four' && std('across', q.b), [x, y] = [`${a.t} / 2`, b ? `${b.t} / 2` : ''];
    if (b) holes(...four(a.v / 2, b.v / 2, x, y)); else holes([[-a.v / 2, 0], [a.v / 2, 0]], `[(-${x}, 0), (${x}, 0)]`);
    if (q.fw) fig({ w: q.fw * by(r.u), h: (q.fh || 0.4 * q.fw) * by(r.u) });
    notes.push(`Holes ${b ? `${say(q.a)} by ${say(q.b)}` : say(q.a)} apart.`);
  }
  if (r.w) notes.push(r.w);
  return { ops, grooves, outline, holds, sizes, notes, wrong, ask: r.ask || '', title: `${r.n}${(r.t === 'bearing' || r.t === 'pin') && s.fit ? `, ${{ press: 'press', slide: r.t === 'pin' ? 'slip' : 'slide', loose: 'loose' }[s.fit]}` : ''}${r.t === 'orm' ? ` round ${t(v.inner)}` : ''}` };
}
/** a drill for the corners of a hex pocket, in the table's unit */
export const cornerDrill = (af, u) => (u === 'mm' ? (af < 9 ? 2 : af < 14 ? 3 : 4) : af < 0.52 ? 0.125 : af < 0.7 ? 0.1562 : 0.1875);

/** a new one in the middle of the plate, with good answers. Lengths of the table are typed in its own unit: 7 mm stays 7 mm on a plate in inches */
export function newMade(form, row, { T, mid }) {
  if (row.t === 'own') return newOwn(form, row, { T, mid });
  const q = row.s, k = perInch(form), text = (n, u = row.u) => (u === unitOf(form) ? String(+n.toFixed(5)) : `${+n.toFixed(5)} ${u}`), s = { kind: 'made', ...(form.on && form.on !== 'top' ? { on: form.on } : {}), row: cleanRow(row), x: shown(mid[0], form), y: shown(mid[1], form), angle: '' };
  delete s.row.s.inner;          // (it is an answer from here on)
  const first = { ring: 'through', fit: row.t === 'pin' ? 'press' : 'slide', seal: 'open', seat: q.wide && (q.wide / IN) * k > T - 0.04 * k ? 'through' : 'shoulder', side: q.small ? 'out' : 'in', wide: 'normal', goes: 'through', corners: 'drilled', bolt: 'yes', room: '1', metal: 'soft', clip: 'no', body: '0', flange: 'on', holes: 'through', screw: (q.sc || [''])[0], n: String(q.n || 4), nx: String(q.nx || 1), ny: String(q.ny || 1), steps: String(q.steps || 1) };
  if (q.sc && row.t !== 'fan' && row.t !== 'flange') [[first.holes]] = waysOf(row);
  Object.assign(first, { open: q.open ? text(q.open) : '', depth: text(row.t === 'motor' ? q.ph + (row.u === 'mm' ? 0.5 : 0.02) : row.t === 'bearing' ? q.wide : row.t === 'pin' || row.t === 'hex' ? q.deep : 2 * (q.mag ? 1.5 : q.d || 1)), shaft: q.sh ? text(row.u === 'mm' ? Math.ceil(1.3 * q.sh + 1) : Math.ceil(8 * (1.3 * q.sh + 0.04)) / 8) : '', under: q.under ? text(q.under) : '', inner: q.inner ? text(q.inner) : k > 1 ? '40' : '1.5', long: k > 1 ? '12' : '0.5' });
  // (only what is asked, now or after another answer)
  const all = new Set(['ring', 'fit', 'seal', 'seat', 'goes', 'holes', 'corners'].reduce((list, key) => [...list, ...[...new Set(['depth', 'shoulder', 'thread', 'through', first[key]])].flatMap((a) => asksMade(form, { ...s, ...first, [key]: a }).map((o) => o.key))], []));
  for (const key of all) if (!(key in s) && key in first) s[key] = first[key];
  return s;
}

/** The line of the table a form came with, cleaned: numbers and short words only. null: it is none */
export function cleanRow(raw) {
  if (!raw || typeof raw !== 'object' || !Object.hasOwn(BASE, raw.t) || typeof raw.n !== 'string' || !raw.s || typeof raw.s !== 'object' || !['mm', 'in'].includes(raw.u)) return null;
  const word = (v) => String(v).replace(/[^\w .,:;'"/()%#+×-]/g, '').slice(0, 220), ok = (v) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e4 ? v : typeof v === 'string' ? word(v).slice(0, 40) : Array.isArray(v) && v.length < 12 ? v.map(ok).filter((q) => q !== null) : null);
  const s = Object.fromEntries(Object.entries(raw.s).filter(([key]) => /^\w{1,8}$/.test(key)).map(([key, v]) => [key, ok(v)]).filter(([, v]) => v !== null)), out = { id: word(raw.id || '').slice(0, 60), g: word(raw.g || '').slice(0, 12), t: raw.t, n: word(raw.n).slice(0, 60), u: raw.u, s, f: word(raw.f || '').slice(0, 12) };
  for (const key of ['w', 'ask']) if (raw[key]) out[key] = word(raw[key]);
  if (s.sc && (!Array.isArray(s.sc) || !s.sc.length || s.sc.some((q) => !(screwOf(String(q)) || MORE[bare(String(q))])))) return null;
  return NEEDS[raw.t].every((key) => (Array.isArray(s[key]) ? s[key].length > 0 : key === 'sc' ? false : s[key] > 0)) ? out : null;
}
const NEEDS = { motor: ['pd', 'sh', 'face', 'ph', 'sc'], bearing: ['bore', 'out', 'wide', 'under', 'least'], bush: ['shaft', 'out'], oring: ['id', 'od', 'cord', 'deep', 'wide'], orm: ['cord', 'deep', 'wide'], pin: ['d', 'press', 'slip', 'pin'], fan: ['sq', 'hole', 'open', 'face', 'sc'], hex: ['af', 'over', 'deep'], bslot: ['w'], bore: ['d'], row: ['gap', 'sc', 'wide'], four: ['a', 'b', 'sc'], two: ['a', 'sc'], grid: ['gap'], flange: ['bc', 'hole', 'out', 'sc'] };

// ------------------------------------------------------------------ taking it apart
/** The same cuts as plain shapes, and what must be right of them as lines for the script: {shapes, tight}; null: it can't be said in plain shapes (a hex pocket, a groove in a bore) */
export function apartOf(form, s, m) {
  if (m.grooves.length || m.ops.some((o) => o.k === 'hex')) return null;
  const n = (v) => String(+v.toFixed(6) + 0), shapes = [], spot = ([x, y]) => ({ x: n(x), y: n(y) });
  for (const o of m.ops) {
    const deep = o.deep ? { deep: 'depth', depth: n(o.deep.v) } : { deep: 'through' }, [at0] = o.pts;
    if (o.k === 'ring') { shapes.push({ kind: 'ring', dia: n(o.d.v), w: n(o.wide.v), depth: n(o.deep.v), ...spot(at0) }); continue; }
    if (o.k === 'slot') { shapes.push({ kind: 'slot', w: n(o.long.v), h: n(o.wide.v), angle: o.angle ? n(o.angle) : '', ...spot(at0), ...deep }); continue; }
    if (o.deep) { for (const p of o.pts) shapes.push({ kind: 'pocket', form: 'round', dia: n(o.d.v), ...spot(p), ...deep }); continue; }
    const type = o.thread ? { type: 'thread', thread: o.thread } : { type: 'drill', dia: n(o.d.v) };
    for (const lay of layOf(o.pts)) shapes.push({ kind: 'hole', ...type, ...deep, ...Object.fromEntries(Object.entries(lay).map(([key, v]) => [key, typeof v === 'number' ? n(v) : v])) });
  }
  // (heads that are sunk: their hole and its head are one thing)
  return { shapes, tight: m.holds.map(([what, d, , [lo, hi]]) => `hold_size("${what}", ${n(d.v)}, tol(${n(lo)}, ${n(hi)}))`) };
}
/** places as a row, a grid or a circle, whatever they are; else one by one */
export function layOf(pts) {
  const near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a)), uniq = (q) => [...pts.map((p) => p[q])].sort((a, b) => a - b).filter((v, i, l) => !i || !near(v, l[i - 1])), even = (l) => l.every((v, i) => i < 2 || near(v - l[i - 1], l[1] - l[0]));
  if (pts.length === 1) return [{ lay: 'one', x: pts[0][0], y: pts[0][1] }];
  const [xs, ys] = [uniq(0), uniq(1)];
  if (xs.length * ys.length === pts.length && even(xs) && even(ys)) return xs.length > 1 && ys.length > 1 ? [{ lay: 'grid', nx: xs.length, ny: ys.length, gx: xs[1] - xs[0], gy: ys[1] - ys[0], x: xs[0], y: ys[0] }] : [{ lay: 'row', way: ys.length > 1 ? 'y' : 'x', n: pts.length, gap: (ys.length > 1 ? ys : xs)[1] - (ys.length > 1 ? ys : xs)[0], x: xs[0], y: ys[0] }];
  const c = [0, 1].map((q) => pts.reduce((a, p) => a + p[q], 0) / pts.length), all = pts.map((p) => ({ r: Math.hypot(p[0] - c[0], p[1] - c[1]), a: Math.atan2(p[1] - c[1], p[0] - c[0]) * 180 / Math.PI })), step = 360 / pts.length, first = all[0].a;
  if (all.every((q) => near(q.r, all[0].r) && Math.abs(Math.round((q.a - first) / step) * step - (q.a - first)) < 1e-6)) return [{ lay: 'circle', n: pts.length, circle: 2 * all[0].r, first: ((first % step) + step) % step, x: c[0], y: c[1] }];
  return pts.map(([x, y]) => ({ lay: 'one', x, y }));
}

// ------------------------------------------------------------------ looking for one
/** a line of the O-ring list as a row like the others */
export function ringRow(data, [no, id, idTol, cord, od, odLess, idUp, use]) {
  const [deep, wide, gas, r, ct] = data.CORDS[cord];
  return { id: `oring${no}`, g: 'oring', t: 'oring', n: `O-ring ${no}`, u: 'in', s: { id, idTol, cord, ct, od, odLess: +(-odLess).toFixed(4), idUp, deep, wide, gas, r: r[1], ...(use ? {} : { small: 1 }) }, f: 'oring', q: 'oring o ring as568 seal' };
}
/** all rows of the table, the rings too; made once */
const all = new WeakMap();
export function rowsOf(data) { if (!all.has(data)) all.set(data, [...data.ROWS, ...data.RINGS.map((q) => ringRow(data, q))]); return all.get(data); }
const plainText = (s) => String(s).toLowerCase().replace(/ø|⌀/g, '').replace(/×/g, 'x').replace(/(\d)\s*(mm|in)\b/g, '$1 $2').replace(/["″]/g, ' in').replace(/[-_,]/g, ' ').replace(/\s+/g, ' ').trim();
/** a row's size in a few words, for the list */
export function rowSays(r) {
  const q = r.s, u = r.u;
  return { motor: () => `holes ${q.bc ? `on ⌀${q.bc}` : `${q.sq} square`}, ring ⌀${q.pd} ${u}`, bearing: () => (q.say ? q.say : `${q.bore} x ${q.out} x ${q.wide} mm`), bush: () => `bore ⌀${q.out} ${u}`, oring: () => `${q.id} inside, ${q.cord} thick, in`, orm: () => (q.inner ? `round ${q.inner} mm inside` : 'any inside diameter'), pin: () => 'press or slip', fan: () => `holes ${q.sq} square, opening ⌀${q.open} mm`,
    hex: () => `${q.af} across the flats, ${u}`, bslot: () => `${q.w[1]} ${u} wide`, bore: () => `hole ⌀${q.d} ${u}`, row: () => `holes every ${q.gap} ${u}`, grid: () => `${q.gap} ${u} apart, ${q.sc ? q.sc[0] : `⌀${q.d}`}`, four: () => `holes ${q.a} x ${q.b} ${u}`, two: () => `holes ${q.a} ${u} apart`, flange: () => `holes on ⌀${q.bc} ${u}` }[r.t]();
}
/** a bearing as it is stamped: 6203-2RS, 608ZZ C3, R8-2RS. The letters after its number are its seals and its play: the hole is the same */
const asStamped = (text) => String(text).replace(/\b(6\d{2,4}|R\d{1,2}A?)[ .-]?(?:2?RS[HRJ]?\d?|2?RZ|ZZ[A-Z]?|2?Z[RZ]?|DDU?|VV|LL[UB]|EE)\b/gi, '$1').replace(/\b(6\d{2,4}|R\d{1,2}A?)[ .\/-]?C[2-5]\b/gi, '$1').replace(/\bo[ -]rings?\b/gi, 'oring');
/** The rows that a text means, the best first: every word of it has to be there. "608", "nema 23", "fan 120", "22 bearing", "-112" */
export function findShapes(data, text, group = '') {
  const want = plainText(asStamped(text)).split(' ').filter(Boolean), ring = /^\s*-\d{2,3}\s*$/.test(text), rows = rowsOf(data).filter((r) => (!group || r.g === group) && (!ring || r.t === 'oring'));          // (-128 is how a ring is called)
  if (!want.length) return rows;
  // (the inside of a metric ring that is typed, "o-ring 90 x 3", is what it is put with)
  const inside = (r) => { if (r.t !== 'orm' || !want.includes('oring')) return r; const all1 = want.flatMap((w) => w.split('x')).map((w) => Number(w.replace(',', '.'))).filter((n) => n > 5 && n < 2000 && n !== r.s.cord); return all1.length === 1 ? { ...r, s: { ...r.s, inner: all1[0] } } : r; };
  const names = new Map(data.GROUPS), hit = [];
  for (const r of rows) {
    const name = plainText(r.n).split(' '), more = plainText(`${r.id} ${r.q || ''} ${names.get(r.g)} ${rowSays(r)}`).split(' ');
    let rank = 0;
    for (const w of want) {
      const digits = /^\d/.test(w), in1 = (l) => (l.includes(w) ? 0 : l.some((q) => q.startsWith(w)) ? 2 : !digits && w.length > 2 && l.some((q) => q.includes(w)) ? 3 : 9), a = in1(name), b = in1(more);
      // (a metric ring can have any inside: "o-ring 90 x 3" is the cord of 3)
      if (r.t === 'orm' && want.includes('oring') && /^(x|\d+([.,]\d+)?(x\d+([.,]\d+)?)?)$/.test(w)) { rank += w.split('x').some((q) => Number(q.replace(',', '.')) === r.s.cord) ? 0 : 1; continue; }
      if (Math.min(a, b) > 3) { rank = Infinity; break; }
      rank += Math.min(a, b + 1.5);
    }
    if (rank < Infinity) hit.push([rank, r]);
  }
  return hit.map((q, i) => [...q, i]).sort((a, b) => a[0] - b[0] || a[2] - b[2]).map(([, r]) => inside(r));
}
/** O-rings whose groove goes round an opening of this size (inches) with metal left between, the closest first; one or two of each cord. side: where the pressure is */
export function ringsRound(data, hole, side = 'in') {
  const out = [], wall = 0.06;
  for (const q of data.RINGS) {
    const { s } = ringRow(data, q), wide = (s.wide[0] + s.wide[1]) / 2, inside = side === 'out' ? s.id + s.idUp / 2 : s.od - s.odLess / 2 - 2 * wide;
    if (inside >= hole + 2 * wall && !(side === 'in' && s.small)) out.push([inside, q]);
  }
  const by = new Map();
  return out.sort((a, b) => a[0] - b[0]).filter(([, q]) => { const n = by.get(q[3]) || 0; by.set(q[3], n + 1); return n < 3; }).map(([, q]) => ringRow(data, q));
}

// ------------------------------------------------------------------ the script
/** The lines of a ready-made shape for buildScript(): it: as look() gives it -> {sizes, where, body, drilled, around, turned: which helpers they need}. Its sizes stand under its
 *  name in one line, each as the standard has it (22 / 25.4), so that a person can read what it is. thick: how the script calls what is behind the side it is on */
export function linesOf(it, said = new Set(), thick = 'thickness') {
  const { made: m, base: b, v } = it, where = [], body = [], names = new Map(), out = { sizes: [`${b} = dict(${m.sizes.map(([name, text]) => `${name}=${text}`).join(', ')})      # ${it.s.row.n}: ${rowSays(it.s.row)}`], where, body, drilled: false, around: false, turned: false };
  for (const o of m.ops) {
    const q = it.items.find((c) => c.op === o), from = q.expr ? (/ [-+] /.test(q.expr) ? `(${q.expr})` : q.expr) : '', to = !o.deep ? thick : q.expr ? `(${q.expr} + ${o.deep.t})` : o.deep.t;
    let list = '';
    if (o.places) {
      list = names.get(o.places);
      if (!list) { list = o.corner ? `${b}_corners` : `${b}_at`; names.set(o.places, list); where.push(`${list} = around(${b}_x, ${b}_y, ${v.angle ? `${b}_angle` : 0}, ${o.places})`); out.around = true; if (o.corner) out.turned = true; }
    }
    const spots = list || `[(${b}_x, ${b}_y)]`, down = from ? `[(x, y, -${from}) for x, y in ${spots}]` : spots;
    if (o.thread) { body.push(`part -= tapped_hole("${o.thread}", at=${down}${o.deep ? `, depth=${o.deep.t}` : ''})`); continue; }
    const half = (t) => (/ [-+] /.test(t) ? `(${t}) / 2` : `${t} / 2`), spin = o.angle ? `Rot(0, 0, ${b}_angle) * ` : '';
    const flat = { round: () => `Circle(${half(o.d.t)})`, ring: () => (o.inside ? `Circle(${o.inside.t} / 2 + ${o.wide.t}) - Circle(${o.inside.t} / 2)` : `Circle(${half(o.d.t)}) - Circle(${half(o.d.t)} - ${o.wide.t})`), hex: () => `${spin}RegularPolygon(${o.wide.t} / 2, 6, major_radius=False)`, slot: () => `${spin}SlotOverall(${o.long.t}, ${o.wide.t})` }[o.k]();
    body.push(list ? `part -= [Pos(x, y) * extrude(${flat}, -${to}) for x, y in ${list}]` : `part -= Pos(${b}_x, ${b}_y) * extrude(${flat}, -${to})`);
  }
  for (const g of m.grooves) { const q = it.items[0], z = `${q.expr ? `${q.expr} + ` : ''}${g.top.t}`; body.push(`part -= circlip_groove(${g.bore.t}, ${g.dia.t}, ${g.wide.t}, at=(${b}_x, ${b}_y, -(${z})))`); }
  // (all of one size are meant by one line)
  for (const [what, d, within, [lo, hi]] of m.holds) { const key = [what, d.v, lo, hi].map((c) => (typeof c === 'number' ? c.toFixed(5) : c)).join(' '); if (!said.has(key)) { said.add(key); body.push(`hold_size("${what}", ${d.t}, ${within})`); } }
  return out;
}
/** what else is another one after an answer: a bearing with seals is wider, so its seat is deeper, and so it is with a groove over it */
export function answered(form, s, key) {
  const q = s.row.s, c = s.clip === 'yes' && q.clip;
  if (!(key === 'clip' && q.clip) && !(key === 'seal' && q.sealed)) return {};
  return { depth: newMade(form, { ...s.row, s: { ...q, wide: +((s.seal === 'sealed' ? q.sealed : q.wide) + (c ? c[2] + c[3] / 2 + c[4] : 0)).toFixed(3) } }, { T: 1e6, mid: [0, 0] }).depth };
}
