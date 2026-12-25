// sign_text.js - texts in letters that have an outline, for carving with a V tool and for pockets: which fonts there are, where each
// letter of a text stands, what a font lacks, and what of somebody's own font is kept with a part. The same is worked out once more in a
// part's Python (sign_text.py), which makes the shapes that are cut; here it is for the picture and the form. No page here.
//   A font: {cap: how high a capital is, letters: {sign: [how far to the next, outline]}, kern: {two signs: how much further}, name}
import { FONTS } from './sign_fonts.js';
import { linesOf, readFont } from './font_ttf.js';

export const SIGN_FONTS = Object.keys(FONTS);
export const LINE = 1.6;                    // from one line of a text to the next, in capitals' heights
export const MOST_LETTERS = 200;
const own = new Map();                      // the fonts somebody has opened on this page: name -> readFont()'s answer
/** a text as it is laid out: letters with their accents as one sign, no signs that can't be seen */
export const plain = (text) => String(text ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\t\u00a0]/g, ' ').replace(/[\0-\x09\x0b-\x1f\x7f\u200b-\u200f\u2060\ufeff]/g, '').split('\n').map((q) => q.trim()).join('\n').replace(/^\n+|\n+$/g, '');
// signs that look the same, for a font that has only one of them
const LIKE = { '\u02bb': '\u2018', '\u02bc': '\u2019', '\u2019': '\'', '\u2018': '\'', '\u201c': '"', '\u201d': '"', '\u2032': '\'', '\u2033': '"', '\u2010': '-', '\u2011': '-', '\u2212': '-', '\u2013': '-', '\u2014': '-', '\u2300': '\u00d8', '\u2205': '\u00d8', '\u03bc': '\u00b5', '\u00b5': '\u03bc' };
/** writing that goes from the right to the left, or whose letters change with those beside them: that is not laid out here */
export const isOther = (text) => /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u200f\ufb1d-\ufdff\ufe70-\ufefe]/.test(text);
const baseOf = (c) => [...c.normalize('NFD')][0];

/** a letter with all of its outline */
function letterOf(font, sign) {
  const it = Object.hasOwn(font.letters, sign) ? font.letters[sign] : null, from = it && it[1][0] === '=' ? [...it[1]][1] : '';
  return !it ? null : from ? [it[0], letterOf(font, from)[1] + it[1].slice(1 + from.length)] : it;
}
const kernOf = (font, a, b) => font.kern[a + b] ?? font.kern[baseOf(a) + baseOf(b)] ?? 0;
/** where the letters of a text stand: {letters: [{sign, x, y, path}] in the font's units from the middle of the text, box: [x0, y0, x1, y1], missing: [signs]} */
export function placeLetters(text, font) {
  const out = [], missing = new Set(), lines = plain(text).split('\n'), box = [Infinity, Infinity, -Infinity, -Infinity];
  lines.forEach((line, n) => {
    const row = [], y = ((lines.length - 1) / 2 - n) * LINE * font.cap - font.cap / 2;
    let [x, last, lo, hi] = [0, '', Infinity, -Infinity];
    for (const sign of line) {
      const it = letterOf(font, sign);
      if (!it) { missing.add(/\p{M}/u.test(sign) ? last + sign : sign); continue; }
      if (last) x += kernOf(font, last, sign);
      const pts = linesOf(it[1]).flatMap((l) => [l.at, ...l.to.flatMap((q) => (q.length > 2 ? [q.slice(0, 2), q.slice(2)] : [q]))]);
      for (const p of pts) { lo = Math.min(lo, x + p[0]); hi = Math.max(hi, x + p[0]); box[1] = Math.min(box[1], y + p[1]); box[3] = Math.max(box[3], y + p[1]); }
      if (pts.length) row.push({ sign, x, y, path: it[1] });
      x += it[0];
      last = sign;
    }
    if (!row.length) return;
    // each line in the middle of what is seen of it
    const off = -(lo + hi) / 2;
    for (const q of row) q.x += off;
    out.push(...row);
    box[0] = Math.min(box[0], lo + off);
    box[2] = Math.max(box[2], hi + off);
  });
  return { letters: out, box: out.length ? box : [0, 0, 0, 0], missing: [...missing] };
}
/** a laid out text as one SVG path; k: a font unit on the picture, whose y goes down */
export function pathOfLetters({ letters }, k) {
  const n = (v) => String(+v.toFixed(2)), at = (q, x, y) => `${n((q.x + x) * k)} ${n(-(q.y + y) * k)}`;
  return letters.map((q) => linesOf(q.path).map((l) => `M${at(q, ...l.at)}${l.to.map((p) => (p.length > 2 ? `Q${at(q, p[0], p[1])} ${at(q, p[2], p[3])}` : `L${at(q, ...p)}`)).join('')}Z`).join('')).join('');
}

// ------------------------------------------------------------------ somebody's own font
/** A font file from this computer: it can be used by its name as long as the page is open. -> its name; throws with words for the page */
export function openFont(bytes) {
  const font = readFont(bytes), name = SIGN_FONTS.includes(font.name) ? `${font.name} own` : font.name;
  if (![...'AEHOaeno0'].some((c) => { const it = font.letter(c); return it && it[1]; })) throw new Error('There are no letters in this font that can be read');
  own.set(name, font);
  return name;
}
/** a letter of an opened font, or one that looks the same (a font without a space has one all the same) */
const readLetter = (font, sign) => { for (let c = sign, n = 0; c && n < 3; c = LIKE[c], n++) { const it = font.letter(c); if (it) return it; } return sign === ' ' ? [0.4 * font.cap, ''] : null; };
/** the letters of a font as they are kept with a part: those of these texts, from the opened font, else as they were kept before (kept) */
export function keepLetters(name, texts, kept = null) {
  const font = own.get(name), signs = [...new Set([...texts.map(plain).join('').replace(/\n/g, '')])].slice(0, 400), out = { name, cap: font ? font.cap : kept ? kept.cap : 1000, letters: {}, kern: {} };
  for (const c of signs) { const it = font ? readLetter(font, c) : kept && letterOf(kept, c); if (it) out.letters[c] = [Math.round(it[0] * 10) / 10, it[1]]; }
  if (!font) { if (kept) for (const [two, v] of Object.entries(kept.kern)) if ([...two].every((c) => signs.includes(c))) out.kern[two] = v; } else for (const a of signs) for (const b of signs) { const v = Math.round(font.kern(a, b)); if (Math.abs(v) > font.cap / 200) out.kern[a + b] = v; }
  return out;
}
export const isOpen = (name) => own.has(name);
/** what is kept of a font, from a script or the browser's store, looked through before it is used; null: it is none */
export function keptFont(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string' || !raw.name.trim() || !(raw.cap > 0 && raw.cap < 1e5) || !raw.letters || typeof raw.letters !== 'object') return null;
  const out = { name: raw.name.slice(0, 60), cap: raw.cap, letters: {}, kern: {} }, far = (v) => typeof v === 'number' && Math.abs(v) < 1e5;
  for (const [c, it] of Object.entries(raw.letters).slice(0, 1000)) if ([...c].length === 1 && Array.isArray(it) && far(it[0]) && typeof it[1] === 'string' && it[1].length < 2e5 && /^[-mlqtz\d. ]*$/.test(it[1])) out.letters[c] = [it[0], it[1]];
  for (const [two, v] of Object.entries(raw.kern && typeof raw.kern === 'object' ? raw.kern : {}).slice(0, 20000)) if ([...two].length === 2 && far(v)) out.kern[two] = v;
  return out;
}
/** the font of this name: one that comes with the console, one that was opened (with the letters of this text), or what is kept of one; null: there is none */
export function fontCalled(name, text, kept) {
  if (Object.hasOwn(FONTS, name)) return { name, ...FONTS[name] };
  return own.has(name) || kept ? keepLetters(name, [text], kept) : null;
}
