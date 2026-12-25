// font_ttf.js - reads a font file from somebody's computer, for letters that are carved or cut as pockets: TrueType outlines (.ttf,
// .ttc, and .otf files that have them). What there is of a letter: its outline as an SVG path in the font's units, how far it is to
// the next one, and the font's own kerning. A font from the internet is only data here: nothing in it is run (its hinting programs are
// left alone), every place in the file is looked at before it is read, and every list has an end. How a text is laid out: sign_text.js.
//   readFont(bytes) -> {name, cap: how high a capital is, unit, has(sign), letter(sign): [how far to the next, path] or null, kern(a, b)}
// It throws an Error with words for the page when the file is no such font. No page here (test_letters.mjs).

const MOST = { bytes: 40e6, tables: 200, points: 20000, contours: 2000, parts: 64, deep: 6, segments: 40000, lookups: 400 };
const DAMAGED = 'This font file is damaged';
const fail = (text) => { throw new Error(text); };

export function readFont(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length > MOST.bytes) fail('That font file is too big: 40 MB at most');
  if (bytes.length < 12) fail('That is not a font file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), size = bytes.length;
  const need = (at, n) => { if (!(at >= 0) || at + n > size) fail(DAMAGED); };
  const u8 = (at) => { need(at, 1); return view.getUint8(at); }, u16 = (at) => { need(at, 2); return view.getUint16(at); }, i16 = (at) => { need(at, 2); return view.getInt16(at); }, u32 = (at) => { need(at, 4); return view.getUint32(at); };
  const tagAt = (at) => String.fromCharCode(u8(at), u8(at + 1), u8(at + 2), u8(at + 3));

  // ------------------------------------------------------------------ what is where
  let start = 0, kind = tagAt(0);
  if (kind === 'ttcf') { start = u32(12); kind = tagAt(start); }         // (several fonts in one file: the first one)
  if (/^wOF/.test(kind)) fail('This is a web font (.woff): take the .ttf file of the same font');
  if (!['\0\x01\0\0', 'true', 'OTTO'].includes(kind)) fail('That is not a font file: take a .ttf or .otf file');
  const tables = new Map();
  for (let i = 0, n = Math.min(u16(start + 4), MOST.tables); i < n; i++) {
    const at = start + 12 + 16 * i, off = u32(at + 8), len = u32(at + 12);
    if (off + len <= size) tables.set(tagAt(at), { off, len });          // (one that lies outside of the file is not there)
  }
  if (!tables.has('glyf') || !tables.has('loca')) fail(tables.has('CFF ') || tables.has('CFF2') || kind === 'OTTO' ? 'The letters in this font are drawn in another way (PostScript outlines, CFF), which can\'t be read here: take a font with TrueType outlines, as most .ttf files have' : DAMAGED);
  const table = (tag) => tables.get(tag) || fail(DAMAGED);
  const head = table('head').off, unit = u16(head + 18), longLoca = i16(head + 50) === 1, glyphs = u16(table('maxp').off + 4), { off: loca, len: locaLen } = table('loca'), { off: glyf, len: glyfLen } = table('glyf');
  if (unit < 16 || unit > 16384 || !glyphs) fail(DAMAGED);
  const hmtx = table('hmtx').off, hmtxEnd = hmtx + table('hmtx').len, metrics = Math.max(1, u16(table('hhea').off + 34));
  const advance = (g) => { const at = hmtx + 4 * Math.min(g, metrics - 1); return at + 2 <= hmtxEnd ? u16(at) : unit / 2; };

  // ------------------------------------------------------------------ which sign is which letter
  const { find, symbol } = signs();
  function signs() {
    const at = table('cmap').off, all = [];
    for (let i = 0, n = Math.min(u16(at + 2), 100); i < n; i++) { const p = u16(at + 4 + 8 * i), e = u16(at + 6 + 8 * i), off = at + u32(at + 8 + 8 * i); if (off + 8 > size) continue; const format = u16(off); if (format === 4 || format === 12) all.push({ off, format, symbol: p === 3 && e === 0, rank: (format === 12 ? 4 : 2) + (p === 3 && e !== 0 ? 1 : p === 0 ? 0 : -3) }); }
    const best = all.sort((a, b) => b.rank - a.rank)[0];
    if (!best) fail('This font doesn\'t say which letter is which: take another one');
    const { off, format } = best;
    if (format === 12) {
      const n = Math.min(u32(off + 12), MOST.segments, Math.floor((size - off - 16) / 12));
      // (looked for in the middle, as they are in order)
      return { symbol: best.symbol, find: (c) => { for (let lo = 0, hi = n - 1; lo <= hi;) { const m = (lo + hi) >> 1, g = off + 16 + 12 * m, a = u32(g), b = u32(g + 4); if (c < a) hi = m - 1; else if (c > b) lo = m + 1; else return u32(g + 8) + c - a; } return 0; } };
    }
    const n = Math.min(u16(off + 6) >> 1, MOST.segments), ends = off + 14, starts = ends + 2 * n + 2, deltas = starts + 2 * n, offsets = deltas + 2 * n;
    return { symbol: best.symbol, find: (c) => {
      if (c > 0xFFFF) return 0;
      for (let i = 0; i < n; i++) {
        if (u16(ends + 2 * i) < c) continue;
        const a = u16(starts + 2 * i), r = u16(offsets + 2 * i);
        if (a > c) return 0;
        const g = r ? u16(offsets + 2 * i + r + 2 * (c - a)) : c;
        return g || !r ? (g + u16(deltas + 2 * i)) & 0xFFFF : 0;
      }
      return 0;
    } };
  }
  const indexOf = (sign) => { const c = sign.codePointAt(0); let g = 0; try { g = find(c) || (symbol && c < 256 ? find(0xF000 + c) : 0); } catch { /* a table that ends too soon */ } return g < glyphs ? g : 0; };

  // ------------------------------------------------------------------ outlines
  /** where a letter's outline is in the file: [from, to]; the same: it has none, as a space */
  function placeOf(g) {
    const at = longLoca ? loca + 4 * g : loca + 2 * g, wide = longLoca ? 8 : 4;
    if (at + wide > loca + locaLen) fail(DAMAGED);
    const [a, b] = longLoca ? [u32(at), u32(at + 4)] : [2 * u16(at), 2 * u16(at + 2)];
    if (a > b || b > glyfLen) fail(DAMAGED);
    return [glyf + a, glyf + b];
  }
  /** its closed lines, each a list of points {x, y, on}. budget: what one letter may have, with all it is put together from */
  function contoursOf(g, budget, deep = 0) {
    if (g >= glyphs || deep > MOST.deep) fail(DAMAGED);
    const [from, to] = placeOf(g);
    if (to - from < 10) return [];
    const n = i16(from);
    let at = from + 10;
    if (n >= 0) {
      if ((budget.contours -= n) < 0) fail(DAMAGED);
      const ends = Array.from({ length: n }, (_v, i) => u16(at + 2 * i)), count = n ? ends[n - 1] + 1 : 0;
      if (ends.some((e, i) => i && e < ends[i - 1]) || (budget.points -= count) < 0) fail(DAMAGED);
      at += 2 * n;
      at += 2 + u16(at);                         // (the hinting program is passed over)
      const flags = [];
      while (flags.length < count) { const f = u8(at++); flags.push(f); if (f & 8) for (let r = u8(at++); r > 0 && flags.length < count; r--) flags.push(f); }
      const row = (short, same) => { let v = 0; return flags.map((f) => { if (f & short) { const d = u8(at++); v += f & same ? d : -d; } else if (!(f & same)) { v += i16(at); at += 2; } return v; }); };
      const xs = row(2, 16), ys = row(4, 32), out = [];
      let first = 0;
      for (const e of ends) { if (e >= first) out.push(Array.from({ length: e + 1 - first }, (_v, i) => ({ x: xs[first + i], y: ys[first + i], on: !!(flags[first + i] & 1) }))); first = e + 1; }
      return out;
    }
    // put together from others: a letter and its accent
    const out = [];
    for (let more = true; more;) {
      if (--budget.parts < 0) fail(DAMAGED);
      const f = u16(at), part = u16(at + 2), wide = f & 1;
      const [p, q] = wide ? (f & 2 ? [i16(at + 4), i16(at + 6)] : [u16(at + 4), u16(at + 6)]) : f & 2 ? [view.getInt8((need(at + 4, 2), at + 4)), view.getInt8(at + 5)] : [u8(at + 4), u8(at + 5)];
      at += wide ? 8 : 6;
      let [a, b, c, d] = [1, 0, 0, 1];
      const share = () => { const v = i16(at) / 16384; at += 2; return v; };
      if (f & 8) a = d = share(); else if (f & 0x40) { a = share(); d = share(); } else if (f & 0x80) { a = share(); b = share(); c = share(); d = share(); }
      const its = contoursOf(part, budget, deep + 1).map((l) => l.map((o) => ({ x: a * o.x + c * o.y, y: b * o.x + d * o.y, on: o.on })));
      let [dx, dy] = [p, q];
      if (!(f & 2)) { const [u, v] = [out.flat()[p], its.flat()[q]]; if (!u || !v) fail(DAMAGED); [dx, dy] = [u.x - v.x, u.y - v.y]; } else if (f & 0x800) [dx, dy] = [p * Math.hypot(a, b), q * Math.hypot(c, d)];
      out.push(...its.map((l) => l.map((o) => ({ x: o.x + dx, y: o.y + dy, on: o.on }))));
      more = !!(f & 0x20);
    }
    return out;
  }
  const known = new Map();
  /** a sign as [how far it is to the next one, its outline as an SVG path, y up]; null: the font has no such sign, or it is damaged */
  function letter(sign) {
    if (!known.has(sign)) {
      const g = indexOf(sign);
      let it = null;
      if (g) try { it = [advance(g), pathOf(contoursOf(g, { points: MOST.points, contours: MOST.contours, parts: MOST.parts }))]; } catch { /* only this letter is lost */ }
      known.set(sign, it);
    }
    return known.get(sign);
  }

  // ------------------------------------------------------------------ kerning: how much nearer two letters stand
  const pairs = kernTable(), lookups = placing();
  function kernTable() {
    const t = tables.get('kern'), out = [];
    if (!t) return out;
    try {
      const old = u16(t.off) === 0, n = Math.min(old ? u16(t.off + 2) : u32(t.off + 4), 50);
      for (let i = 0, at = t.off + (old ? 4 : 8); i < n; i++) {
        const len = old ? u16(at + 2) : u32(at), cover = u16(at + 4), body = at + (old ? 6 : 8);
        if (old ? (cover >> 8) === 0 && (cover & 7) === 1 : (cover & 0xE0FF) === 0) out.push({ at: body + 8, n: Math.min(u16(body), Math.floor((size - body - 8) / 6)) });
        if (len < 6) break;
        at += len;
      }
    } catch { /* then without */ }
    return out;
  }
  /** the places of the font's lists of pairs in its GPOS table: one list a lookup */
  function placing() {
    const t = tables.get('GPOS'), out = [];
    let left = MOST.lookups;                   // (of all of them together: each pair of letters may be looked for in every one)
    if (!t) return out;
    try {
      const features = t.off + u16(t.off + 6), list = t.off + u16(t.off + 8), use = new Set(), count = u16(list);
      for (let i = 0, n = Math.min(u16(features), 2000); i < n; i++) { const at = features + 2 + 6 * i; if (tagAt(at) !== 'kern') continue; const f = features + u16(at + 4); for (let k = 0, m = Math.min(u16(f + 2), 200); k < m; k++) use.add(u16(f + 4 + 2 * k)); }
      for (const i of [...use].sort((a, b) => a - b).slice(0, MOST.lookups)) {
        if (i >= count) continue;
        const at = list + u16(list + 2 + 2 * i), type = u16(at), subs = [];
        for (let k = 0, n = Math.min(u16(at + 4), left); k < n; k++) { let s = at + u16(at + 6 + 2 * k), kind1 = type; if (type === 9) { kind1 = u16(s + 2); s += u32(s + 4); } if (kind1 === 2) { subs.push(s); left -= 1; } }
        if (subs.length) out.push(subs);
      }
    } catch { /* then without */ }
    return out;
  }
  function covered(at, g) {
    const format = u16(at), n = u16(at + 2);
    for (let lo = 0, hi = n - 1; lo <= hi;) {
      const m = (lo + hi) >> 1;
      if (format === 1) { const v = u16(at + 4 + 2 * m); if (g === v) return m; if (g < v) hi = m - 1; else lo = m + 1; } else { const r = at + 4 + 6 * m; if (g < u16(r)) hi = m - 1; else if (g > u16(r + 2)) lo = m + 1; else return u16(r + 4) + g - u16(r); }
    }
    return -1;
  }
  function classOf(at, g) {
    if (u16(at) === 1) { const i = g - u16(at + 2); return i >= 0 && i < u16(at + 4) ? u16(at + 6 + 2 * i) : 0; }
    for (let lo = 0, hi = u16(at + 2) - 1; lo <= hi;) { const m = (lo + hi) >> 1, r = at + 4 + 6 * m; if (g < u16(r)) hi = m - 1; else if (g > u16(r + 2)) lo = m + 1; else return u16(r + 4); }
    return 0;
  }
  const bits = (v) => { let n = 0; for (let i = 0; i < 16; i++) n += (v >> i) & 1; return n; };
  function pairOf(s, a, b) {
    const index = covered(s + u16(s + 2), a), f1 = u16(s + 4), f2 = u16(s + 6), wide = 2 * (bits(f1) + bits(f2)), along = 2 * bits(f1 & 3), value = (at) => (f1 & 4 ? i16(at + along) : 0);
    if (index < 0) return null;
    if (u16(s) === 1) {
      if (index >= u16(s + 8)) return null;
      const set = s + u16(s + 10 + 2 * index);
      for (let lo = 0, hi = u16(set) - 1; lo <= hi;) { const m = (lo + hi) >> 1, r = set + 2 + m * (2 + wide), v = u16(r); if (b === v) return value(r + 2); if (b < v) hi = m - 1; else lo = m + 1; }
      return null;
    }
    if (u16(s) !== 2) return null;
    const c1 = classOf(s + u16(s + 8), a), c2 = classOf(s + u16(s + 10), b), n2 = u16(s + 14);
    return c1 < u16(s + 12) && c2 < n2 ? value(s + 16 + wide * (c1 * n2 + c2)) : null;
  }
  /** how much further (mostly less than 0: nearer) b stands from a than usual */
  function kern(a, b) {
    const [g, h] = [indexOf(a), indexOf(b)];
    if (!g || !h) return 0;
    let by = 0;
    try {
      if (lookups.length) { for (const subs of lookups) for (const s of subs) { const v = pairOf(s, g, h); if (v !== null) { by += v; break; } } } else for (const { at, n } of pairs) for (let lo = 0, hi = n - 1, key = g * 65536 + h; lo <= hi;) { const m = (lo + hi) >> 1, v = u32(at + 6 * m); if (key === v) { by += i16(at + 6 * m + 4); break; } if (key < v) hi = m - 1; else lo = m + 1; }
    } catch { by = 0; }
    return Math.abs(by) < 2 * unit ? by : 0;
  }

  // ------------------------------------------------------------------ what it is called, and how high a capital is
  function called() {
    const t = tables.get('name'), found = {}, sure = new Set();
    if (t) try {
      const texts = t.off + u16(t.off + 4);
      for (let i = 0, n = Math.min(u16(t.off + 2), 1000); i < n; i++) {
        const at = t.off + 6 + 12 * i, platform = u16(at), english = platform === 3 && u16(at + 4) === 0x409, id = u16(at + 6), len = Math.min(u16(at + 8), 200), off = texts + u16(at + 10), two = platform !== 1;
        if (![1, 4].includes(id) || off + len > size) continue;
        let s = '';
        for (let k = 0; k + (two ? 1 : 0) < len; k += two ? 2 : 1) s += String.fromCharCode(two ? u16(off + k) : u8(off + k));
        s = s.replace(/[^\p{L}\p{N} .-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
        if (s && (!found[id] || english || (two && !sure.has(id)))) { found[id] = s; if (english) sure.add(id); }
      }
    } catch { /* it has no name then */ }
    return found[4] || found[1] || 'Own font';
  }
  const high = (sign) => { const it = letter(sign); return it && it[1] ? Math.max(...pointsIn(it[1]).map((p) => p[1])) : 0; };
  const cap = high('H') || high('E') || high('A') || high('0') || Math.round(0.7 * unit);
  return { name: called(), unit, cap: cap > 0.05 * unit && cap < 8 * unit ? cap : Math.round(0.7 * unit), has: (sign) => !!letter(sign), letter, kern };
}

// ------------------------------------------------------------------ outlines as SVG paths: "m", "l", "q" and "t", all from the point before
const tenth = (v) => Math.round(v * 10) / 10;
/** closed lines of points {x, y, on} as a path; between two that are not on the outline lies one in the middle that is */
export function pathOf(contours) {
  let out = '', at = [0, 0];
  const put = (cmd, ...points) => { let s = ''; for (const [x, y] of points) for (const v of [tenth(x - at[0]), tenth(y - at[1])]) s += (s && v >= 0 ? ' ' : '') + String(v + 0); at = points.at(-1).map(tenth); out += cmd + s; };
  for (const list of contours) {
    if (list.length < 2 || list.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y) || Math.abs(p.x) > 1e5 || Math.abs(p.y) > 1e5)) continue;
    const first = list.findIndex((p) => p.on), turned = first < 0 ? [{ x: (list[0].x + list.at(-1).x) / 2, y: (list[0].y + list.at(-1).y) / 2, on: true }, ...list] : [...list.slice(first), ...list.slice(0, first)];
    const pts = [...turned, turned[0]].map((p) => ({ x: tenth(p.x), y: tenth(p.y), on: p.on })), begin = [pts[0].x, pts[0].y];
    if (Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x)) < 1e-6 || Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y)) < 1e-6) continue;          // (only a mark for the hinting)
    put('m', begin);
    for (let i = 1, smooth = false; i < pts.length; i++) {
      const p = pts[i];
      if (p.on) { if (i < pts.length - 1 || Math.hypot(p.x - at[0], p.y - at[1]) > 0.05) put('l', [p.x, p.y]); smooth = false; continue; }
      const n = pts[i + 1], end = n.on ? [n.x, n.y] : [(p.x + n.x) / 2, (p.y + n.y) / 2];
      if (smooth) put('t', end); else put('q', [p.x, p.y], end);
      smooth = !n.on && end.every((v) => tenth(v) === v);                  // (its next control point is then this one, seen from the other side)
      if (n.on) { i += 1; smooth = false; }
    }
    out += 'z';
    at = begin;
  }
  return out;
}
/** such a path as closed lines: [{at: [x, y], to: [[x, y] a straight one, or [control x, control y, x, y]]}] */
export function linesOf(path) {
  const out = [];
  let at = [0, 0], now = null, c = null;
  for (const [, cmd, rest] of String(path).matchAll(/([mlqtz])([^mlqtz]*)/g)) {
    const v = (rest.match(/-?\d+(?:\.\d+)?/g) || []).map(Number), p = (i) => [tenth(at[0] + v[i]), tenth(at[1] + v[i + 1])];
    if (cmd === 'm') { if (v.length < 2) return []; at = p(0); now = { at, to: [] }; out.push(now); c = null; continue; }
    if (cmd === 'z') { if (now) at = now.at; now = c = null; continue; }
    if (!now || v.length < (cmd === 'q' ? 4 : 2)) return [];
    const end = p(cmd === 'q' ? 2 : 0);
    if (cmd === 'l') { now.to.push(end); c = null; } else { c = cmd === 'q' ? p(0) : c ? [2 * at[0] - c[0], 2 * at[1] - c[1]] : at; now.to.push([...c, ...end]); }
    at = end;
  }
  return out;
}
/** all its points, also those that only pull at it */
export const pointsIn = (path) => linesOf(path).flatMap((l) => [l.at, ...l.to.flatMap((q) => (q.length > 2 ? [q.slice(0, 2), q.slice(2)] : [q]))]);
