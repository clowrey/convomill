// svg.js - reads a drawing from a drawing program (an SVG file) as dxf.js reads a DXF: its lines, arcs and curves in one plane,
// so that all that comes after goes the same way for both. No page here (tested with node --test).
//   parseSvg(bytes) -> {svg: true, unit, scales, page, paths, texts, notes, cut: 0}: the paths as parseDxf() has them, Y up, in the numbers
//     of the drawing. scales: the ways these can be read, as UNITS of dxf.js: at the file's own size in inches (svgin) or millimetres
//     (svgmm), or one of them an inch or a millimetre. page: [width, height]
//   A path of a filled shape is closed and has ink: its colour where the drawing is filled just inside of it, '' where it is not (the
//   hole of an O, a white shape). Lines without a fill have none: they are joined as a DXF's are.
// The file is only read as text: no script in it runs, nothing it points to is fetched, and entities it declares are not put in.
// Counts, nesting and time are limited as in dxf.js. What can't be used throws an Error with a message for the person.
import { LIMIT, times, put, along, plain } from './dxf.js';

const TAU = 2 * Math.PI, SAME = [1, 0, 0, 1, 0, 0];
const NONE = 'This is not an SVG drawing';
let until = Infinity, ticks = 0;
const tick = () => { if ((ticks += 1) % 2048 === 0 && Date.now() > until) throw new Error('This drawing is too complicated to read here'); };
const many = (n, what) => new Error(`The drawing has more than ${n.toLocaleString('en')} ${what}: that is too much to work with here`);

/** whether a file is an SVG and no DXF, by what is in it */
export function isSvg(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), head = new TextDecoder('latin1').decode(b.subarray(0, 64000)).replace(/\0/g, '');
  return /^(?:\xef\xbb\xbf|\xff\xfe|\xfe\xff)?\s*</.test(head) || (b[0] === 0x1f && b[1] === 0x8b);
}
function textOf(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!b.length) throw new Error('The file is empty');
  if (b.length > LIMIT.bytes) throw new Error(`The drawing is too big: ${LIMIT.bytes / 1e6} MB at most`);
  if (b[0] === 0x1f && b[1] === 0x8b) throw new Error('This is a compressed SVG file. Save it as a plain SVG in the drawing program and use that');
  const wide = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : '';
  const said = wide || (/^[^>]*encoding\s*=\s*["'](iso-8859-1|windows-1252|us-ascii)["']/i.test(new TextDecoder('latin1').decode(b.subarray(0, 200))) ? 'windows-1252' : 'utf-8');
  return new TextDecoder(said).decode(b);
}

// ------------------------------------------------------------------ the file: elements with their attributes
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => (s.includes('&') ? s.replace(/&(#\d{1,7}|#x[\da-f]{1,6}|\w{1,32});/gi, (all, e) => {
  if (e[0] !== '#') return ENTITY[e] ?? '';
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
}) : s);
/** the elements of a file: {name, a: attributes, kids, text}; a name's prefix (svg:) is taken off */
function elementsOf(text) {
  const root = { name: '', a: {}, kids: [], text: '' }, open = [root], ATTR = /([^\s=/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  let at = 0, n = 0;
  const past = (end) => { const e = text.indexOf(end, at); at = e < 0 ? text.length : e + end.length; };
  while (at < text.length) {
    tick();
    const here = open[open.length - 1], next = text.indexOf('<', at);
    if (next < 0) break;
    if (next > at && here.text.length < 4000) here.text += decode(text.slice(at, Math.min(next, at + 4000)));
    at = next;
    if (text.startsWith('<!--', at)) { past('-->'); continue; }
    if (text.startsWith('<![CDATA[', at)) { const from = at + 9; past(']]>'); if (here.name === 'style' || here.text.length < 4000) here.text += text.slice(from, at - 3); continue; }
    if (text.startsWith('<?', at)) { past('?>'); continue; }
    if (text.startsWith('<!', at)) {                 // the document type, with what it declares in [ ]
      const close = text.indexOf('>', at), own = text.indexOf('[', at);
      if (own > 0 && own < close) { at = own; past(']'); }
      past('>');
      continue;
    }
    if (text[at + 1] === '/') { const e = text.indexOf('>', at), name = text.slice(at + 2, e < 0 ? at + 2 : e).trim().replace(/^.*:/, ''); past('>'); for (let i = open.length - 1; i > 0; i -= 1) if (open[i].name === name) { open.length = i; break; } continue; }
    const m = /[^\s/>]+/y;
    m.lastIndex = at + 1;
    const name = (m.exec(text) || [''])[0];
    if (!name) { at += 1; continue; }
    at = m.lastIndex;
    if ((n += 1) > 4 * LIMIT.items) throw many(4 * LIMIT.items, 'things in it');
    const e = { name: name.replace(/^.*:/, ''), a: {}, kids: [], text: '' };
    for (;;) {
      while (/\s/.test(text[at] || '')) at += 1;
      ATTR.lastIndex = at;
      const q = ATTR.exec(text);
      if (!q) break;
      at = ATTR.lastIndex;
      const key = q[1] === 'xlink:href' ? 'href' : q[1];
      if (!Object.hasOwn(e.a, key)) e.a[key] = decode(q[2] ?? q[3]);
    }
    if (e.name === 'style') { const from = text.indexOf('>', at) + 1, to = text.indexOf('</', from); if (from > 0 && text[from - 2] !== '/') { e.text = text.slice(from, to < 0 ? undefined : to).replace(/<!\[CDATA\[|\]\]>/g, ''); at = to < 0 ? text.length : to; here.kids.push(e); past('>'); continue; } }
    here.kids.push(e);
    const end = text.indexOf('>', at);
    if (end < 0) break;
    if (text[end - 1] !== '/') { open.push(e); if (open.length > 400) throw new Error('The drawing has groups inside groups, more than 400 deep'); }
    at = end + 1;
  }
  return root;
}

// ------------------------------------------------------------------ numbers, places, looks
const NUM = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?`;
const PX = { px: 1, in: 96, mm: 96 / 25.4, cm: 960 / 25.4, q: 24 / 25.4, pt: 96 / 72, pc: 16, em: 16, ex: 8 };
/** a length in user units; of: what a percentage is of */
function lengthIn(s, without = 0, of = 0) {
  const m = new RegExp(`^\\s*(${NUM})\\s*([a-z%]*)`, 'i').exec(s ?? '');
  if (!m) return without;
  const u = m[2].toLowerCase();
  return Number(m[1]) * (u === '%' ? of / 100 : PX[u] || 1);
}
const numbersIn = (s) => (String(s || '').match(new RegExp(NUM, 'g')) || []).map(Number);
/** a transform attribute as [a, b, c, d, e, f] */
export function placeOf(s) {
  let M = SAME;
  for (const [, what, args] of String(s || '').matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
    tick();
    const v = numbersIn(args), a = (v[0] || 0) * Math.PI / 180, turn = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
    if (what === 'matrix' && v.length === 6) M = times(M, v);
    else if (what === 'translate') M = times(M, [1, 0, 0, 1, v[0] || 0, v[1] || 0]);
    else if (what === 'scale') M = times(M, [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0]);
    else if (what === 'rotate') M = v.length > 2 ? times(times(times(M, [1, 0, 0, 1, v[1], v[2]]), turn), [1, 0, 0, 1, -v[1], -v[2]]) : times(M, turn);
    else if (what === 'skewX') M = times(M, [1, 0, Math.tan(a), 1, 0, 0]);
    else if (what === 'skewY') M = times(M, [1, Math.tan(a), 0, 1, 0, 0]);
  }
  return M;
}
const LOOKS = ['fill', 'stroke', 'fill-rule', 'display', 'visibility', 'opacity', 'fill-opacity', 'stroke-opacity', 'stroke-width', 'color', 'clip-path', 'mask'];
const pairsIn = (s) => { const out = {}; for (const row of String(s || '').split(';')) { const i = row.indexOf(':'), k = row.slice(0, i).trim().toLowerCase(); if (i > 0 && LOOKS.includes(k)) out[k] = row.slice(i + 1).replace(/!important/i, '').trim(); } return out; };
/** the rules of its style sheets that say something of one name, class or id: [{of: '.a' | '#b' | 'path', looks}] */
function rulesOf(sheets) {
  const out = new Map(), parts = sheets.split('/*');
  const text = parts.map((s, i) => { const e = i ? s.indexOf('*/') : -2; return e === -1 ? '' : s.slice(e + 2); }).join(' ');
  for (const row of text.split('}').slice(0, 5000)) {
    const i = row.lastIndexOf('{');
    if (i < 0) continue;
    const looks = pairsIn(row.slice(i + 1));
    for (const s of row.slice(row.lastIndexOf('{', i - 1) + 1, i).split(',').slice(0, 1000)) { const m = /^\s*(?:[\w-]*(?=[.#]))?([.#]?[\w-]+|\*)\s*$/.exec(s); if (m) out.set(m[1], { ...out.get(m[1]), ...looks }); }
  }
  return out;
}
/** a colour as one word; '' for none, white (the paper) and what can't be seen */
function inkOf(s, look) {
  let v = String(s || '').trim().toLowerCase();
  if (v === 'currentcolor') v = String(look.color || 'black').toLowerCase();
  if (!v || v === 'none' || v === 'transparent' || v === 'white') return '';
  const m = /^#([\da-f]{3,8})$/.exec(v), rgb = /^rgba?\(([^)]*)\)$/.exec(v);
  let c = null;
  if (m) c = (m[1].length < 6 ? [...m[1]].map((q) => q + q) : m[1].match(/../g)).map((q) => parseInt(q, 16) / 255);
  else if (rgb) c = rgb[1].split(/[\s,/]+/).filter(Boolean).map((q, i) => (q.endsWith('%') ? parseFloat(q) / 100 : i < 3 ? Number(q) / 255 : Number(q)));
  if (!c) return v.startsWith('url(') ? 'shaded' : /^[a-z]+$/.test(v) ? v : 'black';
  if (c[3] === 0 || c.slice(0, 3).every((q) => q > 0.97)) return '';
  return `#${c.slice(0, 3).map((q) => Math.max(0, Math.min(255, Math.round(q * 255))).toString(16).padStart(2, '0')).join('')}`;
}

// ------------------------------------------------------------------ paths
const straight = (p, q) => ({ p, q });
const curved = (...points) => ({ curve: { degree: points.length - 1, knots: [...points.map(() => 0), ...points.map(() => 1)], points, weights: points.map(() => 1) } });
const oval = (cx, cy, rx, ry, t0 = 0, t1 = TAU) => ({ c: [cx, cy], u: [rx, 0], v: [0, ry], t0, t1 });
/** an arc of a path, from its ends to its middle (SVG 1.1, F.6) */
function arcTo(p, q, rx, ry, deg, large, sweep) {
  [rx, ry] = [Math.abs(rx), Math.abs(ry)];
  if (!(rx > 0 && ry > 0)) return straight(p, q);
  const a = deg * Math.PI / 180, [co, si] = [Math.cos(a), Math.sin(a)], [dx, dy] = [(p[0] - q[0]) / 2, (p[1] - q[1]) / 2], x = co * dx + si * dy, y = co * dy - si * dx;
  const grow = Math.sqrt((x / rx) ** 2 + (y / ry) ** 2);
  if (!(grow > 0)) return null;
  if (grow > 1) { rx *= grow; ry *= grow; }
  const den = (rx * y) ** 2 + (ry * x) ** 2, k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * ry) ** 2 / den - 1)), cx = k * rx * y / ry, cy = -k * ry * x / rx;
  const t0 = Math.atan2((y - cy) / ry, (x - cx) / rx);
  let w = Math.atan2((-y - cy) / ry, (-x - cx) / rx) - t0;
  if (sweep && w < 0) w += TAU; else if (!sweep && w > 0) w -= TAU;
  return { c: [co * cx - si * cy + (p[0] + q[0]) / 2, si * cx + co * cy + (p[1] + q[1]) / 2], u: [rx * co, rx * si], v: [-ry * si, ry * co], t0, t1: t0 + w, p, q };
}
/** the runs of a path's d: [{items, closed, from, to}]; it ends at what can't be read, as a browser does */
export function pathOf(d) {
  const s = String(d || ''), runs = [], one = new RegExp(`[\\s,]*(${NUM})`, 'y'), flag = /[\s,]*([01])/y, what = /[\s,]*([a-zA-Z])/y;
  let at = 0, now = [0, 0], from = [0, 0], run = null, last = '', c = null, bad = false;
  const read = (re) => { re.lastIndex = at; const m = re.exec(s); if (!m) return null; at = re.lastIndex; return m[1]; };
  const take = (n) => { const out = []; for (let i = 0; i < n; i += 1) { const v = read(one); if (v === null) return null; out.push(Number(v)); } return out; };
  const add = (item, to) => { tick(); if (!run) runs.push(run = { items: [], closed: false, from: now, to: now }); if (item) run.items.push(item); now = run.to = to; };
  for (let k = read(what); k; ) {
    const up = k.toUpperCase(), rel = k !== up, off = (v, i) => v + (rel ? now[i % 2] : 0);
    if (up === 'Z') {
      if (run) { if (now[0] !== from[0] || now[1] !== from[1]) run.items.push(straight(now, from)); run.closed = true; run.to = from; }
      now = from;
      run = null;
      last = 'Z';
      k = read(what);
      if (!k && /\S/.test(s.slice(at))) bad = true;
      continue;
    }
    const n = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 }[up];
    if (!n || (!last && up !== 'M')) { bad = true; break; }
    let v;
    if (up === 'A') { const r = take(3), f = r && [read(flag), read(flag)], e = f && f[0] !== null && f[1] !== null && take(2); v = e ? [...r, ...f.map(Number), ...e] : null; } else v = take(n);
    if (!v) { bad = true; break; }
    if (up === 'M') { now = from = v.map(off); run = null; last = 'M'; }
    else if (up === 'L') { const q = v.map(off); add(straight(now, q), q); }
    else if (up === 'H') { const q = [off(v[0], 0), now[1]]; add(straight(now, q), q); }
    else if (up === 'V') { const q = [now[0], off(v[0], 1)]; add(straight(now, q), q); }
    else if (up === 'A') { const q = [off(v[5], 0), off(v[6], 1)]; add(arcTo(now, q, v[0], v[1], v[2], v[3], v[4]), q); }
    else {
      const q = v.map(off), pts = []; for (let i = 0; i < q.length; i += 2) pts.push([q[i], q[i + 1]]);
      const mirrored = (kinds) => (kinds.includes(last) && c ? [2 * now[0] - c[0], 2 * now[1] - c[1]] : now);
      if (up === 'S') pts.unshift(mirrored('CS')); else if (up === 'T') pts.unshift(mirrored('QT'));
      c = pts[pts.length - 2];
      const to = pts[pts.length - 1], begin = now;
      // (all on one line, or no more than that line: straight)
      const flat = pts.slice(0, -1).every((p) => (p[0] === begin[0] && p[1] === begin[1]) || (p[0] === to[0] && p[1] === to[1]));
      add(flat ? straight(begin, to) : curved(begin, ...pts), to);
    }
    if (up !== 'M') last = up;
    // more numbers: the same again, after M as L
    one.lastIndex = at;
    if (one.test(s)) k = up === 'M' ? (rel ? 'l' : 'L') : k; else { k = read(what); if (!k && /\S/.test(s.slice(at))) bad = true; }
  }
  return { runs: runs.filter((r) => r.items.length), bad };
}
/** the runs of the plain shapes */
function shapeOf(e, size) {
  const v = (k, of = size[0], without = 0) => lengthIn(e.a[k], without, of), [W, H] = size;
  if (e.name === 'path') return pathOf(e.a.d);
  if (e.name === 'line') return { runs: [{ items: [straight([v('x1'), v('y1', H)], [v('x2'), v('y2', H)])], closed: false }] };
  if (e.name === 'circle' || e.name === 'ellipse') {
    const both = Math.hypot(W, H) / Math.SQRT2, rx = e.name === 'circle' ? v('r', both) : v('rx', W, v('ry', H)), ry = e.name === 'circle' ? rx : v('ry', H, rx);
    return { runs: rx > 0 && ry > 0 ? [{ items: [oval(v('cx'), v('cy', H), rx, ry)], closed: true }] : [] };
  }
  if (e.name === 'rect') {
    const [x, y, w, h] = [v('x'), v('y', H), v('width'), v('height', H)], r = [v('rx', W, NaN), v('ry', H, NaN)], [rx, ry] = [Math.min(w / 2, r[0] >= 0 ? r[0] : r[1] || 0), Math.min(h / 2, r[1] >= 0 ? r[1] : r[0] || 0)];
    if (!(w > 0 && h > 0)) return { runs: [] };
    if (!(rx > 0 && ry > 0)) return { runs: [{ items: [[x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y]].map(([a, b, c, d]) => straight([a, b], [c, d])), closed: true }] };
    const q = Math.PI / 2, side = (a, b, c, d) => (Math.hypot(c - a, d - b) > 1e-9 * (w + h) ? [straight([a, b], [c, d])] : []);
    return { runs: [{ closed: true, items: [...side(x + rx, y, x + w - rx, y), oval(x + w - rx, y + ry, rx, ry, -q, 0), ...side(x + w, y + ry, x + w, y + h - ry), oval(x + w - rx, y + h - ry, rx, ry, 0, q),
      ...side(x + w - rx, y + h, x + rx, y + h), oval(x + rx, y + h - ry, rx, ry, q, 2 * q), ...side(x, y + h - ry, x, y + ry), oval(x + rx, y + ry, rx, ry, 2 * q, 3 * q)] }] };
  }
  const n = numbersIn(e.a.points), pts = [];                           // polygon, polyline
  for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]]);
  if (e.name === 'polygon' && pts.length > 2) pts.push(pts[0]);
  const items = pts.slice(1).map((p, i) => straight(pts[i], p)).filter(({ p, q }) => p[0] !== q[0] || p[1] !== q[1]);
  return { runs: items.length ? [{ items, closed: e.name === 'polygon' }] : [] };
}
/** an item somewhere else */
const moved = (M, q) => (q.curve ? { curve: { ...q.curve, points: q.curve.points.map((p) => put(M, p)) } } : q.c ? { ...q, c: put(M, q.c), u: along(M, q.u), v: along(M, q.v), ...(q.p ? { p: put(M, q.p), q: put(M, q.q) } : {}) } : { p: put(M, q.p), q: put(M, q.q) });
/** points along an item, for a look at what lies inside of what */
function pointsOn(q, n) {
  if (q.curve) return Array.from({ length: n }, (_v, i) => { let p = q.curve.points; for (const t = i / n; p.length > 1;) p = p.slice(1).map((b, k) => [p[k][0] + (b[0] - p[k][0]) * t, p[k][1] + (b[1] - p[k][1]) * t]); return p[0]; });
  return q.c ? Array.from({ length: n }, (_v, i) => { const t = q.t0 + (q.t1 - q.t0) * i / n; return [q.c[0] + q.u[0] * Math.cos(t) + q.v[0] * Math.sin(t), q.c[1] + q.u[1] * Math.cos(t) + q.v[1] * Math.sin(t)]; }) : [q.p];
}
/** how many times the rings go round a place, left less right, and how many of their edges are to one side of it */
function windsRound(rings, x, y) {
  let w = 0, n = 0;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i, i += 1) {
    const [a, b] = [r[j], r[i]];
    if (a[1] > y !== b[1] > y && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) { n += 1; w += b[1] > a[1] ? 1 : -1; }
  }
  return { w, n };
}
/** for each run of a filled path: is the drawing filled just inside of it */
function filledIn(runs, evenodd) {
  if (runs.length === 1) return [true];
  const rings = runs.map((r) => r.items.flatMap((q) => pointsOn(q, q.curve || q.c ? 16 : 1)));
  return rings.map((ring) => {
    tick();
    let n = 0;
    for (let i = 0; i < ring.length; i += 1) { const p = ring[i], q = ring[(i + 1) % ring.length], o = ring[(n + 1) % ring.length]; if (Math.hypot(q[0] - p[0], q[1] - p[1]) > Math.hypot(o[0] - ring[n][0], o[1] - ring[n][1])) n = i; }
    const [p, q] = [ring[n], ring[(n + 1) % ring.length]], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, area = ring.reduce((s, a, i) => { const b = ring[(i + 1) % ring.length]; return s + a[0] * b[1] - a[1] * b[0]; }, 0);
    const s = Math.sign(area) * L * 1e-3, w = windsRound(rings, (p[0] + q[0]) / 2 - (q[1] - p[1]) / L * s, (p[1] + q[1]) / 2 + (q[0] - p[0]) / L * s);
    return evenodd ? w.n % 2 === 1 : w.w !== 0;
  });
}

// ------------------------------------------------------------------ all of it
const GROUPS = new Set(['svg', 'g', 'a', 'switch', 'symbol']), SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const AUTO = /^(?:g|group|layer|path|svgid|use|id)?[-_ ]*\d[\d_-]*$/i;           // a name that no person gave
const LEFT = { image: 'picture', foreignObject: 'embedded page', textPath: 'text' };
/** the place a viewBox gives what is in it: into a window w by h at x, y */
function windowOf(a, box, w, h) {
  if (!box) return SAME;
  let [kx, ky] = [w / box[2], h / box[3]];
  const how = String(a.preserveAspectRatio || 'xMidYMid');
  if (how.includes('none')) return [kx, 0, 0, ky, -box[0] * kx, -box[1] * ky];
  kx = ky = how.includes('slice') ? Math.max(kx, ky) : Math.min(kx, ky);
  const share = (m) => (m === 'Min' ? 0 : m === 'Max' ? 1 : 0.5), [, mx, my] = /x(Min|Mid|Max)Y(Min|Mid|Max)/.exec(how) || [0, 'Mid', 'Mid'];
  return [kx, 0, 0, ky, (w - box[2] * kx) * share(mx) - box[0] * kx, (h - box[3] * ky) * share(my) - box[1] * ky];
}
const boxIn = (e) => { const v = numbersIn(e.a.viewBox); return v.length === 4 && v[2] > 0 && v[3] > 0 ? v : null; };

/** What an SVG file has drawn: see above */
export function parseSvg(input) {
  until = Date.now() + LIMIT.ms;
  const top = elementsOf(typeof input === 'string' ? input : textOf(input)), root = (function look(list, deep) { for (const e of list) { if (e.name === 'svg') return e; const q = deep < 4 && look(e.kids, deep + 1); if (q) return q; } return null; }(top.kids, 0));
  if (!root) throw new Error(NONE);
  const paths = [], texts = [], notes = [], left = new Map(), byId = new Map();
  let sheets = '', n = 0, points = 0, bad = 0, clipped = 0, hidden = 0;
  for (const todo = [root]; todo.length;) { const e = todo.pop(); tick(); if (e.a.id && !byId.has(e.a.id)) byId.set(e.a.id, e); if (e.name === 'style' && sheets.length < 2e6) sheets += `${e.text}\n`; for (const k of e.kids) todo.push(k); }
  const rules = rulesOf(sheets);

  // how big it is: numbers of the viewBox are the drawing's; its width says how big one is
  const box = boxIn(root), wide = lengthIn(/%/.test(root.a.width || '%') ? null : root.a.width, 0), high = lengthIn(/%/.test(root.a.height || '%') ? null : root.a.height, 0), known = wide > 0 || high > 0;
  const size = [wide || (high && box ? high * box[2] / box[3] : box ? box[2] : 0), high || (wide && box ? wide * box[3] / box[2] : box ? box[3] : 0)];
  const V = box && size[0] > 0 && size[1] > 0 ? windowOf(root.a, box, ...size) : SAME, k = V[0] || 1;
  const page = size[0] > 0 && size[1] > 0 ? [size[0] / k, size[1] / k] : null, H = page ? page[1] : 0;
  const start = times([1 / k, 0, 0, -1 / k, 0, H], V);              // Y up, the page's lower left corner at X0 Y0

  const styleOf = (e, was) => {
    const { display: _d, opacity: _o, 'clip-path': _c, mask: _m, ...look } = was;
    for (const key of LOOKS) if (e.a[key] !== undefined) look[key] = e.a[key].trim();
    if (rules.size) for (const s of ['*', e.name, ...String(e.a.class || '').split(/\s+/).filter(Boolean).map((c) => `.${c}`), `#${e.a.id}`]) if (rules.has(s)) for (const [key, v] of Object.entries(rules.get(s))) if (v !== 'inherit') look[key] = v;
    if (e.a.style) for (const [key, v] of Object.entries(pairsIn(e.a.style))) if (v !== 'inherit') look[key] = v;
    return look;
  };
  const fine = (v) => Number.isFinite(v) && Math.abs(v) < 1e8, good = (q) => (q.curve ? q.curve.points : [q.p, q.q, q.c, q.u, q.v]).every((p) => !p || p.every(fine)) && (!q.c || (fine(q.t0) && fine(q.t1)));
  const add = (items, more) => { if ((points += items.length) > LIMIT.points) throw many(LIMIT.points, 'points'); paths.push({ items, z: 0, aside: false, ...more }); };
  const walk = (e, M, was, layer, window, deep) => {
    tick();
    if (!GROUPS.has(e.name) && !SHAPES.has(e.name) && e.name !== 'use' && e.name !== 'text' && !LEFT[e.name]) return;
    if ((n += 1) > LIMIT.items) throw many(LIMIT.items, 'shapes');
    const look = styleOf(e, was);
    if (look.display === 'none' || Number(look.opacity) === 0) { if (e !== root && e.name !== 'text') hidden += 1; return; }
    if ((look['clip-path'] || 'none') !== 'none' || (look.mask || 'none') !== 'none') clipped += 1;
    if (e.a.transform) M = times(M, placeOf(e.a.transform));
    if (e.name === 'text' || LEFT[e.name]) {
      const say = (q, k = 0) => (k > 20 ? '' : `${q.text} ${q.kids.map((x) => say(x, k + 1)).join(' ')}`), what = LEFT[e.name] || 'text';
      left.set(what, (left.get(what) || 0) + 1);
      if (what === 'text' && texts.length < 500) texts.push(say(e).replace(/\s+/g, ' ').trim().slice(0, 400));
      return;
    }
    // a group that is a layer has a name that somebody gave it: it may say how deep
    if (e.name === 'g' && deep < 4) { const own = e.a['inkscape:label'] || e.a['serif:id'] || e.a['data-name'] || (AUTO.test(e.a.id || '') ? '' : e.a.id); if (own) layer = own.replace(/_x([0-9A-F]{2})_/g, (_a, h) => String.fromCharCode(parseInt(h, 16))).slice(0, 200); }
    if (e.name === 'use') {
      const what = /^#/.test(e.a.href || '') ? byId.get(e.a.href.slice(1)) : null, x = lengthIn(e.a.x, 0, window[0]), y = lengthIn(e.a.y, 0, window[1]);
      if (!what) { left.set('link', (left.get('link') || 0) + 1); return; }
      if (deep >= LIMIT.deep) throw new Error(`The drawing has copies inside copies, more than ${LIMIT.deep} deep`);
      let P = times(M, [1, 0, 0, 1, x, y]);
      const own = what.name === 'symbol' && boxIn(what);
      if (own) P = times(P, windowOf(what.a, own, lengthIn(e.a.width, own[2], window[0]), lengthIn(e.a.height, own[3], window[1])));
      walk(what, P, look, layer, window, deep + 1);
      return;
    }
    if (GROUPS.has(e.name)) {
      if (e.name === 'svg' && e !== root) {
        const own = boxIn(e), w = lengthIn(e.a.width, window[0], window[0]), h = lengthIn(e.a.height, window[1], window[1]);
        M = times(times(M, [1, 0, 0, 1, lengthIn(e.a.x, 0, window[0]), lengthIn(e.a.y, 0, window[1])]), windowOf(e.a, own, w, h));
        window = own ? [own[2], own[3]] : [w, h];
      }
      for (const kid of e.kids) if (kid.name !== 'symbol') walk(kid, M, look, layer, window, deep + (e.name === 'g' ? 0.25 : 1));
      return;
    }
    if (look.visibility === 'hidden' || look.visibility === 'collapse') { hidden += 1; return; }
    const { runs, bad: broken } = shapeOf(e, window), name = e.a['inkscape:label'] || layer;
    if (broken) bad += 1;
    const seen = (key) => Number(look[`${key}-opacity`] ?? 1) > 0, paint = String(look.fill ?? 'black').trim().toLowerCase(), fills = paint !== 'none' && paint !== 'transparent' && seen('fill') && e.name !== 'line';
    const drawn = inkOf(look.stroke, look) && seen('stroke') && lengthIn(look['stroke-width'], 1) > 0;
    const mine = runs.map((r) => ({ ...r, items: r.items.map((q) => moved(M, q)) })).filter((r) => { const ok = r.items.every(good); if (!ok) bad += 1; return ok; });
    if (fills) {
      const shut = mine.map((r) => { const a = r.closed ? null : ends(r.items); return { ...r, items: a && Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) > 0 ? [...r.items, straight(a[1], a[0])] : r.items }; }).filter((r) => r.items.length > 1 || r.items[0].c || r.items[0].curve);
      const ink = inkOf(look.fill ?? 'black', look), full = filledIn(shut, look['fill-rule'] === 'evenodd');
      shut.forEach((r, i) => add(r.items, { closed: true, layer: name, ink: full[i] ? ink : '', evenodd: look['fill-rule'] === 'evenodd' }));
      // (a line that no area comes of, drawn with the fill nobody took off)
      if (!drawn) return;
      for (const r of mine) if (r.items.length === 1 && !r.closed && !r.items[0].c && !r.items[0].curve) add(r.items, { closed: false, layer: name });
    } else if (drawn) for (const r of mine) add(r.items, { closed: r.closed, layer: name });
    else hidden += 1;
  };
  walk(root, start, {}, '', box ? [box[2], box[3]] : size, 0);

  const say = (text, warn = false) => notes.push({ text, warn }), count = (v, one, more = `${one}s`) => `${v} ${v === 1 ? one : more}`;
  if (texts.length) say(`Left out: ${count(left.get('text'), 'text')} that ${left.get('text') === 1 ? 'is' : 'are'} not drawn as outlines (${texts.filter(Boolean).slice(0, 4).map((t) => `"${plain(t).slice(0, 30)}"`).join(', ')}). Turn ${left.get('text') === 1 ? 'it' : 'them'} into paths in the drawing program to have ${left.get('text') === 1 ? 'it' : 'them'} cut`, true);
  left.delete('text');
  if (left.size) say(`Left out: ${[...left].map(([what, v]) => (what === 'link' ? `${count(v, 'thing')} that ${v === 1 ? 'is' : 'are'} not in the file` : count(v, what))).join(', ')}`, true);
  if (bad) say(`${count(bad, 'shape')} could not be read to the end`, true);
  if (clipped) say(`${count(clipped, 'shape or group', 'shapes or groups')} with a mask: what that hides is cut all the same`, true);
  if (hidden) say(`Not to be seen in the drawing, and left out: ${count(hidden, 'thing')}`);
  if (!known && paths.length) say('The file does not say how big it is: look at its width, and type the right one', true);
  const inch = (known ? k : 1) / 96, metric = /mm|cm/i.test(`${root.a.width || ''}${root.a.height || ''}`);
  return { svg: true, cut: 0, unit: metric ? 'svgmm' : 'svgin', scales: { svgin: ['inch', inch], svgmm: ['mm', inch * 25.4], inch: ['inch', 1], mm: ['mm', 1] }, metric, page, paths, texts, notes };
}
/** where a run begins and where it ends; null: it is one whole circle */
function ends(items) {
  const end = (q, last) => (q.curve ? q.curve.points.at(last ? -1 : 0) : q.p ? (last ? q.q : q.p) : null), a = end(items[0], false), b = end(items[items.length - 1], true);
  return a && b ? [a, b] : null;
}
