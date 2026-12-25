// A text in Build in the letters of a font (page/build-by-hand/build_text.js): what is asked and said, the picture, the script and the form again,
// somebody's own font, and the fields on the card.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { asks, away, buildScript, drawn, inUnits, look, newForm, newShape, readScript, textSizes, whole } from '../../../page/build-by-hand/build_design.js';
import { fontCalled, openFont, placeLetters } from '../../../planner/letters/sign_text.js';
import { fontsIn, keepUsed, roomOf } from '../../../page/build-by-hand/build_text.js';
import { resizeScript, scriptSizes } from '../../../page/part/part_sizes.js';
import { buildBehind, buildBox, createDraft, newBuild, writtenAnew } from '../../../page/build-by-hand/next_build.js';
import { pictureNodes } from '../../../page/build-by-hand/build_picture.js';
import { windowOf } from '../../helpers/build_window.mjs';
import { sayText, textSaid } from '../../../planner/read-program/part_cuts.js';
import { lacksOf, letterChoices, sameText } from '../../../planner/letters/text_on_part.js';
import { dressed, undressed } from '../../../planner/read-files/step_design.js';
import { createPage } from '../../helpers/fake_page.mjs';

const FILE = fs.readFileSync(new URL('../../test-data/letters.ttf', import.meta.url)), OWN = '+';
const form = (texts, plate = {}, units = 'inch') => { const f = newForm(units); Object.assign(f.plate, plate); for (const t of texts) f.shapes.push({ ...newShape('text', f), ...t }); return f; };
const sign = (more = {}) => ({ text: 'ALOHA', cut: 'carve', font: 'Serif', x: '2', y: '1.5', height: '0.5', depth: '0.1', ...more }), errors = (f) => look(f).wrong.filter((q) => !q.warn).map((q) => q.text);

test('what is asked, and what is wrong with it', () => {
  assert.deepEqual(asks(form([]), { kind: 'text', cut: 'line' }).map((q) => q.key), ['text', 'cut', 'height', 'angle', 'x', 'y', 'depth']);
  assert.deepEqual(asks(form([]), { kind: 'text', cut: 'carve' }).find((q) => q.key === 'font').list.map(([v]) => v), ['Sans', 'Serif', OWN]);
  const f = form([sign()]), r = look(f);
  assert.deepEqual([r.ok, r.shapes[0].title, r.shapes[0].says], [true, 'Text \u201cALOHA\u201d', 'X2 Y1.5, 0.5 high, carved in Serif']);
  for (const [more, words] of [[{ text: 'A\u4e2d' }, 'There is no letter for \u4e2d in this font'], [{ text: '' }, 'Type the text, or remove it'], [{ text: '\u05e9\u05dc\u05d5\u05dd' }, 'This writing can\'t be laid out here: draw it in a drawing program, as paths, and take the SVG'], [{ height: '0.01' }, 'Too small to carve: 0.06 or more'], [{ font: 'Gone' }, 'This font is not on this computer: choose its file'],
    [{ height: '1.5' }, 'The text runs out over the edge of the plate'], [{ depth: '0.48' }, 'The plate is only 0.5 thick here: 0.46 at most'], [{ text: 'A'.repeat(201), height: '0.06' }, 'That is too long: 200 letters at most'], [{ cut: 'mill', height: '0.01' }, 'Too small to cut out: 0.06 or more']]) assert.deepEqual(errors(form([sign(more)])), [words]);
  // over a hole, and in a pocket
  const g = form([]);
  g.shapes.push({ ...newShape('pocket', g), w: '3', h: '1.5', r: '0.25', x: '2', y: '1.5', depth: '0.125' }, { ...newShape('text', g), ...sign({ height: '0.4' }) }, { ...newShape('hole', g), lay: 'one', x: '2', y: '1.5' });
  assert.deepEqual(errors(g), ['The text runs over the edge of the hole \u23000.25: move it, or make it smaller']);
  g.shapes.pop();
  assert.match(buildScript(g), /^carve_text\("ALOHA", at=\(text_x, text_y\), height=text_height, depth=text_depth, font="Serif", z=-pocket_depth\)$/m);
});
test('the letters on the picture are where the text has its room, turned too', () => {
  for (const angle of ['', '30', '90', '-135']) {
    const f = form([sign({ text: 'M\u0101noa\ngypq', angle, height: '0.3' })]), r = look(f), [p] = drawn(r).texts, k = 1000 / 4, a = -Number(angle) * Math.PI / 180, room = r.shapes[0].fig;
    const nums = p.path.match(/-?[\d.]+/g).map(Number), pts = nums.filter((_v, i) => i % 2 === 0).map((x, i) => [x, nums[2 * i + 1]]).map(([x, y]) => [p.at[0] + (Math.cos(a) * x - Math.sin(a) * y) / k, p.at[1] - (Math.sin(a) * x + Math.cos(a) * y) / k]);          // (as SVG turns them)
    assert.ok(Math.max(...pts.map((q) => away(room, q))) < 1e-4, angle);
    assert.ok(Math.abs(Math.max(...pts.map((q) => away(room, q)))) < 1e-3, angle);
    assert.match(JSON.stringify(pictureNodes(r, 0)), /"class":"sign lit","d":"M/);
  }
  const { box } = placeLetters('ALOHA', fontCalled('Sans')), v = { x: 0, y: 0, height: 1, angle: 0 };
  assert.ok(Math.abs(roomOf(form([]), sign({ font: 'Sans' }), v).w - (box[2] - box[0]) / 1493) < 1e-3);
});
test('the script says it, and the form comes back from it', () => {
  const f = form([sign({ text: 'M\u0101noa\n"\u02bb\u0100ina"', angle: '10' }), sign({ cut: 'mill', text: 'NO', height: '0.6', y: '0.6' }), { text: 'PN 1\nREV B', x: '1', y: '2.5' }]), s = buildScript(f), back = readScript(s);
  assert.match(s, /^carve_text\("M\u0101noa\\n\\"\u02bb\u0100ina\\"", at=\(text_1_x, text_1_y\), height=text_1_height, depth=text_1_depth, font="Serif", angle=text_1_angle\)$/m);
  assert.match(s, /^part -= text_pocket\("NO", at=\(text_2_x, text_2_y\), height=text_2_height, depth=text_2_depth, font="Serif"\)$/m);
  assert.match(s, /^engrave\("PN 1\\nREV B", at=/m);
  assert.deepEqual([back.shapes.map((q) => q.text), buildScript(back)], [f.shapes.map((q) => q.text), s]);
  // another text and another size, typed among the part's sizes
  assert.deepEqual(scriptSizes(s).at(-1).rows.map((q) => q.cells[0].text), ['M\u0101noa\\n"\u02bb\u0100ina"', 'NO', 'PN 1\\nREV B']);
  const other = readScript(resizeScript(s, new Map([['engrave 0', 'Kona\\nTown'], ['engrave 1', 'YES'], ['text_1_height', 0.4]])));
  assert.deepEqual(other.shapes.map((q) => [q.text, q.height]), [['Kona\nTown', '0.4'], ['YES', '0.6'], ['PN 1\nREV B', other.shapes[2].height]]);
  assert.deepEqual(writtenAnew(resizeScript(s, new Map([['engrave 1', '\u4e2d']]))).wrong, ['Text \u201c\u4e2d\u201d: there is no letter for \u4e2d in this font']);
  assert.equal(readScript(s.replace('font="Serif", angle', 'font="Sans", angle')), null);           // somebody has changed the Python
  // a script from before there were such letters
  const old = buildScript(form([{ x: '1', y: '2.5' }])).replace(',"cut":"line"', '');
  assert.deepEqual([readScript(old).shapes[0].cut, readScript(old).shapes[0].text], ['line', 'PN 1042']);
});
test('sizes that go with the way it is cut', () => {
  const f = form([{ text: 'ALOHA', cut: 'carve' }]), big = textSizes(f, 0);
  assert.deepEqual([look({ ...f, shapes: [{ ...f.shapes[0], ...big }] }).ok, Number(big.height) >= 0.6, big.depth], [true, true, '0.1']);
  assert.deepEqual(textSizes(form([{ cut: 'line' }], {}, 'mm'), 0), { height: '5', depth: '0.15' });
  assert.deepEqual(textSizes(form([{ text: 'I', cut: 'mill' }], {}, 'mm'), 0), { height: '25', depth: '2.5' });
  assert.equal(inUnits(form([sign()]), 'mm').shapes[0].height, '12.7');
  // between carved and cut out what somebody has typed stays
  assert.deepEqual([textSizes(f, 0, 'mill'), textSizes(f, 0, 'line')], [{}, big]);
  // on a raised pad they are as big as fits there, not as on the whole plate
  const g = { ...newForm('inch') }; g.shapes = [{ ...newShape('pad', g), x: '2', y: '1.5', w: '3', h: '2' }, { ...newShape('text', g), x: '2', y: '1.5', text: 'SHOP', cut: 'carve' }];
  Object.assign(g.shapes[1], textSizes(g, 1, 'line'));
  assert.deepEqual(look(g).wrong.filter((q) => !q.warn), []);
  assert.ok(Number(g.shapes[1].height) > 0.6 && Number(g.shapes[1].height) < 0.85, g.shapes[1].height);
});
test('somebody\'s own font goes along in the script, as far as it is used', () => {
  const name = openFont(FILE), f = form([sign({ font: name, text: 'AVA' }), sign({ font: name, text: 'Ho', y: '0.6' })]);
  keepUsed(f);
  const s = buildScript(f), [font] = Object.values(fontsIn(s));
  assert.match(s, /^font_1 = own_font\(\{"name":"Test Letters","cap":1493,"letters":\{.*\}\}\) {6}# the letters that are used here$/m);
  assert.match(s, /^carve_text\("AVA", .*, font=font_1\)$/m);
  assert.deepEqual([Object.keys(font.letters).join(''), Object.keys(font.kern).sort()], ['AVHo', ['AA', 'AV', 'Ao', 'VA', 'Vo']]);
  assert.deepEqual([readScript(s).fonts[name], buildScript(readScript(s))], [font, s]);
  // on another computer: the same letters can be used, others are asked for by name
  const there = readScript(s.replaceAll('Test Letters', 'Far Away'));
  assert.equal(there, null);                                                                          // (the mark holds the font too)
  const far = whole(JSON.parse(JSON.stringify({ ...f, fonts: { Far: { ...font, name: 'Far' } }, shapes: [{ kind: 'text', ...sign({ font: 'Far', text: 'AHA' }) }] })));
  assert.ok(look(far).ok && readScript(buildScript(far)));
  far.shapes[0].text = 'AXA';
  assert.deepEqual(errors(far), ['There is no letter for X in what is kept of this font: choose its file once more']);
  assert.equal(whole({ ...f, fonts: { Far: { name: 'Far' } }, shapes: [{ kind: 'text', ...sign({ font: 'Far' }) }] }).shapes[0].font, 'Sans');       // (nothing is left of it)
});
test('on the card: the choice, more than one line, a font file from this computer', async () => {
  const d = newBuild('inch'), { document } = createPage(), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  let asked = null;
  const files = (tag, ...rest) => { const e = el(tag, ...rest); if (tag === 'input') e.click = () => { asked = e; }; return e; };
  const box = buildBox(files, d, { win: windowOf(document), go() {}, changed() {} }), field = (key) => box.querySelector(`[data-key="${key}"]`), faults = () => box.querySelectorAll('.bd-oops').filter((e) => !e.hidden && e.textContent).map((e) => e.textContent);
  document.body.append(box);
  document.getElementById('big').querySelector('[data-tool=text]').fire('click', { detail: 0 });
  assert.deepEqual([field('0.cut').value, field('0.font')], ['line', null]);
  field('0.cut').choose('carve');
  assert.ok(Number(field('0.height').value) >= 0.5 && field('0.depth').value === '0.1' && look(d.form).ok);
  field('0.text').type('Kahului\n\u02bb\u0100ina');
  assert.deepEqual([field('0.text').rows, box.querySelectorAll('.bd-what b')[1].textContent, faults()], [2, 'Text \u201cKahului \u02bb\u0100ina\u201d', []]);
  field('0.height').type('0.45');
  field('0.cut').choose('mill');
  assert.equal(field('0.height').value, '0.45');
  field('0.cut').choose('carve');
  // its own font: the choice stays until there is a font
  field('0.font').choose(OWN);
  assert.ok(asked && asked.type === 'file' && field('0.font').value === 'Sans');
  asked.files = [{ arrayBuffer: async () => fs.readFileSync(new URL('../../test-data/letters_cff.otf', import.meta.url)) }];
  await asked.onchange();
  assert.match(faults()[0], /drawn in another way/);
  asked.files = [{ arrayBuffer: async () => FILE }];
  await asked.onchange();
  assert.deepEqual([d.form.shapes[0].font, field('0.font').value, faults()], ['Test Letters', 'Test Letters', ['There is no letter for K h l \u0100 n in this font']]);
  field('0.text').type('A\u014da');
  assert.deepEqual([faults(), Object.keys(d.form.fonts['Test Letters'].letters).join('')], [[], 'A\u014da']);
  // kept in the browser with its letters, and found again behind its program
  const all = new Map(), draft = createDraft({ get: (k, q) => all.get(k) ?? q, set: (k, v) => all.set(k, v) });
  draft.save(d);
  assert.deepEqual(draft.load().d.form.fonts, JSON.parse(JSON.stringify(d.form.fonts)));
  assert.equal(buildBehind(buildScript(d.form)).form.shapes[0].font, 'Test Letters');
});
test('a text on any other part: its line in the Python, and what is said of it', () => {
  const s = 'from mill import *\nunits("inch")\npart = step()\n\nsetup("top", origin="corner")\n', serif = sayText(s, { text: 'M\u0101noa "8"', font: 'Serif' });
  assert.match(serif, /^carve_text\("M\u0101noa 8", font="Serif"\)$/m);
  assert.deepEqual([textSaid(serif), textSaid(serif, '-Z')], [{ text: 'M\u0101noa 8', font: 'Serif' }, '']);
  assert.equal(sayText(serif, ''), s);
  const back = sayText(serif, 'PN 1');                                               // one text a side
  assert.ok(/^engrave\("PN 1"\)$/m.test(back) && !/carve_text/.test(back) && textSaid(back) === 'PN 1');
  const under = sayText(back, { text: 'B', font: 'Sans' }, '-Z');
  assert.deepEqual([textSaid(under), textSaid(under, '-Z')], ['PN 1', { text: 'B', font: 'Sans' }]);
  // its own font: its letters are in the line
  const name = openFont(FILE), own = sayText(s, { text: 'AVo', font: name }), said = textSaid(own);
  assert.match(own, /^carve_text\("AVo", font=own_font\(\{"name":"Test Letters".*\}\)\)$/m);
  assert.deepEqual([said.text, said.font, Object.keys(said.kept.letters).join('')], ['AVo', 'Test Letters', 'AVo']);
  assert.equal(sayText(s, said), own);
  assert.ok(sameText(said, { text: 'AVo', font: name }) && !sameText(said, 'AVo') && sameText('A', 'A') && !sameText('', 'A'));
  assert.deepEqual([lacksOf(said), lacksOf({ ...said, text: 'AVX' }), lacksOf('AVX'), lacksOf({ text: 'A', font: 'Gone' })], ['', 'There is no letter for X in this font', '', 'This font is not on this computer: choose its file']);
  assert.deepEqual(letterChoices(said).map(([v]) => v), ['', 'Sans', 'Serif', 'Test Letters', '+']);
  // it goes along when a drawing's script is written anew
  const { script, ...more } = undressed(own);
  assert.deepEqual([script, dressed(script, more)], [s, own]);
});
