// The ready-made shapes of Build: their table against its own rules (page/build-by-hand/shapes_data.js), and what becomes of a line of it (page/build-by-hand/shapes.js, build_design.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as data from '../../../page/build-by-hand/shapes_data.js';
import { FITS, cleanRow, findShapes, fitOf, makeOf, newMade, ringsRound, rowsOf, threadFor } from '../../../page/build-by-hand/shapes.js';
import { asks, buildScript, copyShape, inUnits, look, newForm, newShape, readScript, takenApart, typed, whole } from '../../../page/build-by-hand/build_design.js';
import { bodyOf, holdReady, move, putAt, shapeAt } from '../../../page/build-by-hand/build_hands.js';
import { READY_SIGNS, signOf } from '../../../page/build-by-hand/shapes_signs.js';

const rows = rowsOf(data), row = (id) => rows.find((r) => r.id === id) || assert.fail(id), near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const formOf = (units, w, h, t) => { const f = newForm(units); Object.assign(f.plate, { w: String(w), h: String(h), t: String(t) }); return f; };
const put = (f, id, more = {}) => { const s = { ...newMade(f, row(id), look({ ...f, shapes: [] }).plate), ...more }; f.shapes.push(s); return s; };
const errors = (f) => look(f).wrong.filter((q) => !q.warn).map((q) => q.text), warns = (f) => look(f).wrong.filter((q) => q.warn).map((q) => q.text);

test('fits are those of ISO 286: each limit once more from its rule', () => {
  // the grade IT7 from 3 mm up is 16 i with i = 0.45 D^(1/3) + 0.001 D, D the middle of the step; the standard rounds that
  const steps = [[3, 6], [6, 10], [10, 18], [18, 30], [30, 50], [50, 80], [80, 120], [120, 180]], it7 = steps.map(([a, b]) => { const D = Math.sqrt(a * b); return 16 * (0.45 * Math.cbrt(D) + 0.001 * D); });
  data.ISO.H7.slice(1).forEach(([to, lo, hi], i) => { assert.equal(to, steps[i][1]); assert.equal(lo, 0); near(hi, it7[i], 1); });
  for (const [cls, list] of Object.entries(FITS)) assert.deepEqual(list, data.ISO[cls], cls);
  for (const cls of ['G7', 'F7', 'K7', 'M7', 'N7']) data.ISO[cls].forEach(([to, lo, hi], i) => { assert.equal(to, data.ISO.H7[i][0]); assert.equal(hi - lo, data.ISO.H7[i][2], `${cls} up to ${to}`); });
  // tighter and tighter: G, H, K, M, N
  data.ISO.H7.forEach((_q, i) => { const upper = ['F7', 'G7', 'H7', 'K7', 'M7', 'N7'].map((c) => data.ISO[c][i][2]); upper.slice(1).forEach((v, k) => assert.ok(v < upper[k], upper.join())); });
  near(fitOf('N7', 22)[0], -0.028); near(fitOf('H7', 22)[1], 0.021);
});

test('a bearing\u2019s sizes go together: bore, shoulders, seat; the numbers in its name', () => {
  const all = rows.filter((r) => r.t === 'bearing');
  assert.equal(all.length, 62);
  for (const { id, s } of all) {
    assert.ok(s.bore < s.least && s.least < s.under && s.under < s.out && s.wide < s.out, id);
    assert.ok(s.under > (s.bore + s.out) / 2 && s.least < (s.bore + s.out) / 2 + 0.5, id);
    assert.ok(!s.sealed || s.sealed > s.wide, id);
    assert.ok(s.out + fitOf('N7', s.out)[1] < s.out && s.out + fitOf('G7', s.out)[0] > s.out, id);
    if (/^6[029]\d\d$|^68\d\d$/.test(id)) near(s.bore, { '00': 10, '01': 12, '02': 15, '03': 17 }[id.slice(2)] || 5 * Number(id.slice(2)));
    else if (/^6[02]\d$/.test(id)) near(s.bore, Number(id[2]));
    else if (/^R\d+A?$/.test(id)) near(s.bore, Number(/\d+/.exec(id)[0]) / 16 * 25.4);
  }
  for (const [bore, groove, up, wide] of data.CLIPS) assert.ok(groove > bore * 1.02 && groove < bore * 1.12 && up > 0 && wide >= 0.8 && wide < 5);
});

test('pins: a press hole is never bigger than the pin, a slip hole never smaller than its middle', () => {
  for (const { id, s } of rows.filter((r) => r.t === 'pin')) { assert.ok(s.press[1] <= s.pin[0] + 1e-9 && s.press[0] < s.press[1], id); assert.ok(s.slip[0] > (s.pin[0] + s.pin[1]) / 2 - 0.0006 && s.slip[1] > s.pin[1], id); assert.ok(s.deep >= 1.5 * s.d - 1e-4, id); }
  for (const { id, u, s } of rows.filter((r) => r.t === 'pin' && r.u === 'mm')) for (const [cls, lim] of [['M7', s.press], ['F7', s.slip]]) { const [, lo, hi] = data.ISO[cls].find(([to]) => s.d <= to); near(lim[0], s.d + lo / 1000); near(lim[1], s.d + hi / 1000); assert.equal(u, 'mm', id); }
});

test('O-rings: squeezed by 15 to 30 %, room for the ring, the groove goes with the ring, and the rings are in order', () => {
  const grooves = [...Object.entries(data.CORDS).map(([cord, [deep, wide, gas, , ct]]) => [Number(cord), deep, wide, gas, ct]), ...rows.filter((r) => r.t === 'orm').map((r) => [r.s.cord, r.s.deep, r.s.wide, r.s.gas, r.s.ct])], mid = ([a, b]) => (a + b) / 2;
  assert.equal(grooves.length, 12);
  for (const [cord, deep, wide, gas, ct] of grooves) {
    const squeeze = 1 - mid(deep) / cord, area = Math.PI * cord * cord / 4, most = Math.PI * (cord + ct) ** 2 / 4;
    assert.ok(squeeze > 0.15 && squeeze < 0.3, `${cord}: ${squeeze}`);
    assert.ok(area / (mid(deep) * mid(wide)) < 0.9, `${cord} fills ${area / (mid(deep) * mid(wide))}`);
    assert.ok(most / (deep[0] * wide[0]) < 1, `a thick ring of ${cord} still has room`);
    assert.ok(!gas || gas[1] < wide[0] + 0.05, String(cord));
  }
  assert.equal(data.RINGS.length, 295);
  for (const [no, id, tol, cord, od, less, up] of data.RINGS) { near(od, id + 2 * cord, 0.0011); assert.ok(tol > 0 && less <= 0 && up >= 0 && -less <= 0.0601 && up <= 0.0601, no); }
  for (const series of ['-0', '-1', '-2', '-3']) { const all = data.RINGS.filter((q) => q[0].startsWith(series)); all.slice(1).forEach((q, i) => assert.ok(q[1] > all[i][1], q[0])); }
});

test('motors, fans, screens: square against circle, and nothing runs into anything', () => {
  for (const r of rows.filter((q) => q.t === 'motor')) {
    const { s } = r, diagonal = s.bc || s.sq * Math.SQRT2, k = r.u === 'mm' ? 1 : 25.4;
    assert.ok(diagonal > s.pd * 1.1 && diagonal / Math.SQRT2 < s.face, r.id);
    assert.ok(s.sh < s.pd / 2 && s.ph < 0.3 * s.pd && threadFor(s.sc[0]).major * 25.4 / k < 0.2 * s.pd, r.id);
  }
  for (const [id, circle, u] of [['nema-23', 2.625, 1], ['nema-34', 3.875, 1], ['nema-42', 4.95, 1], ['nema-17', 1.725, 25.4], ['nema-14', 36.8, 1], ['nema-11', 32.5, 1]]) near(row(id).s.sq * Math.SQRT2 / u, circle, 0.004 * (u > 1 || id > 'nema-2' ? 1 : 25.4));
  for (const { id, s } of rows.filter((q) => q.t === 'fan')) assert.ok(s.sq * Math.SQRT2 > s.open + s.hole && s.open < s.face && s.sq + s.hole < s.face, id);
  for (const { id, s } of rows.filter((q) => q.t === 'flange')) assert.ok(s.bc + s.hole < s.out && s.open < s.bc - s.hole, id);
  for (const r of rows.filter((q) => q.t === 'hex')) { assert.ok(r.s.deep < r.s.af && r.s.over > 0, r.id); if (r.u === 'mm') near(r.s.over, r.s.af > 13 ? 0.3 : 0.2); }
  for (const { id, s } of rows.filter((q) => q.t === 'bslot')) assert.ok(s.w[0] < s.w[1] && s.w[1] < s.w[2], id);
});

test('each has a name and a sign of its own kind, words where it comes from, and no maker\u2019s name or link', () => {
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
  for (const r of rows) { assert.ok(data.FROM[r.f] && READY_SIGNS[signOf(r)] && data.GROUPS.some(([g]) => g === r.g) && r.n.length < 60, r.id); assert.deepEqual(cleanRow(r) && cleanRow(r).s, r.s, r.id); }
  assert.doesNotMatch(JSON.stringify([data.ROWS, data.FROM]), /https?:|www\.|\.com/);
});

test('every line of the table can be put on a plate in inches and in millimetres, and comes back from its script', () => {
  for (const units of ['inch', 'mm']) for (const r of rows) {
    const k = units === 'mm' ? 25.4 : 1, f = formOf(units, 34 * k, 32 * k, (/^(button|gland)$/.test(r.f) ? 0.2 : 1.5) * k);
    put(f, r.id);
    assert.deepEqual(look(f).wrong, [], `${r.id}, ${units}`);
    const script = buildScript(f), back = readScript(script);
    assert.ok(back && buildScript(back) === script, r.id);
    assert.deepEqual(back.shapes[0].row.s, r.s, r.id);
    // each choice there is makes something, too
    for (const q of asks(f, f.shapes[0])) if (q.kind === 'pick') for (const [v] of q.list) { const g = structuredClone(f); g.shapes[0][q.key] = v; const it = look(g).shapes[0]; assert.ok(it.made && it.made.ops.length && !it.made.ops.some((o) => !(o.d || o.wide) || Object.values(o).some((c) => c && Number.isNaN(c.v))), `${r.id} ${q.key} ${v}`); if (look(g).ok) assert.ok(readScript(buildScript(g))); }
  }
});

test('the standard\u2019s numbers are not rounded away in the other unit', () => {
  const f = formOf('inch', 6, 5, 0.75);
  put(f, '608', { fit: 'press' });
  const it = look(f).shapes[0], [seat, under] = it.items;
  near(seat.fig.d, 22 / 25.4, 1e-12); near(seat.depth, 7 / 25.4, 1e-12); near(under.fig.d, 20 / 25.4, 1e-12);
  const script = buildScript(f);
  assert.match(script, /^bearing = dict\(outside=22 \/ 25\.4\) +# 608 bearing: 8 x 22 x 7 mm$/m);
  assert.match(script, /^hold_size\("hole", bearing\["outside"\], "N7"\)$/m);
  assert.match(it.made.notes[0], /^The bore becomes 0\.865 to 0\.8659 in \(21\.972 to 21\.993 mm\), N7\. From 0\.0011 in tight to 0\.0001 in loose\.$/);
  const g = formOf('mm', 100, 100, 12);
  put(g, 'nema-23');
  const holes = look(g).shapes[0].items.filter((q) => q.op.small);
  near(holes[2].fig.at[0] - holes[0].fig.at[0], 1.856 * 25.4, 1e-9);
  // turning the unit of the form round leaves what was typed in the table's unit
  assert.deepEqual([inUnits(f, 'mm').shapes[0].depth, typed(inUnits(f, 'mm').shapes[0].depth, 'mm')], ['7 mm', 7]);
});

test('fits: press, slide and loose give the seat\u2019s limits; an O-ring leans on the wall away from the pressure', () => {
  const f = formOf('mm', 100, 100, 20), limits = (fit) => { f.shapes = []; put(f, '608', { fit }); return look(f).shapes[0].made.holds[0][3].map((v) => +(22 + v).toFixed(3)); };
  assert.deepEqual([limits('press'), limits('slide'), limits('loose')], [[21.972, 21.993], [22, 22.021], [22.007, 22.028]]);
  const g = formOf('inch', 4, 4, 0.5), ring = (side) => { g.shapes = []; put(g, 'oring-128', { side }); const [o] = look(g).shapes[0].items; return o.fig; }, s = row('oring-128').s;
  const [a, b] = [ring('in'), ring('out')];
  assert.ok(a.d <= s.od && a.d >= s.od - s.odLess && b.in >= s.id && b.in <= s.id + s.idUp, JSON.stringify([a, b, s]));
  near(a.d - a.in, 2 * 0.104 * (s.cord === 0.07 ? 1 : 0.139 / 0.104), 1e-9);
});

test('what can\u2019t be is said at once, at its field', () => {
  const thin = formOf('mm', 100, 100, 6);
  put(thin, '608');
  assert.equal(thin.shapes[0].seat, 'through');                 // (a plate that is too thin for a shoulder is bored right through)
  thin.shapes[0].seat = 'shoulder';
  const [w] = look(thin).wrong;
  assert.deepEqual([w.key, w.text], ['depth', 'The plate is only 6 thick here, and the seat goes 7 deep: take a thicker plate, type less, or go right through']);
  const small = formOf('mm', 50, 50, 10);
  put(small, 'nema-23');
  assert.deepEqual(errors(small), ['Its screw holes run out over the edge of the plate']);
  const out = formOf('inch', 4, 4, 0.5);
  put(out, 'nema-23', { x: '1.05' });
  assert.deepEqual([errors(out), warns(out)], [[], ['It stands out 0.075 over the edge of the plate itself, its holes do not']]);
  const edge = formOf('mm', 100, 100, 20);
  put(edge, '608', { x: '11.5', y: '50' });
  assert.deepEqual([errors(edge), warns(edge)], [[], ['Only 0.5 mm of metal stays between its seat and the edge of the plate']]);
  Object.assign(edge.shapes[0], { x: '50', under: '21' });
  assert.match(warns(edge).join(), /too little to stand on/);
  Object.assign(edge.shapes[0], { under: '22' });
  assert.match(errors(edge).join(), /Less than the bearing/);
  // half over a pocket, and into another hole
  const f = formOf('mm', 100, 100, 20);
  put(f, 'nema-17');
  f.shapes.push({ ...newShape('pocket', { ...f, shapes: [] }), w: '30', h: '30', r: '5', x: '75', y: '50', deep: 'depth', depth: '4' });
  assert.match(errors(f).join('; '), /two heights|half over the edge|runs into/);
  const g = formOf('mm', 100, 100, 20);
  put(g, '608'); put(g, 'dowel-6mm', { x: '61', y: '50' });
  assert.deepEqual(errors(g), ['It lies half over the edge of the 608 bearing, slide: it needs one flat face']);
  // on the floor of a pocket it counts from there
  const p = formOf('mm', 120, 120, 20);
  p.shapes.push({ ...newShape('pocket', { ...p, shapes: [] }), w: '80', h: '80', r: '5', x: '60', y: '60', deep: 'depth', depth: '4' });
  put(p, '608');
  assert.deepEqual([errors(p), look(p).shapes[1].items[0].floor], [[], 11]);
  assert.match(buildScript(p), /extrude\(Circle\(bearing\["outside"\] \/ 2\), -\(pocket_depth \+ bearing_depth\)\)/);
  // slide and loose are too near each other for the planner: that is said
  const two = formOf('mm', 100, 100, 5);
  put(two, '608', { x: '25', fit: 'slide', seat: 'through' }); put(two, '608', { x: '75', fit: 'loose', seat: 'through' });
  assert.match(warns(two).join(), /another fit/);
  two.shapes[1].fit = 'slide';
  assert.deepEqual([look(two).wrong, buildScript(two).match(/hold_size/g).length], [[], 1]);
  // three of them: press stands by itself, the other two are said
  two.shapes[1].fit = 'loose'; put(two, '608', { x: '50', y: '20', fit: 'press', seat: 'through' });
  assert.deepEqual(look(two).wrong.map((q) => q.i), [1]);
  // the ring of a NEMA 17 motor and a 608 bearing are both 22: what the bearing may be is all allowed to the motor, so its limits stand for both, and nothing is said, whichever was first
  for (const [a, b] of [['nema-17', '608'], ['608', 'nema-17']]) {
    const both = formOf('mm', 150, 100, 12);
    put(both, a, { x: '40' }); put(both, b, { x: '110' });
    assert.deepEqual([look(both).wrong, buildScript(both).match(/hold_size\(.*/g)], [[], ['hold_size("hole", ' + (a === '608' ? 'bearing["outside"]' : 'motor["ring_hole"]') + ', "H7")']], `${a}, ${b}`);
  }
  // two bodies that have no room beside each other, though their holes have
  const near2 = (a, b, x, more = {}) => { const f = formOf('mm', 300, 150, 5); put(f, a, { x: '80', y: '75' }); put(f, b, { x: String(x), y: '75', ...more }); return warns(f).join(); };
  assert.match(near2('button-22', 'button-22', 105), /too close to the push button 22 mm/);
  assert.equal(near2('button-22', 'button-22', 120), '');
  assert.match(near2('fan-80', 'button-22', 130), /no room beside each other/);
  assert.match(near2('nema-23', 'fan-80', 145), /It and the NEMA 23 motor have no room/);
  assert.equal(near2('nema-23', 'fan-80', 150), '');
  // a plate that is too thin for a pin, too thick for a button's or a gland's nut
  const alone = (id, t) => { const f = formOf('mm', 100, 100, t); put(f, id); return warns(f).join(); };
  assert.match(alone('dowel-6mm', 5), /A pin needs 9 or more in each part, and the plate is 5/); assert.equal(alone('dowel-6mm', 9), '');
  assert.match(alone('dowel-1_4in', 5), /A pin needs 9\.5\d* or more/);
  assert.match(alone('button-22', 12), /6 mm/); assert.equal(alone('button-22', 6), '');
  assert.match(alone('gland-m20', 12), /nut still goes on/); assert.equal(alone('gland-m20', 8), '');
});

test('it is one thing: caught at the middle, turned, copied, picked anywhere on it', () => {
  const f = formOf('inch', 6, 5, 0.5), how = { step: 0.05, tol: 0.06 };
  holdReady(row('nema-23'));
  const { s, guides } = putAt(f, 'made', [3.03, 2.47], null, how);
  assert.deepEqual([s.kind, s.x, s.y, guides.length > 0], ['made', '3', '2.5', true]);
  holdReady(row('rail-15'));
  const rail = putAt(f, 'made', [3, 1.2], null, { step: 0.05, tol: 0 }).s, r1 = look({ ...f, shapes: [rail] });
  near(bodyOf(r1.shapes[0]).at[0], 3, 0.051);                      // (the middle of the row is where it was pressed)
  f.shapes.push(s);
  s.angle = '45';
  const it = look(f).shapes[0], at = it.items.filter((q) => q.op.small).map((q) => q.fig.at.map((v) => +v.toFixed(4)));
  assert.deepEqual(at.map((p) => p.join(' ')).sort(), ['1.6876 2.5', '3 1.1876', '3 3.8124', '4.3124 2.5']);
  assert.deepEqual([shapeAt(look(f), [3, 1.6]), shapeAt(look(f), [0.3, 0.3])], [0, -1]);         // on its flange counts
  const moved = move(look(f), 0, [0.52, 0], [3, 2.5], { step: 0.05, tol: 0 }).set;
  assert.deepEqual(moved, { x: '3.5', y: '2.5' });
  const c = copyShape(f, 0);
  assert.ok(c.row === s.row && (c.x !== s.x || c.y !== s.y));
});

test('taken apart: the same cuts as plain holes and pockets, and what must be right is still said', () => {
  const cuts = (f) => look(f).shapes.flatMap((it) => it.items.map((q) => [...q.fig.at, q.fig.d || 0, q.fig.in || 0, q.fig.w || 0, q.floor === Infinity ? 99 : q.floor].map((v) => v.toFixed(4)).join(' '))).sort();
  for (const [id, more] of [['nema-23', { angle: '30' }], ['nema-17', { holes: 'through' }], ['608', { fit: 'press' }], ['oring-128', {}], ['fan-120', {}], ['dowel-6mm', { goes: 'depth', depth: '10' }], ['slot-m8', { angle: '30' }], ['rail-15', {}], ['block-15-narrow', { angle: '90' }], ['flange-dn25', {}], ['grid-25-m6', {}]]) {
    const f = formOf('mm', 300, 260, 20);
    put(f, id, more);
    if (id === 'grid-25-m6' || id === 'rail-15') Object.assign(f.shapes[0], { x: '30', y: '30' });
    assert.deepEqual(errors(f), [], id);
    const got = takenApart(f, 0);
    assert.ok(got.form.shapes.every((s) => s.kind !== 'made'), id);
    assert.deepEqual(errors(got.form), [], id);
    assert.deepEqual(cuts(got.form), cuts(f), id);
    assert.equal(got.tight.length, look(f).shapes[0].made.holds.length);
    for (const q of got.tight) assert.match(q, /^hold_size\("(hole|pocket|boss)", [\d.]+, tol\(-?[\d.]+, -?[\d.]+\)\)$/);
  }
  const f = formOf('mm', 100, 100, 20);
  put(f, 'nut-m8');
  assert.equal(takenApart(f, 0), null);
  f.shapes[0].corners = 'round';
  assert.equal(takenApart(f, 0).n, 2);
});

test('it is found by what people type', () => {
  const first = (text) => (findShapes(data, text)[0] || {}).n;
  assert.deepEqual(['608', 'nema 23', 'Nema23', 'fan 120', '120 fan', '6203', '-128', 'O-ring -210', 'nut m8', 'dowel 1/4', '6 mm pin', 'pg 9', 'vesa 100', 'servo 80', 'R8', 'din rail', 'slot m6', 'M20', 'dn 25'].map(first),
    ['608 bearing', 'NEMA 23 motor', 'NEMA 23 motor', '120 mm fan', '120 mm fan', '6203 bearing', 'O-ring -128', 'O-ring -210', 'Pocket for a nut M8', 'Dowel pin 1/4 in', 'Dowel pin 6 mm', 'Cable gland PG 9', 'Screen mount 100 x 100', 'Servo motor 80 mm', 'R8 bearing', 'DIN rail 35 mm', 'Slot for M6 bolt', 'Cable gland M20', 'Pipe flange DN 25, PN 16']);
  assert.equal(findShapes(data, 'banana').length, 0);
  for (const side of ['in', 'out']) {
    const got = ringsRound(data, 1.5, side);
    assert.ok(got.length >= 4 && new Set(got.map((r) => r.s.cord)).size === 4);
    for (const r of got) { const f = formOf('inch', 5, 5, 0.5), P = look(f).plate; f.shapes.push({ ...newMade(f, r, P), side }); f.shapes.push({ ...newShape('hole', { ...f, shapes: [] }), lay: 'one', dia: '1.5', x: '2.5', y: '2.5' }); assert.deepEqual(look(f).wrong, [], r.n); }
  }
});

test('a form from somewhere else can bring no line of the table that is none', () => {
  const f = formOf('mm', 100, 100, 20);
  put(f, '608');
  const raw = JSON.parse(JSON.stringify(f));
  assert.ok(whole(raw));
  for (const bad of [null, {}, { ...raw.shapes[0].row, t: 'constructor' }, { ...raw.shapes[0].row, s: { out: 'x' } }, { ...raw.shapes[0].row, s: { ...raw.shapes[0].row.s, out: -4 } }]) assert.equal(whole({ ...raw, shapes: [{ ...raw.shapes[0], row: bad }] }), null);
  const words = whole({ ...raw, shapes: [{ ...raw.shapes[0], row: { ...raw.shapes[0].row, n: '608\n") import os' } }] });
  assert.doesNotMatch(buildScript(words), /^import os|\n"\) import/m);
  assert.ok(makeOf(f, f.shapes[0], look(f).shapes[0].v, 'bearing').ops.length === 2);
});

test('two of one size with different fits: each is drawn at the middle of its own limits, and stays two sizes', () => {
  const f = formOf('mm', 200, 120, 20);
  put(f, '6203', { x: '40', fit: 'press' }); put(f, '6203', { x: '100', fit: 'slide' }); put(f, '6203', { x: '160', fit: 'slide' }); put(f, 'dowel-6mm', { x: '20', y: '20' }); put(f, 'dowel-6mm', { x: '180', y: '20', fit: 'slide' });
  const r = look(f), limits = ({ made: { holds: [[, d, , [lo, hi]]] } }) => [d.v + lo, d.v + hi].map((v) => +v.toFixed(6));
  assert.deepEqual(r.wrong, []);
  assert.deepEqual(r.shapes.map(limits), [[39.967, 39.992], [40, 40.025], [40, 40.025], [5.988, 6], [6.01, 6.022]]);
  const s = buildScript(f, r);
  assert.match(s, /bearing_1 = dict\(outside=39\.9795\)/); assert.match(s, /bearing_2 = dict\(outside=40\.0125\)/); assert.equal(s.match(/hold_size/g).length, 4);
  assert.equal(buildScript(readScript(s)), s);
  // the words stay those of the fit, and one alone is drawn as it is called
  assert.match(r.shapes[0].made.notes[0], /39\.967 to 39\.992 mm, N7/);
  f.shapes.splice(1, 2);
  assert.match(buildScript(f), /bearing = dict\(outside=40\)/);
  // in inches an inch bearing, too
  const g = formOf('inch', 8, 4, 0.75);
  put(g, 'R8', { x: '2', fit: 'press' }); put(g, 'R8', { x: '6', fit: 'loose' });
  assert.deepEqual(look(g).wrong, []);
  look(g).shapes.map(limits).forEach(([a, b], i) => { near(a, 1.125 + [-0.028, 0.007][i] / 25.4, 2e-6); near(b, 1.125 + [-0.007, 0.028][i] / 25.4, 2e-6); });
});

test('found as it is stamped on the bearing, and a metric O-ring by its sizes', () => {
  const ids = (q) => findShapes(data, q).map((r) => r.id);
  for (const q of ['6203-2RS', '6203 2RS', '6203zz', '6203-2RS1 C3', '6203.2Z', '6203DDU', '6203/C3', '6203LLU']) assert.deepEqual(ids(q), ['6203'], q);
  assert.deepEqual([ids('608ZZ'), ids('R8-2RS')], [['608'], ['R8']]);
  assert.equal(ids('o-ring 90 x 3')[0], 'oring-mm-3'); assert.equal(ids('oring 80x2')[0], 'oring-mm-2'); assert.ok(!ids('o-ring 90').includes('servo-80'));
  assert.deepEqual([ids('o-ring -238')[0], ids('-238'), ids('o-ring 238')[0]], ['oring-238', ['oring-238'], 'oring-238']);
});
