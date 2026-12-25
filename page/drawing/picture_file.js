// picture_file.js - what a picture of a paper has to be, before anything is drawn: how many dots it gets, on which paper a sheet goes, what its file is called, and
// its size on paper written into the file (pHYs in a PNG, the JFIF density in a JPG), so that it prints as big as the paper it shows. Pure functions: no page here (test_picture.mjs).
// The drawing is done in picture_draw.js, the buttons are in next_pictures.js.

export const DRAWING_DOTS = 300, SHEET_DOTS = 200, JPG_QUALITY = 0.92;        // dots an inch
export const TYPES = { png: 'image/png', jpg: 'image/jpeg' };
/** the papers a sheet is laid out on, in inches, upright; margin: what a browser leaves free all round when the page asks for nothing else (measured on what it prints) */
export const PAPERS = { letter: { w: 8.5, h: 11, margin: 0.385 }, a4: { w: 210 / 25.4, h: 297 / 25.4, margin: 0.38 } };
/** 96 to the inch: the pixels in which a browser lays a page out */
export const CSS = 96;

/** NAME-drawing.png, NAME-drawing-revB.jpg, NAME-setup-2.png. o: {rev, page: from 1, pages}; a single page has no number */
export function pictureName(name, what, type, o = {}) {
  const plain = (s) => String(s ?? '').replace(/[\u0000-\u001f\\/:*?"<>|\s]+/g, '_').replace(/^[._]+|[._]+$/g, '').slice(0, 80), rev = plain(o.rev).replace(/^rev(ision)?[-_.]*(?=.)/i, '');
  return `${plain(name) || 'part'}-${what}${rev ? `-rev${rev}` : ''}${o.pages > 1 ? `-${o.page}` : ''}.${type}`;
}

/** How big a canvas may be here, in dots: {most: all of them, side}. A phone refuses more than 4096 x 4096 without a word, and has not much room besides. nav: the browser's navigator */
export function roomFor(nav = {}) {
  const ua = String(nav.userAgent || ''), phone = /iPhone|iPad|iPod|Android/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);      // (an iPad says it is a Macintosh)
  return phone ? { most: 4096 * 4096, side: 8192 } : { most: 1.2e8, side: 16000 };
}
/** The dots of a picture of w x h inches: {w, h, dots: an inch, less: fewer than asked for, for want of room} */
export function dotsOf(w, h, dots, room) {
  const most = Math.min(dots, Math.sqrt(room.most / (w * h)), room.side / Math.max(w, h)), less = most < dots, use = less ? Math.floor(most) : dots;
  return { w: Math.round(w * use), h: Math.round(h * use), dots: use, less };
}

// ------------------------------------------------------------------ its size on paper, in the file
let TABLE = null;
/** the check sum of a PNG's pieces */
export function crc32(bytes) {
  TABLE ||= Uint32Array.from({ length: 256 }, (_v, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const join = (...parts) => { const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const four = (v) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
function pngDots(b, dots) {
  const metre = four(Math.round(dots / 0.0254)), body = Uint8Array.from([0x70, 0x48, 0x59, 0x73, ...metre, ...metre, 1]), piece = join(Uint8Array.from([0, 0, 0, 9]), body, Uint8Array.from(four(crc32(body)))), out = [b.subarray(0, 8)];
  for (let at = 8; at + 12 <= b.length;) {
    const size = ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0, kind = String.fromCharCode(...b.subarray(at + 4, at + 8)), end = at + 12 + size;
    if (kind !== 'pHYs') out.push(b.subarray(at, end));
    if (kind === 'IHDR') out.push(piece);
    at = end;
  }
  return join(...out);
}
function jpgDots(b, dots) {
  const d = [Math.round(dots) >> 8, Math.round(dots) & 255], jfif = b[2] === 0xff && b[3] === 0xe0 && String.fromCharCode(...b.subarray(6, 10)) === 'JFIF';
  if (!jfif) return join(b.subarray(0, 2), Uint8Array.from([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, ...d, ...d, 0, 0]), b.subarray(2));
  const out = b.slice();
  out.set([1, ...d, ...d], 13);              // 1: dots an inch
  return out;
}
/** The bytes of a PNG or a JPG with its dots an inch in it; anything else comes back as it is */
export function withDots(bytes, dots) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return pngDots(bytes, dots);
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? jpgDots(bytes, dots) : bytes;
}

// ------------------------------------------------------------------ a page as it prints
/** the end of the { } that begins at i */
function closing(css, i) { let deep = 0; for (let k = i; k < css.length; k++) { if (css[k] === '{') deep += 1; else if (css[k] === '}' && (deep -= 1) === 0) return k; } return css.length; }
/** The style of a page as the printer gets it: what is only for paper always holds, what is only for a screen or a narrow window never. Each page becomes a column of one wide window, so a new page is a new column */
export function printedCss(css) {
  let out = '', at = 0;
  for (const m of css.matchAll(/@media\s*([^{]+)\{/g)) {
    if (m.index < at) continue;
    const from = m.index + m[0].length - 1, to = closing(css, from);
    out += css.slice(at, m.index) + (/\bprint\b/.test(m[1]) ? css.slice(from + 1, to) : '');
    at = to + 1;
  }
  return (out + css.slice(at)).replace(/(break-(?:before|after)\s*:\s*)page\b/g, '$1column');
}
export const printedHtml = (html) => html.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/g, (_m, a, css, z) => a + printedCss(css) + z);

/** Where a page's text goes, in CSS pixels. pad: what the page keeps free inside its margins, widest: what it is held to -> {wide: of a column, high, gap: between two, left, top: of the first letter on the paper} */
export function columnsOf(paper, pad = 0, widest = Infinity) {
  const wide = Math.min(widest, (paper.w - 2 * paper.margin) * CSS - 2 * pad);
  return { wide, high: (paper.h - 2 * paper.margin) * CSS, gap: 2 * pad + 80, left: paper.margin * CSS + pad, top: paper.margin * CSS };
}
/** a place in that wide window, counted from the first column's corner -> {page: from 0, x, y: on its paper} */
export function onPaper(x, y, c) { const page = Math.max(0, Math.floor((x + c.gap / 2) / (c.wide + c.gap))); return { page, x: x - page * (c.wide + c.gap) + c.left, y: y + c.top }; }
/** the part of a picture that shows when it fills a box of another shape: {x, y, w, h} in its own pixels */
export function covering(iw, ih, w, h) { const k = Math.max(w / iw, h / ih), a = w / k, b = h / k; return { x: (iw - a) / 2, y: (ih - b) / 2, w: a, h: b }; }
