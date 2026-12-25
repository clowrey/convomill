import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PICTURES } from '../../../page/new-part/welcome_pictures.js';
import { createWelcome, isShown, viseHere, EXAMPLES } from '../../../page/new-part/welcome.js';

const el = (tag, cls = '', text = '') => ({ tag, cls, text, kids: [], append(...k) { this.kids.push(...k); }, replaceChildren(...k) { this.kids = k; }, setAttribute() {} });
const all = (e) => [e, ...e.kids.flatMap(all)], make = (here, kept = '') => {
  const box = { ...el('div'), hidden: true }, did = [], mem = { welcome: kept };
  const w = createWelcome(box, { el, here, keep: { get: (k, d) => mem[k] || d, set: (k, v) => { mem[k] = v; } }, watch: () => did.push('watch'), size: () => did.push('size'), own: () => did.push('own'), open: (n) => did.push(n) });
  w.render();
  return { box, did, mem, w, press: (t) => all(box).find((e) => e.tag === 'button' && (e.text === t || e.kids.some((k) => k.text === t))).onclick() };
};
test('only on the public page, and never again once something was pressed', () => {
  assert.equal(make(false).box.hidden, true);
  assert.equal(make(true, 'done').box.hidden, true);
  assert.ok(!isShown(undefined, ''));
  const p = make(true);
  assert.equal(p.box.hidden, false);
  p.press('Watch it being cut');
  assert.deepEqual([p.did, p.mem.welcome, p.box.hidden], [['watch'], 'done', true]);
  p.w.render();
  assert.equal(p.box.hidden, true);
});
test('each button does its own', () => {
  for (const [t, d] of [['Change a size', 'size'], ['Try your own part', 'own'], ['A rounded knob', 'star_knob.ngc']]) { const p = make(true); p.press(t); assert.deepEqual(p.did, [d]); }
  const p = make(true); p.press('\u00d7'); assert.deepEqual([p.did, p.mem.welcome], [[], 'done']);
});
test('every example is there and has its picture', () => { for (const [n] of EXAMPLES) assert.ok(existsSync(fileNamed(n)), n);
  for (const [n] of EXAMPLES) assert.match(PICTURES[n.replace(/\..*$/, '')] || '', /^data:image\/webp;base64,.{800,}/, n); });
test('the vise in the picture: the shop\'s own, else the whole blue one, but only on the public page', () => {
  assert.deepEqual([viseHere({ open: 5 }, true), viseHere(null, true), viseHere(null, false)], [{ open: 5 }, { kind: 'six9' }, null]);
});
test('on a phone it does not lie over the time line: the page scrolls under it', () => {
  const css = readFileSync(new URL('../../../page/new-part/welcome.css', import.meta.url), 'utf8'), narrow = /@media \(max-width: 760px\), \(max-height: 640px\) \{([\s\S]*?)\n\}/.exec(css)[1], shown = '.tab:has(> #welcome:not([hidden]))';
  assert.ok(narrow.includes(`${shown} { overflow: hidden auto;`) && narrow.includes(`${shown} > .level { flex: 1 0 auto; }`) && narrow.includes(`${shown} > .level > .scroll { flex: 1 0 auto; overflow: visible; }`));
});
