// draw_out.js - a laid out drawing (draw_layout.js) as a picture (SVG), as a page to print or to keep as PDF, as a DXF with its lines on layers, and as a measuring
// report: the same drawing with its sizes numbered, and a list with a column for what was measured. Pure functions: no page here (test_draw_out.mjs).
import { SIGNS, textWidth } from './draw_layout.js';
import { lengthWords } from './draw_sizes.js';
import { VIEWS } from './draw_views.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => String(+v.toFixed(3));
/** each layer: how thick its lines are in millimetres, their dashes, the colour's number in a DXF, its line type there */
export const LAYERS = {
  visible: [0.45, '', 7], cut: [0.6, '', 7], hidden: [0.22, '2 1', 1, 'HIDDEN'], center: [0.16, '5 0.9 0.9 0.9', 4, 'CENTER'], cutline: [0.6, '', 6], cutline2: [0.2, '6 1 1 1 1 1', 6, 'PHANTOM'], hatch: [0.1, '', 8], thread: [0.16, '', 3], mark: [0.16, '', 3], dim: [0.16, '', 2], text: [0.2, '', 2], names: [0.2, '', 8], frame: [0.3, '', 7],
};

/** a text's pieces: words with the signs between them, each with how far along it begins */
function pieces(p) {
  const out = [];
  let x = 0;
  for (const c of p.text) { const sign = SIGNS[c], last = out[out.length - 1]; if (sign) out.push({ sign, x }); else if (last && !last.sign) last.t += c; else out.push({ t: c, x }); x += textWidth(c, p.cap); }
  return { out, w: x };
}
const startOf = (p, w) => (p.anchor === 'middle' ? -w / 2 : p.anchor === 'end' ? -w : 0);
const signLines = (sign, x, cap) => [...(sign.lines || []).map((l) => l.map(([a, b]) => [x + a * cap, b * cap])), ...(sign.arcs || []).map(([a, b, r]) => Array.from({ length: 25 }, (_v, i) => [x + (a + r * Math.cos(i * Math.PI / 12)) * cap, (b + r * Math.sin(i * Math.PI / 12)) * cap]))];

function draw(p, H) {
  const at = (q) => `${n(q[0])} ${n(H - q[1])}`;
  if (p.k === 'line') return `<path class="${p.layer}" d="M${at(p.a)}L${at(p.b)}"/>`;
  if (p.k === 'poly') return `<path class="${p.fill ? 'tip' : p.layer}" d="M${p.pts.map(at).join('L')}${p.fill ? 'Z' : ''}"/>`;
  if (p.k === 'arc') {
    const on = (a) => at([p.c[0] + p.r * Math.cos(a), p.c[1] + p.r * Math.sin(a)]), way = p.a1 - p.a0;
    if (way > 2 * Math.PI - 1e-6) return `<circle class="${p.layer}" cx="${n(p.c[0])}" cy="${n(H - p.c[1])}" r="${n(p.r)}"/>`;
    return `<path class="${p.layer}" d="M${on(p.a0)}A${n(p.r)} ${n(p.r)} 0 ${way > Math.PI ? 1 : 0} 0 ${on(p.a1)}"/>`;
  }
  const { out, w } = pieces(p), s = startOf(p, w), size = p.cap / 0.716;
  // (a plain word is held to its width, so that a wider font does not run into what stands beside it)
  const inside = out.map((q) => (q.sign ? signLines(q.sign, s + q.x, p.cap).map((l) => `<path class="sign" d="M${l.map(([a, b]) => `${n(a)} ${n(-b)}`).join('L')}"/>`).join('') : q.t.trim() ? `<text x="${n(s + q.x)}" y="0" font-size="${n(size)}"${q.t.length > 2 ? ` textLength="${n(textWidth(q.t, p.cap))}" lengthAdjust="spacingAndGlyphs"` : ''} xml:space="preserve">${esc(q.t)}</text>` : '')).join('');
  return `<g class="${p.layer}" transform="translate(${n(p.at[0])} ${n(H - p.at[1])})${p.turn ? ` rotate(${-p.turn})` : ''}">${inside}</g>`;
}

const STYLE = `.sheet path, .sheet circle { fill: none; stroke: #000; stroke-linecap: round; stroke-linejoin: round; } .sheet text { font-family: Arial, Helvetica, "Liberation Sans", sans-serif; fill: #000; } ${Object.entries(LAYERS).map(([k, [w, dash]]) => `.sheet .${k} { stroke-width: ${w}; ${dash ? `stroke-dasharray: ${dash}; stroke-linecap: butt; ` : ''}}`).join(' ')} .sheet .tip { fill: #000; stroke: none; } .sheet .sign { stroke-width: 0.22; } .sheet .names text { fill: #444; }`;
/** The drawing as one SVG at its true size. edit: with a box behind each size that can be taken hold of, and thick clear lines over the edges that can be picked */
export function svgOf(d, edit = false) {
  const { w, h } = d.page, H = h;
  const items = d.items.map((q) => `<g class="item" data-id="${esc(q.id)}">${edit ? q.boxes.map((b) => `<rect class="hold" x="${n(b[0] - 0.8)}" y="${n(H - b[3] - 0.8)}" width="${n(b[2] - b[0] + 1.6)}" height="${n(b[3] - b[1] + 1.6)}"/>`).join('') : ''}${q.prims.map((p) => draw(p, H)).join('')}</g>`).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" class="sheet" width="${n(w)}mm" height="${n(h)}mm" viewBox="0 0 ${n(w)} ${n(h)}"><style>${STYLE}</style><rect x="0" y="0" width="${n(w)}" height="${n(h)}" fill="#fff"/>
${d.prims.map((p) => draw(p, H)).join('')}
${items}</svg>`;
}

// ------------------------------------------------------------------ DXF
const num = (v) => { const s = (Math.abs(v) < 5e-9 ? 0 : v).toFixed(6).replace(/0+$/, ''); return s.endsWith('.') ? `${s}0` : s; };
const plain = (s) => String(s).replace(/⌀/g, '%%c').replace(/°/g, '%%d').replace(/±/g, '%%p').replace(/×/g, 'x').replace(/[−–]/g, '-').replace(/↧/g, 'DEEP ').replace(/⌴/g, 'CBORE ').replace(/⌵/g, 'CSINK ').replace(/…/g, '...').normalize('NFKD').replace(/[^\x20-\x7e]/g, '');
/** The drawing as a DXF of the old plain kind, which every program reads. The views are at true size there, in the drawing's units: the paper is as much bigger as they were made smaller */
export function dxfOfDrawing(d) {
  const mm = d.units === 'mm', k = (mm ? 1 : 1 / 25.4) / d.scale, out = [], name = (l) => l.toUpperCase(), P = (p, a = 10) => [String(a), num(p[0] * k), String(a + 10), num(p[1] * k), String(a + 20), '0.0'], L = (a, b, layer) => out.push('0', 'LINE', '8', name(layer), ...P(a), ...P(b, 11));
  const put = (p) => {
    if (p.k === 'line') return L(p.a, p.b, p.layer);
    if (p.k === 'poly') { if (p.fill) { out.push('0', 'SOLID', '8', name(p.layer), ...P(p.pts[0]), ...P(p.pts[1], 11), ...P(p.pts[2], 12), ...P(p.pts[2], 13)); return 0; } for (let i = 1; i < p.pts.length; i++) L(p.pts[i - 1], p.pts[i], p.layer); return 0; }
    if (p.k === 'arc') { const deg = (a) => num(((a * 180 / Math.PI) % 360 + 360) % 360); if (p.a1 - p.a0 > 2 * Math.PI - 1e-6) out.push('0', 'CIRCLE', '8', name(p.layer), ...P(p.c), '40', num(p.r * k)); else out.push('0', 'ARC', '8', name(p.layer), ...P(p.c), '40', num(p.r * k), '50', deg(p.a0), '51', deg(p.a1)); return 0; }
    const w = textWidth(p.text, p.cap), s = startOf(p, w), t = plain(p.text), a = (p.turn || 0) * Math.PI / 180, wide = Math.min(1, w / (0.95 * p.cap * Math.max(1, t.replace(/%%./g, 'o').length)));
    out.push('0', 'TEXT', '8', name(p.layer), ...P([p.at[0] + s * Math.cos(a), p.at[1] + s * Math.sin(a)]), '40', num(p.cap * k), '1', t, '50', num(p.turn || 0), '41', num(wide));
    return 0;
  };
  for (const p of d.prims) put(p);
  for (const q of d.items) for (const p of q.prims) put(p);
  const dash = { CONTINUOUS: ['Solid line', []], HIDDEN: ['Hidden edges', [2, -1]], CENTER: ['Middles', [5, -0.9, 0.9, -0.9]], PHANTOM: ['Where it is cut', [6, -1, 1, -1, 1, -1]] };
  const types = Object.entries(dash).flatMap(([q, [say, l]]) => ['0', 'LTYPE', '2', q, '70', '0', '3', say, '72', '65', '73', String(l.length), '40', num(l.reduce((s, v) => s + Math.abs(v), 0) * k), ...l.flatMap((v) => ['49', num(v * k)])]);
  return [...[`Units: ${mm ? 'millimetres' : 'inches'}. The views are at true size`, `On paper: ${d.page.name.replace('×', 'x')}, scale ${d.scale >= 1 ? `${d.scale}:1` : `1:${+(1 / d.scale).toFixed(3)}`}`].flatMap((t) => ['999', t]),
    '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$INSUNITS', '70', mm ? '4' : '1', '9', '$MEASUREMENT', '70', mm ? '1' : '0', '9', '$EXTMIN', '10', '0.0', '20', '0.0', '30', '0.0', '9', '$EXTMAX', '10', num(d.page.w * k), '20', num(d.page.h * k), '30', '0.0', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LTYPE', '70', String(Object.keys(dash).length), ...types, '0', 'ENDTAB',
    '0', 'TABLE', '2', 'LAYER', '70', String(Object.keys(LAYERS).length), ...Object.entries(LAYERS).flatMap(([l, [, , colour, type]]) => ['0', 'LAYER', '2', name(l), '70', '0', '62', String(colour), '6', type || 'CONTINUOUS']), '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES', ...out, '0', 'ENDSEC', '0', 'EOF', ''].join('\n');
}

// ------------------------------------------------------------------ to print
/** one page to print: the drawing on paper of its own size, with nothing round it */
export const pageHtml = (d, name) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(name)}</title>
<style>@page { size: ${n(d.page.w)}mm ${n(d.page.h)}mm; margin: 0; } html, body { margin: 0; background: #fff; } svg { display: block; } @media screen { svg { width: 100%; height: auto; } }</style></head><body>${svgOf(d)}</body></html>`;

// ------------------------------------------------------------------ the measuring report
const NAMES = 'XYZ', near = (a, b, e = 1.5e-3) => Math.abs(a - b) < e;
/**
 * The lines of a report, one for each thing to measure: [{no, sub, what, where, want: inches or null, words: the size as it is drawn, got: inches or null}]. d: layDrawing() with report: true.
 * got: what the probe has measured, in the part's own lengths: [{kind: 'round' | 'width' | 'depth', want, got, at: [x, y], moved: [x, y] or null, axis: 0 | 1, inside}] (next_inspect.js); a measured size
 * goes in only where what, size and place are the same
 */
export function reportLines(d, got = []) {
  const { sizes, units } = d, say = (v) => lengthWords(v, units), out = [], zero = sizes.datum, places = got.filter((q) => Number.isFinite(q.got));
  const hole = (at, dia) => places.find((q) => q.kind === 'round' && near(q.want, dia) && near(q.at[0], at[0]) && near(q.at[1], at[1])), depth = (deep, box) => places.find((q) => q.kind === 'depth' && near(q.want, deep) && (!box || (q.at[0] > box[0] && q.at[0] < box[1] && q.at[1] > box[2] && q.at[1] < box[3])));
  const along = (axis, v) => { const q = places.find((p) => p.kind === 'round' && p.moved && p.moved[axis] !== null && p.moved[axis] !== undefined && near(p.at[axis], v)); return q ? v + q.moved[axis] : null; };
  const add = (no, sub, what, where, want, words, value = null) => out.push({ no, sub, what, where, want, words, got: value });
  for (const l of d.list) {
    if (l.row) {
      const { row } = l, [i, j] = l.axes, where = `${row.tag}, ${VIEWS[l.view].name.toLowerCase()}`, h = row.hole, up = l.view === 'top';
      [[i, row.x], [j, row.y]].forEach(([a, v], k) => { const at = up && h ? hole(h.at, 2 * h.r) : null; add(l.no, 'ab'[k], `${NAMES[a]} of its middle`, where, v, say(v), at && at.moved && Number.isFinite(at.moved[k]) ? v + at.moved[k] : null); });
      const m = up && h ? hole(h.at, 2 * h.r) : null;
      add(l.no, 'c', h ? 'Hole' : 'Pocket', where, h ? 2 * h.r : null, row.words, m ? m.got : null);
      continue;
    }
    const q = l.item, where = VIEWS[q.view].name.toLowerCase();
    if (l.place) { const v = l.place.v - zero[q.axis], m = q.view === 'top' ? along(q.axis, l.place.v) : null; add(l.no, '', `${NAMES[q.axis]} from the zero`, where, v, l.place.text, m === null ? null : m - zero[q.axis]); continue; }
    if (q.kind === 'dist') {
      const w = places.find((p) => p.kind === 'width' && p.axis === q.axis && near(p.want, q.value) && near(p.at[q.axis], (q.a + q.b) / 2)), from = q.view === 'top' && near(q.a, zero[q.axis]) ? along(q.axis, q.b) : q.view === 'top' && near(q.b, zero[q.axis]) ? along(q.axis, q.a) : null;
      add(l.no, '', q.all ? ['Length', 'Width', 'Height'][q.axis] : q.what === 'slot' ? `Slot, ${NAMES[q.axis]}` : q.what === 'rect' ? `Pocket, ${NAMES[q.axis]}` : `Along ${NAMES[q.axis]}`, where, q.value, q.text, w ? w.got : from === null ? null : Math.abs(from - zero[q.axis]));
      continue;
    }
    const kind = { hole: 'Hole', pocket: 'Pocket', radius: 'Radius', round: 'Round', chamfer: 'Chamfer', mark: 'Engraving' }[q.of] || 'Size', lines = q.lines.map((t) => t.replace(/^\d+× /, ''));
    if (q.of === 'hole') {
      q.holes.forEach((h, k) => { const a = [0, 1, 2].filter((x) => x !== VIEWS[q.view].w.findIndex((v) => v)), m = q.view === 'top' ? hole(h.at, 2 * h.r) : null; add(l.no, q.holes.length > 1 ? String(k + 1) : '', kind, `${where}, ${a.map((x) => `${NAMES[x]}${say(h.at[x] - zero[x])}`).join(' ')}`, 2 * h.r, lines[0], m ? m.got : null); });
    } else if (q.of === 'pocket') {
      (q.pockets || [null]).forEach((p, k) => { const m = p && q.view === 'top' && q.deep ? depth(sizes.top - p.floor, p.box) : null, r = p && p.kind === 'round' && q.view === 'top' ? hole(p.at, 2 * p.r) : null; add(l.no, (q.pockets || []).length > 1 ? String(k + 1) : '', kind, where, q.deep, lines.join(', '), r ? r.got : m && near(p.top, sizes.top) ? m.got : null); });
      continue;
    } else {
      q.at.forEach((s, k) => { const m = q.of === 'round' && q.view === 'top' ? hole(s.p, 2 * s.r) : null; add(l.no, q.at.length > 1 ? String(k + 1) : '', kind, where, q.of === 'round' ? 2 * s.r : q.of === 'radius' ? s.r : null, lines[0], m ? m.got : null); });
    }
    lines.slice(1).forEach((t, k) => add(l.no, 'abcdef'[k], q.of === 'hole' ? (/B\.C\./.test(t) ? 'Holes on a circle' : /^⌴/.test(t) ? 'Counterbore' : /^⌵/.test(t) ? 'Countersink' : /UN|M\d|NPT/.test(t) ? 'Thread' : kind) : kind, where, null, t));
  }
  return out;
}
/** the report to print: the numbered drawing, then the list. o: {name, number, date, within: inches or null: how far off a size may be}; lines: reportLines() */
export function reportHtml(d, lines, o = {}) {
  const say = (v) => esc(lengthWords(v, d.units)), signs = (t) => esc(t).replace(/↧/g, ' deep ').replace(/⌴/g, 'counterbore ').replace(/⌵/g, 'countersink '), some = lines.some((q) => q.got !== null);
  const off = (q) => (q.got === null || q.want === null ? '' : `${q.got >= q.want ? '+' : '−'}${say(Math.abs(q.got - q.want))}`), good = (q) => (q.got === null || q.want === null || !(o.within > 0) ? '' : Math.abs(q.got - q.want) <= o.within + 1e-9 ? 'good' : 'NOT GOOD');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(o.name)} measuring report</title>
<style>@page { size: ${n(d.page.w)}mm ${n(d.page.h)}mm; margin: 0; } html, body { margin: 0; background: #fff; color: #111; font: 13px/1.35 Arial, Helvetica, sans-serif; } svg { display: block; } @media screen { svg { width: 100%; height: auto; } }
.list { padding: 10mm 12mm; break-before: page; } h1 { font-size: 20px; margin: 0; } p { margin: 3px 0 10px; } table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tr { break-inside: avoid; } th { text-align: left; font-size: 11px; } th, td { border: 1px solid #888; padding: 4px 7px; } td.no { font-weight: 700; white-space: nowrap; } td.got { width: 17%; } td.off { width: 10%; } .bad { font-weight: 700; } .sign { margin-top: 10mm; }</style></head><body>${svgOf(d)}
<section class="list"><h1>Measuring report: ${esc(o.name)}${o.number ? `, ${esc(o.number)}` : ''}</h1><p>${esc([o.date, `Sizes in ${d.units === 'mm' ? 'mm' : d.units === 'both' ? 'inches [mm]' : 'inches'}`, o.tolerance ? `Unless given otherwise: ${o.tolerance}` : '', some ? 'Filled in: measured by the machine with its own probe, the part still clamped' : ''].filter(Boolean).join('. '))}</p>
<table><thead><tr><th>No.</th><th>What</th><th>Where</th><th>Drawn</th><th>Measured</th><th>Off by</th><th></th></tr></thead><tbody>
${lines.map((q) => `<tr><td class="no">${q.no}${q.sub ? `.${esc(q.sub)}` : ''}</td><td>${esc(q.what)}</td><td>${esc(q.where)}</td><td>${signs(q.words)}</td><td class="got">${q.got === null ? '' : say(q.got)}</td><td class="off">${off(q)}</td><td class="${/NOT/.test(good(q)) ? 'bad' : ''}">${good(q)}</td></tr>`).join('\n')}
</tbody></table><p class="sign">Piece no. ____________ &nbsp; Measured by ______________________ &nbsp; Date ______________</p></section></body></html>`;
}
