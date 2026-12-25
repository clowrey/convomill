// sheet_drawing.js - the page that goes with a laser drawing: the flat with its bends numbered, what each bend is, the sizes to measure when it is bent, and what to look at
// before it is cut. To print, or to send with the DXF. Pure functions: no page here (test_sheet_flat.mjs).
import { said, sizesToMeasure, afterCutting } from './sheet_check.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => String(+v.toFixed(4));
function path(pieces, H) {
  let d = `M${n(pieces[0].a[0])} ${n(H - pieces[0].a[1])}`;
  for (const s of pieces) d += s.c ? `A${n(s.r)} ${n(s.r)} 0 ${Math.abs(s.w) > Math.PI + 1e-6 ? 1 : 0} ${s.w > 0 ? 0 : 1} ${n(s.b[0])} ${n(H - s.b[1])}` : `L${n(s.b[0])} ${n(H - s.b[1])}`;
  return `${d}Z`;
}
const outline = (flat, H) => `<path class="cut" d="${flat.loops.map((l) => path(l.pieces, H)).join('')}"/>`;

/** the flat as a picture, with its size and its bends numbered */
export function flatPicture(flat) {
  const [W, H] = flat.size, big = Math.max(W, H), f = Math.max(0.022 * big, 0.03 * Math.min(W, H)), len = (v) => said(v, flat.units), gap = 2.2 * f, arrow = (x, y, a) => `<path class="tip" d="M0 0L${n(-0.7 * f)} ${n(0.22 * f)}L${n(-0.7 * f)} ${n(-0.22 * f)}Z" transform="translate(${n(x)} ${n(y)}) rotate(${a})"/>`;
  const balloon = (b) => {
    const [p, q] = b.lines[0], u = [q[0] - p[0], q[1] - p[1]], L = Math.hypot(...u) || 1, up = Math.abs(u[1]) > Math.abs(u[0]), end = (up ? p[1] < q[1] : p[0] > q[0]) ? p : q, s = end === p ? -1 : 1, at = [end[0] + s * u[0] / L * 1.6 * f, H - end[1] - s * u[1] / L * 1.6 * f];
    return `<line class="lead" x1="${n(end[0])}" y1="${n(H - end[1])}" x2="${n(at[0])}" y2="${n(at[1])}"/><circle class="no" cx="${n(at[0])}" cy="${n(at[1])}" r="${n(0.85 * f)}"/><text x="${n(at[0])}" y="${n(at[1] + 0.36 * f)}" font-size="${n(1.05 * f)}" text-anchor="middle">${b.n}</text>`;
  };
  const m = 4.4 * f;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(-m)} ${n(-m + 1.4 * f)} ${n(W + 2 * m - 1.4 * f)} ${n(H + 2 * m - 1.4 * f)}" role="img" aria-label="The flat part, ${esc(len(W))} by ${esc(len(H))}">${outline(flat, H)}`
    + flat.bends.map((b) => b.lines.map(([p, q]) => `<line class="${b.up ? 'up' : 'down'}" x1="${n(p[0])}" y1="${n(H - p[1])}" x2="${n(q[0])}" y2="${n(H - q[1])}"/>`).join('') + balloon(b)).join('')
    + flat.marks.map((l) => `<polyline class="mark" points="${l.map((p) => `${n(p[0])},${n(H - p[1])}`).join(' ')}"/>`).join('')
    + `<g class="dim"><line x1="0" y1="${n(H + 0.4 * f)}" x2="0" y2="${n(H + gap + 0.4 * f)}"/><line x1="${n(W)}" y1="${n(H + 0.4 * f)}" x2="${n(W)}" y2="${n(H + gap + 0.4 * f)}"/><line x1="0" y1="${n(H + gap)}" x2="${n(W)}" y2="${n(H + gap)}"/>${arrow(0, H + gap, 180)}${arrow(W, H + gap, 0)}<text x="${n(W / 2)}" y="${n(H + gap + 1.3 * f)}" font-size="${n(1.15 * f)}" text-anchor="middle">${esc(len(W))}</text>`
    + `<line x1="${n(-0.4 * f)}" y1="0" x2="${n(-gap - 0.4 * f)}" y2="0"/><line x1="${n(-0.4 * f)}" y1="${n(H)}" x2="${n(-gap - 0.4 * f)}" y2="${n(H)}"/><line x1="${n(-gap)}" y1="0" x2="${n(-gap)}" y2="${n(H)}"/>${arrow(-gap, 0, -90)}${arrow(-gap, H, 90)}<text transform="translate(${n(-gap - 0.5 * f)} ${n(H / 2)}) rotate(-90)" font-size="${n(1.15 * f)}" text-anchor="middle">${esc(len(H))}</text></g></svg>`;
}
/** the parts on their sheet. sheet: of nestFlats() */
export function sheetPicture({ size: [W, H], places }) {
  const b = 0.01 * Math.max(W, H);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(-b)} ${n(-b)} ${n(W + 2 * b)} ${n(H + 2 * b)}" role="img" aria-label="The parts on their sheet"><rect class="plate" x="0" y="0" width="${n(W)}" height="${n(H)}"/>${places.map(({ flat, turn, x, y }) => {
    const h = flat.size[1], inside = outline(flat, h) + flat.bends.map((q) => q.lines.map(([p, r]) => `<line class="${q.up ? 'up' : 'down'}" x1="${n(p[0])}" y1="${n(h - p[1])}" x2="${n(r[0])}" y2="${n(h - r[1])}"/>`).join('')).join('');
    return `<g transform="translate(${n(x)} ${n(H - y)})${turn === 90 ? ' rotate(-90)' : ''} translate(0 ${n(-h)})">${inside}</g>`;
  }).join('')}</svg>`;
}

/** where a bend line lies on the flat, from its left or its lower edge; '' when it runs slanted */
function lies(b, len) {
  const [p, q] = [b.lines[0][0], b.lines[0][1]];
  return Math.abs(p[0] - q[0]) < 1e-6 * Math.hypot(p[0] - q[0], p[1] - q[1]) + 1e-9 ? `${len(p[0])} from the left` : Math.abs(p[1] - q[1]) < 1e-6 * Math.hypot(p[0] - q[0], p[1] - q[1]) + 1e-9 ? `${len(p[1])} from below` : 'as drawn';
}
/** d: {name, from, date, material: in words, flat, sheet: look()'s, holes: its threads and reamed holes, box: [x, y, z] of the bent part, warnings: [text], count, sheets: [nestFlats()'s] or [], names: of the parts on them, others: the other
 *  parts on the sheets, [{name, flat, sheet, holes, box, count}]: each with its own bends, for whoever bends them} */
export function drawingHtml(d) {
  const { flat } = d, u = flat.units === 'mm' ? 'mm' : 'in', len = (v) => said(v, flat.units), bent = flat.bends.length > 0;
  const round = new Map();
  for (const l of flat.loops.slice(1)) { const k = l.round ? `${len(2 * l.round.r)} round` : `${len(l.box[2] - l.box[0])} \u00d7 ${len(l.box[3] - l.box[1])}`; round.set(k, (round.get(k) || 0) + 1); }
  const facts = [['Material', [d.material, `${len(flat.t)} ${u} thick`].filter(Boolean).join(', ')], ['Flat size', `${flat.size.map(len).join(' \u00d7 ')} ${u}`], ['Bends', bent ? String(flat.bends.length) : 'none'], ['Openings', [...round].map(([k, v]) => `${v} \u00d7 ${k}`).slice(0, 12).join('; ')], ['How many', d.count > 1 ? String(d.count) : ''], ['Drawing', `${u === 'mm' ? 'Millimetres' : 'Inches'}, true size. The shop allows for its kerf`]].filter(([, v]) => v);
  const many = d.sheets && (d.sheets.length > 1 || (d.sheets[0] && d.sheets[0].places.length > 1));
  const table = (head, rows, cls = '') => `<table${cls ? ` class="${cls}"` : ''}><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const bending = ({ flat, sheet, box }) => (flat.bends.length ? `<h2>Bends</h2>${table(['Bend', 'Angle', 'Which way', `Radius inside, ${u}`, `Bend line, ${u}`, `Takes up in the flat, ${u}`, 'K-factor'], flat.bends.map((b) => [b.n, `${+b.angle.toFixed(1)}\u00b0`, b.up ? 'Up' : 'Down', len(b.r), lies(b, len), len(b.length), b.k.toFixed(3)]), 'bends')}
<p class="soft">Up: towards you, as it is drawn here (long dashes). Down: away from you (short dashes). The angle is how far it is bent from flat. The numbers are names, not the order. The bending shop decides what a bend takes up: with another K-factor the flat has to be made again.</p>
<h2>Measure when it is bent</h2>${table(['What', `Drawn, ${u}`, 'Measured'], sizesToMeasure(sheet, flat, box).map((q) => [q.what, q.sizes ? q.sizes.map(len).join(' \u00d7 ') : len(q.size), '']), 'sizes')}` : '');
  const cutting = ({ flat, holes }) => { const after = afterCutting(flat, holes || []); return after.length ? `<h2>After cutting</h2><ul>${after.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''; };
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(d.name)} flat</title>
<style>
body { font: 15px/1.45 "Segoe UI", system-ui, sans-serif; color: #111; background: #fff; max-width: 860px; margin: 20px auto; padding: 0 16px; }
h1 { font-size: 24px; margin: 0; } h2 { font-size: 16px; margin: 20px 0 6px; } p { margin: 4px 0; } .soft { color: #555; }
svg { display: block; width: 100%; max-height: 56vh; margin: 10px 0; } svg * { vector-effect: non-scaling-stroke; } .cut { fill: #eef1f4; fill-rule: evenodd; stroke: #111; stroke-width: 1.6; } .up { stroke: #0b5cad; stroke-width: 1.4; stroke-dasharray: 9 4; } .down { stroke: #b0420b; stroke-width: 1.4; stroke-dasharray: 3 4; } .mark { fill: none; stroke: #18803b; stroke-width: 1.2; } .lead { stroke: #555; } .no { fill: #fff; stroke: #111; } .dim line { stroke: #555; stroke-width: 1; } .tip { fill: #555; } .plate { fill: none; stroke: #111; stroke-width: 2; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 3px 14px; margin: 12px 0 0; } dt { color: #555; } dd { margin: 0; font-weight: 600; }
table { width: 100%; border-collapse: collapse; } th { text-align: left; font-size: 12px; color: #555; font-weight: 600; } th, td { padding: 5px 8px 5px 0; border-bottom: 1px solid #ccc; vertical-align: top; } .bends td:first-child { font-weight: 700; } .sizes td:last-child { width: 28%; } li { margin: 4px 0; } .other { margin-top: 36px; }
@media (max-width: 600px) { table { font-size: 13px; } } @media print { body { margin: 0; max-width: none; } svg { max-height: 120mm; } h2, tr, li { break-inside: avoid; } .other { break-before: page; } }
</style></head><body>
<h1>${esc(d.name)}</h1><p class="soft">${esc(['Flat part for cutting' + (bent ? ', then bending' : ''), d.from, d.date].filter(Boolean).join(', '))}</p>
${flatPicture(flat)}
<dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
${bending(d)}
${cutting(d)}
${d.warnings.length ? `<h2>Look at this first</h2><ul>${d.warnings.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
${many ? d.sheets.map((s, i) => `<h2>Sheet${d.sheets.length > 1 ? ` ${i + 1} of ${d.sheets.length}` : ''}: ${s.size.map(len).join(' \u00d7 ')} ${u}</h2>${sheetPicture(s)}<p>${esc(counted(s, d.names || []))}</p>`).join('') : ''}
${(d.others || []).map((q) => `<section class="other"><h1>${esc(q.name)}</h1><p class="soft">${esc(`${q.count > 1 ? `${q.count} pieces, ` : ''}flat ${q.flat.size.map(len).join(' \u00d7 ')} ${u}`)}</p>${flatPicture(q.flat)}${bending(q)}${cutting(q)}</section>`).join('')}
</body></html>`;
}
const counted = (s, names) => { const by = new Map(); for (const q of s.places) by.set(q.i, (by.get(q.i) || 0) + 1); return [...by].map(([i, v]) => `${v} \u00d7 ${names[i] || 'part'}`).join(', '); };
