// The assistant at work, seen while it happens (page/assistant/next_live.js): the words in the box while they are said, what it thinks and makes,
// with a stand-in for the page and the service: node --test test_next_live.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPage } from '../../helpers/fake_page.mjs';

const { document } = createPage('<body><form id="f"><textarea id="t"></textarea></form></body>');
globalThis.document = document;
const { createLive, phaseOf, EVERY_MS } = await import('../../../page/assistant/next_live.js');
const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
const after = (n = 1) => new Promise((done) => { setTimeout(done, EVERY_MS * n + 60); });

function page(was = '') {
  for (const q of document.querySelectorAll('#ai-hear')) q.remove();
  const box = document.getElementById('t'), p = { box, now: { state: 'IDLE', talk: 7 }, sent: [], went: [], asked: 0, answer: (b) => (b.action === 'dictate_stop' ? { ok: true, said: 'a plate, 4 by 3.' } : { ok: true }) };
  box.value = was;
  p.live = createLive({ el, box, before: box, ask: async () => { p.asked += 1; return p.now; }, send: async (b) => { p.sent.push(b.action); const r = p.answer(b); return b.action === 'dictate_start' && r.ok ? { talk: 7, ...r } : r; }, go: () => p.went.push(box.value), redraw() {}, hidden: () => false, gone: () => !!p.gone, place: () => p.place || '' });
  p.hear = document.getElementById('ai-hear');
  return p;
}

test('what is said stands in the box while it is said, behind what was there, and goes off when it is over', async () => {
  const p = page('Aluminum.');
  await p.live.start();
  assert.match(p.hear.textContent, /Getting the microphone ready/);
  p.now = { state: 'REC', talk: 7, level: 0.2, heard: 'a plate' };
  await after();
  assert.match(p.hear.textContent, /Listening/);
  assert.equal(p.box.value, 'Aluminum. a plate');
  assert.equal(p.box.readOnly, true);
  p.now = { state: 'IDLE' };
  await p.live.end();
  assert.deepEqual(p.went, ['Aluminum. a plate, 4 by 3.']);
  assert.equal(p.hear.hidden, true);
  assert.equal(p.box.readOnly, false);
  assert.deepEqual(p.sent, ['dictate_start', 'dictate_stop']);
});

test('nothing understood: nothing is sent, and the box can be typed in again', async () => {
  const p = page();
  p.answer = (b) => (b.action === 'dictate_stop' ? { ok: false, said: '', message: 'Nothing was understood' } : { ok: true });
  await p.live.start();
  await p.live.end();
  assert.deepEqual(p.went, []);
  assert.equal(p.box.readOnly, false);
});

test('Cancel puts back what was in the box', async () => {
  const p = page('Steel.');
  await p.live.start();
  p.now = { state: 'REC', talk: 7, level: 0.2, heard: 'no wait' };
  await after();
  p.now = { state: 'IDLE' };
  await p.hear.querySelector('button').onclick();
  assert.equal(p.box.value, 'Steel.');
  assert.deepEqual(p.sent, ['dictate_start', 'cancel']);
  assert.deepEqual(p.went, []);
});

test('who goes to another page is not listened to any more, and nothing is sent', async () => {
  const p = page();
  await p.live.start();
  p.gone = true;
  p.now = { state: 'REC', talk: 7, level: 0.2, heard: 'a plate' };
  await after(2);
  assert.deepEqual(p.sent, ['dictate_start', 'dictate_stop']);
  assert.deepEqual(p.went, []);
  assert.equal(p.box.value, 'a plate, 4 by 3.');
});

test('another page ended it, and the assistant is at work: this page lets go and stops nothing', async () => {
  for (const now of [{ state: 'BUSY', talk: 0 }, { state: 'IDLE', talk: 0 }]) {
    const p = page('Steel.');
    await p.live.start();
    p.now = { state: 'REC', talk: 7, level: 0.2, heard: 'a plate' };
    await after();
    p.now = now;
    await after();
    assert.equal(p.live.mine, '');
    assert.equal(p.box.value, 'Steel.');
    assert.equal(p.box.readOnly, false);
    assert.deepEqual(p.sent, ['dictate_start']);
    p.now = { state: 'IDLE', talk: 0 };
    await after();
  }
});

test('the box belongs to another part now: nothing is written into it, and it is not listened to any more', async () => {
  const p = page();
  p.place = 'new idea';
  await p.live.start();
  p.now = { state: 'REC', talk: 7, level: 0.2, heard: 'new plate' };
  await after();
  p.place = '';
  p.box.value = 'make the hole bigger';
  await after(2);
  assert.equal(p.box.value, 'make the hole bigger');
  assert.equal(p.live.mine, '');
  assert.deepEqual(p.sent, ['dictate_start', 'cancel']);
});

test('a microphone that goes away ends it by itself', async () => {
  const p = page();
  await p.live.start();
  p.now = { state: 'IDLE', talk: 7 };
  await after(2);
  assert.deepEqual(p.sent, ['dictate_start', 'dictate_stop']);
  assert.equal(p.live.mine, '');
});

test('what it thinks and makes comes line by line, and it asks no more when it is done', async () => {
  const p = page(), row = p.live.row(performance.now());
  assert.match(row.textContent, /^Thinking, 0 s/);
  p.now = { state: 'BUSY', thought: '', lines: [], reply: '', words: 377 };
  p.live.watch('BUSY');
  await after();
  assert.match(row.textContent, /About 380 words of thought so far/);
  p.now = { state: 'BUSY', thought: 'The groove first.', lines: [], reply: '' };
  await after();
  assert.match(row.textContent, /The groove first\./);
  p.now = { state: 'BUSY', thought: 'The groove first.', lines: ['Block, 4 x 3 x 0.5 in', 'Hole, 0.5 in, through'], reply: 'Making it' };
  await after();
  assert.match(row.textContent, /^Making the part/);
  assert.deepEqual([...row.querySelectorAll('li')].map((q) => q.textContent), p.now.lines);
  p.now = { state: 'IDLE' };
  await after(2);
  const n = p.asked;
  await after(2);
  assert.equal(p.asked, n);
});

test('the word for what it is at', () => {
  assert.equal(phaseOf({}), 'Thinking');
  assert.equal(phaseOf({ note: 'Looking at what came out', lines: [] }), 'Looking at what came out');
  assert.equal(phaseOf({ reply: 'What size?' }), 'Answering');
});
