// part_sizes.js - the sizes of a part, to change without its code. Two kinds of part have them:
//   its Python (part_script): every line at its top level that gives a name a plain number, "bore = 1.375  # Bearing bore",
//     and the text that is engraved or carved: engrave("PN 1042", ...) or 'text = "PN 1042"' for engrave(text, ...);
//     a choice is a text whose comment says what there is: chain = "40"  # Chain: 25 | 35 | 40; yes or no is True or False: bevel = True  # Bevelled;
//     the comment over a group is its title. "# More: Clamp" is folded away, "# Own hub, for hub = own" (or "= own or bolted") is there only with that choice;
//   the assistant's list of features (part_spec, see part_features.py): the numbers in it, by their names.
// Pure functions: no DOM (test_part_sizes.mjs).
// A group is {title, fold: true or not there, when: {id, is: [texts]} or not there, rows: [{label, cells: [{id, text, name, words: true for a text instead of a number, pick: [texts] for a choice}]}]};
// what somebody typed is a Map id -> text.

import { heldRound } from '../../planner/sides/part_piece.js';
import { UNIT, createTurning, shownIn } from './both_units.js';

const short = (v) => String(+Number(v).toFixed(4));
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ Python
const LINE = /^([A-Za-z]\w*)([ \t]*=[ \t]*)([-+]?(?:\d+\.?\d*|\.\d+)(?:[ \t]*\/[ \t]*\d+(?:\.\d+)?)?)([ \t]*(?:#[ \t]*(.*?))?[ \t]*)$/;
const words = (name) => capital(name.replace(/_+/g, ' ').trim().toLowerCase());
// a name's text and an engraving's own; which names are engraved the script says
const QUOTED = '"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'';
const TEXT = new RegExp(`^([A-Za-z]\\w*)([ \\t]*=[ \\t]*)(${QUOTED})([ \\t]*(?:#[ \\t]*(.*?))?[ \\t]*)$`);
const MARK = new RegExp(`(^|[^\\w#"'])((?:engrave|carve_text|text_pocket)\\([ \\t]*)(${QUOTED})(?=[ \\t]*[,)])`, 'g');
const FLAG = /^([A-Za-z]\w*)([ \t]*=[ \t]*)(True|False)([ \t]*#[ \t]*(\S.*?)[ \t]*)$/;
/** a choice in a line: {id, text, pick, label}, or null */
function choiceIn(line) {
  const f = line.match(FLAG);
  if (f) return { id: f[1], text: f[3] === 'True' ? 'yes' : 'no', pick: ['yes', 'no'], label: f[5], put: (v) => f[1] + f[2] + (v === 'yes' ? 'True' : 'False') + f[4] };
  const t = line.match(TEXT), c = t && (t[5] || '').match(/^([^:|]+):\s*([^|]+(?:\|[^|]+)+)$/);
  if (!c) return null;
  const pick = c[2].split('|').map((q) => q.trim()).filter(Boolean), text = unquoted(t[3]);
  return { id: t[1], text, pick: pick.includes(text) ? pick : [text, ...pick], label: c[1].trim(), put: (v) => t[1] + t[2] + quoted(v) + t[4] };
}
/** what the comment over a group says: {title, fold, when} */
function headOf(says) {
  const w = says.match(/^(.*?),? for ([A-Za-z]\w*) = (.+?)[.:]?$/), rest = w ? w[1] : says, more = rest.match(/^More: *(.+)$/i), title = (more ? more[1] : rest).replace(/[.:]$/, '');
  return title.length > 40 ? { title: '' } : { title, ...(more ? { fold: true } : {}), ...(w ? { when: { id: w[2], is: w[3].split(/ or /).map((q) => q.trim()) } } : {}) };
}
const isMarked = (script, name) => new RegExp(`\\b(?:engrave|carve_text|text_pocket)\\([^\\n]*\\b${name}\\b`).test(script);
// (a new line stays the \n that it is in Python)
const unquoted = (s) => s.slice(1, -1).replace(/\\([^n])/g, '$1');
const quoted = (s) => `"${String(s).replace(/\\(?!n)|"/g, '\\$&').replace(/[\r\n]+/g, ' ')}"`;
/** the engravings with a text of their own in a line of code: visit(the text as it is written) -> what to write instead */
const eachMark = (line, visit) => (/^\s*#/.test(line) ? line : line.replace(MARK, (_all, before, call, text) => before + call + visit(text)));

/** the groups of a script's sizes. A number with more places than somebody types (one that was turned over from the other unit) is shown shorter: then `exact` is all of it */
export function scriptSizes(script) {
  const groups = rowsOf(script), cells = groups.flatMap((g) => g.rows.flatMap((r) => r.cells)), long = cells.filter((c) => !c.words && /\.\d{7,}$/.test(c.text));
  if (long.length) for (const u of cells.filter((c) => c.pick && UNIT[c.text])) for (const id of sizesTypedIn(script, u.id)) { const c = long.find((q) => q.id === id); if (c) Object.assign(c, { exact: Number(c.text), text: shownIn(Number(c.text), u.text) }); }
  for (const c of long) if (c.exact === undefined) Object.assign(c, { exact: Number(c.text), text: String(+Number(c.text).toFixed(5)) });
  return groups;
}
function rowsOf(script) {
  const groups = [];
  if (/^def build_part\(/m.test(String(script || ''))) return groups;       // written from a list of features: its numbers stand in the lines
  const seen = new Set();
  let head = { title: '' };
  let open = null;
  const marks = [];
  for (const line of String(script || '').split('\n')) {
    const pick = choiceIn(line), t = line.match(TEXT), m = pick ? [line, pick.id] : line.match(LINE) || (t && isMarked(script, t[1]) ? t : null);
    eachMark(line, (text) => { marks.push({ id: `engrave ${marks.length}`, text: unquoted(text), name: '', words: true }); return text; });
    if (!m) {
      open = null;
      const c = line.match(/^#\s*(.+?)\s*$/);
      head = c ? headOf(c[1]) : { title: '' };
      continue;
    }
    if (seen.has(m[1])) continue;            // given again further down: the first one is the size
    seen.add(m[1]);
    if (!open) { open = { ...head, title: head.title ? capital(head.title) : '', rows: [] }; groups.push(open); }
    if (pick) { open.rows.push({ label: capital(pick.label), cells: [{ id: pick.id, text: pick.text, name: '', words: true, pick: pick.pick }] }); continue; }
    open.rows.push({ label: capital(m[5] || words(m[1])), cells: [m === t ? { id: m[1], text: unquoted(m[3]), name: '', words: true } : { id: m[1], text: m[3].replace(/\s+/g, ''), name: '' }] });
  }
  if (marks.length) groups.push({ title: 'Engraving', rows: marks.map((c, i) => ({ label: marks.length > 1 ? `Text ${i + 1}` : 'Text', cells: [c] })) });
  return groups;
}

/** The lengths that a choice of mm or inch is for, as a line of the script says: "# typed_in is for: high, long; measured is for: pressure" -> [ids]. Every maker in examples/parts says it so, once.
 *  A part that was kept before they did: all its numbers but those whose words say that they are something else (LIKE) */
export function sizesTypedIn(script, id) {
  const s = String(script || ''), m = s.match(new RegExp(`^#.*?\\b${id} is for: *([\\w ,]+)`, 'm'));
  if (m) return m[1].split(',').map((q) => q.trim()).filter(Boolean);
  return /^#.*?\b\w+ is for: /m.test(s) ? [] : olderLengths(s, id);
}
const LIKE = /how many|so many|^teeth$|^(?:teeth|leaves) of|slots between|degrees|\bangle\b|\bfor$|\bfor,|module|, mm\b|inches|in a (?:leaf|row)|watts|pressure|^rows?$|^amperes/i;
function olderLengths(script, id) {
  const groups = rowsOf(script), all = groups.flatMap((g) => g.rows.map((r) => ({ ...r, title: g.title, c: r.cells[0], g }))), units = all.filter((r) => r.c.pick && r.c.pick.length === 2 && ['mm', 'inch'].every((u) => r.c.pick.includes(u)) && /typed in$/i.test(r.label)), mine = units.find((r) => r.c.id === id);
  if (!mine) return [];
  // (a group with a choice of its own is for that one)
  return all.filter((r) => !r.c.words && (!LIKE.test(r.label) || /^at 0 degrees$/i.test(r.label)) && !/, mm\b|inches|degrees/i.test(r.title) && (units.find((u) => u.g === r.g) || units[0]) === mine).map((r) => r.c.id);
}
/** the script with that choice turned to the other unit, and with it the numbers that are typed in it: the same part */
export function turnScript(script, id, to) {
  const cells = scriptSizes(script).flatMap((g) => g.rows.flatMap((r) => r.cells)), unit = cells.find((c) => c.id === id), t = createTurning(), values = new Map([[id, to]]);
  if (!unit || !unit.pick || !unit.pick.includes(to) || unit.text === to) return script;
  for (const q of sizesTypedIn(script, id)) { const c = cells.find((x) => x.id === q), text = c && t.turn(c, c.text, unit.text, to); if (text) values.set(q, t.value(c, text)); }
  return resizeScript(script, values);
}

/** five places, but all of a number that was turned over from the other unit (inOtherUnit()) */
const written = (v) => String(v === +v.toFixed(9) ? v : +v.toFixed(5));
/** how a maker's Python looked while it still took what is usual by the unit: the steps of its sizes, the key, the screws */
const BY_UNIT = (id) => new RegExp(`\\bstep = typed\\(${id}\\)|^mm = ${id} == "mm"|\\bone == 1\\b`, 'm');
/** A part that was kept with such Python, whose unit is changed: it is still the same part, since its lengths go on into the rest of its Python in the unit it was made in (as_made() in machine_parts.py) */
function keptAsMade(script, values) {
  if (![...values.values()].some((v) => v === 'mm' || v === 'inch')) return script;
  const cells = rowsOf(script).flatMap((g) => g.rows.flatMap((r) => r.cells)), at = (id) => cells.find((c) => c.id === id), lines = script.split('\n');
  for (const unit of cells.filter((c) => c.pick && values.has(c.id) && values.get(c.id) !== c.text && ['mm', 'inch'].every((u) => c.pick.includes(u)))) {
    if (!BY_UNIT(unit.id).test(script) || /\b(?:made_in|key_for|as_made)\(/.test(script)) continue;
    const all = sizesTypedIn(script, unit.id).filter(at), by = all.find((id) => /^(bore|shaft|axle)/.test(id)) || all[0], names = [unit.id, by, ...all.filter((id) => id !== by)].join(', ');
    if (!by) continue;
    let i = Math.max(...[unit.id, ...all].map((id) => lines.findIndex((l) => new RegExp(`^${id}[ \\t]*=`).test(l)))) + 1;
    // (after all the sizes that stand there: they stay one group)
    while (i < lines.length && (choiceIn(lines[i]) || LINE.test(lines[i]) || TEXT.test(lines[i]))) i += 1;
    lines.splice(i, 0, `${names} = as_made("${unit.text}", ${at(by).text}, ${names})          # what is usual stays as it was made`);
  }
  return lines.join('\n');
}
/** the script with other numbers and texts in those lines; values: Map name -> number or text */
export function resizeScript(script, values) {
  const done = new Set();
  let n = 0;
  return keptAsMade(String(script), values).split('\n').map((line0) => {
    const line = eachMark(line0, (text) => { const id = `engrave ${n++}`; return values.has(id) ? quoted(values.get(id)) : text; });
    const pick = choiceIn(line), t = line.match(TEXT), m = pick ? [line, pick.id] : line.match(LINE) || (t && isMarked(script, t[1]) ? t : null);
    if (!m || done.has(m[1]) || !values.has(m[1])) return line;
    done.add(m[1]);
    if (pick) return pick.put(values.get(m[1]));
    return m[1] + m[2] + (m === t ? quoted(values.get(m[1])) : written(values.get(m[1]))) + m[4];
  }).join('\n');
}

// ------------------------------------------------------------------ the list of features
const KIND = { hole: 'Hole', bolt_circle: 'Bolt circle', pocket: 'Pocket', slot: 'Slot', ring: 'Groove', step: 'Step', outside: 'Pad', face: 'Face the top', engrave: 'Engraving' };
const ONE = [['dia', 'Diameter'], ['circle_dia', 'Circle, diameter'], ['count', 'How many'], ['start_angle', 'First hole at, degrees'], ['outer', 'Outside diameter'], ['inner', 'Inside diameter'],
  ['size', 'Size'], ['r', 'Corner radius'], ['width', 'Width'], ['height', 'Height of the letters'], ['depth', 'Depth'], ['angle', 'Turned, degrees']];
const UNDER = { cbore: [['dia', 'Counterbore, diameter'], ['depth', 'Counterbore, depth']], csink: [['dia', 'Countersink, diameter'], ['angle', 'Countersink, degrees']] };
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(isNum);
const same = (a, b) => Math.abs(a - b) < 1e-4;

/** four holes as far from the edges as one another: {x, y}, else null */
function corners(at, stock) {
  if (!Array.isArray(at) || at.length !== 4 || !at.every(isPoint)) return null;
  const x = Math.min(...at.map((p) => p[0])), y = Math.min(...at.map((p) => p[1]));
  const want = [[x, y], [stock.x - x, y], [stock.x - x, stock.y - y], [x, stock.y - y]];
  return want.every((w) => at.some((p) => same(p[0], w[0]) && same(p[1], w[1]))) ? { x, y } : null;
}

export function specSizes(spec) {
  const st = spec && spec.stock;
  if (!st || !['x', 'y', 'z'].every((a) => isNum(st[a])) || !Array.isArray(spec.features)) return [];
  const cell = (id, v, name = '') => ({ id, text: isNum(v) ? short(v) : String(v), name });
  const groups = [{ title: '', rows: [{ label: 'Block', cells: ['x', 'y', 'z'].map((a) => cell(`stock.${a}`, st[a], a.toUpperCase())) }] }];
  spec.features.forEach((f, i) => {
    const rows = [];
    const id = (k) => `${i}.${k}`;
    if (f.type === 'engrave') rows.push({ label: 'Text', cells: [{ ...cell(id('text'), f.text), words: true }] });
    for (const [k, label] of ONE) {
      const v = f[k];
      if (k === 'size' && isPoint(v)) rows.push({ label, cells: [cell(id('size.0'), v[0], 'X'), cell(id('size.1'), v[1], 'Y')] });
      else if (isNum(v) || (k === 'depth' && v === 'through')) rows.push({ label, cells: [cell(id(k), v)] });
    }
    for (const [part, list] of Object.entries(UNDER)) if (f[part] && typeof f[part] === 'object') for (const [k, label] of list) if (isNum(f[part][k])) rows.push({ label, cells: [cell(id(`${part}.${k}`), f[part][k])] });
    const point = (k, label, p) => rows.push({ label, cells: [cell(id(`${k}.0`), p[0], 'X'), cell(id(`${k}.1`), p[1], 'Y')] });
    const inset = corners(f.at, st);
    if (inset) rows.push({ label: 'From the edges', cells: [cell(id('inset.0'), inset.x, 'X'), cell(id('inset.1'), inset.y, 'Y')] });
    else if (Array.isArray(f.at)) f.at.forEach((p, n) => { if (isPoint(p)) point(`at.${n}`, f.at.length > 1 ? `${f.type === 'engrave' ? 'Text' : 'Hole'} ${n + 1} at` : 'At', p); });
    if (isPoint(f.center)) point('center', 'Middle at', f.center);
    if (isPoint(f.from)) point('from', 'From', f.from);
    if (isPoint(f.to)) point('to', 'To', f.to);
    if (!rows.length) return;
    const n = Array.isArray(f.at) ? f.at.length : 1;
    groups.push({ title: f.type === 'hole' && n > 1 ? `${n} holes` : KIND[f.type] || capital(String(f.type || 'feature').replace(/_/g, ' ')), rows });
  });
  return groups.length > 1 ? groups : [];
}

/** The features with other numbers or texts. When the block changes, what is in its middle stays there, and what is nearer its
 *  right or back edge keeps its distance to that edge. values: Map id -> number, 'through' or a text */
export function resizeSpec(spec, values) {
  const out = structuredClone(spec);
  const was = spec.stock;
  const inset = new Map();
  for (const [i, f] of spec.features.entries()) { const c = corners(f.at, was); if (c) inset.set(i, [c.x, c.y]); }
  for (const [id, v] of values) if (id.startsWith('stock.')) out.stock[id.slice(6)] = v;
  const by = [out.stock.x - was.x, out.stock.y - was.y];
  const size = [was.x, was.y];
  const shift = (p, a) => (same(p, size[a] / 2) ? by[a] / 2 : p > size[a] / 2 ? by[a] : 0);
  for (const [i, f] of out.features.entries()) {
    if (Array.isArray(f.at) && !inset.has(i)) f.at = f.at.map((p) => (isPoint(p) ? p.map((v, a) => v + shift(v, a)) : p));
    if (isPoint(f.center)) f.center = f.center.map((v, a) => v + shift(v, a));
    if (isPoint(f.from) && isPoint(f.to)) {
      const d = [0, 1].map((a) => shift((f.from[a] + f.to[a]) / 2, a));      // a slot moves as one
      f.from = f.from.map((v, a) => v + d[a]);
      f.to = f.to.map((v, a) => v + d[a]);
    }
  }
  for (const [id, v] of values) {
    if (id.startsWith('stock.')) continue;
    const [i, ...path] = id.split('.');
    if (path[0] === 'inset') { inset.get(Number(i))[Number(path[1])] = v; continue; }
    let at = out.features[Number(i)];
    for (const k of path.slice(0, -1)) at = at[k];
    at[path.at(-1)] = v;
  }
  const { x: X, y: Y } = out.stock;
  for (const [i, [x, y]] of inset) out.features[i].at = [[x, y], [X - x, y], [X - x, Y - y], [x, Y - y]];
  const tidy = (q) => (isNum(q) ? +q.toFixed(5) : Array.isArray(q) ? q.map(tidy) : q && typeof q === 'object' ? Object.fromEntries(Object.entries(q).map(([k, v]) => [k, tidy(v)])) : q);
  return tidy(out);
}

/** {script, setup}: the script with a setup that has this face up, and that setup's name; setups: those the part was made with;
 *  called: what the new one is called when that is free. (The script may have some more: those of the sides made since) */
export function withSetup(script, setups, face, called = 'back') {
  const there = setups.find((s) => s.face === face), said = (name) => script.includes(`setup("${name}"`);
  if (there) return { script, setup: there.name };
  const own = script.match(new RegExp(`^setup\\("([^"\\n]+)", "${face.replace('+', '\\+')}", origin="corner"\\)$`, 'm'));
  if (own) return { script, setup: own[1] };
  // without a setup() of its own a script has mill.py's: with another one it must be said
  if (!/^[ \t]*setup[ \t]*\(/m.test(script)) script = `${script.trimEnd()}\nsetup("${setups[0].name}", "${setups[0].face}", origin="${setups[0].origin}")\n`;
  const name = [called, 'other side', 'turned over'].find((n) => !setups.some((s) => s.name === n) && !said(n)) || `side ${setups.length + 1}`;
  return { script: `${script.trimEnd()}\nsetup("${name}", "${face}", origin="corner")\n`, setup: name };
}

/** the script of a part's soft jaws for the side with this face up; height: the part's, in the script's units (mm: are they mm); corner: where the program
 *  of that side has the part's left front corner, [x, y] in those units: the jaws are cut at the same zero. null: there is no part in it that jaws
 *  could be made for. (soft_jaws() in mill.py) */
export function withJaws(script, face, height, mm, corner = [0, 0]) {
  if (!/^part[ \t]*[-+&]?=/m.test(script) || /\bsoft_jaws[ \t]*\(/.test(script)) return null;
  const [low, high, step] = mm ? [3, 8, 0.5] : [0.125, 0.3125, 0.0625], deep = Math.round(Math.min(Math.max(height / 4, low), high) / step) * step;
  return `${script.trimEnd()}\n\n# Soft jaws\njaw_deep = ${+deep.toFixed(4)}${' '.repeat(6)}# How deep the part sits in them\npart = soft_jaws(part, "${face}", jaw_deep)\nsetup("jaws"${corner.some((v) => Math.abs(v) > 1e-5) ? `, origin=(${corner.map((v) => +(-v).toFixed(5) + 0).join(', ')}, 0)` : ''})\n`;
}

/** What is left of the block when a program is done, for its other side: the part's own outline where the program cut it
 *  free (through the block, or up to the tabs that are sawn through), else the block's sides; faced down to the part.
 *  part: its bounds; segments: the program's moves; piece: the heights it leaves, for one that leaves metal on
 *  (part_piece.js): then all of the way round is looked at. Inches in the program's coordinates */
export function pieceLeft(block, part, segments, piece = null) {
  const e = 0.002, out = (p) => [0, 1].some((a) => p[a] < part.min[a] - e || p[a] > part.max[a] + e);
  const free = segments.some((s) => s.type !== 'rapid' && Math.min(s.start[2], s.end[2]) <= block.min[2] + e && (out(s.start) || out(s.end))) && !(piece && heldRound(piece, part, block).share > 0);
  const side = free ? part : block;
  return { min: [side.min[0], side.min[1], block.min[2]], max: [side.max[0], side.max[1], Math.min(block.max[2], part.max[2])] };
}

/** The block for a part that was made anew: as much more than the part as it was, on every side */
export function blockFor(block, was, now) {
  const side = (k) => now[k].map((v, i) => +(v + block[k][i] - was[k][i]).toFixed(6));
  return { min: side('min'), max: side('max') };
}
