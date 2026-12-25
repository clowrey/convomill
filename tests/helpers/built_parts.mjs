// built_parts.mjs - random parts as somebody would put them together on the page (page/build-by-hand/build_design.js), for test_build.py:
//   node built_parts.mjs HOW_MANY [FIRST SEED [MORE SEEDS]] > parts.json      {name: {form, script, warns, holes: [[x, y, diameter]], threads, reams}}
// The numbers are typed in all manners people type them in: 1.25, 1 1/4, 1-1/4, .5, 0,5, 1/2", 12.5 mm.
import fs from 'node:fs';
import { SCREWS, buildScript, look, newForm, newShape, readScript, screwSizes, whole } from '../../page/build-by-hand/build_design.js';
import { THREADS } from '../../planner/read-program/part_cuts.js';

const [, , many = '20', first = '1', ...others] = process.argv;
function dice(seed) {
  let a = seed * 7919 + 13;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function randomForm(seed) {
  const rnd = dice(seed), one = (list) => list[Math.floor(rnd() * list.length)], maybe = (p) => rnd() < p;
  const mm = maybe(0.4), form = newForm(mm ? 'mm' : 'inch'), step = mm ? one([1, 0.5]) : one([0.125, 0.0625, 0.05]);
  form.from = one(['corner', 'middle']);
  /** a number between these, in inches, written as people do */
  const say = (lo, hi, grid = step) => {
    const v = +(Math.round((lo + rnd() * (hi - lo)) * (mm ? 25.4 : 1) / grid) * grid || grid).toFixed(4), s = Math.sign(v) < 0 ? '-' : '', a = Math.abs(v), whole1 = Math.floor(a), n = Math.round((a - whole1) * 16);
    if (!mm && maybe(0.4) && Math.abs(a * 16 - Math.round(a * 16)) < 1e-9 && n) { let [p, q] = [n, 16]; while (p % 2 === 0) { p /= 2; q /= 2; } return `${s}${whole1 ? whole1 + one([' ', '-']) : ''}${p}/${q}${maybe(0.2) ? '"' : ''}`; }
    const t = String(a);
    return s + (maybe(0.1) ? t.replace('.', ',') : maybe(0.1) ? t.replace(/^0\./, '.') : maybe(0.1) ? `${t}${mm ? ' mm' : ' in'}` : t);
  };
  const round = maybe(0.2);
  Object.assign(form.plate, { form: round ? 'round' : 'rect', w: say(1.5, 9), h: say(1.2, 6), dia: say(1.5, 7), t: say(0.25, 1.25), r: maybe(0.5) ? say(0.1, 0.5) : '' });
  const P = look(form).plate;
  if (!P) return randomForm(seed + 100000);
  const k = mm ? 1 / 25.4 : 1, [L, W, T] = [P.L * k, P.W * k, P.T * k], least = Math.min(L, W);
  const wants = 1 + Math.floor(rnd() * 6);
  for (let n = 0; n < wants; n += 1) {
    const kind = one(['hole', 'hole', 'hole', 'hole', 'pocket', 'pocket', 'slot', 'step', 'pad', 'text']);
    if (kind === 'pad' && form.shapes.filter((q) => q.kind === 'pad').length > 1) continue;
    for (let tries = 0; tries < 60; tries += 1) {
      const s = newShape(kind, form);
      const depth = () => say(0.1, 0.8 * T), place = () => { const at = (lo, hi) => say(lo * k + 0.05, hi * k - 0.05); return { x: at(P.left, P.right), y: at(P.front, P.back) }; };
      Object.assign(s, maybe(0.8) ? place() : {});
      if (kind === 'hole') {
        Object.assign(s, { lay: one(round ? ['one', 'row', 'circle', 'circle', 'grid'] : ['one', 'row', 'grid', 'circle', 'corners', 'corners']), way: one(['x', 'y']), n: String(2 + Math.floor(rnd() * 7)), gap: say(0.4, 1.5), nx: one(['1', '2', '3', '4']), ny: one(['2', '3']), gx: say(0.4, 1.5), gy: say(0.4, 1.5),
          circle: say(0.3 * least, 0.85 * least), first: one(['', '0', '45', '30', '22.5', '-10', '90\u00b0']), ix: say(0.25, 0.3 * L), iy: say(0.25, 0.3 * W), type: one(['drill', 'drill', 'thread', 'thread', 'ream', 'cbore', 'csink']), deep: one(['through', 'through', 'depth']), depth: depth() });
        if (s.lay === 'circle' && maybe(0.6)) Object.assign(s, { x: String(+((P.left + P.right) / 2).toFixed(4)), y: String(+((P.front + P.back) / 2).toFixed(4)) });
        s.dia = maybe(0.25) ? say(0.5, 1.6) : mm ? one(['3', '4.2', '5', '6', '6.8', '8.5', '10', '12']) : one(['0.125', '3/16', '0.201', '0.25', '0.257', '5/16', '0.375', '1/2']);
        s.fit = mm ? one(['4', '5', '6', '8', '10', '12']) : one(['0.2495', '.2505', '0.375', '0.3755', '0.5']);
        s.thread = one(THREADS.filter((t) => !!t.metric === mm && !t.pipe && t.major < 0.52)).name;
        Object.assign(s, screwSizes(one(SCREWS.filter((q) => q.units === form.units).slice(0, 8)).name, form));
      } else if (kind === 'pocket' || kind === 'pad') Object.assign(s, { form: one(['rect', 'rect', 'round']), w: say(0.5, 0.75 * L), h: say(0.5, 0.75 * W), dia: say(0.5, 0.8 * least), r: maybe(0.9) ? say(0.13, 0.4) : '', deep: one(['through', 'depth', 'depth']), depth: depth(), up: say(0.06, 0.6 * T) });
      else if (kind === 'slot') Object.assign(s, { w: say(0.6, 0.8 * L), h: say(0.19, 0.6), angle: one(['', '0', '90', '45', '-30', '17.5']), deep: one(['through', 'depth', 'depth']), depth: depth() });
      else if (kind === 'step') Object.assign(s, { where: one(['front', 'back', 'left', 'right', 'front left', 'front right', 'back left', 'back right']), w: say(0.2, 0.4 * least), h: say(0.2, 0.4 * least), r: maybe(0.7) ? say(0.06, 0.2) : '', deep: one(['through', 'depth', 'depth']), depth: depth() });
      else Object.assign(s, { text: one(['PN 1042', 'REV-B', 'S/N 0017', '\u23003.5 bore', 'Left "A"', '12.5\u00b0']), height: say(0.1, 0.3, mm ? 0.5 : 0.01), angle: one(['', '', '90', '30']), depth: mm ? '0.15' : '0.005' });
      const r = look({ ...form, shapes: [...form.shapes, s] });
      // (the odd shapes that are only warned about, now and then)
      if (r.wrong.some((q) => !q.warn || (/thin points/.test(q.text) && s.deep === 'through')) || (r.wrong.length && !maybe(0.15))) continue;
      form.shapes.push(s);
      break;
    }
  }
  return form;
}
function answer(form) {
  const r = look(form), script = buildScript(form, r), again = readScript(script), holes = r.shapes.filter((q) => q.kind === 'hole');
  if (JSON.stringify(buildScript(again)) !== JSON.stringify(script)) throw new Error(`it does not come back: ${script}`);
  if (!whole(structuredClone(form))) throw new Error('it is not kept');
  return { form, script, warns: r.wrong.map((q) => q.text), plate: r.plate.v, holes: holes.flatMap((q) => q.items.map((i) => [...i.fig.at, q.d])), threads: holes.filter((q) => q.s.type === 'thread').reduce((n, q) => n + q.n, 0), reams: holes.filter((q) => q.s.type === 'ream').reduce((n, q) => n + q.n, 0),
    shapes: r.shapes.map((q) => ({ kind: q.kind, s: q.s, v: q.v, base: q.base, ...(q.kind === 'hole' ? { at: q.items.map((i) => i.fig.at), d: q.d, pitch: (THREADS.find((t) => t.name === q.s.thread) || {}).pitch } : {}) })) };
}
if (process.argv[1] && process.argv[1].endsWith('built_parts.mjs')) {
  const out = {};
  for (const seed of [...Array.from({ length: Number(many) }, (_v, i) => Number(first) + i), ...others.map(Number)]) out[`B${seed}`] = answer(randomForm(seed));
  fs.writeFileSync(1, JSON.stringify(out));
}
