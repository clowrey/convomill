// next_dxf.js - a flat drawing (DXF, or the SVG of a drawing program) on the new page: its picture, and the few things that are asked about it, as fields.
// What is in the drawing: dxf.js, svg.js. What is made of it: dxf_design.js. The card they stand on and the making: page.js.
import { parseDxf, loopsOf, UNITS } from '../../planner/read-files/dxf.js';
import { isSvg, parseSvg } from '../../planner/read-files/svg.js';
import { usualDeep, plateOf, startWith, readAgain, dxfScript, wrongWith, hasDepth, pictureOf, carveDepth, lineDepth, sizeText, ROUND } from '../../planner/read-files/dxf_design.js';
import { typedLength } from '../../planner/read-program/next_steps.js';
import { turnBeside, turnField } from '../part/both_units.js';
import { materialOf } from '../../planner/part_cam.js';
import { undressed } from '../../planner/read-files/step_design.js';

/** what a flat drawing has in it, whichever kind it is */
export const parseFlat = (bytes) => (isSvg(bytes) ? parseSvg(bytes) : parseDxf(bytes));
/** what page.js keeps of a drawing: {doc, plate, asked, units}. It throws what is wrong with the file, in words */
export function readDxf(bytes) {
  const doc = parseFlat(bytes), plate = plateOf(loopsOf(doc));
  return { doc, plate, asked: startWith(plate), units: plate.units, material: (plate.says.material && materialOf(plate.says.material)) || 'aluminum' };
}
/** the same for a program made from it before, by its script; null when somebody has changed that in other ways than the
 *  fields here do */
export function dxfBehind(bytes, script) {
  const doc = parseFlat(bytes), { script: bare, ...more } = undressed(script), got = readAgain(doc, bare);
  return got && { doc, ...got, ...more, units: got.plate.units };
}
/** the drawing read in another unit, turned, bigger (scale), or with another outline as the plate (rim: how far one that is not drawn is from
 *  the shapes); what was typed stays where it still fits */
export function readAs(d, { unit = d.plate.unit, turn = d.plate.turn, outline = d.plate.outline, scale = unit === d.plate.unit ? d.plate.scale : 1, rim = unit === d.plate.unit ? d.plate.rim : null }) {
  const other = unit !== d.plate.unit, plate = plateOf(loopsOf(d.doc, unit, scale), { turn, outline, rim }), before = other ? typedIn(d, plate) : outline !== d.plate.outline ? { thickness: d.asked.thickness, ways: {} } : d.asked;
  if (other) turnBeside(d, d.plate.units, plate.units);
  Object.assign(d, { plate, units: plate.units, asked: startWith(plate, before), raw: null });
}
/** What somebody typed for the drawing, when it is read in another unit: the thickness and the depths stay as deep as they were. What the drawing says itself, and what was only taken, is found anew */
function typedIn(d, plate) {
  const first = startWith(d.plate), was = d.turned ||= new Map(), turned = (name, text) => turnField(was, name, text || '', d.plate.units, plate.units), ways = {};
  if (plate.groups.length === d.plate.groups.length) d.plate.groups.forEach((g, i) => { const now = d.asked.ways[g.name], q = first.ways[g.name]; if (now && !now.taken && q && (now.way !== q.way || now.depth !== q.depth)) ways[plate.groups[i].name] = { ...now, depth: now.depth ? turned(`way ${i}`, now.depth) : now.depth }; });
  return { thickness: d.asked.taken || d.asked.thickness === first.thickness ? '' : turned('thickness', d.asked.thickness), ways };
}
/** what goes with the program of what the drawing had to say */
export const saidOf = (d) => d.plate.notes.filter((x) => x.warn && !(x.lines && (d.asked.ways.lines || {}).way === 'line')).map((x) => x.text);
export const scriptOf = (d, origin) => dxfScript(d.plate, d.asked, { name: d.file, origin });
/** what still has to be typed or chosen before it can be made, in words */
export const lacking = (d) => wrongWith(d.plate, d.asked);

const OWN = { svgin: 'Inches, as big as the file says', svgmm: 'Millimetres, as big as the file says', inch: 'One of its units is an inch', mm: 'One of its units is a millimetre' };
const UNIT = { inch: 'Inches', mm: 'Millimetres', feet: 'Feet', cm: 'Centimetres', m: 'Metres', mil: 'Thousandths of an inch', dm: 'Decimetres', yard: 'Yards', micron: 'Microns' };
/** the choices of how the drawing is read, for lieBox(): row(name, field), pick(list, now, set), type(text, label, set); changed(): draw it anew */
export function readRows(d, { row, pick, type, changed, failed }) {
  const again = (how) => { try { readAs(d, how); changed(); } catch (e) { failed(e.message); } };
  const own = d.doc.unit, unit = d.plate.units === 'mm' ? 'mm' : 'in';
  if (d.doc.scales) row('Drawn in', pick(Object.keys(d.doc.scales).map((u) => [u, OWN[u]]), d.plate.unit, (u) => again({ unit: u, outline: null, turn: null })));
  else row('Drawn in', pick([...new Set(['inch', 'mm', ...(UNITS[own] ? [own] : [])])].map((u) => [u, UNIT[u]]), d.plate.unit, (unit) => again({ unit, outline: null, turn: null })));
  if (d.plate.outlines.length > 1) row('The part is', pick(d.plate.outlines, d.plate.outline, (v) => again({ outline: Number(v), turn: null })));
  const length = (name, now, use) => type && row(name, type(sizeText(now, d.plate.per), name, (text) => { const v = typedLength(text); if (v > 0) use(v); else failed(`${name}: type a number, such as 2.5`); }));
  if (d.plate.outline === ROUND) length(`Rim round it, ${unit}`, d.plate.rim, (rim) => again({ rim }));
  // (a logo has no size of its own)
  if (d.plate.svg) length(`What is drawn is wide, ${unit}`, d.plate.width, (v) => again({ scale: Number((d.plate.scale * v / d.plate.width).toPrecision(9)), rim: d.plate.rim }));
  row('Turned', pick([[0, 'As drawn'], [90, '90\u00b0'], [180, '180\u00b0'], [270, '270\u00b0']], d.plate.turn, (v) => again({ turn: Number(v) })));
}

/** The picture of the drawing. Its shapes are coloured by what is done with them */
function picture(el, d) {
  const { box, plate, shapes } = pictureOf(d.plate), out = el('div', 'flat');
  // (numbers and our own names only)
  out.innerHTML = `<svg viewBox="${box}" role="img" aria-label="The drawing"><path class="plate" d="${plate}"/>${shapes.map((s) => `<path data-shape="${s.name}" d="${s.d}"/>`).join('')}</svg>`;
  return out;
}
/** Thickness, and every kind of shape with how deep it goes: [the picture, the fields]. go(): Enter was pressed */
export function askRows(el, d, { go }) {
  const { plate, asked } = d, unit = plate.units === 'mm' ? 'mm' : 'in', view = picture(el, d), rows = el('div', 'shapes');
  const paths = new Map([...view.querySelectorAll('[data-shape]')].map((p) => [p.dataset.shape, p]));
  const field = (value, label, set) => {
    const q = el('input');
    Object.assign(q, { value, inputMode: 'decimal', autocomplete: 'off', spellcheck: false });
    q.setAttribute('aria-label', label);
    q.oninput = () => set(q.value);
    q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
    return q;
  };
  const thick = el('label', 'shape');
  const first = field(asked.thickness, `Thickness, ${unit}`, (v) => { asked.thickness = v; delete asked.taken; first.classList.remove('usual'); took.hidden = true; }), took = el('p', 'dim', `The drawing doesn't say how thick it is: ${asked.thickness} ${unit} is taken. Type over it to change it.`);
  first.classList.toggle('usual', !!asked.taken);
  took.hidden = !asked.taken;
  thick.append(el('b', '', `Thickness, ${unit}`), el('span'), first);
  rows.append(thick, took);
  // many shapes: one answer for all of them
  const set = [], open = plate.groups.filter((g) => !['stays', 'leave'].includes(g.way));
  if (open.length > 2) {
    const row = el('div', 'shape'), all = el('select');
    all.append(...[['', 'Each as below'], ...['through', 'depth', 'carve'].map((way) => open[0].ways.find(([v]) => v === way)).filter(Boolean)].map(([v, text]) => { const o = el('option', '', text); o.value = v; return o; }));
    all.setAttribute('aria-label', 'All shapes');
    all.onchange = () => { if (all.value) for (const f of set) f(all.value); all.value = ''; };
    row.append(el('span', '', 'All shapes'), all);
    rows.append(row);
  }
  for (const g of plate.groups) {
    const row = el('div', 'shape'), now = asked.ways[g.name], path = paths.get(g.name), choose = el('select');
    let given = [carveDepth, lineDepth].map((f) => f(plate.units)).find((v) => v === now.depth) || '';          // a depth nobody typed
    const deep = field(now.depth, `${g.label}: how deep, ${unit}`, (v) => { now.depth = v; delete now.taken; deep.classList.remove('usual'); });
    deep.classList.toggle('usual', !!now.taken);
    if (now.taken) deep.title = 'The drawing doesn\'t say it: this is the usual depth. Type over it to change it';
    deep.placeholder = unit;
    const show = () => { deep.hidden = !hasDepth(now.way); deep.placeholder = now.way === 'carve' ? `${unit}, at most` : unit; deep.title = now.way === 'carve' ? 'As deep as each place is wide, and no deeper than this: there the floor is flat' : ''; if (path) path.setAttribute('class', now.way.split(':')[0]); };
    choose.append(...g.ways.map(([v, text]) => { const o = el('option', '', text); o.value = v; return o; }));
    choose.value = now.way;
    choose.setAttribute('aria-label', g.label);
    choose.onchange = () => { now.way = choose.value; const own = { carve: carveDepth, line: lineDepth }[now.way]; if (own && (!now.depth || now.depth === given)) deep.value = now.depth = given = own(plate.units); if (!own && hasDepth(now.way) && !now.depth) { deep.value = now.depth = usualDeep(plate, g, asked.ways); now.taken = true; deep.classList.add('usual'); } show(); };
    set.push((way) => { if (!g.ways.some(([v]) => v === way) || ['stays', 'leave'].includes(g.way)) return; choose.value = way; choose.onchange(); });
    row.onmouseenter = () => path && path.classList.add('on');
    row.onmouseleave = () => path && path.classList.remove('on');
    row.append(el('span', '', g.label), choose, deep);
    show();
    rows.append(row);
  }
  if (plate.groups.some((g) => g.host)) rows.append(el('p', 'dim', 'Depths count from the top of the plate.'));
  return [view, rows];
}
