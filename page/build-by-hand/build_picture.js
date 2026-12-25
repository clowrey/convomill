// build_picture.js - what is seen of a part that is put together in Build: the plate and its shapes from above, and over them (or over the part in 3D) the lines that
// measure, the sizes to press, the grips and what was caught. Pictures as [tag, attributes, inside], for next_build_big.js; html() and become() put them on the page.
// Where everything lies comes from build_design.js and build_hands.js.
import { drawn, measures, textLength } from './build_design.js';
import { flatOf } from './own_blocks.js';
import { READY_SIGNS } from './shapes_signs.js';
import { depthOf, figuresOf, fromEdges, rims, sizesOn } from './build_hands.js';
import { litLines, seenGrips } from './build_under.js';
import { fromPart, onPart } from './build_sides.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const html = ([tag, attrs, inside = '']) => `<${tag}${Object.entries(attrs).map(([k, v]) => ` ${k}="${esc(v)}"`).join('')}>${Array.isArray(inside) ? inside.map(html).join('') : esc(inside)}</${tag}>`;
/** an element made what it is now, without making it anew: somebody may have a finger on it */
export function become(e, [tag, attrs, inside = '']) {
  for (const [k, v] of Object.entries(attrs)) if (e.getAttribute(k) !== String(v)) e.setAttribute(k, String(v));
  if (!Array.isArray(inside)) { if (e.textContent !== String(inside)) e.textContent = inside; return; }
  if (e.children.length === inside.length && inside.every((q, i) => e.children[i].tagName.toLowerCase() === q[0].toLowerCase())) inside.forEach((q, i) => become(e.children[i], q)); else e.innerHTML = inside.map(html).join('');
}

/** which shapes have something wrong that can't be made: 'bad', or only worth knowing: 'warn' */
const faults = (r) => { const m = new Map(); for (const q of r.wrong) if (!q.warn) m.set(q.i, ' bad'); return m; };
/** The letters of a text (one of drawn().texts) round 0, 0, in the picture's numbers; k: a unit of the form there */
const lettersOf = (q, k, cls) => (q.path !== undefined ? [['path', { class: `sign${cls}`, d: q.path }]] : q.text.split('\n').map((line, row, rows) => ['text', { class: `letters${cls}`, x: 0, y: +(1.75 * q.height * (row - (rows.length - 1) / 2) * k).toFixed(1), 'font-size': +(1.37 * q.height * k).toFixed(1), textLength: +(Math.max(q.height * textLength(line), 1e-3) * k).toFixed(1), lengthAdjust: 'spacingAndGlyphs' }, line]));
/** The part of r (look()) from above, with shape i lit; view: what of it is seen, [x, y, w, h] in the picture's numbers (as drawn() has them), null: all of it */
export function pictureNodes(r, i, view = null) {
  const p = drawn(r), n = (v) => String(+(v * p.k).toFixed(1)), bad = faults(r), all = [...p.shapes].sort((a, b) => (a.what === 'words') - (b.what === 'words')), clip = (q) => (q.clip ? { 'clip-path': 'url(#bd-plate)' } : {}), more = (q) => (q.i === i ? ' on' : '') + (bad.get(q.i) || '');
  const letters = p.texts.map((q) => ['g', { transform: `translate(${n(q.at[0])} ${n(-q.at[1])}) rotate(${-q.angle})` }, lettersOf(q, p.k, `${q.i === i ? ' lit' : ''}${bad.get(q.i) || ''}`)]);
  // what is on the other sides, faintly
  const hidden = (r.hidden || []).map((q) => ['path', { class: 'hidden', d: `M${q.pts.map((s) => `${n(s[0])} ${n(-s[1])}`).join('L')}Z` }]);
  return ['svg', { viewBox: (view || p.box).map((v) => +v.toFixed(2)).join(' '), role: 'img', 'aria-label': r.plate.on === 'top' ? 'The part from above' : `The ${r.plate.on} of the part, as you look at it` }, [
    ['defs', {}, [['clipPath', { id: 'bd-plate' }, [['path', { d: p.plate }]]]]],
    ['g', {}, [['path', { class: p.low ? 'plate depth' : 'plate', d: p.plate }], ...all.map((q) => ['path', { class: q.what + more(q), 'data-i': q.i, d: q.d, ...(q.ring ? { 'fill-rule': 'evenodd' } : {}), ...clip(q) }]), ...hidden, ...letters]],
  ]];
}

const SIZE = 14;            // of the numbers on the picture, in pixels
/** What lies over the picture, in pixels. at(p, down): where a place of the plan is seen; px: how long a pixel is; i: the picked shape, -1: none.
 *  how: {solid: over the part in 3D, moving: it is being pulled, from: where it was taken, guides, few: no grips, big: how big a grip is, lit: what is under the pointer or held, as under() says it, held: the grip that is being pulled} */
export function overNodes(r, i, at, px, { solid = false, moving = false, from = null, guides = [], down = 0, few = false, big = 9, lit = null, held = '' } = {}) {
  const P = r.plate, out = [], f = (v) => +v.toFixed(1), pt = (p, d = down) => at(p, d).map(f), to = (p, d) => pt(p, d).join(' '), it = i >= 0 ? r.shapes[i] : null;
  if (!P) return out;
  /** a line that measures, with its ticks and its number; own: the field that is typed in when it is pressed */
  // (where a number of a place would lie on a grip or a hole of the shape it is moved along its line)
  const grip = few ? [] : seenGrips(r, i, px, big, held), taken = [...grip.map((g) => [pt(g.at, g.i < 0 ? 0 : down), big / 2 + 1]), ...(it && it.kind === 'hole' ? figuresOf(it).slice(0, 60).map((c) => [pt(c.at), c.d / 2 / px]) : [])];
  const free = (a, b, text) => [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88].map((t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]).find((m) => !taken.some(([c, d]) => Math.abs(c[0] - m[0]) < d + 4 * text.length + 2 && Math.abs(c[1] - m[1]) < d + SIZE / 2));
  const line = (q, cls, own) => {
    const [a, b] = [pt(q.a), pt(q.b)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [-(b[1] - a[1]) / l * 4, (b[0] - a[0]) / l * 4], tick = q.text ? [a, b].map((e) => `M${f(e[0] - u[0])} ${f(e[1] - u[1])}L${f(e[0] + u[0])} ${f(e[1] + u[1])}`).join('') : '';
    out.push(['path', { class: cls, d: `M${a.join(' ')}L${b.join(' ')}${tick}` }]);
    if (!q.text) return;
    // (one that is too short for its number has that at its end)
    const short = l < 7 * q.text.length + 12, mid = short ? [Math.max(a[0], b[0]) + (Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 6 + 4 * q.text.length : 8 + 4 * q.text.length), (a[1] + b[1]) / 2] : (cls === 'place' && free(a, b, q.text)) || [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    word(q.text, mid, cls, own);
  };
  const words = [], word = (text, [x, y], cls, own, start = false) => words.push(['text', { class: `${cls}${own ? ' num' : ''}${start ? ' start' : ''}`, ...(own ? { 'data-k': own } : {}), x: f(x), y: f(y + 0.35 * SIZE), 'font-size': SIZE }, text]);
  const bad = faults(r);
  const inside = (p) => [Math.min(P.right, Math.max(P.left, p[0])), Math.min(P.back, Math.max(P.front, p[1]))];      // (a step's figure goes on beside the plate)
  // (with something that can't be made the picture in 3D does not follow: then all shapes are outlined)
  /** the rims of a shape on another side, where they are seen from here */
  const beside = (q) => { const P2 = r.plateOf(q.on); return P2 ? flatOf({ shapes: [r.all[q.i]] }).flatMap((it2) => rims(it2).map((rim) => rim.map((p) => { const [x, y, d] = fromPart(P, onPart(P2, it2.kind === 'step' ? [Math.min(P2.right, Math.max(P2.left, p[0])), Math.min(P2.back, Math.max(P2.front, p[1]))] : p, depthOf(it2))); return to([x, y], d); }))) : []; };
  if (solid && bad.size) for (const q of r.shapes) if (q.off) for (const rim of beside(q)) out.push(['path', { class: `rim${bad.get(q.i) || ' other'}`, d: `M${rim.join('L')}Z` }]);
  if (solid) for (const q of flatOf(r)) if (q.i === i || bad.size) for (const rim of rims(q)) out.push(['path', { class: `rim${bad.get(q.i) || (q.i === i ? '' : ' other')}`, d: `M${rim.map((p) => to(q.kind === 'step' ? inside(p) : p, q.kind === 'pad' ? 0 : depthOf(q))).join('L')}Z` }]);
  // letters that are engraved or carved are no part of the body in 3D: they are laid on it, unless it is seen from below
  if (solid && flatOf(r).some((q) => q.kind === 'text')) {
    const p = drawn(r);
    for (const q of p.texts) {
      const s = q.it, z = depthOf(s), a = q.angle * Math.PI / 180, l = s.v.height, c = at(q.at, z), u = at([q.at[0] + l * Math.cos(a), q.at[1] + l * Math.sin(a)], z).map((v, k) => (v - c[k]) / l / p.k), w = at([q.at[0] + l * Math.sin(a), q.at[1] - l * Math.cos(a)], z).map((v, k) => (v - c[k]) / l / p.k);
      if (s.s.cut !== 'mill' && u[0] * w[1] - u[1] * w[0] > 0) out.push(['g', { class: 'flat laid', transform: `matrix(${[...u, ...w, ...c].map((v) => +v.toFixed(5)).join(' ')})` }, lettersOf(q, p.k, `${q.i === i ? ' lit' : ''}${bad.get(q.i) || ''}`)]);
    }
  }
  // what a press would take: the shape's rim a little brighter, or the side that would be pulled, thick
  if (solid && lit && lit.i >= 0 && r.shapes[lit.i] && r.shapes[lit.i].off) for (const rim of beside(r.shapes[lit.i])) out.push(['path', { class: 'soft solid', d: `M${rim.join('L')}` }]);
  if (lit && (lit.i < 0 || r.shapes[lit.i])) { const q = lit.i >= 0 ? r.shapes[lit.i] : null, d = q ? depthOf(q) : 0; for (const l of litLines(r, lit)) out.push(['path', { class: lit.do === 'size' ? 'side' : solid ? 'soft solid' : 'soft', d: `M${l.map((p) => to(q && q.kind === 'step' ? inside(p) : p, d)).join('L')}` }]); }
  const zero = pt([0, 0], 0), [zx, zy] = [[24 * px, 0], [0, 24 * px]].map((p) => pt(p, 0));
  out.push(['path', { class: 'zero', d: `M${zero.map((v, a) => f(2 * v - zx[a]) ).join(' ')}L${zx.join(' ')}M${zero.map((v, a) => f(2 * v - zy[a])).join(' ')}L${zy.join(' ')}` }]);
  // the plate's own sizes, always; those of the picked shape, and where it is
  if (!(moving && it)) for (const q of sizesOn(r, -1, 20 * px)) line(q, 'of-plate', `-1.${q.key}`);
  if (it && (it.ok || it.ghost)) {
    const m = measures(r, i);
    if (m.ring) { const ring = Array.from({ length: 49 }, (_v, k) => [m.ring.at[0] + m.ring.d / 2 * Math.cos(k * Math.PI / 24), m.ring.at[1] + m.ring.d / 2 * Math.sin(k * Math.PI / 24)]); out.push(['path', { class: 'ring', d: `M${ring.map((p) => to(p)).join('L')}` }]); }
    if (moving) for (const q of fromEdges(r, i, from)) line(q, 'far'); else for (const q of m.lines) line(q, 'place', `${i}.${q.key}`);
    if (!moving) for (const q of sizesOn(r, i, 24 * px)) if (q.at) { const p = pt(q.at), left = q.key === 'circle' && it.s.kind === 'hole'; word(q.text, [p[0] + (left ? -8 - 7.5 * q.text.length : 7), p[1] - 7], 'size', `${i}.${q.key}`, true); } else line(q, 'size', `${i}.${q.key}`);
  }
  for (const q of guides) line(q, 'caught');
  // (a shape that is not picked shows its grips, faintly, while the pointer is on it)
  const other = lit && !few && lit.i >= 0 && lit.i !== i && r.shapes[lit.i] ? seenGrips(r, lit.i, px, big).filter((g) => g.i >= 0) : [], deep = other.length ? depthOf(r.shapes[lit.i]) : 0;
  for (const g of [...grip, ...other]) { const on = lit && lit.do === 'size' && g.i === lit.i && g.id === lit.id, [x, y] = pt(g.at, g.i < 0 ? 0 : g.i === i ? down : deep), h = (g.i < 0 ? big - 2 : big) + (on ? 4 : 0); out.push(['rect', { class: `grip${g.i < 0 ? ' of-plate' : g.i === i ? '' : ' faint'}${on ? ' lit' : ''}`, 'data-g': `${g.i}.${g.id}`, x: f(x - h / 2), y: f(y - h / 2), width: h, height: h, rx: g.id === 'gap' || g.id === 'circle' ? h / 2 : 2 }]); }
  return [...out, ...words];
}
// ------------------------------------------------------------------ small signs
const sign = (inside) => `<svg viewBox="0 0 24 20" aria-hidden="true">${inside}</svg>`, plate = '<rect x="2" y="3" width="20" height="14" rx="1"/>', dots = (list, r = 1.7) => list.map(([x, y]) => `<circle class="lit" cx="${x}" cy="${y}" r="${r}"/>`).join('');
/** a small drawing for each tool, and for its shapes in the list */
export const SIGNS = Object.fromEntries(Object.entries({
  plate, hole: `${plate}<circle class="lit" cx="12" cy="10" r="3.4"/>`, row: plate + dots([[6, 10], [10, 10], [14, 10], [18, 10]], 1.4), circle: plate + dots([[12, 5.7], [16.3, 10], [12, 14.3], [7.7, 10]], 1.4), grid: plate + dots([[7, 7.5], [12, 7.5], [17, 7.5], [7, 12.5], [12, 12.5], [17, 12.5]], 1.4), corners: plate + dots([[5.5, 6.3], [18.5, 6.3], [5.5, 13.7], [18.5, 13.7]], 1.4),
  holes: plate + dots([[5.5, 6], [9, 6], [12.5, 6], [16, 6]], 1.1) + dots([[12, 9.5], [14.7, 12], [12, 14.5], [9.3, 12]], 1.1), pocket: `${plate}<rect class="lit" x="6.5" y="6.5" width="11" height="7" rx="1.5"/>`, slot: `${plate}<rect class="lit" x="5" y="8" width="14" height="4" rx="2"/>`, step: '<path d="M2 17V5h11v5h9v7Z"/><path class="lit" d="M13 5v5h9"/>', pad: '<path d="M2 17v-6h5M17 11h5v6H2"/><path class="lit" d="M7 11V4h10v7"/>',
  text: '<path class="lit" d="M5 16 10.5 4h1L17 16M7 12h8"/>', tee: '<path d="M2 17V4h7v5H6v4h12V9h-3V4h7v13Z"/>', vee: '<path d="M2 17V5h5l5 7 5-7h5v12Z"/>', ring: `${plate}<circle class="lit" cx="12" cy="10" r="5.6"/><circle class="lit" cx="12" cy="10" r="3.6"/>`, more: '<circle class="dot" cx="5" cy="10" r="1.8"/><circle class="dot" cx="12" cy="10" r="1.8"/><circle class="dot" cx="19" cy="10" r="1.8"/>',
  photo: '<path d="M2 6h5l2-3h6l2 3h5v11H2Z"/><circle class="lit" cx="12" cy="11" r="3.6"/>', edge: '<path d="M3 16c0-8 5-12 12-12h6" stroke-dasharray="2.5 2.5"/><path class="lit" d="M3 16c0-8 5-12 12-12"/><circle class="lit" cx="15" cy="13" r="3"/>',
  undo: '<path d="M8 3 3 8l5 5M3 8h11a6 5 0 0 1 0 10H9"/>', redo: '<path d="m16 3 5 5-5 5M21 8H10a6 5 0 0 0 0 10h5"/>',
}).map(([k, v]) => [k, sign(v)]));
Object.assign(SIGNS, READY_SIGNS);
