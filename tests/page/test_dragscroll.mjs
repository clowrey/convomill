import test from 'node:test';
import assert from 'node:assert/strict';
import { ownDrag, scrollablePane, releaseVelocity, THRESHOLD } from '../../page/dragscroll.js';

// a minimal element tree: closest() by the selectors dragscroll.js asks for
function el(tag, opts = {}, parent = null) {
  const e = { nodeType: 1, tagName: tag.toUpperCase(), parentElement: parent, cls: opts.cls || [],
    scrollHeight: opts.sh || 0, clientHeight: opts.ch || 0, scrollWidth: opts.sw || 0, clientWidth: opts.cw || 0,
    style: { overflowY: opts.oy || 'visible', overflowX: opts.ox || 'visible' } };
  e.closest = (sel) => {
    const parts = sel.split(',').map((s) => s.trim());
    for (let x = e; x; x = x.parentElement) {
      for (const p of parts) {
        if (p.startsWith('.') && x.cls.includes(p.slice(1))) return x;
        if (/^[a-z]+$/.test(p) && x.tagName === p.toUpperCase()) return x;
      }
    }
    return null;
  };
  return e;
}
const style = (e) => e.style;

test('a press in a list that overflows finds that list', () => {
  const body = el('body');
  const list = el('ul', { oy: 'auto', sh: 900, ch: 300 }, body);
  const li = el('li', {}, list);
  const span = el('span', {}, li);
  assert.deepEqual(scrollablePane(span, style), { el: list, x: false, y: true });
});

test('a scrolling pane whose content fits still counts, with no axis; no overflow setting is no pane', () => {
  const body = el('body');
  const full = el('ul', { oy: 'auto', sh: 300, ch: 300 }, body);
  assert.deepEqual(scrollablePane(el('li', {}, full), style), { el: full, x: false, y: false });
  const plain = el('div', { sh: 900, ch: 300 }, body);
  assert.equal(scrollablePane(el('p', {}, plain), style), null);
});

test('a fitting pane inside one that scrolls gives the outer one', () => {
  const outer = el('div', { oy: 'auto', sh: 2000, ch: 500 }, el('body'));
  const inner = el('ol', { oy: 'auto', sh: 300, ch: 300 }, outer);
  assert.deepEqual(scrollablePane(el('li', {}, inner), style), { el: outer, x: false, y: true });
});

test('the nearest scrolling pane wins, and horizontal overflow counts', () => {
  const body = el('body');
  const outer = el('div', { oy: 'auto', sh: 2000, ch: 500 }, body);
  const pre = el('pre', { oy: 'auto', ox: 'auto', sh: 200, ch: 200, sw: 800, cw: 300 }, outer);
  assert.deepEqual(scrollablePane(el('b', {}, pre), style), { el: pre, x: true, y: false });
});

test('inputs, sliders, canvases and the editor line handles keep their own drags', () => {
  const list = el('ul', { oy: 'auto', sh: 900, ch: 300 }, el('body'));
  const li = el('li', {}, list);
  const grip = el('span', { cls: ['grip'] }, li);
  assert.ok(ownDrag(el('i', {}, grip)));
  assert.ok(ownDrag(el('input', {}, li)));
  assert.ok(ownDrag(el('textarea', {}, li)));
  assert.ok(ownDrag(el('canvas', {}, li)));
  assert.ok(ownDrag(el('div', { cls: ['no-drag-scroll'] }, li)));
  assert.equal(ownDrag(el('span', {}, li)), null);
});

test('release velocity uses only the last 100 ms', () => {
  const s = [{ t: 0, x: 0, y: 0 }, { t: 900, x: 0, y: 100 }, { t: 950, x: 0, y: 150 }, { t: 1000, x: 10, y: 250 }];
  assert.deepEqual(releaseVelocity(s, 1000), { vx: 0.1, vy: 1.5 });
  assert.deepEqual(releaseVelocity(s, 1500), { vx: 0, vy: 0 });
  assert.ok(THRESHOLD >= 4 && THRESHOLD <= 10);
});
