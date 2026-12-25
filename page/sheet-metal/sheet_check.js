// sheet_check.js - what a flat sheet part (layFlat() in sheet_flat.js) should be looked at for before it goes to the laser and the brake, each with the usual
// rule, and the sizes to measure when it is bent. The rules are common shop practice: warnings, never a reason to refuse. No page here.
import { inSheet } from './sheet_flat.js';

const rad = Math.PI / 180, dot = (a, b) => a[0] * b[0] + a[1] * b[1], sub = (a, b) => [a[0] - b[0], a[1] - b[1]], add = (a, b, s) => [a[0] + s * b[0], a[1] + s * b[1]], unit = (v) => { const n = Math.hypot(...v) || 1; return [v[0] / n, v[1] / n]; };
/** a length as the shop reads it, in the part's own unit */
export const said = (v, units) => String(+v.toFixed(units === 'mm' ? 2 : 3));
const list = (a) => a.join(', ').replace(/, ([^,]*)$/, ' and $1'), many = (a, word) => `${word}${a.length > 1 ? 's' : ''} ${list(a)}`;

/** how far a flat reaches from a bend that it hangs on: its longest way. f: that bend's fold in it */
function reach(flat, f) {
  // (a round end reaches further than the points where it begins and ends)
  const pts = flat.edges.flatMap((e) => { if (!e.a) return [add(e.c, f.out, -e.r)]; if (!e.c) return [e.a, e.b]; const v = sub(e.a, e.c), w = Math.atan2(v[1] * f.out[0] - v[0] * f.out[1], -dot(v, f.out)), turn = 2 * Math.PI, on = ((e.w > 0 ? w : -w) % turn + turn) % turn; return [e.a, e.b, ...(on < Math.abs(e.w) ? [add(e.c, f.out, -Math.hypot(...v))] : [])]; });
  return Math.max(0, ...pts.map((p) => -dot(sub(p, f.at), f.out)));
}
/** what a bend adds to a flange on the outside: up to the sharp corner, or as far as the bend itself reaches */
const corner = (b, t) => (b.angle > 90.01 ? b.r + t : (b.r + t) * Math.tan(b.angle * rad / 2));
/** the bends that each flat hangs on: [[{b: the bend, f: its fold}]] */
function hangs(sheet, flat) {
  const out = sheet.flats.map(() => []);
  for (const b of flat.bends) for (const p of b.parts) for (const f of p.folds) if (!out[f.flat].some((q) => q.b === b)) out[f.flat].push({ b, f });
  return out;
}

/** The sizes to measure on the bent part: [{what, size, angle: true for degrees}]. box: [x, y, z] of the whole part as it was drawn */
export function sizesToMeasure(sheet, flat, box = null) {
  const { t } = flat, out = [];
  if (!flat.bends.length) return [];
  const per = hangs(sheet, flat);
  per.forEach((on, i) => {
    if (on.length === 1) out.push({ what: `Flange beyond bend ${on[0].b.n}, outside`, size: reach(sheet.flats[i], on[0].f) + corner(on[0].b, t), n: on[0].b.n });
    for (let a = 0; a < on.length; a++) for (let c = a + 1; c < on.length; c++) {
      const [p, q] = [on[a], on[c]];
      if (dot(p.f.out, q.f.out) > -0.9999) continue;
      out.push({ what: `From bend ${Math.min(p.b.n, q.b.n)} to bend ${Math.max(p.b.n, q.b.n)}, outside`, size: Math.abs(dot(sub(p.f.at, q.f.at), p.f.out)) + corner(p.b, t) + corner(q.b, t), n: Math.min(p.b.n, q.b.n) });
    }
  });
  out.sort((a, b) => a.n - b.n);
  return [...out.map(({ n, ...q }) => q), ...(box ? [{ what: 'Bent, over all', sizes: [...box].sort((a, b) => b - a) }] : [])];
}

/** The checks: [text]. */
export function checks(sheet, flat, material = '') {
  const { t, units, loops, bends } = flat, len = (v) => `${said(v, units)} ${units === 'mm' ? 'mm' : 'in'}`, out = [], eps = 1e-3 * t;
  const [, ...holes] = loops;
  // ---- small holes
  const small = holes.map((l) => (l.round ? 2 * l.round.r : l.pieces.length > 1 ? Math.min(l.box[2] - l.box[0], l.box[3] - l.box[1]) : 0)).filter((d) => d > 0 && d < t - eps).sort((a, b) => a - b);
  if (small.length) out.push(`${small.length === 1 ? 'A hole is' : `${small.length} holes are`} smaller than the sheet is thick, the smallest ${len(small[0])}. Usual: a hole at least as wide as the thickness, ${len(t)}. A smaller one may have to be drilled`);
  // ---- holes beside a bend
  const near = new Map();
  for (const l of holes) for (const b of bends) for (const p of b.parts) {
    const Z = unit(sub(p.from[1], p.from[0])), S = unit(sub(p.to[0], p.from[0])), W = Math.hypot(...sub(p.to[0], p.from[0])), H = Math.hypot(...sub(p.from[1], p.from[0]));
    let least = Infinity, sides = 0;
    for (const q of l.pts) {
      const v = sub(q, p.from[0]), s = dot(v, S), z = dot(v, Z);
      if (z < -t || z > H + t) continue;
      const d = s < 0 ? -s : s - W;
      sides |= d <= 0 ? 4 : s < 0 ? 1 : 2;
      least = Math.min(least, d);
    }
    if (sides !== 1 && sides !== 2) continue;         // (an opening right through a bend is one on purpose)
    if (least < 2 * t - eps && !(near.get(b) <= least)) near.set(b, least);
  }
  if (near.size) { const [d] = [...near.values()].sort((a, b) => a - b); out.push(`A hole is close to ${many([...near.keys()].map((b) => b.n).sort((a, b) => a - b), 'bend')}: ${len(d)} from where the bend begins. It can be pulled out of round. Usual: at least twice the thickness, ${len(2 * t)}`); }
  // ---- short flanges, and bends close together
  const per = hangs(sheet, flat), short = [], close = [];
  per.forEach((on, i) => {
    for (const { b, f } of on) if (on.length === 1) { const h = reach(sheet.flats[i], f) + corner(b, t); if (h < 4 * t + b.r - eps) short.push([b, h]); }
    for (let a = 0; a < on.length; a++) for (let c = a + 1; c < on.length; c++) if (dot(on[a].f.out, on[c].f.out) < -0.9999) { const w = Math.abs(dot(sub(on[a].f.at, on[c].f.at), on[a].f.out)) + corner(on[a].b, t) + corner(on[c].b, t); if (w < 4 * t + Math.max(on[a].b.r, on[c].b.r) - eps) close.push([[on[a].b.n, on[c].b.n].sort((x, y) => x - y), w]); }
  });
  for (const [b, h] of short) out.push(`The flange at bend ${b.n} is short: ${len(h)} outside. Usual: at least four times the thickness and the radius, ${len(4 * t + b.r)}. A shorter one slips into the die`);
  for (const [[a, b], w] of close) out.push(`Bends ${a} and ${b} are close together: ${len(w)} outside. Usual: at least four times the thickness and the radius. Ask the bending shop whether its tools get in there`);
  // ---- the end of a bend beside sheet that stays flat, or beside another bend at a corner
  const torn = [], corners = [], relief = 'Usual: a cut as wide as the thickness that reaches past the bend by the thickness';
  const inBend = (q, b) => bends.find((c) => c !== b && c.parts.some((p) => { const u = sub(p.from[1], p.from[0]), w = sub(p.to[0], p.from[0]), v = sub(q, p.from[0]), z = dot(v, u) / dot(u, u), x = dot(v, w) / dot(w, w); return z > 0 && z < 1 && x > 0 && x < 1; }));
  for (const b of bends) for (const p of b.parts) for (const e of [0, 1]) {
    const Z = unit(sub(p.from[e], p.from[1 - e])), S = unit(sub(p.to[0], p.from[0]));
    for (const [q, way] of [[p.from[e], -1], [p.to[e], 1]]) {
      const at = add(add(q, Z, 0.25 * t), S, way * 0.5 * t);
      if (!inSheet(loops, at)) continue;
      const other = inBend(at, b);
      if (other) { const two = [b.n, other.n].sort((x, y) => x - y).join(' and '); if (!corners.includes(two)) corners.push(two); } else if (!torn.includes(b.n)) torn.push(b.n);
    }
  }
  if (corners.length) out.push(`Bends ${corners.join(', ')} meet at a corner without a relief cut: the sheet bulges or tears there. Usual: a round or square opening at the corner, a little wider than the bends`);
  if (torn.length) out.push(`${many(torn, 'Bend')} end${torn.length > 1 ? '' : 's'} beside sheet that stays flat, without a relief cut: it can tear there. ${relief}`);
  // ---- tight radius
  const least = ['', 'steel', 'brass'].includes(material) ? 0.5 : 1, tight = bends.filter((b) => b.r < least * t - eps);
  if (tight.length) out.push(`${many(tight.map((b) => b.n), 'Bend')} ha${tight.length > 1 ? 've' : 's'} a tight radius: ${len(Math.min(...tight.map((b) => b.r)))} inside. Usual: ${least === 1 ? 'the thickness or more' : 'at least half the thickness'}, else some sheets crack`);
  // ---- a number that no sheet bends by: mostly a deduction that is counted another way
  const odd = bends.filter((b) => b.k < 0.2 || b.k > 0.55);
  if (odd.length) out.push(`${many(odd.map((b) => b.n), 'Bend')} would have a K-factor of ${[...new Set(odd.map((b) => b.k.toFixed(2)))].join(', ')}. Usual: 0.3 to 0.5. Check the number of the bending shop. A deduction counts here from the sharp corner outside, also over 90\u00b0`);
  const wide = bends.filter((b) => b.r > 10 * t);
  if (wide.length) out.push(`${many(wide.map((b) => b.n), 'Bend')} ha${wide.length > 1 ? 've' : 's'} a wide radius: ${len(Math.max(...wide.map((b) => b.r)))} inside. That is rolled, or bent in many small steps: ask first`);
  return out;
}
/** what is done to the sheet after it is cut: [text]. holes: the part's threads and reamed holes, as mill.py has them */
export function afterCutting(flat, holes = []) {
  const { units, sunk, t } = flat, len = (v) => said(v, units), out = new Map(), one = (text) => out.set(text, (out.get(text) || 0) + 1);
  for (const q of holes) one(q.thread ? `Tap ${q.thread}, hole ${len(q.drill)}` : `Ream to ${String(+q.dia.toFixed(4))}: the DXF has the hole at this size, have it cut smaller`);
  for (const q of sunk) {
    const text = `${q.angle ? `Countersink ${+q.angle.toFixed(0)}\u00b0 to ${len(2 * q.wide)}` : `Counterbore ${len(2 * q.wide)}${q.deep > 0 && q.deep < t ? `, ${len(q.deep)} deep` : ''}`}, hole ${len(2 * q.r)}, from ${q.front ? 'this side' : 'the other side'}`;
    one(text);
  }
  return [...out].map(([text, n]) => (n > 1 ? `${n} \u00d7 ${text}` : text));
}
