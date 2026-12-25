// How long a tool has been cutting (page/tools/next_wear.js): on the Tools page, in a tool's form, and under Get ready to cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { needsOf, wearWords, shortOf, createWear } from '../../../page/tools/next_wear.js';
import { createPage } from '../../helpers/fake_page.mjs';

const w = (cut, more = {}) => ({ cut, by: cut ? { '': cut } : {}, good: 0, since: 0, new: false, ...more });
const segments = [{ type: 'rapid', tool: 7, line: 3 }, { type: 'feed', tool: 7, line: 4 }, { type: 'arc', tool: 7, line: 5 }, { type: 'feed', tool: 3, line: 9 }, { type: 'feed', tool: 7, line: 14 }, { type: 'feed', tool: 0, line: 15 }];
const line = { at: [0, 1, 11, 16, 18, 23, 24], total: 24 };

test('what a program asks of each tool: its cuts, not its rapid moves', () => {
  assert.deepEqual([...needsOf(line, segments)], [[7, 20], [3, 2]]);
  assert.deepEqual([...needsOf(line, segments, 9)], [[3, 2], [7, 5]]);           // taken up at a tool
  assert.deepEqual([...needsOf(line, segments, 99)], []);
});

test('in words', () => {
  assert.deepEqual(wearWords(w(130, { new: true })), { text: '2 h 10 min cut since it was new', in: '' });
  assert.equal(wearWords(w(130)).text, '2 h 10 min cut so far');                 // nobody has said that it was new
  assert.equal(wearWords(w(119.7)).text, '2 h 0 min cut so far');
  assert.equal(wearWords(w(0, { new: true })).text, 'New, nothing cut yet');
  assert.equal(wearWords({ cut: 130, by: { steel: 130 } }).in, 'all of it in steel');
  assert.equal(wearWords({ cut: 130, by: { aluminum: 25, steel: 100, '': 5 } }).in, '1 h 40 min in steel, 25 minutes in aluminum, 5 minutes not known in what');
});

test('less left than a program needs', () => {
  assert.equal(shortOf(7, w(48, { good: 60 }), 20).tell, 'T7 has 12 minutes left, this program needs 20: put a new one in.');
  assert.equal(shortOf(7, w(48, { good: 60 }), 12), null);
  assert.equal(shortOf(7, w(48), 500), null);                                    // nobody has said how long it is good for
  assert.equal(shortOf(7, null, 5), null);
  assert.equal(shortOf(7, w(75, { good: 60 }), 1).tell, 'T7 has nothing left, this program needs 1 minute: put a new one in.');
  // two numbers that are not the same are not said as one
  assert.equal(shortOf(7, w(40.4, { good: 60 }), 19.9).tell, 'T7 has 19 minutes left, this program needs 20: put a new one in.');
  assert.equal(shortOf(7, w(40.2, { good: 60 }), 19.9).tell, 'T7 has 19 minutes left, this program needs 20: put a new one in.');
  // more than any of them can do
  const all = shortOf(7, w(5, { good: 10 }), 20);
  assert.deepEqual([all.whole, all.tell], [false, 'T7 is good for 10 minutes, this program needs 20: have another one ready.']);
});

function page(wear, more = {}) {
  const { document } = createPage(), el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const s = { shop: { price: {}, wear }, did: [], yes: true, from: 0 };
  const q = createWear({ el, post: async (_url, body) => { s.did.push(body); if (body.action === 'new') s.shop.wear[body.tool] = w(0, { good: s.shop.wear[body.tool].good, new: true }); return { ok: true, message: `T${body.tool} starts at 0`, shop: s.shop }; }, say: (t) => s.did.push(t), info: (t) => s.did.push(t), ask: async (t) => { s.did.push(t); return s.yes; }, shop: () => s.shop, took: (v) => { s.shop = v; },
    program: () => ({ result: { segments } }), line: () => line, from: () => s.from, real: (m) => m, measured: (n) => n === s.long, ...more });
  return { s, q, el, wait: () => new Promise((ok) => { setTimeout(ok, 2); }) };
}

test('a line under a tool that has cut, with a small button for a new one', async () => {
  const { s, q, wait } = page({ 7: w(130, { good: 200, by: { steel: 100, '': 30 }, since: 1.7e9, new: true }), 3: w(0, { good: 60 }) });
  assert.deepEqual([q.row({ tool: 3 }), q.row({ tool: 9 })], [[], []]);
  const [p] = q.row({ tool: 7 });
  assert.equal(p.textContent, '2 h 10 min cut since it was new, 70 of 200 minutes left1 h 40 min in steel, 30 minutes not known in whatNew one in');
  assert.equal(p.title, 'It went in on November 14, 2023. Counted are the minutes it moved at a feed in programs that were run from here, not its rapid moves');
  s.yes = false;
  p.querySelector('button').click();
  await wait();
  assert.deepEqual(s.did.splice(0), ['Is a new T7 in? Its minutes start at 0']);
  s.long = 7;                                         // said before it is lost
  p.querySelector('button').click();
  await wait();
  assert.deepEqual(s.did.splice(0), ['Is a new T7 in? Its minutes start at 0, and its length has to be set again']);
  s.yes = true;
  p.querySelector('button').click();
  await wait();
  assert.deepEqual(s.did.slice(1), [{ action: 'new', tool: 7 }, 'T7 starts at 0']);
  assert.equal(q.row({ tool: 7 })[0].textContent, 'New, nothing cut yet, 200 of 200 minutes left');
});

test('how long one is good for, in its form', async () => {
  const { s, q, el } = page({ 7: w(30, { good: 90 }) }), put = (name, value) => Object.assign(el('input'), { value, name });
  const f = q.field({ tool: 7 }, put);
  assert.deepEqual([f.name, f.value], ['Good for, minutes', '90']);
  await q.good(7, f);
  assert.deepEqual(s.did.splice(0), [{ action: 'good', tool: 7, minutes: 90 }]);       // it stands there, so it holds, also for another cutter that was typed in the same form
  f.value = 'long';
  assert.equal(q.right(f), false);
  f.value = '';
  assert.equal(q.right(f), true);
  await q.good(7, f);
  const n = q.field(null, put);
  n.value = '45,5';
  await q.good(8, n);
  n.value = '';
  await q.good(9, n);
  assert.deepEqual(s.did, [{ action: 'good', tool: 7, minutes: null }, { action: 'good', tool: 8, minutes: 45.5 }]);
});

test('said under Get ready before the cut, and never in the way', async () => {
  const { s, q } = page({ 7: w(48, { good: 60 }), 3: w(50, { good: 60 }) });
  let [one, ...more] = q.steps();
  assert.deepEqual([one.id, one.done, one.tell, more.length], ['worn7', false, 'T7 has 12 minutes left, this program needs 20: put a new one in.', 0]);
  assert.deepEqual([one.act[0], one.also[0]], ['New one is in', 'Cut with it anyway']);
  one.also[1]();
  assert.equal(q.steps()[0].done, true);
  s.shop.wear[7].cut = 48.1;                          // there was a cut
  assert.deepEqual([q.steps()[0].tell, q.steps()[0].done], ['T7 has 11 minutes left, this program needs 20: put a new one in.', false]);
  s.shop.wear[7].cut = 50;                            // after that cut there is less: it says so again
  assert.equal(q.steps()[0].done, false);
  s.from = 9;                                         // the rest of the program from T3 on
  assert.deepEqual(q.steps(), []);
  s.from = 0;
  await q.steps()[0].act[1]();
  assert.deepEqual([q.steps(), s.did[0]], [[], { action: 'new', tool: 7 }]);
  // one of them is not enough: nothing to wait for
  s.shop.wear[7] = w(0, { good: 15, new: true });
  [one] = q.steps();
  assert.deepEqual([one.act[0], one.also], ['All right', undefined]);
  one.act[1]();
  assert.equal(q.steps()[0].done, true);
});

test('where no runs are kept there is nothing of it', () => {
  const { s, q } = page(null);
  assert.deepEqual([q.row({ tool: 7 }), q.field({ tool: 7 }, () => assert.fail('no field')), q.steps(), q.right(null)], [[], null, [], true]);
  s.shop = null;
  assert.deepEqual([q.row({ tool: 7 }), q.steps()], [[], []]);
});
