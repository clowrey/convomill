// gear_time.js - about how long a gear, a ring, a rack, a clock wheel or a belt pulley takes to cut at the sizes that are typed, before anything is built: a ring of small teeth in steel can take
// half a day, and nobody should learn that afterwards. Most of the time goes to the thin end mill that fits between the teeth, so it is reckoned from that: how much metal is there, what such a
// cutter may take a minute in this material (part_cam.js), and how far it goes along the teeth. Pure functions: no DOM (test_gear_time.mjs, which holds it against programs that were made).
import { MATERIALS, speedsOf } from '../../planner/part_cam.js';
import { scriptSizes, resizeScript } from './part_sizes.js';

const IN = 25.4, INCH = [12.7, 9.525, 6.35, 4.7625, 3.175, 2.778, 2.381, 1.984, 1.5875, 1.1906, 0.79375], METRIC = [6, 5, 4, 3, 2.5, 2, 1.5, 1, 0.8, 0.5];
/** what a cutter needs to go through (roomy() in gear_teeth.py), and how wide a space is at its bottom, over the module */
const roomy = (d) => d + Math.max(0.03 * d, Math.min(0.27, 0.11 * d)), WIDE = { out: { 14.5: 1.1, 20: 0.93, 25: 0.62 }, in: { 14.5: 1, 20: 0.83, 25: 0.5 } };
/** belts: the pitch, a groove's narrowest width, its depth, mm */
const GROOVE = { 'GT2 2 mm': [2, 1.11, 0.75], 'HTD 3M': [3, 1.82, 1.28], 'HTD 5M': [5, 3.12, 2.16], 'HTD 8M': [8, 5.14, 3.54], T5: [5, 1.9, 1.95], T10: [10, 4.2, 3.4], XL: [5.08, 1.8, 1.65], L: [9.525, 3.9, 2.67] };
const FAR = { spur_gear: 'out', gear_rack: 'out', ring_gear: 'in' };

const module1 = (v) => { const s = String(v.size || ''), n = parseFloat(s.replace('module', '')); return s === 'own' || !v.size ? Number(v.own_module) : /DP/.test(s) ? IN / n : n; };
const millOf = (text) => { const s = String(text || ''); if (!/^\d/.test(s)) return 0; const [a, b] = s.replace('mm', '').split('/').map(Number); return b ? a / b * IN : /mm/.test(s) ? a : a * IN; };

/** what is cut between the teeth: {spaces, area: of one, mm2, edge: how long its walls are, mill: mm, wide: how deep it goes, mm}, or null */
function teethOf(kind, v) {
  const one = v.typed_in === 'mm' ? 1 : IN, asked = millOf(v.cutter);
  if (kind === 'belt_pulley') {
    const g = GROOVE[v.belt], z = Number(v.teeth);
    if (!g || !(z > 0) || v.make === 'a flange') return null;
    return { spaces: z, area: 1.1 * g[1] * g[2], edge: 2.6 * g[2] + g[1], mill: asked || METRIC.find((d) => roomy(d) <= g[1] + 1e-6), wide: Number(v.belt_wide) + 1.5 };
  }
  const m = module1(v), wide = Number(v.width) * one;
  if (kind === 'clock_wheel') { const z = Number(v.make === 'the pinion' ? v.mate : v.teeth); return { spaces: z, area: 4.6 * m * m, edge: 7 * m, mill: asked || METRIC.find((d) => roomy(d) <= 1.4 * m), wide }; }
  const side = FAR[kind], share = WIDE[side][Number(v.pressure)] || 0.6, list = /DP/.test(v.size) ? INCH : METRIC, all = Number(v.make === 'its mate' ? v.mate : v.teeth), z = Number(v.kept) || all;
  return { spaces: z, area: 3.55 * m * m, edge: 5.6 * m, mill: asked || list.find((d) => roomy(d) <= share * m), wide };
}

/** {minutes: about, mill: in mm, times: how many times its width it goes deep} of a script with one of the gear functions, or null. o: {material, maxRpm, spindle} */
export function gearMinutes(script, o = {}) {
  const kind = (/^part = (spur_gear|ring_gear|gear_rack|clock_wheel|belt_pulley)\(/m.exec(String(script || '')) || [])[1], mat = MATERIALS[o.material];
  if (!kind || !mat) return null;
  const v = Object.fromEntries(scriptSizes(script).flatMap((g) => g.rows.flatMap((r) => r.cells.map((c) => [c.id, c.text])))), t = teethOf(kind, v);
  if (!t || !t.mill || !['spaces', 'area', 'mill', 'wide'].every((k) => t[k] > 0 && Number.isFinite(t[k]))) return null;
  const D = t.mill / IN, deep = t.wide / IN, s = speedsOf(mat, 'mill', D, { diameter: D, comment: 'end mill, carbide' }, o.maxRpm || 3750, o.spindle, deep), stands = 0.75 * mat.deep * D * D * s.tooth * s.rpm * s.teeth;
  const metal = t.spaces * t.area * t.wide / IN ** 3, along = t.spaces * t.edge / IN, layers = Math.max(1, Math.ceil(deep / (1.5 * D)));
  // (the thinnest ones do worse than that: they go in more layers)
  const thin = 1 + 0.6 * Math.min(1, Math.max(0, (1.6 - t.mill) / 0.8));
  return { minutes: thin * (C.metal * metal / stands + C.along * along * layers / s.feed) + C.base, mill: t.mill, times: t.wide / t.mill };
}
/** set by the least squares over some programs that were made (test_gear_time.mjs) */
const C = { metal: 0.67, along: 3, base: 5 };

/** The same for a part whose sizes are being changed: values: what is typed, as resizeScript() takes it; now: the minutes of the program that is there. It is known how far the guess was off for that one, and that is taken out (half of it in another material) */
export function guessAt(script, values, o, now = 0) {
  const at = gearMinutes(resizeScript(script, values), { ...o, material: o.next || o.material }), was = now > 0 ? gearMinutes(script, o) : null;
  return at && { ...at, minutes: was ? at.minutes * Math.min(4, Math.max(0.25, now / was.minutes)) ** (o.next && o.next !== o.material ? 0.5 : 1) : at.minutes };
}
/** in words: "About 1 h 20 min to cut at these sizes" */
export function guessWords(g, longTime, mm) {
  if (!g) return '';
  const m = g.minutes, near = m < 20 ? Math.max(5, Math.round(m / 5) * 5) : m < 120 ? Math.round(m / 10) * 10 : Math.round(m / 30) * 30, mill = mm ? `${+g.mill.toFixed(2)} mm` : `${+(g.mill / IN).toFixed(3)} in`;
  return `Roughly ${longTime(near)} to cut at these sizes.${m > 240 ? ` That is long: only an end mill of ${mill} goes between the teeth, and it has to go ${g.times.toFixed(0)} times as deep as it is wide. Bigger teeth, a narrower part or aluminum are much quicker.` : ''}`;
}
