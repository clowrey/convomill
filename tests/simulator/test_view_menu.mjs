// The menu behind View, and the way back to the finished part (simulator/view_menu.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { shutsByItself, wayBack } from '../../simulator/view_menu.js';

test('the menu goes with a press anywhere else and with Escape, and stays for its own buttons', () => {
  const on = {}, doc = { addEventListener: (k, f) => { on[k] = f; } }, of = (name) => ({ contains: (t) => t === name, focus() { this.had = true; } });
  const pop = { ...of('in it'), hidden: false }, button = of('View');
  shutsByItself(doc, pop, button, () => { pop.hidden = true; });
  on.pointerdown({ target: 'in it' });
  on.pointerdown({ target: 'View' });          // (that shuts it by its own press)
  assert.equal(pop.hidden, false);
  on.pointerdown({ target: '2 Cuts' });
  assert.equal(pop.hidden, true);
  const key = (k) => { const e = { key: k, taken: 0, preventDefault() { e.taken += 1; }, stopPropagation() { e.taken += 1; } }; on.keydown(e); return e.taken; };
  assert.equal(key('Escape'), 0);              // shut already: Escape is for whatever else is open
  pop.hidden = false;
  assert.deepEqual([key('a'), pop.hidden, key('Escape'), pop.hidden, button.had], [0, false, 2, true, true]);
});

test('Finished part is there from the middle of the cutting and from Compare, not where it leads nowhere', () => {
  const at = { cuts: true, playing: false, busy: false, preview: null, home: true, showing: 'stock' };
  assert.equal(wayBack(at), false);
  assert.equal(wayBack({ ...at, home: false }), true);
  assert.equal(wayBack({ ...at, showing: 'compare' }), true);
  assert.equal(wayBack({ ...at, showing: 'part' }), false);
  for (const no of [{ cuts: false }, { playing: true }, { busy: true }, { preview: { name: 'A' } }]) assert.equal(wayBack({ ...at, showing: 'compare', ...no }), false);
});
