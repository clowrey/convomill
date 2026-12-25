// shape_parts.mjs - plates with ready-made shapes of every group (page/build-by-hand/shapes.js), for test_shapes.py: what is on them, their scripts, and what has to come out by the standard, reckoned
// here from the numbers of the standard itself and not from the page's own table.
//   node shape_parts.mjs > parts.json      {name: {script, round: [{what, at: [x, y] from the plate's left front corner, d: [least, most], inside: [least, most] of a ring, z: how deep, null: through}], both: conversational too}}, inches
import * as D from '../../page/build-by-hand/build_design.js';
import { newMade, rowsOf } from '../../page/build-by-hand/shapes.js';
import * as data from '../../page/build-by-hand/shapes_data.js';

const K = 25.4, um = 1 / 25400, mm = (v) => v / K, TWO = Math.SQRT2;
const near = (v, e = 0.0004) => [v - e, v + e], fit = (d, lo, hi) => [mm(d) + lo * um, mm(d) + hi * um];          // a plain size as it is drawn; a fit in 0.001 mm
const four = ([x, y], half, deg = 0) => [45, 135, 225, 315].map((a) => { const w = (a + deg) * Math.PI / 180; return [x + half * TWO * Math.cos(w), y + half * TWO * Math.sin(w)]; });
const all = (what, places, d, z = null, more = {}) => places.map((at) => ({ what, at, d, z, ...more }));
const CASES = {
  motor: { both: true, units: 'inch', plate: { w: '5', h: '4', t: '0.75' }, shapes: [{ id: 'nema-23', x: '2', y: '2', ring: 'depth', holes: 'through', screw: 'M5', angle: '15' }],
    round: () => [...all('ring', [[2, 2]], [1.501, 1.503], 0.15), ...all('screws', four([2, 2], 1.856 / 2, 15), near(mm(5.5)))] },
  servo: { units: 'mm', plate: { w: '110', h: '110', t: '12' }, shapes: [{ id: 'servo-60', x: '55', y: '55', holes: 'through' }], round: () => [...all('ring', [[mm(55), mm(55)]], fit(50, 0, 25)), ...all('screws', four([mm(55), mm(55)], mm(70) / 2 / TWO), near(mm(5.5)))] },
  bearings: { both: true, units: 'inch', plate: { w: '6', h: '4', t: '0.875' }, shapes: [{ id: '608', x: '1', y: '1', fit: 'press' }, { id: '6202', x: '3', y: '2', fit: 'slide', clip: 'yes', depth: '15.67 mm' }, { id: 'R8', x: '5', y: '1.5', fit: 'loose', seat: 'through' }, { id: 'plain-8x10', x: '1', y: '3' }],
    round: () => [...all('608 press', [[1, 1]], fit(22, -28, -7), mm(7)), ...all('under it', [[1, 1]], near(mm(20))), ...all('6202 slide', [[3, 2]], fit(35, 0, 25), mm(15.67)), ...all('R8 loose', [[5, 1.5]], [1.125 + 7 * um, 1.125 + 28 * um]), ...all('bushing', [[1, 3]], fit(10, 0, 15)), ...all('circlip groove', [[3, 2]], fit(37, 0, 250), mm(4.67), { under: true })] },
  orings: { both: true, units: 'inch', plate: { w: '6', h: '3', t: '0.5' }, shapes: [{ id: 'oring-128', x: '1.5', y: '1.5' }, { id: 'oring-210', x: '4.5', y: '1.5', side: 'out' }],
    // (AS568: -128 is 1.487 inside, -210 0.734, both with a tolerance; the grooves by a face seal chart)
    round: () => [...all('-128', [[1.5, 1.5]], [1.6755, 1.6935], 0.077, { inside: [1.6755 - 2 * 0.142, 1.6935 - 2 * 0.136] }), ...all('-210', [[4.5, 1.5]], [0.734 + 2 * 0.177, 0.7415 + 2 * 0.187], 0.104, { inside: [0.734, 0.7415] })] },
  pins: { units: 'mm', plate: { w: '80', h: '50', t: '16' }, shapes: [{ id: 'dowel-8mm', x: '15', y: '15' }, { id: 'dowel-8mm', x: '65', y: '35', goes: 'depth', depth: '12' }, { id: 'dowel-10mm', x: '40', y: '25', fit: 'slide' }], round: () => [...all('press', [[mm(15), mm(15)]], fit(8, -15, 0)), ...all('press, blind', [[mm(65), mm(35)]], fit(8, -15, 0), mm(12)), ...all('slip', [[mm(40), mm(25)]], fit(10, 13, 28))] },
  // (two of one size, and all that the one may be is allowed to the other: both are cut to the closer one)
  one_size: { both: true, units: 'mm', plate: { w: '110', h: '80', t: '12' }, shapes: [{ id: 'nema-17', x: '30', y: '40' }, { id: '608', x: '80', y: '40', fit: 'slide' }],
    round: () => [...all('ring', [[mm(30), mm(40)]], fit(22, 0, 21)), ...all('608 slide', [[mm(80), mm(40)]], fit(22, 0, 21), mm(7)), ...all('under it', [[mm(80), mm(40)]], near(mm(20)))] },
  // (two of one size, each with a fit of its own: N7 beside H7, M7 beside F7)
  two_fits: { both: true, units: 'mm', plate: { w: '160', h: '100', t: '20' }, shapes: [{ id: '6203', x: '40', y: '50', fit: 'press' }, { id: '6203', x: '110', y: '50', fit: 'slide' }, { id: 'dowel-6mm', x: '12', y: '12' }, { id: 'dowel-6mm', x: '148', y: '12', fit: 'slide' }],
    round: () => [...all('press', [[mm(40), mm(50)]], fit(40, -33, -8), mm(12)), ...all('slide', [[mm(110), mm(50)]], fit(40, 0, 25), mm(12)), ...all('pin, press', [[mm(12), mm(12)]], fit(6, -12, 0)), ...all('pin, slip', [[mm(148), mm(12)]], fit(6, 10, 22))] },
  fan: { units: 'mm', plate: { w: '100', h: '100', t: '5' }, shapes: [{ id: 'fan-80', x: '50', y: '50' }], round: () => [...all('screws', four([mm(50), mm(50)], mm(71.5) / 2), [mm(4.3) - 4e-4, mm(4.5) + 4e-4]), ...all('opening', [[mm(50), mm(50)]], near(mm(76.3)))] },
  screws: { units: 'mm', plate: { w: '90', h: '60', t: '15' }, shapes: [{ id: 'nut-m8', x: '20', y: '30', corners: 'round' }, { id: 'nut-m8', x: '45', y: '30' }, { id: 'rivetnut-m6', x: '70', y: '15' }, { id: 'magnet-10', x: '70', y: '45', goes: 'depth', depth: '3' }], round: () => [...all('round pocket', [[mm(20), mm(30)]], near(mm(13.2 / Math.cos(Math.PI / 6))), mm(6.8)), ...all('bolt', [[mm(20), mm(30)], [mm(45), mm(30)]], near(mm(9))), ...all('rivet nut', [[mm(70), mm(15)]], near(mm(9))), ...all('magnet', [[mm(70), mm(45)]], near(mm(10.2)), mm(3))] },
  rails: { units: 'mm', plate: { w: '220', h: '80', t: '12' }, shapes: [{ id: 'rail-15', x: '20', y: '15', n: '4', holes: 'through' }, { id: 'block-20-narrow', x: '60', y: '50' }, { id: 'tslot-40', x: '130', y: '55', n: '2' }], round: () => [...all('rail', [0, 1, 2, 3].map((i) => [mm(20 + 60 * i), mm(15)]), near(mm(4.5))), ...all('block', [[-18, -16], [18, -16], [18, 16], [-18, 16]].map(([a, b]) => [mm(60 + a), mm(50 + b)]), near(mm(5.5))), ...all('profile', [[mm(130), mm(55)], [mm(170), mm(55)]], near(mm(9)))] },
  openings: { units: 'mm', plate: { w: '200', h: '130', t: '8' }, shapes: [{ id: 'flange-dn25', x: '65', y: '65' }, { id: 'button-22', x: '150', y: '30' }, { id: 'gland-m20', x: '150', y: '95' }], round: () => [...all('bolts', four([mm(65), mm(65)], mm(85) / 2 / TWO), near(mm(14))), ...all('bore', [[mm(65), mm(65)]], near(mm(25))), ...all('button', [[mm(150), mm(30)]], [mm(22.3), mm(22.7)]), ...all('gland', [[mm(150), mm(95)]], [mm(20.2) - 4e-4, mm(20.3)])] },
  fittings: { units: 'mm', plate: { w: '200', h: '60', t: '8' }, shapes: [{ id: 'handle-120', x: '80', y: '30' }, { id: 'hinge-60', x: '165', y: '30', holes: 'through' }], round: () => [...all('handle', [[mm(20), mm(30)], [mm(140), mm(30)]], near(mm(6.6))), ...all('hinge', four([mm(165), mm(30)], mm(18)), near(mm(9)))] },
};
const out = {};
for (const [name, c] of Object.entries(CASES)) {
  const f = D.newForm(c.units);
  Object.assign(f.plate, c.plate);
  for (const { id, ...more } of c.shapes) f.shapes.push({ ...newMade(f, rowsOf(data).find((r) => r.id === id), D.look({ ...f, shapes: [] }).plate), ...more });
  const r = D.look(f), stops = r.wrong.filter((q) => !q.warn);
  if (stops.length) throw new Error(`${name}: ${stops.map((q) => q.text).join('; ')}`);
  out[name] = { script: D.buildScript(f, r), round: c.round(), both: !!c.both, mm: c.units === 'mm' };
}
process.stdout.write(JSON.stringify(out));
