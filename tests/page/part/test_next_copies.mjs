// "How many" on the card (page/part/next_copies.js): a number that is typed and not made yet is known to the page, so that it is not lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCopies } from '../../../page/part/next_copies.js';
import { createPage } from '../../helpers/fake_page.mjs';

test('a typed number waits to be made, and says so', async () => {
  const page = createPage('<div id="copies"></div>'), document = page.document, had = globalThis.document;
  globalThis.document = document;
  try {
    const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    const program = { title: 'PLATE.ngc', version: 1, origin: { from: ['built'] } }, box = document.getElementById('copies');
    let told = 0;
    const part = { title: 'PLATE.ngc', script: 'part = Box(1, 1, 1)', cam: { copies: null }, own: { bounds: { min: [0, 0, -1], max: [2, 1, 0] } }, known: async () => {} };
    const copies = createCopies(box, { el, part, sizes: { busy: false, dirty: false }, program: () => program, block: () => null, mm: () => false, idle: () => true, covered: () => false, minutes: () => 1, changed: () => { told += 1; } });
    assert.equal(copies.waits, '');
    await copies.load();
    assert.equal(copies.waits, '');
    box.querySelector('[data-id="count"]').type('3');
    assert.equal(copies.waits, 'Make 3 at a time');
    assert.ok(told > 0);
    [...box.querySelectorAll('button')].find((b) => b.textContent === 'Leave it as it was').fire('click');
    assert.equal(copies.waits, '');
    copies.want(4);
    assert.equal(copies.waits, 'Make 4 at a time');
  } finally { globalThis.document = had; }
});
