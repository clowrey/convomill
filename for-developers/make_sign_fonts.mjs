#!/usr/bin/env node
// make_sign_fonts.mjs - makes planner/letters/sign_fonts.js, the fonts for signs that come with the console, from font files. Only the outlines of
// the letters listed here, how wide they are and how they are kerned are taken.
//   node for-developers/make_sign_fonts.mjs LICENSE_TEXT "Sans=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf" "Serif=/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf"
import fs from 'node:fs';
import { linesOf, readFont } from '../planner/letters/font_ttf.js';

const range = (a, b) => Array.from({ length: b - a + 1 }, (_v, i) => String.fromCodePoint(a + i)), PLAIN = range(0x20, 0x7E);
// Latin letters with all their accents, the Hawaiian \u02bbokina, quotes and dashes, and the signs of a shop
const SIGNS = [...PLAIN, ...range(0xA1, 0x17F).filter((c) => !['\u00ad', '\u0149', '\u017f'].includes(c)), ...'\u0218\u0219\u021a\u021b\u1e9e\u02bb\u02bc\u2013\u2014\u2018\u2019\u201a\u201c\u201d\u201e\u2022\u2026\u2032\u2033\u2039\u203a\u20ac\u2122\u2190\u2191\u2192\u2193\u2205\u2212\u2248\u2260\u2264\u2265\u2300\u2605\u2665\u03a9\u03bc'];
/** closed lines as a path that goes on from the point at */
function written(lines, at) {
  const step = (from, p) => p.map((v, i) => +(v - from[i % 2]).toFixed(1) + 0).reduce((s, v) => s + (s && v >= 0 ? ' ' : '') + v, '');
  return lines.map((l) => { let s = `m${step(at, l.at)}`; at = l.at; for (const q of l.to) { s += (q.length > 2 ? 'q' : 'l') + step(at, q); at = q.slice(-2); } at = l.at; return `${s}z`; }).join('');
}
const [license, ...fonts] = process.argv.slice(2);
if (!license || !fonts.length) { console.error('make_sign_fonts.mjs LICENSE_TEXT NAME=FILE.ttf ...'); process.exit(2); }

const lines = fonts.map((q) => {
  const [, name, file] = q.match(/^([^=]+)=(.+)$/), font = readFont(fs.readFileSync(file)), letters = {}, kern = {};
  for (const c of SIGNS) {
    const it = font.letter(c);
    if (!it) { console.error(`${name}: no ${c} (U+${c.codePointAt(0).toString(16)})`); continue; }
    // (a letter with an accent has the letter's own outline mostly: that is not written twice)
    const base = [...c.normalize('NFD')][0], own = base !== c && letters[base] ? linesOf(letters[base][1]).map((q) => JSON.stringify(q)) : [], all = linesOf(it[1]), same = own.length && own.every((q) => all.some((l) => JSON.stringify(l) === q));
    letters[c] = [it[0], same ? `=${base}${written(all.filter((l) => !own.includes(JSON.stringify(l))), linesOf(letters[base][1]).at(-1).at)}` : it[1]];
  }
  for (const a of PLAIN) for (const b of PLAIN) { const v = Math.round(font.kern(a, b)); if (Math.abs(v) > font.cap / 100) kern[a + b] = v; }
  const row = (o) => Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n');
  console.error(`${name}: ${Object.keys(letters).length} letters, ${Object.keys(kern).length} pairs, a capital is ${font.cap} high`);
  return `${JSON.stringify(name)}:{"cap":${font.cap},"letters":{\n${row(letters)}},\n"kern":${JSON.stringify(kern)}}`;
});
fs.writeFileSync(new URL('../planner/letters/sign_fonts.js', import.meta.url), `// sign_fonts.js - the letters for carved and pocketed texts that come with the console: made by make_sign_fonts.mjs, not by hand. Each is
// [how far it is to the next one, its outline as an SVG path in the font's units, y up]; "=a" at its beginning: first all of the letter a.
// They are the outlines of DejaVu Sans and DejaVu Serif (https://dejavu-fonts.github.io), only some of the letters and under other names.
// Read here by sign_text.js, and by sign_text.py in a part's Python, which takes what is between the first { and the last }.
/* The fonts' licence:

${fs.readFileSync(license, 'utf8').replace(/\*\//g, '* /').trim()}
*/
export const FONTS = {
${lines.join(',\n')}
};
`);
