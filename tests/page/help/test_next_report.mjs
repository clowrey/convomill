// "Report a problem" (page/help/next_report.js): what goes with it, that nothing private does, that nothing goes out by itself, and that the address is one that GitHub's form takes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPage } from '../../helpers/fake_page.mjs';
import { MOST, aboutIt, addressOf, browserOf, cleaned, createReport, headOf, longOf } from '../../../page/help/next_report.js';

const forms = Object.fromEntries(['wrong', 'cut'].map((n) => [`${n}.yml`, fs.readFileSync(new URL(`../../../.github/ISSUE_TEMPLATE/${n}.yml`, import.meta.url), 'utf8')]));
const GCODE = '(HEAT_SINK: HEAT SINK)\n(T24 0.201 #7 DRILL, STICKS OUT 0.9 OR MORE)\nG20\n(LATER)\nM30\n';

test('the browser in three words', () => {
  assert.equal(browserOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'), 'Chrome 143, Windows');
  assert.equal(browserOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0'), 'Edge 143, Windows');
  assert.equal(browserOf('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'), 'Firefox 140, Linux');
  assert.equal(browserOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), 'Safari 18, iPhone or iPad');
  assert.equal(browserOf(''), 'another browser');
});
test('the beginning of the program: its comments, and no more than a dozen', () => {
  assert.deepEqual(headOf(`%\n\n${GCODE}`), ['(HEAT_SINK: HEAT SINK)', '(T24 0.201 #7 DRILL, STICKS OUT 0.9 OR MORE)']);
  assert.equal(headOf(`${'(A)\n'.repeat(30)}G20`).at(-1), '(and 18 lines more)');
  assert.deepEqual([headOf(''), headOf(undefined), headOf('G20\n(A)')], [[], [], []]);
});
test('no path, address or price goes with it, and sizes stay', () => {
  for (const q of ['C:\\Users\\sam\\part.step', '/home/sam/parts/a.ngc', '~/mill/a.ngc', '\\\\nas\\parts\\a.step', 'https://shop.example/x?y', 'sam@shop.example', '192.168.4.20:8090', 'mill.local', '$45.50', '12 EUR', '45 €']) assert.equal(cleaned(`(FROM ${q})`), '(FROM ...)', q);          // privacy: ok
  for (const q of ['(T8 0.5 1/2 END MILL, 1/4-20 TAP)', '(X-0.125 Y-0.125, 3/8 IN)', '(TOP AND/OR BOTTOM)', 'ConvoMill 0.1.0-test.4', '(T145 0.2362 CARBIDE 6 MM END MILL)']) assert.equal(cleaned(q), q);
});
test('what is said of it', () => {
  assert.equal(aboutIt({ version: '1.2.3', where: 'online', agent: 'Firefox/140.0 Windows', name: 'HEAT_SINK.ngc', kind: 'G-code', gcode: GCODE }),
    'ConvoMill 1.2.3, the online copy\nBrowser: Firefox 140, Windows\nPart: HEAT_SINK.ngc (G-code)\nIts program begins with:\n(HEAT_SINK: HEAT SINK)\n(T24 0.201 #7 DRILL, STICKS OUT 0.9 OR MORE)');
  assert.match(aboutIt({ version: '1', where: 'mill', agent: '' }), /LinuxCNC of a mill\n.*\nPart: none is open$/);
});
test('the address: short enough, all fields are in the form, and what does not fit is said', () => {
  const about = aboutIt({ version: '1.2.3', where: 'demo', agent: '', name: 'A', gcode: `${`(${'T8 0.5 "END" MILL & MORE '.repeat(6)})\n`.repeat(12)}` });
  for (const [form, words] of [['wrong.yml', 'It & that #7\nis 100 % wrong?'], ['cut.yml', '']]) {
    const { url, all } = addressOf({ what: words, about: 'ConvoMill 1', title: 'T', form }), u = new URL(url);
    assert.ok(all && u.origin + u.pathname === 'https://github.com/clowrey/convomill/issues/new');
    assert.equal(u.searchParams.get('template'), form);
    if (words) assert.equal(u.searchParams.get('what'), words);
    for (const k of u.searchParams.keys()) assert.ok(/^(template|title)$/.test(k) || forms[form].includes(`id: ${k}\n`), k);
  }
  const less = addressOf({ what: 'short', about: `${about}\n`.repeat(4) });
  assert.ok(longOf(less.url) <= MOST && !less.all && less.url.includes('what=short'));
  const long = addressOf({ what: 'é%'.repeat(3000), about, title: 'x'.repeat(300) });
  assert.ok(longOf(long.url) <= MOST && !long.all);
  assert.match(new URL(long.url).searchParams.get('what'), /paste it here/);
});

function setup(now = {}) {
  const { document: doc } = createPage('<head><meta name="convomill-version" content="1.2.3"></head><div id="main"></div>'), kept = {}, saved = [], out = [];
  const el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; e.focus ||= () => {}; e.select ||= () => {}; return e; };
  const win = { innerWidth: 1200, navigator: { clipboard: { writeText: async (t) => { out.push(t); } } } };
  const it = { now: { where: 'online', name: 'HEAT_SINK.ngc', kind: 'G-code', gcode: GCODE, file: 'part', ...now } };
  const r = createReport({ el, keep: { get: (k, d) => kept[k] ?? d, set: (k, v) => { kept[k] = v; } }, main: doc.getElementById('main'), agent: '', now: () => it.now, save: (k) => saved.push(k) }, doc, win);
  r.open();
  const box = doc.getElementById('report'), [what, about] = box.querySelectorAll('textarea'), press = (t) => box.querySelectorAll('button').find((b) => b.textContent === t);
  return { r, box, what, about, press, kept, saved, out, it, link: box.querySelector('.go'), doc };
}
test('the sheet shows all that would go out, takes what is changed in it, and sends nothing itself', async () => {
  const p = setup();
  assert.match(p.about.value, /^ConvoMill 1\.2\.3, the online copy/);
  p.what.type('It stops');
  p.about.type('ConvoMill 1.2.3');
  const u = new URL(p.link.href);
  assert.deepEqual(['title', 'what', 'with', 'template'].map((k) => u.searchParams.get(k)), ['It stops', 'It stops', 'ConvoMill 1.2.3', 'wrong.yml']);
  assert.deepEqual([p.link.target, p.link.rel], ['_blank', 'noopener noreferrer']);
  await p.press('Copy').onclick();
  assert.deepEqual(p.out, ['It stops\n\nConvoMill 1.2.3\n']);
  p.press('Save the part to attach it').onclick();
  assert.deepEqual(p.saved, ['part']);
});
test('what is typed stays when it is closed, and what goes with it follows the open part until somebody changes it', () => {
  const p = setup();
  p.what.type('Half a sent');
  assert.equal(p.kept.report, 'Half a sent');
  p.press('Close').onclick();
  assert.equal(p.r.isOpen(), false);
  p.it.now = { ...p.it.now, name: 'BOX.dp', file: 'program' };
  p.r.open();
  p.it.now = { ...p.it.now, name: 'LID.dp' };          // another part, opened beside the sheet
  p.box.fire('pointerenter');
  assert.match(p.about.value, /LID\.dp/);
  p.it.now = { ...p.it.now, name: 'BOX.dp' };
  p.box.fire('pointerenter');
  assert.equal(p.what.value, 'Half a sent');
  assert.match(p.about.value, /BOX\.dp/);
  assert.ok(p.press('Save the program to attach it'));
  p.about.type('mine');
  p.it.now = { where: 'demo', name: '', gcode: '', file: '' };
  p.r.open();
  assert.equal(p.about.value, 'mine');
  assert.equal(p.press('Save the program to attach it'), undefined);
});
