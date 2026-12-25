// sheet_dxf.js - flat sheet parts as a DXF for the laser: at true size, each outline and opening one closed line with its arcs as arcs, on a layer of its own; bend
// lines and engraving on two more. Several parts or copies on one sheet: laid by part_nest.js. The old plain kind of DXF (R12), which every program reads. No page here.
import { LAYERS } from './sheet_flat.js';
import { layOut } from '../../planner/several-parts/part_nest.js';

const n = (v) => { const s = (Math.abs(v) < 5e-9 ? 0 : v).toFixed(8).replace(/0+$/, ''); return s.endsWith('.') ? `${s}0` : s; };
/** a comment line: nothing in it that a reader could trip over */
const word = (s) => String(s).normalize('NFKD').replace(/[^\x20-\x7e]/g, '').slice(0, 120);

function shape(out, layer, pieces, closed, put) {
  out.push('0', 'POLYLINE', '8', layer, '66', '1', '10', '0.0', '20', '0.0', '30', '0.0', '70', closed ? '1' : '0');
  const at = (p, bulge) => { const [x, y] = put(p); out.push('0', 'VERTEX', '8', layer, '10', n(x), '20', n(y), '30', '0.0'); if (bulge) out.push('42', n(bulge)); };
  // (an arc of more than half a circle goes in two: some readers take the short way round)
  const all = pieces.flatMap((s) => (s.c && Math.abs(s.w) > Math.PI + 1e-6 ? [{ ...s, b: s.m, w: s.w / 2 }, { ...s, a: s.m, w: s.w / 2 }] : [s]));
  for (const s of all) at(s.a, s.c ? Math.tan(s.w / 4) : 0);
  if (!closed) at(all.at(-1).b, 0);
  out.push('0', 'SEQEND', '8', layer);
}

/** places: [{flat: layFlat()'s, turn: 0 | 90, x, y}]; units: 'inch' | 'mm'; only: nothing but what is cut, as some shops want it -> the file's text. notes: comments */
export function dxfOf(places, { units, notes = [], only = false } = {}) {
  const body = [], box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { flat, turn = 0, x = 0, y = 0 } of places) {
    const put = ([a, b]) => (turn === 90 ? [x - b, y + a] : [x + a, y + b]);
    for (const p of [[0, 0], flat.size].map(put)) { box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]); box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]); }
    // the openings first, the outline last: many machines cut in this order
    for (const l of [...flat.loops.slice(1), flat.loops[0]]) {
      if (l.round) { const [a, b] = put(l.round.c); body.push('0', 'CIRCLE', '8', LAYERS.cut, '10', n(a), '20', n(b), '30', '0.0', '40', n(l.round.r)); } else shape(body, LAYERS.cut, l.pieces, true, put);
    }
    if (only) continue;
    for (const b of flat.bends) for (const [p, q] of b.lines) { const [a, c] = [put(p), put(q)]; body.push('0', 'LINE', '8', LAYERS.bend, '10', n(a[0]), '20', n(a[1]), '30', '0.0', '11', n(c[0]), '21', n(c[1]), '31', '0.0'); }
    for (const line of flat.marks) if (line.length > 1) shape(body, LAYERS.mark, line.slice(1).map((p, i) => ({ a: line[i], b: p })), false, put);
  }
  const mm = units === 'mm', layer = (name, colour) => ['0', 'LAYER', '2', name, '70', '0', '62', String(colour), '6', 'CONTINUOUS'];
  return [...[`Units: ${mm ? 'millimetres' : 'inches'}, true size, no kerf taken off`, `Layers: ${LAYERS.cut} cut through, ${LAYERS.bend} bend lines (do not cut), ${LAYERS.mark} engrave`, ...notes].flatMap((t) => ['999', word(t)]),
    '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$INSUNITS', '70', mm ? '4' : '1', '9', '$MEASUREMENT', '70', mm ? '1' : '0', '9', '$EXTMIN', '10', n(box[0]), '20', n(box[1]), '30', '0.0', '9', '$EXTMAX', '10', n(box[2]), '20', n(box[3]), '30', '0.0', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LTYPE', '70', '1', '0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0', '0', 'ENDTAB',
    '0', 'TABLE', '2', 'LAYER', '70', '3', ...layer(LAYERS.cut, 7), ...layer(LAYERS.bend, 5), ...layer(LAYERS.mark, 3), '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES', ...body, '0', 'ENDSEC', '0', 'EOF', ''].join('\n');
}

/** the same flat in another unit */
export function inUnits(flat, units) {
  if (flat.units === units) return flat;
  const k = units === 'mm' ? 25.4 : 1 / 25.4, p = (q) => [q[0] * k, q[1] * k], piece = (s) => (s.c ? { a: p(s.a), b: p(s.b), m: p(s.m), c: p(s.c), r: s.r * k, w: s.w } : { a: p(s.a), b: p(s.b) });
  return { ...flat, units, t: flat.t * k, size: p(flat.size), area: flat.area * k * k, marks: flat.marks.map((l) => l.map(p)), bends: flat.bends.map((b) => ({ ...b, r: b.r * k, length: b.length * k, lines: b.lines.map((l) => l.map(p)) })),
    loops: flat.loops.map((l) => ({ ...l, pieces: l.pieces.map(piece), round: l.round && { c: p(l.round.c), r: l.round.r * k }, pts: l.pts.map(p), box: l.box.map((v) => v * k), area: l.area * k * k })) };
}

export const MOST = 100, usualGap = (t, units) => Math.max(t, units === 'mm' ? 1.5 : 0.06), usualRim = (units) => (units === 'mm' ? 6 : 0.25);
/**
 * Parts on sheets. items: [{flat, count}], all in one unit; o: {units, gap: between two parts, rim: from a part to the sheet's edge, sheet: [w, h] or null: as big as it takes}
 * -> {sheets: [{size, places: [{i, flat, turn, x, y}]}], left: [{i, n}]: those that go on no sheet of this size, share: how much of the sheets is used}
 */
export function nestFlats(items, o) {
  const k = o.units === 'mm' ? 1 / 25.4 : 1, sheets = [], want = items.map((q) => q.count);
  let left = [];
  if (want.reduce((a, b) => a + b, 0) > MOST) throw new Error(`No more than ${MOST} parts at a time`);
  const gap = o.gap * k, rim = Math.max(o.rim * k, gap / 2), out = [0, 0, 0, 0].map(() => gap / 2 - 0.05);          // (layOut() adds half a rib of 0.1 in on each side)
  const nice = (v) => (o.units === 'mm' ? Math.ceil(v * 25.4 - 1e-6) / 25.4 : Math.ceil(v * 8 - 1e-6) / 8), plate = o.sheet ? o.sheet.map((v) => v * k) : null;
  while (want.some((v) => v > 0)) {
    const live = items.map((q, i) => ({ w: q.flat.size[0] * k, h: q.flat.size[1] * k, count: want[i], out })), on = (r) => r.places.reduce((s, q) => s + live[q.i].w * live[q.i].h, 0);
    // part_nest.js finds a place for all kinds together; many of one kind lie better in plain rows. What takes more parts wins, then the smaller sheet
    const ways = [layOut(live, { gap, edge: rim, plate, rim: 0, least: 0, fine: (v) => v, nice }), ...inRows(live, { gap, rim, plate, nice })];
    const r = ways.reduce((p, q) => (on(q) > on(p) + 1e-9 || (on(q) > on(p) - 1e-9 && q.size[0] * q.size[1] < p.size[0] * p.size[1] - 1e-9) ? q : p));
    if (!r.places.length) { left = want.map((v, i) => ({ i, n: v })).filter((q) => q.n); break; }
    sheets.push({ size: r.size.map((v) => v / k), places: r.places.map((q) => ({ i: q.i, flat: items[q.i].flat, turn: q.turn, x: q.x / k, y: q.y / k })) });
    for (const q of r.places) want[q.i] -= 1;
  }
  const all = sheets.reduce((s, q) => s + q.size[0] * q.size[1], 0);
  return { sheets, left, share: all ? sheets.reduce((s, q) => s + q.places.reduce((a, p) => a + p.flat.area, 0), 0) / all : 0 };
}
/** the parts in rows, the highest first, each kind the way it is or turned: every such way, as layOut() gives one */
function inRows(live, { gap, rim, plate, nice }) {
  const kinds = live.flatMap((q, i) => (q.count ? [i] : [])), out = [];
  for (let mask = 0; mask < (kinds.length > 5 ? 2 : 2 ** kinds.length); mask++) {
    const all = kinds.flatMap((i, n) => { const { w, h, count } = live[i], turn = (kinds.length > 5 ? mask : (mask >> n) & 1) === 1; return Array.from({ length: count }, () => (turn ? { i, turn: 90, w: h, h: w } : { i, turn: 0, w, h })); }).sort((a, b) => b.h - a.h || a.i - b.i);
    const most = Math.max(...all.map((q) => q.w)), widths = plate ? [plate[0]] : Array.from({ length: Math.min(all.length, 12) }, (_v, n) => 2 * rim + all.slice(0, n + 1).reduce((s, q) => s + q.w, 0) + n * gap).filter((v) => v >= most + 2 * rim - 1e-9);
    for (const X of widths) {
      const places = [], end = plate ? plate[1] - rim : Infinity;
      let x = rim, y = rim, row = 0, wide = 0;
      for (const q of all) {
        if (row && x + q.w > X - rim + 1e-7) { y += row + gap; x = rim; row = 0; }
        if (x + q.w > X - rim + 1e-7 || y + q.h > end + 1e-7) continue;
        places.push({ i: q.i, turn: q.turn, x: q.turn ? x + q.w : x, y });
        row = Math.max(row, q.h);
        x += q.w + gap;
        wide = Math.max(wide, x - gap);
      }
      // (a long strip is awkward to handle: it counts for more than it is)
      const size = plate || [nice(wide + rim), nice(y + row + rim)];
      if (places.length && (plate || (places.length === all.length && Math.max(...size) < 4 * Math.min(...size)))) out.push({ size, places });
    }
  }
  return out;
}
