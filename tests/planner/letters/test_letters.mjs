// Letters that are carved: the reader of font files (planner/letters/font_ttf.js) and how a text is laid out (planner/letters/sign_text.js).
// tests/test-data/letters.ttf: 18 letters of DejaVu Sans under another name, with its kerning in both kinds of table; letters_cff.otf: a font of the other kind.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { linesOf, pathOf, readFont } from '../../../planner/letters/font_ttf.js';
import { SIGN_FONTS, fontCalled, isOther, keepLetters, keptFont, openFont, pathOfLetters, placeLetters, plain } from '../../../planner/letters/sign_text.js';
import { FONTS } from '../../../planner/letters/sign_fonts.js';
import { goRound, shapesOf } from '../../../planner/letters/part_carve.js';

const FILE = fs.readFileSync(new URL('../../test-data/letters.ttf', import.meta.url)), font = readFont(FILE);
const tableAt = (bytes, tag) => { for (let at = 12; at < 12 + 16 * bytes.readUInt16BE(4); at += 16) if (bytes.toString('latin1', at, at + 4) === tag) return at; return -1; };
/** the same file without a table: its name is another one */
const without = (...tags) => { const b = Buffer.from(FILE); for (const tag of tags) b.write('gone', tableAt(b, tag), 'latin1'); return b; };
const full = (it) => { const from = it[1][0] === '=' ? FONTS.Sans.letters[it[1][1]][1] : ''; return from + it[1].slice(from ? 2 : 0); };

test('a font file is read: names, widths, outlines, letters put together from others', () => {
  assert.deepEqual([font.name, font.unit, font.cap], ['Test Letters', 2048, 1493]);
  assert.deepEqual(font.letter(' '), [651, '']);
  assert.deepEqual(font.letter('L'), [1141, 'm201 1493l202 0l0-1323l727 0l0-170l-929 0l0 1493z']);
  assert.deepEqual(linesOf(font.letter('\u0101')[1]).length, 3);                       // a letter and its line above
  assert.ok(font.has('\u02bb') && font.has('\u{1F600}'));                              // (one that only the long kind of list can hold)
  assert.equal(font.letter('B'), null);
  // the letters that come with the console are the same ones
  for (const c of 'AVTHLaoeiu0\u02bb@') assert.deepEqual([font.letter(c)[0], linesOf(font.letter(c)[1])], [FONTS.Sans.letters[c][0], linesOf(full(FONTS.Sans.letters[c]))], c);
  const loops = (path) => linesOf(path).map((l) => JSON.stringify(l)).sort();
  for (const c of '\u0101\u014d\u00c5') assert.deepEqual(loops(font.letter(c)[1]), loops(full(FONTS.Sans.letters[c])), c);
});
test('kerning from either table', () => {
  const both = [['A', 'V'], ['T', 'o'], ['H', 'H'], ['L', 'T']].map(([a, b]) => font.kern(a, b));
  assert.ok(both[0] < -80 && both[1] < -100 && both[2] === 0 && both[3] < 0, String(both));
  for (const gone of ['kern', 'GPOS']) { const f = readFont(without(gone)); assert.ok(f.kern('A', 'V') < -80, gone); assert.ok(f.kern('T', 'o') < -100, gone); assert.equal(f.kern('H', 'H'), 0); }
  assert.equal(readFont(without('kern', 'GPOS')).kern('A', 'V'), 0);
});
test('a font with lists of pairs without end is no hang', () => {
  // 400 lookups that share 400 lists, in none of which is anything
  const n = 400, lists = 16 + 2 * n + 2, body = lists + 2 + 2 * n, sub = body + 6 + 2 * n, g = Buffer.alloc(sub + 14), u = (at, ...v) => v.forEach((q, i) => g.writeUInt16BE(q, at + 2 * i));
  u(0, 1, 0, 0, 10, lists); u(10, 1); g.write('kern', 12, 'latin1');
  const at = tableAt(FILE, 'GPOS');
  u(16, 8); u(18, 0, 200); for (let i = 0; i < 200; i++) u(22 + 2 * i, i);
  u(lists, n); for (let i = 0; i < n; i++) u(lists + 2 + 2 * i, body - lists);
  u(body, 2, 0, n); for (let i = 0; i < n; i++) u(body + 6 + 2 * i, sub - body);
  u(sub, 1, 10, 4, 0, 0, 1, 0);
  const b = Buffer.concat([without('kern'), g]), t0 = process.cpuUsage().user;
  b.writeUInt32BE(FILE.length, at + 8); b.writeUInt32BE(g.length, at + 12);
  const f = readFont(b);
  for (let i = 0; i < 4000; i++) assert.equal(f.kern('A', 'V'), 0);                    // (as many pairs as 63 letters have)
  assert.ok(process.cpuUsage().user - t0 < 5e6);
});
test('what is no such font is said in plain words', () => {
  const said = (b) => { try { readFont(b); return ''; } catch (e) { return e.message; } };
  assert.match(said(fs.readFileSync(new URL('../../test-data/letters_cff.otf', import.meta.url))), /drawn in another way \(PostScript outlines, CFF\)/);
  assert.match(said(Buffer.from('wOF2aaaaaaaaaaaaaaaaaaaa')), /web font \(.woff\)/);
  assert.match(said(Buffer.from('hello, I am a text file')), /not a font file/);
  assert.match(said(Buffer.alloc(0)), /not a font file/);
  assert.match(said(without('glyf')), /damaged/);
  assert.match(said(without('cmap')), /damaged/);
  assert.match(said(FILE.subarray(0, 300)), /damaged/);
  assert.match(said(Buffer.alloc(41e6)), /too big/);
});
test('damaged files: words or letters, never a hang or numbers that are none', () => {
  let seed = 7;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor(seed / 4294967296 * n); }, t0 = performance.now();
  let read = 0;
  for (let i = 0; i < 1500; i++) {
    let b = Buffer.from(FILE);
    for (let k = 1 + rnd(12); k > 0; k--) b[rnd(3) ? rnd(b.length) : 12 + rnd(700)] = [0, 255, rnd(256), 128][rnd(4)];
    if (rnd(5) === 0) b = b.subarray(0, rnd(b.length));
    let f;
    try { f = readFont(b); } catch (e) { assert.ok(/damaged|not a font|another way|doesn't say|web font/.test(e.message), e.message); continue; }
    read += 1;
    for (const c of 'AVo\u0101@\u{1F600}') { const it = f.letter(c); if (it) { assert.ok(Number.isFinite(it[0]) && !/NaN|Inf|e/.test(it[1])); for (const l of linesOf(it[1])) assert.ok(l.to.flat().every(Number.isFinite)); } }
    assert.ok(Number.isFinite(f.kern('A', 'V')));
  }
  assert.ok(read > 300, String(read));
  assert.ok(performance.now() - t0 < 20000);
  // a letter that is put together from itself
  const b = Buffer.from(FILE), at = tableAt(b, 'glyf'), off = b.readUInt32BE(at + 8);
  for (let k = off; k < off + b.readUInt32BE(at + 12) - 16; k += 2) if (b.readInt16BE(k) === -1) b.writeUInt16BE(1, k + 12);
  assert.doesNotThrow(() => { const f = readFont(b); for (const c of 'AVo\u0101') f.letter(c); });
});
test('outlines between points that are not on them', () => {
  const off = [[1, 0], [1, 1], [0, 1], [0, 0]].map(([x, y]) => ({ x: x * 100, y: y * 100, on: false })), [ring] = linesOf(pathOf([off]));
  assert.deepEqual([ring.at, ring.to.length, ring.to.at(-1).slice(2)], [[50, 0], 4, [50, 0]]);
  assert.deepEqual(ring.to[0], [100, 0, 100, 50]);
  assert.equal(pathOf([[{ x: 5, y: 5, on: true }]]), '');
});
test('a text: lines under one another, each in the middle; what a font lacks', () => {
  assert.deepEqual(SIGN_FONTS, ['Sans', 'Serif']);
  for (const name of SIGN_FONTS) {
    const f = fontCalled(name), one = placeLetters('ALOHA', f), two = placeLetters('ALOHA\nKahului\u02bb\u0101', f);
    assert.ok(Math.abs(one.box[0] + one.box[2]) < 1e-6 && Math.abs(one.box[1] + one.box[3]) < 0.06 * f.cap);
    assert.equal(two.letters.length, 14);
    assert.ok(two.box[3] > 1.3 * f.cap && two.letters[0].y - two.letters[5].y === 1.6 * f.cap);
    assert.deepEqual(placeLetters('A\u4e2dB\u4e2d', f).missing, ['\u4e2d']);
    // the accents of a language, also typed as a letter and a sign after it
    assert.deepEqual(placeLetters('\u02bb\u0101\u0113\u012b\u014d\u016b \u0100\u0112\u012a\u014c\u016a \u00e9\u00e0\u00fc\u00f1\u00e7\u0142\u00df\u00d8 a\u0304', f).missing, []);
    assert.ok(placeLetters('AV', f).box[2] < placeLetters('A V', f).box[2] && placeLetters('AV', f).letters[1].x - placeLetters('AV', f).letters[0].x < f.letters.A[0]);          // kerned
  }
  assert.deepEqual(placeLetters('x\u0304 A', fontCalled('Sans')).missing, ['x\u0304']);          // (named with the letter it stands on)
  assert.deepEqual(['\u05e9\u05dc\u05d5\u05dd', '\u0633\u0644\u0627\u0645', '\u0928', 'M\u0101noa \u03a9 \u4e2d\u6587'].map(isOther), [true, true, true, false]);
  assert.equal(plain(' a\u0304\tb\r\nc\u200b '), '\u0101 b\nc');
  assert.match(pathOfLetters(placeLetters('L', fontCalled('Sans')), 0.001), /^M-?[\d.]+ -0\.75L.*Z$/);
});
test('somebody\'s own font: what is kept of it is enough to lay the text out again', () => {
  assert.equal(openFont(FILE), 'Test Letters');
  const f = fontCalled('Test Letters', 'AV Ho\u0101'), kept = keptFont(JSON.parse(JSON.stringify(keepLetters('Test Letters', ['AV Ho\u0101']))));
  assert.deepEqual(Object.keys(kept.letters).join(''), 'AV Ho\u0101');
  assert.deepEqual(placeLetters('AV Ho\u0101', kept), placeLetters('AV Ho\u0101', f));
  assert.deepEqual(placeLetters('AVA', fontCalled('Gone', 'AVA', { ...kept, name: 'Gone' })).missing, []);          // (the font is not there any more)
  assert.deepEqual(placeLetters('AVT', fontCalled('Gone', 'AVT', { ...kept, name: 'Gone' })).missing, ['T']);
  assert.equal(fontCalled('Gone', 'AVT'), null);
  // a font that has no space: letters stand apart all the same
  const bare = Buffer.from(FILE), map = tableAt(bare, 'cmap'), from = bare.readUInt32BE(map + 8);
  for (let at = from; at < from + bare.readUInt32BE(map + 12); at += 2) if (bare.readUInt16BE(at) === 32) bare.writeUInt16BE(33, at);
  openFont(bare);
  assert.deepEqual(keepLetters('Test Letters', ['A A']).letters[' '], [597.2, '']);
  openFont(FILE);
  assert.throws(() => openFont(fs.readFileSync(new URL('../../test-data/letters_cff.otf', import.meta.url))), /another way/);
  for (const raw of [null, 5, {}, { name: 'x' }, { name: 'x', cap: 0, letters: {} }, { name: 'x', cap: 'a', letters: {} }]) assert.equal(keptFont(raw), null);
  assert.deepEqual(keptFont({ name: 'x', cap: 5, letters: { A: [1, 'm0 0<b>'], BC: [1, ''], D: [1, 'm0 0l5 5z'], E: ['1', ''] }, kern: { AV: 'x', A: 1, VA: -3 } }), { name: 'x', cap: 5, letters: { D: [1, 'm0 0l5 5z'] }, kern: { VA: -3 } });
});
test('the V tool keeps to a wall that bends by a hair just opposite of it', () => {
  // a bar 0.1 wide whose lower side is two lines, as two arcs of a letter go over into one another: 0.00003 degrees off
  for (const bend of [1e-6, 1e-5, 2.4e-5, -2.4e-5]) {
    const [bar] = shapesOf([[[0, 0], [0.5, 0.5 * bend], [1, 0], [1, 0.1], [0, 0.1], [0, 0]].map(([x, y]) => ({ x, y }))]);
    const most = Math.max(...goRound(bar, Infinity).flat().map((q) => q.r).filter((r) => r < 1e6));
    assert.ok(most < 0.0501, `${bend}: ${most}`);
    assert.ok(goRound(bar, 1).flat().every((q) => q.q < 0.0501), String(bend));
  }
});
