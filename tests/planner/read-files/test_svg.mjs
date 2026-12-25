// Drawings from a drawing program (planner/read-files/svg.js): what is read, what of it is filled, how a logo gets on a plate (planner/read-files/dxf_design.js), and
// what the card asks. The same in real build123d, with the programs on LinuxCNC's own interpreter: test_svg.py.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isSvg, parseSvg, pathOf, placeOf } from '../../../planner/read-files/svg.js';
import { insideOf, loopsOf, LIMIT, pointsOf } from '../../../planner/read-files/dxf.js';
import { plateOf, ROUND, PAGE } from '../../../planner/read-files/dxf_design.js';
import { readDxf, dxfBehind, readAs, lacking, scriptOf, saidOf, askRows, readRows } from '../../../page/new-part/next_dxf.js';
import { resizeScript } from '../../../page/part/part_sizes.js';

const svg = (body, more = 'width="4in" height="3in" viewBox="0 0 400 300"') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${more}>${body}</svg>`;
const bytes = (s) => new TextEncoder().encode(s), fixture = (name) => fs.readFileSync(fileNamed(name));
const loops = (body, more) => loopsOf(parseSvg(svg(body, more))), near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);
const boxOf = (l) => l.box.map((v) => +v.toFixed(3)), notes = (q) => q.notes.map((n) => n.text).join('\n');

test('how big it is: mm, cm, in, px, pt, a viewBox, and none of these', () => {
  const wide = (more) => { const q = loops('<rect width="10" height="20" x="10"/>', more), [x0, y0, x1, y1] = q.loops[0].box; return [q.units, +(x1 - x0).toFixed(4), +(y1 - y0).toFixed(4), +x0.toFixed(4), +y0.toFixed(4)]; };
  assert.deepEqual(wide('width="100mm" height="50mm" viewBox="0 0 100 50"'), ['mm', 10, 20, 10, 30]);
  assert.deepEqual(wide('width="10cm" height="5cm" viewBox="0 0 50 25"'), ['mm', 20, 40, 20, 10]);
  assert.deepEqual(wide('width="1in" height="1in" viewBox="0 0 50 50"'), ['inch', 0.2, 0.4, 0.2, 0.6]);
  assert.deepEqual(wide('width="96" height="96"'), ['inch', 0.1042, 0.2083, 0.1042, 0.7917]);
  assert.deepEqual(wide('width="72pt" height="72pt" viewBox="0 0 100 100"'), ['inch', 0.1, 0.2, 0.1, 0.8]);
  assert.deepEqual(wide('width="2in" viewBox="10 0 100 50"'), ['inch', 0.2, 0.4, 0, 0.6]);
  const none = loops('<rect width="96" height="192"/>', 'viewBox="0 0 960 960" width="100%"');
  assert.deepEqual([none.units, boxOf(none.loops[0])], ['inch', [0, 8, 1, 10]]);
  assert.match(notes(none), /does not say how big it is/);
  // a number as an inch or a millimetre, and made as wide as somebody wants it
  const doc = parseSvg(svg('<rect width="10" height="20"/>'));
  assert.deepEqual([loopsOf(doc, 'mm').loops[0].box[2], loopsOf(doc, 'svgmm').units, loopsOf(doc, 'svgin', 5).loops[0].box[2]], [10, 'mm', 0.5]);
});

test('all commands of a path, close together or not', () => {
  const ends = (d) => pathOf(d).runs.map((r) => [r.items.length, r.closed, ...r.to].map((v) => (typeof v === 'number' ? +v.toFixed(4) : v)));
  assert.deepEqual(ends('M10 10h5v5H10z'), [[4, true, 10, 10]]);
  assert.deepEqual(ends('m1,1 2 0 0,2l-2-0 m5 5 1 1'), [[3, false, 1, 3], [1, false, 7, 9]]);
  assert.deepEqual(ends('M0 0L1e1.5-.5.5 3'), [[2, false, -0.5, 0.5]]);                // 10,0.5 and -0.5,0.5; the 3 is alone
  assert.deepEqual(ends('M0 0C1 1 2 1 3 0S5-1 6 0q1 1 2 0t2 0T12 0'), [[5, false, 12, 0]]);
  assert.deepEqual(ends('M0 0a1 1 0 012 0A1 1 0 1 0 0 0Z'), [[2, true, 0, 0]]);
  const [{ items: [, s] }] = pathOf('M0 0C1 1 2 1 3 0S5-1 6 0').runs;
  assert.deepEqual(s.curve.points, [[3, 0], [4, -1], [5, -1], [6, 0]]);
  // arcs: the big way round, stretched when the ends are too far apart, straight without a radius
  const arc = (d) => pathOf(d).runs[0].items[0];
  near(Math.abs(arc('M0 0A2 2 0 1 1 2 0').t1 - arc('M0 0A2 2 0 1 1 2 0').t0), 2 * Math.PI - Math.PI / 3);
  near(arc('M0 0A1 1 0 0 1 4 0').u[0], 2);
  assert.deepEqual(arc('M0 0A0 1 0 0 1 4 0'), { p: [0, 0], q: [4, 0] });
  const q = arc('M1 0A3 2 30 0 1 4 1'), at = (t) => [0, 1].map((k) => q.c[k] + q.u[k] * Math.cos(t) + q.v[k] * Math.sin(t));
  [...at(q.t0), ...at(q.t1)].forEach((v, i) => near(v, [1, 0, 4, 1][i], 1e-9));
  for (const [d, n] of [['M0 0L1 1X5', 1], ['L5 5', 0], ['M0 0L', 0], ['M0 0L5 5 6', 1], ['M0 0A1 1 0 2 0 1 1', 0]]) assert.deepEqual([pathOf(d).runs.flatMap((r) => r.items).length, pathOf(d).bad], [n, true], d);
});

test('shapes, transforms, groups, copies and styles', () => {
  const q = loops(`<g transform="translate(100 50) scale(2)"><rect x="0" y="0" width="20" height="10"/></g><circle cx="300" cy="100" r="10" transform="rotate(90 300 150)"/>
    <ellipse cx="50" cy="250" rx="30" ry="10"/><polygon points="200,200 220,200 220 220"/><g transform="matrix(1 0 0 -1 0 300)"><rect x="300" y="0" width="50" height="20" rx="5"/></g>`);
  assert.deepEqual(q.loops.map(boxOf), [[1, 2.3, 1.4, 2.5], [3.4, 1.4, 3.6, 1.6], [0.2, 0.4, 0.8, 0.6], [2, 0.8, 2.2, 1], [3, 0, 3.5, 0.2]]);
  assert.ok(q.loops[1].round);
  near(q.loops[2].area, Math.PI * 0.3 * 0.1, 1e-4);
  near(q.loops[4].area, 0.1 - (4 - Math.PI) * 0.05 * 0.05, 1e-6);
  assert.deepEqual(placeOf('translate(10) rotate(90)').map((v) => +v.toFixed(9)), [0, 1, -1, 0, 10, 0]);
  near(placeOf('skewX(45)')[2], 1);
  // copies, symbols with a window of their own, a drawing in the drawing
  const r = loops(`<defs><rect id="a" width="10" height="10"/><symbol id="s" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5"/></symbol></defs><use href="#a" x="20" y="0"/><use xlink:href="#a" transform="scale(3)"/><use href="#s" x="100" y="100" width="50" height="50"/>
    <svg x="200" y="0" width="100" height="100" viewBox="0 0 10 10"><rect x="1" y="1" width="2" height="2"/></svg>`);
  assert.deepEqual(r.loops.map(boxOf), [[0.2, 2.9, 0.3, 3], [0, 2.7, 0.3, 3], [1, 1.5, 1.5, 2], [2.1, 2.7, 2.3, 2.9]]);
  // what is not to be seen is no shape: by attribute, style, class, id, or a group's
  const seen = (body) => loops(body).loops.length;
  const box = (more) => `<rect width="10" height="10" ${more}/>`;
  assert.equal(seen(box('') + box('x="50" fill="none"') + box('x="70" style="fill:none"') + box('x="90" display="none"') + box('x="110" opacity="0"') + `<g fill="none">${box('x="130"')}</g><g visibility="hidden">${box('x="150"')}${box('x="170" visibility="visible"')}</g>`), 2);
  assert.equal(seen(`<style>/* x{ */ .n , #i{fill:none;} rect.k{ stroke : red } @media print{ .z{fill:red} }</style>${box('class="n"')}${box('x="50" id="i"')}${box('x="70" class="n k"')}${box('x="90" class="n" style="fill:#000 !important"')}`), 2);
});

test('curves become arcs within half a thousandth, also turned and stretched', () => {
  const place = [0.8, 0.3, -0.5, 1.1, 60, 20], q = loops(`<g transform="matrix(${place})"><path d="M100 125C10 70 30 20 65 20c20 0 30 12.5 35 22.5q5-20 35-22.5c35 0 55 50-35 105z"/></g>`), pts = pointsOf(q.loops[0].pieces, 1e-5);
  const cubic = (P, t) => [0, 1].map((k) => (1 - t) ** 3 * P[0][k] + 3 * t * (1 - t) ** 2 * P[1][k] + 3 * t * t * (1 - t) * P[2][k] + t ** 3 * P[3][k]), quad = (a, b, c) => [a, [0, 1].map((k) => (a[k] + 2 * b[k]) / 3), [0, 1].map((k) => (c[k] + 2 * b[k]) / 3), c];
  for (const P of [[[100, 125], [10, 70], [30, 20], [65, 20]], [[65, 20], [85, 20], [95, 32.5], [100, 42.5]], quad([100, 42.5], [105, 22.5], [135, 20]), [[135, 20], [170, 20], [190, 70], [100, 125]]]) for (let t = 0; t <= 1; t += 0.05) {
    const [x, y] = cubic(P, t), p = [place[0] * x + place[2] * y + place[4], 300 - place[1] * x - place[3] * y - place[5]].map((v) => v / 100);
    assert.equal(insideOf(pts, p, 5e-4), 0.5, `${p}`);
  }
});

test('filled shapes are areas: holes by nonzero and evenodd, white is nothing, lines are lines', () => {
  const inks = (body) => loops(body).loops.map((l) => l.ink);
  const two = (a, b, rule = '') => `<path ${rule} d="M0 0H100V100H0z${b}"/>${a}`;
  const same = 'M20 20H80V80H20z', back = 'M20 20V80H80V20z';
  assert.deepEqual(inks(two('', same)), ['black', 'black']);
  assert.deepEqual(inks(two('', back)), ['black', '']);
  assert.deepEqual(inks(two('', same, 'fill-rule="evenodd"')), ['black', '']);
  assert.deepEqual(inks('<g style="fill-rule:evenodd">' + two('', same) + '</g>'), ['black', '']);
  assert.deepEqual(inks('<rect width="100" height="100" fill="#00F"/><circle cx="50" cy="50" r="20" fill="rgb(255,255,255)"/><circle cx="50" cy="50" r="5" fill="rgba(10%,0,0,1)"/>'), ['#0000ff', '', '#1a0000']);
  // open ones are closed by their fill; lines without one stay as they are, and join
  assert.deepEqual(loops('<path d="M0 0H100V100"/>').loops.map((l) => [l.ink, +l.area.toFixed(3)]), [['black', 0.5]]);
  const l = loops('<g fill="none" stroke="#000"><line x1="0" y1="0" x2="100" y2="0"/><polyline points="100,0 100,100 0,100"/><path d="M0 100V0"/><path d="M200 0H300"/></g>');
  assert.deepEqual([l.loops.map((q) => [q.ink, q.area]), l.open.length], [[[undefined, 1]], 1]);
});

test('an outline that crosses itself is taken for what is filled of it', () => {
  const of = (d, more = '') => { const q = loops(`<path ${more} d="${d}"/>`); assert.equal(q.crossed.length, 0); return q.loops.map((l) => [l.ink, l.pieces.length, +l.area.toFixed(3)]); };
  const star = `M${[0, 2, 4, 1, 3].map((i) => `${100 + 100 * Math.sin(i * 2 * Math.PI / 5)} ${100 - 100 * Math.cos(i * 2 * Math.PI / 5)}`).join('L')}z`;
  assert.deepEqual(of(star), [['black', 10, 1.123]]);
  assert.deepEqual(of(star, 'fill-rule="evenodd"'), Array.from({ length: 5 }, () => ['black', 3, 0.155]));
  assert.deepEqual(of('M0 0L200 200H0L200 0z'), [['black', 3, 1], ['black', 3, 1]]);
  assert.deepEqual(of('M0 100a50 50 0 1 1 100 0a50 50 0 1 0 100 0a50 50 0 1 0 -100 0a50 50 0 1 1 -100 0z').map((l) => l[2]), [0.785, 0.785]);       // an 8 in one go
  assert.deepEqual(of('M0 0H200V200H0zM150 50H50V150H150z'), [['black', 4, 4], ['', 4, 1]]);
  // lines that cross themselves are no outline, as in a DXF
  assert.equal(loops('<path fill="none" stroke="#000" d="M0 0L200 200H0L200 0z"/>').crossed.length, 1);
});

test('texts, pictures, masks and links are named, and nothing of a file is run or fetched', () => {
  const q = parseSvg(`<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/x.dtd" [ <!ENTITY big "ha ha ha"> <!ENTITY x SYSTEM "file:///etc/passwd"> ]><!-- <rect/> --><svg:svg xmlns:svg="http://www.w3.org/2000/svg" width="1in" height="1in"><svg:script>alert(1)</svg:script>
    <svg:text x="1">Hello <svg:tspan>&big;&x;&lt;b&#62; you</svg:tspan></svg:text><svg:text>B</svg:text><svg:image href="http://example.com/a.png"/><svg:use href="http://example.com/a.svg#b"/><svg:rect width="9" height="9" clip-path="url(#c)"/><svg:clipPath id="c"><svg:rect width="3" height="3"/></svg:clipPath></svg:svg>`);
  assert.equal(q.paths.length, 1);
  assert.match(notes(q), /Left out: 2 texts that are not drawn as outlines \("Hello _b_ you", "B"\)\. Turn them into paths/);
  assert.match(notes(q), /Left out: 1 picture, 1 thing that is not in the file/);
  assert.match(notes(q), /1 shape or group with a mask/);
  assert.doesNotMatch(JSON.stringify(q), /ha ha|passwd|alert/);
});

test('a plate drawn as lines goes the way of a DXF', () => {
  const d = readDxf(fixture('bracket.svg'));
  assert.deepEqual([d.units, d.plate.outline, d.plate.size, d.plate.figure.r], ['inch', 0, [3.75, 2.25], 0.25]);
  assert.deepEqual(d.plate.groups.map((g) => [g.label, g.way, g.depth]), [['Pocket 1.5 \u00d7 1 R0.1875', 'depth', '0.25'], ['Slot 1 \u00d7 0.25', 'through', ''], ['4 holes \u23000.257', 'through', '']]);
  assert.deepEqual([d.asked.thickness, lacking(d)], ['0.375', []]);           // (the text says it, though it is not cut)
  const s = scriptOf({ ...d, file: 'bracket.svg' }, 'corner');
  assert.match(s, /^# From an SVG drawing: bracket.svg\n# read with: unit=svgin turn=0 outline=0\n/);
  assert.doesNotMatch(s, /carve/);
  assert.deepEqual(dxfBehind(fixture('bracket.svg'), s).asked, d.asked);
});

test('a logo is put on a plate and carved; what is empty in it stays', () => {
  const file = fixture('emblem.svg'), d = { file: 'emblem.svg', ...readDxf(file) }, p = d.plate;
  assert.deepEqual([p.units, p.outline, p.size, p.rim], ['mm', ROUND, [85, 85], 6]);
  assert.match(notes(p), /plate is not in the drawing/);
  assert.deepEqual(p.groups.map((g) => [g.label, g.way, g.host ? g.host.name : '']), [['1 shape', 'carve', ''], ['1 shape in them', 'stays', 'shapes_1'], ['6 shapes', 'carve', 'shapes_2'], ['4 shapes in them', 'stays', 'shapes_3']]);
  assert.deepEqual([lacking(d), d.asked.thickness, d.asked.taken], [[], '6', true]);
  d.asked.thickness = '10';
  delete d.asked.taken;
  const s = scriptOf(d, 'corner');
  assert.match(s, /outline=-1 rim=6 shapes_1=carve shapes_2=stays/);
  assert.match(s, /\ncarve\(shapes_1, depth=shapes_1_depth, leave=shapes_2\)\ncarve\(shapes_3, depth=shapes_3_depth, leave=shapes_4\)\n/);
  assert.equal(s.match(/drawn_face\(\[/g).length, 10);
  // read again, also with another depth; not with other Python in it
  assert.deepEqual(dxfBehind(file, s).asked, d.asked);
  assert.equal(dxfBehind(file, resizeScript(s, new Map([['shapes_1_depth', 1.5]]))).asked.ways.shapes_1.depth, '1.5');
  assert.equal(dxfBehind(file, s.replace('leave=shapes_4', 'leave=[]')), null);
  // as wide as it is wanted, with another rim, on its page, or the ring itself as the part
  readAs(d, { scale: 0.5 });
  assert.deepEqual([d.plate.size.map(Math.round), +d.plate.width.toFixed(3), d.asked.thickness], [[50, 50], 36, '10']);
  assert.deepEqual(dxfBehind(file, scriptOf(d, 'corner')).plate.size.map(Math.round), [50, 50]);
  readAs(d, { rim: 1 });
  assert.deepEqual(d.plate.size.map(Math.round), [40, 40]);
  readAs(d, { outline: PAGE, scale: 1 });
  assert.deepEqual([d.plate.size.map(Math.round), d.plate.moved], [[80, 80], false]);
  readAs(d, { outline: 0 });
  assert.equal(+d.plate.figure.d.toFixed(6), 72);
  // depths that can't be
  d.asked.ways.hole = { way: 'carve', depth: '' };
  assert.match(lacking(d).join(), /Type how deep the V tool may go at most in the hole \u230063.2, such as 3/);
  d.asked.ways.hole.depth = '10';
  assert.match(lacking(d).join(), /would come out under the hole/);
});

test('which outline is the plate, and what is meant by a filled shape in it', () => {
  const of = (body) => { const p = plateOf(loops(body)); return [p.outline, p.groups.map((g) => `${g.label}: ${g.way}`)]; };
  const plate = '<rect width="300" height="200" fill="#ccc"/>', L = (x, more = '') => `<path d="M${x} 50h30v20h-20v60h-10z" ${more}/>`;
  assert.deepEqual(of(plate + L(50) + '<circle cx="200" cy="100" r="10"/>'), [0, ['Pocket 0.3 \u00d7 0.8: carve', 'Hole \u23000.2: carve']]);
  assert.deepEqual(of(plate + '<circle cx="50" cy="100" r="10"/><circle cx="200" cy="100" r="10"/>'), [0, ['2 holes \u23000.2: through']]);         // only dots: those are holes
  assert.deepEqual(of('<path fill-rule="evenodd" d="M0 0H300V200H0zM50 50v50h50v-50z"/>'), [0, ['Pocket 0.5 \u00d7 0.5: through']]);                // a plate with a window
  assert.deepEqual(of(L(50) + L(100)), [ROUND, ['2 pockets 0.3 \u00d7 0.8: carve']]);
  assert.deepEqual(of('<g fill="none" stroke="red">' + plate.replace('/>', ' style="fill:none"/>') + L(50) + '</g>'), [0, ['Pocket 0.3 \u00d7 0.8: through']]);                                                 // lines: as in a DXF
  assert.deepEqual(of(plate + L(50) + '<rect x="52" y="60" width="5" height="50" fill="red"/>')[1], ['Pocket 0.3 \u00d7 0.8: carve', 'Pocket 0.05 \u00d7 0.5: stays']);
  assert.deepEqual(of(plate + L(50) + '<rect x="70" y="60" width="90" height="30"/>')[1], ['2 shapes: carve']);                                   // one over the other: one answer, one outline
  const paper = plateOf(loops('<rect width="400" height="300" fill="#fff"/>' + L(50) + L(100)), { outline: ROUND });                                // white paper behind it
  assert.deepEqual([paper.size, +paper.width.toFixed(3), paper.groups.map((g) => g.way)], [[1.5, 1.5], 0.8, ['carve']]);
  assert.deepEqual(of('<rect width="300" height="200" fill="none" stroke="#000"/><g id="DEPTH_0.1">' + L(50) + '</g>')[1], ['Pocket 0.3 \u00d7 0.8: depth']);
});

test('the card: one answer for all shapes, or one each; the V tool with a greatest depth', () => {
  const el = (tag, cls = '', text = '') => ({ tag, className: cls, textContent: text, children: [], dataset: {}, hidden: false, append(...x) { this.children.push(...x); }, setAttribute(k, v) { this[k] = v; }, focus() { this.focused = true; }, classList: { add() {}, remove() {}, toggle() {} },
    querySelectorAll() { return [...this.innerHTML.matchAll(/data-shape="(\w+)"/g)].map((m) => ({ dataset: { shape: m[1] }, setAttribute(_k, v) { this.cls = v; }, classList: { add() {}, remove() {} } })); } });
  const d = readDxf(bytes(svg('<rect width="300" height="200" fill="none" stroke="#000"/><rect x="20" y="20" width="40" height="60"/><rect x="100" y="20" width="50" height="60"/><circle cx="220" cy="100" r="22"/><path d="M20 120h80l-40 50z"/>')));
  const [, rows] = askRows(el, d, { go() {} }), [, , all, one] = rows.children, pick = all.children[1];
  assert.deepEqual([all.children[0].textContent, pick.children.map((o) => o.value)], ['All shapes', ['', 'through', 'depth', 'carve']]);
  assert.deepEqual([one.children[1].value, one.children[2].value, one.children[2].placeholder], ['carve', '0.125', 'in, at most']);
  Object.assign(pick, { value: 'through' }).onchange();
  assert.deepEqual(Object.values(d.asked.ways).map((w) => w.way), ['through', 'through', 'through', 'through']);
  assert.ok(one.children[2].hidden);
  d.asked.ways.hole.depth = '';
  Object.assign(pick, { value: 'carve' }).onchange();
  assert.deepEqual([d.asked.ways.hole, pick.value], [{ way: 'carve', depth: '0.125' }, '']);
  const found = {}, said = [];
  readRows(d, { row: (name, q) => { found[name] = q; }, pick: (list, now, set) => ({ list, now, set }), type: (text, _label, set) => ({ text, set }), changed() {}, failed: (t) => said.push(t) });
  assert.deepEqual(Object.keys(found), ['Drawn in', 'The part is', 'What is drawn is wide, in', 'Turned']);
  assert.equal(found['What is drawn is wide, in'].text, '3');
  found['What is drawn is wide, in'].set('6');
  assert.deepEqual([d.plate.size, d.plate.scale], [[6, 4], 2]);
  found['What is drawn is wide, in'].set('x');
  assert.match(said[0], /type a number/);
});

test('a line can be engraved, one that is closed or one that is not', () => {
  const file = bytes(svg('<g fill="none" stroke="#000"><rect width="300" height="200"/><circle cx="50" cy="50" r="20"/><path d="M100 100h50a25 25 0 0 1 0 50h-20"/><path d="M130 150v30M250 50L320 50"/></g>')), d = { file: 'a.svg', ...readDxf(file) };
  assert.deepEqual(d.plate.groups.map((g) => [g.name, g.label, g.way]), [['hole', 'Hole \u23000.4', 'through'], ['lines', '1 loose line', 'leave']]);           // (the one over the edge is none of them)
  d.asked.thickness = '0.5';
  delete d.asked.taken;
  assert.deepEqual([lacking(d), saidOf(d).length], [[], 1]);
  d.asked.ways.hole = { way: 'line', depth: '0.004' };
  d.asked.ways.lines = { way: 'line', depth: '' };
  assert.deepEqual(lacking(d), ['Type how deep the 1 loose line is engraved, such as 0.005']);
  d.asked.ways.lines.depth = '0.2';
  assert.match(lacking(d)[0], /Engraving is a fine line: the 1 loose line can be 0\.05 deep at most/);
  d.asked.ways.lines.depth = '0.005';
  assert.deepEqual([lacking(d), saidOf(d)], [[], []]);
  const s = scriptOf(d, 'corner');
  assert.match(s, /\nhole_lines = \[\n    \[\(0\.5, 1\.5, 0\.2, 0, 360\)\],\n\]\n/);
  assert.match(s, /\nloose_lines = \[\n    \[\(1\.3, 0\.2\), \(1\.3, 0\.5\), \(1\.5, 0\.5\), \(1\.5, 0\.75, 0\.25, -90, 90\), \(1, 1\)\],\n\]\n/);
  assert.match(s, /\nengrave_lines\(loose_lines, depth=lines_depth\)\n/);
  assert.deepEqual(dxfBehind(file, s).asked, d.asked);
});

test('what is no SVG, and files made to hang a reader, give a message, soon', () => {
  assert.deepEqual([svg(''), '\ufeff  <?xml version="1.0"?><svg/>', '0\nSECTION\n', 'AC1027'].map((s) => isSvg(bytes(s))), [true, true, false, false]);
  const says = (s, what) => { const t = Date.now(); assert.throws(() => plateOf(loopsOf(parseSvg(typeof s === 'string' ? bytes(s) : s))), (e) => { assert.ok(e.constructor === Error, e.stack); assert.match(e.message, what); return true; }, String(what)); assert.ok(Date.now() - t < 6000, `${what} took ${Date.now() - t} ms`); };
  says('', /empty/);
  says('<html><body>no</body></html>', /not an SVG drawing/);
  says(new Uint8Array([0x1f, 0x8b, 8, 0]), /compressed SVG/);
  says(new Uint8Array(LIMIT.bytes + 1), /too big/);
  says(svg(''), /nothing drawn/);
  says(svg('<text>Only words</text>'), /nothing drawn/);
  says(svg('<g>'.repeat(1000)), /more than 400 deep/);
  says(svg('<rect width="1" height="1"/>'.repeat(70000)), /more than 60,000 shapes/);
  says(svg(`<path d="M0 0${'h1v1'.repeat(200000)}"/>`), /more than 250,000 points|too complicated/);
  says(svg('<g id="a"><use href="#a"/></g>'), /copies inside copies/);
  says(svg(`<defs><g id="l0"><rect width="1" height="1"/></g>${Array.from({ length: 12 }, (_v, i) => `<g id="l${i + 1}">${`<use href="#l${i}"/>`.repeat(10)}</g>`).join('')}</defs><use href="#l12"/>`), /more than 60,000 shapes|copies inside copies/);
  says(svg('<' + 'a'.repeat(3e6)), /nothing drawn/);
  says(svg(`<style>${'/*'.repeat(5e5)}${'a,'.repeat(5e5)}</style>`), /nothing drawn/);
  says(svg('<rect width="1e300" height="1e300"/><path d="M0 0L1e999 0 5 5z"/>'), /nothing drawn/);
  says(svg('<rect ' + 'x=" '.repeat(3e5) + '/>'), /nothing drawn/);
});
