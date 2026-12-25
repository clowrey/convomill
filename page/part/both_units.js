// both_units.js - lengths when somebody chooses mm in place of inch, or the other way round: they stay as long as they are. Whatever was typed comes back as it was typed.
//   inOtherUnit(), shownIn(), createTurning()   for the sizes of a part in Python (part_sizes.js, next_sizes.js), which are kept exactly beside what their fields show
//   turnedText(), turnField()                   for the forms where the text in a field is all there is: building by hand, a drawing's thickness and block, a photo
// Pure functions: no DOM (test_both_units.mjs).

import { typedLength } from '../../planner/read-program/next_steps.js';

/** how much one of each is */
export const UNIT = { mm: 1, inch: 25.4, bar: 1, psi: 0.0689476 }, SAME = [['mm', 'inch'], ['bar', 'psi']];
/** a number in the other unit, as exactly as a script has it: 6 mm are 0.236220472 in, and these are 6 mm again; null: these two are not units of the same thing */
export function inOtherUnit(v, from, to) {
  if (from === to || !SAME.some((q) => q.includes(from) && q.includes(to))) return null;
  const n = v * UNIT[from] / UNIT[to];
  for (let d = 0; d < 7; d += 1) if (Math.abs(+n.toFixed(d) - n) < (to === 'inch' ? 1e-9 : 2e-8)) return +n.toFixed(d);
  return +n.toFixed(9);
}
/** such a number as a field shows it: 0.2362 in, 9.525 mm, and what is a 64th of an inch in full */
export function shownIn(v, unit) {
  if (unit === 'inch' && Math.abs(v * 64 - Math.round(v * 64)) < 1e-7) return String(+v.toFixed(6));
  const digits = unit === 'inch' ? 4 : unit === 'mm' ? 3 : 1, small = Math.abs(v) < 10 ** (2 - digits);
  return String(+v.toFixed(digits + (small ? 1 : 0)));
}
const numberOf = (text) => { const v = typedLength(text), m = v === null && String(text).trim().match(/^([-+]?[\d.]+)\/([\d.]+)$/); return m ? m[1] / m[2] : v; };

/** The numbers of a form whose unit is changed. What somebody typed is kept with the unit it was typed in, and turned over from there and never from the rounded number: so it comes back as it was.
 *  cell: {id, text, exact}; now: what stands in its field */
export function createTurning() {
  const kept = new Map();          // id -> {text, unit, v: as it was typed, shows, now: what stands in the field instead, and how much that is}
  return {
    /** the text for a field when its unit becomes `to`; null: there is no number in it, it stays as it is */
    turn(cell, now, from, to) {
      let k = kept.get(cell.id);
      if (!k || k.shows !== now) { const v = now === cell.text && cell.exact !== undefined ? cell.exact : numberOf(now); if (v === null) { kept.delete(cell.id); return null; } k = { text: now, unit: from, v }; }
      const v = k.unit === to ? k.v : inOtherUnit(k.v, k.unit, to);
      if (v === null) return null;
      kept.set(cell.id, { ...k, now: v, shows: k.unit === to ? k.text : v === k.v ? k.text : shownIn(v, to) });
      return kept.get(cell.id).shows;
    },
    /** how much a field says, exactly; null: it is no number */
    value(cell, text) { const k = kept.get(cell.id), v = k && k.shows === text ? k.now : text === cell.text && cell.exact !== undefined ? cell.exact : typedLength(text); return v === null && text === cell.text ? numberOf(text) : v; },
    clear() { kept.clear(); },
    /** as a text, and back: what is typed waits while another program is open */
    get said() { return kept.size ? JSON.stringify([...kept]) : ''; },
    set said(t) { kept.clear(); try { for (const [id, k] of JSON.parse(t || '[]')) if (k && typeof k.text === 'string' && typeof k.shows === 'string' && UNIT[k.unit] && [k.v, k.now].every(Number.isFinite)) kept.set(String(id), k); } catch { kept.clear(); } },
  };
}

// ------------------------------------------------------------------ where the text is all there is
const NEAR = 5e-5;          // inches: so much a text may be off
/** the shortest number so near to v that it can't be told from it in such a field */
function shortest(v, unit) {
  const near = NEAR * (unit === 'mm' ? 25.4 : 1);
  for (let d = 0; d < 4; d += 1) if (Math.abs(+v.toFixed(d) - v) <= near) return +v.toFixed(d);
  const part = Math.round(v * 64) / 64;
  return unit === 'inch' && Math.abs(part - v) < NEAR ? part : +v.toFixed(4);
}
/** A length as a text in the other unit: the shortest that comes back as what it was, and is less than 0.00005 in off: 6 mm: '0.2362', 1/4 in: '6.35', '0.2362' in: '6' */
export function turnedText(v, from, to) {
  if (from === to) return String(v);
  const n = v * UNIT[from] / UNIT[to], near = NEAR * (to === 'mm' ? 25.4 : 1);
  if (to === 'inch' && Math.abs(n * 64 - Math.round(n * 64)) < 1e-7) return String(+n.toFixed(6));
  // (a 64th of an inch before a number with four places: 0.397 mm is 0.015625 in)
  const some = [0, 1, 2, 3].map((d) => +n.toFixed(d)).concat(to === 'inch' && Math.abs(Math.round(n * 64) / 64 - n) < NEAR ? [Math.round(n * 64) / 64] : [], +n.toFixed(4), +n.toFixed(5));
  for (const r of some) if (Math.abs(r - n) <= near && Math.abs(shortest(r * UNIT[to] / UNIT[from], from) - v) < 1e-9) return String(r + 0);
  return String(+n.toFixed(to === 'mm' ? 4 : 5) + 0);
}
/** The same for a field, with what was typed in it before kept in `was` (a Map): that very text is back when its unit is. It is found by what the field shows and in which unit, and by nothing else: so
 *  it comes back after Undo, too, and the same digits typed in the other unit are a number of their own. read(text, unit): how much it is, or null; say(that, from, to): it in the other unit */
export function turnField(was, name, text, from, to, read = (t) => typedLength(t), say = turnedText) {
  if (from === to || !String(text).trim()) return text;
  const at = (unit, shows) => JSON.stringify([name, unit, shows]), k = was.get(at(from, text)) || { text, unit: from, v: read(text, from) };
  if (k.v === null) return text;
  const shows = k.unit === to ? k.text : say(k.v, k.unit, to);
  was.set(at(to, shows), k);
  return shows;
}
/** what goes with a drawing or a part built by hand beside its shapes: the block that was typed, how high the vise grips, how much is taken off sharp edges. d: what page.js keeps of it */
export function turnBeside(d, from, to) {
  if (from === to) return;
  const was = d.turned ||= new Map(), one = (name, v) => turnField(was, name, String(v), from, to);
  if (d.size) d.size = d.size.map((v, i) => (String(v).trim() ? one(`#size${i}`, v) : v));
  if (d.grip > 0) d.grip = Number(one('#grip', d.grip));
  if (Number(d.broken) > 0) d.broken = one('#broken', d.broken);
}
